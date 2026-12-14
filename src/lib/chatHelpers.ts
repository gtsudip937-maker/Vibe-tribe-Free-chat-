export const QUICK_CHAT_REACTIONS = ['❤️', '😂', '👍', '🔥', '🙏', '😮'] as const;

export function stripVoiceWaveToken(rawText: string | undefined): string {
  return (rawText || '')
    .replace(/\[VT_WAVE:[0-9,]+\]\s*/g, '')
    .trim();
}

export function isScrollNearBottom(
  scrollTop: number,
  scrollHeight: number,
  clientHeight: number,
  thresholdPx = 120
): boolean {
  if (!Number.isFinite(scrollHeight) || !Number.isFinite(clientHeight) || scrollHeight <= clientHeight) {
    return true;
  }
  const distanceFromBottom = scrollHeight - clientHeight - Math.max(0, scrollTop);
  return distanceFromBottom <= thresholdPx;
}

export function resolveChatAutoScrollBehavior(input: {
  threadChanged: boolean;
  isNearBottom: boolean;
  lastMessageSentByMe: boolean;
}): 'instant' | 'smooth' | 'none' {
  if (input.threadChanged) return 'instant';
  if (input.lastMessageSentByMe || input.isNearBottom) return 'smooth';
  return 'none';
}

export function parseReactionsMap(rawJson: string | null | undefined): Record<string, string[]> {
  if (!rawJson) return {};
  try {
    const parsed = JSON.parse(rawJson) as Record<string, unknown>;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    const out: Record<string, string[]> = {};
    for (const [emoji, users] of Object.entries(parsed)) {
      if (typeof emoji === 'string' && emoji.trim() && Array.isArray(users)) {
        const cleanUsers = Array.from(
          new Set(users.filter((u): u is string => typeof u === 'string' && u.length > 0))
        );
        if (cleanUsers.length > 0) {
          out[emoji] = cleanUsers;
        }
      }
    }
    return out;
  } catch {
    return {};
  }
}

export function toggleReactionMap(
  current: Record<string, string[]>,
  emoji: string,
  userId: string
): Record<string, string[]> {
  const cleanEmoji = (emoji || '').trim();
  if (!cleanEmoji || cleanEmoji.length > 16 || !userId) {
    return current;
  }
  const next: Record<string, string[]> = {};
  for (const [k, v] of Object.entries(current)) {
    if (Array.isArray(v) && v.length > 0) {
      next[k] = [...v];
    }
  }

  const existing = next[cleanEmoji] || [];
  if (existing.includes(userId)) {
    const filtered = existing.filter((id) => id !== userId);
    if (filtered.length > 0) {
      next[cleanEmoji] = filtered;
    } else {
      delete next[cleanEmoji];
    }
  } else {
    next[cleanEmoji] = [...existing, userId];
  }
  return next;
}

export function buildReplyPreview(msg: {
  text?: string;
  mediaType?: string;
  fileName?: string;
}): string {
  const cleanText = stripVoiceWaveToken(msg.text)
    .replace(/\[VIBE_MEDIA:[^\]]+\]/g, '')
    .replace(/https?:\/\/\S+\/\?post=\S+/gi, '')
    .trim();
  if (msg.mediaType === 'audio') {
    return cleanText ? `🎤 ${cleanText.slice(0, 72)}` : '🎤 Voice Note';
  }
  if (cleanText) {
    return cleanText.length > 90 ? `${cleanText.slice(0, 87)}...` : cleanText;
  }
  if (msg.mediaType === 'image') return '📷 Photo';
  if (msg.mediaType === 'video') return '🎬 Video';
  if (msg.mediaType === 'location') return `📍 ${msg.fileName || 'Location'}`;
  if (msg.fileName) return `📄 ${msg.fileName}`;
  if ((msg.text || '').includes('[VIBE_MEDIA:')) return '✨ GIF / Sticker';
  return 'Message';
}

export interface FollowRelationFlags {
  isFollowing?: boolean;
  followsMe?: boolean;
  canMessage?: boolean;
}

/**
 * Direct messaging is allowed only when at least one of the two users follows the other
 * (A follows B OR B follows A).
 */
export function canMessageBetweenUsers(flags: FollowRelationFlags | null | undefined): boolean {
  if (!flags) return false;
  if (typeof flags.canMessage === 'boolean') {
    return flags.canMessage;
  }
  return Boolean(flags.isFollowing || flags.followsMe);
}

export function filterMessageableUsers<T extends FollowRelationFlags>(
  users: readonly T[],
  existingPeerIds?: ReadonlySet<string>,
  getId?: (item: T) => string
): T[] {
  return users.filter((u) => {
    if (existingPeerIds && getId && existingPeerIds.has(getId(u))) {
      return false;
    }
    return canMessageBetweenUsers(u);
  });
}
