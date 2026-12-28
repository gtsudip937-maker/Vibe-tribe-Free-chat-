export interface SocialBindings {
  instagram?: string;
  whatsapp?: string;
  facebook?: string;
}

export type SocialPlatform = 'instagram' | 'whatsapp' | 'facebook';

const UNSAFE_SCHEME_RE = /^(javascript|data|vbscript|file):/i;

function stripSafeHttpUrl(raw: string): URL | null {
  try {
    const parsed = new URL(raw);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return null;
    return parsed;
  } catch {
    return null;
  }
}

export function normalizeInstagramBinding(raw: string): { valid: boolean; value: string; error?: string } {
  const trimmed = (raw || '').trim();
  if (!trimmed) return { valid: true, value: '' };
  if (UNSAFE_SCHEME_RE.test(trimmed)) {
    return { valid: false, value: '', error: 'Unsafe link protocol rejected for Instagram.' };
  }
  if (/^https?:\/\//i.test(trimmed) || trimmed.toLowerCase().includes('instagram.com/')) {
    const candidate = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
    const parsed = stripSafeHttpUrl(candidate);
    if (!parsed || !parsed.hostname.toLowerCase().includes('instagram.com')) {
      return { valid: false, value: '', error: 'Enter a valid Instagram @username or instagram.com link.' };
    }
    const handle = parsed.pathname.split('/').filter(Boolean)[0]?.replace(/^@+/, '') || '';
    if (!/^[a-zA-Z0-9._]{1,30}$/.test(handle)) {
      return { valid: false, value: '', error: 'Instagram handle must be 1-30 letters, numbers, dots or underscores.' };
    }
    return { valid: true, value: `https://instagram.com/${handle}` };
  }
  const handle = trimmed.replace(/^@+/, '').trim();
  if (!/^[a-zA-Z0-9._]{1,30}$/.test(handle)) {
    return { valid: false, value: '', error: 'Instagram handle must be 1-30 letters, numbers, dots or underscores.' };
  }
  return { valid: true, value: `https://instagram.com/${handle}` };
}

export function normalizeWhatsAppBinding(raw: string): { valid: boolean; value: string; error?: string } {
  const trimmed = (raw || '').trim();
  if (!trimmed) return { valid: true, value: '' };
  if (UNSAFE_SCHEME_RE.test(trimmed)) {
    return { valid: false, value: '', error: 'Unsafe link protocol rejected for WhatsApp.' };
  }
  if (/^https?:\/\//i.test(trimmed) || trimmed.toLowerCase().includes('wa.me/')) {
    const candidate = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
    const parsed = stripSafeHttpUrl(candidate);
    if (!parsed || (!parsed.hostname.toLowerCase().includes('wa.me') && !parsed.hostname.toLowerCase().includes('whatsapp.com'))) {
      return { valid: false, value: '', error: 'Enter a valid WhatsApp phone number (e.g. +919876543210) or wa.me link.' };
    }
    if (parsed.hostname.toLowerCase().includes('wa.me')) {
      const digits = parsed.pathname.replace(/\D/g, '');
      if (digits.length < 8 || digits.length > 15) {
        return { valid: false, value: '', error: 'WhatsApp number must have 8 to 15 digits with country code.' };
      }
      return { valid: true, value: `https://wa.me/${digits}` };
    }
    return { valid: true, value: parsed.toString().slice(0, 240) };
  }
  const digits = trimmed.replace(/\D/g, '');
  if (digits.length < 8 || digits.length > 15) {
    return { valid: false, value: '', error: 'WhatsApp number must have 8 to 15 digits (include country code like 91).' };
  }
  return { valid: true, value: `https://wa.me/${digits}` };
}

export function normalizeFacebookBinding(raw: string): { valid: boolean; value: string; error?: string } {
  const trimmed = (raw || '').trim();
  if (!trimmed) return { valid: true, value: '' };
  if (UNSAFE_SCHEME_RE.test(trimmed)) {
    return { valid: false, value: '', error: 'Unsafe link protocol rejected for Facebook.' };
  }
  if (/^https?:\/\//i.test(trimmed) || trimmed.toLowerCase().includes('facebook.com/') || trimmed.toLowerCase().includes('fb.com/')) {
    const candidate = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
    const parsed = stripSafeHttpUrl(candidate);
    const host = parsed?.hostname.toLowerCase() || '';
    if (!parsed || (!host.includes('facebook.com') && !host.includes('fb.com'))) {
      return { valid: false, value: '', error: 'Enter a valid Facebook username or facebook.com link.' };
    }
    const cleanPath = parsed.pathname.replace(/^\/+|\/+$/g, '');
    if (!cleanPath && !parsed.searchParams.get('id')) {
      return { valid: false, value: '', error: 'Include your Facebook profile handle or ID.' };
    }
    return { valid: true, value: parsed.toString().slice(0, 240) };
  }
  const handle = trimmed.replace(/^@+/, '').trim();
  if (!/^[a-zA-Z0-9._-]{2,60}$/.test(handle)) {
    return { valid: false, value: '', error: 'Enter a valid Facebook username or profile link.' };
  }
  return { valid: true, value: `https://facebook.com/${handle}` };
}

export function sanitizeSocialBindings(raw: unknown): {
  valid: boolean;
  bindings: SocialBindings;
  error?: string;
} {
  if (!raw || typeof raw !== 'object') {
    return { valid: true, bindings: {} };
  }
  const rec = raw as Record<string, unknown>;
  const out: SocialBindings = {};

  if (typeof rec.instagram === 'string' && rec.instagram.trim()) {
    const checked = normalizeInstagramBinding(rec.instagram);
    if (!checked.valid) return { valid: false, bindings: {}, error: checked.error };
    if (checked.value) out.instagram = checked.value;
  }
  if (typeof rec.whatsapp === 'string' && rec.whatsapp.trim()) {
    const checked = normalizeWhatsAppBinding(rec.whatsapp);
    if (!checked.valid) return { valid: false, bindings: {}, error: checked.error };
    if (checked.value) out.whatsapp = checked.value;
  }
  if (typeof rec.facebook === 'string' && rec.facebook.trim()) {
    const checked = normalizeFacebookBinding(rec.facebook);
    if (!checked.valid) return { valid: false, bindings: {}, error: checked.error };
    if (checked.value) out.facebook = checked.value;
  }

  return { valid: true, bindings: out };
}

export function parseSocialBindingsJson(rawJson: string | null | undefined): SocialBindings {
  if (!rawJson) return {};
  try {
    const parsed = JSON.parse(rawJson);
    const checked = sanitizeSocialBindings(parsed);
    return checked.valid ? checked.bindings : {};
  } catch {
    return {};
  }
}

export function formatSocialBindingLabel(platform: SocialPlatform, url: string): string {
  try {
    const parsed = new URL(url);
    if (platform === 'instagram') {
      const handle = parsed.pathname.split('/').filter(Boolean)[0];
      return handle ? `@${handle}` : 'Instagram';
    }
    if (platform === 'whatsapp') {
      const digits = parsed.pathname.replace(/\D/g, '');
      return digits ? `+${digits}` : 'WhatsApp';
    }
    if (platform === 'facebook') {
      const id = parsed.searchParams.get('id');
      if (id) return `fb/${id}`;
      const handle = parsed.pathname.split('/').filter(Boolean)[0];
      return handle ? `@${handle}` : 'Facebook';
    }
  } catch {
    // Fallback below
  }
  return platform.charAt(0).toUpperCase() + platform.slice(1);
}
