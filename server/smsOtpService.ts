import { db } from './db.ts';
import { decryptSecret } from './authUtils.ts';
import {
  buildFast2SmsPayload,
  buildSmsOtpMessage,
  extractIndianLocalDigits,
  formatFast2SmsError,
  normalizeFast2SmsRoute,
  resolveActiveSmsProvider,
  validateSmsWebhookUrl,
  type Fast2SmsRoute,
  type SmsProviderId,
} from '../src/lib/smsOtp.ts';

export class SmsDeliveryError extends Error {
  code: string;
  httpStatus: number;
  retryable: boolean;

  constructor(code: string, message: string, httpStatus = 502, retryable = true) {
    super(message);
    this.name = 'SmsDeliveryError';
    this.code = code;
    this.httpStatus = httpStatus;
    this.retryable = retryable;
  }
}

interface RawSmsSettingsRow {
  twilio_account_sid: string;
  twilio_auth_token_enc: string;
  twilio_from_number: string;
  fast2sms_api_key_enc: string;
  fast2sms_route?: string;
  fast2sms_sender_id?: string;
  fast2sms_dlt_message_id?: string;
  msg91_auth_key_enc: string;
  msg91_template_id: string;
  twofactor_api_key_enc: string;
  webhook_url: string;
  webhook_secret_enc: string;
  updated_at: number;
}

interface ResolvedSmsConfig {
  provider: SmsProviderId | null;
  savedInOwnerPanel: boolean;
  twilioAccountSid: string;
  twilioAuthToken: string;
  twilioFromNumber: string;
  fast2smsApiKey: string;
  fast2smsRoute: Fast2SmsRoute;
  fast2smsSenderId: string;
  fast2smsDltMessageId: string;
  msg91AuthKey: string;
  msg91TemplateId: string;
  twofactorApiKey: string;
  webhookUrl: string;
  webhookSecret: string;
}

function safeDecrypt(enc: string | undefined): string {
  if (!enc) return '';
  try {
    return decryptSecret(enc) || '';
  } catch {
    return '';
  }
}

function readStoredSmsRow(): RawSmsSettingsRow | undefined {
  try {
    return db
      .prepare(
        `SELECT twilio_account_sid, twilio_auth_token_enc, twilio_from_number,
                fast2sms_api_key_enc, fast2sms_route, fast2sms_sender_id, fast2sms_dlt_message_id,
                msg91_auth_key_enc, msg91_template_id,
                twofactor_api_key_enc, webhook_url, webhook_secret_enc, updated_at
         FROM sms_settings WHERE id = 'default'`
      )
      .get() as RawSmsSettingsRow | undefined;
  } catch {
    return undefined;
  }
}

function resolveSmsConfig(): ResolvedSmsConfig {
  const row = readStoredSmsRow();
  const twilioAccountSid = (row?.twilio_account_sid || process.env.TWILIO_ACCOUNT_SID || '').trim();
  const twilioAuthToken = (safeDecrypt(row?.twilio_auth_token_enc) || process.env.TWILIO_AUTH_TOKEN || '').trim();
  const twilioFromNumber = (row?.twilio_from_number || process.env.TWILIO_FROM_NUMBER || '').trim();
  const fast2smsApiKey = (safeDecrypt(row?.fast2sms_api_key_enc) || process.env.FAST2SMS_API_KEY || '').trim();
  const fast2smsRoute = normalizeFast2SmsRoute(row?.fast2sms_route || process.env.FAST2SMS_ROUTE);
  const fast2smsSenderId = (row?.fast2sms_sender_id || process.env.FAST2SMS_SENDER_ID || '').trim();
  const fast2smsDltMessageId = (row?.fast2sms_dlt_message_id || process.env.FAST2SMS_DLT_MESSAGE_ID || '').trim();
  const msg91AuthKey = (safeDecrypt(row?.msg91_auth_key_enc) || process.env.MSG91_AUTH_KEY || '').trim();
  const msg91TemplateId = (row?.msg91_template_id || process.env.MSG91_TEMPLATE_ID || '').trim();
  const twofactorApiKey = (safeDecrypt(row?.twofactor_api_key_enc) || process.env.TWOFACTOR_API_KEY || '').trim();
  const webhookUrl = (row?.webhook_url || process.env.SMS_WEBHOOK_URL || '').trim();
  const webhookSecret = (safeDecrypt(row?.webhook_secret_enc) || process.env.SMS_WEBHOOK_SECRET || '').trim();

  const provider = resolveActiveSmsProvider({
    fast2smsApiKey,
    twilioAccountSid,
    twilioAuthToken,
    twilioFromNumber,
    msg91AuthKey,
    msg91TemplateId,
    twofactorApiKey,
    webhookUrl,
    webhookSecret,
  });

  const savedInOwnerPanel = Boolean(
    row &&
      (row.fast2sms_api_key_enc ||
        row.twilio_auth_token_enc ||
        row.msg91_auth_key_enc ||
        row.twofactor_api_key_enc ||
        row.webhook_url)
  );

  return {
    provider,
    savedInOwnerPanel,
    twilioAccountSid,
    twilioAuthToken,
    twilioFromNumber,
    fast2smsApiKey,
    fast2smsRoute,
    fast2smsSenderId,
    fast2smsDltMessageId,
    msg91AuthKey,
    msg91TemplateId,
    twofactorApiKey,
    webhookUrl,
    webhookSecret,
  };
}

export function getSmsDeliveryStatus() {
  const cfg = resolveSmsConfig();
  return {
    configured: Boolean(cfg.provider),
    provider: cfg.provider,
    savedInOwnerPanel: cfg.savedInOwnerPanel,
    hasFast2Sms: Boolean(cfg.fast2smsApiKey),
    fast2smsRoute: cfg.fast2smsRoute,
    fast2smsSenderId: cfg.fast2smsSenderId,
    fast2smsDltMessageId: cfg.fast2smsDltMessageId,
    hasTwilio: Boolean(cfg.twilioAccountSid && cfg.twilioAuthToken && cfg.twilioFromNumber),
    hasMsg91: Boolean(cfg.msg91AuthKey && cfg.msg91TemplateId),
    hasTwoFactor: Boolean(cfg.twofactorApiKey),
    hasWebhook: Boolean(cfg.webhookUrl && validateSmsWebhookUrl(cfg.webhookUrl).ok),
    twilioAccountSid: cfg.twilioAccountSid,
    twilioFromNumber: cfg.twilioFromNumber,
    msg91TemplateId: cfg.msg91TemplateId,
    webhookUrl: cfg.webhookUrl,
  };
}

export async function sendRealSmsOtp(
  phoneE164: string,
  code: string,
  purpose: 'login' | 'recovery' | 'test'
): Promise<{ provider: SmsProviderId }> {
  const cfg = resolveSmsConfig();
  if (!cfg.provider) {
    throw new SmsDeliveryError(
      'SMS_OTP_NOT_CONFIGURED',
      'Phone SMS OTP is not configured yet. Open Owner Admin > Email & SMS and add Fast2SMS, Twilio, MSG91, 2Factor, or an HTTPS SMS Webhook.',
      503,
      false
    );
  }

  const message = buildSmsOtpMessage(code, purpose);
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 12000);

  try {
    if (cfg.provider === 'fast2sms') {
      if (cfg.fast2smsRoute === 'dlt' && (!cfg.fast2smsSenderId || !cfg.fast2smsDltMessageId)) {
        throw new SmsDeliveryError(
          'FAST2SMS_DLT_INCOMPLETE',
          'Fast2SMS DLT route requires both Sender ID and DLT Message ID.',
          400,
          false
        );
      }
      const localNumber = extractIndianLocalDigits(phoneE164);
      const payload = buildFast2SmsPayload({
        route: cfg.fast2smsRoute,
        localNumber,
        code,
        message,
        senderId: cfg.fast2smsSenderId,
        dltMessageId: cfg.fast2smsDltMessageId,
      });
      const resp = await fetch('https://www.fast2sms.com/dev/bulkV2', {
        method: 'POST',
        headers: {
          authorization: cfg.fast2smsApiKey,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(payload),
        signal: controller.signal,
      });
      if (!resp.ok) {
        const bodyText = await resp.text().catch(() => '');
        throw new SmsDeliveryError(
          'FAST2SMS_FAILED',
          formatFast2SmsError(resp.status, bodyText),
          502,
          resp.status >= 500
        );
      }
      const data = (await resp.json().catch(() => ({}))) as {
        return?: boolean;
        status_code?: number;
        message?: string | string[];
      };
      if (data && data.return === false) {
        throw new SmsDeliveryError(
          'FAST2SMS_REJECTED',
          formatFast2SmsError(resp.status, JSON.stringify(data)),
          502,
          false
        );
      }
      return { provider: 'fast2sms' };
    }

    if (cfg.provider === 'twilio') {
      const auth = Buffer.from(`${cfg.twilioAccountSid}:${cfg.twilioAuthToken}`).toString('base64');
      const form = new URLSearchParams({
        To: phoneE164,
        From: cfg.twilioFromNumber,
        Body: message,
      });
      const resp = await fetch(
        `https://api.twilio.com/2010-04-01/Accounts/${encodeURIComponent(cfg.twilioAccountSid)}/Messages.json`,
        {
          method: 'POST',
          headers: {
            Authorization: `Basic ${auth}`,
            'Content-Type': 'application/x-www-form-urlencoded',
          },
          body: form.toString(),
          signal: controller.signal,
        }
      );
      if (!resp.ok) {
        const bodyText = await resp.text().catch(() => '');
        throw new SmsDeliveryError(
          'TWILIO_FAILED',
          `Twilio SMS delivery failed (${resp.status})${bodyText ? `: ${bodyText.slice(0, 140)}` : ''}.`,
          502,
          resp.status >= 500
        );
      }
      return { provider: 'twilio' };
    }

    if (cfg.provider === 'msg91') {
      const mobileDigits = phoneE164.replace(/\D/g, '');
      const resp = await fetch('https://control.msg91.com/api/v5/otp', {
        method: 'POST',
        headers: {
          authkey: cfg.msg91AuthKey,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          template_id: cfg.msg91TemplateId,
          mobile: mobileDigits,
          otp: code,
        }),
        signal: controller.signal,
      });
      if (!resp.ok) {
        const bodyText = await resp.text().catch(() => '');
        throw new SmsDeliveryError(
          'MSG91_FAILED',
          `MSG91 SMS delivery failed (${resp.status})${bodyText ? `: ${bodyText.slice(0, 140)}` : ''}.`,
          502,
          resp.status >= 500
        );
      }
      return { provider: 'msg91' };
    }

    if (cfg.provider === 'twofactor') {
      const mobileDigits = extractIndianLocalDigits(phoneE164);
      const resp = await fetch(
        `https://2factor.in/API/V1/${encodeURIComponent(cfg.twofactorApiKey)}/SMS/${encodeURIComponent(mobileDigits)}/${encodeURIComponent(code)}`,
        { method: 'GET', signal: controller.signal }
      );
      if (!resp.ok) {
        throw new SmsDeliveryError(
          'TWOFACTOR_FAILED',
          `2Factor SMS delivery failed (${resp.status}).`,
          502,
          resp.status >= 500
        );
      }
      return { provider: 'twofactor' };
    }

    // Custom HTTPS webhook
    const check = validateSmsWebhookUrl(cfg.webhookUrl);
    if (!check.ok || !check.url) {
      throw new SmsDeliveryError('SMS_WEBHOOK_INVALID', 'Configured SMS webhook URL is invalid.', 503, false);
    }
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (cfg.webhookSecret) {
      headers['X-Webhook-Secret'] = cfg.webhookSecret;
    }
    const resp = await fetch(check.url, {
      method: 'POST',
      headers,
      body: JSON.stringify({ phone: phoneE164, code, purpose, message }),
      signal: controller.signal,
    });
    if (!resp.ok) {
      throw new SmsDeliveryError(
        'SMS_WEBHOOK_FAILED',
        `SMS webhook returned HTTP ${resp.status}.`,
        502,
        resp.status >= 500
      );
    }
    return { provider: 'webhook' };
  } catch (err) {
    if (err instanceof SmsDeliveryError) throw err;
    const isAbort = err instanceof Error && err.name === 'AbortError';
    throw new SmsDeliveryError(
      isAbort ? 'SMS_TIMEOUT' : 'SMS_NETWORK_ERROR',
      isAbort ? 'SMS provider timed out. Please try again.' : 'Unable to reach SMS provider right now.',
      502,
      true
    );
  } finally {
    clearTimeout(timeout);
  }
}
