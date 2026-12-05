export interface BioSocialLinkInput {
  label: string;
  url: string;
}

export function normalizeBioUrl(raw: string): { valid: boolean; url: string; reason?: string } {
  const trimmed = (raw || '').trim();
  if (!trimmed) return { valid: true, url: '' };

  const lower = trimmed.toLowerCase();
  if (
    lower.startsWith('javascript:') ||
    lower.startsWith('data:') ||
    lower.startsWith('vbscript:') ||
    lower.startsWith('file:')
  ) {
    return { valid: false, url: '', reason: 'Only safe http/https social links are allowed.' };
  }

  const candidate = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  try {
    const parsed = new URL(candidate);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return { valid: false, url: '', reason: 'Only HTTP/HTTPS links are allowed.' };
    }
    if (!parsed.hostname.includes('.')) {
      return { valid: false, url: '', reason: 'Enter a valid social media or website URL.' };
    }
    return { valid: true, url: parsed.toString().slice(0, 300) };
  } catch {
    return { valid: false, url: '', reason: 'Enter a valid social media or website URL.' };
  }
}

export function inferLinkLabel(url: string): string {
  try {
    const host = new URL(url).hostname.replace(/^www\./, '').toLowerCase();
    if (host.includes('instagram.com')) return 'Instagram';
    if (host.includes('youtube.com') || host.includes('youtu.be')) return 'YouTube';
    if (host.includes('t.me') || host.includes('telegram')) return 'Telegram';
    if (host.includes('wa.me') || host.includes('whatsapp.com')) return 'WhatsApp';
    if (host.includes('twitter.com') || host.includes('x.com')) return 'X';
    if (host.includes('facebook.com')) return 'Facebook';
    if (host.includes('snapchat.com')) return 'Snapchat';
    if (host.includes('linkedin.com')) return 'LinkedIn';
    if (host.includes('github.com')) return 'GitHub';
    return host.split('.')[0].slice(0, 18) || 'Link';
  } catch {
    return 'Social Link';
  }
}

export function sanitizeBioLinks(raw: unknown): {
  valid: boolean;
  links: BioSocialLinkInput[];
  error?: string;
} {
  if (!Array.isArray(raw)) {
    return { valid: true, links: [] };
  }

  const out: BioSocialLinkInput[] = [];
  for (const item of raw.slice(0, 2)) {
    if (!item || typeof item !== 'object') continue;
    const rec = item as { label?: unknown; url?: unknown };
    const rawUrl = typeof rec.url === 'string' ? rec.url.trim() : '';
    if (!rawUrl) continue;

    const checked = normalizeBioUrl(rawUrl);
    if (!checked.valid) {
      return { valid: false, links: [], error: checked.reason || 'Invalid bio social link.' };
    }
    const cleanLabel =
      typeof rec.label === 'string' && rec.label.trim()
        ? rec.label.trim().slice(0, 24)
        : inferLinkLabel(checked.url);
    out.push({ label: cleanLabel, url: checked.url });
  }

  return { valid: true, links: out };
}
