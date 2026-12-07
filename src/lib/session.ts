export const SESSION_COOKIE_NAME = 'vt_session';
export const SESSION_TTL_MS = 365 * 24 * 60 * 60 * 1000;
export const SESSION_RENEW_THRESHOLD_MS = 330 * 24 * 60 * 60 * 1000;

export function computeSessionExpiry(nowMs: number = Date.now()): number {
  return nowMs + SESSION_TTL_MS;
}

export function shouldExtendSession(expiresAtMs: number, nowMs: number = Date.now()): boolean {
  const remaining = expiresAtMs - nowMs;
  if (remaining <= 0) return false;
  return remaining < SESSION_RENEW_THRESHOLD_MS;
}

export function shouldClearAuthSessionOnError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const status = (err as { status?: unknown }).status;
  return status === 401 || status === 403;
}

export function parseCookieValue(cookieHeader: string | undefined, name: string): string | undefined {
  if (!cookieHeader || !name) return undefined;
  const parts = cookieHeader.split(';');
  for (const part of parts) {
    const eqIdx = part.indexOf('=');
    if (eqIdx <= 0) continue;
    const k = part.slice(0, eqIdx).trim();
    if (k !== name) continue;
    const rawVal = part.slice(eqIdx + 1).trim();
    if (!rawVal) return undefined;
    try {
      return decodeURIComponent(rawVal);
    } catch {
      return rawVal;
    }
  }
  return undefined;
}

export function buildSessionCookieHeader(params: {
  value: string;
  maxAgeSec: number;
  isSecureContext: boolean;
}): string {
  const encoded = encodeURIComponent(params.value);
  const maxAge = Math.max(0, Math.floor(params.maxAgeSec));
  const expires = new Date(maxAge === 0 ? 0 : Date.now() + maxAge * 1000).toUTCString();
  const base = `${SESSION_COOKIE_NAME}=${encoded}; Path=/; Max-Age=${maxAge}; Expires=${expires}; HttpOnly`;
  if (params.isSecureContext) {
    return `${base}; SameSite=None; Secure; Partitioned`;
  }
  return `${base}; SameSite=Lax`;
}
