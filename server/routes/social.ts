import { Router } from 'express';
import crypto from 'node:crypto';
import { db, resolveMentionTagsFromDb } from '../db.ts';
import {
  optionalAuth,
  recordSecurityEvent,
  requireAuth,
  sanitizeUserPublic,
  syncExpiredSubscriptions,
  encryptSocialBindingsForStorage,
  type AuthedRequest,
  type AuthUser,
} from '../authUtils.ts';
import { createNotification, isUserOnline } from '../ws.ts';
import { canViewUserProfile } from '../../src/lib/security.ts';
import {
  formatCooldownRemaining,
  getUsernameCooldownRemainingMs,
  validateUsernameFormat,
} from '../../src/lib/username.ts';
import { sanitizeBioLinks } from '../../src/lib/bioLinks.ts';
import { sanitizeSocialBindings } from '../../src/lib/socialBindings.ts';
import { sanitizeSongMetadata } from '../../src/lib/music.ts';
import { parseStoredUserTags } from '../../src/lib/mentions.ts';
import { validateCustomNickname } from '../../src/lib/nicknames.ts';
import { rankSuggestedFollowers } from '../../src/lib/suggestedFollowers.ts';
import {
  PROMO_REEL_MIN_FOLLOWERS,
  canCreatePromotionReel,
  sanitizePromoLabel,
  validatePromotionLink,
} from '../../src/lib/promoReels.ts';
import { getUserActivityHistory, recordUserActivity } from '../activityUtils.ts';
import {
  buildAdminReportNotificationCopy,
  buildReportedUserNotificationCopy,
  sanitizeReportDetails,
  validateReportSubmission,
} from '../../src/lib/reporting.ts';

export const socialRouter = Router();

function isUserCurrentlyPremium(isPremium: number | undefined, expiresAt?: number | null): boolean {
  return Boolean(isPremium && (!expiresAt || expiresAt > Date.now()));
}

function hasFollowConnection(userA: string, userB: string): boolean {
  const row = db
    .prepare(
      `SELECT 1 FROM follows
       WHERE (follower_id = ? AND following_id = ?) OR (follower_id = ? AND following_id = ?)`
    )
    .get(userA, userB, userB, userA);
  return Boolean(row);
}

function isBlockedBetween(userA: string, userB: string): boolean {
  const row = db
    .prepare(
      `SELECT 1 FROM blocks
       WHERE (blocker_id = ? AND blocked_id = ?) OR (blocker_id = ? AND blocked_id = ?)`
    )
    .get(userA, userB, userB, userA);
  return Boolean(row);
}

// Homepage Feed + Stats + Communities + Suggestions
socialRouter.get('/feed', optionalAuth, (req: AuthedRequest, res) => {
  syncExpiredSubscriptions();
  const viewerId = req.user?.id ?? null;

  const allUsers = db
    .prepare("SELECT * FROM users WHERE status = 'active' ORDER BY last_active_at DESC")
    .all() as unknown as AuthUser[];

  const visibleUsers = allUsers.filter((u) => {
    if (viewerId && isBlockedBetween(viewerId, u.id)) return false;
    return true;
  });

  const onlineCount = visibleUsers.filter((u) => isUserOnline(u.id)).length;

  const posts = db
    .prepare(
      `SELECT p.*, u.username, u.display_name, u.custom_nickname, u.avatar_url, u.vip_badge, u.profile_frame, u.name_font, u.is_premium, u.premium_expires_at
       FROM posts p
       JOIN users u ON u.id = p.user_id
       WHERE u.status = 'active' AND COALESCE(p.is_archived, 0) = 0
       ORDER BY p.is_trending DESC, p.created_at DESC
       LIMIT 30`
    )
    .all() as Array<{
      id: string;
      user_id: string;
      caption: string;
      media_url: string;
      media_type: string;
      filter_name: string;
      likes_count: number;
      comments_count: number;
      shares_count: number;
      is_reel: number;
      is_trending: number;
      is_promotion?: number;
      promo_url?: string;
      promo_label?: string;
      song_title?: string;
      song_artist?: string;
      song_url?: string;
      tagged_users_json?: string;
      created_at: number;
      username: string;
      display_name: string;
      custom_nickname?: string;
      avatar_url: string;
      vip_badge: string;
      profile_frame: string;
      name_font: string;
      is_premium: number;
      premium_expires_at: number | null;
    }>;

  const likedSet = new Set<string>();
  const followingSet = new Set<string>();
  if (viewerId) {
    const likes = db
      .prepare('SELECT post_id FROM post_likes WHERE user_id = ?')
      .all(viewerId) as Array<{ post_id: string }>;
    for (const l of likes) likedSet.add(l.post_id);

    const follows = db
      .prepare('SELECT following_id FROM follows WHERE follower_id = ?')
      .all(viewerId) as Array<{ following_id: string }>;
    for (const f of follows) followingSet.add(f.following_id);
  }

  const filteredPosts = posts
    .filter((p) => !(viewerId && isBlockedBetween(viewerId, p.user_id)))
    .map((p) => {
      const commentRows = db
        .prepare(
          `SELECT c.id, c.post_id, c.user_id, c.text, c.is_pinned, c.created_at,
                  u.username, u.display_name, u.custom_nickname, u.avatar_url, u.vip_badge, u.profile_frame, u.is_premium, u.premium_expires_at
           FROM post_comments c
           JOIN users u ON u.id = c.user_id
           WHERE c.post_id = ? AND u.status = 'active'
           ORDER BY c.is_pinned DESC, c.created_at DESC
           LIMIT 3`
        )
        .all(p.id) as Array<{
        id: string;
        post_id: string;
        user_id: string;
        text: string;
        is_pinned: number;
        created_at: number;
        username: string;
        display_name: string;
        custom_nickname?: string;
        avatar_url: string;
        vip_badge: string;
        profile_frame: string;
        is_premium: number;
        premium_expires_at: number | null;
      }>;

      const recentComments = commentRows
        .filter((r) => !(viewerId && isBlockedBetween(viewerId, r.user_id)))
        .map((r) => ({
          id: r.id,
          postId: r.post_id,
          userId: r.user_id,
          text: r.text,
          isPinned: Boolean(r.is_pinned),
          createdAt: r.created_at,
          author: {
            id: r.user_id,
            username: r.username,
            displayName: r.display_name,
            customNickname: r.custom_nickname || '',
            avatarUrl: r.avatar_url,
            vipBadge: r.vip_badge,
            profileFrame: r.profile_frame,
            isPremium: isUserCurrentlyPremium(r.is_premium, r.premium_expires_at),
          },
        }));

      const pinnedComment = recentComments.find((c) => c.isPinned) || null;

      return {
        id: p.id,
        userId: p.user_id,
        caption: p.caption,
        mediaUrl: p.media_url,
        mediaType: p.media_type,
        filterName: p.filter_name,
        likesCount: p.likes_count,
        commentsCount: p.comments_count,
        sharesCount: p.shares_count || 0,
        isReel: Boolean(p.is_reel || p.media_type === 'video'),
        isTrending: Boolean(p.is_trending),
        isPromotion: Boolean(p.is_promotion && p.promo_url),
        promoUrl: p.is_promotion ? p.promo_url || '' : '',
        promoLabel: p.is_promotion ? p.promo_label || '' : '',
        songTitle: p.song_title || '',
        songArtist: p.song_artist || '',
        songUrl: p.song_url || '',
        taggedUsers: parseStoredUserTags(p.tagged_users_json),
        likedByMe: likedSet.has(p.id),
        createdAt: p.created_at,
        pinnedComment,
        recentComments,
        author: {
          id: p.user_id,
          username: p.username,
          displayName: p.display_name,
          customNickname: p.custom_nickname || '',
          avatarUrl: p.avatar_url,
          vipBadge: p.vip_badge,
          profileFrame: p.profile_frame,
          nameFont: p.name_font,
          isPremium: isUserCurrentlyPremium(p.is_premium, p.premium_expires_at),
          isFollowing: followingSet.has(p.user_id),
        },
      };
    });

  const communities = db.prepare('SELECT * FROM communities ORDER BY member_count DESC').all() as Array<{
    id: string;
    name: string;
    category: string;
    description: string;
    member_count: number;
    accent: string;
    created_at: number;
  }>;

  const joinedCommIds = new Set<string>();
  if (viewerId) {
    const rows = db
      .prepare('SELECT community_id FROM community_members WHERE user_id = ?')
      .all(viewerId) as Array<{ community_id: string }>;
    for (const r of rows) joinedCommIds.add(r.community_id);
  }

  const newFriends = visibleUsers
    .filter((u) => u.id !== viewerId)
    .slice(0, 6)
    .map((u) => ({
      ...sanitizeUserPublic(u, false),
      online: isUserOnline(u.id),
      isFollowing: followingSet.has(u.id),
    }));

  res.json({
    onlineCount,
    posts: filteredPosts,
    communities: communities.map((c) => ({
      id: c.id,
      name: c.name,
      category: c.category,
      description: c.description,
      memberCount: c.member_count,
      accent: c.accent,
      joined: joinedCommIds.has(c.id),
    })),
    newFriends,
  });
});

socialRouter.post('/posts', requireAuth, (req: AuthedRequest, res) => {
  const {
    caption,
    mediaUrl,
    mediaType,
    filterName,
    isReel,
    isPromotion,
    promoUrl,
    promoLabel,
    songTitle,
    songArtist,
    songUrl,
    taggedUserIds,
  } = req.body as {
    caption?: string;
    mediaUrl?: string;
    mediaType?: string;
    filterName?: string;
    isReel?: boolean;
    isPromotion?: boolean;
    promoUrl?: string;
    promoLabel?: string;
    songTitle?: string;
    songArtist?: string;
    songUrl?: string;
    taggedUserIds?: string[];
  };
  const cleanCaption = (caption || '').trim();
  if (!cleanCaption && !mediaUrl) {
    res.status(400).json({ error: 'Write a caption or attach a photo/video.' });
    return;
  }

  const normalizedType = mediaType === 'video' ? 'video' : 'image';
  const reelFlag = Boolean(isReel || normalizedType === 'video') ? 1 : 0;

  const wantsPromotion = Boolean(isPromotion) || Boolean(typeof promoUrl === 'string' && promoUrl.trim());
  let finalPromoFlag = 0;
  let finalPromoUrl = '';
  let finalPromoLabel = '';

  if (wantsPromotion) {
    if (!reelFlag) {
      res.status(400).json({ error: 'Product promotion links are only supported on Reels.' });
      return;
    }

    const followerRow = db
      .prepare('SELECT COUNT(*) as c FROM follows WHERE following_id = ?')
      .get(req.user!.id) as { c: number } | undefined;
    const realFollowersCount = Number(followerRow?.c || 0);

    if (!canCreatePromotionReel({ role: req.user!.role, followersCount: realFollowersCount })) {
      res.status(403).json({
        error: `Promotion Reels unlock at ${PROMO_REEL_MIN_FOLLOWERS.toLocaleString()} followers (always active for Admin). You currently have ${realFollowersCount} followers.`,
      });
      return;
    }

    const linkCheck = validatePromotionLink(promoUrl);
    if (!linkCheck.valid) {
      res.status(400).json({ error: linkCheck.error || 'Enter a valid product link.' });
      return;
    }

    finalPromoFlag = 1;
    finalPromoUrl = linkCheck.normalizedUrl;
    finalPromoLabel = sanitizePromoLabel(promoLabel);
  }

  const song = sanitizeSongMetadata({ songTitle, songArtist, songUrl });
  const taggedUsers = resolveMentionTagsFromDb(taggedUserIds, cleanCaption, req.user!.id);
  const id = `post_${crypto.randomUUID()}`;
  const now = Date.now();
  db.prepare(
    'INSERT INTO posts (id, user_id, caption, media_url, media_type, filter_name, likes_count, comments_count, shares_count, is_reel, is_trending, is_promotion, promo_url, promo_label, song_title, song_artist, song_url, tagged_users_json, created_at) VALUES (?, ?, ?, ?, ?, ?, 0, 0, 0, ?, 0, ?, ?, ?, ?, ?, ?, ?, ?)'
  ).run(
    id,
    req.user!.id,
    cleanCaption,
    mediaUrl || '',
    normalizedType,
    filterName || 'Natural Glow',
    reelFlag,
    finalPromoFlag,
    finalPromoUrl,
    finalPromoLabel,
    song.songTitle,
    song.songArtist,
    song.songUrl,
    JSON.stringify(taggedUsers),
    now
  );

  for (const tagged of taggedUsers) {
    if (tagged.id !== req.user!.id) {
      createNotification(
        tagged.id,
        req.user!.id,
        reelFlag ? 'reel_tag' : 'post_tag',
        reelFlag ? 'Tagged in a Reel' : 'Tagged in a Post',
        `@${req.user!.username} tagged you in a ${reelFlag ? 'Reel' : 'Post'}`,
        { postId: id, isReel: Boolean(reelFlag) }
      );
    }
  }

  recordUserActivity({
    userId: req.user!.id,
    category: 'posts',
    action: 'post_created',
    title: finalPromoFlag
      ? 'Published a Promotion Reel'
      : reelFlag
        ? 'Published a Reel'
        : 'Published a Post',
    details: cleanCaption ? cleanCaption.slice(0, 120) : reelFlag ? 'Video / Photo Reel' : 'Photo Post',
    targetId: id,
    targetType: reelFlag ? 'reel' : 'post',
    createdAt: now,
  });

  res.status(201).json({
    id,
    isReel: Boolean(reelFlag),
    isPromotion: Boolean(finalPromoFlag),
    promoUrl: finalPromoUrl,
    promoLabel: finalPromoLabel,
    taggedUsers,
    createdAt: now,
  });
});

socialRouter.get('/posts/:id', optionalAuth, (req: AuthedRequest, res) => {
  syncExpiredSubscriptions();
  const postId = String(req.params.id);
  const viewerId = req.user?.id ?? null;

  const p = db
    .prepare(
      `SELECT p.*, u.username, u.display_name, u.custom_nickname, u.avatar_url, u.vip_badge, u.profile_frame, u.name_font, u.is_premium, u.premium_expires_at
       FROM posts p
       JOIN users u ON u.id = p.user_id
       WHERE p.id = ? AND u.status = 'active'`
    )
    .get(postId) as
    | {
        id: string;
        user_id: string;
        caption: string;
        media_url: string;
        media_type: string;
        filter_name: string;
        likes_count: number;
        comments_count: number;
        shares_count: number;
        is_reel: number;
        is_trending: number;
        is_promotion?: number;
        promo_url?: string;
        promo_label?: string;
        song_title?: string;
        song_artist?: string;
        song_url?: string;
        tagged_users_json?: string;
        created_at: number;
        username: string;
        display_name: string;
        custom_nickname?: string;
        avatar_url: string;
        vip_badge: string;
        profile_frame: string;
        name_font: string;
        is_premium: number;
        premium_expires_at: number | null;
      }
    | undefined;

  if (!p || (viewerId && isBlockedBetween(viewerId, p.user_id))) {
    res.status(404).json({ error: 'Post or reel not found.' });
    return;
  }

  const likedByMe = viewerId
    ? Boolean(db.prepare('SELECT 1 FROM post_likes WHERE post_id = ? AND user_id = ?').get(p.id, viewerId))
    : false;
  const isFollowing = viewerId
    ? Boolean(db.prepare('SELECT 1 FROM follows WHERE follower_id = ? AND following_id = ?').get(viewerId, p.user_id))
    : false;

  res.json({
    post: {
      id: p.id,
      userId: p.user_id,
      caption: p.caption,
      mediaUrl: p.media_url,
      mediaType: p.media_type,
      filterName: p.filter_name,
      likesCount: p.likes_count,
      commentsCount: p.comments_count,
      sharesCount: p.shares_count || 0,
      isReel: Boolean(p.is_reel || p.media_type === 'video'),
      isTrending: Boolean(p.is_trending),
      isPromotion: Boolean(p.is_promotion && p.promo_url),
      promoUrl: p.is_promotion ? p.promo_url || '' : '',
      promoLabel: p.is_promotion ? p.promo_label || '' : '',
      songTitle: p.song_title || '',
      songArtist: p.song_artist || '',
      songUrl: p.song_url || '',
      taggedUsers: parseStoredUserTags(p.tagged_users_json),
      likedByMe,
      createdAt: p.created_at,
      pinnedComment: null,
      recentComments: [],
      author: {
        id: p.user_id,
        username: p.username,
        displayName: p.display_name,
        customNickname: p.custom_nickname || '',
        avatarUrl: p.avatar_url,
        vipBadge: p.vip_badge,
        profileFrame: p.profile_frame,
        nameFont: p.name_font,
        isPremium: isUserCurrentlyPremium(p.is_premium, p.premium_expires_at),
        isFollowing,
      },
    },
  });
});

socialRouter.delete('/posts/:id', requireAuth, (req: AuthedRequest, res) => {
  const postId = String(req.params.id);
  const user = req.user!;
  const post = db
    .prepare('SELECT id, user_id, is_reel FROM posts WHERE id = ?')
    .get(postId) as { id: string; user_id: string; is_reel: number } | undefined;

  if (!post) {
    res.status(404).json({ error: 'Post or reel not found.' });
    return;
  }

  if (post.user_id !== user.id && user.role !== 'owner') {
    res.status(403).json({ error: 'Only the creator can delete this post or reel.' });
    return;
  }

  db.prepare('DELETE FROM posts WHERE id = ?').run(postId);
  recordUserActivity({
    userId: user.id,
    category: 'posts',
    action: 'post_deleted',
    title: post.is_reel ? 'Deleted a Reel' : 'Deleted a Post',
    details: `Removed ${post.is_reel ? 'reel' : 'post'} (${postId})`,
    targetId: postId,
    targetType: post.is_reel ? 'reel' : 'post',
  });
  res.json({ ok: true, id: postId, isReel: Boolean(post.is_reel) });
});

socialRouter.patch('/posts/:id/promotion', requireAuth, (req: AuthedRequest, res) => {
  const postId = String(req.params.id);
  const user = req.user!;
  const post = db
    .prepare('SELECT id, user_id, is_reel, media_type FROM posts WHERE id = ?')
    .get(postId) as { id: string; user_id: string; is_reel: number; media_type: string } | undefined;

  if (!post) {
    res.status(404).json({ error: 'Reel not found.' });
    return;
  }

  if (post.user_id !== user.id && user.role !== 'owner') {
    res.status(403).json({ error: 'Only the creator or Admin can update Promotion Reel links.' });
    return;
  }

  if (!post.is_reel && post.media_type !== 'video') {
    res.status(400).json({ error: 'Product promotion links are only supported on Reels.' });
    return;
  }

  const { isPromotion, promoUrl, promoLabel } = req.body as {
    isPromotion?: boolean;
    promoUrl?: string;
    promoLabel?: string;
  };

  const wantsDisable =
    isPromotion === false ||
    (isPromotion !== true && (!promoUrl || !promoUrl.trim()));

  if (wantsDisable) {
    db.prepare("UPDATE posts SET is_promotion = 0, promo_url = '', promo_label = '' WHERE id = ?").run(postId);
    recordUserActivity({
      userId: user.id,
      category: 'posts',
      action: 'promotion_reel_removed',
      title: 'Removed Promotion Link from Reel',
      details: `Cleared product link on reel (${postId})`,
      targetId: postId,
      targetType: 'reel',
    });
    res.json({
      id: postId,
      isPromotion: false,
      promoUrl: '',
      promoLabel: '',
    });
    return;
  }

  const followerRow = db
    .prepare('SELECT COUNT(*) as c FROM follows WHERE following_id = ?')
    .get(user.id) as { c: number } | undefined;
  const realFollowersCount = Number(followerRow?.c || 0);

  if (!canCreatePromotionReel({ role: user.role, followersCount: realFollowersCount })) {
    res.status(403).json({
      error: `Promotion Reels unlock at ${PROMO_REEL_MIN_FOLLOWERS.toLocaleString()} followers (always active for Admin). You currently have ${realFollowersCount} followers.`,
    });
    return;
  }

  const linkCheck = validatePromotionLink(promoUrl);
  if (!linkCheck.valid) {
    res.status(400).json({ error: linkCheck.error || 'Enter a valid product link.' });
    return;
  }

  const cleanLabel = sanitizePromoLabel(promoLabel);
  db.prepare('UPDATE posts SET is_promotion = 1, promo_url = ?, promo_label = ? WHERE id = ?').run(
    linkCheck.normalizedUrl,
    cleanLabel,
    postId
  );

  recordUserActivity({
    userId: user.id,
    category: 'posts',
    action: 'promotion_reel_updated',
    title: 'Updated Promotion Reel Link',
    details: `${cleanLabel} -> ${linkCheck.hostname}`,
    targetId: postId,
    targetType: 'reel',
  });

  res.json({
    id: postId,
    isPromotion: true,
    promoUrl: linkCheck.normalizedUrl,
    promoLabel: cleanLabel,
  });
});

socialRouter.post('/posts/:id/share', optionalAuth, (req: AuthedRequest, res) => {
  const postId = String(req.params.id);
  const post = db.prepare('SELECT id, user_id, is_reel, media_type FROM posts WHERE id = ?').get(postId) as
    | { id: string; user_id: string; is_reel: number; media_type: string }
    | undefined;
  if (!post) {
    res.status(404).json({ error: 'Post or reel not found.' });
    return;
  }

  db.prepare('UPDATE posts SET shares_count = shares_count + 1 WHERE id = ?').run(postId);
  const row = db.prepare('SELECT shares_count FROM posts WHERE id = ?').get(postId) as {
    shares_count: number;
  };
  const isReel = Boolean(post.is_reel || post.media_type === 'video');

  if (req.user && post.user_id !== req.user.id) {
    createNotification(
      post.user_id,
      req.user.id,
      'share',
      isReel ? 'Your Reel was shared' : 'Your Post was shared',
      `@${req.user.username} shared your ${isReel ? 'Reel' : 'Post'}`,
      { postId, isReel, userId: req.user.id }
    );
  }

  res.json({ sharesCount: row.shares_count });
});

socialRouter.post('/posts/:id/like', requireAuth, (req: AuthedRequest, res) => {
  const postId = String(req.params.id);
  const userId = req.user!.id;
  const post = db.prepare('SELECT id, user_id, is_reel, media_type FROM posts WHERE id = ?').get(postId) as
    | { id: string; user_id: string; is_reel: number; media_type: string }
    | undefined;
  if (!post) {
    res.status(404).json({ error: 'Post not found.' });
    return;
  }

  const isReel = Boolean(post.is_reel || post.media_type === 'video');
  const existing = db
    .prepare('SELECT 1 FROM post_likes WHERE post_id = ? AND user_id = ?')
    .get(postId, userId);

  if (existing) {
    db.prepare('DELETE FROM post_likes WHERE post_id = ? AND user_id = ?').run(postId, userId);
    db.prepare('UPDATE posts SET likes_count = MAX(0, likes_count - 1) WHERE id = ?').run(postId);
    recordUserActivity({
      userId,
      category: 'interactions',
      action: 'post_unliked',
      title: isReel ? 'Removed like from Reel' : 'Removed like from Post',
      details: `Unliked ${isReel ? 'reel' : 'post'}`,
      targetId: postId,
      targetType: isReel ? 'reel' : 'post',
    });
    res.json({ liked: false });
  } else {
    db.prepare('INSERT INTO post_likes (post_id, user_id, created_at) VALUES (?, ?, ?)').run(
      postId,
      userId,
      Date.now()
    );
    db.prepare('UPDATE posts SET likes_count = likes_count + 1 WHERE id = ?').run(postId);
    recordUserActivity({
      userId,
      category: 'interactions',
      action: 'post_liked',
      title: isReel ? 'Liked a Reel' : 'Liked a Post',
      details: `Liked ${isReel ? 'reel' : 'post'}`,
      targetId: postId,
      targetType: isReel ? 'reel' : 'post',
    });
    if (post.user_id !== userId) {
      createNotification(
        post.user_id,
        userId,
        'like',
        isReel ? 'Liked your Reel' : 'Liked your Post',
        `@${req.user!.username} liked your ${isReel ? 'Reel' : 'Post'}`,
        { postId, isReel, userId }
      );
    }
    res.json({ liked: true });
  }
});

// Comments & Comment Pinning on Posts & Reels
socialRouter.get('/posts/:id/comments', optionalAuth, (req: AuthedRequest, res) => {
  const postId = String(req.params.id);
  const viewerId = req.user?.id ?? null;

  const rows = db
    .prepare(
      `SELECT c.id, c.post_id, c.user_id, c.text, c.is_pinned, COALESCE(c.parent_comment_id, '') AS parent_comment_id, c.created_at,
              u.username, u.display_name, u.custom_nickname, u.avatar_url, u.vip_badge, u.profile_frame, u.is_premium, u.premium_expires_at
       FROM post_comments c
       JOIN users u ON u.id = c.user_id
       WHERE c.post_id = ? AND u.status = 'active'
       ORDER BY c.is_pinned DESC, c.created_at ASC
       LIMIT 100`
    )
    .all(postId) as Array<{
    id: string;
    post_id: string;
    user_id: string;
    text: string;
    is_pinned: number;
    parent_comment_id: string;
    created_at: number;
    username: string;
    display_name: string;
    custom_nickname?: string;
    avatar_url: string;
    vip_badge: string;
    profile_frame: string;
    is_premium: number;
    premium_expires_at: number | null;
  }>;

  const comments = rows
    .filter((r) => !(viewerId && isBlockedBetween(viewerId, r.user_id)))
    .map((r) => ({
      id: r.id,
      postId: r.post_id,
      userId: r.user_id,
      text: r.text,
      isPinned: Boolean(r.is_pinned),
      parentCommentId: r.parent_comment_id || '',
      createdAt: r.created_at,
      author: {
        id: r.user_id,
        username: r.username,
        displayName: r.display_name,
        customNickname: r.custom_nickname || '',
        avatarUrl: r.avatar_url,
        vipBadge: r.vip_badge,
        profileFrame: r.profile_frame,
        isPremium: isUserCurrentlyPremium(r.is_premium, r.premium_expires_at),
      },
    }));

  res.json({ comments });
});

socialRouter.post('/posts/:id/comments', requireAuth, (req: AuthedRequest, res) => {
  const postId = String(req.params.id);
  const user = req.user!;
  const { text, parentCommentId } = req.body as { text?: string; parentCommentId?: string };
  const cleanText = (text || '').trim().slice(0, 500);
  if (!cleanText) {
    res.status(400).json({ error: 'Write a comment before posting.' });
    return;
  }

  const post = db
    .prepare('SELECT id, user_id, is_reel, media_type, COALESCE(comments_disabled, 0) AS comments_disabled FROM posts WHERE id = ?')
    .get(postId) as
    | { id: string; user_id: string; is_reel: number; media_type: string; comments_disabled: number }
    | undefined;
  if (!post) {
    res.status(404).json({ error: 'Post or reel not found.' });
    return;
  }
  if (post.comments_disabled) {
    res.status(403).json({ error: 'Comments are turned off for this post.' });
    return;
  }

  if (isBlockedBetween(user.id, post.user_id)) {
    res.status(403).json({ error: 'Cannot comment on this post.' });
    return;
  }

  const cleanParentId = typeof parentCommentId === 'string' ? parentCommentId.trim() : '';
  const validParentId =
    cleanParentId && db.prepare('SELECT id FROM post_comments WHERE id = ? AND post_id = ?').get(cleanParentId, postId)
      ? cleanParentId
      : '';

  const isReel = Boolean(post.is_reel || post.media_type === 'video');
  const id = `cmt_${crypto.randomUUID()}`;
  const now = Date.now();
  db.prepare(
    'INSERT INTO post_comments (id, post_id, user_id, text, is_pinned, parent_comment_id, created_at) VALUES (?, ?, ?, ?, 0, ?, ?)'
  ).run(id, postId, user.id, cleanText, validParentId, now);
  db.prepare('UPDATE posts SET comments_count = comments_count + 1 WHERE id = ?').run(postId);
  recordUserActivity({
    userId: user.id,
    category: 'interactions',
    action: 'comment_created',
    title: isReel ? 'Commented on a Reel' : 'Commented on a Post',
    details: cleanText.slice(0, 120),
    targetId: id,
    targetType: 'comment',
    createdAt: now,
  });

  if (post.user_id !== user.id) {
    createNotification(
      post.user_id,
      user.id,
      'comment',
      isReel ? 'Commented on your Reel' : 'Commented on your Post',
      `@${user.username} commented: "${cleanText.slice(0, 60)}"`,
      { postId, isReel, commentId: id, userId: user.id }
    );
  }

  const mentionedInComment = resolveMentionTagsFromDb(undefined, cleanText, user.id);
  for (const mentioned of mentionedInComment) {
    if (mentioned.id !== user.id && mentioned.id !== post.user_id) {
      createNotification(
        mentioned.id,
        user.id,
        'comment_mention',
        'Mentioned in a comment',
        `@${user.username} mentioned you: "${cleanText.slice(0, 60)}"`,
        { postId, isReel, commentId: id, userId: user.id }
      );
    }
  }

  const updatedCount = (
    db.prepare('SELECT comments_count FROM posts WHERE id = ?').get(postId) as { comments_count: number }
  ).comments_count;

  res.status(201).json({
    comment: {
      id,
      postId,
      userId: user.id,
      text: cleanText,
      isPinned: false,
      parentCommentId: validParentId,
      createdAt: now,
      author: {
        id: user.id,
        username: user.username,
        displayName: user.display_name,
        customNickname: user.custom_nickname || '',
        avatarUrl: user.avatar_url,
        vipBadge: user.vip_badge,
        profileFrame: user.profile_frame,
        isPremium: isUserCurrentlyPremium(user.is_premium, user.premium_expires_at),
      },
    },
    commentsCount: updatedCount,
  });
});

socialRouter.post('/posts/:postId/comments/:commentId/pin', requireAuth, (req: AuthedRequest, res) => {
  const postId = String(req.params.postId);
  const commentId = String(req.params.commentId);
  const user = req.user!;

  const post = db.prepare('SELECT id, user_id FROM posts WHERE id = ?').get(postId) as
    | { id: string; user_id: string }
    | undefined;
  if (!post) {
    res.status(404).json({ error: 'Post not found.' });
    return;
  }

  if (post.user_id !== user.id && user.role !== 'owner') {
    res.status(403).json({ error: 'Only the post/reel creator can pin or unpin comments.' });
    return;
  }

  const comment = db
    .prepare('SELECT id, is_pinned FROM post_comments WHERE id = ? AND post_id = ?')
    .get(commentId, postId) as { id: string; is_pinned: number } | undefined;
  if (!comment) {
    res.status(404).json({ error: 'Comment not found.' });
    return;
  }

  const nextPinned = comment.is_pinned ? 0 : 1;
  db.prepare('UPDATE post_comments SET is_pinned = ? WHERE id = ?').run(nextPinned, commentId);

  res.json({ pinned: Boolean(nextPinned) });
});

socialRouter.delete('/posts/:postId/comments/:commentId', requireAuth, (req: AuthedRequest, res) => {
  const postId = String(req.params.postId);
  const commentId = String(req.params.commentId);
  const user = req.user!;

  const post = db.prepare('SELECT id, user_id FROM posts WHERE id = ?').get(postId) as
    | { id: string; user_id: string }
    | undefined;
  const comment = db
    .prepare('SELECT id, user_id FROM post_comments WHERE id = ? AND post_id = ?')
    .get(commentId, postId) as { id: string; user_id: string } | undefined;

  if (!post || !comment) {
    res.status(404).json({ error: 'Comment not found.' });
    return;
  }

  if (comment.user_id !== user.id && post.user_id !== user.id && user.role !== 'owner') {
    res.status(403).json({ error: 'Permission denied.' });
    return;
  }

  db.prepare('DELETE FROM post_comments WHERE id = ?').run(commentId);
  db.prepare('UPDATE posts SET comments_count = MAX(0, comments_count - 1) WHERE id = ?').run(postId);
  res.json({ ok: true });
});

socialRouter.post('/communities/:id/join', requireAuth, (req: AuthedRequest, res) => {
  const commId = String(req.params.id);
  const userId = req.user!.id;
  const comm = db.prepare('SELECT id FROM communities WHERE id = ?').get(commId);
  if (!comm) {
    res.status(404).json({ error: 'Community not found.' });
    return;
  }

  const existing = db
    .prepare('SELECT 1 FROM community_members WHERE community_id = ? AND user_id = ?')
    .get(commId, userId);

  if (existing) {
    db.prepare('DELETE FROM community_members WHERE community_id = ? AND user_id = ?').run(commId, userId);
    db.prepare('UPDATE communities SET member_count = MAX(1, member_count - 1) WHERE id = ?').run(commId);
    res.json({ joined: false });
  } else {
    db.prepare('INSERT INTO community_members (community_id, user_id, joined_at) VALUES (?, ?, ?)').run(
      commId,
      userId,
      Date.now()
    );
    db.prepare('UPDATE communities SET member_count = member_count + 1 WHERE id = ?').run(commId);
    res.json({ joined: true });
  }
});

// All Users Directory (Explore)
socialRouter.get('/users', optionalAuth, (req: AuthedRequest, res) => {
  syncExpiredSubscriptions();
  const viewerId = req.user?.id ?? null;
  const rawQ = typeof req.query.q === 'string' ? req.query.q.trim().toLowerCase() : '';
  const q = rawQ.replace(/^@+/, '');
  const filter = typeof req.query.filter === 'string' ? req.query.filter : 'all';

  const users = db
    .prepare("SELECT * FROM users WHERE status = 'active' ORDER BY last_active_at DESC")
    .all() as unknown as AuthUser[];

  const followSet = new Set<string>();
  const followerSet = new Set<string>();
  if (viewerId) {
    const fRows = db.prepare('SELECT following_id FROM follows WHERE follower_id = ?').all(viewerId) as Array<{
      following_id: string;
    }>;
    for (const r of fRows) followSet.add(r.following_id);

    const backRows = db.prepare('SELECT follower_id FROM follows WHERE following_id = ?').all(viewerId) as Array<{
      follower_id: string;
    }>;
    for (const r of backRows) followerSet.add(r.follower_id);
  }

  const now = Date.now();
  const list = users
    .filter((u) => {
      if (viewerId && isBlockedBetween(viewerId, u.id)) return false;
      const isConnectedFollower = viewerId ? followSet.has(u.id) || followerSet.has(u.id) : false;
      if (!canViewUserProfile(viewerId, { id: u.id, profilePrivacy: u.profile_privacy, status: u.status }, isConnectedFollower, false)) {
        return u.profile_privacy !== 'private'; // private profiles still hidden unless owner/self
      }
      if (q) {
        const matches =
          u.username.toLowerCase().includes(q) ||
          u.display_name.toLowerCase().includes(q) ||
          u.bio.toLowerCase().includes(q) ||
          u.interests_json.toLowerCase().includes(q);
        if (!matches) return false;
      }
      const online = isUserOnline(u.id);
      if (filter === 'online' && !online) return false;
      if (filter === 'recent' && now - u.last_active_at > 60 * 60 * 1000) return false;
      return true;
    })
    .sort((a, b) => {
      if (!q) return 0;
      const au = a.username.toLowerCase();
      const bu = b.username.toLowerCase();
      const aExact = au === q ? 0 : au.startsWith(q) ? 1 : 2;
      const bExact = bu === q ? 0 : bu.startsWith(q) ? 1 : 2;
      return aExact - bExact;
    })
    .map((u) => {
      const isFollowing = followSet.has(u.id);
      const followsMe = followerSet.has(u.id);
      return {
        ...sanitizeUserPublic(u, u.id === viewerId),
        online: isUserOnline(u.id),
        isFollowing,
        followsMe,
        canMessage: isFollowing || followsMe,
        friendStatus: 'none' as const,
      };
    });

  res.json({ users: list });
});

// Share Targets: Mutuals, Friends, Following, Followers + Search
socialRouter.get('/share-targets', optionalAuth, (req: AuthedRequest, res) => {
  syncExpiredSubscriptions();
  const viewerId = req.user?.id ?? null;
  const rawQ = typeof req.query.q === 'string' ? req.query.q.trim().toLowerCase() : '';
  const q = rawQ.replace(/^@+/, '');

  const users = db
    .prepare("SELECT * FROM users WHERE status = 'active' ORDER BY last_active_at DESC")
    .all() as unknown as AuthUser[];

  const followingSet = new Set<string>();
  const followerSet = new Set<string>();

  if (viewerId) {
    const fRows = db
      .prepare('SELECT follower_id, following_id FROM follows WHERE follower_id = ? OR following_id = ?')
      .all(viewerId, viewerId) as Array<{ follower_id: string; following_id: string }>;
    for (const r of fRows) {
      if (r.follower_id === viewerId) followingSet.add(r.following_id);
      else followerSet.add(r.follower_id);
    }
  }

  const dmOnly = req.query.dmOnly === '1' || req.query.dmOnly === 'true';

  const targets = users
    .filter((u) => {
      if (u.id === viewerId) return false;
      if (viewerId && isBlockedBetween(viewerId, u.id)) return false;
      if (q) {
        return (
          u.username.toLowerCase().includes(q) ||
          u.display_name.toLowerCase().includes(q)
        );
      }
      return true;
    })
    .map((u) => {
      const isFollowing = followingSet.has(u.id);
      const followsMe = followerSet.has(u.id);
      const canMessage = isFollowing || followsMe;
      const relation =
        isFollowing && followsMe
          ? 'mutual'
          : isFollowing
            ? 'following'
            : followsMe
              ? 'follower'
              : 'suggested';
      const rank =
        relation === 'mutual' ? 0 : relation === 'following' ? 1 : relation === 'follower' ? 2 : 3;
      return {
        ...sanitizeUserPublic(u, false),
        online: isUserOnline(u.id),
        isFollowing,
        followsMe,
        canMessage,
        relation,
        _rank: rank,
      };
    })
    .filter((t) => (!dmOnly ? true : t.canMessage))
    .sort((a, b) => {
      if (a._rank !== b._rank) return a._rank - b._rank;
      if (a.online !== b.online) return a.online ? -1 : 1;
      return b.lastActiveAt - a.lastActiveAt;
    })
    .slice(0, 18)
    .map(({ _rank: _ignored, ...rest }) => rest);

  res.json({ targets });
});

socialRouter.get('/profile-visitors', requireAuth, (req: AuthedRequest, res) => {
  const userId = req.user!.id;
  syncExpiredSubscriptions(userId);
  const freshUser = db.prepare('SELECT is_premium, premium_expires_at, role FROM users WHERE id = ?').get(userId) as
    | { is_premium: number; premium_expires_at: number | null; role: string }
    | undefined;

  const isPrem =
    Boolean(freshUser && isUserCurrentlyPremium(freshUser.is_premium, freshUser.premium_expires_at)) ||
    freshUser?.role === 'owner';

  if (!isPrem) {
    res.json({ visitors: [], locked: true });
    return;
  }

  const rows = db
    .prepare(
      `SELECT pv.visited_at, u.id, u.username, u.display_name, u.custom_nickname, u.avatar_url, u.profile_frame, u.is_premium, u.premium_expires_at
       FROM profile_visits pv
       JOIN users u ON u.id = pv.visitor_user_id
       WHERE pv.profile_user_id = ? AND u.status = 'active'
       ORDER BY pv.visited_at DESC
       LIMIT 30`
    )
    .all(userId) as Array<{
    visited_at: number;
    id: string;
    username: string;
    display_name: string;
    custom_nickname?: string;
    avatar_url: string;
    profile_frame: string;
    is_premium: number;
    premium_expires_at: number | null;
  }>;

  res.json({
    locked: false,
    visitors: rows.map((r) => ({
      visitorId: r.id,
      username: r.username,
      displayName: r.display_name,
      customNickname: r.custom_nickname || '',
      avatarUrl: r.avatar_url,
      profileFrame: r.profile_frame,
      isPremium: isUserCurrentlyPremium(r.is_premium, r.premium_expires_at),
      visitedAt: r.visited_at,
    })),
  });
});

socialRouter.get('/users/:id/connections', optionalAuth, (req: AuthedRequest, res) => {
  const targetParam = String(req.params.id || '').trim();
  const cleanHandle = targetParam.replace(/^@+/, '').toLowerCase();
  const viewerId = req.user?.id ?? null;

  let target = db.prepare('SELECT * FROM users WHERE id = ?').get(targetParam) as AuthUser | undefined;
  if (!target && cleanHandle) {
    target = db
      .prepare('SELECT * FROM users WHERE lower(username) = ?')
      .get(cleanHandle) as AuthUser | undefined;
  }
  if (!target) {
    res.status(404).json({ error: 'User not found.' });
    return;
  }

  const blocked = viewerId ? isBlockedBetween(viewerId, target.id) : false;
  const isConnected = viewerId ? hasFollowConnection(viewerId, target.id) : false;
  const allowed = canViewUserProfile(
    viewerId,
    { id: target.id, profilePrivacy: target.profile_privacy, status: target.status },
    isConnected,
    blocked,
    req.user?.role === 'owner'
  );
  if (!allowed) {
    res.status(403).json({ error: 'This profile is private.' });
    return;
  }

  const viewerFollowingSet = new Set<string>();
  const viewerFollowerSet = new Set<string>();
  if (viewerId) {
    const vRows = db
      .prepare('SELECT follower_id, following_id FROM follows WHERE follower_id = ? OR following_id = ?')
      .all(viewerId, viewerId) as Array<{ follower_id: string; following_id: string }>;
    for (const r of vRows) {
      if (r.follower_id === viewerId) viewerFollowingSet.add(r.following_id);
      else viewerFollowerSet.add(r.follower_id);
    }
  }

  const followerUsers = db
    .prepare(
      `SELECT u.* FROM follows f
       JOIN users u ON u.id = f.follower_id
       WHERE f.following_id = ? AND u.status = 'active'
       ORDER BY f.created_at DESC`
    )
    .all(target.id) as unknown as AuthUser[];

  const followingUsers = db
    .prepare(
      `SELECT u.* FROM follows f
       JOIN users u ON u.id = f.following_id
       WHERE f.follower_id = ? AND u.status = 'active'
       ORDER BY f.created_at DESC`
    )
    .all(target.id) as unknown as AuthUser[];

  const mapConnection = (u: AuthUser) => {
    const isFollowing = viewerFollowingSet.has(u.id);
    const followsMe = viewerFollowerSet.has(u.id);
    return {
      ...sanitizeUserPublic(u, u.id === viewerId),
      online: isUserOnline(u.id),
      isFollowing,
      followsMe,
      canMessage: isFollowing || followsMe,
    };
  };

  const followers = followerUsers
    .filter((u) => !(viewerId && isBlockedBetween(viewerId, u.id)))
    .map(mapConnection);

  const following = followingUsers
    .filter((u) => !(viewerId && isBlockedBetween(viewerId, u.id)))
    .map(mapConnection);

  res.json({
    targetId: target.id,
    targetUsername: target.username,
    targetDisplayName: target.display_name,
    followers,
    following,
    followersCount: followers.length,
    followingCount: following.length,
  });
});

socialRouter.get('/users/:id', optionalAuth, (req: AuthedRequest, res) => {
  const targetParam = String(req.params.id || '').trim();
  const cleanHandle = targetParam.replace(/^@+/, '').toLowerCase();
  const viewerId = req.user?.id ?? null;

  let target = db.prepare('SELECT * FROM users WHERE id = ?').get(targetParam) as AuthUser | undefined;
  if (!target && cleanHandle) {
    target = db
      .prepare('SELECT * FROM users WHERE lower(username) = ?')
      .get(cleanHandle) as AuthUser | undefined;
  }
  if (!target) {
    res.status(404).json({ error: 'User not found.' });
    return;
  }

  syncExpiredSubscriptions(target.id);
  const refreshedTarget = (db.prepare('SELECT * FROM users WHERE id = ?').get(target.id) as AuthUser | undefined) || target;

  const blocked = viewerId ? isBlockedBetween(viewerId, refreshedTarget.id) : false;
  const isConnected = viewerId ? hasFollowConnection(viewerId, refreshedTarget.id) : false;
  const allowed = canViewUserProfile(
    viewerId,
    { id: refreshedTarget.id, profilePrivacy: refreshedTarget.profile_privacy, status: refreshedTarget.status },
    isConnected,
    blocked,
    req.user?.role === 'owner'
  );

  if (!allowed) {
    res.status(403).json({ error: 'This profile is private.' });
    return;
  }

  if (viewerId && viewerId !== refreshedTarget.id && !blocked) {
    const now = Date.now();
    const recentVisit = db
      .prepare(
        'SELECT id, visited_at FROM profile_visits WHERE profile_user_id = ? AND visitor_user_id = ? ORDER BY visited_at DESC LIMIT 1'
      )
      .get(refreshedTarget.id, viewerId) as { id: string; visited_at: number } | undefined;

    if (recentVisit && now - recentVisit.visited_at < 30 * 60 * 1000) {
      db.prepare('UPDATE profile_visits SET visited_at = ? WHERE id = ?').run(now, recentVisit.id);
    } else {
      db.prepare(
        'INSERT INTO profile_visits (id, profile_user_id, visitor_user_id, visited_at) VALUES (?, ?, ?, ?)'
      ).run(`pv_${crypto.randomUUID()}`, refreshedTarget.id, viewerId, now);
    }
  }

  let isFollowing = false;
  let followsMe = false;
  const friendStatus = 'none' as const;
  if (viewerId && viewerId !== refreshedTarget.id) {
    isFollowing = Boolean(
      db.prepare('SELECT 1 FROM follows WHERE follower_id = ? AND following_id = ?').get(viewerId, refreshedTarget.id)
    );
    followsMe = Boolean(
      db.prepare('SELECT 1 FROM follows WHERE follower_id = ? AND following_id = ?').get(refreshedTarget.id, viewerId)
    );
  }

  const rawPosts = db
    .prepare(
      `SELECT p.*, u.username, u.display_name, u.custom_nickname, u.avatar_url, u.vip_badge, u.profile_frame, u.name_font, u.is_premium, u.premium_expires_at
       FROM posts p
       JOIN users u ON u.id = p.user_id
       WHERE p.user_id = ? AND u.status = 'active'
       ORDER BY p.created_at DESC
       LIMIT 36`
    )
    .all(refreshedTarget.id) as Array<{
      id: string;
      user_id: string;
      caption: string;
      media_url: string;
      media_type: string;
      filter_name: string;
      likes_count: number;
      comments_count: number;
      shares_count: number;
      is_reel: number;
      is_trending: number;
      is_promotion?: number;
      promo_url?: string;
      promo_label?: string;
      song_title?: string;
      song_artist?: string;
      song_url?: string;
      tagged_users_json?: string;
      created_at: number;
      username: string;
      display_name: string;
      custom_nickname?: string;
      avatar_url: string;
      vip_badge: string;
      profile_frame: string;
      name_font: string;
      is_premium: number;
      premium_expires_at: number | null;
    }>;

  const likedSet = new Set<string>();
  if (viewerId) {
    const likes = db
      .prepare('SELECT post_id FROM post_likes WHERE user_id = ?')
      .all(viewerId) as Array<{ post_id: string }>;
    for (const l of likes) likedSet.add(l.post_id);
  }

  const userPosts = rawPosts.map((p) => {
    const commentRows = db
      .prepare(
        `SELECT c.id, c.post_id, c.user_id, c.text, c.is_pinned, c.created_at,
                u.username, u.display_name, u.custom_nickname, u.avatar_url, u.vip_badge, u.profile_frame, u.is_premium, u.premium_expires_at
         FROM post_comments c
         JOIN users u ON u.id = c.user_id
         WHERE c.post_id = ? AND u.status = 'active'
         ORDER BY c.is_pinned DESC, c.created_at DESC
         LIMIT 3`
      )
      .all(p.id) as Array<{
      id: string;
      post_id: string;
      user_id: string;
      text: string;
      is_pinned: number;
      created_at: number;
      username: string;
      display_name: string;
      custom_nickname?: string;
      avatar_url: string;
      vip_badge: string;
      profile_frame: string;
      is_premium: number;
      premium_expires_at: number | null;
    }>;

    const recentComments = commentRows
      .filter((r) => !(viewerId && isBlockedBetween(viewerId, r.user_id)))
      .map((r) => ({
        id: r.id,
        postId: r.post_id,
        userId: r.user_id,
        text: r.text,
        isPinned: Boolean(r.is_pinned),
        createdAt: r.created_at,
        author: {
          id: r.user_id,
          username: r.username,
          displayName: r.display_name,
          customNickname: r.custom_nickname || '',
          avatarUrl: r.avatar_url,
          vipBadge: r.vip_badge,
          profileFrame: r.profile_frame,
          isPremium: isUserCurrentlyPremium(r.is_premium, r.premium_expires_at),
        },
      }));

    return {
      id: p.id,
      userId: p.user_id,
      caption: p.caption,
      mediaUrl: p.media_url,
      mediaType: p.media_type,
      filterName: p.filter_name,
      likesCount: p.likes_count,
      commentsCount: p.comments_count,
      sharesCount: p.shares_count || 0,
      isReel: Boolean(p.is_reel || p.media_type === 'video'),
      isTrending: Boolean(p.is_trending),
      isPromotion: Boolean(p.is_promotion && p.promo_url),
      promoUrl: p.is_promotion ? p.promo_url || '' : '',
      promoLabel: p.is_promotion ? p.promo_label || '' : '',
      songTitle: p.song_title || '',
      songArtist: p.song_artist || '',
      songUrl: p.song_url || '',
      taggedUsers: parseStoredUserTags(p.tagged_users_json),
      likedByMe: likedSet.has(p.id),
      createdAt: p.created_at,
      pinnedComment: recentComments.find((c) => c.isPinned) || null,
      recentComments,
      author: {
        id: p.user_id,
        username: p.username,
        displayName: p.display_name,
        customNickname: p.custom_nickname || '',
        avatarUrl: p.avatar_url,
        vipBadge: p.vip_badge,
        profileFrame: p.profile_frame,
        nameFont: p.name_font,
        isPremium: isUserCurrentlyPremium(p.is_premium, p.premium_expires_at),
        isFollowing,
      },
    };
  });

  res.json({
    user: {
      ...sanitizeUserPublic(refreshedTarget, viewerId === refreshedTarget.id),
      online: isUserOnline(refreshedTarget.id),
      isFollowing,
      followsMe,
      canMessage: isFollowing || followsMe,
      friendStatus,
    },
    posts: userPosts,
  });
});

// Profile Customization & Settings
socialRouter.patch('/profile', requireAuth, (req: AuthedRequest, res) => {
  const userId = req.user!.id;
  const {
    displayName,
    bio,
    bioLinks,
    socialBindings,
    interests,
    avatarUrl,
    coverUrl,
    profileFrame,
    profileTheme,
    nameFont,
    nameEffect,
    profileBackground,
    vipBadge,
    language,
    onlineVisible,
    profilePrivacy,
    allowMediaSave,
  } = req.body as Record<string, unknown>;

  const u = req.user!;
  syncExpiredSubscriptions(u.id);
  const freshUser = db.prepare('SELECT is_premium, premium_expires_at, role FROM users WHERE id = ?').get(u.id) as {
    is_premium: number;
    premium_expires_at: number | null;
    role: string;
  };
  const isPrem = isUserCurrentlyPremium(freshUser.is_premium, freshUser.premium_expires_at) || freshUser.role === 'owner';

  // Enforce premium gates for locked customization items
  const safeFrame =
    typeof profileFrame === 'string' && (profileFrame === 'none' || isPrem)
      ? profileFrame
      : u.profile_frame;
  const safeTheme =
    typeof profileTheme === 'string' && (profileTheme === 'midnight-violet' || profileTheme === 'deep-navy' || isPrem)
      ? profileTheme
      : u.profile_theme;
  const safeFont =
    typeof nameFont === 'string' && (nameFont === 'outfit' || nameFont === 'jakarta' || isPrem)
      ? nameFont
      : u.name_font;
  const safeEffect =
    typeof nameEffect === 'string' && (nameEffect === 'none' || isPrem)
      ? nameEffect
      : u.name_effect;
  const safeProfileBg =
    typeof profileBackground === 'string' && (profileBackground === '' || isPrem)
      ? profileBackground.slice(0, 120)
      : u.profile_background || '';
  const safeBadge =
    typeof vipBadge === 'string' && (vipBadge === '' || isPrem)
      ? vipBadge
      : u.vip_badge;

  let safeBioLinksJson = u.bio_links_json || '[]';
  if (bioLinks !== undefined) {
    const parsedLinks = sanitizeBioLinks(bioLinks);
    if (!parsedLinks.valid) {
      res.status(400).json({ error: parsedLinks.error || 'Invalid bio social link.' });
      return;
    }
    safeBioLinksJson = JSON.stringify(parsedLinks.links);
  }

  let safeSocialBindingsJson = u.social_bindings_json || '{}';
  if (socialBindings !== undefined) {
    const rawBindings = socialBindings as { instagram?: string; whatsapp?: string; facebook?: string; removeWhatsapp?: boolean };
    const parsedBindings = sanitizeSocialBindings({
      instagram: rawBindings?.instagram,
      whatsapp: rawBindings?.whatsapp,
      facebook: rawBindings?.facebook,
    });
    if (!parsedBindings.valid) {
      res.status(400).json({ error: parsedBindings.error || 'Invalid social account binding.' });
      return;
    }
    const nextJsonObj = JSON.parse(encryptSocialBindingsForStorage(parsedBindings.bindings)) as Record<string, string>;
    if (!nextJsonObj.whatsapp_enc && !rawBindings?.removeWhatsapp) {
      try {
        const existing = JSON.parse(u.social_bindings_json || '{}') as Record<string, string>;
        if (existing.whatsapp_enc) nextJsonObj.whatsapp_enc = existing.whatsapp_enc;
      } catch {
        // Ignore malformed existing JSON
      }
    }
    safeSocialBindingsJson = JSON.stringify(nextJsonObj);
  }

  db.prepare(
    `UPDATE users SET
      display_name = ?,
      bio = ?,
      bio_links_json = ?,
      social_bindings_json = ?,
      interests_json = ?,
      avatar_url = ?,
      cover_url = ?,
      profile_frame = ?,
      profile_theme = ?,
      name_font = ?,
      name_effect = ?,
      profile_background = ?,
      vip_badge = ?,
      language = ?,
      online_visible = ?,
      profile_privacy = ?,
      allow_media_save = ?
     WHERE id = ?`
  ).run(
    typeof displayName === 'string' && displayName.trim().length >= 2 ? displayName.trim().slice(0, 50) : u.display_name,
    typeof bio === 'string' ? bio.trim().slice(0, 240) : u.bio,
    safeBioLinksJson,
    safeSocialBindingsJson,
    Array.isArray(interests) ? JSON.stringify(interests.slice(0, 12)) : u.interests_json,
    typeof avatarUrl === 'string' ? avatarUrl : u.avatar_url,
    typeof coverUrl === 'string' ? coverUrl : u.cover_url,
    safeFrame,
    safeTheme,
    safeFont,
    safeEffect,
    safeProfileBg,
    safeBadge,
    typeof language === 'string' ? language : u.language,
    typeof onlineVisible === 'boolean' ? (onlineVisible ? 1 : 0) : u.online_visible,
    profilePrivacy === 'friends' || profilePrivacy === 'private' || profilePrivacy === 'public'
      ? profilePrivacy
      : u.profile_privacy,
    typeof allowMediaSave === 'boolean' ? (allowMediaSave ? 1 : 0) : u.allow_media_save,
    userId
  );

  recordUserActivity({
    userId,
    category: 'account',
    action: 'profile_updated',
    title: 'Updated Profile & Preferences',
    details: [
      typeof language === 'string' && language !== u.language ? `Language: ${language}` : '',
      typeof avatarUrl === 'string' && avatarUrl !== u.avatar_url ? 'Updated DP' : '',
      typeof bio === 'string' && bio !== u.bio ? 'Updated bio' : '',
      typeof profilePrivacy === 'string' && profilePrivacy !== u.profile_privacy ? `Privacy: ${profilePrivacy}` : '',
    ]
      .filter(Boolean)
      .join(' · ') || 'Saved profile / settings preferences',
    targetId: userId,
    targetType: 'profile',
  });

  const updated = db.prepare('SELECT * FROM users WHERE id = ?').get(userId) as unknown as AuthUser;
  res.json({ user: sanitizeUserPublic(updated, true) });
});

// Set Custom Display Nickname without altering @username or user.id
socialRouter.patch('/nickname', requireAuth, (req: AuthedRequest, res) => {
  const userId = req.user!.id;
  syncExpiredSubscriptions(userId);
  const freshUser = db.prepare('SELECT is_premium, premium_expires_at, role FROM users WHERE id = ?').get(userId) as {
    is_premium: number;
    premium_expires_at: number | null;
    role: string;
  };
  const isPrem = isUserCurrentlyPremium(freshUser.is_premium, freshUser.premium_expires_at) || freshUser.role === 'owner';

  const { customNickname, tier } = req.body as { customNickname?: string; tier?: 'free' | 'premium' };
  const check = validateCustomNickname(customNickname || '', tier === 'premium' ? 'premium' : 'free', isPrem);
  if (!check.valid) {
    res.status(403).json({ error: check.error || 'Nickname update rejected.' });
    return;
  }

  db.prepare('UPDATE users SET custom_nickname = ? WHERE id = ?').run(check.sanitized || '', userId);
  const updated = db.prepare('SELECT * FROM users WHERE id = ?').get(userId) as unknown as AuthUser;
  res.json({ user: sanitizeUserPublic(updated, true) });
});

// Change @username (Allowed once every 15 days)
socialRouter.patch('/username', requireAuth, (req: AuthedRequest, res) => {
  const u = req.user!;
  const { username } = req.body as { username?: string };
  const parsed = validateUsernameFormat(username || '');
  if (!parsed.valid) {
    res.status(400).json({ error: parsed.reason || 'Invalid username.' });
    return;
  }

  if (parsed.username === u.username.toLowerCase()) {
    res.status(400).json({ error: 'That is already your current @username.' });
    return;
  }

  const now = Date.now();
  const remainingMs = getUsernameCooldownRemainingMs(u.username_changed_at, now);
  if (remainingMs > 0) {
    res.status(429).json({
      error: `Username can only be changed once every 15 days. Try again in ${formatCooldownRemaining(remainingMs)}.`,
      remainingMs,
    });
    return;
  }

  const taken = db
    .prepare('SELECT id FROM users WHERE lower(username) = ? AND id != ?')
    .get(parsed.username, u.id);
  if (taken) {
    res.status(409).json({ error: 'This @username is already taken. Try another one.' });
    return;
  }

  db.prepare('UPDATE users SET username = ?, username_changed_at = ? WHERE id = ?').run(
    parsed.username,
    now,
    u.id
  );
  recordSecurityEvent(u.id, 'username_changed', req.ip, `@${u.username} -> @${parsed.username}`);

  const updated = db.prepare('SELECT * FROM users WHERE id = ?').get(u.id) as unknown as AuthUser;
  res.json({ user: sanitizeUserPublic(updated, true) });
});

// Follow, Block, Report (Add Friend replaced with Follow)
socialRouter.post('/friends/request', requireAuth, (_req: AuthedRequest, res) => {
  res.status(410).json({ error: 'Add Friend has been replaced with Follow.' });
});

socialRouter.post('/friends/respond', requireAuth, (_req: AuthedRequest, res) => {
  res.status(410).json({ error: 'Add Friend has been replaced with Follow.' });
});

socialRouter.post('/users/:id/follow', requireAuth, (req: AuthedRequest, res) => {
  const followerId = req.user!.id;
  const followingId = String(req.params.id);
  if (followerId === followingId) {
    res.status(400).json({ error: 'Cannot follow yourself.' });
    return;
  }

  const exists = db
    .prepare('SELECT 1 FROM follows WHERE follower_id = ? AND following_id = ?')
    .get(followerId, followingId);
  const targetUser = db
    .prepare('SELECT username, display_name FROM users WHERE id = ?')
    .get(followingId) as { username: string; display_name: string } | undefined;

  if (exists) {
    db.prepare('DELETE FROM follows WHERE follower_id = ? AND following_id = ?').run(
      followerId,
      followingId
    );
    recordUserActivity({
      userId: followerId,
      category: 'connections',
      action: 'user_unfollowed',
      title: targetUser ? `Unfollowed @${targetUser.username}` : 'Unfollowed creator',
      details: targetUser?.display_name || '',
      targetId: followingId,
      targetType: 'user',
    });
    res.json({ following: false });
  } else {
    db.prepare('INSERT INTO follows (follower_id, following_id, created_at) VALUES (?, ?, ?)').run(
      followerId,
      followingId,
      Date.now()
    );
    recordUserActivity({
      userId: followerId,
      category: 'connections',
      action: 'user_followed',
      title: targetUser ? `Followed @${targetUser.username}` : 'Followed creator',
      details: targetUser?.display_name || '',
      targetId: followingId,
      targetType: 'user',
    });
    createNotification(
      followingId,
      followerId,
      'follow',
      'New follower',
      `@${req.user!.username} (${req.user!.display_name}) started following you`,
      { userId: followerId }
    );
    res.json({ following: true });
  }
});

socialRouter.post('/users/:id/block', requireAuth, (req: AuthedRequest, res) => {
  const blockerId = req.user!.id;
  const blockedId = String(req.params.id);
  if (blockerId === blockedId) {
    res.status(400).json({ error: 'Cannot block yourself.' });
    return;
  }

  const exists = db
    .prepare('SELECT 1 FROM blocks WHERE blocker_id = ? AND blocked_id = ?')
    .get(blockerId, blockedId);
  if (exists) {
    db.prepare('DELETE FROM blocks WHERE blocker_id = ? AND blocked_id = ?').run(blockerId, blockedId);
    res.json({ blocked: false });
  } else {
    db.prepare('INSERT INTO blocks (blocker_id, blocked_id, created_at) VALUES (?, ?, ?)').run(
      blockerId,
      blockedId,
      Date.now()
    );
    db.prepare('DELETE FROM follows WHERE (follower_id = ? AND following_id = ?) OR (follower_id = ? AND following_id = ?)').run(
      blockerId,
      blockedId,
      blockedId,
      blockerId
    );
    res.json({ blocked: true });
  }
});

socialRouter.post('/users/:id/report', requireAuth, (req: AuthedRequest, res) => {
  const reporterId = req.user!.id;
  const targetId = String(req.params.id || '').trim();
  const { reason, details } = (req.body || {}) as { reason?: unknown; details?: unknown };

  const validation = validateReportSubmission({
    reporterId,
    targetUserId: targetId,
    reason,
  });
  if (!validation.ok) {
    res.status(validation.status).json({ error: validation.error });
    return;
  }

  const targetUser = db
    .prepare('SELECT id, username, display_name, role, status FROM users WHERE id = ?')
    .get(targetId) as
    | { id: string; username: string; display_name: string; role: string; status: string }
    | undefined;
  if (!targetUser) {
    res.status(404).json({ error: 'Reported user account was not found.' });
    return;
  }

  const now = Date.now();
  const duplicateCutoff = now - 24 * 60 * 60 * 1000;
  const existingOpen = db
    .prepare(
      "SELECT id FROM reports WHERE reporter_id = ? AND target_user_id = ? AND status = 'open' AND created_at >= ? LIMIT 1"
    )
    .get(reporterId, targetId, duplicateCutoff) as { id: string } | undefined;
  if (existingOpen) {
    res.status(409).json({
      error: 'You already have an open report for this user. Our admin team is reviewing it.',
    });
    return;
  }

  const reporterRow = db
    .prepare('SELECT id, username, display_name FROM users WHERE id = ?')
    .get(reporterId) as { id: string; username: string; display_name: string } | undefined;
  const reporterUsername = reporterRow?.username || req.user!.username || 'user';

  const cleanDetails = sanitizeReportDetails(details);
  const reportId = `rep_${crypto.randomUUID()}`;
  const reasonLabel = validation.reasonOption.label;
  const reasonKey = validation.reasonOption.key;

  db.prepare(
    "INSERT INTO reports (id, reporter_id, target_user_id, reason, details, status, created_at) VALUES (?, ?, ?, ?, ?, 'open', ?)"
  ).run(reportId, reporterId, targetId, reasonKey, cleanDetails, now);

  const totalRow = db
    .prepare('SELECT COUNT(*) as c FROM reports WHERE target_user_id = ?')
    .get(targetId) as { c: number };
  const totalReports = Math.max(1, Number(totalRow?.c || 1));

  // Notify the reported user WITH the reporter's @username as explicitly requested
  const reportedUserNotif = buildReportedUserNotificationCopy({
    reporterUsername,
    reasonLabel,
  });
  createNotification(
    targetId,
    reporterId,
    'report_received',
    reportedUserNotif.title,
    reportedUserNotif.body,
    {
      userId: reporterId,
      actorUsername: reporterUsername,
      reportId,
      reason: reasonKey,
      reasonLabel,
    }
  );

  // Notify all Owner / Admin accounts in real time so they can review, suspend, or ban
  const adminNotif = buildAdminReportNotificationCopy({
    reporterUsername,
    targetUsername: targetUser.username,
    reasonLabel,
    totalReports,
  });
  const owners = db
    .prepare("SELECT id FROM users WHERE role = 'owner'")
    .all() as Array<{ id: string }>;
  for (const owner of owners) {
    if (owner.id === reporterId && owners.length > 1) continue;
    createNotification(
      owner.id,
      reporterId,
      'admin_report',
      adminNotif.title,
      adminNotif.body,
      {
        section: 'reports',
        reportId,
        targetUserId: targetId,
        targetUsername: targetUser.username,
        actorUsername: reporterUsername,
        reason: reasonKey,
        reasonLabel,
        totalReports,
      }
    );
  }

  res.status(201).json({
    ok: true,
    reportId,
    reason: reasonKey,
    reasonLabel,
    totalReportsForTarget: totalReports,
  });
});

export function getSupportSettings() {
  const row = db
    .prepare(
      "SELECT whatsapp_url, instagram_url, telegram_url, support_email, support_note FROM support_settings WHERE id = 'default'"
    )
    .get() as
    | {
        whatsapp_url: string;
        instagram_url: string;
        telegram_url: string;
        support_email: string;
        support_note: string;
      }
    | undefined;

  const whatsappUrl = (row?.whatsapp_url || '').trim();
  const instagramUrl = (row?.instagram_url || '').trim();
  const telegramUrl = (row?.telegram_url || '').trim();
  const supportEmail = (row?.support_email || process.env.OWNER_EMAIL || 'gtsudip937@gmail.com').trim();
  const supportNote =
    row?.support_note ||
    'Need help with your account, stories, or payment verification? Contact support on WhatsApp, Instagram, Telegram, or Email.';

  return {
    whatsappUrl,
    instagramUrl,
    telegramUrl,
    supportEmail,
    supportNote,
    configured: Boolean(whatsappUrl || instagramUrl || telegramUrl),
  };
}

socialRouter.get('/activity-history', requireAuth, (req: AuthedRequest, res) => {
  const history = getUserActivityHistory(req.user!.id, 250);
  res.json(history);
});

socialRouter.get('/support', (_req, res) => {
  res.json({ support: getSupportSettings() });
});

// Smart Instagram-style Suggested Followers (zero phone/WhatsApp exposure)
socialRouter.get('/suggested-followers', optionalAuth, (req: AuthedRequest, res) => {
  const viewerId = req.user?.id || null;
  const limit = Math.min(24, Math.max(4, Number(req.query.limit) || 12));

  const parseInterests = (raw?: string | null) => {
    try {
      const parsed = JSON.parse(raw || '[]');
      return Array.isArray(parsed) ? parsed.map((x) => String(x).trim().toLowerCase()).filter(Boolean) : [];
    } catch {
      return [];
    }
  };

  const myInterests = new Set<string>(
    viewerId
      ? parseInterests(
          (db.prepare('SELECT interests_json FROM users WHERE id = ?').get(viewerId) as { interests_json?: string } | undefined)
            ?.interests_json
        )
      : []
  );

  const myFollowingIds = new Set<string>(
    viewerId
      ? (db.prepare('SELECT following_id FROM follows WHERE follower_id = ?').all(viewerId) as Array<{ following_id: string }>).map(
          (r) => r.following_id
        )
      : []
  );

  const rows = db
    .prepare(
      `SELECT u.*,
              (SELECT COUNT(*) FROM follows f WHERE f.following_id = u.id) AS followers_count,
              (SELECT COUNT(*) FROM posts p WHERE p.user_id = u.id AND COALESCE(p.is_archived, 0) = 0) AS posts_count
       FROM users u
       WHERE u.status = 'active'
       ORDER BY u.created_at DESC
       LIMIT 120`
    )
    .all() as unknown as Array<AuthUser & { followers_count: number; posts_count: number }>;

  const followingArray = Array.from(myFollowingIds);
  const candidates = rows
    .filter((u) => {
      if (viewerId && u.id === viewerId) return false;
      if (viewerId && myFollowingIds.has(u.id)) return false;
      if (viewerId && isBlockedBetween(viewerId, u.id)) return false;
      return true;
    })
    .map((u) => {
      let mutualCount = 0;
      if (followingArray.length > 0) {
        const placeholders = followingArray.map(() => '?').join(',');
        const mRow = db
          .prepare(
            `SELECT COUNT(*) AS c FROM follows WHERE following_id = ? AND follower_id IN (${placeholders})`
          )
          .get(u.id, ...followingArray) as { c: number };
        mutualCount = Number(mRow?.c || 0);
      }
      const followsMe = Boolean(
        viewerId && db.prepare('SELECT 1 FROM follows WHERE follower_id = ? AND following_id = ?').get(u.id, viewerId)
      );
      const userInterests = parseInterests(u.interests_json);
      const sharedInterests = userInterests.filter((tag) => myInterests.has(tag)).length;
      const isPremium = Boolean(u.is_premium && (!u.premium_expires_at || Number(u.premium_expires_at) > Date.now()));
      return {
        user: u,
        id: u.id,
        mutualCount,
        sharedInterests,
        followersCount: Number(u.followers_count || 0),
        postsCount: Number(u.posts_count || 0),
        isPremium,
        followsMe,
        createdAt: Number(u.created_at || 0),
      };
    });

  const ranked = rankSuggestedFollowers(candidates, limit);
  res.json({
    suggestions: ranked.map((r) => ({
      ...sanitizeUserPublic(r.user, false, false),
      online: isUserOnline(r.id),
      isFollowing: false,
      followsMe: r.followsMe,
      mutualCount: r.mutualCount,
      followersCount: r.followersCount,
      postsCount: r.postsCount,
      suggestionReason: r.suggestionReason,
    })),
  });
});
