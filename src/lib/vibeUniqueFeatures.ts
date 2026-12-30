export type MoodAuraId =
  | 'focus'
  | 'chill'
  | 'grinding'
  | 'party'
  | 'late_night'
  | 'celebrating'
  | 'ghost'
  | 'in_love';

export interface MoodAuraPreset {
  id: MoodAuraId;
  label: string;
  emoji: string;
  tagline: string;
  ringGradient: string;
  glowClass: string;
}

export const MOOD_AURAS: MoodAuraPreset[] = [
  {
    id: 'focus',
    label: 'Deep Focus',
    emoji: '🎯',
    tagline: 'Busy right now · text later',
    ringGradient: 'from-cyan-400 via-blue-500 to-indigo-500',
    glowClass: 'shadow-cyan-500/30 border-cyan-400/40 bg-cyan-500/10 text-cyan-200',
  },
  {
    id: 'chill',
    label: 'Chill Vibe',
    emoji: '🌊',
    tagline: 'Free to chat or call',
    ringGradient: 'from-emerald-400 via-teal-400 to-cyan-500',
    glowClass: 'shadow-emerald-500/30 border-emerald-400/40 bg-emerald-500/10 text-emerald-200',
  },
  {
    id: 'grinding',
    label: 'Grinding',
    emoji: '⚡',
    tagline: 'Building something big',
    ringGradient: 'from-amber-400 via-orange-500 to-pink-500',
    glowClass: 'shadow-amber-500/30 border-amber-400/40 bg-amber-500/10 text-amber-200',
  },
  {
    id: 'party',
    label: 'Party Mode',
    emoji: '🎉',
    tagline: 'Good energy only',
    ringGradient: 'from-fuchsia-500 via-pink-500 to-amber-400',
    glowClass: 'shadow-pink-500/30 border-pink-400/40 bg-pink-500/10 text-pink-200',
  },
  {
    id: 'late_night',
    label: 'Late Night',
    emoji: '🌙',
    tagline: 'Deep talks after midnight',
    ringGradient: 'from-indigo-400 via-violet-500 to-purple-700',
    glowClass: 'shadow-violet-500/30 border-violet-400/40 bg-violet-500/10 text-violet-200',
  },
  {
    id: 'celebrating',
    label: 'Celebrating',
    emoji: '🥂',
    tagline: 'Big win today!',
    ringGradient: 'from-yellow-300 via-amber-400 to-rose-400',
    glowClass: 'shadow-yellow-500/30 border-yellow-400/40 bg-yellow-500/10 text-yellow-100',
  },
  {
    id: 'ghost',
    label: 'Quiet Ghost',
    emoji: '👻',
    tagline: 'Low energy · taking a break',
    ringGradient: 'from-slate-400 via-zinc-500 to-slate-600',
    glowClass: 'shadow-slate-500/20 border-slate-400/30 bg-slate-500/10 text-slate-200',
  },
  {
    id: 'in_love',
    label: 'Soft Heart',
    emoji: '💖',
    tagline: 'Feeling grateful & happy',
    ringGradient: 'from-rose-400 via-pink-500 to-fuchsia-500',
    glowClass: 'shadow-rose-500/30 border-rose-400/40 bg-rose-500/10 text-rose-200',
  },
];

export function getMoodAuraPreset(id?: string | null): MoodAuraPreset | null {
  if (!id) return null;
  return MOOD_AURAS.find((a) => a.id === id) || null;
}

export function isValidMoodAura(id: unknown): id is MoodAuraId {
  return typeof id === 'string' && MOOD_AURAS.some((a) => a.id === id);
}

export const CAPSULE_THEMES = [
  { id: 'surprise', label: 'Surprise', emoji: '🎁' },
  { id: 'birthday', label: 'Birthday', emoji: '🎂' },
  { id: 'promise', label: 'Promise', emoji: '🤞' },
  { id: 'memory', label: 'Memory', emoji: '📸' },
  { id: 'new_year', label: 'Future Note', emoji: '🚀' },
] as const;

export type CapsuleThemeId = (typeof CAPSULE_THEMES)[number]['id'];

export function isCapsuleUnlocked(unlockAt: number, now = Date.now()): boolean {
  return Number.isFinite(unlockAt) && now >= unlockAt;
}

export function formatCountdown(remainingMs: number): string {
  if (!Number.isFinite(remainingMs) || remainingMs <= 0) return 'Unlocked!';
  const totalSec = Math.floor(remainingMs / 1000);
  const days = Math.floor(totalSec / 86400);
  const hours = Math.floor((totalSec % 86400) / 3600);
  const mins = Math.floor((totalSec % 3600) / 60);
  if (days > 0) return `${days}d ${hours}h left`;
  if (hours > 0) return `${hours}h ${mins}m left`;
  if (mins > 0) return `${mins}m left`;
  return `${Math.max(1, totalSec)}s left`;
}

export function validateCapsuleInput(input: {
  title?: unknown;
  message?: unknown;
  unlockAt?: unknown;
  theme?: unknown;
  now?: number;
}): { valid: boolean; error?: string; title: string; message: string; unlockAt: number; theme: CapsuleThemeId } {
  const now = input.now ?? Date.now();
  const title = typeof input.title === 'string' ? input.title.trim().slice(0, 80) : '';
  const message = typeof input.message === 'string' ? input.message.trim().slice(0, 1200) : '';
  const unlockAt = Number(input.unlockAt);
  const themeRaw = typeof input.theme === 'string' ? input.theme : 'surprise';
  const theme: CapsuleThemeId = CAPSULE_THEMES.some((t) => t.id === themeRaw)
    ? (themeRaw as CapsuleThemeId)
    : 'surprise';

  if (!title) return { valid: false, error: 'Give your time capsule a title.', title, message, unlockAt, theme };
  if (!message) return { valid: false, error: 'Write a secret message inside the capsule.', title, message, unlockAt, theme };
  if (!Number.isFinite(unlockAt) || unlockAt < now + 60_000) {
    return { valid: false, error: 'Unlock time must be at least 1 minute in the future.', title, message, unlockAt, theme };
  }
  const maxFuture = now + 5 * 365 * 24 * 60 * 60 * 1000;
  if (unlockAt > maxFuture) {
    return { valid: false, error: 'Unlock time cannot be more than 5 years ahead.', title, message, unlockAt, theme };
  }
  return { valid: true, title, message, unlockAt: Math.round(unlockAt), theme };
}

export const SAFE_CHECKIN_STATUSES = [
  { id: 'reached_safely', label: 'Reached Safely', emoji: '✅', badge: 'bg-emerald-500/20 text-emerald-200 border-emerald-400/40' },
  { id: 'heading_home', label: 'Heading Home', emoji: '🚗', badge: 'bg-cyan-500/20 text-cyan-200 border-cyan-400/40' },
  { id: 'need_call', label: 'Check On Me', emoji: '🚨', badge: 'bg-rose-500/20 text-rose-200 border-rose-400/40' },
] as const;

export type SafeCheckinStatusId = (typeof SAFE_CHECKIN_STATUSES)[number]['id'];

export function validateSafeCheckinInput(input: {
  status?: unknown;
  note?: unknown;
  timerMinutes?: unknown;
}): { valid: boolean; error?: string; status: SafeCheckinStatusId; note: string; timerMinutes: number } {
  const statusRaw = typeof input.status === 'string' ? input.status : '';
  const statusObj = SAFE_CHECKIN_STATUSES.find((s) => s.id === statusRaw);
  if (!statusObj) {
    return { valid: false, error: 'Select a valid check-in status.', status: 'reached_safely', note: '', timerMinutes: 0 };
  }
  const note = typeof input.note === 'string' ? input.note.trim().slice(0, 140) : '';
  const minsRaw = Number(input.timerMinutes || 0);
  const timerMinutes = Number.isFinite(minsRaw) ? Math.min(240, Math.max(0, Math.round(minsRaw))) : 0;
  return { valid: true, status: statusObj.id, note, timerMinutes };
}

export function validateStoryPollInput(input: {
  question?: unknown;
  optionA?: unknown;
  optionB?: unknown;
}): { valid: boolean; error?: string; question: string; optionA: string; optionB: string } {
  const question = typeof input.question === 'string' ? input.question.trim().slice(0, 90) : '';
  const optionA = typeof input.optionA === 'string' ? input.optionA.trim().slice(0, 32) : '';
  const optionB = typeof input.optionB === 'string' ? input.optionB.trim().slice(0, 32) : '';
  if (!question) return { valid: false, error: 'Enter a poll question.', question, optionA, optionB };
  if (!optionA || !optionB) return { valid: false, error: 'Enter both poll choices.', question, optionA, optionB };
  return { valid: true, question, optionA, optionB };
}

export function computePollPercentages(votesA: number, votesB: number): { total: number; pctA: number; pctB: number } {
  const a = Math.max(0, Math.floor(votesA || 0));
  const b = Math.max(0, Math.floor(votesB || 0));
  const total = a + b;
  if (total === 0) return { total: 0, pctA: 0, pctB: 0 };
  const pctA = Math.round((a / total) * 100);
  return { total, pctA, pctB: 100 - pctA };
}

export function makeStreakPairKey(userIdA: string, userIdB: string): string {
  return [userIdA, userIdB].sort().join('::');
}

export function getUtcDayKey(ts = Date.now()): string {
  return new Date(ts).toISOString().slice(0, 10);
}

export function getNextStreakState(params: {
  currentCount: number;
  lastSparkDate: string;
  todayKey: string;
  yesterdayKey: string;
}): { count: number; alreadySparkedToday: boolean } {
  if (params.lastSparkDate === params.todayKey) {
    return { count: Math.max(1, params.currentCount), alreadySparkedToday: true };
  }
  if (params.lastSparkDate === params.yesterdayKey) {
    return { count: Math.max(0, params.currentCount) + 1, alreadySparkedToday: false };
  }
  return { count: 1, alreadySparkedToday: false };
}

export function computeVibeMatchPercent(input: {
  sharedInterests: number;
  mutualFollow: boolean;
  streakDays: number;
  sameAura: boolean;
  interactionsCount: number;
}): { percent: number; label: string } {
  let score = 38;
  score += Math.min(26, Math.max(0, input.sharedInterests) * 9);
  if (input.mutualFollow) score += 16;
  score += Math.min(12, Math.max(0, input.streakDays) * 2);
  if (input.sameAura) score += 8;
  score += Math.min(10, Math.floor(Math.max(0, input.interactionsCount) / 2));
  const percent = Math.min(100, Math.max(20, score));
  const label =
    percent >= 88
      ? 'Soul Tribe'
      : percent >= 72
        ? 'High Chemistry'
        : percent >= 55
          ? 'Good Energy'
          : 'New Spark';
  return { percent, label };
}

export const QUIET_MODE_LIMIT_OPTIONS = [0, 15, 30, 60, 120] as const;
