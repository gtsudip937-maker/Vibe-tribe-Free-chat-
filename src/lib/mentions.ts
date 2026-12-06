export interface UserMentionTag {
  id: string;
  username: string;
  displayName: string;
  avatarUrl?: string;
  isPremium?: boolean;
}

const MENTION_REGEX = /(?:^|[\s(])@([a-zA-Z0-9._]{3,24})\b/g;

export function extractMentionUsernames(text: string, maxMentions = 10): string[] {
  if (!text) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  const regex = new RegExp(MENTION_REGEX.source, 'g');
  let match: RegExpExecArray | null;
  while ((match = regex.exec(text)) !== null) {
    const handle = match[1].toLowerCase().replace(/\.+$/, '');
    if (handle.length >= 3 && !seen.has(handle)) {
      seen.add(handle);
      out.push(handle);
      if (out.length >= maxMentions) break;
    }
  }
  return out;
}

export function sanitizeUserTagIds(rawIds: unknown, maxTags = 10): string[] {
  if (!Array.isArray(rawIds)) return [];
  const seen = new Set<string>();
  const clean: string[] = [];
  for (const item of rawIds) {
    if (typeof item !== 'string') continue;
    const id = item.trim();
    if (!id || id.length > 80 || seen.has(id)) continue;
    seen.add(id);
    clean.push(id);
    if (clean.length >= maxTags) break;
  }
  return clean;
}

export function parseStoredUserTags(rawJson: unknown): UserMentionTag[] {
  if (typeof rawJson !== 'string' || !rawJson.trim()) return [];
  try {
    const parsed = JSON.parse(rawJson);
    if (!Array.isArray(parsed)) return [];
    const seen = new Set<string>();
    const out: UserMentionTag[] = [];
    for (const entry of parsed) {
      if (!entry || typeof entry !== 'object') continue;
      const obj = entry as Record<string, unknown>;
      const id = typeof obj.id === 'string' ? obj.id.trim() : '';
      const username = typeof obj.username === 'string' ? obj.username.trim().toLowerCase() : '';
      const displayName = typeof obj.displayName === 'string' ? obj.displayName.trim() : username;
      if (!id || !username || seen.has(id)) continue;
      seen.add(id);
      out.push({
        id,
        username,
        displayName: displayName || username,
        avatarUrl: typeof obj.avatarUrl === 'string' ? obj.avatarUrl : '',
        isPremium: Boolean(obj.isPremium),
      });
    }
    return out;
  } catch {
    return [];
  }
}

export function formatMentionTagSummary(tags: UserMentionTag[] | undefined, maxVisible = 3): {
  visible: UserMentionTag[];
  extraCount: number;
} {
  if (!tags || tags.length === 0) return { visible: [], extraCount: 0 };
  return {
    visible: tags.slice(0, maxVisible),
    extraCount: Math.max(0, tags.length - maxVisible),
  };
}
