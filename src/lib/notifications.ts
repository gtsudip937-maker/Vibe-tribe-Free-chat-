import type { AppNotification } from '../types/vibe';

export type NotificationCategoryFilter =
  | 'all'
  | 'follows'
  | 'likes'
  | 'comments'
  | 'tags'
  | 'messages';

export type NotificationVisualKind =
  | 'like'
  | 'comment'
  | 'follow'
  | 'tag'
  | 'story'
  | 'share'
  | 'message'
  | 'call'
  | 'group'
  | 'report'
  | 'system';

export function getNotificationVisualKind(type: string): NotificationVisualKind {
  switch ((type || '').toLowerCase()) {
    case 'like':
      return 'like';
    case 'comment':
    case 'comment_mention':
      return 'comment';
    case 'follow':
    case 'friend_request':
    case 'friend_accept':
      return 'follow';
    case 'story_mention':
    case 'reel_tag':
    case 'post_tag':
      return 'tag';
    case 'story_react':
    case 'story_reaction':
    case 'story_reply':
      return 'story';
    case 'share':
      return 'share';
    case 'message':
      return 'message';
    case 'call':
      return 'call';
    case 'group':
      return 'group';
    case 'admin_report':
    case 'report_received':
    case 'moderation_warning':
    case 'suspension':
      return 'report';
    default:
      return 'system';
  }
}

export function filterNotificationsByCategory(
  items: AppNotification[],
  category: NotificationCategoryFilter
): AppNotification[] {
  if (category === 'all') return items;
  return items.filter((item) => {
    const kind = getNotificationVisualKind(item.type);
    if (category === 'follows') return kind === 'follow';
    if (category === 'likes') return kind === 'like' || kind === 'story';
    if (category === 'comments') return kind === 'comment';
    if (category === 'tags') return kind === 'tag' || kind === 'share';
    if (category === 'messages') return kind === 'message' || kind === 'call' || kind === 'group';
    return true;
  });
}

export function formatNotificationActorHandle(n: Pick<AppNotification, 'actor' | 'meta'>): string {
  const username =
    n.actor?.username ||
    (typeof n.meta?.actorUsername === 'string' ? n.meta.actorUsername : '');
  const clean = username.trim().replace(/^@+/, '');
  return clean ? `@${clean}` : '';
}

export function isNotificationNavigable(n: Pick<AppNotification, 'type' | 'meta' | 'actor'>): boolean {
  const meta = n.meta || {};
  return Boolean(
    meta.storyId ||
      meta.postId ||
      meta.userId ||
      meta.peerId ||
      meta.groupId ||
      meta.section ||
      n.actor?.id ||
      n.type === 'story_mention' ||
      n.type === 'reel_tag' ||
      n.type === 'post_tag' ||
      n.type === 'follow' ||
      n.type === 'like' ||
      n.type === 'comment' ||
      n.type === 'message' ||
      n.type === 'call' ||
      n.type === 'group' ||
      n.type === 'admin_report' ||
      n.type === 'report_received'
  );
}

export function isSocialActivityNotification(n: Pick<AppNotification, 'type'>): boolean {
  const kind = getNotificationVisualKind(n.type);
  return kind !== 'message' && kind !== 'call';
}

export interface UnreadActivitySummary {
  follows: number;
  likes: number;
  comments: number;
  total: number;
}

export function summarizeUnreadActivityCounts(
  notifications: Array<Pick<AppNotification, 'type' | 'isRead'>>
): UnreadActivitySummary {
  let follows = 0;
  let likes = 0;
  let comments = 0;

  for (const n of notifications) {
    if (n.isRead) continue;
    const kind = getNotificationVisualKind(n.type);
    if (kind === 'follow') {
      follows += 1;
    } else if (kind === 'like' || kind === 'story') {
      likes += 1;
    } else if (kind === 'comment') {
      comments += 1;
    }
  }

  return {
    follows,
    likes,
    comments,
    total: follows + likes + comments,
  };
}

