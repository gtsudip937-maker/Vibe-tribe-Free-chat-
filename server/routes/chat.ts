import { Router } from 'express';
import crypto from 'node:crypto';
import { db } from '../db.ts';
import {
  requireAuth,
  syncExpiredSubscriptions,
  unwrapMessageAtRest,
  wrapMessageAtRest,
  type AuthedRequest,
} from '../authUtils.ts';
import { createNotification, isUserOnline, sendToUser } from '../ws.ts';
import {
  buildReplyPreview,
  canMessageBetweenUsers,
  parseReactionsMap,
  stripVoiceWaveToken,
  toggleReactionMap,
} from '../../src/lib/chatHelpers.ts';
import { isE2eeMessage, maskEncryptedPreview } from '../../src/lib/e2ee.ts';
import {
  formatViewOncePreview,
  inferViewOnceKind,
  normalizeViewLimit,
  shouldMaskViewOnceContent,
} from '../../src/lib/viewOnce.ts';

export const chatRouter = Router();

function getFollowMessagingStatus(userId: string, peerId: string) {
  if (!userId || !peerId || userId === peerId) {
    return { isFollowing: false, followsMe: false, canMessage: false };
  }
  const isFollowing = Boolean(
    db.prepare('SELECT 1 FROM follows WHERE follower_id = ? AND following_id = ? LIMIT 1').get(userId, peerId)
  );
  const followsMe = Boolean(
    db.prepare('SELECT 1 FROM follows WHERE follower_id = ? AND following_id = ? LIMIT 1').get(peerId, userId)
  );
  return {
    isFollowing,
    followsMe,
    canMessage: canMessageBetweenUsers({ isFollowing, followsMe }),
  };
}

interface RawMessageRow {
  id: string;
  sender_id: string;
  receiver_id: string;
  text: string;
  media_url: string;
  media_type: string;
  file_name: string;
  status: string;
  reply_to_id?: string;
  reply_preview?: string;
  reply_sender_name?: string;
  reactions_json?: string;
  view_limit?: number;
  views_used?: number;
  created_at: number;
}

function serializeDmMessage(m: RawMessageRow, viewerId?: string) {
  const rawText = unwrapMessageAtRest(m.text);
  const viewLimit = normalizeViewLimit(m.view_limit);
  const viewsUsed = Math.max(0, Math.floor(Number(m.views_used) || 0));
  const isSender = Boolean(viewerId && viewerId === m.sender_id);
  const viewOnceKind = inferViewOnceKind({ mediaType: m.media_type, text: rawText });
  const maskForRecipient = shouldMaskViewOnceContent({ viewLimit, isSender });
  const expired = viewLimit > 0 && viewsUsed >= viewLimit;

  return {
    id: m.id,
    senderId: m.sender_id,
    receiverId: m.receiver_id,
    text: maskForRecipient ? '' : rawText,
    encrypted: maskForRecipient ? false : isE2eeMessage(rawText),
    mediaUrl: maskForRecipient ? '' : m.media_url,
    mediaType: maskForRecipient ? viewOnceKind : m.media_type,
    fileName: maskForRecipient ? '' : m.file_name,
    status: m.status,
    replyTo: m.reply_to_id
      ? {
          id: m.reply_to_id,
          text: m.reply_preview || 'Message',
          senderName: m.reply_sender_name || 'User',
        }
      : null,
    reactions: parseReactionsMap(m.reactions_json),
    viewLimit,
    viewsUsed,
    viewOnceExpired: expired,
    viewOnceKind,
    createdAt: m.created_at,
  };
}

chatRouter.get('/conversations', requireAuth, (req: AuthedRequest, res) => {
  syncExpiredSubscriptions();
  const userId = req.user!.id;

  const peers = db
    .prepare(
      `SELECT DISTINCT
         CASE WHEN sender_id = ? THEN receiver_id ELSE sender_id END AS peer_id
       FROM messages
       WHERE sender_id = ? OR receiver_id = ?`
    )
    .all(userId, userId, userId) as Array<{ peer_id: string }>;

  const peerIds = new Set(peers.map((p) => p.peer_id));

  const conversations = Array.from(peerIds)
    .map((peerId) => {
      const peer = db
        .prepare(
          "SELECT id, username, display_name, avatar_url, vip_badge, profile_frame, is_premium, premium_expires_at FROM users WHERE id = ? AND status = 'active'"
        )
        .get(peerId) as
        | {
            id: string;
            username: string;
            display_name: string;
            avatar_url: string;
            vip_badge: string;
            profile_frame: string;
            is_premium: number;
            premium_expires_at: number | null;
          }
        | undefined;
      if (!peer) return null;

      const blocked = db
        .prepare(
          'SELECT 1 FROM blocks WHERE (blocker_id = ? AND blocked_id = ?) OR (blocker_id = ? AND blocked_id = ?)'
        )
        .get(userId, peerId, peerId, userId);
      if (blocked) return null;

      const lastMsg = db
        .prepare(
          `SELECT * FROM messages
           WHERE (sender_id = ? AND receiver_id = ?) OR (sender_id = ? AND receiver_id = ?)
           ORDER BY created_at DESC LIMIT 1`
        )
        .get(userId, peerId, peerId, userId) as
        | {
            id: string;
            text: string;
            media_type: string;
            sender_id: string;
            status: string;
            view_limit?: number;
            views_used?: number;
            created_at: number;
          }
        | undefined;

      const unreadCount = (
        db
          .prepare(
            "SELECT COUNT(*) as c FROM messages WHERE sender_id = ? AND receiver_id = ? AND status != 'read'"
          )
          .get(peerId, userId) as { c: number }
      ).c;

      const followStatus = getFollowMessagingStatus(userId, peer.id);

      return {
        peer: {
          id: peer.id,
          username: peer.username,
          displayName: peer.display_name,
          avatarUrl: peer.avatar_url,
          vipBadge: peer.vip_badge,
          profileFrame: peer.profile_frame,
          isPremium: Boolean(peer.is_premium && (!peer.premium_expires_at || peer.premium_expires_at > Date.now())),
          online: isUserOnline(peer.id),
          isFollowing: followStatus.isFollowing,
          followsMe: followStatus.followsMe,
          canMessage: followStatus.canMessage,
        },
        lastMessage: lastMsg
          ? (() => {
              const dec = unwrapMessageAtRest(lastMsg.text);
              const lmLimit = normalizeViewLimit(lastMsg.view_limit);
              const lmKind = inferViewOnceKind({ mediaType: lastMsg.media_type, text: dec });
              const preview = lmLimit > 0
                ? formatViewOncePreview(lmLimit, lmKind)
                : isE2eeMessage(dec)
                  ? '🔒 Encrypted message'
                  : lastMsg.media_type === 'audio'
                    ? buildReplyPreview({ text: dec, mediaType: 'audio' })
                    : stripVoiceWaveToken(dec) || (lastMsg.media_type ? `[${lastMsg.media_type}]` : '');
              return {
                id: lastMsg.id,
                text: preview,
                senderId: lastMsg.sender_id,
                status: lastMsg.status,
                createdAt: lastMsg.created_at,
              };
            })()
          : null,
        unreadCount,
      };
    })
    .filter(Boolean)
    .sort((a, b) => (b!.lastMessage?.createdAt || 0) - (a!.lastMessage?.createdAt || 0));

  res.json({ conversations });
});

chatRouter.get('/messages/:peerId', requireAuth, (req: AuthedRequest, res) => {
  const userId = req.user!.id;
  const peerId = String(req.params.peerId);

  const rows = db
    .prepare(
      `SELECT * FROM (
         SELECT * FROM messages
         WHERE (sender_id = ? AND receiver_id = ?) OR (sender_id = ? AND receiver_id = ?)
         ORDER BY created_at DESC LIMIT 500
       )
       ORDER BY created_at ASC`
    )
    .all(userId, peerId, peerId, userId) as unknown as RawMessageRow[];

  db.prepare(
    "UPDATE messages SET status = 'read' WHERE sender_id = ? AND receiver_id = ? AND status != 'read'"
  ).run(peerId, userId);

  sendToUser(peerId, 'chat:read', { byUserId: userId });

  const followStatus = getFollowMessagingStatus(userId, peerId);

  res.json({
    messages: rows.map((r) => serializeDmMessage(r, userId)),
    ...followStatus,
  });
});

chatRouter.post('/messages/:peerId', requireAuth, (req: AuthedRequest, res) => {
  const user = req.user!;

  const peerId = String(req.params.peerId);
  if (!peerId || peerId === user.id) {
    res.status(400).json({ error: 'Valid recipient user is required.' });
    return;
  }

  const peerUser = db
    .prepare("SELECT id FROM users WHERE id = ? AND status = 'active'")
    .get(peerId) as { id: string } | undefined;
  if (!peerUser) {
    res.status(404).json({ error: 'Recipient user not found.' });
    return;
  }

  const blocked = db
    .prepare(
      'SELECT 1 FROM blocks WHERE (blocker_id = ? AND blocked_id = ?) OR (blocker_id = ? AND blocked_id = ?)'
    )
    .get(user.id, peerId, peerId, user.id);
  if (blocked) {
    res.status(403).json({ error: 'Cannot message a blocked user.' });
    return;
  }

  const followStatus = getFollowMessagingStatus(user.id, peerId);
  if (!followStatus.canMessage) {
    res.status(403).json({
      code: 'FOLLOW_REQUIRED_TO_MESSAGE',
      error: 'Follow this user (or have them follow you) before sending a message.',
    });
    return;
  }

  const { text, mediaUrl, mediaType, fileName, replyToId, viewLimit } = req.body as {
    text?: string;
    mediaUrl?: string;
    mediaType?: string;
    fileName?: string;
    replyToId?: string;
    viewLimit?: number;
  };
  const safeViewLimit = normalizeViewLimit(viewLimit);

  const cleanText = (text || '').trim().slice(0, 6000);
  if (!cleanText && !mediaUrl) {
    res.status(400).json({ error: 'Message text or media attachment is required.' });
    return;
  }

  const isClientE2ee = isE2eeMessage(cleanText);

  let resolvedReplyId = '';
  let resolvedReplyPreview = '';
  let resolvedReplySender = '';
  if (replyToId && typeof replyToId === 'string') {
    const target = db
      .prepare(
        `SELECT m.id, m.text, m.media_type, m.file_name, m.view_limit, u.display_name
         FROM messages m
         JOIN users u ON u.id = m.sender_id
         WHERE m.id = ?
           AND ((m.sender_id = ? AND m.receiver_id = ?) OR (m.sender_id = ? AND m.receiver_id = ?))`
      )
      .get(replyToId.trim(), user.id, peerId, peerId, user.id) as
      | { id: string; text: string; media_type: string; file_name: string; view_limit?: number; display_name: string }
      | undefined;
    if (target) {
      resolvedReplyId = target.id;
      const targetPlain = unwrapMessageAtRest(target.text);
      const tLimit = normalizeViewLimit(target.view_limit);
      resolvedReplyPreview = tLimit > 0
        ? formatViewOncePreview(tLimit, inferViewOnceKind({ mediaType: target.media_type, text: targetPlain }))
        : isE2eeMessage(targetPlain)
          ? '🔒 Encrypted message'
          : buildReplyPreview({
              text: targetPlain,
              mediaType: target.media_type,
              fileName: target.file_name,
            });
      resolvedReplySender = target.display_name;
    }
  }

  const id = `msg_${crypto.randomUUID()}`;
  const now = Date.now();
  const initialStatus = isUserOnline(peerId) ? 'delivered' : 'sent';
  const wrapped = wrapMessageAtRest(cleanText);

  db.prepare(
    `INSERT INTO messages (
       id, sender_id, receiver_id, text, media_url, media_type, file_name, status,
       reply_to_id, reply_preview, reply_sender_name, reactions_json, encrypted, view_limit, views_used, created_at
     ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, '{}', ?, ?, 0, ?)`
  ).run(
    id,
    user.id,
    peerId,
    wrapped.stored,
    mediaUrl || '',
    mediaType || '',
    fileName || '',
    initialStatus,
    resolvedReplyId,
    resolvedReplyPreview,
    resolvedReplySender,
    wrapped.encrypted,
    safeViewLimit,
    now
  );

  const viewOnceKind = inferViewOnceKind({ mediaType: mediaType || '', text: cleanText });

  const senderMsgObj = {
    id,
    senderId: user.id,
    receiverId: peerId,
    text: cleanText,
    encrypted: isClientE2ee,
    mediaUrl: mediaUrl || '',
    mediaType: mediaType || '',
    fileName: fileName || '',
    status: initialStatus,
    replyTo: resolvedReplyId
      ? { id: resolvedReplyId, text: resolvedReplyPreview, senderName: resolvedReplySender }
      : null,
    reactions: {},
    viewLimit: safeViewLimit,
    viewsUsed: 0,
    viewOnceExpired: false,
    viewOnceKind,
    createdAt: now,
  };

  const recipientMsgObj = safeViewLimit > 0
    ? {
        ...senderMsgObj,
        text: '',
        encrypted: false,
        mediaUrl: '',
        mediaType: viewOnceKind,
        fileName: '',
      }
    : senderMsgObj;

  sendToUser(peerId, 'chat:message', recipientMsgObj);
  const cleanPreview = safeViewLimit > 0
    ? formatViewOncePreview(safeViewLimit, viewOnceKind)
    : isClientE2ee
      ? maskEncryptedPreview(cleanText)
      : mediaType === 'audio'
        ? buildReplyPreview({ text: cleanText, mediaType: 'audio' })
        : stripVoiceWaveToken(cleanText);
  createNotification(
    peerId,
    user.id,
    'message',
    `New message from ${user.display_name}`,
    cleanPreview ? cleanPreview.slice(0, 80) : `Shared a ${mediaType || 'file'}`,
    { peerId: user.id, chatTab: 'direct', messageId: id }
  );

  res.status(201).json({ message: senderMsgObj });
});

// Atomic server-enforced View-Once / View-Twice reveal endpoint (recipients only)
chatRouter.post('/messages/:peerId/:messageId/open-view-once', requireAuth, (req: AuthedRequest, res) => {
  const userId = req.user!.id;
  const peerId = String(req.params.peerId);
  const messageId = String(req.params.messageId);

  const row = db
    .prepare(
      `SELECT id, sender_id, receiver_id, text, media_url, media_type, file_name, view_limit, views_used
       FROM messages
       WHERE id = ? AND ((sender_id = ? AND receiver_id = ?) OR (sender_id = ? AND receiver_id = ?))`
    )
    .get(messageId, userId, peerId, peerId, userId) as RawMessageRow | undefined;

  if (!row) {
    res.status(404).json({ error: 'Message not found.' });
    return;
  }

  const limit = normalizeViewLimit(row.view_limit);
  if (limit === 0) {
    res.status(400).json({ error: 'This message does not have a view limit.' });
    return;
  }
  if (row.receiver_id !== userId) {
    res.status(403).json({ error: 'Only the recipient can open a limited-view message.' });
    return;
  }

  const updateRes = db
    .prepare(
      'UPDATE messages SET views_used = views_used + 1 WHERE id = ? AND receiver_id = ? AND view_limit > 0 AND views_used < view_limit'
    )
    .run(row.id, userId);

  if (Number(updateRes.changes || 0) === 0) {
    res.status(410).json({ error: 'This message has already been opened and expired.' });
    return;
  }

  const fresh = db
    .prepare('SELECT views_used FROM messages WHERE id = ?')
    .get(row.id) as { views_used: number } | undefined;
  const viewsUsed = Math.max(1, Number(fresh?.views_used || (row.views_used || 0) + 1));
  const remainingViews = Math.max(0, limit - viewsUsed);
  const expired = remainingViews === 0;
  const plainText = unwrapMessageAtRest(row.text);

  const statusEvent = {
    messageId: row.id,
    senderId: row.sender_id,
    receiverId: row.receiver_id,
    viewLimit: limit,
    viewsUsed,
    remainingViews,
    viewOnceExpired: expired,
  };
  sendToUser(row.sender_id, 'chat:view-once-opened', statusEvent);
  sendToUser(row.receiver_id, 'chat:view-once-opened', statusEvent);

  res.json({
    ok: true,
    ...statusEvent,
    text: plainText,
    encrypted: isE2eeMessage(plainText),
    mediaUrl: row.media_url,
    mediaType: row.media_type,
    fileName: row.file_name,
    viewOnceKind: inferViewOnceKind({ mediaType: row.media_type, text: plainText }),
  });
});

chatRouter.post('/messages/:peerId/:messageId/react', requireAuth, (req: AuthedRequest, res) => {
  const userId = req.user!.id;
  const peerId = String(req.params.peerId);
  const messageId = String(req.params.messageId);
  const { emoji } = req.body as { emoji?: string };
  const cleanEmoji = (emoji || '').trim();
  if (!cleanEmoji || cleanEmoji.length > 16) {
    res.status(400).json({ error: 'Valid reaction emoji is required.' });
    return;
  }

  const row = db
    .prepare(
      `SELECT id, sender_id, receiver_id, reactions_json FROM messages
       WHERE id = ? AND ((sender_id = ? AND receiver_id = ?) OR (sender_id = ? AND receiver_id = ?))`
    )
    .get(messageId, userId, peerId, peerId, userId) as
    | { id: string; sender_id: string; receiver_id: string; reactions_json: string }
    | undefined;

  if (!row) {
    res.status(404).json({ error: 'Message not found in this conversation.' });
    return;
  }

  const updated = toggleReactionMap(parseReactionsMap(row.reactions_json), cleanEmoji, userId);
  db.prepare('UPDATE messages SET reactions_json = ? WHERE id = ?').run(JSON.stringify(updated), row.id);

  const eventPayload = {
    messageId: row.id,
    senderId: row.sender_id,
    receiverId: row.receiver_id,
    reactions: updated,
  };
  sendToUser(peerId, 'chat:react', eventPayload);
  sendToUser(userId, 'chat:react', eventPayload);

  if (peerId !== userId && Array.isArray(updated[cleanEmoji]) && updated[cleanEmoji].includes(userId)) {
    const reactor = db.prepare('SELECT display_name FROM users WHERE id = ?').get(userId) as
      | { display_name: string }
      | undefined;
    createNotification(
      peerId,
      userId,
      'message',
      `${reactor?.display_name || 'Someone'} reacted ${cleanEmoji}`,
      'Reacted to a message in your chat',
      { peerId: userId, chatTab: 'direct', messageId: row.id }
    );
  }

  res.json({ messageId: row.id, reactions: updated });
});

chatRouter.delete('/messages/:peerId/:messageId', requireAuth, (req: AuthedRequest, res) => {
  const userId = req.user!.id;
  const peerId = String(req.params.peerId);
  const messageId = String(req.params.messageId);

  const row = db
    .prepare(
      `SELECT id, sender_id, receiver_id FROM messages
       WHERE id = ? AND ((sender_id = ? AND receiver_id = ?) OR (sender_id = ? AND receiver_id = ?))`
    )
    .get(messageId, userId, peerId, peerId, userId) as
    | { id: string; sender_id: string; receiver_id: string }
    | undefined;

  if (!row) {
    res.status(404).json({ error: 'Message not found.' });
    return;
  }
  if (row.sender_id !== userId) {
    res.status(403).json({ error: 'Only the sender can delete this message.' });
    return;
  }

  db.prepare('DELETE FROM messages WHERE id = ?').run(row.id);

  const eventPayload = {
    messageId: row.id,
    senderId: row.sender_id,
    receiverId: row.receiver_id,
  };
  sendToUser(peerId, 'chat:delete', eventPayload);
  sendToUser(userId, 'chat:delete', eventPayload);

  res.json({ ok: true, deletedId: row.id });
});

chatRouter.get('/calls', requireAuth, (req: AuthedRequest, res) => {
  const userId = req.user!.id;
  const rows = db
    .prepare(
      `SELECT c.*,
         cu.display_name AS caller_name, cu.avatar_url AS caller_avatar,
         ru.display_name AS callee_name, ru.avatar_url AS callee_avatar
       FROM calls c
       JOIN users cu ON cu.id = c.caller_id
       JOIN users ru ON ru.id = c.callee_id
       WHERE c.caller_id = ? OR c.callee_id = ?
       ORDER BY c.started_at DESC LIMIT 50`
    )
    .all(userId, userId);

  res.json({ calls: rows });
});

chatRouter.get('/notifications', requireAuth, (req: AuthedRequest, res) => {
  const now = Date.now();
  const rows = db
    .prepare(
      `SELECT n.*,
              a.username AS actor_username,
              a.display_name AS actor_display_name,
              a.avatar_url AS actor_avatar_url,
              a.is_premium AS actor_is_premium,
              a.premium_expires_at AS actor_premium_expires_at
       FROM notifications n
       LEFT JOIN users a ON a.id = n.actor_id
       WHERE n.user_id = ?
       ORDER BY n.created_at DESC
       LIMIT 80`
    )
    .all(req.user!.id) as Array<{
      id: string;
      user_id: string;
      actor_id: string | null;
      type: string;
      title: string;
      body: string;
      is_read: number;
      meta_json?: string;
      created_at: number;
      actor_username?: string | null;
      actor_display_name?: string | null;
      actor_avatar_url?: string | null;
      actor_is_premium?: number | null;
      actor_premium_expires_at?: number | null;
    }>;

  res.json({
    notifications: rows.map((n) => {
      let meta: Record<string, unknown> = {};
      if (n.meta_json) {
        try {
          meta = JSON.parse(n.meta_json) as Record<string, unknown>;
        } catch {
          meta = {};
        }
      }
      const actor =
        n.actor_id && n.actor_username
          ? {
              id: n.actor_id,
              username: n.actor_username,
              displayName: n.actor_display_name || n.actor_username,
              avatarUrl: n.actor_avatar_url || '',
              isPremium: Boolean(
                n.actor_is_premium &&
                  (!n.actor_premium_expires_at || n.actor_premium_expires_at > now)
              ),
            }
          : null;
      return {
        id: n.id,
        type: n.type,
        title: n.title,
        body: n.body,
        isRead: Boolean(n.is_read),
        actorId: n.actor_id,
        actor,
        meta,
        createdAt: n.created_at,
      };
    }),
  });
});

chatRouter.post('/notifications/read', requireAuth, (req: AuthedRequest, res) => {
  db.prepare('UPDATE notifications SET is_read = 1 WHERE user_id = ?').run(req.user!.id);
  res.json({ ok: true });
});
