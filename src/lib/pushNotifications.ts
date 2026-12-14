export type PushNotificationChannel = 'call' | 'message' | 'social';

export interface NotificationTagInput {
  id?: string;
  type?: string;
  callId?: string;
  messageId?: string;
  tag?: string;
}

export interface NotificationDeepLinkMeta {
  peerId?: string | number | boolean;
  groupId?: string | number | boolean;
  postId?: string | number | boolean;
  storyId?: string | number | boolean;
  userId?: string | number | boolean;
  isReel?: string | number | boolean;
  callId?: string | number | boolean;
  messageId?: string | number | boolean;
}

export interface ParsedDeepLinkTarget {
  view?: 'home' | 'reels' | 'explore' | 'chats' | 'camera' | 'profile' | 'store';
  peerId?: string;
  groupId?: string;
  postId?: string;
  storyId?: string;
  userId?: string;
}

export function resolveNotificationChannel(type?: string): PushNotificationChannel {
  const lower = (type || '').trim().toLowerCase();
  if (lower === 'call') return 'call';
  if (lower === 'message' || lower === 'group') return 'message';
  return 'social';
}

export function buildSystemNotificationTag(input: NotificationTagInput): string {
  if (input.tag && input.tag.trim()) {
    const clean = input.tag.trim();
    return clean.startsWith('vt-') ? clean : `vt-${clean}`;
  }
  if (input.callId && String(input.callId).trim()) {
    return `vt-call-${String(input.callId).trim()}`;
  }
  if (input.messageId && String(input.messageId).trim()) {
    return `vt-msg-${String(input.messageId).trim()}`;
  }
  if (input.id && input.id.trim()) {
    const clean = input.id.trim();
    return clean.startsWith('vt-') ? clean : `vt-${clean}`;
  }
  const channel = resolveNotificationChannel(input.type);
  return `vt-${channel}-${Date.now()}`;
}

export function buildNotificationDeepLinkUrl(
  type?: string,
  meta?: Record<string, string | number | boolean | undefined>
): string {
  const m = meta || {};
  if (m.groupId) {
    return `/?view=chats&group=${encodeURIComponent(String(m.groupId))}`;
  }
  const lower = (type || '').trim().toLowerCase();
  if (m.peerId || lower === 'message' || lower === 'call' || lower === 'group') {
    const peer = m.peerId ? `&peer=${encodeURIComponent(String(m.peerId))}` : '';
    return `/?view=chats${peer}`;
  }
  if (m.postId) {
    const view = m.isReel ? 'reels' : 'home';
    return `/?view=${view}&post=${encodeURIComponent(String(m.postId))}`;
  }
  if (m.storyId) {
    return `/?view=home&story=${encodeURIComponent(String(m.storyId))}`;
  }
  if (m.userId) {
    return `/?view=explore&user=${encodeURIComponent(String(m.userId))}`;
  }
  return '/';
}

export function parseNotificationDeepLinkUrl(rawUrl: string): ParsedDeepLinkTarget {
  try {
    const parsed = new URL(rawUrl || '/', 'https://vibetribeofficial.in');
    const view = parsed.searchParams.get('view') || undefined;
    const peerId = parsed.searchParams.get('peer') || undefined;
    const groupId = parsed.searchParams.get('group') || undefined;
    const postId = parsed.searchParams.get('post') || undefined;
    const storyId = parsed.searchParams.get('story') || undefined;
    const userId = parsed.searchParams.get('user') || undefined;

    const validViews = new Set(['home', 'reels', 'explore', 'chats', 'camera', 'profile', 'store']);
    return {
      view: view && validViews.has(view) ? (view as ParsedDeepLinkTarget['view']) : undefined,
      peerId,
      groupId,
      postId,
      storyId,
      userId,
    };
  } catch {
    return {};
  }
}

export function resolveNotificationVibrationPattern(channel: PushNotificationChannel): number[] {
  if (channel === 'call') return [500, 180, 500, 180, 500];
  if (channel === 'message') return [220, 80, 220];
  return [160, 70, 160];
}
