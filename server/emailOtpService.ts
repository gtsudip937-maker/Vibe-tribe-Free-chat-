import {
  classifyBrevoHttpError,
  computeBackoffDelayMs,
  isRetryableNetworkError,
  maskEmailAddress,
  parseBrevoSuccessResponse,
  sanitizeProviderErrorSnippet,
} from '../src/lib/otpPolicy.ts';

export class EmailDeliveryError extends Error {
  readonly code: string;
  readonly retryable: boolean;
  readonly httpStatus: number;

  constructor(message: string, code: string, retryable: boolean, httpStatus = 502) {
    super(message);
    this.name = 'EmailDeliveryError';
    this.code = code;
    this.retryable = retryable;
    this.httpStatus = httpStatus;
  }
}

export class InFlightOtpTracker {
  private readonly locks = new Map<string, number>();
  private readonly staleAfterMs: number;

  constructor(staleAfterMs = 45_000) {
    this.staleAfterMs = staleAfterMs;
  }

  tryAcquire(key: string, nowMs = Date.now()): boolean {
    const existingTs = this.locks.get(key);
    if (existingTs !== undefined && nowMs - existingTs < this.staleAfterMs) {
      return false;
    }
    this.locks.set(key, nowMs);
    return true;
  }

  release(key: string): void {
    this.locks.delete(key);
  }

  size(): number {
    return this.locks.size;
  }
}

export interface BrevoSendOptions {
  apiKey: string;
  senderEmail: string;
  senderName?: string;
  toEmail: string;
  subject: string;
  textContent: string;
  htmlContent: string;
  tags?: string[];
  timeoutMs?: number;
  maxAttempts?: number;
  baseDelayMs?: number;
  maxDelayMs?: number;
  fetchImpl?: typeof fetch;
  sleepImpl?: (ms: number) => Promise<void>;
}

const DEFAULT_TIMEOUT_MS = 7500;
const DEFAULT_MAX_ATTEMPTS = 3;
const DEFAULT_BASE_DELAY_MS = 700;
const DEFAULT_MAX_DELAY_MS = 3500;

function defaultSleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

let testFetchOverride: typeof fetch | null = null;
let testSleepOverride: ((ms: number) => Promise<void>) | null = null;

export function setBrevoClientHooksForTest(hooks: {
  fetchImpl?: typeof fetch | null;
  sleepImpl?: ((ms: number) => Promise<void>) | null;
} | null) {
  testFetchOverride = hooks?.fetchImpl ?? null;
  testSleepOverride = hooks?.sleepImpl ?? null;
}

export async function sendBrevoTransactionalEmail(
  options: BrevoSendOptions
): Promise<{ messageId: string; attempts: number }> {
  const apiKey = (options.apiKey || '').trim();
  const senderEmail = (options.senderEmail || '').trim().toLowerCase();
  const senderName = (options.senderName || 'VIBE TRIBE').trim() || 'VIBE TRIBE';
  const toEmail = (options.toEmail || '').trim().toLowerCase();

  if (!apiKey || !senderEmail || !toEmail) {
    throw new EmailDeliveryError(
      'Brevo API key, verified sender email, and recipient email are required.',
      'EMAIL_OTP_NOT_CONFIGURED',
      false,
      503
    );
  }

  const maxAttempts = Math.max(1, Math.min(5, options.maxAttempts ?? DEFAULT_MAX_ATTEMPTS));
  const timeoutMs = Math.max(500, Math.min(20_000, options.timeoutMs ?? DEFAULT_TIMEOUT_MS));
  const baseDelayMs = options.baseDelayMs ?? DEFAULT_BASE_DELAY_MS;
  const maxDelayMs = options.maxDelayMs ?? DEFAULT_MAX_DELAY_MS;
  const fetchFn = options.fetchImpl ?? testFetchOverride ?? fetch;
  const sleepFn = options.sleepImpl ?? testSleepOverride ?? defaultSleep;

  const payload = JSON.stringify({
    sender: { name: senderName, email: senderEmail },
    to: [{ email: toEmail }],
    replyTo: { name: senderName, email: senderEmail },
    subject: options.subject,
    textContent: options.textContent,
    htmlContent: options.htmlContent,
    ...(options.tags?.length ? { tags: options.tags } : {}),
  });

  let lastError: EmailDeliveryError | null = null;

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    let retryAfterHeader: string | null = null;

    try {
      const res = await fetchFn('https://api.brevo.com/v3/smtp/email', {
        method: 'POST',
        headers: {
          'api-key': apiKey,
          'Content-Type': 'application/json',
          Accept: 'application/json',
          'User-Agent': 'VIBE-TRIBE-Server/1.0',
        },
        body: payload,
        signal: controller.signal,
      });

      retryAfterHeader = res.headers?.get?.('retry-after') ?? null;
      const contentType = res.headers?.get?.('content-type') ?? null;
      const bodyText = await res.text();

      if (res.ok) {
        const check = parseBrevoSuccessResponse(res.status, contentType, bodyText);
        if (check.accepted && check.messageId) {
          return { messageId: check.messageId, attempts: attempt };
        }
        lastError = new EmailDeliveryError(
          check.reason || 'Brevo did not confirm OTP email acceptance.',
          'BREVO_UNCONFIRMED_ACCEPTANCE',
          Boolean(check.retryable),
          503
        );
      } else {
        const classified = classifyBrevoHttpError(res.status, bodyText);
        lastError = new EmailDeliveryError(
          classified.message,
          classified.code,
          classified.retryable,
          classified.retryable ? 503 : 502
        );
      }
    } catch (err) {
      const retryable = isRetryableNetworkError(err);
      const isTimeout = err instanceof Error && (err.name === 'AbortError' || err.name === 'TimeoutError');
      lastError = new EmailDeliveryError(
        isTimeout
          ? 'Brevo email request timed out while connecting to the gateway.'
          : 'Temporary network error connecting to Brevo email API.',
        isTimeout ? 'BREVO_TIMEOUT' : 'BREVO_NETWORK_ERROR',
        retryable,
        503
      );
    } finally {
      clearTimeout(timer);
    }

    if (!lastError.retryable || attempt >= maxAttempts) {
      console.error(
        `[OTP/Brevo] Send failed (attempt ${attempt}/${maxAttempts}, code=${lastError.code}, recipient=${maskEmailAddress(toEmail)}): ${lastError.message}`
      );
      throw lastError;
    }

    const waitMs = computeBackoffDelayMs(attempt - 1, {
      baseDelayMs,
      maxDelayMs,
      retryAfterHeader,
    });
    console.warn(
      `[OTP/Brevo] Transient error on attempt ${attempt}/${maxAttempts} (code=${lastError.code}, recipient=${maskEmailAddress(toEmail)}). Retrying in ${waitMs}ms.`
    );
    await sleepFn(waitMs);
  }

  throw (
    lastError ||
    new EmailDeliveryError(
      'Brevo email delivery failed after bounded retries.',
      'BREVO_RETRY_EXHAUSTED',
      true,
      503
    )
  );
}

export async function verifyBrevoAccountCredentials(
  apiKey: string,
  opts?: {
    timeoutMs?: number;
    maxAttempts?: number;
    baseDelayMs?: number;
    fetchImpl?: typeof fetch;
    sleepImpl?: (ms: number) => Promise<void>;
  }
): Promise<{ email?: string }> {
  const cleanKey = (apiKey || '').trim();
  if (!cleanKey) {
    throw new Error('Brevo API Key is required.');
  }
  const maxAttempts = Math.max(1, Math.min(3, opts?.maxAttempts ?? 2));
  const timeoutMs = Math.max(500, Math.min(15_000, opts?.timeoutMs ?? 8000));
  const baseDelayMs = opts?.baseDelayMs ?? 500;
  const fetchFn = opts?.fetchImpl ?? testFetchOverride ?? fetch;
  const sleepFn = opts?.sleepImpl ?? testSleepOverride ?? defaultSleep;

  let lastErr: Error | null = null;

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const res = await fetchFn('https://api.brevo.com/v3/account', {
        method: 'GET',
        headers: {
          'api-key': cleanKey,
          Accept: 'application/json',
          'User-Agent': 'VIBE-TRIBE-Server/1.0',
        },
        signal: controller.signal,
      });

      const bodyText = await res.text();
      if (!res.ok) {
        const classified = classifyBrevoHttpError(res.status, bodyText);
        if (!classified.retryable || attempt >= maxAttempts) {
          throw new Error(classified.message);
        }
        lastErr = new Error(classified.message);
      } else {
        if (/<!doctype\s+html|<html[\s>]/i.test(bodyText)) {
          lastErr = new Error('Brevo gateway returned an HTML challenge page.');
          if (attempt >= maxAttempts) throw lastErr;
        } else {
          const data = JSON.parse(bodyText) as { email?: string };
          return { email: data.email };
        }
      }
    } catch (err) {
      const msg = err instanceof Error ? sanitizeProviderErrorSnippet(err.message) : 'Brevo API check failed.';
      const retryable = isRetryableNetworkError(err);
      if (!retryable || attempt >= maxAttempts) {
        throw err instanceof Error ? err : new Error(msg);
      }
      lastErr = new Error(msg);
    } finally {
      clearTimeout(timer);
    }

    const waitMs = computeBackoffDelayMs(attempt - 1, { baseDelayMs, maxDelayMs: 2000 });
    await sleepFn(waitMs);
  }

  throw lastErr || new Error('Unable to verify Brevo API Key.');
}
