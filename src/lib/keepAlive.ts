export const KEEP_ALIVE_INTERVAL_MS = 8 * 60 * 1000;
export const KEEP_ALIVE_WARMUP_MS = 60 * 1000;

export function isSafePublicHttpsOrigin(raw: string): string | null {
  const trimmed = (raw || '').trim();
  if (!trimmed) return null;
  const candidate = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  try {
    const parsed = new URL(candidate);
    if (parsed.protocol !== 'https:') return null;
    const host = parsed.hostname.toLowerCase();
    if (
      !host ||
      host === 'localhost' ||
      host === '127.0.0.1' ||
      host === '0.0.0.0' ||
      host === '::1' ||
      host.startsWith('10.') ||
      host.startsWith('192.168.') ||
      host.endsWith('.local')
    ) {
      return null;
    }
    return parsed.origin;
  } catch {
    return null;
  }
}

export function buildKeepAlivePingTargets(input: {
  renderExternalUrl?: string | null;
  publicUrl?: string | null;
  customDomain?: string | null;
}): string[] {
  const seen = new Set<string>();
  const rawList = [input.renderExternalUrl || '', input.publicUrl || '', input.customDomain || ''];
  for (const raw of rawList) {
    const origin = isSafePublicHttpsOrigin(raw);
    if (origin) {
      seen.add(`${origin}/api/ping`);
    }
  }
  return Array.from(seen);
}
