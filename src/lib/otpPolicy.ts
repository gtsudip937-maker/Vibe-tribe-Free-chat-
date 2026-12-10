import crypto from 'node:crypto';

export type OtpPurpose = 'login' | 'recovery' | 'signup';

export const OTP_LENGTH = 6;
export const OTP_TTL_MS = 5 * 60 * 1000;
export const OTP_TTL_SEC = 300;
export const OTP_RESEND_COOLDOWN_MS = 45 * 1000;
export const OTP_RESEND_COOLDOWN_SEC = 45;
export const OTP_MAX_VERIFY_ATTEMPTS = 5;

const RETRYABLE_HTTP_STATUSES = new Set([
  408, 425, 429,
  500, 502, 503, 504,
  520, 521, 522, 523, 524, 525, 526, 527, 530,
]);

export function normalizeOtpPurpose(raw: string | undefined | null): OtpPurpose {
  if (raw === 'recovery') return 'recovery';
  if (raw === 'signup') return 'signup';
  return 'login';
}

export function generateNumericOtp(length = OTP_LENGTH): string {
  const min = 10 ** (length - 1);
  const max = 10 ** length;
  return String(crypto.randomInt(min, max));
}

export function hashOtpCode(code: string, secret: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const digest = crypto
    .createHmac('sha256', secret)
    .update(`${salt}:${code}`)
    .digest('hex');
  return `hmac$${salt}$${digest}`;
}

export function verifyOtpCodeHash(
  code: string,
  storedHash: string,
  secret: string,
  legacyVerifier?: (plain: string, stored: string) => boolean
): boolean {
  if (!code || !storedHash) return false;
  if (storedHash.startsWith('hmac$')) {
    const parts = storedHash.split('$');
    if (parts.length !== 3) return false;
    const [, salt, expectedHex] = parts;
    if (!salt || !expectedHex) return false;
    const actualBuf = crypto
      .createHmac('sha256', secret)
      .update(`${salt}:${code}`)
      .digest();
    const expectedBuf = Buffer.from(expectedHex, 'hex');
    if (actualBuf.length !== expectedBuf.length) return false;
    return crypto.timingSafeEqual(actualBuf, expectedBuf);
  }
  return legacyVerifier ? legacyVerifier(code, storedHash) : false;
}

export function maskEmailAddress(email: string | undefined | null): string {
  const clean = (email || '').trim().toLowerCase();
  const atIdx = clean.indexOf('@');
  if (atIdx <= 0) return 'invalid-email';
  const local = clean.slice(0, atIdx);
  const domain = clean.slice(atIdx + 1);
  if (local.length <= 2) {
    return `${local[0]}***@${domain}`;
  }
  return `${local.slice(0, 2)}***${local.slice(-1)}@${domain}`;
}

export function computeResendCooldownState(
  lastCreatedAtMs: number | null | undefined,
  nowMs: number,
  cooldownMs = OTP_RESEND_COOLDOWN_MS
): { allowed: boolean; retryAfterSec: number } {
  if (!lastCreatedAtMs || !Number.isFinite(lastCreatedAtMs)) {
    return { allowed: true, retryAfterSec: 0 };
  }
  const elapsed = nowMs - lastCreatedAtMs;
  if (elapsed < 0) {
    return { allowed: false, retryAfterSec: Math.ceil(cooldownMs / 1000) };
  }
  if (elapsed < cooldownMs) {
    return {
      allowed: false,
      retryAfterSec: Math.max(1, Math.ceil((cooldownMs - elapsed) / 1000)),
    };
  }
  return { allowed: true, retryAfterSec: 0 };
}

export function sanitizeProviderErrorSnippet(rawBody: string): string {
  const trimmed = (rawBody || '').trim();
  if (!trimmed) return '';
  if (/<!doctype\s+html|<html[\s>]/i.test(trimmed)) {
    const cfCodeMatch = trimmed.match(/Error\s+(\d{3})/i);
    if (cfCodeMatch) {
      return `Upstream gateway Cloudflare error ${cfCodeMatch[1]}`;
    }
    if (/cloudflare/i.test(trimmed)) {
      return 'Upstream Cloudflare gateway HTML error';
    }
    return 'Upstream returned HTML error page instead of JSON';
  }
  return trimmed.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 220);
}

export interface BrevoErrorClassification {
  retryable: boolean;
  code: string;
  status: number;
  message: string;
}

export function classifyBrevoHttpError(status: number, bodyText: string): BrevoErrorClassification {
  let providerCode = '';
  let providerMessage = '';
  const trimmed = (bodyText || '').trim();
  if (trimmed.startsWith('{')) {
    try {
      const parsed = JSON.parse(trimmed) as { code?: unknown; message?: unknown };
      if (typeof parsed.code === 'string') providerCode = parsed.code;
      if (typeof parsed.message === 'string') providerMessage = parsed.message;
    } catch {
      // Fall back to sanitized snippet
    }
  }

  const isHtmlGateway = /<!doctype\s+html|<html[\s>]/i.test(trimmed);
  const safeDetail = sanitizeProviderErrorSnippet(providerMessage || trimmed);

  if (RETRYABLE_HTTP_STATUSES.has(status) || isHtmlGateway) {
    const cfNote = status >= 520 && status <= 530 ? 'Cloudflare origin unreachable' : 'Brevo email service temporarily unavailable';
    return {
      retryable: true,
      code: status === 429 ? 'BREVO_RATE_LIMITED' : `BREVO_TRANSIENT_${status}`,
      status,
      message: `${cfNote} (HTTP ${status}). Please try again in a moment.`,
    };
  }

  if (status === 401) {
    if (/unrecognised\s+ip|authorized\s+ip|ip\s+address/i.test(providerMessage || safeDetail)) {
      return {
        retryable: false,
        code: 'BREVO_IP_BLOCKED',
        status,
        message:
          'Brevo rejected this server IP (401). Disable "Authorized IPs" restriction in Brevo > Security because cloud hosting uses dynamic IPs.',
      };
    }
    return {
      retryable: false,
      code: 'BREVO_UNAUTHORIZED',
      status,
      message:
        'Brevo rejected the API key (401). Check that the active v3 SMTP API key (xkeysib-...) is saved correctly.',
    };
  }

  if (status === 402 || status === 403 || providerCode === 'not_enough_credits') {
    return {
      retryable: false,
      code: 'BREVO_ACCOUNT_RESTRICTED',
      status,
      message:
        'Brevo transactional email sending is currently blocked or out of quota on the provider account. Verify Brevo SMTP activation and daily credits.',
    };
  }

  if (status === 400) {
    if (/sender|not valid|unverified/i.test(providerMessage || safeDetail)) {
      return {
        retryable: false,
        code: 'BREVO_INVALID_SENDER',
        status,
        message:
          'Brevo rejected the sender address or recipient format (400). Confirm BREVO_SENDER_EMAIL is verified in Brevo > Senders & IP.',
      };
    }
    return {
      retryable: false,
      code: 'BREVO_BAD_REQUEST',
      status,
      message: `Brevo rejected the email request (400): ${safeDetail || 'Invalid parameters.'}`,
    };
  }

  return {
    retryable: status >= 500,
    code: `BREVO_HTTP_${status}`,
    status,
    message: `Brevo email delivery failed (${status})${safeDetail ? `: ${safeDetail}` : '.'}`,
  };
}

export function isRetryableNetworkError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const e = err as { name?: string; code?: string; message?: string; cause?: { code?: string; message?: string } };
  if (e.name === 'AbortError' || e.name === 'TimeoutError') return true;
  const combined = `${e.code || ''} ${e.cause?.code || ''} ${e.message || ''} ${e.cause?.message || ''}`;
  return /ECONNRESET|ECONNREFUSED|ETIMEDOUT|EPIPE|EAI_AGAIN|ENOTFOUND|ENETUNREACH|EHOSTUNREACH|UND_ERR_|fetch failed|network|socket|timeout|aborted/i.test(
    combined
  );
}

export function parseBrevoSuccessResponse(
  status: number,
  contentType: string | null,
  bodyText: string
): { accepted: boolean; messageId?: string; retryable?: boolean; reason?: string } {
  const trimmed = (bodyText || '').trim();
  if (/<!doctype\s+html|<html[\s>]/i.test(trimmed)) {
    return {
      accepted: false,
      retryable: true,
      reason: 'Upstream returned an HTML challenge page instead of Brevo API confirmation.',
    };
  }

  const ct = (contentType || '').toLowerCase();
  if (ct && !ct.includes('json') && !trimmed.startsWith('{')) {
    return {
      accepted: false,
      retryable: true,
      reason: `Unexpected non-JSON Brevo response (${ct || 'unknown'}).`,
    };
  }

  if (!trimmed) {
    return {
      accepted: false,
      retryable: true,
      reason: `Brevo returned empty body (${status}) without messageId confirmation.`,
    };
  }

  try {
    const parsed = JSON.parse(trimmed) as {
      messageId?: unknown;
      messageIds?: unknown;
      code?: unknown;
      message?: unknown;
    };
    if (typeof parsed.messageId === 'string' && parsed.messageId.trim().length > 0) {
      return { accepted: true, messageId: parsed.messageId.trim() };
    }
    if (
      Array.isArray(parsed.messageIds) &&
      parsed.messageIds.length > 0 &&
      typeof parsed.messageIds[0] === 'string' &&
      parsed.messageIds[0].trim().length > 0
    ) {
      return { accepted: true, messageId: parsed.messageIds[0].trim() };
    }
    if (typeof parsed.code === 'string' || typeof parsed.message === 'string') {
      return {
        accepted: false,
        retryable: status >= 500,
        reason: sanitizeProviderErrorSnippet(String(parsed.message || parsed.code)),
      };
    }
    return {
      accepted: false,
      retryable: true,
      reason: 'Brevo response did not include a confirmation messageId.',
    };
  } catch {
    return {
      accepted: false,
      retryable: true,
      reason: 'Brevo returned malformed JSON without delivery confirmation.',
    };
  }
}

export function parseRetryAfterMs(headerVal: string | null | undefined, maxMs = 4000): number | null {
  if (!headerVal) return null;
  const trimmed = headerVal.trim();
  if (!trimmed) return null;
  const asSeconds = Number(trimmed);
  if (Number.isFinite(asSeconds) && asSeconds >= 0) {
    return Math.min(maxMs, Math.max(0, Math.round(asSeconds * 1000)));
  }
  const asDate = Date.parse(trimmed);
  if (Number.isFinite(asDate)) {
    const diff = asDate - Date.now();
    if (diff > 0) {
      return Math.min(maxMs, diff);
    }
  }
  return null;
}

export function computeBackoffDelayMs(
  retryIndex: number,
  opts?: {
    baseDelayMs?: number;
    maxDelayMs?: number;
    jitterRatio?: number;
    retryAfterHeader?: string | null;
    randomFn?: () => number;
  }
): number {
  const base = opts?.baseDelayMs ?? 700;
  const maxDelay = opts?.maxDelayMs ?? 4000;
  const jitterRatio = opts?.jitterRatio ?? 0.3;
  const rand = opts?.randomFn ?? Math.random;

  const exponential = Math.min(maxDelay, base * 2 ** Math.max(0, retryIndex));
  const jitter = Math.round(exponential * jitterRatio * Math.max(0, Math.min(1, rand())));
  const computed = Math.min(maxDelay, exponential + jitter);

  const retryAfter = parseRetryAfterMs(opts?.retryAfterHeader, maxDelay);
  if (retryAfter !== null) {
    return Math.min(maxDelay, Math.max(computed, retryAfter));
  }
  return computed;
}
