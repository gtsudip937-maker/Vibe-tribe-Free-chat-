import { Router } from 'express';
import crypto from 'node:crypto';
import { db } from '../db.ts';
import { requireAuth, syncExpiredSubscriptions, type AuthedRequest } from '../authUtils.ts';
import { createNotification, sendToGroupMembers } from '../ws.ts';
import { canEditGroupSettings, canUseGroupTheme } from '../../src/lib/groupThemes.ts';
import { buildReplyPreview, parseReactionsMap, stripVoiceWaveToken, toggleReactionMap } from '../../src/lib/chatHelpers.ts';

export const groupsRouter = Router();

function isUserCurrentlyPremium(user: { is_premium?: number; premium_expires_at?: number | null; role?: string } | undefined): boolean {
  if (!user) return false;
  if (user.role === 'owner') return true;
  return Boolean(user.is_premium && (!user.premium_expires_at || user.premium_expires_at > Date.now()));
}

groupsRouter.get('/', requireAuth, (req: AuthedRequest, res) => {
  const userId = req.user!.id;
  syncExpiredSubscriptions(userId);

  const rows = db
    .prepare(
      `SELECT g.*,
              (SELECT COUNT(*) FROM group_members gm WHERE gm.group_id = g.id) as members_count,
              (SELECT gm2.role FROM group_members gm2 WHERE gm2.group_id = g.id AND gm2.user_id = ?) as my_role
       FROM groups g
       ORDER BY g.updated_at DESC`
    )
    .all(userId) as Array<{
    id: string;
    name: string;
    description: string;
    icon_url: string;
    cover_url: string;
    wallpaper_url: string;
    theme_id: string;
    bg_color: string;
    emoji: string;
    announcement: string;
    created_by: string;
    created_at: number;
    updated_at: number;
    members_count: number;
    my_role: 'admin' | 'member' | null;
  }>;

  const groups = rows.map((g) => {
    const lastMsg = db
      .prepare(
        `SELECT m.id, m.text, m.media_type, m.created_at, u.display_name
         FROM group_messages m
         JOIN users u ON u.id = m.sender_id
         WHERE m.group_id = ?
         ORDER BY m.created_at DESC
         LIMIT 1`
      )
      .get(g.id) as { id: string; text: string; media_type?: string; created_at: number; display_name: string } | undefined;

    return {
      id: g.id,
      name: g.name,
      description: g.description,
      iconUrl: g.icon_url,
      coverUrl: g.cover_url,
      wallpaperUrl: g.wallpaper_url,
      themeId: g.theme_id,
      bgColor: g.bg_color,
      emoji: g.emoji,
      announcement: g.announcement,
      createdBy: g.created_by,
      createdAt: g.created_at,
      updatedAt: g.updated_at,
      membersCount: g.members_count,
      myRole: g.my_role,
      lastMessage: lastMsg
        ? {
            id: lastMsg.id,
            text:
              lastMsg.media_type === 'audio'
                ? buildReplyPreview({ text: lastMsg.text, mediaType: 'audio' })
                : stripVoiceWaveToken(lastMsg.text) || (lastMsg.media_type ? `[${lastMsg.media_type}]` : ''),
            senderName: lastMsg.display_name,
            createdAt: lastMsg.created_at,
          }
        : null,
    };
  });

  res.json({ groups });
});

groupsRouter.post('/', requireAuth, (req: AuthedRequest, res) => {
  const userId = req.user!.id;
  syncExpiredSubscriptions(userId);
  const freshUser = db.prepare('SELECT is_premium, premium_expires_at, role FROM users WHERE id = ?').get(userId) as
    | { is_premium: number; premium_expires_at: number | null; role: string }
    | undefined;
  const isPrem = isUserCurrentlyPremium(freshUser);

  const { name, description, iconUrl, coverUrl, wallpaperUrl, themeId, bgColor, emoji, announcement, memberIds } = req.body as {
    name?: string;
    description?: string;
    iconUrl?: string;
    coverUrl?: string;
    wallpaperUrl?: string;
    themeId?: string;
    bgColor?: string;
    emoji?: string;
    announcement?: string;
    memberIds?: string[];
  };

  const cleanName = (name || '').trim().slice(0, 60);
  if (cleanName.length < 2) {
    res.status(400).json({ error: 'Group name must be at least 2 characters.' });
    return;
  }

  const chosenTheme = (themeId || 'dark-premium').trim();
  if (!canUseGroupTheme(chosenTheme, isPrem)) {
    res.status(403).json({ error: 'This Group Theme requires VIBE TRIBE Premium Membership.' });
    return;
  }

  const id = `grp_${crypto.randomUUID()}`;
  const now = Date.now();
  db.prepare(
    `INSERT INTO groups (id, name, description, icon_url, cover_url, wallpaper_url, theme_id, bg_color, emoji, announcement, created_by, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    id,
    cleanName,
    (description || '').trim().slice(0, 240),
    (iconUrl || '').trim().slice(0, 500),
    (coverUrl || '').trim().slice(0, 500),
    (wallpaperUrl || '').trim().slice(0, 500),
    chosenTheme,
    (bgColor || '#0B0F1E').trim().slice(0, 30),
    (emoji || '💬').trim().slice(0, 8),
    (announcement || '').trim().slice(0, 200),
    userId,
    now,
    now
  );

  db.prepare('INSERT INTO group_members (group_id, user_id, role, joined_at) VALUES (?, ?, ?, ?)').run(
    id,
    userId,
    'admin',
    now
  );

  if (Array.isArray(memberIds)) {
    for (const mid of memberIds.slice(0, 30)) {
      if (typeof mid === 'string' && mid !== userId) {
        const exists = db.prepare("SELECT id FROM users WHERE id = ? AND status = 'active'").get(mid);
        if (exists) {
          db.prepare('INSERT OR IGNORE INTO group_members (group_id, user_id, role, joined_at) VALUES (?, ?, ?, ?)').run(
            id,
            mid,
            'member',
            now
          );
          createNotification(mid, userId, 'group', 'Added to Group', `You were added to ${cleanName}`);
        }
      }
    }
  }

  res.status(201).json({ id });
});

groupsRouter.get('/:groupId', requireAuth, (req: AuthedRequest, res) => {
  const groupId = String(req.params.groupId);
  const userId = req.user!.id;
  syncExpiredSubscriptions();

  const groupRow = db.prepare('SELECT * FROM groups WHERE id = ?').get(groupId) as
    | {
        id: string;
        name: string;
        description: string;
        icon_url: string;
        cover_url: string;
        wallpaper_url: string;
        theme_id: string;
        bg_color: string;
        emoji: string;
        announcement: string;
        created_by: string;
        created_at: number;
        updated_at: number;
      }
    | undefined;

  if (!groupRow) {
    res.status(404).json({ error: 'Group not found.' });
    return;
  }

  let myMember = db
    .prepare('SELECT role FROM group_members WHERE group_id = ? AND user_id = ?')
    .get(groupId, userId) as { role: 'admin' | 'member' } | undefined;

  if (!myMember && (groupId === 'grp_vibe_lounge' || groupId === 'grp_creators_club')) {
    db.prepare('INSERT OR IGNORE INTO group_members (group_id, user_id, role, joined_at) VALUES (?, ?, ?, ?)').run(
      groupId,
      userId,
      'member',
      Date.now()
    );
    myMember = { role: 'member' };
  }

  const membersRows = db
    .prepare(
      `SELECT gm.role, gm.joined_at, u.id, u.username, u.display_name, u.custom_nickname, u.avatar_url, u.profile_frame, u.is_premium, u.premium_expires_at
       FROM group_members gm
       JOIN users u ON u.id = gm.user_id
       WHERE gm.group_id = ? AND u.status = 'active'
       ORDER BY CASE WHEN gm.role = 'admin' THEN 0 ELSE 1 END, gm.joined_at ASC`
    )
    .all(groupId) as Array<{
    role: 'admin' | 'member';
    joined_at: number;
    id: string;
    username: string;
    display_name: string;
    custom_nickname?: string;
    avatar_url: string;
    profile_frame: string;
    is_premium: number;
    premium_expires_at: number | null;
  }>;

  const messageRows = myMember
    ? (db
        .prepare(
          `SELECT * FROM (
             SELECT m.*, u.username, u.display_name, u.custom_nickname, u.avatar_url, u.is_premium, u.premium_expires_at
             FROM group_messages m
             JOIN users u ON u.id = m.sender_id
             WHERE m.group_id = ?
             ORDER BY m.created_at DESC
             LIMIT 500
           )
           ORDER BY created_at ASC`
        )
        .all(groupId) as Array<{
        id: string;
        group_id: string;
        sender_id: string;
        text: string;
        media_url: string;
        media_type: string;
        file_name: string;
        reply_to_id?: string;
        reply_preview?: string;
        reply_sender_name?: string;
        reactions_json?: string;
        created_at: number;
        username: string;
        display_name: string;
        custom_nickname?: string;
        avatar_url: string;
        is_premium: number;
        premium_expires_at: number | null;
      }>)
    : [];

  res.json({
    group: {
      id: groupRow.id,
      name: groupRow.name,
      description: groupRow.description,
      iconUrl: groupRow.icon_url,
      coverUrl: groupRow.cover_url,
      wallpaperUrl: groupRow.wallpaper_url,
      themeId: groupRow.theme_id,
      bgColor: groupRow.bg_color,
      emoji: groupRow.emoji,
      announcement: groupRow.announcement,
      createdBy: groupRow.created_by,
      createdAt: groupRow.created_at,
      updatedAt: groupRow.updated_at,
      membersCount: membersRows.length,
      myRole: myMember?.role ?? null,
    },
    members: membersRows.map((m) => ({
      userId: m.id,
      username: m.username,
      displayName: m.display_name,
      customNickname: m.custom_nickname || '',
      avatarUrl: m.avatar_url,
      profileFrame: m.profile_frame,
      isPremium: isUserCurrentlyPremium({ is_premium: m.is_premium, premium_expires_at: m.premium_expires_at }),
      role: m.role,
      joinedAt: m.joined_at,
    })),
    messages: messageRows.map((msg) => ({
      id: msg.id,
      groupId: msg.group_id,
      senderId: msg.sender_id,
      text: msg.text,
      mediaUrl: msg.media_url,
      mediaType: msg.media_type,
      fileName: msg.file_name,
      replyTo: msg.reply_to_id
        ? {
            id: msg.reply_to_id,
            text: msg.reply_preview || 'Message',
            senderName: msg.reply_sender_name || 'Member',
          }
        : null,
      reactions: parseReactionsMap(msg.reactions_json),
      createdAt: msg.created_at,
      sender: {
        id: msg.sender_id,
        username: msg.username,
        displayName: msg.display_name,
        customNickname: msg.custom_nickname || '',
        avatarUrl: msg.avatar_url,
        isPremium: isUserCurrentlyPremium({ is_premium: msg.is_premium, premium_expires_at: msg.premium_expires_at }),
      },
    })),
  });
});

groupsRouter.post('/:groupId/join', requireAuth, (req: AuthedRequest, res) => {
  const groupId = String(req.params.groupId);
  const exists = db.prepare('SELECT id FROM groups WHERE id = ?').get(groupId);
  if (!exists) {
    res.status(404).json({ error: 'Group not found.' });
    return;
  }
  db.prepare('INSERT OR IGNORE INTO group_members (group_id, user_id, role, joined_at) VALUES (?, ?, ?, ?)').run(
    groupId,
    req.user!.id,
    'member',
    Date.now()
  );
  res.json({ ok: true });
});

groupsRouter.post('/:groupId/members', requireAuth, (req: AuthedRequest, res) => {
  const groupId = String(req.params.groupId);
  const userId = req.user!.id;
  const member = db
    .prepare('SELECT role FROM group_members WHERE group_id = ? AND user_id = ?')
    .get(groupId, userId) as { role: string } | undefined;

  if (!canEditGroupSettings(member?.role)) {
    res.status(403).json({ error: 'Only group admins can add members to this group.' });
    return;
  }

  const { usernameOrId } = req.body as { usernameOrId?: string };
  const clean = (usernameOrId || '').trim().replace(/^@+/, '').toLowerCase();
  const target = db
    .prepare("SELECT id, display_name FROM users WHERE (id = ? OR lower(username) = ?) AND status = 'active'")
    .get(usernameOrId || '', clean) as { id: string; display_name: string } | undefined;

  if (!target) {
    res.status(404).json({ error: 'User not found.' });
    return;
  }

  db.prepare('INSERT OR IGNORE INTO group_members (group_id, user_id, role, joined_at) VALUES (?, ?, ?, ?)').run(
    groupId,
    target.id,
    'member',
    Date.now()
  );
  res.json({ ok: true, addedUserId: target.id });
});

groupsRouter.patch('/:groupId', requireAuth, (req: AuthedRequest, res) => {
  const groupId = String(req.params.groupId);
  const userId = req.user!.id;
  syncExpiredSubscriptions(userId);

  const member = db
    .prepare('SELECT role FROM group_members WHERE group_id = ? AND user_id = ?')
    .get(groupId, userId) as { role: string } | undefined;

  if (!canEditGroupSettings(member?.role)) {
    res.status(403).json({ error: 'Only group admins can edit shared group themes and settings.' });
    return;
  }

  const groupRow = db.prepare('SELECT * FROM groups WHERE id = ?').get(groupId) as
    | {
        id: string;
        name: string;
        description: string;
        icon_url: string;
        cover_url: string;
        wallpaper_url: string;
        theme_id: string;
        bg_color: string;
        emoji: string;
        announcement: string;
      }
    | undefined;
  if (!groupRow) {
    res.status(404).json({ error: 'Group not found.' });
    return;
  }

  const freshUser = db.prepare('SELECT is_premium, premium_expires_at, role FROM users WHERE id = ?').get(userId) as
    | { is_premium: number; premium_expires_at: number | null; role: string }
    | undefined;
  const isPrem = isUserCurrentlyPremium(freshUser);

  const {
    name,
    description,
    iconUrl,
    coverUrl,
    wallpaperUrl,
    themeId,
    bgColor,
    emoji,
    announcement,
  } = req.body as Record<string, string | undefined>;

  if (typeof themeId === 'string' && themeId !== groupRow.theme_id) {
    if (!canUseGroupTheme(themeId, isPrem)) {
      res.status(403).json({ error: 'Selected Group Theme requires VIBE TRIBE Premium Membership.' });
      return;
    }
  }

  const now = Date.now();
  const nextName = typeof name === 'string' && name.trim().length >= 2 ? name.trim().slice(0, 60) : groupRow.name;
  const nextDesc = typeof description === 'string' ? description.trim().slice(0, 240) : groupRow.description;
  const nextIcon = typeof iconUrl === 'string' ? iconUrl.trim().slice(0, 500) : groupRow.icon_url;
  const nextCover = typeof coverUrl === 'string' ? coverUrl.trim().slice(0, 500) : groupRow.cover_url;
  const nextWall = typeof wallpaperUrl === 'string' ? wallpaperUrl.trim().slice(0, 500) : groupRow.wallpaper_url;
  const nextTheme = typeof themeId === 'string' ? themeId.trim() : groupRow.theme_id;
  const nextBg = typeof bgColor === 'string' ? bgColor.trim().slice(0, 30) : groupRow.bg_color;
  const nextEmoji = typeof emoji === 'string' && emoji.trim() ? emoji.trim().slice(0, 8) : groupRow.emoji;
  const nextAnn = typeof announcement === 'string' ? announcement.trim().slice(0, 220) : groupRow.announcement;

  db.prepare(
    `UPDATE groups
     SET name = ?, description = ?, icon_url = ?, cover_url = ?, wallpaper_url = ?,
         theme_id = ?, bg_color = ?, emoji = ?, announcement = ?, updated_at = ?
     WHERE id = ?`
  ).run(nextName, nextDesc, nextIcon, nextCover, nextWall, nextTheme, nextBg, nextEmoji, nextAnn, now, groupId);

  const payload = {
    id: groupId,
    name: nextName,
    description: nextDesc,
    iconUrl: nextIcon,
    coverUrl: nextCover,
    wallpaperUrl: nextWall,
    themeId: nextTheme,
    bgColor: nextBg,
    emoji: nextEmoji,
    announcement: nextAnn,
    updatedAt: now,
  };

  sendToGroupMembers(groupId, 'group:updated', payload);
  res.json({ group: payload });
});

groupsRouter.post('/:groupId/messages', requireAuth, (req: AuthedRequest, res) => {
  const groupId = String(req.params.groupId);
  const user = req.user!;
  syncExpiredSubscriptions(user.id);

  const member = db
    .prepare('SELECT role FROM group_members WHERE group_id = ? AND user_id = ?')
    .get(groupId, user.id) as { role: string } | undefined;

  if (!member) {
    res.status(403).json({ error: 'Join this group first to send messages.' });
    return;
  }

  const { text, mediaUrl, mediaType, fileName, replyToId } = req.body as {
    text?: string;
    mediaUrl?: string;
    mediaType?: string;
    fileName?: string;
    replyToId?: string;
  };

  const cleanText = (text || '').trim().slice(0, 1500);
  const cleanMedia = (mediaUrl || '').trim().slice(0, 500);
  if (!cleanText && !cleanMedia) {
    res.status(400).json({ error: 'Type a message or attach media/GIF/emoji.' });
    return;
  }

  let resolvedReplyId = '';
  let resolvedReplyPreview = '';
  let resolvedReplySender = '';
  if (replyToId && typeof replyToId === 'string') {
    const target = db
      .prepare(
        `SELECT m.id, m.text, m.media_type, m.file_name, u.display_name
         FROM group_messages m
         JOIN users u ON u.id = m.sender_id
         WHERE m.id = ? AND m.group_id = ?`
      )
      .get(replyToId.trim(), groupId) as
      | { id: string; text: string; media_type: string; file_name: string; display_name: string }
      | undefined;
    if (target) {
      resolvedReplyId = target.id;
      resolvedReplyPreview = buildReplyPreview({
        text: target.text,
        mediaType: target.media_type,
        fileName: target.file_name,
      });
      resolvedReplySender = target.display_name;
    }
  }

  const id = `gmsg_${crypto.randomUUID()}`;
  const now = Date.now();
  db.prepare(
    `INSERT INTO group_messages (
       id, group_id, sender_id, text, media_url, media_type, file_name,
       reply_to_id, reply_preview, reply_sender_name, reactions_json, created_at
     ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, '{}', ?)`
  ).run(
    id,
    groupId,
    user.id,
    cleanText,
    cleanMedia,
    (mediaType || '').slice(0, 30),
    (fileName || '').slice(0, 120),
    resolvedReplyId,
    resolvedReplyPreview,
    resolvedReplySender,
    now
  );

  db.prepare('UPDATE groups SET updated_at = ? WHERE id = ?').run(now, groupId);

  const freshUser = db
    .prepare('SELECT username, display_name, custom_nickname, avatar_url, is_premium, premium_expires_at, role FROM users WHERE id = ?')
    .get(user.id) as {
    username: string;
    display_name: string;
    custom_nickname?: string;
    avatar_url: string;
    is_premium: number;
    premium_expires_at: number | null;
    role: string;
  };

  const message = {
    id,
    groupId,
    senderId: user.id,
    text: cleanText,
    mediaUrl: cleanMedia,
    mediaType: (mediaType || '').slice(0, 30),
    fileName: (fileName || '').slice(0, 120),
    replyTo: resolvedReplyId
      ? { id: resolvedReplyId, text: resolvedReplyPreview, senderName: resolvedReplySender }
      : null,
    reactions: {},
    createdAt: now,
    sender: {
      id: user.id,
      username: freshUser.username,
      displayName: freshUser.display_name,
      customNickname: freshUser.custom_nickname || '',
      avatarUrl: freshUser.avatar_url,
      isPremium: isUserCurrentlyPremium(freshUser),
    },
  };

  sendToGroupMembers(groupId, 'group:message', message);

  const groupMeta = db.prepare('SELECT name FROM groups WHERE id = ?').get(groupId) as { name: string } | undefined;
  const otherMembers = db
    .prepare('SELECT user_id FROM group_members WHERE group_id = ? AND user_id != ?')
    .all(groupId, user.id) as Array<{ user_id: string }>;
  const cleanPreview =
    mediaType === 'audio'
      ? buildReplyPreview({ text: cleanText, mediaType: 'audio' })
      : stripVoiceWaveToken(cleanText);
  const notifBody = cleanPreview
    ? cleanPreview.slice(0, 80)
    : `Shared a ${mediaType || 'file'}`;
  for (const m of otherMembers) {
    createNotification(
      m.user_id,
      user.id,
      'message',
      `${groupMeta?.name || 'Group'} · ${freshUser.display_name}`,
      notifBody,
      { groupId, chatTab: 'groups', messageId: id }
    );
  }

  res.status(201).json({ message });
});

groupsRouter.post('/:groupId/messages/:messageId/react', requireAuth, (req: AuthedRequest, res) => {
  const groupId = String(req.params.groupId);
  const messageId = String(req.params.messageId);
  const userId = req.user!.id;

  const member = db
    .prepare('SELECT role FROM group_members WHERE group_id = ? AND user_id = ?')
    .get(groupId, userId) as { role: string } | undefined;
  if (!member) {
    res.status(403).json({ error: 'Join this group first to react to messages.' });
    return;
  }

  const { emoji } = req.body as { emoji?: string };
  const cleanEmoji = (emoji || '').trim();
  if (!cleanEmoji || cleanEmoji.length > 16) {
    res.status(400).json({ error: 'Valid reaction emoji is required.' });
    return;
  }

  const row = db
    .prepare('SELECT id, sender_id, reactions_json FROM group_messages WHERE id = ? AND group_id = ?')
    .get(messageId, groupId) as { id: string; sender_id: string; reactions_json: string } | undefined;
  if (!row) {
    res.status(404).json({ error: 'Group message not found.' });
    return;
  }

  const updated = toggleReactionMap(parseReactionsMap(row.reactions_json), cleanEmoji, userId);
  db.prepare('UPDATE group_messages SET reactions_json = ? WHERE id = ?').run(JSON.stringify(updated), row.id);

  sendToGroupMembers(groupId, 'group:message_react', {
    groupId,
    messageId: row.id,
    reactions: updated,
  });

  if (
    row.sender_id !== userId &&
    Array.isArray(updated[cleanEmoji]) &&
    updated[cleanEmoji].includes(userId)
  ) {
    const reactor = db.prepare('SELECT display_name FROM users WHERE id = ?').get(userId) as
      | { display_name: string }
      | undefined;
    const grp = db.prepare('SELECT name FROM groups WHERE id = ?').get(groupId) as
      | { name: string }
      | undefined;
    createNotification(
      row.sender_id,
      userId,
      'message',
      `${grp?.name || 'Group'} · ${reactor?.display_name || 'Someone'} reacted ${cleanEmoji}`,
      'Reacted to your group message',
      { groupId, chatTab: 'groups', messageId: row.id }
    );
  }

  res.json({ messageId: row.id, reactions: updated });
});

groupsRouter.delete('/:groupId/messages/:messageId', requireAuth, (req: AuthedRequest, res) => {
  const groupId = String(req.params.groupId);
  const messageId = String(req.params.messageId);
  const userId = req.user!.id;

  const row = db
    .prepare('SELECT id, sender_id FROM group_messages WHERE id = ? AND group_id = ?')
    .get(messageId, groupId) as { id: string; sender_id: string } | undefined;
  if (!row) {
    res.status(404).json({ error: 'Group message not found.' });
    return;
  }
  if (row.sender_id !== userId) {
    res.status(403).json({ error: 'Only the message sender can delete this message.' });
    return;
  }

  db.prepare('DELETE FROM group_messages WHERE id = ?').run(row.id);
  sendToGroupMembers(groupId, 'group:message_delete', {
    groupId,
    messageId: row.id,
  });

  res.json({ ok: true, deletedId: row.id });
});
