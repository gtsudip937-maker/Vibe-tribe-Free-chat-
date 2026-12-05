export const USERNAME_CHANGE_COOLDOWN_DAYS = 15;
export const USERNAME_CHANGE_COOLDOWN_MS = USERNAME_CHANGE_COOLDOWN_DAYS * 24 * 60 * 60 * 1000;

const RESERVED_USERNAMES = new Set([
  'admin',
  'administrator',
  'owner',
  'support',
  'help',
  'vibetribe',
  'vibe_tribe',
  'system',
  'root',
  'moderator',
  'official',
]);

export function validateUsernameFormat(raw: string): {
  valid: boolean;
  username: string;
  reason?: string;
} {
  const clean = (raw || '').trim().replace(/^@+/, '').toLowerCase();
  if (clean.length < 3 || clean.length > 24) {
    return {
      valid: false,
      username: clean,
      reason: 'Username must be between 3 and 24 characters.',
    };
  }
  if (!/^[a-z0-9][a-z0-9._]*[a-z0-9]$/.test(clean) || clean.includes('..')) {
    return {
      valid: false,
      username: clean,
      reason: 'Use only lowercase letters, numbers, dots (.), or underscores (_). Cannot start/end with dots.',
    };
  }
  if (RESERVED_USERNAMES.has(clean)) {
    return {
      valid: false,
      username: clean,
      reason: 'This username is reserved. Please pick another one.',
    };
  }
  return { valid: true, username: clean };
}

export function getUsernameCooldownRemainingMs(
  lastChangedAt: number | null | undefined,
  nowMs = Date.now()
): number {
  if (!lastChangedAt || lastChangedAt <= 0) return 0;
  const elapsed = nowMs - lastChangedAt;
  return Math.max(0, USERNAME_CHANGE_COOLDOWN_MS - elapsed);
}

export function formatCooldownRemaining(remainingMs: number): string {
  if (remainingMs <= 0) return 'Available now';
  const totalHours = Math.ceil(remainingMs / (60 * 60 * 1000));
  const days = Math.floor(totalHours / 24);
  const hours = totalHours % 24;
  if (days >= 1) {
    return hours > 0 ? `${days}d ${hours}h` : `${days} day${days > 1 ? 's' : ''}`;
  }
  return `${Math.max(1, totalHours)} hour${totalHours > 1 ? 's' : ''}`;
}

export function generateUsernameCandidates(raw: string): string[] {
  const cleanedBase = (raw || '')
    .trim()
    .replace(/^@+/, '')
    .toLowerCase()
    .replace(/[^a-z0-9._]/g, '')
    .replace(/\.{2,}/g, '.')
    .replace(/^[._]+|[._]+$/g, '')
    .slice(0, 16);

  const seed = cleanedBase.length >= 3 ? cleanedBase : `${cleanedBase || 'viber'}_vt`;
  const suffixes = ['01', '_07', '_vibe', '26', '_in', '99', '_live'];
  const candidates: string[] = [];

  for (const suffix of suffixes) {
    const candidate = `${seed.slice(0, 24 - suffix.length)}${suffix}`;
    const check = validateUsernameFormat(candidate);
    if (check.valid && !candidates.includes(check.username)) {
      candidates.push(check.username);
    }
  }
  return candidates;
}

