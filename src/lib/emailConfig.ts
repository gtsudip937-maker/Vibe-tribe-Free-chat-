export type EmailConfigResolution =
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

export interface EmailConfigInputs {
  ownerPanel?: {
    gmailUser?: string | null;
    gmailAppPassword?: string | null;
    resendApiKey?: string | null;
    smtpHost?: string | null;
    smtpPort?: number | string | null;
    smtpUser?: string | null;
    smtpPass?: string | null;
  } | null;
  env?: {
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
 * fallback environment variables. Supports Custom Domain SMTP, Resend API, or Gmail SMTP.
 */
export function resolveEmailDeliveryConfig(input: EmailConfigInputs): EmailConfigResolution | null {
  const defaultFrom = (input.env?.resendFrom || '').trim() || 'VIBE TRIBE <onboarding@resend.dev>';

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
