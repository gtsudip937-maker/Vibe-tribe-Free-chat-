import { Router } from 'express';
import crypto from 'node:crypto';
import { db, triggerRemoteDbSync } from '../db.ts';
import { optionalAuth, requireAuth, sanitizeUserPublic, type AuthedRequest, type AuthUser } from '../authUtils.ts';
import {
  DEFAULT_SAVE_COLLECTION,
  MAX_PINNED_POSTS,
  NOTE_TTL_MS,
  canPinAnotherPost,
  sanitizeCollectionName,
  validateHighlightInput,
  validateNoteInput,
} from '../../src/lib/instagramFeatures.ts';

export const instagramRouter = Router();

// --- Saved Posts & Collections (Bookmarks) ---

instagramRouter.get('/saved/ids', requireAuth, (req: AuthedRequest, res) => {
  const userId = req.user!.id;
  const rows = db
    .prepare('SELECT post_id, collection_name FROM saved_posts WHERE user_id = ?')
    .all(userId) as Array<{ post_id: string; collection_name: string }>;
  const collections = Array.from(new Set(rows.map((r) => r.collection_name || DEFAULT_SAVE_COLLECTION)));
  res.json({
    savedIds: rows.map((r) => r.post_id),
    collectionsByPost: Object.fromEntries(rows.map((r) => [r.post_id, r.collection_name || DEFAULT_SAVE_COLLECTION])),
    collections,
  });
});

instagramRouter.get('/saved', requireAuth, (req: AuthedRequest, res) => {
  const userId = req.user!.id;
  const collection = typeof req.query.collection === 'string' ? req.query.collection.trim() : '';
  const whereCol = collection && collection !== DEFAULT_SAVE_COLLECTION ? 'AND sp.collection_name = ?' : '';
  const params = collection && collection !== DEFAULT_SAVE_COLLECTION ? [userId, userId, collection] : [userId, userId];

  const rows = db
    .prepare(
      `SELECT p.*, sp.collection_name, sp.created_at AS saved_at,
              u.username, u.display_name, u.avatar_url, u.is_premium, u.premium_expires_at, u.vip_badge,
              (SELECT COUNT(*) FROM post_likes pl WHERE pl.post_id = p.id) AS likes_count,
              (SELECT COUNT(*) FROM post_comments pc WHERE pc.post_id = p.id) AS comments_count
       FROM saved_posts sp
       JOIN posts p ON p.id = sp.post_id
       JOIN users u ON u.id = p.user_id
       WHERE sp.user_id = ? AND (COALESCE(p.is_archived, 0) = 0 OR p.user_id = ?) ${whereCol}
       ORDER BY sp.created_at DESC
       LIMIT 100`
    )
    .all(...params) as Array<Record<string, unknown>>;

  const collectionRows = db
    .prepare('SELECT DISTINCT collection_name FROM saved_posts WHERE user_id = ? ORDER BY collection_name ASC')
    .all(userId) as Array<{ collection_name: string }>;

  res.json({
    collections: [DEFAULT_SAVE_COLLECTION, ...collectionRows.map((c) => c.collection_name).filter((n) => n && n !== DEFAULT_SAVE_COLLECTION)],
    posts: rows.map((r) => ({
      id: r.id,
      userId: r.user_id,
      caption: r.caption,
      mediaUrl: r.media_url,
      mediaType: r.media_type,
      category: r.category,
      collectionName: r.collection_name || DEFAULT_SAVE_COLLECTION,
      savedAt: r.saved_at,
      likesCount: Number(r.likes_count || 0),
      commentsCount: Number(r.comments_count || 0),
      createdAt: r.created_at,
      author: {
        id: r.user_id,
        username: r.username,
        displayName: r.display_name,
        avatarUrl: r.avatar_url,
        isPremium: Boolean(r.is_premium && (!r.premium_expires_at || Number(r.premium_expires_at) > Date.now())),
      },
    })),
  });
});

instagramRouter.post('/saved/:postId', requireAuth, (req: AuthedRequest, res) => {
  const userId = req.user!.id;
  const postId = String(req.params.postId || '').trim();
  const { collectionName, action } = (req.body || {}) as { collectionName?: string; action?: 'save' | 'unsave' | 'toggle' };

  const exists = db.prepare('SELECT id FROM posts WHERE id = ?').get(postId);
  if (!exists) {
    res.status(404).json({ error: 'Post not found.' });
    return;
  }

  const existing = db
    .prepare('SELECT post_id, collection_name FROM saved_posts WHERE user_id = ? AND post_id = ?')
    .get(userId, postId) as { post_id: string; collection_name: string } | undefined;

  const col = sanitizeCollectionName(collectionName);
  const mode = action || (collectionName ? 'save' : 'toggle');

  if (mode === 'unsave' || (mode === 'toggle' && existing)) {
    db.prepare('DELETE FROM saved_posts WHERE user_id = ? AND post_id = ?').run(userId, postId);
    res.json({ saved: false, collectionName: '' });
    return;
  }

  db.prepare(
    `INSERT OR REPLACE INTO saved_posts (user_id, post_id, collection_name, created_at)
     VALUES (?, ?, ?, ?)`
  ).run(userId, postId, col, Date.now());
  triggerRemoteDbSync(400);
  res.json({ saved: true, collectionName: col });
});

// --- Archived Posts ---

instagramRouter.get('/archived', requireAuth, (req: AuthedRequest, res) => {
  const userId = req.user!.id;
  const rows = db
    .prepare(
      `SELECT p.*,
              (SELECT COUNT(*) FROM post_likes pl WHERE pl.post_id = p.id) AS likes_count,
              (SELECT COUNT(*) FROM post_comments pc WHERE pc.post_id = p.id) AS comments_count
       FROM posts p
       WHERE p.user_id = ? AND p.is_archived = 1
       ORDER BY p.created_at DESC
       LIMIT 100`
    )
    .all(userId) as Array<Record<string, unknown>>;

  res.json({
    posts: rows.map((r) => ({
      id: r.id,
      userId: r.user_id,
      caption: r.caption,
      mediaUrl: r.media_url,
      mediaType: r.media_type,
      likesCount: Number(r.likes_count || 0),
      commentsCount: Number(r.comments_count || 0),
      createdAt: r.created_at,
    })),
  });
});

// --- Post Controls: Edit Caption, Pin (max 3), Hide Likes, Disable Comments, Archive ---

instagramRouter.patch('/posts/:postId/controls', requireAuth, (req: AuthedRequest, res) => {
  const userId = req.user!.id;
  const postId = String(req.params.postId || '').trim();
  const post = db
    .prepare('SELECT id, user_id, caption, is_pinned, pinned_at, hide_likes, comments_disabled, is_archived, edited_at FROM posts WHERE id = ?')
    .get(postId) as
    | {
        id: string;
        user_id: string;
        caption: string;
        is_pinned: number;
        pinned_at: number;
        hide_likes: number;
        comments_disabled: number;
        is_archived: number;
        edited_at: number;
      }
    | undefined;

  if (!post) {
    res.status(404).json({ error: 'Post not found.' });
    return;
  }
  if (post.user_id !== userId && req.user!.role !== 'owner') {
    res.status(403).json({ error: 'Only the post author can update these settings.' });
    return;
  }

  const body = (req.body || {}) as {
    caption?: string;
    isPinned?: boolean;
    hideLikes?: boolean;
    commentsDisabled?: boolean;
    isArchived?: boolean;
  };

  let nextPinned = post.is_pinned;
  let nextPinnedAt = Number(post.pinned_at || 0);
  if (typeof body.isPinned === 'boolean') {
    if (body.isPinned) {
      const pinnedCountRow = db
        .prepare('SELECT COUNT(*) AS c FROM posts WHERE user_id = ? AND is_pinned = 1 AND id != ?')
        .get(post.user_id, postId) as { c: number };
      if (!canPinAnotherPost(Number(pinnedCountRow.c || 0), Boolean(post.is_pinned))) {
        res.status(400).json({ error: `You can pin up to ${MAX_PINNED_POSTS} posts to your profile.` });
        return;
      }
      nextPinned = 1;
      nextPinnedAt = Date.now();
    } else {
      nextPinned = 0;
      nextPinnedAt = 0;
    }
  }

  const nextCaption = typeof body.caption === 'string' ? body.caption.trim().slice(0, 1000) : post.caption;
  const captionChanged = typeof body.caption === 'string' && nextCaption !== post.caption;
  const nextEditedAt = captionChanged ? Date.now() : post.edited_at;
  const nextHideLikes = typeof body.hideLikes === 'boolean' ? (body.hideLikes ? 1 : 0) : post.hide_likes;
  const nextCommentsDisabled =
    typeof body.commentsDisabled === 'boolean' ? (body.commentsDisabled ? 1 : 0) : post.comments_disabled;
  const nextArchived = typeof body.isArchived === 'boolean' ? (body.isArchived ? 1 : 0) : post.is_archived;

  db.prepare(
    `UPDATE posts
     SET caption = ?, edited_at = ?, is_pinned = ?, pinned_at = CASE WHEN ? = 1 THEN ? ELSE 0 END,
         hide_likes = ?, comments_disabled = ?, is_archived = ?
     WHERE id = ?`
  ).run(nextCaption, nextEditedAt, nextPinned, nextPinned, nextPinnedAt, nextHideLikes, nextCommentsDisabled, nextArchived, postId);

  triggerRemoteDbSync(400);
  res.json({
    ok: true,
    post: {
      id: postId,
      caption: nextCaption,
      editedAt: nextEditedAt,
      isPinned: Boolean(nextPinned),
      hideLikes: Boolean(nextHideLikes),
      commentsDisabled: Boolean(nextCommentsDisabled),
      isArchived: Boolean(nextArchived),
    },
  });
});

// Get post controls metadata map for Feed/Reels cards
instagramRouter.get('/posts-meta', optionalAuth, (req: AuthedRequest, res) => {
  const viewerId = req.user?.id || '';
  const rows = db
    .prepare(
      `SELECT id, is_pinned, hide_likes, comments_disabled, is_archived, edited_at, audience
       FROM posts
       WHERE (COALESCE(is_archived, 0) = 0 OR user_id = ?)
         AND (is_pinned = 1 OR hide_likes = 1 OR comments_disabled = 1 OR is_archived = 1 OR edited_at > 0)`
    )
    .all(viewerId) as Array<{
    id: string;
    is_pinned: number;
    hide_likes: number;
    comments_disabled: number;
    is_archived: number;
    edited_at: number;
    audience: string;
  }>;
  const meta: Record<
    string,
    {
      isPinned: boolean;
      hideLikes: boolean;
      commentsDisabled: boolean;
      isArchived: boolean;
      editedAt: number;
      audience: string;
    }
  > = {};
  for (const r of rows) {
    meta[r.id] = {
      isPinned: Boolean(r.is_pinned),
      hideLikes: Boolean(r.hide_likes),
      commentsDisabled: Boolean(r.comments_disabled),
      isArchived: Boolean(r.is_archived),
      editedAt: Number(r.edited_at || 0),
      audience: r.audience || 'everyone',
    };
  }
  res.json({ meta });
});

// --- Comment Likes ---

instagramRouter.get('/comments/likes/:postId', optionalAuth, (req: AuthedRequest, res) => {
  const postId = String(req.params.postId || '').trim();
  const userId = req.user?.id || '';
  const rows = db
    .prepare(
      `SELECT cl.comment_id, COUNT(*) AS likes_count,
              MAX(CASE WHEN cl.user_id = ? THEN 1 ELSE 0 END) AS liked_by_me
       FROM comment_likes cl
       JOIN post_comments pc ON pc.id = cl.comment_id
       WHERE pc.post_id = ?
       GROUP BY cl.comment_id`
    )
    .all(userId, postId) as Array<{ comment_id: string; likes_count: number; liked_by_me: number }>;

  const likes: Record<string, { count: number; likedByMe: boolean }> = {};
  for (const r of rows) {
    likes[r.comment_id] = { count: Number(r.likes_count || 0), likedByMe: Boolean(r.liked_by_me) };
  }
  res.json({ likes });
});

instagramRouter.post('/comments/:commentId/like', requireAuth, (req: AuthedRequest, res) => {
  const userId = req.user!.id;
  const commentId = String(req.params.commentId || '').trim();
  const comment = db.prepare('SELECT id FROM post_comments WHERE id = ?').get(commentId);
  if (!comment) {
    res.status(404).json({ error: 'Comment not found.' });
    return;
  }

  const existing = db
    .prepare('SELECT 1 FROM comment_likes WHERE comment_id = ? AND user_id = ?')
    .get(commentId, userId);

  if (existing) {
    db.prepare('DELETE FROM comment_likes WHERE comment_id = ? AND user_id = ?').run(commentId, userId);
  } else {
    db.prepare('INSERT INTO comment_likes (comment_id, user_id, created_at) VALUES (?, ?, ?)').run(
      commentId,
      userId,
      Date.now()
    );
  }

  const count = (
    db.prepare('SELECT COUNT(*) AS c FROM comment_likes WHERE comment_id = ?').get(commentId) as { c: number }
  ).c;
  res.json({ likedByMe: !existing, count: Number(count || 0) });
});

// --- Instagram Notes (24-hour floating thought bubbles above DMs) ---

instagramRouter.get('/notes', requireAuth, (req: AuthedRequest, res) => {
  const userId = req.user!.id;
  const now = Date.now();
  db.prepare('DELETE FROM user_notes WHERE expires_at <= ?').run(now);

  const rows = db
    .prepare(
      `SELECT n.*, u.username, u.display_name, u.avatar_url, u.is_premium, u.premium_expires_at
       FROM user_notes n
       JOIN users u ON u.id = n.user_id
       WHERE n.expires_at > ?
         AND (
           n.user_id = ?
           OR n.user_id IN (SELECT following_id FROM follows WHERE follower_id = ?)
           OR n.user_id IN (SELECT follower_id FROM follows WHERE following_id = ?)
         )
       ORDER BY CASE WHEN n.user_id = ? THEN 0 ELSE 1 END, n.created_at DESC
       LIMIT 40`
    )
    .all(now, userId, userId, userId, userId) as Array<{
    user_id: string;
    text: string;
    mood_emoji: string;
    song_title: string;
    expires_at: number;
    created_at: number;
    username: string;
    display_name: string;
    avatar_url: string;
    is_premium: number;
    premium_expires_at: number | null;
  }>;

  const notes = rows.map((r) => ({
    userId: r.user_id,
    text: r.text,
    moodEmoji: r.mood_emoji,
    songTitle: r.song_title,
    expiresAt: r.expires_at,
    createdAt: r.created_at,
    isMine: r.user_id === userId,
    user: {
      id: r.user_id,
      username: r.username,
      displayName: r.display_name,
      avatarUrl: r.avatar_url,
      isPremium: Boolean(r.is_premium && (!r.premium_expires_at || r.premium_expires_at > now)),
    },
  }));

  res.json({
    myNote: notes.find((n) => n.isMine) || null,
    notes: notes.filter((n) => !n.isMine),
  });
});

instagramRouter.put('/notes', requireAuth, (req: AuthedRequest, res) => {
  const userId = req.user!.id;
  const check = validateNoteInput(req.body || {});
  if (!check.valid) {
    res.status(400).json({ error: check.error || 'Invalid note.' });
    return;
  }
  const now = Date.now();
  const expiresAt = now + NOTE_TTL_MS;
  db.prepare(
    `INSERT OR REPLACE INTO user_notes (user_id, text, mood_emoji, song_title, expires_at, created_at)
     VALUES (?, ?, ?, ?, ?, ?)`
  ).run(userId, check.text, check.moodEmoji, check.songTitle, expiresAt, now);
  triggerRemoteDbSync(400);
  res.json({
    note: {
      userId,
      text: check.text,
      moodEmoji: check.moodEmoji,
      songTitle: check.songTitle,
      expiresAt,
      createdAt: now,
      isMine: true,
    },
  });
});

instagramRouter.delete('/notes', requireAuth, (req: AuthedRequest, res) => {
  db.prepare('DELETE FROM user_notes WHERE user_id = ?').run(req.user!.id);
  triggerRemoteDbSync(400);
  res.json({ ok: true });
});

// --- Close Friends List (Green Ring Audience) ---

instagramRouter.get('/close-friends', requireAuth, (req: AuthedRequest, res) => {
  const ownerId = req.user!.id;
  const rows = db
    .prepare(
      `SELECT u.* FROM close_friends cf
       JOIN users u ON u.id = cf.friend_id
       WHERE cf.owner_id = ? AND u.status = 'active'
       ORDER BY cf.created_at DESC`
    )
    .all(ownerId) as unknown as AuthUser[];

  res.json({
    friendIds: rows.map((u) => u.id),
    friends: rows.map((u) => sanitizeUserPublic(u, false, false)),
  });
});

instagramRouter.post('/close-friends/:friendId', requireAuth, (req: AuthedRequest, res) => {
  const ownerId = req.user!.id;
  const friendId = String(req.params.friendId || '').trim();
  if (!friendId || friendId === ownerId) {
    res.status(400).json({ error: 'Valid friend user ID is required.' });
    return;
  }
  const existing = db
    .prepare('SELECT 1 FROM close_friends WHERE owner_id = ? AND friend_id = ?')
    .get(ownerId, friendId);
  if (existing) {
    db.prepare('DELETE FROM close_friends WHERE owner_id = ? AND friend_id = ?').run(ownerId, friendId);
    res.json({ isCloseFriend: false });
    return;
  }
  const target = db.prepare("SELECT id FROM users WHERE id = ? AND status = 'active'").get(friendId);
  if (!target) {
    res.status(404).json({ error: 'User not found.' });
    return;
  }
  db.prepare('INSERT INTO close_friends (owner_id, friend_id, created_at) VALUES (?, ?, ?)').run(
    ownerId,
    friendId,
    Date.now()
  );
  triggerRemoteDbSync(400);
  res.json({ isCloseFriend: true });
});

// --- Story Highlights (Permanent Profile Highlight Circles) ---

instagramRouter.get('/highlights/:userId', optionalAuth, (req: AuthedRequest, res) => {
  const targetUserId = String(req.params.userId || '').trim();
  const rows = db
    .prepare('SELECT * FROM story_highlights WHERE user_id = ? ORDER BY created_at DESC LIMIT 30')
    .all(targetUserId) as Array<{
    id: string;
    user_id: string;
    title: string;
    cover_url: string;
    cover_emoji: string;
    created_at: number;
  }>;

  const getItems = db.prepare(
    `SELECT s.id, s.media_url, s.media_type, s.caption, s.created_at
     FROM story_highlight_items hi
     LEFT JOIN stories s ON s.id = hi.story_id
     WHERE hi.highlight_id = ?
     ORDER BY hi.added_at ASC`
  );

  res.json({
    highlights: rows.map((h) => ({
      id: h.id,
      userId: h.user_id,
      title: h.title,
      coverUrl: h.cover_url,
      coverEmoji: h.cover_emoji || '✨',
      createdAt: h.created_at,
      items: (getItems.all(h.id) as Array<{ id: string | null; media_url: string | null; media_type: string | null; caption: string | null; created_at: number | null }>)
        .filter((x) => x.id)
        .map((x) => ({
          id: x.id,
          mediaUrl: x.media_url || '',
          mediaType: x.media_type || 'image',
          caption: x.caption || '',
          createdAt: x.created_at || h.created_at,
        })),
    })),
  });
});

instagramRouter.post('/highlights', requireAuth, (req: AuthedRequest, res) => {
  const userId = req.user!.id;
  const check = validateHighlightInput(req.body || {});
  if (!check.valid) {
    res.status(400).json({ error: check.error || 'Invalid highlight.' });
    return;
  }
  const id = `hl_${crypto.randomUUID()}`;
  const now = Date.now();
  db.prepare(
    `INSERT INTO story_highlights (id, user_id, title, cover_url, cover_emoji, created_at)
     VALUES (?, ?, ?, ?, ?, ?)`
  ).run(id, userId, check.title, check.coverUrl, check.coverEmoji, now);

  const storyIds = Array.isArray((req.body || {}).storyIds) ? (req.body.storyIds as unknown[]) : [];
  const addItem = db.prepare(
    'INSERT OR IGNORE INTO story_highlight_items (highlight_id, story_id, added_at) VALUES (?, ?, ?)'
  );
  const checkStory = db.prepare('SELECT id FROM stories WHERE id = ? AND user_id = ?');
  for (const sid of storyIds.slice(0, 30)) {
    if (typeof sid === 'string' && checkStory.get(sid, userId)) {
      addItem.run(id, sid, now);
    }
  }
  triggerRemoteDbSync(400);
  res.status(201).json({
    highlight: { id, userId, title: check.title, coverUrl: check.coverUrl, coverEmoji: check.coverEmoji, createdAt: now, items: [] },
  });
});

instagramRouter.delete('/highlights/:highlightId', requireAuth, (req: AuthedRequest, res) => {
  const highlightId = String(req.params.highlightId || '').trim();
  const row = db
    .prepare('SELECT id, user_id FROM story_highlights WHERE id = ?')
    .get(highlightId) as { id: string; user_id: string } | undefined;
  if (!row) {
    res.status(404).json({ error: 'Highlight not found.' });
    return;
  }
  if (row.user_id !== req.user!.id && req.user!.role !== 'owner') {
    res.status(403).json({ error: 'Not authorized to delete this highlight.' });
    return;
  }
  db.prepare('DELETE FROM story_highlights WHERE id = ?').run(highlightId);
  triggerRemoteDbSync(400);
  res.json({ ok: true });
});

// --- Recent Search History ---

instagramRouter.get('/search-history', requireAuth, (req: AuthedRequest, res) => {
  const rows = db
    .prepare('SELECT id, query, created_at FROM search_history WHERE user_id = ? ORDER BY created_at DESC LIMIT 12')
    .all(req.user!.id) as Array<{ id: string; query: string; created_at: number }>;
  res.json({ items: rows });
});

instagramRouter.post('/search-history', requireAuth, (req: AuthedRequest, res) => {
  const userId = req.user!.id;
  const query = typeof req.body?.query === 'string' ? req.body.query.trim().slice(0, 80) : '';
  if (!query) {
    res.status(400).json({ error: 'Search query is required.' });
    return;
  }
  db.prepare('DELETE FROM search_history WHERE user_id = ? AND lower(query) = lower(?)').run(userId, query);
  db.prepare('INSERT INTO search_history (id, user_id, query, created_at) VALUES (?, ?, ?, ?)').run(
    `sh_${crypto.randomUUID()}`,
    userId,
    query,
    Date.now()
  );
  res.json({ ok: true });
});

instagramRouter.delete('/search-history', requireAuth, (req: AuthedRequest, res) => {
  db.prepare('DELETE FROM search_history WHERE user_id = ?').run(req.user!.id);
  res.json({ ok: true });
});
