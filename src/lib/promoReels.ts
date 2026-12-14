export const PROMO_REEL_MIN_FOLLOWERS = 1000;

export const PROMO_CTA_PRESETS = [
  'Shop Product',
  'Buy Now',
  'Order Now',
  'View Offer',
  'Visit Store',
] as const;

export interface PromoEligibilityStatus {
  eligible: boolean;
  isAdmin: boolean;
  followersCount: number;
  requiredFollowers: number;
  remainingFollowers: number;
  progressPct: number;
}

export interface PromoLinkValidation {
  valid: boolean;
  normalizedUrl: string;
  hostname: string;
  error?: string;
}

export function canCreatePromotionReel(
  user: { role?: string | null; followersCount?: number | null } | null | undefined
): boolean {
  if (!user) return false;
  if (user.role === 'owner') return true;
  const followers = typeof user.followersCount === 'number' && Number.isFinite(user.followersCount)
    ? Math.max(0, Math.floor(user.followersCount))
    : 0;
  return followers >= PROMO_REEL_MIN_FOLLOWERS;
}

export function getPromoReelEligibility(
  user: { role?: string | null; followersCount?: number | null } | null | undefined
): PromoEligibilityStatus {
  const isAdmin = user?.role === 'owner';
  const followersCount =
    typeof user?.followersCount === 'number' && Number.isFinite(user.followersCount)
      ? Math.max(0, Math.floor(user.followersCount))
      : 0;
  const eligible = canCreatePromotionReel(user);
  const remainingFollowers = eligible ? 0 : Math.max(0, PROMO_REEL_MIN_FOLLOWERS - followersCount);
  const progressPct = isAdmin
    ? 100
    : Math.min(100, Math.floor((followersCount / PROMO_REEL_MIN_FOLLOWERS) * 100));

  return {
    eligible,
    isAdmin,
    followersCount,
    requiredFollowers: PROMO_REEL_MIN_FOLLOWERS,
    remainingFollowers,
    progressPct,
  };
}

function isDisallowedHostname(hostnameRaw: string): boolean {
  const host = hostnameRaw.trim().toLowerCase().replace(/^\[|\]$/g, '');
  if (!host || !host.includes('.')) {
    return true;
  }
  if (
    host === 'localhost' ||
    host.endsWith('.localhost') ||
    host.endsWith('.local') ||
    host.endsWith('.internal')
  ) {
    return true;
  }
  if (host === '::1' || host.startsWith('fe80:') || host.startsWith('fc') || host.startsWith('fd')) {
    return true;
  }
  const ipv4Match = host.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (ipv4Match) {
    const a = Number(ipv4Match[1]);
    const b = Number(ipv4Match[2]);
    if (a === 0 || a === 10 || a === 127) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
  }
  return false;
}

export function validatePromotionLink(rawUrl: string | undefined | null): PromoLinkValidation {
  const trimmed = typeof rawUrl === 'string' ? rawUrl.trim() : '';
  if (!trimmed) {
    return {
      valid: false,
      normalizedUrl: '',
      hostname: '',
      error: 'Enter your product or store link (e.g., https://amazon.in/...).',
    };
  }
  if (trimmed.length > 500) {
    return {
      valid: false,
      normalizedUrl: '',
      hostname: '',
      error: 'Product link must be 500 characters or less.',
    };
  }
  if (/[\s\u0000-\u001F\u007F]/.test(trimmed)) {
    return {
      valid: false,
      normalizedUrl: '',
      hostname: '',
      error: 'Product link cannot contain spaces or control characters.',
    };
  }
  if (/^(javascript|data|vbscript|file|blob|about):/i.test(trimmed)) {
    return {
      valid: false,
      normalizedUrl: '',
      hostname: '',
      error: 'Only valid http:// or https:// product links are allowed.',
    };
  }

  const hasExplicitScheme = /^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(trimmed);
  if (hasExplicitScheme && !/^https?:\/\//i.test(trimmed)) {
    return {
      valid: false,
      normalizedUrl: '',
      hostname: '',
      error: 'Product link must start with https:// or http://.',
    };
  }

  const candidate = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;

  try {
    const parsed = new URL(candidate);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      return {
        valid: false,
        normalizedUrl: '',
        hostname: '',
        error: 'Only http:// and https:// product links are supported.',
      };
    }
    if (parsed.username || parsed.password) {
      return {
        valid: false,
        normalizedUrl: '',
        hostname: '',
        error: 'Product links with embedded credentials are not allowed.',
      };
    }
    const hostname = parsed.hostname.toLowerCase();
    if (isDisallowedHostname(hostname)) {
      return {
        valid: false,
        normalizedUrl: '',
        hostname: '',
        error: 'Enter a valid public product or store website URL.',
      };
    }
    return {
      valid: true,
      normalizedUrl: parsed.toString(),
      hostname: hostname.replace(/^www\./, ''),
    };
  } catch {
    return {
      valid: false,
      normalizedUrl: '',
      hostname: '',
      error: 'Please enter a valid product link (e.g., https://myshop.in/item).',
    };
  }
}

export function sanitizePromoLabel(rawLabel: string | undefined | null): string {
  if (typeof rawLabel !== 'string') return 'Shop Product';
  const cleaned = rawLabel.replace(/[\u0000-\u001F\u007F]/g, '').trim().slice(0, 36);
  return cleaned || 'Shop Product';
}
