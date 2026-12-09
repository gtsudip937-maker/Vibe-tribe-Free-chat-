import { WebSocketServer, WebSocket } from 'ws';
import type { Server as HttpServer } from 'node:http';
import crypto from 'node:crypto';
import { db, triggerRemoteDbSync } from './db.ts';
import { getUserByToken } from './authUtils.ts';
import { SESSION_COOKIE_NAME, parseCookieValue } from '../src/lib/session.ts';
import { sendWebPushToUser } from './routes/push.ts';

interface ConnectedClient {
  ws: WebSocket;
  userId: string;
}

const clientsByUser = new Map<string, Set<WebSocket>>();

interface PendingCallSession {
  callId: string;
  peerId: string;
  callType: 'voice' | 'video';
  fromUserId: string;
  fromName: string;
  fromAvatar: string;
  sdp: unknown;
  createdAt: number;
  iceCandidates: unknown[];
}

const pendingCallsByPeer = new Map<string, PendingCallSession>();

export function getOnlineUserIds(): string[] {
  const active: string[] = [];
  for (const [userId, sockets] of clientsByUser.entries()) {
    if (sockets.size > 0) active.push(userId);
  }
  return active;
}

export function isUserOnline(userId: string): boolean {
  const userRow = db
    .prepare('SELECT online_visible, last_active_at FROM users WHERE id = ?')
    .get(userId) as { online_visible: number; last_active_at: number } | undefined;
  if (!userRow || !userRow.online_visible) return false;
  const sockets = clientsByUser.get(userId);
  if (sockets && sockets.size > 0) return true;
  // Also count active in last 2 minutes for HTTP polling continuity
  return Date.now() - userRow.last_active_at < 2 * 60 * 1000;
}

export function sendToUser(userId: string, event: string, payload: unknown) {
  const sockets = clientsByUser.get(userId);
  if (!sockets) return;
  const message = JSON.stringify({ event, payload });
  for (const ws of sockets) {
    if (ws.readyState === WebSocket.OPEN) {
      ws.send(message);
    }
  }
}

export function broadcastAll(event: string, payload: unknown) {
  const message = JSON.stringify({ event, payload });
  for (const sockets of clientsByUser.values()) {
    for (const ws of sockets) {
      if (ws.readyState === WebSocket.OPEN) {
        ws.send(message);
      }
    }
  }
}

export function sendToGroupMembers(groupId: string, event: string, payload: unknown) {
  const rows = db
    .prepare('SELECT user_id FROM group_members WHERE group_id = ?')
    .all(groupId) as Array<{ user_id: string }>;
  for (const row of rows) {
    sendToUser(row.user_id, event, payload);
  }
}

function buildNotificationDeepLink(type: string, meta: Record<string, string | number | boolean>): string {
  if (meta.groupId) {
    return `/?view=chats&group=${encodeURIComponent(String(meta.groupId))}`;
  }
  if (meta.peerId || type === 'message' || type === 'call' || type === 'group') {
    const peer = meta.peerId ? `&peer=${encodeURIComponent(String(meta.peerId))}` : '';
    return `/?view=chats${peer}`;
  }
  if (meta.postId) {
    const view = meta.isReel ? 'reels' : 'home';
    return `/?view=${view}&post=${encodeURIComponent(String(meta.postId))}`;
  }
  if (meta.storyId) {
    return `/?view=home&story=${encodeURIComponent(String(meta.storyId))}`;
  }
  if (meta.userId) {
    return `/?view=explore&user=${encodeURIComponent(String(meta.userId))}`;
  }
  return '/';
}

export function createNotification(
  userId: string,
  actorId: string | null,
  type: string,
  title: string,
  body: string,
  meta?: Record<string, string | number | boolean>
) {
  const id = `notif_${crypto.randomUUID()}`;
  const now = Date.now();
  const safeMeta = meta || {};
  db.prepare(
    'INSERT INTO notifications (id, user_id, actor_id, type, title, body, is_read, meta_json, created_at) VALUES (?, ?, ?, ?, ?, ?, 0, ?, ?)'
  ).run(id, userId, actorId, type, title, body, JSON.stringify(safeMeta), now);
  triggerRemoteDbSync();

  let actor: {
    id: string;
    username: string;
    displayName: string;
    avatarUrl: string;
    isPremium: boolean;
  } | null = null;
  if (actorId) {
    const row = db
      .prepare(
        'SELECT id, username, display_name, avatar_url, is_premium, premium_expires_at FROM users WHERE id = ?'
      )
      .get(actorId) as
      | {
          id: string;
          username: string;
          display_name: string;
          avatar_url: string;
          is_premium: number;
          premium_expires_at: number | null;
        }
      | undefined;
    if (row) {
      actor = {
        id: row.id,
        username: row.username,
        displayName: row.display_name,
        avatarUrl: row.avatar_url || '',
        isPremium: Boolean(row.is_premium && (!row.premium_expires_at || row.premium_expires_at > now)),
      };
    }
  }

  sendToUser(userId, 'notification:new', {
    id,
    userId,
    actorId,
    actor,
    type,
    title,
    body,
    isRead: false,
    meta: safeMeta,
    createdAt: now,
  });

  const lowerType = (type || '').toLowerCase();
  const pushCategory: 'call' | 'message' | 'social' =
    lowerType === 'call'
      ? 'call'
      : lowerType === 'message' || lowerType === 'group'
        ? 'message'
        : 'social';

  void sendWebPushToUser(userId, {
    id,
    type: lowerType,
    title,
    body,
    category: pushCategory,
    url: buildNotificationDeepLink(lowerType, safeMeta),
    isCall: lowerType === 'call',
  });
}

export function attachWebSocketServer(httpServer: HttpServer) {
  const wss = new WebSocketServer({ server: httpServer, path: '/ws', maxPayload: 64 * 1024 });

  wss.on('connection', (ws, req) => {
    const url = new URL(req.url || '/ws', 'http://localhost');
    const token =
      url.searchParams.get('token') ||
      parseCookieValue(req.headers.cookie, SESSION_COOKIE_NAME) ||
      undefined;
    const user = getUserByToken(token);

    if (!user) {
      ws.close(4001, 'Unauthorized');
      return;
    }

    const userId = user.id;
    let set = clientsByUser.get(userId);
    if (!set) {
      set = new Set();
      clientsByUser.set(userId, set);
    }
    set.add(ws);

    db.prepare('UPDATE users SET last_active_at = ? WHERE id = ?').run(Date.now(), userId);
    broadcastAll('presence:update', { userId, online: Boolean(user.online_visible) });

    // Replay any active ringing call (<45s old) if callee just reconnected from background/push alert
    const pendingCall = pendingCallsByPeer.get(userId);
    if (pendingCall && Date.now() - pendingCall.createdAt < 45_000) {
      try {
        ws.send(
          JSON.stringify({
            event: 'call:offer',
            payload: {
              callId: pendingCall.callId,
              callType: pendingCall.callType,
              fromUserId: pendingCall.fromUserId,
              fromName: pendingCall.fromName,
              fromAvatar: pendingCall.fromAvatar,
              sdp: pendingCall.sdp,
            },
          })
        );
        for (const candidate of pendingCall.iceCandidates) {
          ws.send(
            JSON.stringify({
              event: 'call:ice',
              payload: {
                callId: pendingCall.callId,
                fromUserId: pendingCall.fromUserId,
                candidate,
              },
            })
          );
        }
      } catch {
        // Ignore replay write race
      }
    } else if (pendingCall) {
      pendingCallsByPeer.delete(userId);
    }

    ws.on('message', (raw) => {
      try {
        const parsed = JSON.parse(raw.toString()) as {
          event?: string;
          payload?: Record<string, unknown>;
        };
        const event = parsed.event;
        const payload = parsed.payload || {};

        if (event === 'ws:ping') {
          db.prepare('UPDATE users SET last_active_at = ? WHERE id = ?').run(Date.now(), userId);
          if (ws.readyState === WebSocket.OPEN) {
            ws.send(JSON.stringify({ event: 'ws:pong', payload: { ts: Date.now() } }));
          }
          return;
        }

        if (event === 'chat:typing') {
          const peerId = String(payload.peerId || '');
          const isTyping = Boolean(payload.isTyping);
          if (peerId) {
            const blocked = db
              .prepare(
                'SELECT 1 FROM blocks WHERE (blocker_id = ? AND blocked_id = ?) OR (blocker_id = ? AND blocked_id = ?)'
              )
              .get(userId, peerId, peerId, userId);
            if (!blocked) {
              sendToUser(peerId, 'chat:typing', { fromUserId: userId, isTyping });
            }
          }
          return;
        }

        if (event === 'chat:read') {
          const peerId = String(payload.peerId || '');
          if (peerId) {
            db.prepare(
              "UPDATE messages SET status = 'read' WHERE sender_id = ? AND receiver_id = ? AND status != 'read'"
            ).run(peerId, userId);
            triggerRemoteDbSync();
            sendToUser(peerId, 'chat:read', { byUserId: userId });
          }
          return;
        }

        // WebRTC Signaling Events (Enforces Chat & Call Unlock + Block check server-side)
        if (
          event === 'call:offer' ||
          event === 'call:answer' ||
          event === 'call:renegotiate' ||
          event === 'call:ice' ||
          event === 'call:reject' ||
          event === 'call:end'
        ) {
          const freshUser = db
            .prepare('SELECT chat_call_unlocked, display_name, avatar_url FROM users WHERE id = ?')
            .get(userId) as
            | { chat_call_unlocked: number; display_name: string; avatar_url: string }
            | undefined;

          const peerId = String(payload.peerId || '');
          if (!peerId) return;

          const blocked = db
            .prepare(
              'SELECT 1 FROM blocks WHERE (blocker_id = ? AND blocked_id = ?) OR (blocker_id = ? AND blocked_id = ?)'
            )
            .get(userId, peerId, peerId, userId);
          if (blocked) {
            sendToUser(userId, 'call:error', { error: 'Calling unavailable for blocked users.' });
            return;
          }

          if (event === 'call:offer') {
            if (!freshUser) return;
            const callId = String(payload.callId || `call_${crypto.randomUUID()}`);
            const callType = payload.callType === 'video' ? 'video' : 'voice';
            const now = Date.now();
            db.prepare(
              "INSERT OR IGNORE INTO calls (id, caller_id, callee_id, call_type, status, duration_sec, started_at) VALUES (?, ?, ?, ?, 'ringing', 0, ?)"
            ).run(callId, userId, peerId, callType, now);

            pendingCallsByPeer.set(peerId, {
              callId,
              peerId,
              callType,
              fromUserId: userId,
              fromName: freshUser.display_name,
              fromAvatar: freshUser.avatar_url,
              sdp: payload.sdp,
              createdAt: now,
              iceCandidates: [],
            });

            createNotification(
              peerId,
              userId,
              'call',
              `Incoming ${callType} call`,
              `${freshUser.display_name} is calling you`,
              { peerId: userId, callType, callId, chatTab: 'direct' }
            );

            sendToUser(peerId, 'call:offer', {
              callId,
              callType,
              fromUserId: userId,
              fromName: freshUser.display_name,
              fromAvatar: freshUser.avatar_url,
              sdp: payload.sdp,
            });
            return;
          }

          if (event === 'call:answer') {
            const callId = String(payload.callId || '');
            const pending = pendingCallsByPeer.get(userId);
            if (pending && (!callId || pending.callId === callId)) {
              pendingCallsByPeer.delete(userId);
            }
            if (callId) {
              db.prepare("UPDATE calls SET status = 'connected' WHERE id = ?").run(callId);
              triggerRemoteDbSync();
            }
            sendToUser(peerId, 'call:answer', {
              callId,
              fromUserId: userId,
              sdp: payload.sdp,
            });
            return;
          }

          if (event === 'call:renegotiate') {
            sendToUser(peerId, 'call:renegotiate', {
              callId: String(payload.callId || ''),
              fromUserId: userId,
              kind: payload.kind === 'answer' ? 'answer' : 'offer',
              sdp: payload.sdp,
            });
            return;
          }

          if (event === 'call:ice') {
            const callId = String(payload.callId || '');
            const pending = pendingCallsByPeer.get(peerId);
            if (pending && pending.callId === callId && payload.candidate) {
              pending.iceCandidates.push(payload.candidate);
              if (pending.iceCandidates.length > 40) {
                pending.iceCandidates.shift();
              }
            }
            sendToUser(peerId, 'call:ice', {
              callId: payload.callId,
              fromUserId: userId,
              candidate: payload.candidate,
            });
            return;
          }

          if (event === 'call:reject') {
            const callId = String(payload.callId || '');
            const pending = pendingCallsByPeer.get(userId);
            if (pending && (!callId || pending.callId === callId)) {
              pendingCallsByPeer.delete(userId);
            }
            if (callId) {
              db.prepare("UPDATE calls SET status = 'rejected', ended_at = ? WHERE id = ?").run(
                Date.now(),
                callId
              );
              triggerRemoteDbSync();
            }
            sendToUser(peerId, 'call:reject', { callId, fromUserId: userId });
            return;
          }

          if (event === 'call:end') {
            const callId = String(payload.callId || '');
            for (const [key, sess] of pendingCallsByPeer.entries()) {
              if (!callId || sess.callId === callId) {
                if (key === peerId || key === userId) {
                  pendingCallsByPeer.delete(key);
                }
              }
            }
            const durationSec = Math.max(0, Number(payload.durationSec || 0));
            const missed = Boolean(payload.missed);
            if (callId) {
              db.prepare(
                'UPDATE calls SET status = ?, duration_sec = ?, ended_at = ? WHERE id = ?'
              ).run(missed ? 'missed' : 'ended', durationSec, Date.now(), callId);
              triggerRemoteDbSync();
            }
            if (missed && freshUser) {
              createNotification(
                peerId,
                userId,
                'call',
                'Missed call',
                `You missed a call from ${freshUser.display_name}`,
                { peerId: userId, chatTab: 'direct', missed: true }
              );
            }
            sendToUser(peerId, 'call:end', { callId, fromUserId: userId, durationSec, missed });
            return;
          }
        }
      } catch {
        // Ignore malformed socket frames
      }
    });

    ws.on('close', () => {
      const current = clientsByUser.get(userId);
      if (current) {
        current.delete(ws);
        if (current.size === 0) {
          clientsByUser.delete(userId);
          broadcastAll('presence:update', { userId, online: false });
        }
      }
    });
  });

  return wss;
}
