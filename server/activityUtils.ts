import crypto from 'node:crypto';
import { db } from './db.ts';
import {
  computeActivitySummary,
  mergeAndSortActivityItems,
  type ActivityCategory,
  type UserActivityHistoryItem,
} from '../src/lib/activityHistory.ts';

export function recordUserActivity(input: {
  userId: string;
  category: ActivityCategory;
  action: string;
  title: string;
  details?: string;
  targetId?: string;
  targetType?: string;
  createdAt?: number;
}): void {
  if (!input.userId) return;
  try {
    db.prepare(
      `INSERT INTO user_activity_history
         (id, user_id, category, action, title, details, target_id, target_type, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      `act_${crypto.randomUUID()}`,
      input.userId,
      input.category,
      input.action.slice(0, 64),
      input.title.slice(0, 140),
      (input.details || '').slice(0, 280),
      (input.targetId || '').slice(0, 120),
      (input.targetType || '').slice(0, 48),
      input.createdAt || Date.now()
    );
  } catch {
    // Non-fatal history logging
  }
}

export function getUserActivityHistory(userId: string, limit = 250) {
  const savedRows = db
    .prepare(
      `SELECT id, category, action, title, details, target_id, target_type, created_at
       FROM user_activity_history
       WHERE user_id = ?
       ORDER BY created_at DESC
       LIMIT ?`
    )
    .all(userId, limit) as Array<{
      id: string;
      category: ActivityCategory;
      action: string;
      title: string;
      details: string;
      target_id: string;
      target_type: string;
      created_at: number;
    }>;

  const primary: UserActivityHistoryItem[] = savedRows.map((r) => ({
    id: r.id,
    category: r.category,
    action: r.action,
    title: r.title,
    details: r.details,
    targetId: r.target_id,
    targetType: r.target_type,
    createdAt: r.created_at,
  }));

  // Track actions already represented in savedRows via (action + targetId) so historical fallback never duplicates them
  const representedKeys = new Set<string>();
  for (const item of primary) {
    if (item.targetId) {
      representedKeys.add(`${item.action}:${item.targetId}`);
    }
  }

  const historical: UserActivityHistoryItem[] = [];

  // Historical posts / reels
  const postRows = db
    .prepare(
      'SELECT id, caption, is_reel, media_type, created_at FROM posts WHERE user_id = ? ORDER BY created_at DESC LIMIT 80'
    )
    .all(userId) as Array<{
      id: string;
      caption: string;
      is_reel: number;
      media_type: string;
      created_at: number;
    }>;
  for (const p of postRows) {
    if (representedKeys.has(`post_created:${p.id}`)) continue;
    const isReelItem = Boolean(p.is_reel || p.media_type === 'video');
    historical.push({
      id: `hist-post-${p.id}`,
      category: 'posts',
      action: 'post_created',
      title: isReelItem ? 'Published a Reel' : 'Published a Post',
      details: p.caption ? p.caption.slice(0, 120) : isReelItem ? 'Video / Photo Reel' : 'Photo Post',
      targetId: p.id,
      targetType: isReelItem ? 'reel' : 'post',
      createdAt: p.created_at,
    });
  }

  // Historical likes
  const likeRows = db
    .prepare(
      `SELECT l.post_id, l.created_at, p.caption, p.is_reel, u.username
       FROM post_likes l
       LEFT JOIN posts p ON p.id = l.post_id
       LEFT JOIN users u ON u.id = p.user_id
       WHERE l.user_id = ?
       ORDER BY l.created_at DESC
       LIMIT 80`
    )
    .all(userId) as Array<{
      post_id: string;
      created_at: number;
      caption: string | null;
      is_reel: number | null;
      username: string | null;
    }>;
  for (const l of likeRows) {
    if (representedKeys.has(`post_liked:${l.post_id}`)) continue;
    historical.push({
      id: `hist-like-${l.post_id}-${l.created_at}`,
      category: 'interactions',
      action: 'post_liked',
      title: l.is_reel ? 'Liked a Reel' : 'Liked a Post',
      details: l.username
        ? `@${l.username}${l.caption ? ` · ${l.caption.slice(0, 80)}` : ''}`
        : (l.caption || 'Liked content').slice(0, 100),
      targetId: l.post_id,
      targetType: l.is_reel ? 'reel' : 'post',
      createdAt: l.created_at,
    });
  }

  // Historical comments
  const commentRows = db
    .prepare(
      `SELECT c.id, c.post_id, c.text, c.created_at, u.username
       FROM post_comments c
       LEFT JOIN posts p ON p.id = c.post_id
       LEFT JOIN users u ON u.id = p.user_id
       WHERE c.user_id = ?
       ORDER BY c.created_at DESC
       LIMIT 80`
    )
    .all(userId) as Array<{
      id: string;
      post_id: string;
      text: string;
      created_at: number;
      username: string | null;
    }>;
  for (const c of commentRows) {
    if (representedKeys.has(`comment_created:${c.id}`)) continue;
    historical.push({
      id: `hist-comment-${c.id}`,
      category: 'interactions',
      action: 'comment_created',
      title: c.username ? `Commented on @${c.username}` : 'Commented on post',
      details: c.text.slice(0, 120),
      targetId: c.id,
      targetType: 'comment',
      createdAt: c.created_at,
    });
  }

  // Historical stories
  const storyRows = db
    .prepare(
      'SELECT id, caption, media_type, created_at FROM stories WHERE user_id = ? ORDER BY created_at DESC LIMIT 40'
    )
    .all(userId) as Array<{
      id: string;
      caption: string;
      media_type: string;
      created_at: number;
    }>;
  for (const s of storyRows) {
    if (representedKeys.has(`story_created:${s.id}`)) continue;
    historical.push({
      id: `hist-story-${s.id}`,
      category: 'posts',
      action: 'story_created',
      title: 'Added a 24h Story',
      details: s.caption ? s.caption.slice(0, 100) : s.media_type === 'video' ? 'Video story' : 'Photo story',
      targetId: s.id,
      targetType: 'story',
      createdAt: s.created_at,
    });
  }

  // Historical follows
  const followRows = db
    .prepare(
      `SELECT f.following_id, f.created_at, u.username, u.display_name
       FROM follows f
       LEFT JOIN users u ON u.id = f.following_id
       WHERE f.follower_id = ?
       ORDER BY f.created_at DESC
       LIMIT 80`
    )
    .all(userId) as Array<{
      following_id: string;
      created_at: number;
      username: string | null;
      display_name: string | null;
    }>;
  for (const f of followRows) {
    if (representedKeys.has(`user_followed:${f.following_id}`)) continue;
    historical.push({
      id: `hist-follow-${f.following_id}-${f.created_at}`,
      category: 'connections',
      action: 'user_followed',
      title: f.username ? `Followed @${f.username}` : 'Followed a creator',
      details: f.display_name || '',
      targetId: f.following_id,
      targetType: 'user',
      createdAt: f.created_at,
    });
  }

  // Historical calls
  const callRows = db
    .prepare(
      `SELECT c.id, c.caller_id, c.callee_id, c.call_type, c.status, c.duration_sec, c.started_at,
              u1.username AS caller_username, u2.username AS callee_username
       FROM calls c
       LEFT JOIN users u1 ON u1.id = c.caller_id
       LEFT JOIN users u2 ON u2.id = c.callee_id
       WHERE c.caller_id = ? OR c.callee_id = ?
       ORDER BY c.started_at DESC
       LIMIT 40`
    )
    .all(userId, userId) as Array<{
      id: string;
      caller_id: string;
      callee_id: string;
      call_type: string;
      status: string;
      duration_sec: number;
      started_at: number;
      caller_username: string | null;
      callee_username: string | null;
    }>;
  for (const call of callRows) {
    if (representedKeys.has(`call:${call.id}`)) continue;
    const isCaller = call.caller_id === userId;
    const peerName = isCaller ? call.callee_username : call.caller_username;
    historical.push({
      id: `hist-call-${call.id}`,
      category: 'account',
      action: 'call',
      title: `${call.call_type === 'video' ? 'Video' : 'Voice'} Call ${isCaller ? 'to' : 'from'} @${peerName || 'user'}`,
      details: `Status: ${call.status}${call.duration_sec > 0 ? ` · ${call.duration_sec}s` : ''}`,
      targetId: call.id,
      targetType: 'call',
      createdAt: call.started_at,
    });
  }

  // Historical transactions
  const txnRows = db
    .prepare(
      'SELECT id, purpose, plan_id, amount_paise, status, created_at FROM transactions WHERE user_id = ? ORDER BY created_at DESC LIMIT 40'
    )
    .all(userId) as Array<{
      id: string;
      purpose: string;
      plan_id: string;
      amount_paise: number;
      status: string;
      created_at: number;
    }>;
  for (const tx of txnRows) {
    if (representedKeys.has(`transaction:${tx.id}`)) continue;
    historical.push({
      id: `hist-txn-${tx.id}`,
      category: 'account',
      action: 'transaction',
      title: `Payment (${tx.plan_id || tx.purpose})`,
      details: `₹${Math.round((tx.amount_paise || 0) / 100)} · Status: ${tx.status}`,
      targetId: tx.id,
      targetType: 'transaction',
      createdAt: tx.created_at,
    });
  }

  // Historical security events (logins, password updates, username updates)
  const secRows = db
    .prepare(
      'SELECT id, event_type, details, created_at FROM security_logs WHERE user_id = ? ORDER BY created_at DESC LIMIT 60'
    )
    .all(userId) as Array<{
      id: string;
      event_type: string;
      details: string;
      created_at: number;
    }>;
  for (const s of secRows) {
    if (representedKeys.has(`security:${s.id}`)) continue;
    historical.push({
      id: `hist-sec-${s.id}`,
      category: 'account',
      action: s.event_type,
      title: s.event_type.replace(/_/g, ' ').replace(/\b\w/g, (ch) => ch.toUpperCase()),
      details: s.details || 'Account security activity',
      targetId: s.id,
      targetType: 'security',
      createdAt: s.created_at,
    });
  }

  const items = mergeAndSortActivityItems(primary, historical).slice(0, limit);
  return {
    items,
    summary: computeActivitySummary(items),
  };
}
