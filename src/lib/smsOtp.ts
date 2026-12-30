export type SmsProviderId = 'twilio' | 'fast2sms' | 'msg91' | 'twofactor' | 'webhook';

export type Fast2SmsRoute = 'otp' | 'q' | 'dlt';

export interface SmsConfigInput {
  twilioAccountSid?: string;
  twilioAuthToken?: string;
  twilioFromNumber?: string;
  fast2smsApiKey?: string;
  msg91AuthKey?: string;
  msg91TemplateId?: string;
  twofactorApiKey?: string;
  webhookUrl?: string;
  webhookSecret?: string;
}

export function normalizeFast2SmsRoute(raw: unknown): Fast2SmsRoute {
  if (raw === 'q' || raw === 'dlt' || raw === 'otp') return raw;
  return 'otp';
}

export function buildFast2SmsPayload(params: {
  route: Fast2SmsRoute;
  localNumber: string;
  code: string;
  message: string;
  senderId?: string;
  dltMessageId?: string;
}): Record<string, string | number> {
  if (params.route === 'q') {
    return {
      route: 'q',
      message: params.message,
      language: 'english',
      flash: 0,
      numbers: params.localNumber,
    };
  }
  if (params.route === 'dlt') {
    return {
      route: 'dlt',
      sender_id: (params.senderId || '').trim(),
      message: (params.dltMessageId || '').trim(),
      variables_values: params.code,
      flash: 0,
      numbers: params.localNumber,
    };
  }
  return {
    route: 'otp',
    variables_values: params.code,
    numbers: params.localNumber,
  };
}

export function formatFast2SmsError(status: number, rawBody: string): string {
  let statusCode: number | undefined;
  let parsedMessage = '';

  const trimmed = (rawBody || '').trim();
  if (trimmed) {
    try {
      const parsed = JSON.parse(trimmed) as { status_code?: number; message?: string | string[] };
      if (typeof parsed.status_code === 'number') statusCode = parsed.status_code;
      if (Array.isArray(parsed.message)) {
        parsedMessage = parsed.message.join(', ');
      } else if (typeof parsed.message === 'string') {
        parsedMessage = parsed.message;
      }
    } catch {
      parsedMessage = trimmed.slice(0, 180);
    }
  }

  const lower = parsedMessage.toLowerCase();
  if (statusCode === 996 || lower.includes('website verification')) {
    return 'Fast2SMS blocked the OTP route until website verification is complete. Open Fast2SMS Dashboard → OTP Message menu to verify your website, OR switch Fast2SMS Route below to Quick SMS (testing, ~₹5/SMS) or DLT (with Sender ID & Message ID).';
  }
  if (statusCode === 995 || lower.includes('minimum recharge') || lower.includes('insufficient')) {
    return `Fast2SMS requires account recharge/balance before sending SMS (${parsedMessage || `HTTP ${status}`}).`;
  }
  if (statusCode === 412 || lower.includes('invalid authentication')) {
    return 'Fast2SMS rejected your API key. Double-check the Authorization Key in Fast2SMS Dashboard → Dev API.';
  }

  const detail = parsedMessage ? `: ${parsedMessage.slice(0, 180)}` : '';
  return `Fast2SMS rejected the SMS request (${status})${detail}.`;
}

export function normalizePhoneDigits(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  return raw.replace(/\D/g, '');
}

export function normalizePhoneE164(countryCode: unknown, phoneInput: unknown): string | null {
  const rawPhone = typeof phoneInput === 'string' ? phoneInput.trim() : '';
  if (!rawPhone) return null;

  if (rawPhone.startsWith('+')) {
    const digits = rawPhone.replace(/\D/g, '');
    if (digits.length < 10 || digits.length > 15) return null;
    return `+${digits}`;
  }

  const ccRaw = typeof countryCode === 'string' ? countryCode.trim() : '+91';
  const ccDigits = ccRaw.replace(/\D/g, '') || '91';
  let localDigits = rawPhone.replace(/\D/g, '');
  if (!localDigits) return null;

  // Strip a single leading trunk zero for common Indian/UK local inputs (e.g. 09876543210 -> 9876543210)
  if (localDigits.length === 11 && localDigits.startsWith('0')) {
    localDigits = localDigits.slice(1);
  }
  // If user pasted country code without '+' (e.g. 919876543210 with +91 selected), avoid doubling
  if (localDigits.startsWith(ccDigits) && localDigits.length >= ccDigits.length + 10) {
    if (localDigits.length <= 15) {
      return `+${localDigits}`;
    }
  }

  const combined = `${ccDigits}${localDigits}`;
  if (combined.length < 10 || combined.length > 15) return null;
  if (ccDigits === '91' && localDigits.length !== 10) return null;
  return `+${combined}`;
}

export function maskPhoneNumber(phoneE164: string): string {
  const clean = (phoneE164 || '').trim();
  const digits = clean.replace(/\D/g, '');
  if (digits.length < 6) return '••••';
  const tail = digits.slice(-4);
  const ccLen = clean.startsWith('+91') ? 2 : Math.max(0, digits.length - 10);
  const cc = ccLen > 0 ? `+${digits.slice(0, ccLen)} ` : '+';
  return `${cc}••••••${tail}`;
}

export function buildSmsOtpMessage(code: string, purpose: 'login' | 'recovery' | 'test'): string {
  const cleanCode = String(code || '').replace(/\D/g, '').slice(0, 6);
  if (purpose === 'recovery') {
    return `Your VIBE TRIBE password reset OTP is ${cleanCode}. Valid for 5 minutes. Do not share it with anyone.`;
  }
  if (purpose === 'test') {
    return `Your VIBE TRIBE SMS OTP test code is ${cleanCode}. SMS delivery is working.`;
  }
  return `Your VIBE TRIBE login OTP is ${cleanCode}. Valid for 5 minutes. Do not share it with anyone.`;
}

function isPrivateOrLocalHostname(hostname: string): boolean {
  const lower = hostname.trim().toLowerCase().replace(/^\[|\]$/g, '');
  if (!lower) return true;
  if (lower === 'localhost' || lower.endsWith('.localhost') || lower.endsWith('.local')) return true;
  if (lower === '::1' || lower === '0.0.0.0') return true;
  if (/^127\./.test(lower)) return true;
  if (/^10\./.test(lower)) return true;
  if (/^192\.168\./.test(lower)) return true;
  if (/^169\.254\./.test(lower)) return true;
  if (/^172\.(1[6-9]|2\d|3[0-1])\./.test(lower)) return true;
  if (/^(fc|fd|fe80)/i.test(lower)) return true;
  return false;
}

export function validateSmsWebhookUrl(raw: unknown): { ok: true; url: string } | { ok: false; error: string } {
  const trimmed = typeof raw === 'string' ? raw.trim() : '';
  if (!trimmed) return { ok: true, url: '' };
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { ok: false, error: 'Enter a valid HTTPS webhook URL.' };
  }
  if (parsed.protocol !== 'https:') {
    return { ok: false, error: 'SMS webhook URL must use HTTPS.' };
  }
  if (isPrivateOrLocalHostname(parsed.hostname)) {
    return { ok: false, error: 'SMS webhook URL cannot target localhost or private network addresses.' };
  }
  return { ok: true, url: parsed.toString() };
}

export function resolveActiveSmsProvider(cfg: SmsConfigInput): SmsProviderId | null {
  if (cfg.fast2smsApiKey?.trim()) return 'fast2sms';
  if (cfg.twilioAccountSid?.trim() && cfg.twilioAuthToken?.trim() && cfg.twilioFromNumber?.trim()) {
    return 'twilio';
  }
  if (cfg.msg91AuthKey?.trim() && cfg.msg91TemplateId?.trim()) return 'msg91';
  if (cfg.twofactorApiKey?.trim()) return 'twofactor';
  if (cfg.webhookUrl?.trim() && validateSmsWebhookUrl(cfg.webhookUrl).ok) return 'webhook';
  return null;
}

export function extractIndianLocalDigits(phoneE164: string): string {
  const digits = phoneE164.replace(/\D/g, '');
  if (digits.startsWith('91') && digits.length === 12) {
    return digits.slice(2);
  }
  return digits.slice(-10);
}
