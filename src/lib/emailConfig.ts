export type EmailConfigResolution =
  | {
      provider: 'brevo';
      source: 'owner-dashboard' | 'secrets';
      apiKey: string;
      senderEmail: string;
      senderName: string;
    }
  | {
      provider: 'webhook';
      source: 'owner-dashboard' | 'secrets';
      webhookUrl: string;
      webhookSecret: string;
      senderEmail: string;
    }
  | {
      provider: 'gmail-smtp';
      source: 'owner-dashboard' | 'secrets';
      gmailUser: string;
      gmailAppPassword: string;
    }
  | {
      provider: 'smtp';
      source: 'owner-dashboard' | 'secrets';
      host: string;
      port: number;
      user: string;
      pass: string;
    }
  | {
      provider: 'resend';
      source: 'owner-dashboard' | 'secrets';
      apiKey: string;
      fromAddr: string;
    };

export function normalizeGoogleAppPassword(raw: string | undefined | null): {
  valid: boolean;
  normalized: string;
  error?: string;
} {
  const normalized = (raw || '').replace(/\s+/g, '');
  if (!normalized) {
    return { valid: false, normalized: '', error: 'Google App Password is required.' };
  }
  if (normalized.length !== 16) {
    return {
      valid: false,
      normalized,
      error:
        'Google App Password must be 16 characters (Account > Security > 2-Step Verification > App passwords).',
    };
  }
  return { valid: true, normalized };
}

export function maskGoogleAppPassword(appPassword: string | undefined | null): string {
  const clean = (appPassword || '').replace(/\s+/g, '');
  if (!clean) return '';
  if (clean.length <= 4) return '••••';
  return `•••• •••• •••• ${clean.slice(-4)}`;
}

export function isResendSandboxAddress(fromAddr: string | undefined | null): boolean {
  const normalized = (fromAddr || '').trim().toLowerCase();
  if (!normalized) return true;
  return normalized.includes('onboarding@resend.dev') || normalized.endsWith('@resend.dev>');
}

export function isResendSandboxOnly(cfg: EmailConfigResolution | null): boolean {
  if (!cfg || cfg.provider !== 'resend') return false;
  return isResendSandboxAddress(cfg.fromAddr);
}

export interface EmailConfigInputs {
  ownerPanel?: {
    brevoApiKey?: string | null;
    brevoSenderEmail?: string | null;
    brevoSenderName?: string | null;
    webhookUrl?: string | null;
    webhookSecret?: string | null;
    gmailUser?: string | null;
    gmailAppPassword?: string | null;
    resendApiKey?: string | null;
    resendFrom?: string | null;
    smtpHost?: string | null;
    smtpPort?: number | string | null;
    smtpUser?: string | null;
    smtpPass?: string | null;
  } | null;
  env?: {
    brevoApiKey?: string | null;
    brevoSenderEmail?: string | null;
    brevoSenderName?: string | null;
    webhookUrl?: string | null;
    webhookSecret?: string | null;
    gmailUser?: string | null;
    gmailAppPassword?: string | null;
    smtpHost?: string | null;
    smtpPort?: number | string | null;
    smtpUser?: string | null;
    smtpPass?: string | null;
    resendApiKey?: string | null;
    resendFrom?: string | null;
  };
}

/**
 * Resolves the active email delivery transport.
 * Owner Panel credentials saved in the database ALWAYS take priority over
 * fallback environment variables.
 * HTTPS transports (Brevo API, HTTPS Gmail Relay Webhook, Custom SMTP, verified-domain Resend)
 * prioritize reliable port-443 delivery over Render/cloud-blocked SMTP ports.
 */
export function resolveEmailDeliveryConfig(input: EmailConfigInputs): EmailConfigResolution | null {
  const ownerResendFrom = (input.ownerPanel?.resendFrom || '').trim();
  const envResendFrom = (input.env?.resendFrom || '').trim();
  const defaultFrom = ownerResendFrom || envResendFrom || 'VIBE TRIBE <onboarding@resend.dev>';

  // 1. Owner Panel: HTTPS transports first (reliable on Render Free Tier / Cloud PaaS)
  const ownerBrevoKey = (input.ownerPanel?.brevoApiKey || '').trim();
  const ownerBrevoSender = (input.ownerPanel?.brevoSenderEmail || '').trim().toLowerCase();
  if (ownerBrevoKey && ownerBrevoSender) {
    return {
      provider: 'brevo',
      source: 'owner-dashboard',
      apiKey: ownerBrevoKey,
      senderEmail: ownerBrevoSender,
      senderName: (input.ownerPanel?.brevoSenderName || '').trim() || 'VIBE TRIBE',
    };
  }

  const ownerWebhookUrl = (input.ownerPanel?.webhookUrl || '').trim();
  if (ownerWebhookUrl) {
    return {
      provider: 'webhook',
      source: 'owner-dashboard',
      webhookUrl: ownerWebhookUrl,
      webhookSecret: (input.ownerPanel?.webhookSecret || '').trim(),
      senderEmail: (input.ownerPanel?.gmailUser || '').trim(),
    };
  }

  const ownerSmtpHost = (input.ownerPanel?.smtpHost || '').trim();
  const ownerSmtpUser = (input.ownerPanel?.smtpUser || '').trim();
  const ownerSmtpPass = (input.ownerPanel?.smtpPass || '').trim();
  if (ownerSmtpHost && ownerSmtpUser && ownerSmtpPass) {
    return {
      provider: 'smtp',
      source: 'owner-dashboard',
      host: ownerSmtpHost,
      port: Number(input.ownerPanel?.smtpPort || 465),
      user: ownerSmtpUser,
      pass: ownerSmtpPass,
    };
  }

  const ownerGmail = (input.ownerPanel?.gmailUser || '').trim();
  const ownerPass = (input.ownerPanel?.gmailAppPassword || '').replace(/\s+/g, '');
  if (ownerGmail && ownerPass) {
    return {
      provider: 'gmail-smtp',
      source: 'owner-dashboard',
      gmailUser: ownerGmail,
      gmailAppPassword: ownerPass,
    };
  }

  const ownerResend = (input.ownerPanel?.resendApiKey || '').trim();
  if (ownerResend) {
    return {
      provider: 'resend',
      source: 'owner-dashboard',
      apiKey: ownerResend,
      fromAddr: defaultFrom,
    };
  }

  // 2. Environment Secrets fallbacks
  const envBrevoKey = (input.env?.brevoApiKey || '').trim();
  const envBrevoSender = (input.env?.brevoSenderEmail || '').trim().toLowerCase();
  if (envBrevoKey && envBrevoSender) {
    return {
      provider: 'brevo',
      source: 'secrets',
      apiKey: envBrevoKey,
      senderEmail: envBrevoSender,
      senderName: (input.env?.brevoSenderName || '').trim() || 'VIBE TRIBE',
    };
  }

  const envWebhookUrl = (input.env?.webhookUrl || '').trim();
  if (envWebhookUrl) {
    return {
      provider: 'webhook',
      source: 'secrets',
      webhookUrl: envWebhookUrl,
      webhookSecret: (input.env?.webhookSecret || '').trim(),
      senderEmail: (input.env?.gmailUser || '').trim(),
    };
  }

  const envGmail = (input.env?.gmailUser || '').trim();
  const envPass = (input.env?.gmailAppPassword || '').replace(/\s+/g, '');
  if (envGmail && envPass) {
    return {
      provider: 'gmail-smtp',
      source: 'secrets',
      gmailUser: envGmail,
      gmailAppPassword: envPass,
    };
  }

  const smtpHost = (input.env?.smtpHost || '').trim();
  const smtpUser = (input.env?.smtpUser || '').trim();
  const smtpPass = (input.env?.smtpPass || '').trim();
  if (smtpHost && smtpUser && smtpPass) {
    return {
      provider: 'smtp',
      source: 'secrets',
      host: smtpHost,
      port: Number(input.env?.smtpPort || 465),
      user: smtpUser,
      pass: smtpPass,
    };
  }

  const envResend = (input.env?.resendApiKey || '').trim();
  if (envResend) {
    return {
      provider: 'resend',
      source: 'secrets',
      apiKey: envResend,
      fromAddr: defaultFrom,
    };
  }

  return null;
}
