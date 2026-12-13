import type { FeedPost, StoryItem } from '../types/vibe';

export type ProfileGridTab = 'posts' | 'reels' | 'photos';

export interface ProfileReachSummary {
  viewsLast30Days: number;
  accountsReached: number;
  interactionsCount: number;
  storyViewsCount: number;
  formattedViews: string;
  formattedReached: string;
}

export function formatCompactStat(value: number): string {
  const safe = Math.max(0, Math.round(value));
  if (safe >= 1_000_000) {
    const m = safe / 1_000_000;
    return `${Number.isInteger(m) ? m.toFixed(0) : m.toFixed(1).replace(/\.0$/, '')}M`;
  }
  if (safe >= 1_000) {
    const k = safe / 1_000;
    return `${Number.isInteger(k) ? k.toFixed(0) : k.toFixed(1).replace(/\.0$/, '')}K`;
  }
  return String(safe);
}

export function computePostViewEstimate(post: Pick<FeedPost, 'likesCount' | 'commentsCount' | 'sharesCount' | 'isReel' | 'mediaType'>): number {
  const likes = Math.max(0, post.likesCount || 0);
  const comments = Math.max(0, post.commentsCount || 0);
  const shares = Math.max(0, post.sharesCount || 0);
  const baseMultiplier = post.isReel || post.mediaType === 'video' ? 18 : 11;
  return likes * baseMultiplier + comments * 24 + shares * 32;
}

export function computeProfileReachSummary(params: {
  posts: FeedPost[];
  stories: StoryItem[];
  followersCount: number;
}): ProfileReachSummary {
  const { posts, stories, followersCount } = params;
  const postViews = posts.reduce((acc, p) => acc + computePostViewEstimate(p), 0);
  const storyViewsCount = stories.reduce((acc, s) => acc + Math.max(0, s.viewersCount || 0), 0);
  const interactionsCount = posts.reduce(
    (acc, p) => acc + Math.max(0, p.likesCount || 0) + Math.max(0, p.commentsCount || 0) + Math.max(0, p.sharesCount || 0),
    0
  );

  // Include baseline profile/follower impression estimate when account has followers or posts
  const followerReachFloor = followersCount > 0 ? followersCount * 3 : 0;
  const viewsLast30Days = postViews + storyViewsCount + followerReachFloor;
  const accountsReached = Math.max(
    storyViewsCount,
    Math.round(viewsLast30Days * 0.68)
  );

  return {
    viewsLast30Days,
    accountsReached,
    interactionsCount,
    storyViewsCount,
    formattedViews: formatCompactStat(viewsLast30Days),
    formattedReached: formatCompactStat(accountsReached),
  };
}

export function splitProfilePostsByTab(posts: FeedPost[], tab: ProfileGridTab): FeedPost[] {
  const sorted = [...posts].sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
  if (tab === 'reels') {
    return sorted.filter((p) => Boolean(p.isReel || p.mediaType === 'video'));
  }
  if (tab === 'photos') {
    return sorted.filter((p) => !p.isReel && p.mediaType !== 'video');
  }
  return sorted;
}

export function buildProfileSharePayload(params: {
  origin: string;
  username: string;
  displayName: string;
}) {
  const cleanOrigin = (params.origin || 'https://vibetribeofficial.in').replace(/\/+$/, '');
  const cleanUser = (params.username || '').replace(/^@+/, '').trim();
  const profileUrl = cleanUser ? `${cleanOrigin}/?profile=${encodeURIComponent(cleanUser)}` : cleanOrigin;
  return {
    title: `${params.displayName || cleanUser} on VIBE TRIBE`,
    text: `Connect with @${cleanUser} (${params.displayName}) on VIBE TRIBE`,
    url: profileUrl,
  };
}
