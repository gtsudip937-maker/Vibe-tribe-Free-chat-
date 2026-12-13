import type { UserProfile } from '../types/vibe';

export type OwnerUserStatusFilter = 'all' | 'active' | 'suspended' | 'temp_blocked' | 'banned';

export type OwnerModerationTargetUser = Pick<
  UserProfile,
  'id' | 'username' | 'displayName' | 'email' | 'phoneE164' | 'phoneMasked' | 'customNickname' | 'status'
> & {
  suspendedUntil?: number | null;
};

function normalizeDigits(value: string): string {
  return value.replace(/\D/g, '');
}

export function filterOwnerUsers<T extends OwnerModerationTargetUser>(
  users: T[],
  query: string,
  statusFilter: OwnerUserStatusFilter = 'all'
): T[] {
  const raw = query.trim().toLowerCase();
  const cleanHandle = raw.replace(/^@+/, '');
  const queryDigits = normalizeDigits(raw);

  return users.filter((u) => {
    if (statusFilter !== 'all' && u.status !== statusFilter) {
      return false;
    }
    if (!raw) return true;

    const textMatches = [
      u.id,
      u.username,
      u.displayName,
      u.email || '',
      u.phoneE164 || '',
      u.phoneMasked || '',
      u.customNickname || '',
      u.status,
    ].some((field) => {
      const lower = field.toLowerCase();
      return lower.includes(raw) || (cleanHandle.length > 0 && lower.includes(cleanHandle));
    });

    if (textMatches) return true;

    if (queryDigits.length >= 3) {
      const phoneDigits = normalizeDigits(u.phoneE164 || '');
      if (phoneDigits && phoneDigits.includes(queryDigits)) {
        return true;
      }
    }

    return false;
  });
}

export function getOwnerUserStatusMeta(
  status: UserProfile['status'],
  suspendedUntil?: number | null,
  now = Date.now()
): {
  label: string;
  unlockLabel: string;
  toneClass: string;
} {
  if (status === 'suspended') {
    return {
      label: 'Suspended',
      unlockLabel: 'Unsuspend',
      toneClass: 'bg-amber-500/20 text-amber-200 border border-amber-400/35',
    };
  }
  if (status === 'temp_blocked') {
    const remainingHrs =
      suspendedUntil && suspendedUntil > now
        ? Math.max(1, Math.ceil((suspendedUntil - now) / (60 * 60 * 1000)))
        : 0;
    return {
      label: remainingHrs > 0 ? `Blocked (${remainingHrs}h left)` : 'Blocked 24h',
      unlockLabel: 'Unblock',
      toneClass: 'bg-orange-500/20 text-orange-200 border border-orange-400/35',
    };
  }
  if (status === 'banned') {
    return {
      label: 'Banned',
      unlockLabel: 'Unban',
      toneClass: 'bg-rose-500/20 text-rose-200 border border-rose-400/35',
    };
  }
  return {
    label: 'Active',
    unlockLabel: 'Unblock',
    toneClass: 'bg-emerald-500/20 text-emerald-200 border border-emerald-400/35',
  };
}
