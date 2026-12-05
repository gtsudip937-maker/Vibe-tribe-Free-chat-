import { Router } from 'express';
import crypto from 'node:crypto';
import { db } from '../db.ts';
import { optionalAuth, requireAuth, syncExpiredSubscriptions, type AuthedRequest } from '../authUtils.ts';
import { createNotification } from '../ws.ts';
import { sanitizeSongMetadata } from '../../src/lib/music.ts';

export const storiesRouter = Router();

storiesRouter.get('/', optionalAuth, (req: AuthedRequest, res) => {
  syncExpiredSubscriptions();
  const viewerId = req.user?.id ?? null;
  const now = Date.now();

  const rows = db
    .prepare(
      `SELECT s.*, u.username, u.display_name, u.custom_nickname, u.avatar_url, u.profile_frame, u.is_premium, u.premium_expires_at
       FROM stories s
       JOIN users u ON u.id = s.user_id
       WHERE s.expires_at > ? AND u.status = 'active'
       ORDER BY s.created_at DESC`
    )
    .all(now) as Array<{
      id: string;
      user_id: string;
      media_url: string;
      media_type: string;
      caption: string;
      privacy: 'everyone' | 'friends' | 'selected';
      allowed_ids_json: string;
      allow_save: number;
      song_title?: string;
      song_artist?: string;
      song_url?: string;
      expires_at: number;
      created_at: number;
      username: string;
      display_name: string;
      custom_nickname?: string;
      avatar_url: string;
      profile_frame: string;
      is_premium: number;
      premium_expires_at: number | null;
    }>;

  const friendIds = new Set<string>();
  const followingIds = new Set<string>();
  const followerIds = new Set<string>();
  const connectedIds = new Set<string>();

  if (viewerId) {
    const fr = db
      .prepare(
        "SELECT requester_id, addressee_id FROM friendships WHERE status = 'accepted' AND (requester_id = ? OR addressee_id = ?)"
      )
      .all(viewerId, viewerId) as Array<{ requester_id: string; addressee_id: string }>;
    for (const r of fr) {
      const peerId = r.requester_id === viewerId ? r.addressee_id : r.requester_id;
      friendIds.add(peerId);
      connectedIds.add(peerId);
    }

    const flRows = db
      .prepare('SELECT follower_id, following_id FROM follows WHERE follower_id = ? OR following_id = ?')
      .all(viewerId, viewerId) as Array<{ follower_id: string; following_id: string }>;
    for (const fl of flRows) {
      if (fl.follower_id === viewerId) {
        followingIds.add(fl.following_id);
        connectedIds.add(fl.following_id);
      } else {
        followerIds.add(fl.follower_id);
        connectedIds.add(fl.follower_id);
      }
    }
  }

  const visible = rows
    .filter((s) => {
      if (viewerId && s.user_id === viewerId) return true;
      if (s.privacy === 'everyone') return true;
      if (!viewerId) return false;
      if (s.privacy === 'friends') return connectedIds.has(s.user_id);
      if (s.privacy === 'selected') {
        const allowed = JSON.parse(s.allowed_ids_json || '[]') as string[];
        return allowed.includes(viewerId);
      }
      return false;
    })
    .sort((a, b) => {
      if (viewerId) {
        const aScore = a.user_id === viewerId ? 0 : connectedIds.has(a.user_id) ? 1 : 2;
        const bScore = b.user_id === viewerId ? 0 : connectedIds.has(b.user_id) ? 1 : 2;
        if (aScore !== bScore) return aScore - bScore;
      }
      return b.created_at - a.created_at;
    });

  const enriched = visible.map((s) => {
    const isOwner = viewerId === s.user_id;
    const connectionRelation = isOwner
      ? 'you'
      : friendIds.has(s.user_id)
        ? 'friend'
        : followingIds.has(s.user_id)
          ? 'following'
          : followerIds.has(s.user_id)
            ? 'follower'
            : 'public';

    const viewers = isOwner
      ? (db
          .prepare(
            `SELECT sv.viewed_at, u.id, u.display_name, u.username, u.avatar_url
             FROM story_views sv
             JOIN users u ON u.id = sv.viewer_id
             WHERE sv.story_id = ?
             ORDER BY sv.viewed_at DESC`
          )
          .all(s.id) as Array<{
          viewed_at: number;
          id: string;
          display_name: string;
          username: string;
          avatar_url: string;
        }>)
      : [];

    const reactions = db
      .prepare(
        `SELECT sr.*, u.display_name, u.username
         FROM story_reactions sr
         JOIN users u ON u.id = sr.user_id
         WHERE sr.story_id = ?
         ORDER BY sr.created_at DESC LIMIT 20`
      )
      .all(s.id);

    return {
      id: s.id,
      userId: s.user_id,
      mediaUrl: s.media_url,
      mediaType: s.media_type,
      caption: s.caption,
      privacy: s.privacy,
      allowSave: Boolean(s.allow_save) || isOwner,
      songTitle: s.song_title || '',
      songArtist: s.song_artist || '',
      songUrl: s.song_url || '',
      connectionRelation,
      expiresAt: s.expires_at,
      createdAt: s.created_at,
      author: {
        id: s.user_id,
        username: s.username,
        displayName: s.display_name,
        customNickname: s.custom_nickname || '',
        avatarUrl: s.avatar_url,
        profileFrame: s.profile_frame,
        isPremium: Boolean(s.is_premium && (!s.premium_expires_at || s.premium_expires_at > now)),
      },
      viewers,
      viewersCount: (
        db.prepare('SELECT COUNT(*) as c FROM story_views WHERE story_id = ?').get(s.id) as {
          c: number;
        }
      ).c,
      reactions,
    };
  });

  res.json({ stories: enriched });
});

storiesRouter.post('/', requireAuth, (req: AuthedRequest, res) => {
  const { mediaUrl, mediaType, caption, privacy, allowedIds, allowSave, songTitle, songArtist, songUrl } =
    req.body as {
      mediaUrl?: string;
      mediaType?: 'image' | 'video';
      caption?: string;
      privacy?: 'everyone' | 'friends' | 'selected';
      allowedIds?: string[];
      allowSave?: boolean;
      songTitle?: string;
      songArtist?: string;
      songUrl?: string;
    };

  if (!mediaUrl) {
    res.status(400).json({ error: 'Story media is required.' });
    return;
  }

  const song = sanitizeSongMetadata({ songTitle, songArtist, songUrl });
  const now = Date.now();
  const id = `story_${crypto.randomUUID()}`;
  const expiresAt = now + 24 * 60 * 60 * 1000;

  db.prepare(
    `INSERT INTO stories (id, user_id, media_url, media_type, caption, privacy, allowed_ids_json, allow_save, song_title, song_artist, song_url, expires_at, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    id,
    req.user!.id,
    mediaUrl,
    mediaType === 'video' ? 'video' : 'image',
    (caption || '').trim().slice(0, 180),
    privacy === 'friends' || privacy === 'selected' ? privacy : 'everyone',
    JSON.stringify(Array.isArray(allowedIds) ? allowedIds : []),
    allowSave === false ? 0 : 1,
    song.songTitle,
    song.songArtist,
    song.songUrl,
    expiresAt,
    now
  );

  res.status(201).json({ id, expiresAt, createdAt: now });
});

storiesRouter.post('/:id/view', requireAuth, (req: AuthedRequest, res) => {
  const storyId = String(req.params.id);
  const viewerId = req.user!.id;
  db.prepare('INSERT OR IGNORE INTO story_views (story_id, viewer_id, viewed_at) VALUES (?, ?, ?)').run(
    storyId,
    viewerId,
    Date.now()
  );
  res.json({ ok: true });
});

storiesRouter.post('/:id/react', requireAuth, (req: AuthedRequest, res) => {
  const storyId = String(req.params.id);
  const { emoji, replyText } = req.body as { emoji?: string; replyText?: string };
  const story = db.prepare('SELECT user_id FROM stories WHERE id = ?').get(storyId) as
    | { user_id: string }
    | undefined;
  if (!story) {
    res.status(404).json({ error: 'Story not found.' });
    return;
  }

  if (!emoji && !replyText?.trim()) {
    res.status(400).json({ error: 'Select an emoji or write a reply.' });
    return;
  }

  db.prepare(
    'INSERT INTO story_reactions (id, story_id, user_id, emoji, reply_text, created_at) VALUES (?, ?, ?, ?, ?, ?)'
  ).run(
    `sr_${crypto.randomUUID()}`,
    storyId,
    req.user!.id,
    (emoji || '').slice(0, 8),
    (replyText || '').trim().slice(0, 200),
    Date.now()
  );

  if (story.user_id !== req.user!.id) {
    createNotification(
      story.user_id,
      req.user!.id,
      replyText ? 'story_reply' : 'story_reaction',
      replyText ? 'Story reply' : 'Story reaction',
      replyText
        ? `${req.user!.display_name} replied to your story: "${replyText.trim().slice(0, 60)}"`
        : `${req.user!.display_name} reacted ${emoji} to your story`
    );
  }

  res.status(201).json({ ok: true });
});

storiesRouter.delete('/:id', requireAuth, (req: AuthedRequest, res) => {
  const storyId = String(req.params.id);
  db.prepare('DELETE FROM stories WHERE id = ? AND user_id = ?').run(storyId, req.user!.id);
  res.json({ ok: true });
});
