export const MAX_PINNED_POSTS = 3;
export const NOTE_MAX_LENGTH = 60;
export const NOTE_TTL_MS = 24 * 60 * 60 * 1000;
export const DEFAULT_SAVE_COLLECTION = 'All Posts';

export const PRESET_SAVE_COLLECTIONS = [
  'All Posts',
  'Favorites',
  'Reels',
  'Travel',
  'Inspiration',
] as const;

export const NOTE_MOOD_EMOJIS = ['✨', '🎧', '☕', '🔥', '💭', '😴', '🚀', '💖', '📍', '🎬'] as const;

export function isNoteActive(expiresAt: number, now = Date.now()): boolean {
  return Number.isFinite(expiresAt) && expiresAt > now;
}

export function validateNoteInput(input: {
  text?: unknown;
  moodEmoji?: unknown;
  songTitle?: unknown;
}): { valid: boolean; text: string; moodEmoji: string; songTitle: string; error?: string } {
  const text = typeof input.text === 'string' ? input.text.trim().replace(/\s+/g, ' ') : '';
  const moodEmoji = typeof input.moodEmoji === 'string' ? input.moodEmoji.trim().slice(0, 8) : '';
  const songTitle = typeof input.songTitle === 'string' ? input.songTitle.trim().slice(0, 60) : '';
  if (!text && !songTitle) {
    return { valid: false, text: '', moodEmoji: '', songTitle: '', error: 'Write a short note or add a song.' };
  }
  if (text.length > NOTE_MAX_LENGTH) {
    return {
      valid: false,
      text: text.slice(0, NOTE_MAX_LENGTH),
      moodEmoji,
      songTitle,
      error: `Note must be ${NOTE_MAX_LENGTH} characters or less.`,
    };
  }
  return { valid: true, text, moodEmoji, songTitle };
}

export function validateHighlightInput(input: {
  title?: unknown;
  coverUrl?: unknown;
  coverEmoji?: unknown;
}): { valid: boolean; title: string; coverUrl: string; coverEmoji: string; error?: string } {
  const title = typeof input.title === 'string' ? input.title.trim().slice(0, 30) : '';
  const coverEmoji = typeof input.coverEmoji === 'string' ? input.coverEmoji.trim().slice(0, 8) : '✨';
  const rawCover = typeof input.coverUrl === 'string' ? input.coverUrl.trim() : '';
  let coverUrl = '';
  if (rawCover) {
    if (
      rawCover.startsWith('https://') ||
      rawCover.startsWith('http://') ||
      rawCover.startsWith('/')
    ) {
      coverUrl = rawCover.slice(0, 500);
    } else {
      return { valid: false, title, coverUrl: '', coverEmoji, error: 'Invalid highlight cover URL.' };
    }
  }
  if (title.length < 1) {
    return { valid: false, title: '', coverUrl, coverEmoji, error: 'Highlight title is required.' };
  }
  return { valid: true, title, coverUrl, coverEmoji };
}

export function sanitizeCollectionName(raw: unknown): string {
  if (typeof raw !== 'string') return DEFAULT_SAVE_COLLECTION;
  const clean = raw.trim().replace(/\s+/g, ' ').slice(0, 32);
  return clean || DEFAULT_SAVE_COLLECTION;
}

export function canPinAnotherPost(currentPinnedCount: number, alreadyPinned: boolean): boolean {
  if (alreadyPinned) return true;
  return currentPinnedCount < MAX_PINNED_POSTS;
}

export function extractHashtags(text: string): string[] {
  if (!text) return [];
  const regex = /(?:^|\s)#([a-zA-Z0-9_]{2,30})\b/g;
  const out = new Set<string>();
  let m: RegExpExecArray | null;
  while ((m = regex.exec(text)) !== null) {
    out.add(m[1].toLowerCase());
    if (out.size >= 15) break;
  }
  return Array.from(out);
}

export function formatEditedLabel(editedAt?: number | null): string {
  return editedAt && editedAt > 0 ? 'Edited' : '';
}
