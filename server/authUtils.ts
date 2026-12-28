import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { Request, Response, NextFunction } from 'express';
import { db, triggerRemoteDbSync } from './db.ts';
import {
  SESSION_COOKIE_NAME,
  SESSION_TTL_MS,
  buildSessionCookieHeader,
  computeSessionExpiry,
  parseCookieValue,
  shouldExtendSession,
} from '../src/lib/session.ts';

const RUNTIME_FALLBACK_KEY = crypto.randomBytes(32);

function readFileKeyHex(): string | null {
  const keyPath = path.resolve(process.cwd(), 'data', '.app-secret.key');
  try {
    if (fs.existsSync(keyPath)) {
      const existing = fs.readFileSync(keyPath, 'utf8').trim();
      if (/^[a-f0-9]{64}$/i.test(existing)) {
        return existing;
      }
    }
  } catch {
    // Ignore file read errors
  }
  return null;
}

function writeFileKeyHex(hex: string) {
  const keyPath = path.resolve(process.cwd(), 'data', '.app-secret.key');
  try {
    fs.writeFileSync(keyPath, hex, { mode: 0o600 });
  } catch {
    // Ignore read-only filesystem errors
  }
}

function getPersistentMasterKeyHex(): string {
  // 1. Check DB-persisted master key first so it survives container file resets when SQLite persists
  try {
    const row = db
      .prepare("SELECT key_hex FROM app_internal_keys WHERE id = 'master'")
      .get() as { key_hex: string } | undefined;
    if (row && /^[a-f0-9]{64}$/i.test(row.key_hex)) {
      if (!readFileKeyHex()) writeFileKeyHex(row.key_hex);
      return row.key_hex;
    }
  } catch {
    // Table may not exist during very early init
  }

  // 2. Check existing .app-secret.key file and sync it into SQLite so it is stored in both places
  const fileHex = readFileKeyHex();
  if (fileHex) {
    try {
      db.prepare(
        "INSERT OR IGNORE INTO app_internal_keys (id, key_hex, created_at) VALUES ('master', ?, ?)"
      ).run(fileHex, Date.now());
    } catch {
      // Ignore
    }
    return fileHex;
  }

  // 3. Generate once, store in both SQLite and data/.app-secret.key
  const generatedHex = crypto.randomBytes(32).toString('hex');
  writeFileKeyHex(generatedHex);
  try {
    db.prepare(
      "INSERT OR IGNORE INTO app_internal_keys (id, key_hex, created_at) VALUES ('master', ?, ?)"
    ).run(generatedHex, Date.now());
    triggerRemoteDbSync(150);
  } catch {
    // Ignore
  }
  return generatedHex;
}

export function getSessionSecret(): string {
  return process.env.SESSION_SECRET?.trim() || getPersistentMasterKeyHex();
}

function getEncryptionCandidateKeys(): Buffer[] {
  const keys: Buffer[] = [];
  const envKey = process.env.SESSION_SECRET?.trim();
  if (envKey) {
    keys.push(crypto.createHash('sha256').update(envKey).digest());
  }
  const masterHex = getPersistentMasterKeyHex();
  if (/^[a-f0-9]{64}$/i.test(masterHex)) {
    keys.push(Buffer.from(masterHex, 'hex'));
  }
  const fileHex = readFileKeyHex();
  if (fileHex && fileHex !== masterHex) {
    keys.push(Buffer.from(fileHex, 'hex'));
  }
  keys.push(RUNTIME_FALLBACK_KEY);
  return keys;
}

function getEncryptionKeyBuffer(): Buffer {
  // Always prefer persistent master key so DB secrets survive even if SESSION_SECRET env var changes later
  const masterHex = getPersistentMasterKeyHex();
  if (/^[a-f0-9]{64}$/i.test(masterHex)) {
    return Buffer.from(masterHex, 'hex');
  }
  return getEncryptionCandidateKeys()[0];
}

export function encryptSecret(plain: string): string {
  if (!plain) return '';
  const key = getEncryptionKeyBuffer();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const encrypted = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${iv.toString('hex')}:${tag.toString('hex')}:${encrypted.toString('hex')}`;
}

export function decryptSecret(payload: string): string {
  if (!payload) return '';
  const parts = payload.split(':');
  if (parts.length !== 3) return '';
  const [ivHex, tagHex, dataHex] = parts;
  const iv = Buffer.from(ivHex, 'hex');
  const tag = Buffer.from(tagHex, 'hex');
  const data = Buffer.from(dataHex, 'hex');

  for (const key of getEncryptionCandidateKeys()) {
    try {
      const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
      decipher.setAuthTag(tag);
      return Buffer.concat([decipher.update(data), decipher.final()]).toString('utf8');
    } catch {
      // Try next candidate key
    }
  }
  return '';
}

const E2EE_PREFIX = 'v1.e2ee.';
const SRV_AT_REST_PREFIX = 'v1.srv.';

export function computePhoneHash(phoneE164: string): string {
  const clean = (phoneE164 || '').trim();
  if (!clean) return '';
  const key = getEncryptionKeyBuffer();
  return crypto.createHmac('sha256', key).update(`phone:${clean}`).digest('hex');
}

export function encryptPhone(phoneE164: string | null | undefined): string {
  const clean = (phoneE164 || '').trim();
  if (!clean) return '';
  return encryptSecret(clean);
}

export function decryptPhone(row: { phone_enc?: string | null; phone_e164?: string | null }): string | null {
  if (row.phone_enc) {
    const dec = decryptSecret(row.phone_enc);
    if (dec) return dec;
  }
  if (row.phone_e164 && row.phone_e164.startsWith('+')) {
    return row.phone_e164;
  }
  return null;
}

export function wrapMessageAtRest(text: string): { stored: string; encrypted: number } {
  if (!text) return { stored: '', encrypted: 0 };
  // Never re-encrypt or inspect real client-side E2EE ciphertext
  if (text.startsWith(E2EE_PREFIX)) {
    return { stored: text, encrypted: 1 };
  }
  if (text.startsWith(SRV_AT_REST_PREFIX)) {
    return { stored: text, encrypted: 1 };
  }
  return { stored: `${SRV_AT_REST_PREFIX}${encryptSecret(text)}`, encrypted: 1 };
}

export function unwrapMessageAtRest(stored: string | null | undefined): string {
  if (!stored) return '';
  if (stored.startsWith(E2EE_PREFIX)) return stored;
  if (stored.startsWith(SRV_AT_REST_PREFIX)) {
    const dec = decryptSecret(stored.slice(SRV_AT_REST_PREFIX.length));
    return dec || '🔒 Encrypted message';
  }
  return stored;
}

export function encryptSocialBindingsForStorage(bindings: {
  instagram?: string;
  whatsapp?: string;
  facebook?: string;
}): string {
  const out: Record<string, string> = {};
  if (bindings.instagram && bindings.instagram.startsWith('https://')) {
    out.instagram = bindings.instagram;
  }
  if (bindings.facebook && bindings.facebook.startsWith('https://')) {
    out.facebook = bindings.facebook;
  }
  if (bindings.whatsapp && bindings.whatsapp.startsWith('https://')) {
    out.whatsapp_enc = encryptSecret(bindings.whatsapp);
  }
  return JSON.stringify(out);
}

export function parseSocialBindingsForResponse(
  rawJson: string | undefined,
  includeOwnPrivate: boolean,
  includeOwnerPrivate: boolean
): Record<string, string | boolean> {
  try {
    const parsed = JSON.parse(rawJson || '{}') as Record<string, unknown>;
    if (!parsed || typeof parsed !== 'object') return {};
    const out: Record<string, string | boolean> = {};
    if (typeof parsed.instagram === 'string' && parsed.instagram.startsWith('https://')) {
      out.instagram = parsed.instagram;
    }
    if (typeof parsed.facebook === 'string' && parsed.facebook.startsWith('https://')) {
      out.facebook = parsed.facebook;
    }
    const rawWa = typeof parsed.whatsapp === 'string' && parsed.whatsapp.startsWith('https://') ? parsed.whatsapp : '';
    const encWa = typeof parsed.whatsapp_enc === 'string' && parsed.whatsapp_enc ? parsed.whatsapp_enc : '';
    const hasWa = Boolean(rawWa || encWa);
    if (includeOwnerPrivate && hasWa) {
      const dec = encWa ? decryptSecret(encWa) : rawWa;
      if (dec && dec.startsWith('https://')) {
        out.whatsapp = dec;
      }
      out.whatsappBound = true;
    } else if (includeOwnPrivate && hasWa) {
      // Strictly never expose raw WhatsApp number outside the Admin/Owner Panel
      out.whatsappBound = true;
    }
    return out;
  } catch {
    return {};
  }
}

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyPassword(password: string, stored: string): boolean {
  const [salt, expectedHex] = stored.split(':');
  if (!salt || !expectedHex) return false;
  const actualBuf = crypto.scryptSync(password, salt, 64);
  const expectedBuf = Buffer.from(expectedHex, 'hex');
  if (actualBuf.length !== expectedBuf.length) return false;
  return crypto.timingSafeEqual(actualBuf, expectedBuf);
}

export function hashToken(rawToken: string): string {
  return crypto
    .createHmac('sha256', getSessionSecret())
    .update(rawToken)
    .digest('hex');
}

export function createSession(userId: string): string {
  const rawToken = crypto.randomBytes(32).toString('hex');
  const tokenHash = hashToken(rawToken);
  const now = Date.now();
  const expiresAt = computeSessionExpiry(now);
  db.prepare(
    'INSERT INTO sessions (token_hash, user_id, expires_at, created_at) VALUES (?, ?, ?, ?)'
  ).run(tokenHash, userId, expiresAt, now);
  triggerRemoteDbSync(150);
  return rawToken;
}

export function revokeSession(rawToken: string) {
  const tokenHash = hashToken(rawToken);
  db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(tokenHash);
  triggerRemoteDbSync(150);
}

export function revokeOtherSessions(userId: string, keepRawToken?: string) {
  if (keepRawToken) {
    const keepHash = hashToken(keepRawToken);
    db.prepare('DELETE FROM sessions WHERE user_id = ? AND token_hash != ?').run(userId, keepHash);
  } else {
    db.prepare('DELETE FROM sessions WHERE user_id = ?').run(userId);
  }
  triggerRemoteDbSync(150);
}

export function isSecureCookieContext(req: Request): boolean {
  const proto = String(req.headers['x-forwarded-proto'] || req.protocol || '').toLowerCase();
  return Boolean(req.secure || proto.includes('https'));
}

export function setSessionCookie(req: Request, res: Response, rawToken: string) {
  res.append(
    'Set-Cookie',
    buildSessionCookieHeader({
      value: rawToken,
      maxAgeSec: Math.floor(SESSION_TTL_MS / 1000),
      isSecureContext: isSecureCookieContext(req),
    })
  );
}

export function clearSessionCookie(req: Request, res: Response) {
  res.append(
    'Set-Cookie',
    buildSessionCookieHeader({
      value: '',
      maxAgeSec: 0,
      isSecureContext: isSecureCookieContext(req),
    })
  );
}

export function getActiveSessionCount(userId: string): number {
  return (
    db
      .prepare('SELECT COUNT(*) as c FROM sessions WHERE user_id = ? AND expires_at > ?')
      .get(userId, Date.now()) as { c: number }
  ).c;
}

export function recordSecurityEvent(
  userId: string | null,
  eventType: string,
  ip: string | undefined,
  details: string
) {
  try {
    const maskedIp = ip ? ip.split('.').slice(0, 2).join('.') + '.x.x' : 'unknown';
    db.prepare(
      'INSERT INTO security_logs (id, user_id, event_type, ip_hint, details, created_at) VALUES (?, ?, ?, ?, ?, ?)'
    ).run(`sec_${crypto.randomUUID()}`, userId, eventType, maskedIp, details, Date.now());
  } catch {
    // Non-fatal logging
  }
}

export interface AuthUser {
  id: string;
  username: string;
  display_name: string;
  phone_e164: string | null;
  phone_hash?: string | null;
  phone_enc?: string | null;
  e2ee_public_key?: string | null;
  e2ee_key_updated_at?: number | null;
  email: string | null;
  role: 'user' | 'owner';
  bio: string;
  bio_links_json?: string;
  social_bindings_json?: string;
  interests_json: string;
  avatar_url: string;
  cover_url: string;
  profile_frame: string;
  profile_theme: string;
  name_font: string;
  name_effect: string;
  custom_nickname?: string;
  profile_background?: string;
  vip_badge: string;
  language: string;
  is_premium: number;
  premium_plan_id?: string;
  premium_started_at?: number | null;
  premium_expires_at?: number | null;
  chat_call_unlocked: number;
  online_visible: number;
  profile_privacy: 'public' | 'friends' | 'private';
  allow_media_save: number;
  status: 'active' | 'suspended' | 'temp_blocked' | 'banned';
  suspended_until: number | null;
  last_active_at: number;
  username_changed_at?: number;
  created_at: number;
}

const PLAN_NAME_MAP: Record<string, string> = {
  weekly: 'Weekly',
  monthly: 'Monthly',
  quarterly: '3 Months',
  half_yearly: '6 Months',
  yearly: 'Yearly',
};

export function syncExpiredSubscriptions(userId?: string) {
  const now = Date.now();
  try {
    if (userId) {
      db.prepare(
        "UPDATE user_subscriptions SET status = 'expired', updated_at = ? WHERE user_id = ? AND status = 'active' AND expires_at <= ?"
      ).run(now, userId, now);
      db.prepare(
        `UPDATE users
         SET is_premium = 0,
             premium_plan_id = '',
             premium_started_at = NULL,
             premium_expires_at = NULL,
             profile_background = '',
             vip_badge = CASE WHEN vip_badge = 'VIP' THEN '' ELSE vip_badge END
         WHERE id = ? AND is_premium = 1 AND premium_expires_at IS NOT NULL AND premium_expires_at <= ?`
      ).run(userId, now);
    } else {
      db.prepare(
        "UPDATE user_subscriptions SET status = 'expired', updated_at = ? WHERE status = 'active' AND expires_at <= ?"
      ).run(now, now);
      db.prepare(
        `UPDATE users
         SET is_premium = 0,
             premium_plan_id = '',
             premium_started_at = NULL,
             premium_expires_at = NULL,
             profile_background = '',
             vip_badge = CASE WHEN vip_badge = 'VIP' THEN '' ELSE vip_badge END
         WHERE is_premium = 1 AND premium_expires_at IS NOT NULL AND premium_expires_at <= ?`
      ).run(now);
    }
  } catch {
    // Non-fatal sync
  }
}

export function getUserByToken(rawToken: string | undefined): AuthUser | null {
  if (!rawToken) return null;
  const tokenHash = hashToken(rawToken);
  const now = Date.now();
  let row = db
    .prepare(
      `SELECT u.*, s.expires_at AS session_expires_at FROM sessions s
       JOIN users u ON u.id = s.user_id
       WHERE s.token_hash = ? AND s.expires_at > ?`
    )
    .get(tokenHash, now) as (AuthUser & { session_expires_at?: number }) | undefined;

  if (!row) return null;
  const sessionExpiresAt = Number(row.session_expires_at || 0);
  if (row.is_premium && row.premium_expires_at && row.premium_expires_at <= now) {
    syncExpiredSubscriptions(row.id);
    row = db.prepare('SELECT * FROM users WHERE id = ?').get(row.id) as AuthUser | undefined;
    if (!row) return null;
  }
  if (row.status === 'banned') return null;
  if (row.status === 'temp_blocked' && row.suspended_until && row.suspended_until > now) {
    return null;
  }
  if (sessionExpiresAt && shouldExtendSession(sessionExpiresAt, now)) {
    try {
      db.prepare('UPDATE sessions SET expires_at = ? WHERE token_hash = ?').run(
        computeSessionExpiry(now),
        tokenHash
      );
      triggerRemoteDbSync(500);
    } catch {
      // Non-fatal sliding renewal
    }
  }
  return row;
}

export function extractBearerToken(req: Request): string | undefined {
  const auth = req.headers.authorization;
  if (auth && auth.startsWith('Bearer ')) {
    const bearer = auth.slice(7).trim();
    if (bearer && bearer !== 'null' && bearer !== 'undefined') {
      return bearer;
    }
  }
  const queryToken = req.query.token;
  if (typeof queryToken === 'string' && queryToken.length > 10) {
    return queryToken;
  }
  const cookieToken = parseCookieValue(req.headers.cookie, SESSION_COOKIE_NAME);
  if (cookieToken && cookieToken.length > 10) {
    return cookieToken;
  }
  return undefined;
}

export interface AuthedRequest extends Request {
  user?: AuthUser;
}

export function optionalAuth(req: AuthedRequest, _res: Response, next: NextFunction) {
  const token = extractBearerToken(req);
  const user = getUserByToken(token);
  if (user) {
    req.user = user;
    db.prepare('UPDATE users SET last_active_at = ? WHERE id = ?').run(Date.now(), user.id);
  }
  next();
}

export function requireAuth(req: AuthedRequest, res: Response, next: NextFunction) {
  const token = extractBearerToken(req);
  const user = getUserByToken(token);
  if (!user) {
    res.status(401).json({ error: 'Authentication required. Please sign in.' });
    return;
  }
  if (user.status === 'suspended') {
    res.status(403).json({ error: 'Your account is currently suspended.' });
    return;
  }
  req.user = user;
  db.prepare('UPDATE users SET last_active_at = ? WHERE id = ?').run(Date.now(), user.id);
  next();
}

export function requireOwner(req: AuthedRequest, res: Response, next: NextFunction) {
  const token = extractBearerToken(req);
  const user = getUserByToken(token);
  if (!user || user.role !== 'owner') {
    res.status(403).json({ error: 'Owner permissions required.' });
    return;
  }
  req.user = user;
  next();
}

export function checkRateLimit(rateKey: string, maxRequests: number, windowMs: number): boolean {
  const now = Date.now();
  const row = db
    .prepare('SELECT count, window_start FROM otp_rate_limits WHERE rate_key = ?')
    .get(rateKey) as { count: number; window_start: number } | undefined;

  if (!row || now - row.window_start > windowMs) {
    db.prepare(
      'INSERT OR REPLACE INTO otp_rate_limits (rate_key, count, window_start) VALUES (?, 1, ?)'
    ).run(rateKey, now);
    return true;
  }

  if (row.count >= maxRequests) {
    return false;
  }

  db.prepare('UPDATE otp_rate_limits SET count = count + 1 WHERE rate_key = ?').run(rateKey);
  return true;
}

export function sanitizeUserPublic(
  u: AuthUser,
  includeOwnPrivate = false,
  includeOwnerPrivate = false
) {
  const followerCount = (
    db.prepare('SELECT COUNT(*) as c FROM follows WHERE following_id = ?').get(u.id) as { c: number }
  ).c;
  const followingCount = (
    db.prepare('SELECT COUNT(*) as c FROM follows WHERE follower_id = ?').get(u.id) as { c: number }
  ).c;

  // Phone numbers are strictly decrypted and exposed ONLY in the Owner/Admin Panel
  const ownerPhone = includeOwnerPrivate ? decryptPhone(u) : null;
  const hasPhoneOnFile = Boolean(u.phone_enc || u.phone_e164);

  return {
    id: u.id,
    username: u.username,
    displayName: u.display_name,
    phoneMasked: includeOwnerPrivate && ownerPhone
      ? `${ownerPhone.slice(0, 3)}••••${ownerPhone.slice(-3)}`
      : null,
    ...(includeOwnerPrivate
      ? {
          phoneE164: ownerPhone,
        }
      : {}),
    ...(includeOwnPrivate
      ? {
          hasPhone: hasPhoneOnFile,
          email: u.email,
          usernameChangedAt: u.username_changed_at || 0,
        }
      : {}),
    role: u.role,
    bio: u.bio,
    bioLinks: (() => {
      try {
        const parsed = JSON.parse(u.bio_links_json || '[]');
        return Array.isArray(parsed) ? parsed.slice(0, 2) : [];
      } catch {
        return [];
      }
    })(),
    socialBindings: parseSocialBindingsForResponse(
      u.social_bindings_json,
      includeOwnPrivate,
      includeOwnerPrivate
    ),
    e2eeReady: Boolean(u.e2ee_public_key),
    interests: JSON.parse(u.interests_json || '[]') as string[],
    avatarUrl: u.avatar_url,
    coverUrl: u.cover_url,
    profileFrame: u.profile_frame,
    profileTheme: u.profile_theme,
    nameFont: u.name_font,
    nameEffect: u.name_effect,
    customNickname: u.custom_nickname || '',
    profileBackground: u.profile_background || '',
    vipBadge: u.vip_badge,
    language: u.language,
    isPremium: Boolean(u.is_premium && (!u.premium_expires_at || u.premium_expires_at > Date.now())),
    premiumPlanId: u.premium_plan_id || '',
    premiumPlanName: u.premium_plan_id ? PLAN_NAME_MAP[u.premium_plan_id] || u.premium_plan_id : '',
    ...(includeOwnPrivate
      ? {
          premiumStartedAt: u.premium_started_at ?? null,
          premiumExpiresAt: u.premium_expires_at ?? null,
        }
      : {}),
    chatCallUnlocked: true,
    onlineVisible: Boolean(u.online_visible),
    profilePrivacy: u.profile_privacy,
    allowMediaSave: Boolean(u.allow_media_save),
    status: u.status,
    lastActiveAt: u.last_active_at,
    followersCount: followerCount,
    followingCount: followingCount,
    createdAt: u.created_at,
  };
}
