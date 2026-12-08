import { Router } from 'express';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import nodemailer, { type Transporter } from 'nodemailer';
import { db, getServerDeploymentConfig, triggerRemoteDbSync } from '../db.ts';
import {
  checkRateLimit,
  createSession,
  hashPassword,
  requireAuth,
  revokeSession,
  revokeOtherSessions,
  getActiveSessionCount,
  recordSecurityEvent,
  sanitizeUserPublic,
  verifyPassword,
  extractBearerToken,
  setSessionCookie,
  clearSessionCookie,
  encryptSecret,
  decryptSecret,
  type AuthedRequest,
  type AuthUser,
} from '../authUtils.ts';
import {
  normalizeE164,
  normalizeEmail,
  isOtpExpired,
  validateResetPassword,
} from '../../src/lib/security.ts';
import {
  generateUsernameCandidates,
  validateUsernameFormat,
} from '../../src/lib/username.ts';
import {
  isResendSandboxOnly,
  maskGoogleAppPassword,
  resolveEmailDeliveryConfig,
  type EmailConfigResolution,
} from '../../src/lib/emailConfig.ts';

export const authRouter = Router();

function findAvailableUsername(rawBase: string): string {
  const candidates = generateUsernameCandidates(rawBase);
  for (const candidate of candidates) {
    const exists = db.prepare('SELECT 1 FROM users WHERE lower(username) = ?').get(candidate);
    if (!exists) return candidate;
  }
  const cleanSeed = (rawBase || 'viber').replace(/^@+/, '').toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 12) || 'viber';
  return `${cleanSeed}_${crypto.randomInt(1000, 9999)}`;
}

type ResolvedEmailConfig = EmailConfigResolution;

const EMAIL_SETTINGS_BACKUP_PATH = path.resolve(process.cwd(), 'data', '.email-settings.json');

interface EmailSettingsDbRow {
  gmail_user: string;
  gmail_app_password_enc: string;
  resend_api_key_enc: string;
  resend_from?: string;
  brevo_api_key_enc?: string;
  brevo_sender_email?: string;
  webhook_url?: string;
  webhook_secret_enc?: string;
  smtp_host?: string;
  smtp_port?: number;
  smtp_user?: string;
  smtp_pass_enc?: string;
  updated_at: number;
}

export function writeEmailSettingsBackup(payload: {
  gmailUser: string;
  gmailAppPasswordEnc: string;
  resendApiKeyEnc: string;
  resendFrom?: string;
  brevoApiKeyEnc?: string;
  brevoSenderEmail?: string;
  webhookUrl?: string;
  webhookSecretEnc?: string;
  smtpHost?: string;
  smtpPort?: number;
  smtpUser?: string;
  smtpPassEnc?: string;
  updatedAt: number;
}) {
  try {
    fs.writeFileSync(EMAIL_SETTINGS_BACKUP_PATH, JSON.stringify(payload), { mode: 0o600 });
  } catch {
    // Ignore read-only filesystem errors
  }
  try {
    db.exec('PRAGMA wal_checkpoint(TRUNCATE);');
  } catch {
    // Non-fatal
  }
}

export function clearEmailSettingsBackup() {
  try {
    if (fs.existsSync(EMAIL_SETTINGS_BACKUP_PATH)) {
      fs.unlinkSync(EMAIL_SETTINGS_BACKUP_PATH);
    }
  } catch {
    // Ignore
  }
  try {
    db.exec('PRAGMA wal_checkpoint(TRUNCATE);');
  } catch {
    // Non-fatal
  }
}

function readEmailSettingsRow(): EmailSettingsDbRow | undefined {
  let dbRow = db
    .prepare(
      "SELECT gmail_user, gmail_app_password_enc, resend_api_key_enc, resend_from, brevo_api_key_enc, brevo_sender_email, webhook_url, webhook_secret_enc, smtp_host, smtp_port, smtp_user, smtp_pass_enc, updated_at FROM email_settings WHERE id = 'default'"
    )
    .get() as EmailSettingsDbRow | undefined;

  if (!dbRow) {
    try {
      if (fs.existsSync(EMAIL_SETTINGS_BACKUP_PATH)) {
        const raw = JSON.parse(fs.readFileSync(EMAIL_SETTINGS_BACKUP_PATH, 'utf8')) as {
          gmailUser?: string;
          gmailAppPasswordEnc?: string;
          resendApiKeyEnc?: string;
          resendFrom?: string;
          brevoApiKeyEnc?: string;
          brevoSenderEmail?: string;
          webhookUrl?: string;
          webhookSecretEnc?: string;
          smtpHost?: string;
          smtpPort?: number;
          smtpUser?: string;
          smtpPassEnc?: string;
          updatedAt?: number;
        };
        const passDecrypted = raw.gmailAppPasswordEnc ? decryptSecret(raw.gmailAppPasswordEnc) : '';
        const resendDecrypted = raw.resendApiKeyEnc ? decryptSecret(raw.resendApiKeyEnc) : '';
        const brevoDecrypted = raw.brevoApiKeyEnc ? decryptSecret(raw.brevoApiKeyEnc) : '';
        const webhookSecretDecrypted = raw.webhookSecretEnc ? decryptSecret(raw.webhookSecretEnc) : '';
        const smtpPassDecrypted = raw.smtpPassEnc ? decryptSecret(raw.smtpPassEnc) : '';
        if (
          passDecrypted ||
          resendDecrypted ||
          (brevoDecrypted && raw.brevoSenderEmail) ||
          raw.webhookUrl ||
          (raw.smtpHost && raw.smtpUser && smtpPassDecrypted)
        ) {
          const ts = raw.updatedAt || Date.now();
          const reEncPass = passDecrypted ? encryptSecret(passDecrypted) : '';
          const reEncResend = resendDecrypted ? encryptSecret(resendDecrypted) : '';
          const reEncBrevo = brevoDecrypted ? encryptSecret(brevoDecrypted) : '';
          const reEncWebhookSecret = webhookSecretDecrypted ? encryptSecret(webhookSecretDecrypted) : '';
          const reEncSmtpPass = smtpPassDecrypted ? encryptSecret(smtpPassDecrypted) : '';
          db.prepare(
            `INSERT OR REPLACE INTO email_settings (
               id, gmail_user, gmail_app_password_enc, resend_api_key_enc, resend_from,
               brevo_api_key_enc, brevo_sender_email, webhook_url, webhook_secret_enc,
               smtp_host, smtp_port, smtp_user, smtp_pass_enc, updated_at
             ) VALUES ('default', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
          ).run(
            raw.gmailUser || '',
            reEncPass,
            reEncResend,
            raw.resendFrom || '',
            reEncBrevo,
            raw.brevoSenderEmail || '',
            raw.webhookUrl || '',
            reEncWebhookSecret,
            raw.smtpHost || '',
            Number(raw.smtpPort || 465),
            raw.smtpUser || '',
            reEncSmtpPass,
            ts
          );
          db.exec('PRAGMA wal_checkpoint(TRUNCATE);');
          dbRow = {
            gmail_user: raw.gmailUser || '',
            gmail_app_password_enc: reEncPass,
            resend_api_key_enc: reEncResend,
            resend_from: raw.resendFrom || '',
            brevo_api_key_enc: reEncBrevo,
            brevo_sender_email: raw.brevoSenderEmail || '',
            webhook_url: raw.webhookUrl || '',
            webhook_secret_enc: reEncWebhookSecret,
            smtp_host: raw.smtpHost || '',
            smtp_port: Number(raw.smtpPort || 465),
            smtp_user: raw.smtpUser || '',
            smtp_pass_enc: reEncSmtpPass,
            updated_at: ts,
          };
        }
      }
    } catch {
      // Ignore malformed backup
    }
  }

  return dbRow;
}

function getResolvedEmailConfig(): ResolvedEmailConfig | null {
  const dbRow = readEmailSettingsRow();
  const dbGmailPass = dbRow?.gmail_app_password_enc
    ? decryptSecret(dbRow.gmail_app_password_enc).replace(/\s+/g, '')
    : '';
  const dbResendKey = dbRow?.resend_api_key_enc
    ? decryptSecret(dbRow.resend_api_key_enc).trim()
    : '';
  const dbBrevoKey = dbRow?.brevo_api_key_enc
    ? decryptSecret(dbRow.brevo_api_key_enc).trim()
    : '';
  const dbWebhookSecret = dbRow?.webhook_secret_enc
    ? decryptSecret(dbRow.webhook_secret_enc).trim()
    : '';
  const dbSmtpPass = dbRow?.smtp_pass_enc
    ? decryptSecret(dbRow.smtp_pass_enc).trim()
    : '';

  return resolveEmailDeliveryConfig({
    ownerPanel: dbRow
      ? {
          brevoApiKey: dbBrevoKey,
          brevoSenderEmail: dbRow.brevo_sender_email,
          webhookUrl: dbRow.webhook_url,
          webhookSecret: dbWebhookSecret,
          gmailUser: dbRow.gmail_user,
          gmailAppPassword: dbGmailPass,
          resendApiKey: dbResendKey,
          resendFrom: dbRow.resend_from,
          smtpHost: dbRow.smtp_host,
          smtpPort: dbRow.smtp_port,
          smtpUser: dbRow.smtp_user,
          smtpPass: dbSmtpPass,
        }
      : null,
    env: {
      brevoApiKey: process.env.BREVO_API_KEY,
      brevoSenderEmail: process.env.BREVO_SENDER_EMAIL,
      brevoSenderName: process.env.BREVO_SENDER_NAME,
      webhookUrl: process.env.EMAIL_WEBHOOK_URL,
      webhookSecret: process.env.EMAIL_WEBHOOK_SECRET,
      gmailUser: process.env.GMAIL_USER,
      gmailAppPassword: process.env.GMAIL_APP_PASSWORD,
      smtpHost: process.env.SMTP_HOST,
      smtpPort: process.env.SMTP_PORT,
      smtpUser: process.env.SMTP_USER,
      smtpPass: process.env.SMTP_PASS,
      resendApiKey: process.env.RESEND_API_KEY,
      resendFrom: process.env.RESEND_FROM,
    },
  });
}

let cachedGmailTransporter: Transporter | null = null;
let cachedGmailKey = '';

export function resetEmailTransportCache() {
  if (cachedGmailTransporter) {
    try {
      cachedGmailTransporter.close();
    } catch {
      // Ignore
    }
  }
  cachedGmailTransporter = null;
  cachedGmailKey = '';
}

export async function verifyGmailSmtpCredentials(gmailUser: string, gmailAppPassword: string): Promise<void> {
  const cleanUser = gmailUser.trim();
  const cleanPass = gmailAppPassword.replace(/\s+/g, '');

  const tryVerify = async (port: 465 | 587) => {
    const t = nodemailer.createTransport({
      host: 'smtp.gmail.com',
      port,
      secure: port === 465,
      auth: {
        user: cleanUser,
        pass: cleanPass,
      },
      connectionTimeout: 10000,
      greetingTimeout: 10000,
      socketTimeout: 15000,
    });
    try {
      await t.verify();
    } finally {
      try {
        t.close();
      } catch {
        // Ignore
      }
    }
  };

  try {
    await tryVerify(465);
  } catch (firstErr) {
    const msg = firstErr instanceof Error ? firstErr.message : '';
    if (/535|Invalid login|Username and Password not accepted|Application-specific password/i.test(msg)) {
      throw new Error(
        'Gmail rejected this App Password (535). Make sure 2-Step Verification is ON for that Gmail account and paste the exact 16-character Google App Password (not your regular Gmail password).'
      );
    }
    try {
      await tryVerify(587);
    } catch (secondErr) {
      const msg2 = secondErr instanceof Error ? secondErr.message : msg;
      if (/535|Invalid login|Username and Password not accepted|Application-specific password/i.test(msg2)) {
        throw new Error(
          'Gmail rejected this App Password (535). Make sure 2-Step Verification is ON for that Gmail account and paste the exact 16-character Google App Password (not your regular Gmail password).'
        );
      }
      if (/timeout|ETIMEDOUT|ECONNREFUSED|ENETUNREACH/i.test(msg2)) {
        throw new Error(
          'Unable to verify Gmail SMTP login: Connection timeout. Render & cloud servers block outbound SMTP ports 465/587. Use Brevo HTTPS API (free 300/day, no domain needed) or Gmail Apps Script HTTPS Relay right above instead — both run on HTTPS port 443 and never time out.'
        );
      }
      throw new Error(`Unable to verify Gmail SMTP login: ${msg2}`);
    }
  }
}

export async function verifyCustomSmtpCredentials(
  host: string,
  port: number,
  user: string,
  pass: string
): Promise<void> {
  const t = nodemailer.createTransport({
    host: host.trim(),
    port: Number(port || 465),
    secure: Number(port || 465) === 465,
    auth: {
      user: user.trim(),
      pass,
    },
    connectionTimeout: 10000,
    greetingTimeout: 10000,
    socketTimeout: 15000,
  });
  try {
    await t.verify();
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Unable to connect to SMTP server.';
    if (/timeout|ETIMEDOUT|ECONNREFUSED|ENETUNREACH/i.test(msg)) {
      throw new Error(
        `SMTP check failed (${msg}). Note: Render Free Tier & many cloud hosts block outbound SMTP ports 465/587 — use Brevo HTTPS API or Gmail Apps Script HTTPS Relay (port 443) instead.`
      );
    }
    throw err;
  } finally {
    try {
      t.close();
    } catch {
      // Ignore
    }
  }
}

export async function verifyBrevoCredentials(apiKey: string): Promise<{ email?: string }> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 10000);
  try {
    const res = await fetch('https://api.brevo.com/v3/account', {
      method: 'GET',
      headers: {
        'api-key': apiKey.trim(),
        Accept: 'application/json',
      },
      signal: controller.signal,
    });
    if (!res.ok) {
      const body = await res.text();
      if (res.status === 401) {
        throw new Error('Brevo rejected this API Key (401). Copy the v3 SMTP/Transactional API key (xkeysib-...) from Brevo > SMTP & API > API Keys.');
      }
      throw new Error(`Brevo API check failed (${res.status}): ${body.slice(0, 180)}`);
    }
    const data = (await res.json()) as { email?: string };
    return { email: data.email };
  } finally {
    clearTimeout(timeout);
  }
}

export function validateEmailWebhookUrl(rawUrl: string): { valid: boolean; cleanUrl: string; error?: string } {
  const trimmed = (rawUrl || '').trim();
  if (!trimmed) return { valid: false, cleanUrl: '', error: 'Webhook URL is required.' };
  try {
    const parsed = new URL(trimmed);
    const isLocalHttp =
      parsed.protocol === 'http:' &&
      (parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1');
    if (parsed.protocol !== 'https:' && !isLocalHttp) {
      return {
        valid: false,
        cleanUrl: trimmed,
        error: 'HTTPS Email Relay URL must start with https:// (for example https://script.google.com/macros/s/.../exec).',
      };
    }
    return { valid: true, cleanUrl: parsed.toString() };
  } catch {
    return { valid: false, cleanUrl: trimmed, error: 'Enter a valid HTTPS Email Relay URL.' };
  }
}

export function getEmailDeliveryStatus() {
  const dbRow = readEmailSettingsRow();
  const dbGmailPass = dbRow?.gmail_app_password_enc
    ? decryptSecret(dbRow.gmail_app_password_enc).replace(/\s+/g, '')
    : '';
  const dbResendKey = dbRow?.resend_api_key_enc
    ? decryptSecret(dbRow.resend_api_key_enc).trim()
    : '';
  const dbBrevoKey = dbRow?.brevo_api_key_enc
    ? decryptSecret(dbRow.brevo_api_key_enc).trim()
    : '';
  const dbWebhookSecret = dbRow?.webhook_secret_enc
    ? decryptSecret(dbRow.webhook_secret_enc).trim()
    : '';
  const dbSmtpPass = dbRow?.smtp_pass_enc
    ? decryptSecret(dbRow.smtp_pass_enc).trim()
    : '';

  const cfg = getResolvedEmailConfig();
  const sandboxOnly = Boolean(cfg && isResendSandboxOnly(cfg));
  const externalOtpReady = Boolean(cfg && !sandboxOnly);
  const savedBrevoInOwnerPanel = Boolean(dbBrevoKey && (dbRow?.brevo_sender_email || '').trim());
  const savedWebhookInOwnerPanel = Boolean((dbRow?.webhook_url || '').trim());
  const savedSmtpInOwnerPanel = Boolean((dbRow?.smtp_host || '').trim() && (dbRow?.smtp_user || '').trim() && dbSmtpPass);
  const savedAppPasswordInOwnerPanel = Boolean((dbRow?.gmail_user || '').trim() && dbGmailPass);
  const savedInOwnerPanel = Boolean(
    savedBrevoInOwnerPanel ||
      savedWebhookInOwnerPanel ||
      savedSmtpInOwnerPanel ||
      savedAppPasswordInOwnerPanel ||
      dbResendKey
  );

  const activePass =
    dbGmailPass ||
    (cfg?.provider === 'gmail-smtp' ? cfg.gmailAppPassword : '');

  const maskedAppPassword = maskGoogleAppPassword(dbGmailPass || activePass);

  return {
    configured: Boolean(cfg),
    externalOtpReady,
    sandboxOnly,
    provider: cfg?.provider || null,
    source: cfg?.source || null,
    savedInOwnerPanel,
    savedBrevoInOwnerPanel,
    savedWebhookInOwnerPanel,
    savedAppPasswordInOwnerPanel,
    savedSmtpInOwnerPanel,
    hasBrevoApiKey: Boolean(dbBrevoKey || process.env.BREVO_API_KEY?.trim()),
    brevoSenderEmail: dbRow?.brevo_sender_email || process.env.BREVO_SENDER_EMAIL || '',
    webhookUrl: dbRow?.webhook_url || process.env.EMAIL_WEBHOOK_URL || '',
    hasWebhookSecret: Boolean(dbWebhookSecret || process.env.EMAIL_WEBHOOK_SECRET?.trim()),
    resendFrom: dbRow?.resend_from || process.env.RESEND_FROM || '',
    smtpHost: dbRow?.smtp_host || process.env.SMTP_HOST || '',
    smtpPort: Number(dbRow?.smtp_port || process.env.SMTP_PORT || 465),
    smtpUser: dbRow?.smtp_user || process.env.SMTP_USER || '',
    hasSmtpPass: Boolean(dbSmtpPass || process.env.SMTP_PASS?.trim()),
    gmailUser:
      (cfg?.provider === 'gmail-smtp' ? cfg.gmailUser : '') ||
      dbRow?.gmail_user ||
      process.env.OWNER_EMAIL ||
      'gtsudip937@gmail.com',
    hasGmailAppPassword: Boolean(activePass),
    maskedAppPassword,
    savedAt: dbRow?.updated_at || null,
    hasResendApiKey: Boolean(dbResendKey || process.env.RESEND_API_KEY?.trim()),
  };
}

export async function sendRealEmailOtp(toEmail: string, code: string, purpose: string): Promise<void> {
  const cfg = getResolvedEmailConfig();
  if (!cfg) {
    throw new Error('EMAIL_OTP_NOT_CONFIGURED');
  }

  const subject =
    purpose === 'recovery'
      ? `VIBE TRIBE Account Recovery OTP: ${code}`
      : purpose === 'signup'
        ? `VIBE TRIBE Sign Up Verification OTP: ${code}`
        : purpose === 'test'
          ? `VIBE TRIBE Test OTP Verification: ${code}`
          : `VIBE TRIBE Verification OTP: ${code}`;

  const text = `Your VIBE TRIBE 6-digit verification code is ${code}. It expires in 5 minutes. Never share this code with anyone.`;
  const html = `
    <div style="font-family:Inter,Arial,sans-serif;background:#0B0A1A;color:#ffffff;padding:28px;border-radius:16px;max-width:460px;margin:0 auto;border:1px solid #2d2455">
      <h2 style="margin:0 0 6px;color:#ffffff;letter-spacing:0.5px;">VIBE TRIBE</h2>
      <p style="margin:0 0 20px;color:#c4b5fd;font-size:13px;">Your World, Your People.</p>
      <p style="margin:0 0 12px;color:#e2e8f0;font-size:14px;">Use this 6-digit verification code to continue:</p>
      <div style="background:#171230;border:1px solid #7c3aed;border-radius:12px;padding:16px;text-align:center;font-size:30px;font-weight:700;letter-spacing:10px;color:#f472b6;font-family:monospace;">
        ${code}
      </div>
      <p style="margin:16px 0 0;color:#94a3b8;font-size:12px;">Valid for 5 minutes. If you did not request this code, ignore this email safely.</p>
      <p style="margin:12px 0 0;color:#64748b;font-size:11px;">Created by Sudip Dutta</p>
    </div>
  `;

  if (cfg.provider === 'gmail-smtp') {
    const cacheKey = `${cfg.gmailUser}:${cfg.gmailAppPassword}`;
    const sendViaPort = async (port: 465 | 587) => {
      if (port === 465) {
        if (!cachedGmailTransporter || cachedGmailKey !== cacheKey) {
          resetEmailTransportCache();
          cachedGmailTransporter = nodemailer.createTransport({
            pool: true,
            maxConnections: 3,
            maxMessages: 100,
            host: 'smtp.gmail.com',
            port: 465,
            secure: true,
            auth: {
              user: cfg.gmailUser,
              pass: cfg.gmailAppPassword,
            },
            connectionTimeout: 10000,
            greetingTimeout: 10000,
            socketTimeout: 15000,
          });
          cachedGmailKey = cacheKey;
        }
        await cachedGmailTransporter.sendMail({
          from: `"VIBE TRIBE" <${cfg.gmailUser}>`,
          replyTo: cfg.gmailUser,
          to: toEmail,
          subject,
          text,
          html,
        });
        return;
      }

      const fallbackTransporter = nodemailer.createTransport({
        host: 'smtp.gmail.com',
        port: 587,
        secure: false,
        auth: {
          user: cfg.gmailUser,
          pass: cfg.gmailAppPassword,
        },
        connectionTimeout: 10000,
        greetingTimeout: 10000,
        socketTimeout: 15000,
      });
      await fallbackTransporter.sendMail({
        from: `"VIBE TRIBE" <${cfg.gmailUser}>`,
        replyTo: cfg.gmailUser,
        to: toEmail,
        subject,
        text,
        html,
      });
    };

    try {
      await sendViaPort(465);
      return;
    } catch (firstErr) {
      resetEmailTransportCache();
      const msg = firstErr instanceof Error ? firstErr.message : '';
      if (/535|Invalid login|Username and Password not accepted|Application-specific password/i.test(msg)) {
        if (cfg.source === 'owner-dashboard') {
          db.prepare("DELETE FROM email_settings WHERE id = 'default'").run();
          clearEmailSettingsBackup();
        }
        throw new Error(
          'Gmail rejected the saved App Password (535). Please use "Continue with Google" or Automatic Gmail Email Verification, or update your 16-character App Password in Owner Admin.'
        );
      }
      try {
        await sendViaPort(587);
        return;
      } catch (secondErr) {
        const msg2 = secondErr instanceof Error ? secondErr.message : msg;
        if (/535|Invalid login|Username and Password not accepted|Application-specific password/i.test(msg2)) {
          if (cfg.source === 'owner-dashboard') {
            db.prepare("DELETE FROM email_settings WHERE id = 'default'").run();
            clearEmailSettingsBackup();
          }
          throw new Error(
            'Gmail rejected the saved App Password (535). Please use "Continue with Google" or Automatic Gmail Email Verification, or update your 16-character App Password in Owner Admin.'
          );
        }
        throw new Error(`Gmail SMTP delivery failed: ${msg2}`);
      }
    }
  }

  if (cfg.provider === 'smtp') {
    const transporter = nodemailer.createTransport({
      host: cfg.host,
      port: cfg.port,
      secure: cfg.port === 465,
      auth: {
        user: cfg.user,
        pass: cfg.pass,
      },
      connectionTimeout: 10000,
      greetingTimeout: 10000,
    });
    await transporter.sendMail({
      from: `"VIBE TRIBE" <${cfg.user}>`,
      replyTo: cfg.user,
      to: toEmail,
      subject,
      text,
      html,
    });
    return;
  }

  if (cfg.provider === 'brevo') {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 12000);
    try {
      const res = await fetch('https://api.brevo.com/v3/smtp/email', {
        method: 'POST',
        headers: {
          'api-key': cfg.apiKey,
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        body: JSON.stringify({
          sender: { name: cfg.senderName || 'VIBE TRIBE', email: cfg.senderEmail },
          to: [{ email: toEmail }],
          subject,
          textContent: text,
          htmlContent: html,
        }),
        signal: controller.signal,
      });
      if (!res.ok) {
        const errText = await res.text();
        throw new Error(`Brevo email delivery failed (${res.status}): ${errText}`);
      }
      return;
    } finally {
      clearTimeout(timeout);
    }
  }

  if (cfg.provider === 'webhook') {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 15000);
    try {
      const res = await fetch(cfg.webhookUrl, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
          ...(cfg.webhookSecret ? { 'X-Webhook-Secret': cfg.webhookSecret } : {}),
        },
        body: JSON.stringify({
          to: toEmail,
          subject,
          text,
          html,
          code,
          purpose,
          secret: cfg.webhookSecret || undefined,
        }),
        redirect: 'follow',
        signal: controller.signal,
      });
      const bodyText = await res.text();
      if (!res.ok) {
        throw new Error(`HTTPS Email Relay failed (${res.status}): ${bodyText.slice(0, 180)}`);
      }
      if (bodyText.trim().startsWith('{')) {
        try {
          const parsed = JSON.parse(bodyText) as { ok?: boolean; error?: string };
          if (parsed.ok === false) {
            throw new Error(parsed.error || 'HTTPS Email Relay rejected the request.');
          }
        } catch (parseErr) {
          if (parseErr instanceof Error && !parseErr.message.includes('JSON')) {
            throw parseErr;
          }
        }
      }
      return;
    } finally {
      clearTimeout(timeout);
    }
  }

  if (cfg.provider === 'resend') {
    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${cfg.apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        from: cfg.fromAddr,
        to: [toEmail],
        subject,
        text,
        html,
      }),
    });
    if (!res.ok) {
      const errText = await res.text();
      if (errText.includes('only send testing emails to your own email address')) {
        throw new Error(
          'Resend onboarding@resend.dev sirf owner email par test bhej sakta hai. New users ko OTP bhejne ke liye Owner Admin > Email & SMTP me Brevo API Key (free 300/day, no domain needed) ya Gmail HTTPS Relay (Google Apps Script) save karein.'
        );
      }
      throw new Error(`Resend email delivery failed: ${errText}`);
    }
  }
}

authRouter.get('/providers', (_req, res) => {
  const status = getEmailDeliveryStatus();
  const razorpayConfigured = Boolean(process.env.RAZORPAY_KEY_ID && process.env.RAZORPAY_KEY_SECRET);
  const serverCfg = getServerDeploymentConfig();
  const hasBundledApk = fs.existsSync(path.resolve(process.cwd(), 'public', 'VIBE-TRIBE.apk'));
  const apkDownloadReady = Boolean(serverCfg.apkDownloadUrl || hasBundledApk);
  res.json({
    emailOtpConfigured: status.externalOtpReady,
    resendSandboxOnly: status.sandboxOnly,
    emailProvider: status.provider,
    razorpayConfigured,
    apkDownloadReady,
    apkDownloadPath: apkDownloadReady ? '/download-apk' : '',
    directAccountSignupAvailable: true,
    hasGoogleSignIn: false,
    hasAutoFirebaseEmailVerify: false,
  });
});

authRouter.get('/check-username', (req, res) => {
  const raw = typeof req.query.username === 'string' ? req.query.username : '';
  const excludeUserId = typeof req.query.excludeUserId === 'string' ? req.query.excludeUserId : '';
  const parsed = validateUsernameFormat(raw);
  if (!parsed.valid) {
    res.json({
      available: false,
      normalized: parsed.username,
      reason: parsed.reason,
      suggestion: parsed.username.length >= 2 ? findAvailableUsername(parsed.username) : undefined,
    });
    return;
  }

  const existing = db
    .prepare('SELECT id FROM users WHERE lower(username) = ?')
    .get(parsed.username) as { id: string } | undefined;

  if (existing && existing.id !== excludeUserId) {
    const suggestion = findAvailableUsername(parsed.username);
    res.json({
      available: false,
      normalized: parsed.username,
      reason: `@${parsed.username} is already registered.`,
      suggestion,
    });
    return;
  }

  res.json({ available: true, normalized: parsed.username });
});

// Real 6-digit Gmail OTP request (never fakes OTPs)
authRouter.post('/send-email-otp', async (req, res) => {
  const { email, purpose, username, phoneNumber, countryCode } = req.body as {
    email?: string;
    purpose?: 'login' | 'recovery' | 'signup';
    username?: string;
    phoneNumber?: string;
    countryCode?: string;
  };

  const cleanEmail = normalizeEmail(email || '');
  if (!cleanEmail) {
    res.status(400).json({ error: 'Enter a valid Gmail or email address.' });
    return;
  }

  if (purpose === 'recovery') {
    const ownerEmailNorm = normalizeEmail(process.env.OWNER_EMAIL || 'gtsudip937@gmail.com');
    let existingAccount = db
      .prepare('SELECT id FROM users WHERE lower(trim(email)) = ?')
      .get(cleanEmail) as { id: string } | undefined;
    if (!existingAccount && ownerEmailNorm && cleanEmail === ownerEmailNorm) {
      existingAccount = db
        .prepare("SELECT id FROM users WHERE role = 'owner' LIMIT 1")
        .get() as { id: string } | undefined;
    }
    if (!existingAccount) {
      res.status(404).json({ error: 'No VIBE TRIBE account is linked to this Gmail address.' });
      return;
    }
  }

  if (purpose === 'signup') {
    if (username !== undefined) {
      const parsedUser = validateUsernameFormat(username);
      if (!parsedUser.valid) {
        res.status(400).json({ error: parsedUser.reason || 'Invalid username format.', field: 'username' });
        return;
      }
      const existingUsername = db
        .prepare('SELECT id FROM users WHERE lower(username) = ?')
        .get(parsedUser.username);
      if (existingUsername) {
        const suggestion = findAvailableUsername(parsedUser.username);
        res.status(409).json({
          error: `Username @${parsedUser.username} is already registered. Try @${suggestion} instead.`,
          field: 'username',
          suggestion,
        });
        return;
      }
    }

    const existingEmail = db
      .prepare('SELECT id FROM users WHERE lower(email) = ?')
      .get(cleanEmail);
    if (existingEmail) {
      res.status(409).json({
        error: 'This Gmail address is already registered. Switch to Sign In or use Forgot Password.',
        field: 'email',
      });
      return;
    }

    if (phoneNumber && phoneNumber.trim()) {
      const phoneE164 = normalizeE164(countryCode || '+91', phoneNumber);
      if (!phoneE164) {
        res.status(400).json({ error: 'Enter a valid mobile number.', field: 'phone' });
        return;
      }
      const existingPhone = db.prepare('SELECT id FROM users WHERE phone_e164 = ?').get(phoneE164);
      if (existingPhone) {
        res.status(409).json({
          error: 'This mobile number is already registered. Please Sign In instead.',
          field: 'phone',
        });
        return;
      }
    }
  }

  const emailStatus = getEmailDeliveryStatus();
  if (!emailStatus.configured) {
    res.status(503).json({
      code: 'EMAIL_OTP_NOT_CONFIGURED',
      error:
        'Email OTP delivery is not configured yet. Open Owner Admin > Email & SMTP and configure Brevo HTTPS API or Gmail HTTPS Relay (or sign up directly via Account tab).',
    });
    return;
  }

  const ownerEmailNorm = normalizeEmail(process.env.OWNER_EMAIL || 'gtsudip937@gmail.com');
  if (emailStatus.sandboxOnly && cleanEmail !== ownerEmailNorm) {
    res.status(503).json({
      code: 'EMAIL_SANDBOX_ONLY',
      error:
        'Resend onboarding@resend.dev sirf owner email par test bhej sakta hai. New users ke email par OTP bhejne ke liye Owner Admin > Email & SMTP me Brevo API Key (free, no domain needed) ya Gmail HTTPS Relay add karein — ya bina OTP ke Create Account use karein.',
    });
    return;
  }

  const ip = req.ip || 'unknown';
  if (
    !checkRateLimit(`email_otp:${cleanEmail}`, 8, 15 * 60 * 1000) ||
    !checkRateLimit(`email_otp_ip:${ip}`, 60, 15 * 60 * 1000)
  ) {
    res.status(429).json({ error: 'Too many OTP requests. Please wait a few minutes before retrying.' });
    return;
  }

  const latest = db
    .prepare('SELECT created_at FROM email_otp_codes WHERE email = ? ORDER BY created_at DESC LIMIT 1')
    .get(cleanEmail) as { created_at: number } | undefined;
  if (latest && Date.now() - latest.created_at < 43_000) {
    const remaining = Math.ceil((45_000 - (Date.now() - latest.created_at)) / 1000);
    res.status(429).json({ error: `Please wait ${remaining}s before resending OTP.`, retryAfterSec: remaining });
    return;
  }

  const code = String(crypto.randomInt(100000, 1000000));
  const codeHash = hashPassword(code);
  const now = Date.now();
  const expiresAt = now + 5 * 60 * 1000;
  const normalizedPurpose =
    purpose === 'recovery' ? 'recovery' : purpose === 'signup' ? 'signup' : 'login';

  try {
    await sendRealEmailOtp(cleanEmail, code, normalizedPurpose);
    db.prepare('DELETE FROM email_otp_codes WHERE email = ?').run(cleanEmail);
    db.prepare(
      'INSERT INTO email_otp_codes (id, email, code_hash, purpose, attempts, expires_at, created_at) VALUES (?, ?, ?, ?, 0, ?, ?)'
    ).run(`eotp_${crypto.randomUUID()}`, cleanEmail, codeHash, normalizedPurpose, expiresAt, now);

    recordSecurityEvent(null, 'email_otp_sent', ip, `Sent Email OTP (${normalizedPurpose}) to ${cleanEmail}`);
    res.json({ ok: true, email: cleanEmail, expiresInSec: 300, resendCooldownSec: 60 });
  } catch (err) {
    const errMsg = err instanceof Error ? err.message : 'Failed to send Email OTP.';
    const isBlocked = /timeout|ETIMEDOUT|ECONNREFUSED|onboarding@resend\.dev|only send testing emails/i.test(errMsg);
    res.status(502).json({
      code: isBlocked ? 'EMAIL_DELIVERY_BLOCKED' : 'EMAIL_SEND_FAILED',
      error: errMsg,
    });
  }
});

authRouter.post('/verify-email-otp', (req, res) => {
  const { email, otp, displayName, username } = req.body as {
    email?: string;
    otp?: string;
    displayName?: string;
    username?: string;
  };

  const cleanEmail = normalizeEmail(email || '');
  const cleanOtp = (otp || '').replace(/\D/g, '');
  if (!cleanEmail || cleanOtp.length !== 6) {
    res.status(400).json({ error: 'Valid Gmail address and 6-digit OTP code are required.' });
    return;
  }

  const row = db
    .prepare('SELECT * FROM email_otp_codes WHERE email = ? ORDER BY created_at DESC LIMIT 1')
    .get(cleanEmail) as
    | { id: string; code_hash: string; attempts: number; expires_at: number }
    | undefined;

  if (!row) {
    res.status(400).json({ error: 'No active OTP found for this email. Request a new code.' });
    return;
  }

  if (isOtpExpired(row.expires_at, Date.now())) {
    db.prepare('DELETE FROM email_otp_codes WHERE id = ?').run(row.id);
    res.status(400).json({ error: 'This Gmail OTP has expired. Request a fresh 6-digit code.' });
    return;
  }

  if (row.attempts >= 5) {
    db.prepare('DELETE FROM email_otp_codes WHERE id = ?').run(row.id);
    res.status(429).json({ error: 'Too many failed verification attempts. Request a new OTP.' });
    return;
  }

  if (!verifyPassword(cleanOtp, row.code_hash)) {
    db.prepare('UPDATE email_otp_codes SET attempts = attempts + 1 WHERE id = ?').run(row.id);
    recordSecurityEvent(null, 'email_otp_failed', req.ip, `Failed Gmail OTP check for ${cleanEmail}`);
    res.status(401).json({ error: 'Invalid 6-digit Gmail OTP code.' });
    return;
  }

  db.prepare('DELETE FROM email_otp_codes WHERE id = ?').run(row.id);

  let user = db
    .prepare('SELECT * FROM users WHERE lower(email) = ?')
    .get(cleanEmail) as unknown as AuthUser | undefined;

  const now = Date.now();
  if (!user) {
    const id = `user_${crypto.randomUUID()}`;
    const localPart = cleanEmail.split('@')[0].replace(/[^a-z0-9._]/g, '').slice(0, 18) || 'viber';
    const parsedPreferred = validateUsernameFormat(username || localPart);
    const candidateHandle = parsedPreferred.valid ? parsedPreferred.username : findAvailableUsername(localPart);
    const existsHandle = db.prepare('SELECT 1 FROM users WHERE lower(username) = ?').get(candidateHandle);
    const safeHandle = existsHandle ? findAvailableUsername(candidateHandle) : candidateHandle;
    const cleanName = (displayName || '').trim() || localPart;

    db.prepare(
      `INSERT INTO users (id, username, display_name, email, role, bio, interests_json, last_active_at, created_at)
       VALUES (?, ?, ?, ?, 'user', '', '[]', ?, ?)`
    ).run(id, safeHandle, cleanName, cleanEmail, now, now);

    user = db.prepare('SELECT * FROM users WHERE id = ?').get(id) as unknown as AuthUser;
  }

  if (user.status === 'banned') {
    res.status(403).json({ error: 'This account has been permanently banned.' });
    return;
  }
  if (user.status === 'temp_blocked' && user.suspended_until && user.suspended_until > now) {
    res.status(403).json({ error: 'Account temporarily blocked.' });
    return;
  }

  const token = createSession(user.id);
  setSessionCookie(req, res, token);
  recordSecurityEvent(user.id, 'email_otp_login', req.ip, `Verified Email OTP login for ${cleanEmail}`);
  res.json({ token, user: sanitizeUserPublic(user, true) });
});

// Pre-signup uniqueness validation before triggering automatic Firebase Gmail verification
authRouter.post('/check-availability', (req, res) => {
  const { username, email, phoneNumber, countryCode } = req.body as {
    username?: string;
    email?: string;
    phoneNumber?: string;
    countryCode?: string;
  };

  const parsedUser = validateUsernameFormat(username || '');
  if (!parsedUser.valid) {
    res.status(400).json({ error: parsedUser.reason || 'Invalid username format.', field: 'username' });
    return;
  }

  const existingUsername = db
    .prepare('SELECT id FROM users WHERE lower(username) = ?')
    .get(parsedUser.username);
  if (existingUsername) {
    const suggestion = findAvailableUsername(parsedUser.username);
    res.status(409).json({
      error: `Username @${parsedUser.username} is already registered. Try @${suggestion} instead.`,
      field: 'username',
      suggestion,
    });
    return;
  }

  const cleanEmail = normalizeEmail(email || '');
  if (!cleanEmail) {
    res.status(400).json({ error: 'Enter a valid Gmail / email address.', field: 'email' });
    return;
  }

  const existingEmail = db
    .prepare('SELECT id FROM users WHERE lower(email) = ?')
    .get(cleanEmail);
  if (existingEmail) {
    res.status(409).json({
      error: 'This email address is already registered. Please Sign In instead.',
      field: 'email',
    });
    return;
  }

  if (phoneNumber && phoneNumber.trim()) {
    const phoneE164 = normalizeE164(countryCode || '+91', phoneNumber);
    if (!phoneE164) {
      res.status(400).json({ error: 'Enter a valid mobile number.', field: 'phone' });
      return;
    }
    const existingPhone = db.prepare('SELECT id FROM users WHERE phone_e164 = ?').get(phoneE164);
    if (existingPhone) {
      res.status(409).json({
        error: 'This mobile number is already registered. Please Sign In instead.',
        field: 'phone',
      });
      return;
    }
  }

  res.json({ ok: true, username: parsedUser.username, email: cleanEmail });
});

// Forgot Password reset via verified 6-digit Gmail OTP
authRouter.post('/reset-password-email-otp', (req, res) => {
  const { email, otp, newPassword } = req.body as {
    email?: string;
    otp?: string;
    newPassword?: string;
  };

  const ip = req.ip || 'unknown';
  if (!checkRateLimit(`reset_ip:${ip}`, 12, 15 * 60 * 1000)) {
    res.status(429).json({ error: 'Too many password reset attempts. Please try again later.' });
    return;
  }

  const cleanEmail = normalizeEmail(email || '');
  const cleanOtp = (otp || '').replace(/\D/g, '');
  if (!cleanEmail || cleanOtp.length !== 6) {
    res.status(400).json({ error: 'Registered Gmail address and 6-digit OTP code are required.' });
    return;
  }

  const strength = validateResetPassword(newPassword || '');
  if (!strength.valid) {
    res.status(400).json({ error: strength.reason });
    return;
  }

  const row = db
    .prepare(
      "SELECT * FROM email_otp_codes WHERE email = ? AND purpose = 'recovery' ORDER BY created_at DESC LIMIT 1"
    )
    .get(cleanEmail) as
    | { id: string; code_hash: string; attempts: number; expires_at: number }
    | undefined;

  if (!row) {
    res.status(400).json({ error: 'No active password reset OTP found. Request a fresh Gmail code.' });
    return;
  }

  if (isOtpExpired(row.expires_at, Date.now())) {
    db.prepare('DELETE FROM email_otp_codes WHERE id = ?').run(row.id);
    res.status(400).json({ error: 'This password reset OTP has expired. Request a new code.' });
    return;
  }

  if (row.attempts >= 5) {
    db.prepare('DELETE FROM email_otp_codes WHERE id = ?').run(row.id);
    res.status(429).json({ error: 'Too many failed verification attempts. Request a new OTP.' });
    return;
  }

  if (!verifyPassword(cleanOtp, row.code_hash)) {
    db.prepare('UPDATE email_otp_codes SET attempts = attempts + 1 WHERE id = ?').run(row.id);
    recordSecurityEvent(null, 'password_reset_otp_failed', ip, `Failed recovery OTP check for ${cleanEmail}`);
    res.status(401).json({ error: 'Invalid 6-digit Gmail OTP code.' });
    return;
  }

  const ownerEmailNorm = normalizeEmail(process.env.OWNER_EMAIL || 'gtsudip937@gmail.com');
  let user = db
    .prepare('SELECT * FROM users WHERE lower(trim(email)) = ?')
    .get(cleanEmail) as unknown as AuthUser | undefined;
  if (!user && ownerEmailNorm && cleanEmail === ownerEmailNorm) {
    user = db
      .prepare("SELECT * FROM users WHERE role = 'owner' LIMIT 1")
      .get() as unknown as AuthUser | undefined;
  }
  if (!user) {
    res.status(404).json({ error: 'Account not found for this Gmail address.' });
    return;
  }

  db.prepare('DELETE FROM email_otp_codes WHERE id = ?').run(row.id);
  const newHash = hashPassword(newPassword!);
  db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(newHash, user.id);
  if (user.role === 'owner') {
    db.prepare(
      `INSERT INTO owner_credentials (id, email, password_hash, claimed_at)
       VALUES (?, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET password_hash = excluded.password_hash, email = excluded.email`
    ).run('owner_primary', user.email || cleanEmail, newHash, Date.now());
  }
  // Revoke all old device sessions upon password reset
  db.prepare('DELETE FROM sessions WHERE user_id = ?').run(user.id);
  try {
    db.exec('PRAGMA wal_checkpoint(TRUNCATE);');
  } catch {
    // Non-fatal
  }
  triggerRemoteDbSync(50);

  const token = createSession(user.id);
  setSessionCookie(req, res, token);
  recordSecurityEvent(user.id, 'password_reset_email_otp', ip, `Password reset via Gmail OTP for ${cleanEmail}`);
  res.json({ token, user: sanitizeUserPublic(user, true) });
});

// Password-based Registration with Real Gmail OTP Verification & Login
authRouter.post('/register', (req, res) => {
  const { username, displayName, email, password, phoneNumber, countryCode, emailOtp } = req.body as {
    username?: string;
    displayName?: string;
    email?: string;
    password?: string;
    phoneNumber?: string;
    countryCode?: string;
    emailOtp?: string;
  };

  const ip = req.ip || 'unknown';
  if (!checkRateLimit(`reg_ip:${ip}`, 15, 15 * 60 * 1000)) {
    res.status(429).json({ error: 'Too many signup attempts. Please wait a few minutes.' });
    return;
  }

  const parsedUsername = validateUsernameFormat(username || '');
  if (!parsedUsername.valid) {
    res.status(400).json({ error: parsedUsername.reason || 'Invalid username format.', field: 'username' });
    return;
  }
  const cleanUsername = parsedUsername.username;
  const cleanName = (displayName || '').trim();
  const cleanEmail = normalizeEmail(email || '');
  const rawPassword = password || '';

  if (cleanName.length < 2) {
    res.status(400).json({ error: 'Display name is required (at least 2 characters).' });
    return;
  }
  if (!cleanEmail) {
    res.status(400).json({ error: 'Enter a valid Gmail / email address for OTP verification.', field: 'email' });
    return;
  }
  if (rawPassword.length < 6) {
    res.status(400).json({ error: 'Password must be at least 6 characters.' });
    return;
  }

  let phoneE164: string | null = null;
  if (phoneNumber && phoneNumber.trim()) {
    phoneE164 = normalizeE164(countryCode || '+91', phoneNumber);
    if (!phoneE164) {
      res.status(400).json({ error: 'Enter a valid mobile number.', field: 'phone' });
      return;
    }
  }

  // Separate, clear collision checks so user always knows the exact conflicting field
  const existingUser = db
    .prepare('SELECT id FROM users WHERE lower(username) = ?')
    .get(cleanUsername);
  if (existingUser) {
    const suggestion = findAvailableUsername(cleanUsername);
    res.status(409).json({
      error: `Username @${cleanUsername} is already registered. Try @${suggestion} instead.`,
      field: 'username',
      suggestion,
    });
    return;
  }

  const existingEmail = db
    .prepare('SELECT id FROM users WHERE lower(email) = ?')
    .get(cleanEmail);
  if (existingEmail) {
    res.status(409).json({
      error: 'This Gmail address is already registered. Switch to Sign In or use Forgot Password.',
      field: 'email',
    });
    return;
  }

  if (phoneE164) {
    const existingPhone = db.prepare('SELECT id FROM users WHERE phone_e164 = ?').get(phoneE164);
    if (existingPhone) {
      res.status(409).json({
        error: 'This mobile number is already registered. Please Sign In.',
        field: 'phone',
      });
      return;
    }
  }

  // Verify real 6-digit Email OTP only when an external-recipient Email transport is active;
  // if no email transport or only Resend sandbox (onboarding@resend.dev) is set, allow standalone signup cleanly.
  const activeEmailCfg = getResolvedEmailConfig();
  if (activeEmailCfg && !isResendSandboxOnly(activeEmailCfg)) {
    const cleanOtp = (emailOtp || '').replace(/\D/g, '');
    if (cleanOtp.length !== 6) {
      res.status(400).json({
        code: 'EMAIL_OTP_REQUIRED',
        error: 'Enter the 6-digit OTP sent to your email address to complete Sign Up.',
        field: 'otp',
      });
      return;
    }

    const otpRow = db
      .prepare(
        "SELECT * FROM email_otp_codes WHERE email = ? AND purpose IN ('signup', 'login') ORDER BY created_at DESC LIMIT 1"
      )
      .get(cleanEmail) as
      | { id: string; code_hash: string; attempts: number; expires_at: number }
      | undefined;

    if (!otpRow) {
      res.status(400).json({
        error: 'No active email verification OTP found. Tap "Send Verification OTP" first.',
        field: 'otp',
      });
      return;
    }

    if (isOtpExpired(otpRow.expires_at, Date.now())) {
      db.prepare('DELETE FROM email_otp_codes WHERE id = ?').run(otpRow.id);
      res.status(400).json({ error: 'This email OTP has expired. Request a new 6-digit code.', field: 'otp' });
      return;
    }

    if (otpRow.attempts >= 5) {
      db.prepare('DELETE FROM email_otp_codes WHERE id = ?').run(otpRow.id);
      res.status(429).json({ error: 'Too many invalid OTP attempts. Request a fresh OTP.', field: 'otp' });
      return;
    }

    if (!verifyPassword(cleanOtp, otpRow.code_hash)) {
      db.prepare('UPDATE email_otp_codes SET attempts = attempts + 1 WHERE id = ?').run(otpRow.id);
      recordSecurityEvent(null, 'signup_email_otp_failed', ip, `Failed signup Email OTP for ${cleanEmail}`);
      res.status(401).json({ error: 'Invalid 6-digit email verification OTP.', field: 'otp' });
      return;
    }

    db.prepare('DELETE FROM email_otp_codes WHERE id = ?').run(otpRow.id);
  }

  const id = `user_${crypto.randomUUID()}`;
  const now = Date.now();
  const passHash = hashPassword(rawPassword);

  try {
    db.prepare(
      `INSERT INTO users (id, username, display_name, phone_e164, email, password_hash, role, bio, interests_json, last_active_at, created_at)
       VALUES (?, ?, ?, ?, ?, ?, 'user', '', '[]', ?, ?)`
    ).run(id, cleanUsername, cleanName, phoneE164, cleanEmail, passHash, now, now);
  } catch (err) {
    const msg = err instanceof Error ? err.message : '';
    if (msg.includes('username')) {
      const suggestion = findAvailableUsername(cleanUsername);
      res.status(409).json({
        error: `Username @${cleanUsername} was just taken. Try @${suggestion}.`,
        field: 'username',
        suggestion,
      });
      return;
    }
    if (msg.includes('email')) {
      res.status(409).json({ error: 'This Gmail address is already registered.', field: 'email' });
      return;
    }
    if (msg.includes('phone_e164')) {
      res.status(409).json({ error: 'This mobile number is already registered.', field: 'phone' });
      return;
    }
    throw err;
  }

  try {
    db.exec('PRAGMA wal_checkpoint(TRUNCATE);');
  } catch {
    // Non-fatal
  }
  triggerRemoteDbSync(50);

  const user = db.prepare('SELECT * FROM users WHERE id = ?').get(id) as unknown as AuthUser;
  const token = createSession(user.id);
  setSessionCookie(req, res, token);
  recordSecurityEvent(user.id, 'signup_email_otp_verified', ip, `Signed up with verified Gmail ${cleanEmail}`);
  res.status(201).json({ token, user: sanitizeUserPublic(user, true) });
});

authRouter.post('/login', (req, res) => {
  const { identifier, password } = req.body as { identifier?: string; password?: string };
  const ip = req.ip || 'unknown';
  if (!checkRateLimit(`login_ip:${ip}`, 20, 15 * 60 * 1000)) {
    res.status(429).json({ error: 'Too many login attempts. Try again later.' });
    return;
  }

  const key = (identifier || '').trim().toLowerCase();
  const cleanHandle = key.replace(/^@+/, '');
  if (!key || !password) {
    res.status(400).json({ error: 'Username/email and password are required.' });
    return;
  }

  const ownerEmailNorm = normalizeEmail(process.env.OWNER_EMAIL || 'gtsudip937@gmail.com');
  let row = db
    .prepare('SELECT * FROM users WHERE lower(username) = ? OR lower(trim(email)) = ? OR phone_e164 = ?')
    .get(cleanHandle, key, key) as (AuthUser & { password_hash: string | null }) | undefined;

  if (!row && ownerEmailNorm && key === ownerEmailNorm) {
    row = db
      .prepare("SELECT * FROM users WHERE role = 'owner' LIMIT 1")
      .get() as (AuthUser & { password_hash: string | null }) | undefined;
  }

  if (!row) {
    res.status(401).json({ error: 'Invalid credentials.' });
    return;
  }

  let passwordMatched = Boolean(row.password_hash && verifyPassword(password, row.password_hash));

  if (!passwordMatched && row.role === 'owner') {
    const claimed = db.prepare('SELECT password_hash FROM owner_credentials LIMIT 1').get() as
      | { password_hash: string }
      | undefined;
    if (claimed && verifyPassword(password, claimed.password_hash)) {
      passwordMatched = true;
      db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(claimed.password_hash, row.id);
    } else {
      const envPass = process.env.OWNER_ADMIN_PASSCODE?.trim();
      if (envPass) {
        const a = Buffer.from(password);
        const b = Buffer.from(envPass);
        if (a.length === b.length && crypto.timingSafeEqual(a, b)) {
          passwordMatched = true;
        }
      } else if (!row.password_hash && !claimed) {
        res.status(401).json({
          error: 'Owner password is not set yet. Tap "Forgot password?" or sign in via Email OTP to set your password.',
        });
        return;
      }
    }
  }

  if (!passwordMatched) {
    res.status(401).json({ error: 'Invalid credentials.' });
    return;
  }

  if (row.status === 'banned') {
    res.status(403).json({ error: 'Account permanently banned.' });
    return;
  }
  if (row.status === 'temp_blocked' && row.suspended_until && row.suspended_until > Date.now()) {
    res.status(403).json({ error: 'Account temporarily blocked.' });
    return;
  }

  const token = createSession(row.id);
  setSessionCookie(req, res, token);
  res.json({ token, user: sanitizeUserPublic(row, true) });
});

// Owner Admin Auth: Supports process.env.OWNER_ADMIN_PASSCODE OR first-run atomic claim setup
authRouter.get('/owner/status', (_req, res) => {
  const envPass = process.env.OWNER_ADMIN_PASSCODE?.trim();
  const claimed = db.prepare('SELECT email, claimed_at FROM owner_credentials LIMIT 1').get() as
    | { email: string; claimed_at: number }
    | undefined;
  res.json({
    configuredViaEnv: Boolean(envPass),
    claimed: Boolean(envPass || claimed),
    ownerEmail: process.env.OWNER_EMAIL || 'gtsudip937@gmail.com',
  });
});

authRouter.post('/owner/claim', (req, res) => {
  const envPass = process.env.OWNER_ADMIN_PASSCODE?.trim();
  if (envPass) {
    res.status(409).json({ error: 'Owner passcode is already configured in server secrets.' });
    return;
  }

  const existing = db.prepare('SELECT id FROM owner_credentials LIMIT 1').get();
  if (existing) {
    res.status(409).json({ error: 'Owner passcode has already been claimed. Please sign in.' });
    return;
  }

  const { passcode } = req.body as { passcode?: string };
  if (!passcode || passcode.length < 8) {
    res.status(400).json({ error: 'Choose an Owner passcode of at least 8 characters.' });
    return;
  }

  const ownerEmail = process.env.OWNER_EMAIL || 'gtsudip937@gmail.com';
  const hash = hashPassword(passcode);
  db.prepare('INSERT INTO owner_credentials (id, email, password_hash, claimed_at) VALUES (?, ?, ?, ?)').run(
    'owner_primary',
    ownerEmail,
    hash,
    Date.now()
  );
  try {
    db.exec('PRAGMA wal_checkpoint(TRUNCATE);');
  } catch {
    // Non-fatal
  }

  const ownerUser = db.prepare("SELECT * FROM users WHERE role = 'owner' LIMIT 1").get() as unknown as AuthUser;
  const token = createSession(ownerUser.id);
  setSessionCookie(req, res, token);
  res.status(201).json({ token, user: sanitizeUserPublic(ownerUser, true) });
});

authRouter.post('/owner/login', (req, res) => {
  const ip = req.ip || 'unknown';
  if (!checkRateLimit(`owner_login:${ip}`, 10, 15 * 60 * 1000)) {
    res.status(429).json({ error: 'Too many Owner login attempts.' });
    return;
  }

  const { passcode } = req.body as { passcode?: string };
  if (!passcode) {
    res.status(400).json({ error: 'Owner passcode is required.' });
    return;
  }

  const envPass = process.env.OWNER_ADMIN_PASSCODE?.trim();
  let authorized = false;

  if (envPass) {
    const a = Buffer.from(passcode);
    const b = Buffer.from(envPass);
    authorized = a.length === b.length && crypto.timingSafeEqual(a, b);
  } else {
    const claimed = db.prepare('SELECT password_hash FROM owner_credentials LIMIT 1').get() as
      | { password_hash: string }
      | undefined;
    if (claimed) {
      authorized = verifyPassword(passcode, claimed.password_hash);
    }
  }

  if (!authorized) {
    res.status(401).json({ error: 'Invalid Owner passcode.' });
    return;
  }

  const ownerUser = db.prepare("SELECT * FROM users WHERE role = 'owner' LIMIT 1").get() as unknown as AuthUser;
  const token = createSession(ownerUser.id);
  setSessionCookie(req, res, token);
  res.json({ token, user: sanitizeUserPublic(ownerUser, true) });
});

authRouter.get('/me', requireAuth, (req: AuthedRequest, res) => {
  const activeToken = extractBearerToken(req);
  if (activeToken) {
    setSessionCookie(req, res, activeToken);
  }
  res.json({
    user: sanitizeUserPublic(req.user!, true),
    activeSessions: getActiveSessionCount(req.user!.id),
  });
});

authRouter.get('/sessions', requireAuth, (req: AuthedRequest, res) => {
  const sessions = db
    .prepare('SELECT created_at, expires_at FROM sessions WHERE user_id = ? AND expires_at > ? ORDER BY created_at DESC')
    .all(req.user!.id, Date.now());
  const events = db
    .prepare('SELECT id, event_type, ip_hint, details, created_at FROM security_logs WHERE user_id = ? ORDER BY created_at DESC LIMIT 15')
    .all(req.user!.id);
  res.json({ activeSessions: sessions.length, sessions, securityEvents: events });
});

authRouter.post('/logout-all', requireAuth, (req: AuthedRequest, res) => {
  const keepCurrent = Boolean((req.body as { keepCurrent?: boolean })?.keepCurrent ?? true);
  const currentToken = keepCurrent ? extractBearerToken(req) : undefined;
  revokeOtherSessions(req.user!.id, currentToken);
  if (!keepCurrent) {
    clearSessionCookie(req, res);
  }
  recordSecurityEvent(req.user!.id, 'sessions_revoked', req.ip, 'Signed out other active devices');
  res.json({ ok: true, activeSessions: getActiveSessionCount(req.user!.id) });
});

authRouter.post('/change-password', requireAuth, (req: AuthedRequest, res) => {
  const { currentPassword, newPassword } = req.body as {
    currentPassword?: string;
    newPassword?: string;
  };
  const check = validateResetPassword(newPassword || '');
  if (!check.valid) {
    res.status(400).json({ error: check.reason });
    return;
  }

  const row = db
    .prepare('SELECT password_hash, role, email FROM users WHERE id = ?')
    .get(req.user!.id) as { password_hash: string | null; role: string; email: string | null } | undefined;

  if (row?.password_hash) {
    if (!currentPassword || !verifyPassword(currentPassword, row.password_hash)) {
      res.status(401).json({ error: 'Current password is incorrect.' });
      return;
    }
  }

  const newHash = hashPassword(newPassword!);
  db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(newHash, req.user!.id);
  if (row?.role === 'owner') {
    db.prepare(
      `INSERT INTO owner_credentials (id, email, password_hash, claimed_at)
       VALUES (?, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET password_hash = excluded.password_hash`
    ).run('owner_primary', row.email || process.env.OWNER_EMAIL || 'gtsudip937@gmail.com', newHash, Date.now());
  }
  try {
    db.exec('PRAGMA wal_checkpoint(TRUNCATE);');
  } catch {
    // Non-fatal
  }
  triggerRemoteDbSync(50);

  const currentToken = extractBearerToken(req);
  revokeOtherSessions(req.user!.id, currentToken);
  recordSecurityEvent(req.user!.id, 'password_updated', req.ip, 'Account password updated and other sessions cleared');
  res.json({ ok: true });
});

authRouter.post('/logout', (req, res) => {
  const token = extractBearerToken(req);
  if (token) revokeSession(token);
  clearSessionCookie(req, res);
  res.json({ ok: true });
});

authRouter.delete('/account', requireAuth, (req: AuthedRequest, res) => {
  const userId = req.user!.id;
  if (req.user!.role === 'owner') {
    res.status(400).json({ error: 'Primary Owner account cannot be deleted from self-service.' });
    return;
  }
  db.prepare('DELETE FROM users WHERE id = ?').run(userId);
  clearSessionCookie(req, res);
  res.json({ ok: true });
});
