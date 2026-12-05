export type SubscriptionPlanId =
  | 'weekly'
  | 'monthly'
  | 'quarterly'
  | 'half_yearly'
  | 'yearly';

export interface SubscriptionPlanDef {
  id: SubscriptionPlanId;
  name: string;
  subtitle: string;
  durationDays: number;
  priceInr: number;
  highlight?: 'POPULAR' | 'BEST DEAL' | null;
  sortOrder: number;
}

export const DAY_MS = 24 * 60 * 60 * 1000;

export const DEFAULT_SUBSCRIPTION_PLANS: SubscriptionPlanDef[] = [
  {
    id: 'weekly',
    name: 'Weekly',
    subtitle: 'Starter',
    durationDays: 7,
    priceInr: 19,
    highlight: null,
    sortOrder: 1,
  },
  {
    id: 'monthly',
    name: 'Monthly',
    subtitle: 'Popular',
    durationDays: 30,
    priceInr: 49,
    highlight: 'POPULAR',
    sortOrder: 2,
  },
  {
    id: 'quarterly',
    name: '3 Months',
    subtitle: 'Best Value',
    durationDays: 90,
    priceInr: 129,
    highlight: null,
    sortOrder: 3,
  },
  {
    id: 'half_yearly',
    name: '6 Months',
    subtitle: 'Smart Choice',
    durationDays: 180,
    priceInr: 229,
    highlight: null,
    sortOrder: 4,
  },
  {
    id: 'yearly',
    name: 'Yearly',
    subtitle: 'Best Deal',
    durationDays: 365,
    priceInr: 399,
    highlight: 'BEST DEAL',
    sortOrder: 5,
  },
];

export const ULTIMATE_FEATURE_STATS = [
  { key: 'filters', count: '200+', label: 'Premium Filters', detail: '20 Categories + Intensity & HD Export' },
  { key: 'effects', count: '22', label: 'Trending Effects', detail: 'VHS, RGB Split, Glitch, Neon & Anime' },
  { key: 'templates', count: '22', label: 'Editable Templates', detail: 'Story, Reel & Profile Card Studio' },
  { key: 'gifs', count: '500+', label: 'GIF Library', detail: 'Trending, Reaction, Gaming & Celebration' },
  { key: 'memes', count: '300+', label: 'Memes + Upload', detail: 'Reaction Memes + Creator Submissions' },
  { key: 'emojis', count: '100+', label: '3D & Animated Emojis', detail: 'Exclusive VIBE TRIBE Sticker Drops' },
  { key: 'nicknames', count: '500+', label: 'Nickname Creator', detail: 'Unicode Styles + Hindi & Attitude Presets' },
  { key: 'groups', count: '30', label: 'Group Chat Themes', detail: 'Live Shared Wallpapers & Admin Controls' },
];

export const FREE_VS_PREMIUM_MATRIX: Array<{ feature: string; free: string; premium: string }> = [
  { feature: 'Verified-Style Blue Badge', free: 'Not Included', premium: 'Active Everywhere (Auto-Managed)' },
  { feature: 'Camera & Reel Filters', free: '15 Core Filters', premium: '220 Filters across 20 Categories' },
  { feature: 'Live Trending Effects', free: '5 Basic Effects', premium: 'All 22 Studio Effects + Export' },
  { feature: 'Editable Creative Templates', free: '5 Starter Templates', premium: 'All 22 Pro Templates' },
  { feature: 'GIFs, Memes & Animated Emojis', free: 'Starter Reaction Set', premium: '500+ GIFs, 300+ Memes, 100+ Emojis' },
  { feature: 'Nickname Creator', free: 'Basic Styles', premium: '500+ Fancy Fonts, Hindi & Gaming Styles' },
  { feature: 'Group Chat Themes', free: '6 Starter Themes', premium: 'All 30 Group Themes & Shared Styling' },
  { feature: 'Profile Customization & Insights', free: 'Standard Profile', premium: 'Exclusive Themes, Frames & Visitor Insights' },
  { feature: 'Feed Experience', free: 'Standard Feed', premium: 'Ad-Free + Special Premium Member Label' },
];

export const PREMIUM_BENEFITS: Array<{ id: number; title: string; detail: string }> = [
  {
    id: 1,
    title: 'Premium Blue Badge',
    detail: 'Signature animated VIBE TRIBE Premium checkmark beside your username across profiles, feed, comments, reels, stories, search, and chats.',
  },
  {
    id: 2,
    title: 'Exclusive Profile Themes',
    detail: 'Unlock Royal Indigo, Velvet Rose, and deep midnight profile backdrops.',
  },
  {
    id: 3,
    title: 'Unlimited Chat',
    detail: 'Seamless 1:1 messaging and media sharing across friends, subject to platform safety rules.',
  },
  {
    id: 4,
    title: 'Exclusive Stickers & Emojis',
    detail: 'Access premium Snap Studio stickers, camera overlays, and creator reaction sets.',
  },
  {
    id: 5,
    title: 'Profile Visitor Insights',
    detail: 'See which VIBE TRIBE members recently viewed your profile.',
  },
  {
    id: 6,
    title: 'Advanced Profile Customization',
    detail: 'Unlock animated DP frames, editorial Playfair typography, and luminous glow name effects.',
  },
  {
    id: 7,
    title: 'Exclusive Premium Features',
    detail: 'Access 200+ signature camera presets and VIBE TRIBE Smart Studio color grading.',
  },
  {
    id: 8,
    title: 'Ad-Free Experience',
    detail: 'Browse feeds, stories, and reels with zero promotional clutter.',
  },
  {
    id: 9,
    title: 'Premium Profile Appearance',
    detail: 'Distinctive luminous rings and elevated profile card styling.',
  },
  {
    id: 10,
    title: 'Special Premium Member Label',
    detail: 'Featured Premium Member badge displayed on your profile card and dashboard.',
  },
];

export function isValidSubscriptionPlanId(planId: string): planId is SubscriptionPlanId {
  return DEFAULT_SUBSCRIPTION_PLANS.some((p) => p.id === planId);
}

export function computeSubscriptionPeriod(
  durationDays: number,
  currentExpiresAt?: number | null,
  nowMs = Date.now()
): { startedAt: number; expiresAt: number } {
  const safeDays = Math.max(1, Math.round(durationDays));
  const baseStart =
    currentExpiresAt && Number.isFinite(currentExpiresAt) && currentExpiresAt > nowMs
      ? currentExpiresAt
      : nowMs;
  return {
    startedAt: nowMs,
    expiresAt: baseStart + safeDays * DAY_MS,
  };
}

export function isSubscriptionActive(
  expiresAt?: number | null,
  status?: string | null,
  nowMs = Date.now()
): boolean {
  if (status && status !== 'active') return false;
  if (!expiresAt || !Number.isFinite(expiresAt)) return false;
  return expiresAt > nowMs;
}

export function getRemainingDays(expiresAt?: number | null, nowMs = Date.now()): number {
  if (!expiresAt || !Number.isFinite(expiresAt) || expiresAt <= nowMs) return 0;
  return Math.max(1, Math.ceil((expiresAt - nowMs) / DAY_MS));
}

export function formatSubscriptionDate(ts?: number | null): string {
  if (!ts || !Number.isFinite(ts)) return '—';
  return new Date(ts).toLocaleDateString('en-IN', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
}

export function validatePlanUpdate(
  priceInr: number,
  durationDays: number
): { valid: boolean; priceInr?: number; durationDays?: number; error?: string } {
  const p = Math.round(Number(priceInr));
  const d = Math.round(Number(durationDays));
  if (!Number.isFinite(p) || p < 1 || p > 99999) {
    return { valid: false, error: 'Plan price must be between ₹1 and ₹99,999.' };
  }
  if (!Number.isFinite(d) || d < 1 || d > 3650) {
    return { valid: false, error: 'Validity duration must be between 1 and 3,650 days.' };
  }
  return { valid: true, priceInr: p, durationDays: d };
}

export function sanitizeAdminAdjustment(
  action: string,
  durationDays?: number
): { valid: boolean; normalizedAction?: 'activate' | 'extend' | 'suspend' | 'cancel' | 'expire'; days?: number; error?: string } {
  const allowed = ['activate', 'extend', 'suspend', 'cancel', 'expire'] as const;
  if (!allowed.includes(action as (typeof allowed)[number])) {
    return { valid: false, error: 'Invalid subscription management action.' };
  }
  if (action === 'activate' || action === 'extend') {
    const days = Math.round(Number(durationDays || 30));
    if (!Number.isFinite(days) || days < 1 || days > 3650) {
      return { valid: false, error: 'Duration must be between 1 and 3,650 days.' };
    }
    return { valid: true, normalizedAction: action, days };
  }
  return { valid: true, normalizedAction: action as 'suspend' | 'cancel' | 'expire' };
}
