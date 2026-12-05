import { Router } from 'express';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import nodemailer, { type Transporter } from 'nodemailer';
import { db } from '../db.ts';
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
  encryptSecret,
  decryptSecret,
  type AuthedRequest,
  type AuthUser,
} from '../authUtils.ts';
import {
  normalizeE164,
  normalizeEmail,
  isOtpExpired,
  validatePasswordStrength,
} from '../../src/lib/security.ts';
import {
  generateUsernameCandidates,
  validateUsernameFormat,
} from '../../src/lib/username.ts';
import {
  maskGoogleAppPassword,
  resolveEmailDeliveryConfig,
  type EmailConfigResolution,
} from '../../src/lib/emailConfig.ts';

function getFirebaseWebApiKey(): string {
  const fromEnv = process.env.FIREBASE_WEB_API_KEY?.trim();
  if (fromEnv) return fromEnv;
  try {
    const raw = fs.readFileSync(path.resolve(process.cwd(), 'firebase-applet-config.json'), 'utf8');
    const parsed = JSON.parse(raw) as { apiKey?: string };
    return (parsed.apiKey || '').trim();
  } catch {
    return '';
  }
}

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
  updated_at: number;
}

export function writeEmailSettingsBackup(payload: {
  gmailUser: string;
  gmailAppPasswordEnc: string;
  resendApiKeyEnc: string;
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
      "SELECT gmail_user, gmail_app_password_enc, resend_api_key_enc, updated_at FROM email_settings WHERE id = 'default'"
    )
    .get() as EmailSettingsDbRow | undefined;

  if (!dbRow) {
    try {
      if (fs.existsSync(EMAIL_SETTINGS_BACKUP_PATH)) {
        const raw = JSON.parse(fs.readFileSync(EMAIL_SETTINGS_BACKUP_PATH, 'utf8')) as {
          gmailUser?: string;
          gmailAppPasswordEnc?: string;
          resendApiKeyEnc?: string;
          updatedAt?: number;
        };
        const passDecrypted = raw.gmailAppPasswordEnc ? decryptSecret(raw.gmailAppPasswordEnc) : '';
        const resendDecrypted = raw.resendApiKeyEnc ? decryptSecret(raw.resendApiKeyEnc) : '';
        if (passDecrypted || resendDecrypted) {
          const ts = raw.updatedAt || Date.now();
          const reEncPass = passDecrypted ? encryptSecret(passDecrypted) : '';
          const reEncResend = resendDecrypted ? encryptSecret(resendDecrypted) : '';
          db.prepare(
            `INSERT OR REPLACE INTO email_settings (id, gmail_user, gmail_app_password_enc, resend_api_key_enc, updated_at)
             VALUES ('default', ?, ?, ?, ?)`
          ).run(raw.gmailUser || '', reEncPass, reEncResend, ts);
          db.exec('PRAGMA wal_checkpoint(TRUNCATE);');
          dbRow = {
            gmail_user: raw.gmailUser || '',
            gmail_app_password_enc: reEncPass,
            resend_api_key_enc: reEncResend,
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

  return resolveEmailDeliveryConfig({
    ownerPanel: dbRow
      ? {
          gmailUser: dbRow.gmail_user,
          gmailAppPassword: dbGmailPass,
          resendApiKey: dbResendKey,
        }
      : null,
    env: {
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
      throw new Error(`Unable to verify Gmail SMTP login: ${msg2}`);
    }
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

  const cfg = getResolvedEmailConfig();
  const savedAppPasswordInOwnerPanel = Boolean((dbRow?.gmail_user || '').trim() && dbGmailPass);
  const savedInOwnerPanel = Boolean(savedAppPasswordInOwnerPanel || dbResendKey);

  const activePass =
    dbGmailPass ||
    (cfg?.provider === 'gmail-smtp' ? cfg.gmailAppPassword : '');

  const maskedAppPassword = maskGoogleAppPassword(dbGmailPass || activePass);

  return {
    configured: Boolean(cfg),
    provider: cfg?.provider || null,
    source: cfg?.source || null,
    savedInOwnerPanel,
    savedAppPasswordInOwnerPanel,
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
          'Resend onboarding@resend.dev sirf owner email par test bhej sakta hai. New users ke Gmail par OTP bhejne ke liye Owner Admin > Gmail OTP me apna Gmail + 16-character Google App Password save karein.'
        );
      }
      throw new Error(`Resend email delivery failed: ${errText}`);
    }
  }
}

authRouter.get('/providers', (_req, res) => {
  const status = getEmailDeliveryStatus();
  const razorpayConfigured = Boolean(process.env.RAZORPAY_KEY_ID && process.env.RAZORPAY_KEY_SECRET);
  res.json({
    emailOtpConfigured: status.configured,
    emailProvider: status.provider,
    razorpayConfigured,
    hasGoogleSignIn: true,
    hasAutoFirebaseEmailVerify: Boolean(getFirebaseWebApiKey()),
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
    const existingAccount = db
      .prepare('SELECT id FROM users WHERE lower(email) = ?')
      .get(cleanEmail) as { id: string } | undefined;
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
        'Gmail OTP delivery is not configured yet. Open Owner Admin > Gmail OTP (or Settings > Secrets) and save your Gmail address + 16-character Google App Password.',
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

    recordSecurityEvent(null, 'email_otp_sent', ip, `Sent Gmail OTP (${normalizedPurpose}) to ${cleanEmail}`);
    res.json({ ok: true, email: cleanEmail, expiresInSec: 300, resendCooldownSec: 60 });
  } catch (err) {
    res.status(502).json({
      error: err instanceof Error ? err.message : 'Failed to send Gmail OTP.',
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
  recordSecurityEvent(user.id, 'email_otp_login', req.ip, `Verified Gmail OTP login for ${cleanEmail}`);
  res.json({ token, user: sanitizeUserPublic(user, true) });
});

// Automatic Verified Gmail Sign-In via Google OAuth token (verified server-side against Google userinfo)
authRouter.post('/google-verify', async (req, res) => {
  const { accessToken } = req.body as { accessToken?: string };
  if (!accessToken || typeof accessToken !== 'string' || accessToken.length < 16) {
    res.status(400).json({ error: 'Valid Google OAuth access token is required.' });
    return;
  }

  const ip = req.ip || 'unknown';
  if (!checkRateLimit(`google_auth_ip:${ip}`, 20, 15 * 60 * 1000)) {
    res.status(429).json({ error: 'Too many Google sign-in attempts. Please wait a few minutes.' });
    return;
  }

  try {
    const infoRes = await fetch('https://www.googleapis.com/oauth2/v3/userinfo', {
      headers: { Authorization: `Bearer ${accessToken}` },
    });
    if (!infoRes.ok) {
      res.status(401).json({ error: 'Google token verification failed. Please sign in with Google again.' });
      return;
    }

    const profile = (await infoRes.json()) as {
      email?: string;
      email_verified?: boolean;
      name?: string;
      picture?: string;
    };

    const cleanEmail = normalizeEmail(profile.email || '');
    if (!cleanEmail || !profile.email_verified) {
      res.status(401).json({ error: 'Verified Gmail address not found on Google account.' });
      return;
    }

    let user = db
      .prepare('SELECT * FROM users WHERE lower(email) = ?')
      .get(cleanEmail) as unknown as AuthUser | undefined;

    const now = Date.now();
    if (!user) {
      const id = `user_${crypto.randomUUID()}`;
      const localPart = cleanEmail.split('@')[0].replace(/[^a-z0-9._]/g, '').slice(0, 18) || 'viber';
      const candidateHandle = findAvailableUsername(localPart);
      const cleanName = (profile.name || '').trim().slice(0, 48) || localPart;
      const avatarUrl = typeof profile.picture === 'string' && profile.picture.startsWith('https://')
        ? profile.picture
        : '';

      db.prepare(
        `INSERT INTO users (id, username, display_name, email, avatar_url, role, bio, interests_json, last_active_at, created_at)
         VALUES (?, ?, ?, ?, ?, 'user', '', '[]', ?, ?)`
      ).run(id, candidateHandle, cleanName, cleanEmail, avatarUrl, now, now);

      user = db.prepare('SELECT * FROM users WHERE id = ?').get(id) as unknown as AuthUser;
    } else if (!user.avatar_url && typeof profile.picture === 'string' && profile.picture.startsWith('https://')) {
      db.prepare('UPDATE users SET avatar_url = ?, last_active_at = ? WHERE id = ?').run(profile.picture, now, user.id);
      user = db.prepare('SELECT * FROM users WHERE id = ?').get(user.id) as unknown as AuthUser;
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
    recordSecurityEvent(user.id, 'google_oauth_login', ip, `Automatic Google sign-in for ${cleanEmail}`);
    res.json({ token, user: sanitizeUserPublic(user, true) });
  } catch {
    res.status(502).json({ error: 'Unable to verify Google session right now.' });
  }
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
      error: 'This Gmail address is already registered. Switch to Sign In or use Continue with Google.',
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

// Automatic server-side Firebase Identity verification (zero Gmail App Password required)
authRouter.post('/firebase-verify', async (req, res) => {
  const { idToken, username, displayName, phoneNumber, countryCode } = req.body as {
    idToken?: string;
    username?: string;
    displayName?: string;
    phoneNumber?: string;
    countryCode?: string;
  };

  if (!idToken || typeof idToken !== 'string' || idToken.length < 32) {
    res.status(400).json({ error: 'Valid verification session token is required.' });
    return;
  }

  const apiKey = getFirebaseWebApiKey();
  if (!apiKey) {
    res.status(503).json({ error: 'Automatic Firebase verification is not configured.' });
    return;
  }

  const ip = req.ip || 'unknown';
  if (!checkRateLimit(`fb_auth_ip:${ip}`, 25, 15 * 60 * 1000)) {
    res.status(429).json({ error: 'Too many verification attempts. Please wait a few minutes.' });
    return;
  }

  try {
    const lookupRes = await fetch(
      `https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${encodeURIComponent(apiKey)}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ idToken }),
      }
    );

    if (!lookupRes.ok) {
      res.status(401).json({ error: 'Verification session expired. Please try again.' });
      return;
    }

    const payload = (await lookupRes.json()) as {
      users?: Array<{
        localId?: string;
        email?: string;
        emailVerified?: boolean;
        displayName?: string;
        photoUrl?: string;
      }>;
    };

    const profile = payload.users?.[0];
    const cleanEmail = normalizeEmail(profile?.email || '');
    if (!cleanEmail) {
      res.status(401).json({ error: 'Verified Gmail address not found on this session.' });
      return;
    }
    if (!profile?.emailVerified) {
      res.status(403).json({
        code: 'EMAIL_NOT_VERIFIED',
        error:
          'Open the verification link we sent to your Gmail inbox first, then tap "I Verified My Gmail — Continue".',
      });
      return;
    }

    let user = db
      .prepare('SELECT * FROM users WHERE lower(email) = ?')
      .get(cleanEmail) as unknown as AuthUser | undefined;

    const now = Date.now();
    if (!user) {
      let safeHandle: string;
      if (username && username.trim()) {
        const parsedUser = validateUsernameFormat(username);
        if (!parsedUser.valid) {
          res.status(400).json({ error: parsedUser.reason || 'Invalid username format.', field: 'username' });
          return;
        }
        const handleTaken = db
          .prepare('SELECT 1 FROM users WHERE lower(username) = ?')
          .get(parsedUser.username);
        if (handleTaken) {
          safeHandle = findAvailableUsername(parsedUser.username);
        } else {
          safeHandle = parsedUser.username;
        }
      } else {
        const localPart = cleanEmail.split('@')[0].replace(/[^a-z0-9._]/g, '').slice(0, 18) || 'viber';
        safeHandle = findAvailableUsername(localPart);
      }

      let phoneE164: string | null = null;
      if (phoneNumber && phoneNumber.trim()) {
        const normalizedPhone = normalizeE164(countryCode || '+91', phoneNumber);
        if (normalizedPhone) {
          const phoneTaken = db.prepare('SELECT 1 FROM users WHERE phone_e164 = ?').get(normalizedPhone);
          if (!phoneTaken) phoneE164 = normalizedPhone;
        }
      }

      const id = `user_${crypto.randomUUID()}`;
      const cleanName =
        (displayName || profile.displayName || '').trim().slice(0, 48) || safeHandle;
      const avatarUrl =
        typeof profile.photoUrl === 'string' && profile.photoUrl.startsWith('https://')
          ? profile.photoUrl
          : '';

      db.prepare(
        `INSERT INTO users (id, username, display_name, phone_e164, email, avatar_url, role, bio, interests_json, last_active_at, created_at)
         VALUES (?, ?, ?, ?, ?, ?, 'user', '', '[]', ?, ?)`
      ).run(id, safeHandle, cleanName, phoneE164, cleanEmail, avatarUrl, now, now);

      user = db.prepare('SELECT * FROM users WHERE id = ?').get(id) as unknown as AuthUser;
    } else if (!user.avatar_url && typeof profile.photoUrl === 'string' && profile.photoUrl.startsWith('https://')) {
      db.prepare('UPDATE users SET avatar_url = ?, last_active_at = ? WHERE id = ?').run(profile.photoUrl, now, user.id);
      user = db.prepare('SELECT * FROM users WHERE id = ?').get(user.id) as unknown as AuthUser;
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
    recordSecurityEvent(
      user.id,
      'firebase_email_login',
      ip,
      `Automatic verified Gmail session for ${cleanEmail}`
    );
    res.json({ token, user: sanitizeUserPublic(user, true) });
  } catch {
    res.status(502).json({ error: 'Unable to complete automatic Gmail verification right now.' });
  }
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

  const strength = validatePasswordStrength(newPassword || '');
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

  const user = db
    .prepare('SELECT * FROM users WHERE lower(email) = ?')
    .get(cleanEmail) as unknown as AuthUser | undefined;
  if (!user) {
    res.status(404).json({ error: 'Account not found for this Gmail address.' });
    return;
  }

  db.prepare('DELETE FROM email_otp_codes WHERE id = ?').run(row.id);
  const newHash = hashPassword(newPassword!);
  db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(newHash, user.id);
  // Revoke all old device sessions upon password reset
  db.prepare('DELETE FROM sessions WHERE user_id = ?').run(user.id);

  const token = createSession(user.id);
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

  // Verify real 6-digit Gmail OTP before creating account
  const cleanOtp = (emailOtp || '').replace(/\D/g, '');
  if (cleanOtp.length !== 6) {
    res.status(400).json({
      code: 'EMAIL_OTP_REQUIRED',
      error: 'Enter the 6-digit OTP sent to your Gmail address to complete Sign Up.',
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
      error: 'No active Gmail verification OTP found. Tap "Send Verification OTP" first.',
      field: 'otp',
    });
    return;
  }

  if (isOtpExpired(otpRow.expires_at, Date.now())) {
    db.prepare('DELETE FROM email_otp_codes WHERE id = ?').run(otpRow.id);
    res.status(400).json({ error: 'This Gmail OTP has expired. Request a new 6-digit code.', field: 'otp' });
    return;
  }

  if (otpRow.attempts >= 5) {
    db.prepare('DELETE FROM email_otp_codes WHERE id = ?').run(otpRow.id);
    res.status(429).json({ error: 'Too many invalid OTP attempts. Request a fresh Gmail OTP.', field: 'otp' });
    return;
  }

  if (!verifyPassword(cleanOtp, otpRow.code_hash)) {
    db.prepare('UPDATE email_otp_codes SET attempts = attempts + 1 WHERE id = ?').run(otpRow.id);
    recordSecurityEvent(null, 'signup_email_otp_failed', ip, `Failed signup Gmail OTP for ${cleanEmail}`);
    res.status(401).json({ error: 'Invalid 6-digit Gmail verification OTP.', field: 'otp' });
    return;
  }

  db.prepare('DELETE FROM email_otp_codes WHERE id = ?').run(otpRow.id);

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

  const user = db.prepare('SELECT * FROM users WHERE id = ?').get(id) as unknown as AuthUser;
  const token = createSession(user.id);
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

  const row = db
    .prepare('SELECT * FROM users WHERE lower(username) = ? OR lower(email) = ? OR phone_e164 = ?')
    .get(cleanHandle, key, key) as (AuthUser & { password_hash: string | null }) | undefined;

  if (!row || !row.password_hash || !verifyPassword(password, row.password_hash)) {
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
  res.json({ token, user: sanitizeUserPublic(ownerUser, true) });
});

authRouter.get('/me', requireAuth, (req: AuthedRequest, res) => {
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
  recordSecurityEvent(req.user!.id, 'sessions_revoked', req.ip, 'Signed out other active devices');
  res.json({ ok: true, activeSessions: getActiveSessionCount(req.user!.id) });
});

authRouter.post('/change-password', requireAuth, (req: AuthedRequest, res) => {
  const { currentPassword, newPassword } = req.body as {
    currentPassword?: string;
    newPassword?: string;
  };
  const check = validatePasswordStrength(newPassword || '');
  if (!check.valid) {
    res.status(400).json({ error: check.reason });
    return;
  }

  const row = db
    .prepare('SELECT password_hash FROM users WHERE id = ?')
    .get(req.user!.id) as { password_hash: string | null } | undefined;

  if (row?.password_hash) {
    if (!currentPassword || !verifyPassword(currentPassword, row.password_hash)) {
      res.status(401).json({ error: 'Current password is incorrect.' });
      return;
    }
  }

  db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(hashPassword(newPassword!), req.user!.id);
  const currentToken = extractBearerToken(req);
  revokeOtherSessions(req.user!.id, currentToken);
  recordSecurityEvent(req.user!.id, 'password_updated', req.ip, 'Account password updated and other sessions cleared');
  res.json({ ok: true });
});

authRouter.post('/logout', (req, res) => {
  const token = extractBearerToken(req);
  if (token) revokeSession(token);
  res.json({ ok: true });
});

authRouter.delete('/account', requireAuth, (req: AuthedRequest, res) => {
  const userId = req.user!.id;
  if (req.user!.role === 'owner') {
    res.status(400).json({ error: 'Primary Owner account cannot be deleted from self-service.' });
    return;
  }
  db.prepare('DELETE FROM users WHERE id = ?').run(userId);
  res.json({ ok: true });
});
