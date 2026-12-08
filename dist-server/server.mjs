// server.ts
import "dotenv/config";
import express2 from "express";
import http from "node:http";
import path8 from "node:path";
import fs7 from "node:fs";

// server/db.ts
import "dotenv/config";
import { DatabaseSync } from "node:sqlite";
import fs2 from "node:fs";
import path2 from "node:path";
import crypto from "node:crypto";

// server/persistence.ts
import fs from "node:fs";
import path from "node:path";
import { Pool } from "pg";

// src/lib/persistenceConfig.ts
function resolvePostgresConnectionConfig(env = process.env) {
  const raw = (env.DATABASE_URL || env.POSTGRES_URL || env.POSTGRESQL_URL || "").trim();
  if (!raw) return null;
  try {
    const parsed = new URL(raw);
    if (parsed.protocol !== "postgres:" && parsed.protocol !== "postgresql:") {
      return null;
    }
    const host = (parsed.hostname || "").toLowerCase();
    const sslMode = (parsed.searchParams.get("sslmode") || "").toLowerCase();
    const isLocal = host === "localhost" || host === "127.0.0.1" || host === "::1";
    const disableSsl = isLocal || sslMode === "disable";
    return {
      connectionString: raw,
      host,
      ssl: disableSsl ? false : { rejectUnauthorized: false }
    };
  } catch {
    return null;
  }
}

// server/persistence.ts
var pool = null;
var configuredHost = null;
var status = {
  mode: "local-sqlite",
  connected: false,
  host: null,
  lastRestoredAt: null,
  lastSyncedAt: null,
  lastError: null
};
var syncTimer = null;
var firstPendingAt = 0;
var syncInFlight = null;
var syncQueued = false;
async function ensureSchema(pgPool) {
  await pgPool.query(`
    CREATE TABLE IF NOT EXISTS vibe_tribe_state (
      id TEXT PRIMARY KEY,
      db_bytes BYTEA NOT NULL,
      updated_at BIGINT NOT NULL
    );
  `);
  await pgPool.query(`
    CREATE TABLE IF NOT EXISTS vibe_tribe_media (
      rel_path TEXT PRIMARY KEY,
      mime_type TEXT NOT NULL DEFAULT 'application/octet-stream',
      data BYTEA NOT NULL,
      created_at BIGINT NOT NULL
    );
  `);
}
function getOrCreatePool() {
  if (pool) return pool;
  const cfg = resolvePostgresConnectionConfig(process.env);
  if (!cfg) return null;
  configuredHost = cfg.host;
  pool = new Pool({
    connectionString: cfg.connectionString,
    ssl: cfg.ssl,
    max: 3,
    idleTimeoutMillis: 3e4,
    connectionTimeoutMillis: 12e3
  });
  pool.on("error", (err) => {
    status.lastError = err.message;
  });
  return pool;
}
function isRemotePersistenceEnabled() {
  return Boolean(resolvePostgresConnectionConfig(process.env));
}
function getPersistenceStatus() {
  return { ...status };
}
async function restoreRemoteDbBeforeOpen(dbFilePath) {
  const pgPool = getOrCreatePool();
  if (!pgPool) {
    status = {
      mode: "local-sqlite",
      connected: false,
      host: null,
      lastRestoredAt: null,
      lastSyncedAt: null,
      lastError: null
    };
    return getPersistenceStatus();
  }
  for (let attempt = 1; attempt <= 2; attempt++) {
    try {
      await ensureSchema(pgPool);
      const result = await pgPool.query(
        "SELECT db_bytes, updated_at FROM vibe_tribe_state WHERE id = 'primary'"
      );
      status = {
        mode: "postgresql-cloud",
        connected: true,
        host: configuredHost,
        lastRestoredAt: null,
        lastSyncedAt: result.rows[0] ? Number(result.rows[0].updated_at) || null : null,
        lastError: null
      };
      const snapshot = result.rows[0]?.db_bytes;
      if (snapshot && snapshot.length > 0) {
        fs.mkdirSync(path.dirname(dbFilePath), { recursive: true });
        for (const suffix of ["-wal", "-shm"]) {
          const sidecar = `${dbFilePath}${suffix}`;
          if (fs.existsSync(sidecar)) {
            fs.rmSync(sidecar, { force: true });
          }
        }
        const tmpRestore = `${dbFilePath}.restore.${process.pid}.tmp`;
        fs.writeFileSync(tmpRestore, snapshot);
        fs.renameSync(tmpRestore, dbFilePath);
        status.lastRestoredAt = Date.now();
        console.log(
          `[Persistence] Restored VIBE TRIBE database (${Math.round(snapshot.length / 1024)} KB) from PostgreSQL (${configuredHost}).`
        );
      } else {
        console.log(`[Persistence] Connected to PostgreSQL (${configuredHost}); starting fresh state.`);
      }
      return getPersistenceStatus();
    } catch (err) {
      const message = err instanceof Error ? err.message : "PostgreSQL restore failed";
      status.mode = "postgresql-cloud";
      status.connected = false;
      status.host = configuredHost;
      status.lastError = message;
      if (attempt === 1) {
        await new Promise((r) => setTimeout(r, 1200));
      } else {
        console.error(`[Persistence] Remote restore error (${configuredHost}): ${message}`);
      }
    }
  }
  return getPersistenceStatus();
}
async function runSnapshotSync(db2, dbFilePath) {
  const pgPool = getOrCreatePool();
  if (!pgPool) return false;
  const tmpSnap = `${dbFilePath}.snap.${process.pid}.${Date.now()}.tmp`;
  try {
    await ensureSchema(pgPool);
    const escapedPath = tmpSnap.replace(/'/g, "''");
    db2.exec(`VACUUM INTO '${escapedPath}'`);
    const bytes = await fs.promises.readFile(tmpSnap);
    const now = Date.now();
    await pgPool.query(
      `INSERT INTO vibe_tribe_state (id, db_bytes, updated_at)
       VALUES ('primary', $1, $2)
       ON CONFLICT (id) DO UPDATE SET
         db_bytes = excluded.db_bytes,
         updated_at = excluded.updated_at`,
      [bytes, now]
    );
    status.mode = "postgresql-cloud";
    status.connected = true;
    status.host = configuredHost;
    status.lastSyncedAt = now;
    status.lastError = null;
    return true;
  } catch (err) {
    status.lastError = err instanceof Error ? err.message : "Snapshot sync failed";
    console.error(`[Persistence] Sync error: ${status.lastError}`);
    return false;
  } finally {
    fs.promises.unlink(tmpSnap).catch(() => {
    });
  }
}
async function syncDbSnapshotNow(db2, dbFilePath) {
  if (!isRemotePersistenceEnabled()) return false;
  if (syncTimer) {
    clearTimeout(syncTimer);
    syncTimer = null;
    firstPendingAt = 0;
  }
  if (syncInFlight) {
    syncQueued = true;
    await syncInFlight;
    if (!syncQueued) return true;
  }
  let ok = true;
  do {
    syncQueued = false;
    syncInFlight = runSnapshotSync(db2, dbFilePath);
    ok = await syncInFlight;
    syncInFlight = null;
  } while (syncQueued);
  return ok;
}
function scheduleDbSync(db2, dbFilePath, delayMs = 800) {
  if (!isRemotePersistenceEnabled()) return;
  const now = Date.now();
  if (!firstPendingAt) {
    firstPendingAt = now;
  }
  if (now - firstPendingAt >= 4e3) {
    void syncDbSnapshotNow(db2, dbFilePath);
    return;
  }
  if (syncTimer) {
    clearTimeout(syncTimer);
  }
  syncTimer = setTimeout(() => {
    syncTimer = null;
    firstPendingAt = 0;
    void syncDbSnapshotNow(db2, dbFilePath);
  }, delayMs);
  syncTimer.unref?.();
}
async function saveRemoteMediaBlob(relPath, mimeType, absFilePath) {
  const pgPool = getOrCreatePool();
  if (!pgPool) return false;
  const cleanRel = relPath.replace(/\\/g, "/");
  try {
    await ensureSchema(pgPool);
    const data = await fs.promises.readFile(absFilePath);
    await pgPool.query(
      `INSERT INTO vibe_tribe_media (rel_path, mime_type, data, created_at)
       VALUES ($1, $2, $3, $4)
       ON CONFLICT (rel_path) DO UPDATE SET
         mime_type = excluded.mime_type,
         data = excluded.data`,
      [cleanRel, mimeType || "application/octet-stream", data, Date.now()]
    );
    return true;
  } catch (err) {
    console.error("[Persistence] Media save error:", err instanceof Error ? err.message : err);
    return false;
  }
}
async function restoreRemoteMediaBlob(relPath, absFilePath) {
  const pgPool = getOrCreatePool();
  if (!pgPool) return false;
  const cleanRel = relPath.replace(/\\/g, "/");
  try {
    const result = await pgPool.query(
      "SELECT data FROM vibe_tribe_media WHERE rel_path = $1",
      [cleanRel]
    );
    const bytes = result.rows[0]?.data;
    if (!bytes || bytes.length === 0) return false;
    await fs.promises.mkdir(path.dirname(absFilePath), { recursive: true });
    const tmpFile = `${absFilePath}.dl.${process.pid}.tmp`;
    await fs.promises.writeFile(tmpFile, bytes);
    await fs.promises.rename(tmpFile, absFilePath);
    return true;
  } catch (err) {
    console.error("[Persistence] Media restore error:", err instanceof Error ? err.message : err);
    return false;
  }
}
async function deleteRemoteMediaBlob(relPath) {
  const pgPool = getOrCreatePool();
  if (!pgPool) return;
  const cleanRel = relPath.replace(/\\/g, "/");
  try {
    await pgPool.query("DELETE FROM vibe_tribe_media WHERE rel_path = $1", [cleanRel]);
  } catch {
  }
}
async function shutdownRemotePersistence(db2, dbFilePath) {
  if (isRemotePersistenceEnabled()) {
    await syncDbSnapshotNow(db2, dbFilePath);
  }
  if (pool) {
    const p = pool;
    pool = null;
    await p.end().catch(() => {
    });
  }
}

// server/db.ts
var DATA_DIR = path2.resolve(process.env.DATA_DIR || path2.join(process.cwd(), "data"));
var UPLOADS_DIR = path2.join(DATA_DIR, "uploads");
var DB_FILE_PATH = path2.join(DATA_DIR, "vibe-tribe.db");
if (!fs2.existsSync(DATA_DIR)) {
  fs2.mkdirSync(DATA_DIR, { recursive: true });
}
if (!fs2.existsSync(UPLOADS_DIR)) {
  fs2.mkdirSync(UPLOADS_DIR, { recursive: true });
}
var initialPersistenceStatus = await restoreRemoteDbBeforeOpen(DB_FILE_PATH);
var db = new DatabaseSync(DB_FILE_PATH);
db.exec("PRAGMA journal_mode = WAL;");
db.exec("PRAGMA foreign_keys = ON;");
function triggerRemoteDbSync(delayMs = 800) {
  scheduleDbSync(db, DB_FILE_PATH, delayMs);
}
db.exec(`
  CREATE TABLE IF NOT EXISTS users (
    id TEXT PRIMARY KEY,
    username TEXT UNIQUE NOT NULL,
    display_name TEXT NOT NULL,
    phone_e164 TEXT UNIQUE,
    email TEXT UNIQUE,
    password_hash TEXT,
    role TEXT NOT NULL DEFAULT 'user',
    bio TEXT NOT NULL DEFAULT '',
    bio_links_json TEXT NOT NULL DEFAULT '[]',
    interests_json TEXT NOT NULL DEFAULT '[]',
    avatar_url TEXT NOT NULL DEFAULT '',
    cover_url TEXT NOT NULL DEFAULT '',
    profile_frame TEXT NOT NULL DEFAULT 'none',
    profile_theme TEXT NOT NULL DEFAULT 'midnight-violet',
    name_font TEXT NOT NULL DEFAULT 'outfit',
    name_effect TEXT NOT NULL DEFAULT 'none',
    vip_badge TEXT NOT NULL DEFAULT '',
    language TEXT NOT NULL DEFAULT 'en',
    is_premium INTEGER NOT NULL DEFAULT 0,
    chat_call_unlocked INTEGER NOT NULL DEFAULT 1,
    online_visible INTEGER NOT NULL DEFAULT 1,
    profile_privacy TEXT NOT NULL DEFAULT 'public',
    allow_media_save INTEGER NOT NULL DEFAULT 1,
    status TEXT NOT NULL DEFAULT 'active',
    suspended_until INTEGER,
    last_active_at INTEGER NOT NULL,
    username_changed_at INTEGER NOT NULL DEFAULT 0,
    created_at INTEGER NOT NULL
  );

  CREATE TABLE IF NOT EXISTS sessions (
    token_hash TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    expires_at INTEGER NOT NULL,
    created_at INTEGER NOT NULL,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS otp_codes (
    id TEXT PRIMARY KEY,
    phone_e164 TEXT NOT NULL,
    code_hash TEXT NOT NULL,
    purpose TEXT NOT NULL DEFAULT 'login',
    attempts INTEGER NOT NULL DEFAULT 0,
    expires_at INTEGER NOT NULL,
    created_at INTEGER NOT NULL
  );

  CREATE TABLE IF NOT EXISTS otp_rate_limits (
    rate_key TEXT PRIMARY KEY,
    count INTEGER NOT NULL,
    window_start INTEGER NOT NULL
  );

  CREATE TABLE IF NOT EXISTS owner_credentials (
    id TEXT PRIMARY KEY,
    email TEXT NOT NULL,
    password_hash TEXT NOT NULL,
    claimed_at INTEGER NOT NULL
  );

  CREATE TABLE IF NOT EXISTS posts (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    caption TEXT NOT NULL,
    media_url TEXT NOT NULL DEFAULT '',
    media_type TEXT NOT NULL DEFAULT 'image',
    filter_name TEXT NOT NULL DEFAULT 'Natural Glow',
    likes_count INTEGER NOT NULL DEFAULT 0,
    comments_count INTEGER NOT NULL DEFAULT 0,
    shares_count INTEGER NOT NULL DEFAULT 0,
    is_reel INTEGER NOT NULL DEFAULT 0,
    is_trending INTEGER NOT NULL DEFAULT 0,
    created_at INTEGER NOT NULL,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS post_likes (
    post_id TEXT NOT NULL,
    user_id TEXT NOT NULL,
    created_at INTEGER NOT NULL,
    PRIMARY KEY (post_id, user_id),
    FOREIGN KEY (post_id) REFERENCES posts(id) ON DELETE CASCADE,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS post_comments (
    id TEXT PRIMARY KEY,
    post_id TEXT NOT NULL,
    user_id TEXT NOT NULL,
    text TEXT NOT NULL,
    is_pinned INTEGER NOT NULL DEFAULT 0,
    created_at INTEGER NOT NULL,
    FOREIGN KEY (post_id) REFERENCES posts(id) ON DELETE CASCADE,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS stories (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    media_url TEXT NOT NULL,
    media_type TEXT NOT NULL DEFAULT 'image',
    caption TEXT NOT NULL DEFAULT '',
    privacy TEXT NOT NULL DEFAULT 'everyone',
    allowed_ids_json TEXT NOT NULL DEFAULT '[]',
    allow_save INTEGER NOT NULL DEFAULT 1,
    expires_at INTEGER NOT NULL,
    created_at INTEGER NOT NULL,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS story_views (
    story_id TEXT NOT NULL,
    viewer_id TEXT NOT NULL,
    viewed_at INTEGER NOT NULL,
    PRIMARY KEY (story_id, viewer_id),
    FOREIGN KEY (story_id) REFERENCES stories(id) ON DELETE CASCADE,
    FOREIGN KEY (viewer_id) REFERENCES users(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS story_reactions (
    id TEXT PRIMARY KEY,
    story_id TEXT NOT NULL,
    user_id TEXT NOT NULL,
    emoji TEXT NOT NULL DEFAULT '',
    reply_text TEXT NOT NULL DEFAULT '',
    created_at INTEGER NOT NULL,
    FOREIGN KEY (story_id) REFERENCES stories(id) ON DELETE CASCADE,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS friendships (
    id TEXT PRIMARY KEY,
    requester_id TEXT NOT NULL,
    addressee_id TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'pending',
    created_at INTEGER NOT NULL,
    UNIQUE(requester_id, addressee_id),
    FOREIGN KEY (requester_id) REFERENCES users(id) ON DELETE CASCADE,
    FOREIGN KEY (addressee_id) REFERENCES users(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS follows (
    follower_id TEXT NOT NULL,
    following_id TEXT NOT NULL,
    created_at INTEGER NOT NULL,
    PRIMARY KEY (follower_id, following_id),
    FOREIGN KEY (follower_id) REFERENCES users(id) ON DELETE CASCADE,
    FOREIGN KEY (following_id) REFERENCES users(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS blocks (
    blocker_id TEXT NOT NULL,
    blocked_id TEXT NOT NULL,
    created_at INTEGER NOT NULL,
    PRIMARY KEY (blocker_id, blocked_id),
    FOREIGN KEY (blocker_id) REFERENCES users(id) ON DELETE CASCADE,
    FOREIGN KEY (blocked_id) REFERENCES users(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS reports (
    id TEXT PRIMARY KEY,
    reporter_id TEXT NOT NULL,
    target_user_id TEXT NOT NULL,
    reason TEXT NOT NULL,
    details TEXT NOT NULL DEFAULT '',
    status TEXT NOT NULL DEFAULT 'open',
    created_at INTEGER NOT NULL,
    FOREIGN KEY (reporter_id) REFERENCES users(id) ON DELETE CASCADE,
    FOREIGN KEY (target_user_id) REFERENCES users(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS communities (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    category TEXT NOT NULL,
    description TEXT NOT NULL,
    member_count INTEGER NOT NULL DEFAULT 1,
    accent TEXT NOT NULL DEFAULT '#7C3AED',
    created_at INTEGER NOT NULL
  );

  CREATE TABLE IF NOT EXISTS community_members (
    community_id TEXT NOT NULL,
    user_id TEXT NOT NULL,
    joined_at INTEGER NOT NULL,
    PRIMARY KEY (community_id, user_id),
    FOREIGN KEY (community_id) REFERENCES communities(id) ON DELETE CASCADE,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS messages (
    id TEXT PRIMARY KEY,
    sender_id TEXT NOT NULL,
    receiver_id TEXT NOT NULL,
    text TEXT NOT NULL DEFAULT '',
    media_url TEXT NOT NULL DEFAULT '',
    media_type TEXT NOT NULL DEFAULT '',
    file_name TEXT NOT NULL DEFAULT '',
    status TEXT NOT NULL DEFAULT 'sent',
    created_at INTEGER NOT NULL,
    FOREIGN KEY (sender_id) REFERENCES users(id) ON DELETE CASCADE,
    FOREIGN KEY (receiver_id) REFERENCES users(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS calls (
    id TEXT PRIMARY KEY,
    caller_id TEXT NOT NULL,
    callee_id TEXT NOT NULL,
    call_type TEXT NOT NULL DEFAULT 'voice',
    status TEXT NOT NULL DEFAULT 'ringing',
    duration_sec INTEGER NOT NULL DEFAULT 0,
    started_at INTEGER NOT NULL,
    ended_at INTEGER,
    FOREIGN KEY (caller_id) REFERENCES users(id) ON DELETE CASCADE,
    FOREIGN KEY (callee_id) REFERENCES users(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS notifications (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    actor_id TEXT,
    type TEXT NOT NULL,
    title TEXT NOT NULL,
    body TEXT NOT NULL,
    is_read INTEGER NOT NULL DEFAULT 0,
    created_at INTEGER NOT NULL,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS media_library (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    file_path TEXT NOT NULL,
    url TEXT NOT NULL,
    media_type TEXT NOT NULL DEFAULT 'image',
    source TEXT NOT NULL DEFAULT 'gallery',
    privacy TEXT NOT NULL DEFAULT 'public',
    original_name TEXT NOT NULL DEFAULT 'media',
    size_bytes INTEGER NOT NULL DEFAULT 0,
    created_at INTEGER NOT NULL,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS premium_items (
    id TEXT PRIMARY KEY,
    category TEXT NOT NULL,
    name TEXT NOT NULL,
    description TEXT NOT NULL,
    price_inr INTEGER NOT NULL DEFAULT 19,
    preview_token TEXT NOT NULL DEFAULT '',
    created_at INTEGER NOT NULL
  );

  CREATE TABLE IF NOT EXISTS transactions (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    order_id TEXT UNIQUE NOT NULL,
    payment_id TEXT DEFAULT '',
    purpose TEXT NOT NULL,
    amount_paise INTEGER NOT NULL,
    currency TEXT NOT NULL DEFAULT 'INR',
    status TEXT NOT NULL DEFAULT 'pending',
    gateway TEXT NOT NULL DEFAULT 'razorpay',
    raw_event_json TEXT NOT NULL DEFAULT '{}',
    created_at INTEGER NOT NULL,
    verified_at INTEGER,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS admin_logs (
    id TEXT PRIMARY KEY,
    admin_id TEXT NOT NULL,
    action TEXT NOT NULL,
    target_type TEXT NOT NULL,
    target_id TEXT NOT NULL,
    details TEXT NOT NULL DEFAULT '',
    created_at INTEGER NOT NULL
  );

  CREATE TABLE IF NOT EXISTS email_otp_codes (
    id TEXT PRIMARY KEY,
    email TEXT NOT NULL,
    code_hash TEXT NOT NULL,
    purpose TEXT NOT NULL DEFAULT 'login',
    attempts INTEGER NOT NULL DEFAULT 0,
    expires_at INTEGER NOT NULL,
    created_at INTEGER NOT NULL
  );

  CREATE TABLE IF NOT EXISTS payment_settings (
    id TEXT PRIMARY KEY,
    upi_id TEXT NOT NULL DEFAULT '',
    payee_name TEXT NOT NULL DEFAULT 'Sudip Dutta',
    qr_image_url TEXT NOT NULL DEFAULT '',
    instructions TEXT NOT NULL DEFAULT 'Scan the QR code or pay via UPI, then submit your 12-digit UTR / Reference ID for Owner verification.',
    updated_at INTEGER NOT NULL
  );

  CREATE TABLE IF NOT EXISTS security_logs (
    id TEXT PRIMARY KEY,
    user_id TEXT,
    event_type TEXT NOT NULL,
    ip_hint TEXT NOT NULL DEFAULT '',
    details TEXT NOT NULL DEFAULT '',
    created_at INTEGER NOT NULL
  );
`);
for (const alterSql of [
  "ALTER TABLE transactions ADD COLUMN payment_method TEXT NOT NULL DEFAULT 'razorpay'",
  "ALTER TABLE transactions ADD COLUMN utr_reference TEXT NOT NULL DEFAULT ''",
  "ALTER TABLE transactions ADD COLUMN payer_upi_id TEXT NOT NULL DEFAULT ''",
  "ALTER TABLE transactions ADD COLUMN owner_note TEXT NOT NULL DEFAULT ''",
  "ALTER TABLE transactions ADD COLUMN reviewed_by TEXT",
  "ALTER TABLE transactions ADD COLUMN reviewed_at INTEGER",
  "ALTER TABLE users ADD COLUMN username_changed_at INTEGER NOT NULL DEFAULT 0",
  "ALTER TABLE post_comments ADD COLUMN is_pinned INTEGER NOT NULL DEFAULT 0",
  "ALTER TABLE users ADD COLUMN bio_links_json TEXT NOT NULL DEFAULT '[]'",
  "ALTER TABLE posts ADD COLUMN shares_count INTEGER NOT NULL DEFAULT 0",
  "ALTER TABLE posts ADD COLUMN is_reel INTEGER NOT NULL DEFAULT 0",
  "ALTER TABLE posts ADD COLUMN song_title TEXT NOT NULL DEFAULT ''",
  "ALTER TABLE posts ADD COLUMN song_artist TEXT NOT NULL DEFAULT ''",
  "ALTER TABLE posts ADD COLUMN song_url TEXT NOT NULL DEFAULT ''",
  "ALTER TABLE stories ADD COLUMN song_title TEXT NOT NULL DEFAULT ''",
  "ALTER TABLE stories ADD COLUMN song_artist TEXT NOT NULL DEFAULT ''",
  "ALTER TABLE stories ADD COLUMN song_url TEXT NOT NULL DEFAULT ''",
  "ALTER TABLE users ADD COLUMN premium_plan_id TEXT NOT NULL DEFAULT ''",
  "ALTER TABLE users ADD COLUMN premium_started_at INTEGER",
  "ALTER TABLE users ADD COLUMN premium_expires_at INTEGER",
  "ALTER TABLE transactions ADD COLUMN plan_id TEXT NOT NULL DEFAULT ''",
  "ALTER TABLE transactions ADD COLUMN duration_days INTEGER NOT NULL DEFAULT 0",
  "ALTER TABLE users ADD COLUMN custom_nickname TEXT NOT NULL DEFAULT ''",
  "ALTER TABLE users ADD COLUMN profile_background TEXT NOT NULL DEFAULT ''",
  "ALTER TABLE transactions ADD COLUMN screenshot_url TEXT NOT NULL DEFAULT ''",
  "ALTER TABLE transactions ADD COLUMN submitted_amount_inr INTEGER NOT NULL DEFAULT 0",
  "ALTER TABLE messages ADD COLUMN reply_to_id TEXT NOT NULL DEFAULT ''",
  "ALTER TABLE messages ADD COLUMN reply_preview TEXT NOT NULL DEFAULT ''",
  "ALTER TABLE messages ADD COLUMN reply_sender_name TEXT NOT NULL DEFAULT ''",
  "ALTER TABLE messages ADD COLUMN reactions_json TEXT NOT NULL DEFAULT '{}'",
  "ALTER TABLE group_messages ADD COLUMN reply_to_id TEXT NOT NULL DEFAULT ''",
  "ALTER TABLE group_messages ADD COLUMN reply_preview TEXT NOT NULL DEFAULT ''",
  "ALTER TABLE group_messages ADD COLUMN reply_sender_name TEXT NOT NULL DEFAULT ''",
  "ALTER TABLE group_messages ADD COLUMN reactions_json TEXT NOT NULL DEFAULT '{}'",
  "ALTER TABLE notifications ADD COLUMN meta_json TEXT NOT NULL DEFAULT '{}'",
  "ALTER TABLE stories ADD COLUMN mentions_json TEXT NOT NULL DEFAULT '[]'",
  "ALTER TABLE stories ADD COLUMN shared_reel_id TEXT NOT NULL DEFAULT ''",
  "ALTER TABLE stories ADD COLUMN shared_reel_author_username TEXT NOT NULL DEFAULT ''",
  "ALTER TABLE stories ADD COLUMN shared_reel_author_name TEXT NOT NULL DEFAULT ''",
  "ALTER TABLE stories ADD COLUMN shared_reel_caption TEXT NOT NULL DEFAULT ''",
  "ALTER TABLE posts ADD COLUMN tagged_users_json TEXT NOT NULL DEFAULT '[]'"
]) {
  try {
    db.exec(alterSql);
  } catch {
  }
}
function resolveMentionTagsFromDb(rawIds, captionText, actorUserId) {
  const handles = /* @__PURE__ */ new Set();
  const handleRegex = /(?:^|[\s(])@([a-zA-Z0-9._]{3,24})\b/g;
  let m;
  while ((m = handleRegex.exec(captionText || "")) !== null) {
    const clean = m[1].toLowerCase().replace(/\.+$/, "");
    if (clean.length >= 3) handles.add(clean);
    if (handles.size >= 10) break;
  }
  const ids = Array.isArray(rawIds) ? Array.from(
    new Set(
      rawIds.filter((x) => typeof x === "string" && x.trim().length > 0 && x.trim().length <= 80).map((x) => x.trim())
    )
  ).slice(0, 10) : [];
  if (ids.length === 0 && handles.size === 0) return [];
  const now = Date.now();
  const seen = /* @__PURE__ */ new Set();
  const resolved = [];
  const addCandidate = (row) => {
    if (!row || seen.has(row.id)) return;
    const blocked = db.prepare("SELECT 1 FROM blocks WHERE (blocker_id = ? AND blocked_id = ?) OR (blocker_id = ? AND blocked_id = ?)").get(actorUserId, row.id, row.id, actorUserId);
    if (blocked) return;
    seen.add(row.id);
    resolved.push({
      id: row.id,
      username: row.username,
      displayName: row.display_name,
      avatarUrl: row.avatar_url || "",
      isPremium: Boolean(row.is_premium && (!row.premium_expires_at || row.premium_expires_at > now))
    });
  };
  for (const id of ids) {
    if (resolved.length >= 10) break;
    const row = db.prepare("SELECT id, username, display_name, avatar_url, is_premium, premium_expires_at FROM users WHERE id = ? AND status = 'active'").get(id);
    addCandidate(row);
  }
  for (const username of handles) {
    if (resolved.length >= 10) break;
    const row = db.prepare("SELECT id, username, display_name, avatar_url, is_premium, premium_expires_at FROM users WHERE lower(username) = ? AND status = 'active'").get(username);
    addCandidate(row);
  }
  return resolved;
}
db.exec(`
  CREATE TABLE IF NOT EXISTS subscription_plans (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    subtitle TEXT NOT NULL,
    duration_days INTEGER NOT NULL,
    price_inr INTEGER NOT NULL,
    highlight TEXT DEFAULT '',
    sort_order INTEGER NOT NULL DEFAULT 0,
    active INTEGER NOT NULL DEFAULT 1,
    updated_at INTEGER NOT NULL
  );

  CREATE TABLE IF NOT EXISTS user_subscriptions (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    plan_id TEXT NOT NULL,
    plan_name TEXT NOT NULL,
    price_inr INTEGER NOT NULL,
    duration_days INTEGER NOT NULL,
    status TEXT NOT NULL DEFAULT 'active',
    started_at INTEGER NOT NULL,
    expires_at INTEGER NOT NULL,
    renewed_count INTEGER NOT NULL DEFAULT 0,
    order_id TEXT DEFAULT '',
    payment_id TEXT DEFAULT '',
    cancelled_by TEXT,
    cancel_reason TEXT NOT NULL DEFAULT '',
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
  );

  CREATE INDEX IF NOT EXISTS idx_user_subs_user ON user_subscriptions(user_id, created_at DESC);
  CREATE INDEX IF NOT EXISTS idx_user_subs_status_exp ON user_subscriptions(status, expires_at);

  CREATE TABLE IF NOT EXISTS profile_visits (
    id TEXT PRIMARY KEY,
    profile_user_id TEXT NOT NULL,
    visitor_user_id TEXT NOT NULL,
    visited_at INTEGER NOT NULL,
    FOREIGN KEY (profile_user_id) REFERENCES users(id) ON DELETE CASCADE,
    FOREIGN KEY (visitor_user_id) REFERENCES users(id) ON DELETE CASCADE
  );

  CREATE INDEX IF NOT EXISTS idx_profile_visits_target ON profile_visits(profile_user_id, visited_at DESC);
`);
{
  const now = Date.now();
  const defaultPlans = [
    ["weekly", "Weekly", "Starter", 7, 19, "", 1],
    ["monthly", "Monthly", "Popular", 30, 49, "POPULAR", 2],
    ["quarterly", "3 Months", "Best Value", 90, 129, "", 3],
    ["half_yearly", "6 Months", "Smart Choice", 180, 229, "", 4],
    ["yearly", "Yearly", "Best Deal", 365, 399, "BEST DEAL", 5]
  ];
  const insertPlan = db.prepare(`
    INSERT OR IGNORE INTO subscription_plans
      (id, name, subtitle, duration_days, price_inr, highlight, sort_order, active, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?)
  `);
  for (const [id, name, subtitle, days, price, highlight, order] of defaultPlans) {
    insertPlan.run(id, name, subtitle, days, price, highlight, order, now);
  }
  db.prepare("UPDATE subscription_plans SET subtitle = 'Starter' WHERE id = 'weekly' AND subtitle = 'Starter Plan'").run();
  db.prepare("UPDATE subscription_plans SET subtitle = 'Popular' WHERE id = 'monthly' AND subtitle = 'Popular Plan'").run();
}
db.exec(`
  CREATE TABLE IF NOT EXISTS groups (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    icon_url TEXT NOT NULL DEFAULT '',
    cover_url TEXT NOT NULL DEFAULT '',
    wallpaper_url TEXT NOT NULL DEFAULT '',
    theme_id TEXT NOT NULL DEFAULT 'dark-premium',
    bg_color TEXT NOT NULL DEFAULT '#0B0F1E',
    emoji TEXT NOT NULL DEFAULT '\u{1F4AC}',
    announcement TEXT NOT NULL DEFAULT '',
    created_by TEXT NOT NULL,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
  );

  CREATE TABLE IF NOT EXISTS group_members (
    group_id TEXT NOT NULL,
    user_id TEXT NOT NULL,
    role TEXT NOT NULL DEFAULT 'member',
    joined_at INTEGER NOT NULL,
    PRIMARY KEY (group_id, user_id),
    FOREIGN KEY (group_id) REFERENCES groups(id) ON DELETE CASCADE,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS group_messages (
    id TEXT PRIMARY KEY,
    group_id TEXT NOT NULL,
    sender_id TEXT NOT NULL,
    text TEXT NOT NULL DEFAULT '',
    media_url TEXT NOT NULL DEFAULT '',
    media_type TEXT NOT NULL DEFAULT '',
    file_name TEXT NOT NULL DEFAULT '',
    created_at INTEGER NOT NULL,
    FOREIGN KEY (group_id) REFERENCES groups(id) ON DELETE CASCADE,
    FOREIGN KEY (sender_id) REFERENCES users(id) ON DELETE CASCADE
  );

  CREATE INDEX IF NOT EXISTS idx_group_messages_group ON group_messages(group_id, created_at ASC);

  CREATE TABLE IF NOT EXISTS user_memes (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    title TEXT NOT NULL,
    category TEXT NOT NULL DEFAULT 'Trending Memes',
    top_text TEXT NOT NULL DEFAULT '',
    bottom_text TEXT NOT NULL DEFAULT '',
    media_url TEXT NOT NULL DEFAULT '',
    status TEXT NOT NULL DEFAULT 'pending',
    created_at INTEGER NOT NULL,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
  );

  CREATE INDEX IF NOT EXISTS idx_user_memes_status ON user_memes(status, created_at DESC);
`);
try {
  db.exec("UPDATE users SET chat_call_unlocked = 1 WHERE chat_call_unlocked = 0;");
} catch {
}
{
  const defaultUpiId = (process.env.MANUAL_UPI_ID || "sudip0007@ptyes").trim();
  const defaultPayeeName = (process.env.MANUAL_PAYEE_NAME || "Sudip Dutta").trim();
  const legacyFullQrUrl = "/assets/aistudio/Screenshot_2026-11-12-01-02-45-38_49b96b5fbae0d12a18edc4a3afe0dfd9_2edad78a.jpg";
  const legacySquareQrUrl = "/assets/aistudio/paytm_qr_square.jpg";
  const cleanFullQrUrl = "/assets/payments/paytm_qr_full.jpg";
  const defaultQrUrl = "/assets/payments/paytm_qr_square.jpg";
  const defaultInstructions = "Scan this Paytm QR code (or pay to sudip0007@ptyes), enter the exact plan amount, and submit your UTR number + optional screenshot for Owner bank verification.";
  const existingSetting = db.prepare("SELECT id, upi_id, qr_image_url FROM payment_settings WHERE id = 'default'").get();
  if (!existingSetting) {
    db.prepare(
      "INSERT INTO payment_settings (id, upi_id, payee_name, qr_image_url, instructions, updated_at) VALUES (?, ?, ?, ?, ?, ?)"
    ).run("default", defaultUpiId, defaultPayeeName, defaultQrUrl, defaultInstructions, Date.now());
  } else if (!existingSetting.qr_image_url || existingSetting.qr_image_url === "/owner-upi-qr.png" || existingSetting.qr_image_url === legacyFullQrUrl || existingSetting.qr_image_url === legacySquareQrUrl) {
    const nextUrl = existingSetting.qr_image_url === legacyFullQrUrl ? cleanFullQrUrl : defaultQrUrl;
    db.prepare(
      "UPDATE payment_settings SET upi_id = ?, payee_name = ?, qr_image_url = ?, instructions = ?, updated_at = ? WHERE id = 'default'"
    ).run(existingSetting.upi_id || defaultUpiId, defaultPayeeName, nextUrl, defaultInstructions, Date.now());
  }
}
db.exec(`
  CREATE TABLE IF NOT EXISTS support_settings (
    id TEXT PRIMARY KEY,
    whatsapp_url TEXT NOT NULL DEFAULT '',
    instagram_url TEXT NOT NULL DEFAULT '',
    telegram_url TEXT NOT NULL DEFAULT '',
    support_email TEXT NOT NULL DEFAULT 'gtsudip937@gmail.com',
    support_note TEXT NOT NULL DEFAULT 'Reach our official VIBE TRIBE support team on WhatsApp, Instagram, Telegram, or Email.',
    updated_at INTEGER NOT NULL
  );

  CREATE TABLE IF NOT EXISTS email_settings (
    id TEXT PRIMARY KEY,
    gmail_user TEXT NOT NULL DEFAULT '',
    gmail_app_password_enc TEXT NOT NULL DEFAULT '',
    resend_api_key_enc TEXT NOT NULL DEFAULT '',
    resend_from TEXT NOT NULL DEFAULT '',
    brevo_api_key_enc TEXT NOT NULL DEFAULT '',
    brevo_sender_email TEXT NOT NULL DEFAULT '',
    webhook_url TEXT NOT NULL DEFAULT '',
    webhook_secret_enc TEXT NOT NULL DEFAULT '',
    smtp_host TEXT NOT NULL DEFAULT '',
    smtp_port INTEGER NOT NULL DEFAULT 465,
    smtp_user TEXT NOT NULL DEFAULT '',
    smtp_pass_enc TEXT NOT NULL DEFAULT '',
    updated_at INTEGER NOT NULL
  );

  CREATE TABLE IF NOT EXISTS app_internal_keys (
    id TEXT PRIMARY KEY,
    key_hex TEXT NOT NULL,
    created_at INTEGER NOT NULL
  );

  CREATE TABLE IF NOT EXISTS server_settings (
    id TEXT PRIMARY KEY,
    custom_domain TEXT NOT NULL DEFAULT '',
    public_url TEXT NOT NULL DEFAULT '',
    android_package_name TEXT NOT NULL DEFAULT 'com.vibetribe.app',
    android_sha256 TEXT NOT NULL DEFAULT '',
    apk_download_url TEXT NOT NULL DEFAULT '',
    updated_at INTEGER NOT NULL
  );

  CREATE TABLE IF NOT EXISTS push_vapid_keys (
    id TEXT PRIMARY KEY,
    public_key TEXT NOT NULL,
    private_key TEXT NOT NULL,
    created_at INTEGER NOT NULL
  );

  CREATE TABLE IF NOT EXISTS push_subscriptions (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    endpoint TEXT UNIQUE NOT NULL,
    p256dh TEXT NOT NULL,
    auth TEXT NOT NULL,
    user_agent TEXT NOT NULL DEFAULT '',
    updated_at INTEGER NOT NULL,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
  );
`);
for (const alterSql of [
  "ALTER TABLE email_settings ADD COLUMN smtp_host TEXT NOT NULL DEFAULT '';",
  "ALTER TABLE email_settings ADD COLUMN smtp_port INTEGER NOT NULL DEFAULT 465;",
  "ALTER TABLE email_settings ADD COLUMN smtp_user TEXT NOT NULL DEFAULT '';",
  "ALTER TABLE email_settings ADD COLUMN smtp_pass_enc TEXT NOT NULL DEFAULT '';",
  "ALTER TABLE email_settings ADD COLUMN resend_from TEXT NOT NULL DEFAULT '';",
  "ALTER TABLE email_settings ADD COLUMN brevo_api_key_enc TEXT NOT NULL DEFAULT '';",
  "ALTER TABLE email_settings ADD COLUMN brevo_sender_email TEXT NOT NULL DEFAULT '';",
  "ALTER TABLE email_settings ADD COLUMN webhook_url TEXT NOT NULL DEFAULT '';",
  "ALTER TABLE email_settings ADD COLUMN webhook_secret_enc TEXT NOT NULL DEFAULT '';",
  "ALTER TABLE server_settings ADD COLUMN apk_download_url TEXT NOT NULL DEFAULT '';"
]) {
  try {
    db.exec(alterSql);
  } catch {
  }
}
function getServerDeploymentConfig() {
  const row = db.prepare("SELECT * FROM server_settings WHERE id = 'default'").get();
  const envUrl = process.env.PUBLIC_URL && process.env.PUBLIC_URL !== "MY_APP_URL" ? process.env.PUBLIC_URL : process.env.APP_URL && process.env.APP_URL !== "MY_APP_URL" ? process.env.APP_URL : "";
  return {
    customDomain: (row?.custom_domain || process.env.CUSTOM_DOMAIN || "").trim(),
    publicUrl: (row?.public_url || envUrl || "").trim(),
    androidPackageName: (row?.android_package_name || process.env.ANDROID_PACKAGE_NAME || "com.vibetribe.app").trim(),
    androidSha256: (row?.android_sha256 || process.env.ANDROID_SHA256_FINGERPRINTS || "").trim(),
    apkDownloadUrl: (row?.apk_download_url || process.env.APK_DOWNLOAD_URL || "").trim(),
    updatedAt: Number(row?.updated_at || 0)
  };
}
{
  const existingSupport = db.prepare("SELECT id FROM support_settings WHERE id = 'default'").get();
  if (!existingSupport) {
    db.prepare(
      "INSERT INTO support_settings (id, whatsapp_url, instagram_url, telegram_url, support_email, support_note, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)"
    ).run(
      "default",
      "",
      "",
      "",
      process.env.OWNER_EMAIL || "gtsudip937@gmail.com",
      "Need help with your account, stories, or payment verification? Contact support on WhatsApp, Instagram, Telegram, or Email.",
      Date.now()
    );
  }
}
function seedInitialData() {
  const existingCount = db.prepare("SELECT COUNT(*) as c FROM users").get();
  if (existingCount.c > 0) return;
  const now = Date.now();
  const oneDay = 24 * 60 * 60 * 1e3;
  const insertUser = db.prepare(`
    INSERT INTO users (
      id, username, display_name, phone_e164, email, role, bio, interests_json,
      avatar_url, cover_url, profile_frame, profile_theme, name_font, name_effect,
      vip_badge, is_premium, chat_call_unlocked, online_visible, profile_privacy,
      allow_media_save, status, last_active_at, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  const ownerEmail = process.env.OWNER_EMAIL || "gtsudip937@gmail.com";
  insertUser.run(
    "user_owner_sudip",
    "sudip_official",
    "Sudip",
    process.env.OWNER_PHONE || "+919000000001",
    ownerEmail,
    "owner",
    "Founder & Architect of VIBE TRIBE. Building spaces where your world and your people connect.",
    JSON.stringify(["Product Design", "Photography", "Music", "Travel"]),
    "/src/assets/images/vibe_avatar_aarav_1796239142060.jpg",
    "/src/assets/images/vibe_hero_community_1796239141284.jpg",
    "violet-aura",
    "royal-indigo",
    "outfit",
    "subtle-glow",
    "Founder",
    1,
    1,
    1,
    "public",
    1,
    "active",
    now,
    now - 30 * oneDay
  );
  insertUser.run(
    "user_ananya",
    "ananya.sen",
    "Ananya Sen",
    "+919830011223",
    "ananya@vibetribe.app",
    "user",
    "Visual designer in Kolkata & Bengaluru. Golden hour portraits, chai, and analog cinema.",
    JSON.stringify(["Visual Design", "Analog Film", "Indie Music", "Cafes"]),
    "/src/assets/images/vibe_avatar_ananya_1796239142699.jpg",
    "/src/assets/images/vibe_post_studio_1796239142815.jpg",
    "diamond-ring",
    "midnight-violet",
    "playfair",
    "none",
    "VIP",
    1,
    1,
    1,
    "public",
    1,
    "active",
    now - 2 * 60 * 1e3,
    now - 20 * oneDay
  );
  insertUser.run(
    "user_kabir",
    "kabir_frames",
    "Kabir Kapoor",
    "+919820044556",
    "kabir@vibetribe.app",
    "user",
    "35mm street photographer chasing twilight skylines across Mumbai and Delhi.",
    JSON.stringify(["Photography", "Architecture", "Travel", "Cinema"]),
    "/src/assets/images/vibe_avatar_kabir_1796239143498.jpg",
    "/src/assets/images/vibe_post_skyline_1796239143206.jpg",
    "chrome-edge",
    "deep-navy",
    "outfit",
    "none",
    "",
    0,
    1,
    1,
    "public",
    1,
    "active",
    now - 5 * 60 * 1e3,
    now - 18 * oneDay
  );
  insertUser.run(
    "user_aarav",
    "aarav.mehta",
    "Aarav Mehta",
    "+919811122334",
    "aarav@vibetribe.app",
    "user",
    "Creative director & rooftop music curator. Always up for weekend photo walks.",
    JSON.stringify(["Music", "Startups", "Photography", "Coffee"]),
    "/src/assets/images/vibe_avatar_aarav_1796239142060.jpg",
    "/src/assets/images/vibe_hero_community_1796239141284.jpg",
    "none",
    "midnight-violet",
    "jakarta",
    "none",
    "",
    0,
    1,
    1,
    "public",
    1,
    "active",
    now - 12 * 60 * 1e3,
    now - 15 * oneDay
  );
  insertUser.run(
    "user_meera",
    "meera_nair",
    "Meera Nair",
    "+919845099887",
    "meera@vibetribe.app",
    "user",
    "Illustration, matcha, and rainy evenings in Kochi.",
    JSON.stringify(["Art", "Illustration", "Books", "Travel"]),
    "",
    "/src/assets/images/vibe_post_studio_1796239142815.jpg",
    "none",
    "midnight-violet",
    "jakarta",
    "none",
    "",
    0,
    0,
    0,
    "public",
    1,
    "active",
    now - 3 * 60 * 60 * 1e3,
    now - 10 * oneDay
  );
  insertUser.run(
    "user_rohan",
    "rohan.verma",
    "Rohan Verma",
    "+919765432109",
    "rohan@vibetribe.app",
    "user",
    "Filmmaker & colorist testing Vintage Film & Cinematic presets.",
    JSON.stringify(["Filmmaking", "Color Grading", "Tech", "Gaming"]),
    "",
    "/src/assets/images/vibe_post_skyline_1796239143206.jpg",
    "violet-aura",
    "deep-navy",
    "outfit",
    "none",
    "VIP",
    1,
    1,
    1,
    "public",
    1,
    "active",
    now - 25 * 60 * 1e3,
    now - 7 * oneDay
  );
  const insertPost = db.prepare(`
    INSERT INTO posts (id, user_id, caption, media_url, media_type, filter_name, likes_count, comments_count, is_trending, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  insertPost.run(
    "post_1",
    "user_ananya",
    "Morning light on the studio desk before edits begin. Shot with Korean Aesthetic preset.",
    "/src/assets/images/vibe_post_studio_1796239142815.jpg",
    "image",
    "Korean Aesthetic",
    142,
    18,
    1,
    now - 2 * 60 * 60 * 1e3
  );
  insertPost.run(
    "post_2",
    "user_kabir",
    "Twilight glass terrace overlooking the city pulse. Cinematic grade at 80% intensity.",
    "/src/assets/images/vibe_post_skyline_1796239143206.jpg",
    "image",
    "Cinematic",
    218,
    31,
    1,
    now - 5 * 60 * 60 * 1e3
  );
  insertPost.run(
    "post_3",
    "user_aarav",
    "Weekend rooftop session with the tribe \u2014 golden hour conversations that turned into midnight plans.",
    "/src/assets/images/vibe_hero_community_1796239141284.jpg",
    "image",
    "Golden Hour",
    189,
    24,
    1,
    now - 9 * 60 * 60 * 1e3
  );
  const insertStory = db.prepare(`
    INSERT INTO stories (id, user_id, media_url, media_type, caption, privacy, allowed_ids_json, allow_save, expires_at, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  insertStory.run(
    "story_1",
    "user_ananya",
    "/src/assets/images/vibe_post_studio_1796239142815.jpg",
    "image",
    "Sketchbook + iced matcha morning",
    "everyone",
    "[]",
    1,
    now + 22 * 60 * 60 * 1e3,
    now - 2 * 60 * 60 * 1e3
  );
  insertStory.run(
    "story_2",
    "user_kabir",
    "/src/assets/images/vibe_post_skyline_1796239143206.jpg",
    "image",
    "Blue hour from the 34th floor",
    "everyone",
    "[]",
    1,
    now + 20 * 60 * 60 * 1e3,
    now - 4 * 60 * 60 * 1e3
  );
  insertStory.run(
    "story_3",
    "user_aarav",
    "/src/assets/images/vibe_hero_community_1796239141284.jpg",
    "image",
    "Rooftop acoustic night",
    "everyone",
    "[]",
    1,
    now + 18 * 60 * 60 * 1e3,
    now - 6 * 60 * 60 * 1e3
  );
  const insertCommunity = db.prepare(`
    INSERT INTO communities (id, name, category, description, member_count, accent, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `);
  insertCommunity.run("comm_photo", "35mm & Mobile Lenses", "Photography", "Daily photo walks, film grading tips, and raw camera presets.", 1840, "#8B5CF6", now - 14 * oneDay);
  insertCommunity.run("comm_design", "Creators & Visual Studio", "Design", "Typography, minimal interfaces, and illustration feedback.", 1290, "#EC4899", now - 12 * oneDay);
  insertCommunity.run("comm_music", "Late Night Lo-Fi & Indie", "Music", "Discover independent artists, playlists, and acoustic sessions.", 2410, "#6366F1", now - 10 * oneDay);
  insertCommunity.run("comm_travel", "City Skylines & Hidden Cafes", "Lifestyle", "Curated rooftop spots, coffee corners, and weekend escapes.", 1620, "#A855F7", now - 8 * oneDay);
  const insertPremium = db.prepare(`
    INSERT INTO premium_items (id, category, name, description, price_inr, preview_token, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `);
  const catalogItems = [
    ["prem_filters", "Filters", "220+ Signature & Category Filters", "All 15 free + 205 curated presets across 20 aesthetic, film, neon, and portrait categories.", 19, "filter-pack"],
    ["prem_frames", "DP Frames", "Animated Violet & Diamond DP Frames", "Luminous animated rings and chrome borders for your profile picture.", 19, "violet-aura"],
    ["prem_badges", "VIP Badges", "Verified-Style Blue & Creator Badges", "Distinguished badge displayed next to your name in Feed, Chats, Groups, Reels & Explore.", 19, "vip-crown"],
    ["prem_fonts", "Name Styles", "500+ Stylish Nicknames & Unicode Fonts", "Editorial fonts, Hindi & gaming nickname presets, and subtle violet-rose glow name styling.", 19, "neon-name"],
    ["prem_themes", "Profile Themes", "30 Group & Profile Luxury Themes", "Exclusive animated profile backdrops and 30 shared group conversation themes.", 19, "royal-indigo"],
    ["prem_stickers", "Stickers & Avatars", "500+ GIFs, 300+ Memes & 100+ Emojis", "Huge library of GIFs, reaction memes, animated stickers, and 3D emojis.", 19, "sticker-pack"],
    ["prem_ai", "AI Photo Effects", "22 Trending Studio Effects & AI Grading", "Vintage VHS, RGB split, Glitch, Aurora Glow, and AI smart color grading.", 19, "ai-grade"]
  ];
  for (const [id, cat, name, desc, price, token] of catalogItems) {
    insertPremium.run(id, cat, name, desc, price, token, now);
  }
  db.prepare("INSERT OR IGNORE INTO follows (follower_id, following_id, created_at) VALUES (?, ?, ?)").run("user_ananya", "user_kabir", now - oneDay);
  db.prepare("INSERT OR IGNORE INTO follows (follower_id, following_id, created_at) VALUES (?, ?, ?)").run("user_kabir", "user_ananya", now - oneDay);
  db.prepare("INSERT OR IGNORE INTO friendships (id, requester_id, addressee_id, status, created_at) VALUES (?, ?, ?, ?, ?)").run(
    crypto.randomUUID(),
    "user_ananya",
    "user_kabir",
    "accepted",
    now - 2 * oneDay
  );
}
seedInitialData();
{
  const now = Date.now();
  const hasPost1 = db.prepare("SELECT id FROM posts WHERE id = 'post_1'").get();
  const hasReel = db.prepare("SELECT id FROM posts WHERE is_reel = 1 LIMIT 1").get();
  if (!hasReel) {
    const ownerExists = db.prepare("SELECT id FROM users WHERE id = 'user_kabir'").get() ? "user_kabir" : db.prepare("SELECT id FROM users LIMIT 1").get()?.id;
    if (ownerExists) {
      db.prepare(
        `INSERT OR IGNORE INTO posts (id, user_id, caption, media_url, media_type, filter_name, likes_count, comments_count, shares_count, is_reel, is_trending, created_at)
         VALUES (?, ?, ?, ?, 'image', 'Cinematic', 96, 2, 14, 1, 1, ?)`
      ).run(
        "post_reel_starter",
        ownerExists,
        "Late evening Mumbai skyline transition \xB7 Tap Upload Reel to drop your own video or photo reel!",
        "/src/assets/images/vibe_post_skyline_1796239143206.jpg",
        now - 90 * 60 * 1e3
      );
    }
  }
  const commentCount = db.prepare("SELECT COUNT(*) as c FROM post_comments").get().c;
  if (commentCount === 0 && hasPost1) {
    const seedComments = [
      ["cmt_seed_1", "post_1", "user_owner_sudip", "Clean Korean Aesthetic tones \u2014 love this workspace vibe!", 1, now - 85 * 60 * 1e3],
      ["cmt_seed_2", "post_1", "user_kabir", "Warm morning window light always hits different.", 0, now - 60 * 60 * 1e3],
      ["cmt_seed_3", "post_2", "user_ananya", "That dusk color grade looks straight out of cinema.", 1, now - 4 * 60 * 60 * 1e3],
      ["cmt_seed_4", "post_3", "user_rohan", "Count me in for the next acoustic rooftop jam!", 0, now - 7 * 60 * 60 * 1e3],
      ["cmt_seed_5", "post_reel_starter", "user_ananya", "Smooth framing on this skyline reel!", 1, now - 40 * 60 * 1e3],
      ["cmt_seed_6", "post_reel_starter", "user_aarav", "Dropping my weekend travel reel next.", 0, now - 25 * 60 * 1e3]
    ];
    for (const [cid, pid, uid, txt, pinned, ts] of seedComments) {
      const userOk = db.prepare("SELECT 1 FROM users WHERE id = ?").get(uid);
      const postOk = db.prepare("SELECT 1 FROM posts WHERE id = ?").get(pid);
      if (userOk && postOk) {
        db.prepare(
          "INSERT OR IGNORE INTO post_comments (id, post_id, user_id, text, is_pinned, created_at) VALUES (?, ?, ?, ?, ?, ?)"
        ).run(cid, pid, uid, txt, pinned, ts);
      }
    }
    db.exec(`
      UPDATE posts
      SET comments_count = (SELECT COUNT(*) FROM post_comments c WHERE c.post_id = posts.id)
      WHERE id IN ('post_1', 'post_2', 'post_3', 'post_reel_starter');
    `);
  }
  const subCount = db.prepare("SELECT COUNT(*) as c FROM user_subscriptions").get().c;
  if (subCount === 0) {
    const premUsers = db.prepare("SELECT id, role FROM users WHERE is_premium = 1").all();
    for (const pu of premUsers) {
      const planId = pu.role === "owner" ? "yearly" : "monthly";
      const planName = pu.role === "owner" ? "Yearly" : "Monthly";
      const priceInr = pu.role === "owner" ? 399 : 49;
      const days = pu.role === "owner" ? 365 : 30;
      const exp = now + days * 24 * 60 * 60 * 1e3;
      db.prepare(
        "UPDATE users SET premium_plan_id = ?, premium_started_at = ?, premium_expires_at = ? WHERE id = ?"
      ).run(planId, now, exp, pu.id);
      db.prepare(
        `INSERT INTO user_subscriptions (
           id, user_id, plan_id, plan_name, price_inr, duration_days, status,
           started_at, expires_at, renewed_count, order_id, payment_id, created_at, updated_at
         ) VALUES (?, ?, ?, ?, ?, ?, 'active', ?, ?, 0, ?, ?, ?, ?)`
      ).run(
        `sub_seed_${pu.id}`,
        pu.id,
        planId,
        planName,
        priceInr,
        days,
        now,
        exp,
        `seed_${pu.id}`,
        "verified_seed",
        now,
        now
      );
    }
  }
  const grpCount = db.prepare("SELECT COUNT(*) as c FROM groups").get().c;
  if (grpCount === 0) {
    const ownerRow = db.prepare("SELECT id FROM users WHERE role = 'owner' LIMIT 1").get();
    const anyUser = db.prepare("SELECT id FROM users ORDER BY created_at ASC LIMIT 1").get()?.id;
    const creator = ownerRow?.id || anyUser;
    if (creator) {
      db.prepare(
        `INSERT OR IGNORE INTO groups (id, name, description, theme_id, bg_color, emoji, announcement, created_by, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).run(
        "grp_vibe_lounge",
        "VIBE TRIBE Lounge",
        "Official tribe hangout \xB7 drop GIFs, memes, songs & daily moments.",
        "neon-purple",
        "#1E1038",
        "\u{1F49C}",
        "Welcome to VIBE TRIBE Lounge! Tap Theme Studio to preview 30+ group themes.",
        creator,
        now - 3600 * 1e3,
        now - 3600 * 1e3
      );
      db.prepare(
        `INSERT OR IGNORE INTO groups (id, name, description, theme_id, bg_color, emoji, announcement, created_by, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).run(
        "grp_creators_club",
        "Creators & Photography Club",
        "Reels edits, 35mm film filters, templates & creative collaborations.",
        "creator-edition",
        "#1A0F2E",
        "\u{1F3AC}",
        "Share your latest edits with 220+ Studio Filters & 22 Trending Effects!",
        creator,
        now - 1800 * 1e3,
        now - 1800 * 1e3
      );
      const usersToJoin = db.prepare("SELECT id, role FROM users LIMIT 6").all();
      for (const u of usersToJoin) {
        const memberRole = u.id === creator ? "admin" : "member";
        db.prepare("INSERT OR IGNORE INTO group_members (group_id, user_id, role, joined_at) VALUES (?, ?, ?, ?)").run(
          "grp_vibe_lounge",
          u.id,
          memberRole,
          now
        );
        db.prepare("INSERT OR IGNORE INTO group_members (group_id, user_id, role, joined_at) VALUES (?, ?, ?, ?)").run(
          "grp_creators_club",
          u.id,
          memberRole,
          now
        );
      }
      db.prepare(
        "INSERT OR IGNORE INTO group_messages (id, group_id, sender_id, text, created_at) VALUES (?, ?, ?, ?, ?)"
      ).run(
        "gmsg_seed_1",
        "grp_vibe_lounge",
        creator,
        "Welcome to the new VIBE TRIBE Group Chat! Try out GIFs, Memes, 3D Emojis, and 30+ live themes.",
        now - 1200 * 1e3
      );
    }
  }
}
if (initialPersistenceStatus.mode === "postgresql-cloud" && initialPersistenceStatus.connected && !initialPersistenceStatus.lastRestoredAt) {
  triggerRemoteDbSync(1200);
}

// server/ws.ts
import { WebSocketServer, WebSocket } from "ws";
import crypto4 from "node:crypto";

// server/authUtils.ts
import crypto2 from "node:crypto";
import fs3 from "node:fs";
import path3 from "node:path";

// src/lib/session.ts
var SESSION_COOKIE_NAME = "vt_session";
var SESSION_TTL_MS = 365 * 24 * 60 * 60 * 1e3;
var SESSION_RENEW_THRESHOLD_MS = 330 * 24 * 60 * 60 * 1e3;
function computeSessionExpiry(nowMs = Date.now()) {
  return nowMs + SESSION_TTL_MS;
}
function shouldExtendSession(expiresAtMs, nowMs = Date.now()) {
  const remaining = expiresAtMs - nowMs;
  if (remaining <= 0) return false;
  return remaining < SESSION_RENEW_THRESHOLD_MS;
}
function parseCookieValue(cookieHeader, name) {
  if (!cookieHeader || !name) return void 0;
  const parts = cookieHeader.split(";");
  for (const part of parts) {
    const eqIdx = part.indexOf("=");
    if (eqIdx <= 0) continue;
    const k = part.slice(0, eqIdx).trim();
    if (k !== name) continue;
    const rawVal = part.slice(eqIdx + 1).trim();
    if (!rawVal) return void 0;
    try {
      return decodeURIComponent(rawVal);
    } catch {
      return rawVal;
    }
  }
  return void 0;
}
function buildSessionCookieHeader(params) {
  const encoded = encodeURIComponent(params.value);
  const maxAge = Math.max(0, Math.floor(params.maxAgeSec));
  const expires = new Date(maxAge === 0 ? 0 : Date.now() + maxAge * 1e3).toUTCString();
  const base = `${SESSION_COOKIE_NAME}=${encoded}; Path=/; Max-Age=${maxAge}; Expires=${expires}; HttpOnly`;
  if (params.isSecureContext) {
    return `${base}; SameSite=None; Secure; Partitioned`;
  }
  return `${base}; SameSite=Lax`;
}

// server/authUtils.ts
var RUNTIME_FALLBACK_KEY = crypto2.randomBytes(32);
function readFileKeyHex() {
  const keyPath = path3.resolve(process.cwd(), "data", ".app-secret.key");
  try {
    if (fs3.existsSync(keyPath)) {
      const existing = fs3.readFileSync(keyPath, "utf8").trim();
      if (/^[a-f0-9]{64}$/i.test(existing)) {
        return existing;
      }
    }
  } catch {
  }
  return null;
}
function writeFileKeyHex(hex) {
  const keyPath = path3.resolve(process.cwd(), "data", ".app-secret.key");
  try {
    fs3.writeFileSync(keyPath, hex, { mode: 384 });
  } catch {
  }
}
function getPersistentMasterKeyHex() {
  try {
    const row = db.prepare("SELECT key_hex FROM app_internal_keys WHERE id = 'master'").get();
    if (row && /^[a-f0-9]{64}$/i.test(row.key_hex)) {
      if (!readFileKeyHex()) writeFileKeyHex(row.key_hex);
      return row.key_hex;
    }
  } catch {
  }
  const fileHex = readFileKeyHex();
  if (fileHex) {
    try {
      db.prepare(
        "INSERT OR IGNORE INTO app_internal_keys (id, key_hex, created_at) VALUES ('master', ?, ?)"
      ).run(fileHex, Date.now());
    } catch {
    }
    return fileHex;
  }
  const generatedHex = crypto2.randomBytes(32).toString("hex");
  writeFileKeyHex(generatedHex);
  try {
    db.prepare(
      "INSERT OR IGNORE INTO app_internal_keys (id, key_hex, created_at) VALUES ('master', ?, ?)"
    ).run(generatedHex, Date.now());
    triggerRemoteDbSync(150);
  } catch {
  }
  return generatedHex;
}
function getSessionSecret() {
  return process.env.SESSION_SECRET?.trim() || getPersistentMasterKeyHex();
}
function getEncryptionCandidateKeys() {
  const keys = [];
  const envKey = process.env.SESSION_SECRET?.trim();
  if (envKey) {
    keys.push(crypto2.createHash("sha256").update(envKey).digest());
  }
  const masterHex = getPersistentMasterKeyHex();
  if (/^[a-f0-9]{64}$/i.test(masterHex)) {
    keys.push(Buffer.from(masterHex, "hex"));
  }
  const fileHex = readFileKeyHex();
  if (fileHex && fileHex !== masterHex) {
    keys.push(Buffer.from(fileHex, "hex"));
  }
  keys.push(RUNTIME_FALLBACK_KEY);
  return keys;
}
function getEncryptionKeyBuffer() {
  const masterHex = getPersistentMasterKeyHex();
  if (/^[a-f0-9]{64}$/i.test(masterHex)) {
    return Buffer.from(masterHex, "hex");
  }
  return getEncryptionCandidateKeys()[0];
}
function encryptSecret(plain) {
  if (!plain) return "";
  const key = getEncryptionKeyBuffer();
  const iv = crypto2.randomBytes(12);
  const cipher = crypto2.createCipheriv("aes-256-gcm", key, iv);
  const encrypted = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${iv.toString("hex")}:${tag.toString("hex")}:${encrypted.toString("hex")}`;
}
function decryptSecret(payload) {
  if (!payload) return "";
  const parts = payload.split(":");
  if (parts.length !== 3) return "";
  const [ivHex, tagHex, dataHex] = parts;
  const iv = Buffer.from(ivHex, "hex");
  const tag = Buffer.from(tagHex, "hex");
  const data = Buffer.from(dataHex, "hex");
  for (const key of getEncryptionCandidateKeys()) {
    try {
      const decipher = crypto2.createDecipheriv("aes-256-gcm", key, iv);
      decipher.setAuthTag(tag);
      return Buffer.concat([decipher.update(data), decipher.final()]).toString("utf8");
    } catch {
    }
  }
  return "";
}
function hashPassword(password) {
  const salt = crypto2.randomBytes(16).toString("hex");
  const derived = crypto2.scryptSync(password, salt, 64).toString("hex");
  return `${salt}:${derived}`;
}
function verifyPassword(password, stored) {
  const [salt, expectedHex] = stored.split(":");
  if (!salt || !expectedHex) return false;
  const actualBuf = crypto2.scryptSync(password, salt, 64);
  const expectedBuf = Buffer.from(expectedHex, "hex");
  if (actualBuf.length !== expectedBuf.length) return false;
  return crypto2.timingSafeEqual(actualBuf, expectedBuf);
}
function hashToken(rawToken) {
  return crypto2.createHmac("sha256", getSessionSecret()).update(rawToken).digest("hex");
}
function createSession(userId) {
  const rawToken = crypto2.randomBytes(32).toString("hex");
  const tokenHash = hashToken(rawToken);
  const now = Date.now();
  const expiresAt = computeSessionExpiry(now);
  db.prepare(
    "INSERT INTO sessions (token_hash, user_id, expires_at, created_at) VALUES (?, ?, ?, ?)"
  ).run(tokenHash, userId, expiresAt, now);
  triggerRemoteDbSync(150);
  return rawToken;
}
function revokeSession(rawToken) {
  const tokenHash = hashToken(rawToken);
  db.prepare("DELETE FROM sessions WHERE token_hash = ?").run(tokenHash);
  triggerRemoteDbSync(150);
}
function revokeOtherSessions(userId, keepRawToken) {
  if (keepRawToken) {
    const keepHash = hashToken(keepRawToken);
    db.prepare("DELETE FROM sessions WHERE user_id = ? AND token_hash != ?").run(userId, keepHash);
  } else {
    db.prepare("DELETE FROM sessions WHERE user_id = ?").run(userId);
  }
  triggerRemoteDbSync(150);
}
function isSecureCookieContext(req) {
  const proto = String(req.headers["x-forwarded-proto"] || req.protocol || "").toLowerCase();
  return Boolean(req.secure || proto.includes("https"));
}
function setSessionCookie(req, res, rawToken) {
  res.append(
    "Set-Cookie",
    buildSessionCookieHeader({
      value: rawToken,
      maxAgeSec: Math.floor(SESSION_TTL_MS / 1e3),
      isSecureContext: isSecureCookieContext(req)
    })
  );
}
function clearSessionCookie(req, res) {
  res.append(
    "Set-Cookie",
    buildSessionCookieHeader({
      value: "",
      maxAgeSec: 0,
      isSecureContext: isSecureCookieContext(req)
    })
  );
}
function getActiveSessionCount(userId) {
  return db.prepare("SELECT COUNT(*) as c FROM sessions WHERE user_id = ? AND expires_at > ?").get(userId, Date.now()).c;
}
function recordSecurityEvent(userId, eventType, ip, details) {
  try {
    const maskedIp = ip ? ip.split(".").slice(0, 2).join(".") + ".x.x" : "unknown";
    db.prepare(
      "INSERT INTO security_logs (id, user_id, event_type, ip_hint, details, created_at) VALUES (?, ?, ?, ?, ?, ?)"
    ).run(`sec_${crypto2.randomUUID()}`, userId, eventType, maskedIp, details, Date.now());
  } catch {
  }
}
var PLAN_NAME_MAP = {
  weekly: "Weekly",
  monthly: "Monthly",
  quarterly: "3 Months",
  half_yearly: "6 Months",
  yearly: "Yearly"
};
function syncExpiredSubscriptions(userId) {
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
  }
}
function getUserByToken(rawToken) {
  if (!rawToken) return null;
  const tokenHash = hashToken(rawToken);
  const now = Date.now();
  let row = db.prepare(
    `SELECT u.*, s.expires_at AS session_expires_at FROM sessions s
       JOIN users u ON u.id = s.user_id
       WHERE s.token_hash = ? AND s.expires_at > ?`
  ).get(tokenHash, now);
  if (!row) return null;
  const sessionExpiresAt = Number(row.session_expires_at || 0);
  if (row.is_premium && row.premium_expires_at && row.premium_expires_at <= now) {
    syncExpiredSubscriptions(row.id);
    row = db.prepare("SELECT * FROM users WHERE id = ?").get(row.id);
    if (!row) return null;
  }
  if (row.status === "banned") return null;
  if (row.status === "temp_blocked" && row.suspended_until && row.suspended_until > now) {
    return null;
  }
  if (sessionExpiresAt && shouldExtendSession(sessionExpiresAt, now)) {
    try {
      db.prepare("UPDATE sessions SET expires_at = ? WHERE token_hash = ?").run(
        computeSessionExpiry(now),
        tokenHash
      );
      triggerRemoteDbSync(500);
    } catch {
    }
  }
  return row;
}
function extractBearerToken(req) {
  const auth = req.headers.authorization;
  if (auth && auth.startsWith("Bearer ")) {
    const bearer = auth.slice(7).trim();
    if (bearer && bearer !== "null" && bearer !== "undefined") {
      return bearer;
    }
  }
  const queryToken = req.query.token;
  if (typeof queryToken === "string" && queryToken.length > 10) {
    return queryToken;
  }
  const cookieToken = parseCookieValue(req.headers.cookie, SESSION_COOKIE_NAME);
  if (cookieToken && cookieToken.length > 10) {
    return cookieToken;
  }
  return void 0;
}
function optionalAuth(req, _res, next) {
  const token = extractBearerToken(req);
  const user = getUserByToken(token);
  if (user) {
    req.user = user;
    db.prepare("UPDATE users SET last_active_at = ? WHERE id = ?").run(Date.now(), user.id);
  }
  next();
}
function requireAuth(req, res, next) {
  const token = extractBearerToken(req);
  const user = getUserByToken(token);
  if (!user) {
    res.status(401).json({ error: "Authentication required. Please sign in." });
    return;
  }
  if (user.status === "suspended") {
    res.status(403).json({ error: "Your account is currently suspended." });
    return;
  }
  req.user = user;
  db.prepare("UPDATE users SET last_active_at = ? WHERE id = ?").run(Date.now(), user.id);
  next();
}
function requireOwner(req, res, next) {
  const token = extractBearerToken(req);
  const user = getUserByToken(token);
  if (!user || user.role !== "owner") {
    res.status(403).json({ error: "Owner permissions required." });
    return;
  }
  req.user = user;
  next();
}
function checkRateLimit(rateKey, maxRequests, windowMs) {
  const now = Date.now();
  const row = db.prepare("SELECT count, window_start FROM otp_rate_limits WHERE rate_key = ?").get(rateKey);
  if (!row || now - row.window_start > windowMs) {
    db.prepare(
      "INSERT OR REPLACE INTO otp_rate_limits (rate_key, count, window_start) VALUES (?, 1, ?)"
    ).run(rateKey, now);
    return true;
  }
  if (row.count >= maxRequests) {
    return false;
  }
  db.prepare("UPDATE otp_rate_limits SET count = count + 1 WHERE rate_key = ?").run(rateKey);
  return true;
}
function sanitizeUserPublic(u, includeOwnPrivate = false) {
  const followerCount = db.prepare("SELECT COUNT(*) as c FROM follows WHERE following_id = ?").get(u.id).c;
  const followingCount = db.prepare("SELECT COUNT(*) as c FROM follows WHERE follower_id = ?").get(u.id).c;
  return {
    id: u.id,
    username: u.username,
    displayName: u.display_name,
    phoneMasked: includeOwnPrivate && u.phone_e164 ? `${u.phone_e164.slice(0, 3)}\u2022\u2022\u2022\u2022${u.phone_e164.slice(-3)}` : null,
    ...includeOwnPrivate ? {
      phoneE164: u.phone_e164,
      email: u.email,
      usernameChangedAt: u.username_changed_at || 0
    } : {},
    role: u.role,
    bio: u.bio,
    bioLinks: (() => {
      try {
        const parsed = JSON.parse(u.bio_links_json || "[]");
        return Array.isArray(parsed) ? parsed.slice(0, 2) : [];
      } catch {
        return [];
      }
    })(),
    interests: JSON.parse(u.interests_json || "[]"),
    avatarUrl: u.avatar_url,
    coverUrl: u.cover_url,
    profileFrame: u.profile_frame,
    profileTheme: u.profile_theme,
    nameFont: u.name_font,
    nameEffect: u.name_effect,
    customNickname: u.custom_nickname || "",
    profileBackground: u.profile_background || "",
    vipBadge: u.vip_badge,
    language: u.language,
    isPremium: Boolean(u.is_premium && (!u.premium_expires_at || u.premium_expires_at > Date.now())),
    premiumPlanId: u.premium_plan_id || "",
    premiumPlanName: u.premium_plan_id ? PLAN_NAME_MAP[u.premium_plan_id] || u.premium_plan_id : "",
    ...includeOwnPrivate ? {
      premiumStartedAt: u.premium_started_at ?? null,
      premiumExpiresAt: u.premium_expires_at ?? null
    } : {},
    chatCallUnlocked: true,
    onlineVisible: Boolean(u.online_visible),
    profilePrivacy: u.profile_privacy,
    allowMediaSave: Boolean(u.allow_media_save),
    status: u.status,
    lastActiveAt: u.last_active_at,
    followersCount: followerCount,
    followingCount,
    createdAt: u.created_at
  };
}

// server/routes/push.ts
import { Router } from "express";
import crypto3 from "node:crypto";
import { createRequire } from "node:module";
var require2 = createRequire(import.meta.url);
var webpush = require2("web-push");
var pushRouter = Router();
var cachedVapidKeys = null;
function getOrCreateVapidKeys() {
  const envPublic = process.env.VAPID_PUBLIC_KEY?.trim();
  const envPrivate = process.env.VAPID_PRIVATE_KEY?.trim();
  if (envPublic && envPrivate) {
    return { publicKey: envPublic, privateKey: envPrivate };
  }
  if (cachedVapidKeys) return cachedVapidKeys;
  const row = db.prepare("SELECT public_key, private_key FROM push_vapid_keys WHERE id = 'default'").get();
  if (row?.public_key && row?.private_key) {
    cachedVapidKeys = { publicKey: row.public_key, privateKey: row.private_key };
    return cachedVapidKeys;
  }
  const generated = webpush.generateVAPIDKeys();
  db.prepare(
    "INSERT OR REPLACE INTO push_vapid_keys (id, public_key, private_key, created_at) VALUES (?, ?, ?, ?)"
  ).run("default", generated.publicKey, generated.privateKey, Date.now());
  try {
    db.exec("PRAGMA wal_checkpoint(TRUNCATE);");
  } catch {
  }
  triggerRemoteDbSync(200);
  cachedVapidKeys = generated;
  return generated;
}
function getConfiguredWebPush() {
  const keys = getOrCreateVapidKeys();
  const ownerEmail = process.env.OWNER_EMAIL || "gtsudip937@gmail.com";
  webpush.setVapidDetails(`mailto:${ownerEmail}`, keys.publicKey, keys.privateKey);
  return { webpush, keys };
}
async function sendWebPushToUser(userId, payload) {
  try {
    const subs = db.prepare("SELECT id, endpoint, p256dh, auth FROM push_subscriptions WHERE user_id = ?").all(userId);
    if (subs.length === 0) return;
    const { webpush: wp } = getConfiguredWebPush();
    const jsonPayload = JSON.stringify(payload);
    await Promise.allSettled(
      subs.map(async (sub) => {
        try {
          await wp.sendNotification(
            {
              endpoint: sub.endpoint,
              keys: {
                p256dh: sub.p256dh,
                auth: sub.auth
              }
            },
            jsonPayload,
            {
              TTL: payload.isCall ? 60 : 86400,
              urgency: payload.isCall || payload.category === "message" ? "high" : "normal"
            }
          );
        } catch (err) {
          const statusCode = typeof err === "object" && err !== null && "statusCode" in err ? Number(err.statusCode) : 0;
          if (statusCode === 404 || statusCode === 410) {
            db.prepare("DELETE FROM push_subscriptions WHERE id = ?").run(sub.id);
          }
        }
      })
    );
  } catch {
  }
}
pushRouter.get("/vapid-key", (_req, res) => {
  const keys = getOrCreateVapidKeys();
  res.setHeader("Cache-Control", "no-store");
  res.json({ publicKey: keys.publicKey });
});
pushRouter.post("/subscribe", requireAuth, (req, res) => {
  const { endpoint, keys } = req.body;
  if (!endpoint || typeof endpoint !== "string" || !endpoint.startsWith("https://") || !keys?.p256dh || !keys?.auth) {
    res.status(400).json({ error: "Valid HTTPS push subscription endpoint and keys are required." });
    return;
  }
  const ua = String(req.headers["user-agent"] || "").slice(0, 240);
  const now = Date.now();
  db.prepare(
    `INSERT INTO push_subscriptions (id, user_id, endpoint, p256dh, auth, user_agent, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(endpoint) DO UPDATE SET
       user_id = excluded.user_id,
       p256dh = excluded.p256dh,
       auth = excluded.auth,
       user_agent = excluded.user_agent,
       updated_at = excluded.updated_at`
  ).run(`push_${crypto3.randomUUID()}`, req.user.id, endpoint, keys.p256dh, keys.auth, ua, now);
  triggerRemoteDbSync(250);
  res.json({ ok: true });
});
pushRouter.post("/unsubscribe", requireAuth, (req, res) => {
  const { endpoint } = req.body;
  if (endpoint) {
    db.prepare("DELETE FROM push_subscriptions WHERE user_id = ? AND endpoint = ?").run(
      req.user.id,
      endpoint
    );
  } else {
    db.prepare("DELETE FROM push_subscriptions WHERE user_id = ?").run(req.user.id);
  }
  triggerRemoteDbSync(250);
  res.json({ ok: true });
});

// server/ws.ts
var clientsByUser = /* @__PURE__ */ new Map();
function isUserOnline(userId) {
  const userRow = db.prepare("SELECT online_visible, last_active_at FROM users WHERE id = ?").get(userId);
  if (!userRow || !userRow.online_visible) return false;
  const sockets = clientsByUser.get(userId);
  if (sockets && sockets.size > 0) return true;
  return Date.now() - userRow.last_active_at < 2 * 60 * 1e3;
}
function sendToUser(userId, event, payload) {
  const sockets = clientsByUser.get(userId);
  if (!sockets) return;
  const message = JSON.stringify({ event, payload });
  for (const ws of sockets) {
    if (ws.readyState === WebSocket.OPEN) {
      ws.send(message);
    }
  }
}
function broadcastAll(event, payload) {
  const message = JSON.stringify({ event, payload });
  for (const sockets of clientsByUser.values()) {
    for (const ws of sockets) {
      if (ws.readyState === WebSocket.OPEN) {
        ws.send(message);
      }
    }
  }
}
function sendToGroupMembers(groupId, event, payload) {
  const rows = db.prepare("SELECT user_id FROM group_members WHERE group_id = ?").all(groupId);
  for (const row of rows) {
    sendToUser(row.user_id, event, payload);
  }
}
function buildNotificationDeepLink(type, meta) {
  if (meta.groupId) {
    return `/?view=chats&group=${encodeURIComponent(String(meta.groupId))}`;
  }
  if (meta.peerId || type === "message" || type === "call" || type === "group") {
    const peer = meta.peerId ? `&peer=${encodeURIComponent(String(meta.peerId))}` : "";
    return `/?view=chats${peer}`;
  }
  if (meta.postId) {
    const view = meta.isReel ? "reels" : "home";
    return `/?view=${view}&post=${encodeURIComponent(String(meta.postId))}`;
  }
  if (meta.storyId) {
    return `/?view=home&story=${encodeURIComponent(String(meta.storyId))}`;
  }
  if (meta.userId) {
    return `/?view=explore&user=${encodeURIComponent(String(meta.userId))}`;
  }
  return "/";
}
function createNotification(userId, actorId, type, title, body, meta) {
  const id = `notif_${crypto4.randomUUID()}`;
  const now = Date.now();
  const safeMeta = meta || {};
  db.prepare(
    "INSERT INTO notifications (id, user_id, actor_id, type, title, body, is_read, meta_json, created_at) VALUES (?, ?, ?, ?, ?, ?, 0, ?, ?)"
  ).run(id, userId, actorId, type, title, body, JSON.stringify(safeMeta), now);
  triggerRemoteDbSync();
  let actor = null;
  if (actorId) {
    const row = db.prepare(
      "SELECT id, username, display_name, avatar_url, is_premium, premium_expires_at FROM users WHERE id = ?"
    ).get(actorId);
    if (row) {
      actor = {
        id: row.id,
        username: row.username,
        displayName: row.display_name,
        avatarUrl: row.avatar_url || "",
        isPremium: Boolean(row.is_premium && (!row.premium_expires_at || row.premium_expires_at > now))
      };
    }
  }
  sendToUser(userId, "notification:new", {
    id,
    userId,
    actorId,
    actor,
    type,
    title,
    body,
    isRead: false,
    meta: safeMeta,
    createdAt: now
  });
  const lowerType = (type || "").toLowerCase();
  const pushCategory = lowerType === "call" ? "call" : lowerType === "message" || lowerType === "group" ? "message" : "social";
  void sendWebPushToUser(userId, {
    id,
    type: lowerType,
    title,
    body,
    category: pushCategory,
    url: buildNotificationDeepLink(lowerType, safeMeta),
    isCall: lowerType === "call"
  });
}
function attachWebSocketServer(httpServer) {
  const wss = new WebSocketServer({ server: httpServer, path: "/ws", maxPayload: 64 * 1024 });
  wss.on("connection", (ws, req) => {
    const url = new URL(req.url || "/ws", "http://localhost");
    const token = url.searchParams.get("token") || parseCookieValue(req.headers.cookie, SESSION_COOKIE_NAME) || void 0;
    const user = getUserByToken(token);
    if (!user) {
      ws.close(4001, "Unauthorized");
      return;
    }
    const userId = user.id;
    let set = clientsByUser.get(userId);
    if (!set) {
      set = /* @__PURE__ */ new Set();
      clientsByUser.set(userId, set);
    }
    set.add(ws);
    db.prepare("UPDATE users SET last_active_at = ? WHERE id = ?").run(Date.now(), userId);
    broadcastAll("presence:update", { userId, online: Boolean(user.online_visible) });
    ws.on("message", (raw) => {
      try {
        const parsed = JSON.parse(raw.toString());
        const event = parsed.event;
        const payload = parsed.payload || {};
        if (event === "chat:typing") {
          const peerId = String(payload.peerId || "");
          const isTyping = Boolean(payload.isTyping);
          if (peerId) {
            const blocked = db.prepare(
              "SELECT 1 FROM blocks WHERE (blocker_id = ? AND blocked_id = ?) OR (blocker_id = ? AND blocked_id = ?)"
            ).get(userId, peerId, peerId, userId);
            if (!blocked) {
              sendToUser(peerId, "chat:typing", { fromUserId: userId, isTyping });
            }
          }
          return;
        }
        if (event === "chat:read") {
          const peerId = String(payload.peerId || "");
          if (peerId) {
            db.prepare(
              "UPDATE messages SET status = 'read' WHERE sender_id = ? AND receiver_id = ? AND status != 'read'"
            ).run(peerId, userId);
            triggerRemoteDbSync();
            sendToUser(peerId, "chat:read", { byUserId: userId });
          }
          return;
        }
        if (event === "call:offer" || event === "call:answer" || event === "call:ice" || event === "call:reject" || event === "call:end") {
          const freshUser = db.prepare("SELECT chat_call_unlocked, display_name, avatar_url FROM users WHERE id = ?").get(userId);
          const peerId = String(payload.peerId || "");
          if (!peerId) return;
          const blocked = db.prepare(
            "SELECT 1 FROM blocks WHERE (blocker_id = ? AND blocked_id = ?) OR (blocker_id = ? AND blocked_id = ?)"
          ).get(userId, peerId, peerId, userId);
          if (blocked) {
            sendToUser(userId, "call:error", { error: "Calling unavailable for blocked users." });
            return;
          }
          if (event === "call:offer") {
            if (!freshUser) return;
            const callId = String(payload.callId || `call_${crypto4.randomUUID()}`);
            const callType = payload.callType === "video" ? "video" : "voice";
            const now = Date.now();
            db.prepare(
              "INSERT OR IGNORE INTO calls (id, caller_id, callee_id, call_type, status, duration_sec, started_at) VALUES (?, ?, ?, ?, 'ringing', 0, ?)"
            ).run(callId, userId, peerId, callType, now);
            createNotification(
              peerId,
              userId,
              "call",
              `Incoming ${callType} call`,
              `${freshUser.display_name} is calling you`,
              { peerId: userId, callType, callId, chatTab: "direct" }
            );
            sendToUser(peerId, "call:offer", {
              callId,
              callType,
              fromUserId: userId,
              fromName: freshUser.display_name,
              fromAvatar: freshUser.avatar_url,
              sdp: payload.sdp
            });
            return;
          }
          if (event === "call:answer") {
            const callId = String(payload.callId || "");
            if (callId) {
              db.prepare("UPDATE calls SET status = 'connected' WHERE id = ?").run(callId);
              triggerRemoteDbSync();
            }
            sendToUser(peerId, "call:answer", {
              callId,
              fromUserId: userId,
              sdp: payload.sdp
            });
            return;
          }
          if (event === "call:ice") {
            sendToUser(peerId, "call:ice", {
              callId: payload.callId,
              fromUserId: userId,
              candidate: payload.candidate
            });
            return;
          }
          if (event === "call:reject") {
            const callId = String(payload.callId || "");
            if (callId) {
              db.prepare("UPDATE calls SET status = 'rejected', ended_at = ? WHERE id = ?").run(
                Date.now(),
                callId
              );
              triggerRemoteDbSync();
            }
            sendToUser(peerId, "call:reject", { callId, fromUserId: userId });
            return;
          }
          if (event === "call:end") {
            const callId = String(payload.callId || "");
            const durationSec = Math.max(0, Number(payload.durationSec || 0));
            const missed = Boolean(payload.missed);
            if (callId) {
              db.prepare(
                "UPDATE calls SET status = ?, duration_sec = ?, ended_at = ? WHERE id = ?"
              ).run(missed ? "missed" : "ended", durationSec, Date.now(), callId);
              triggerRemoteDbSync();
            }
            if (missed && freshUser) {
              createNotification(
                peerId,
                userId,
                "call",
                "Missed call",
                `You missed a call from ${freshUser.display_name}`,
                { peerId: userId, chatTab: "direct", missed: true }
              );
            }
            sendToUser(peerId, "call:end", { callId, fromUserId: userId, durationSec, missed });
            return;
          }
        }
      } catch {
      }
    });
    ws.on("close", () => {
      const current = clientsByUser.get(userId);
      if (current) {
        current.delete(ws);
        if (current.size === 0) {
          clientsByUser.delete(userId);
          broadcastAll("presence:update", { userId, online: false });
        }
      }
    });
  });
  return wss;
}

// server/routes/auth.ts
import { Router as Router2 } from "express";
import crypto5 from "node:crypto";
import fs4 from "node:fs";
import path5 from "node:path";
import nodemailer from "nodemailer";

// src/lib/security.ts
import path4 from "node:path";
function normalizeE164(countryCode, localNumber) {
  const cc = countryCode.replace(/[^\d+]/g, "");
  const cleanCc = cc.startsWith("+") ? cc : `+${cc}`;
  const digits = localNumber.replace(/\D/g, "").replace(/^0+/, "");
  if (cleanCc.length < 2 || cleanCc.length > 5) return null;
  if (digits.length < 6 || digits.length > 14) return null;
  return `${cleanCc}${digits}`;
}
function normalizeEmail(email) {
  const clean = email.trim().toLowerCase();
  if (clean.length < 5 || clean.length > 120) return null;
  const re = /^[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}$/i;
  return re.test(clean) ? clean : null;
}
function validateResetPassword(password) {
  if (typeof password !== "string" || password.length < 6) {
    return { valid: false, reason: "New password must be at least 6 characters long." };
  }
  if (password.trim().length === 0) {
    return { valid: false, reason: "Password cannot be only spaces." };
  }
  return { valid: true };
}
function sanitizeUtrReference(raw) {
  const cleaned = raw.trim().toUpperCase().replace(/[^A-Z0-9_-]/g, "");
  if (cleaned.length < 6 || cleaned.length > 36) return null;
  return cleaned;
}
function isValidUpiId(upiId) {
  const clean = upiId.trim().toLowerCase();
  return /^[a-z0-9._-]{2,64}@[a-z0-9.-]{2,32}$/.test(clean);
}
function validateManualPaytmSubmission(input) {
  const amt = Number(input.amountInr);
  if (!Number.isFinite(amt) || amt <= 0) {
    return { valid: false, error: "Enter a valid payment amount in \u20B9." };
  }
  const roundedAmt = Math.round(amt);
  if (Math.abs(amt - roundedAmt) > 0.01 || roundedAmt !== Math.round(input.expectedPriceInr)) {
    return {
      valid: false,
      error: `Entered amount (\u20B9${amt}) must match the selected plan price (\u20B9${Math.round(input.expectedPriceInr)}).`
    };
  }
  const cleanUtr = sanitizeUtrReference(input.utr || "");
  if (!cleanUtr || cleanUtr.length < 8) {
    return {
      valid: false,
      error: "Enter a valid UTR / UPI Transaction Reference ID (at least 8 characters, usually 12 digits)."
    };
  }
  const rawPayerUpi = (input.payerUpiId || "").trim().toLowerCase();
  if (rawPayerUpi && !isValidUpiId(rawPayerUpi)) {
    return {
      valid: false,
      error: "Enter a valid UPI ID (e.g. yourname@paytm) or leave it blank."
    };
  }
  const cleanShot = (input.screenshotUrl || "").trim();
  if (cleanShot) {
    const lower = cleanShot.toLowerCase();
    if (lower.startsWith("javascript:") || lower.startsWith("data:") || !cleanShot.startsWith("/api/media/file/") && !cleanShot.startsWith("/uploads/")) {
      return { valid: false, error: "Upload payment screenshot through the app uploader." };
    }
  }
  return {
    valid: true,
    amountInr: roundedAmt,
    cleanUtr,
    cleanPayerUpi: rawPayerUpi,
    cleanScreenshotUrl: cleanShot
  };
}
function isOtpExpired(expiresAtMs, nowMs) {
  return nowMs >= expiresAtMs;
}
function isPathInsideDir(targetPath, baseDir) {
  const resolvedBase = path4.resolve(baseDir);
  const resolvedTarget = path4.resolve(targetPath);
  return resolvedTarget.startsWith(resolvedBase + path4.sep);
}
function canViewUserProfile(viewerId, target, isFriend, isBlocked, viewerIsOwner = false) {
  if (viewerIsOwner) return true;
  if (viewerId && viewerId === target.id) return true;
  if (isBlocked) return false;
  if (target.status === "banned" || target.status === "suspended") return false;
  if (target.profilePrivacy === "public") return true;
  if (target.profilePrivacy === "friends") return isFriend;
  return false;
}
function canDownloadUserMedia(viewerId, ownerId, privacy, allowSave, isFriend, isBlocked) {
  if (viewerId && viewerId === ownerId) return true;
  if (isBlocked) return false;
  if (!allowSave) return false;
  if (privacy === "private") return false;
  if (privacy === "friends") return isFriend;
  return true;
}
function normalizeSupportLink(raw, platform) {
  const input = (raw || "").trim();
  if (!input) return { valid: true, url: "" };
  const lower = input.toLowerCase();
  if (lower.startsWith("javascript:") || lower.startsWith("data:") || lower.startsWith("vbscript:")) {
    return { valid: false, url: "", error: "Unsafe link protocol rejected." };
  }
  if (platform === "whatsapp") {
    if (/^https?:\/\//i.test(input)) {
      return { valid: true, url: input.slice(0, 300) };
    }
    const digits = input.replace(/[^\d]/g, "");
    if (digits.length >= 8 && digits.length <= 15) {
      return { valid: true, url: `https://wa.me/${digits}` };
    }
    return {
      valid: false,
      url: "",
      error: "Enter a valid WhatsApp link (https://wa.me/...) or phone number with country code."
    };
  }
  if (platform === "instagram") {
    if (/^https?:\/\//i.test(input)) {
      return { valid: true, url: input.slice(0, 300) };
    }
    const handle = input.replace(/^@+/, "").replace(/[^a-zA-Z0-9._]/g, "");
    if (handle.length >= 2) {
      return { valid: true, url: `https://instagram.com/${handle}` };
    }
    return { valid: false, url: "", error: "Enter a valid Instagram URL or @username." };
  }
  if (/^https?:\/\//i.test(input)) {
    return { valid: true, url: input.slice(0, 300) };
  }
  const tgHandle = input.replace(/^@+/, "").replace(/[^a-zA-Z0-9_]/g, "");
  if (tgHandle.length >= 3) {
    return { valid: true, url: `https://t.me/${tgHandle}` };
  }
  return { valid: false, url: "", error: "Enter a valid Telegram link (https://t.me/...) or @username." };
}

// src/lib/username.ts
var USERNAME_CHANGE_COOLDOWN_DAYS = 15;
var USERNAME_CHANGE_COOLDOWN_MS = USERNAME_CHANGE_COOLDOWN_DAYS * 24 * 60 * 60 * 1e3;
var RESERVED_USERNAMES = /* @__PURE__ */ new Set([
  "admin",
  "administrator",
  "owner",
  "support",
  "help",
  "vibetribe",
  "vibe_tribe",
  "system",
  "root",
  "moderator",
  "official"
]);
function validateUsernameFormat(raw) {
  const clean = (raw || "").trim().replace(/^@+/, "").toLowerCase();
  if (clean.length < 3 || clean.length > 24) {
    return {
      valid: false,
      username: clean,
      reason: "Username must be between 3 and 24 characters."
    };
  }
  if (!/^[a-z0-9][a-z0-9._]*[a-z0-9]$/.test(clean) || clean.includes("..")) {
    return {
      valid: false,
      username: clean,
      reason: "Use only lowercase letters, numbers, dots (.), or underscores (_). Cannot start/end with dots."
    };
  }
  if (RESERVED_USERNAMES.has(clean)) {
    return {
      valid: false,
      username: clean,
      reason: "This username is reserved. Please pick another one."
    };
  }
  return { valid: true, username: clean };
}
function getUsernameCooldownRemainingMs(lastChangedAt, nowMs = Date.now()) {
  if (!lastChangedAt || lastChangedAt <= 0) return 0;
  const elapsed = nowMs - lastChangedAt;
  return Math.max(0, USERNAME_CHANGE_COOLDOWN_MS - elapsed);
}
function formatCooldownRemaining(remainingMs) {
  if (remainingMs <= 0) return "Available now";
  const totalHours = Math.ceil(remainingMs / (60 * 60 * 1e3));
  const days = Math.floor(totalHours / 24);
  const hours = totalHours % 24;
  if (days >= 1) {
    return hours > 0 ? `${days}d ${hours}h` : `${days} day${days > 1 ? "s" : ""}`;
  }
  return `${Math.max(1, totalHours)} hour${totalHours > 1 ? "s" : ""}`;
}
function generateUsernameCandidates(raw) {
  const cleanedBase = (raw || "").trim().replace(/^@+/, "").toLowerCase().replace(/[^a-z0-9._]/g, "").replace(/\.{2,}/g, ".").replace(/^[._]+|[._]+$/g, "").slice(0, 16);
  const seed = cleanedBase.length >= 3 ? cleanedBase : `${cleanedBase || "viber"}_vt`;
  const suffixes = ["01", "_07", "_vibe", "26", "_in", "99", "_live"];
  const candidates = [];
  for (const suffix of suffixes) {
    const candidate = `${seed.slice(0, 24 - suffix.length)}${suffix}`;
    const check = validateUsernameFormat(candidate);
    if (check.valid && !candidates.includes(check.username)) {
      candidates.push(check.username);
    }
  }
  return candidates;
}

// src/lib/emailConfig.ts
function normalizeGoogleAppPassword(raw) {
  const normalized = (raw || "").replace(/\s+/g, "");
  if (!normalized) {
    return { valid: false, normalized: "", error: "Google App Password is required." };
  }
  if (normalized.length !== 16) {
    return {
      valid: false,
      normalized,
      error: "Google App Password must be 16 characters (Account > Security > 2-Step Verification > App passwords)."
    };
  }
  return { valid: true, normalized };
}
function maskGoogleAppPassword(appPassword) {
  const clean = (appPassword || "").replace(/\s+/g, "");
  if (!clean) return "";
  if (clean.length <= 4) return "\u2022\u2022\u2022\u2022";
  return `\u2022\u2022\u2022\u2022 \u2022\u2022\u2022\u2022 \u2022\u2022\u2022\u2022 ${clean.slice(-4)}`;
}
function isResendSandboxAddress(fromAddr) {
  const normalized = (fromAddr || "").trim().toLowerCase();
  if (!normalized) return true;
  return normalized.includes("onboarding@resend.dev") || normalized.endsWith("@resend.dev>");
}
function isResendSandboxOnly(cfg) {
  if (!cfg || cfg.provider !== "resend") return false;
  return isResendSandboxAddress(cfg.fromAddr);
}
function resolveEmailDeliveryConfig(input) {
  const ownerResendFrom = (input.ownerPanel?.resendFrom || "").trim();
  const envResendFrom = (input.env?.resendFrom || "").trim();
  const defaultFrom = ownerResendFrom || envResendFrom || "VIBE TRIBE <onboarding@resend.dev>";
  const ownerBrevoKey = (input.ownerPanel?.brevoApiKey || "").trim();
  const ownerBrevoSender = (input.ownerPanel?.brevoSenderEmail || "").trim().toLowerCase();
  if (ownerBrevoKey && ownerBrevoSender) {
    return {
      provider: "brevo",
      source: "owner-dashboard",
      apiKey: ownerBrevoKey,
      senderEmail: ownerBrevoSender,
      senderName: (input.ownerPanel?.brevoSenderName || "").trim() || "VIBE TRIBE"
    };
  }
  const ownerWebhookUrl = (input.ownerPanel?.webhookUrl || "").trim();
  if (ownerWebhookUrl) {
    return {
      provider: "webhook",
      source: "owner-dashboard",
      webhookUrl: ownerWebhookUrl,
      webhookSecret: (input.ownerPanel?.webhookSecret || "").trim(),
      senderEmail: (input.ownerPanel?.gmailUser || "").trim()
    };
  }
  const ownerSmtpHost = (input.ownerPanel?.smtpHost || "").trim();
  const ownerSmtpUser = (input.ownerPanel?.smtpUser || "").trim();
  const ownerSmtpPass = (input.ownerPanel?.smtpPass || "").trim();
  if (ownerSmtpHost && ownerSmtpUser && ownerSmtpPass) {
    return {
      provider: "smtp",
      source: "owner-dashboard",
      host: ownerSmtpHost,
      port: Number(input.ownerPanel?.smtpPort || 465),
      user: ownerSmtpUser,
      pass: ownerSmtpPass
    };
  }
  const ownerGmail = (input.ownerPanel?.gmailUser || "").trim();
  const ownerPass = (input.ownerPanel?.gmailAppPassword || "").replace(/\s+/g, "");
  if (ownerGmail && ownerPass) {
    return {
      provider: "gmail-smtp",
      source: "owner-dashboard",
      gmailUser: ownerGmail,
      gmailAppPassword: ownerPass
    };
  }
  const ownerResend = (input.ownerPanel?.resendApiKey || "").trim();
  if (ownerResend) {
    return {
      provider: "resend",
      source: "owner-dashboard",
      apiKey: ownerResend,
      fromAddr: defaultFrom
    };
  }
  const envBrevoKey = (input.env?.brevoApiKey || "").trim();
  const envBrevoSender = (input.env?.brevoSenderEmail || "").trim().toLowerCase();
  if (envBrevoKey && envBrevoSender) {
    return {
      provider: "brevo",
      source: "secrets",
      apiKey: envBrevoKey,
      senderEmail: envBrevoSender,
      senderName: (input.env?.brevoSenderName || "").trim() || "VIBE TRIBE"
    };
  }
  const envWebhookUrl = (input.env?.webhookUrl || "").trim();
  if (envWebhookUrl) {
    return {
      provider: "webhook",
      source: "secrets",
      webhookUrl: envWebhookUrl,
      webhookSecret: (input.env?.webhookSecret || "").trim(),
      senderEmail: (input.env?.gmailUser || "").trim()
    };
  }
  const envGmail = (input.env?.gmailUser || "").trim();
  const envPass = (input.env?.gmailAppPassword || "").replace(/\s+/g, "");
  if (envGmail && envPass) {
    return {
      provider: "gmail-smtp",
      source: "secrets",
      gmailUser: envGmail,
      gmailAppPassword: envPass
    };
  }
  const smtpHost = (input.env?.smtpHost || "").trim();
  const smtpUser = (input.env?.smtpUser || "").trim();
  const smtpPass = (input.env?.smtpPass || "").trim();
  if (smtpHost && smtpUser && smtpPass) {
    return {
      provider: "smtp",
      source: "secrets",
      host: smtpHost,
      port: Number(input.env?.smtpPort || 465),
      user: smtpUser,
      pass: smtpPass
    };
  }
  const envResend = (input.env?.resendApiKey || "").trim();
  if (envResend) {
    return {
      provider: "resend",
      source: "secrets",
      apiKey: envResend,
      fromAddr: defaultFrom
    };
  }
  return null;
}

// server/routes/auth.ts
var authRouter = Router2();
function findAvailableUsername(rawBase) {
  const candidates = generateUsernameCandidates(rawBase);
  for (const candidate of candidates) {
    const exists = db.prepare("SELECT 1 FROM users WHERE lower(username) = ?").get(candidate);
    if (!exists) return candidate;
  }
  const cleanSeed = (rawBase || "viber").replace(/^@+/, "").toLowerCase().replace(/[^a-z0-9]/g, "").slice(0, 12) || "viber";
  return `${cleanSeed}_${crypto5.randomInt(1e3, 9999)}`;
}
var EMAIL_SETTINGS_BACKUP_PATH = path5.resolve(process.cwd(), "data", ".email-settings.json");
function writeEmailSettingsBackup(payload) {
  try {
    fs4.writeFileSync(EMAIL_SETTINGS_BACKUP_PATH, JSON.stringify(payload), { mode: 384 });
  } catch {
  }
  try {
    db.exec("PRAGMA wal_checkpoint(TRUNCATE);");
  } catch {
  }
}
function clearEmailSettingsBackup() {
  try {
    if (fs4.existsSync(EMAIL_SETTINGS_BACKUP_PATH)) {
      fs4.unlinkSync(EMAIL_SETTINGS_BACKUP_PATH);
    }
  } catch {
  }
  try {
    db.exec("PRAGMA wal_checkpoint(TRUNCATE);");
  } catch {
  }
}
function readEmailSettingsRow() {
  let dbRow = db.prepare(
    "SELECT gmail_user, gmail_app_password_enc, resend_api_key_enc, resend_from, brevo_api_key_enc, brevo_sender_email, webhook_url, webhook_secret_enc, smtp_host, smtp_port, smtp_user, smtp_pass_enc, updated_at FROM email_settings WHERE id = 'default'"
  ).get();
  if (!dbRow) {
    try {
      if (fs4.existsSync(EMAIL_SETTINGS_BACKUP_PATH)) {
        const raw = JSON.parse(fs4.readFileSync(EMAIL_SETTINGS_BACKUP_PATH, "utf8"));
        const passDecrypted = raw.gmailAppPasswordEnc ? decryptSecret(raw.gmailAppPasswordEnc) : "";
        const resendDecrypted = raw.resendApiKeyEnc ? decryptSecret(raw.resendApiKeyEnc) : "";
        const brevoDecrypted = raw.brevoApiKeyEnc ? decryptSecret(raw.brevoApiKeyEnc) : "";
        const webhookSecretDecrypted = raw.webhookSecretEnc ? decryptSecret(raw.webhookSecretEnc) : "";
        const smtpPassDecrypted = raw.smtpPassEnc ? decryptSecret(raw.smtpPassEnc) : "";
        if (passDecrypted || resendDecrypted || brevoDecrypted && raw.brevoSenderEmail || raw.webhookUrl || raw.smtpHost && raw.smtpUser && smtpPassDecrypted) {
          const ts = raw.updatedAt || Date.now();
          const reEncPass = passDecrypted ? encryptSecret(passDecrypted) : "";
          const reEncResend = resendDecrypted ? encryptSecret(resendDecrypted) : "";
          const reEncBrevo = brevoDecrypted ? encryptSecret(brevoDecrypted) : "";
          const reEncWebhookSecret = webhookSecretDecrypted ? encryptSecret(webhookSecretDecrypted) : "";
          const reEncSmtpPass = smtpPassDecrypted ? encryptSecret(smtpPassDecrypted) : "";
          db.prepare(
            `INSERT OR REPLACE INTO email_settings (
               id, gmail_user, gmail_app_password_enc, resend_api_key_enc, resend_from,
               brevo_api_key_enc, brevo_sender_email, webhook_url, webhook_secret_enc,
               smtp_host, smtp_port, smtp_user, smtp_pass_enc, updated_at
             ) VALUES ('default', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
          ).run(
            raw.gmailUser || "",
            reEncPass,
            reEncResend,
            raw.resendFrom || "",
            reEncBrevo,
            raw.brevoSenderEmail || "",
            raw.webhookUrl || "",
            reEncWebhookSecret,
            raw.smtpHost || "",
            Number(raw.smtpPort || 465),
            raw.smtpUser || "",
            reEncSmtpPass,
            ts
          );
          db.exec("PRAGMA wal_checkpoint(TRUNCATE);");
          dbRow = {
            gmail_user: raw.gmailUser || "",
            gmail_app_password_enc: reEncPass,
            resend_api_key_enc: reEncResend,
            resend_from: raw.resendFrom || "",
            brevo_api_key_enc: reEncBrevo,
            brevo_sender_email: raw.brevoSenderEmail || "",
            webhook_url: raw.webhookUrl || "",
            webhook_secret_enc: reEncWebhookSecret,
            smtp_host: raw.smtpHost || "",
            smtp_port: Number(raw.smtpPort || 465),
            smtp_user: raw.smtpUser || "",
            smtp_pass_enc: reEncSmtpPass,
            updated_at: ts
          };
        }
      }
    } catch {
    }
  }
  return dbRow;
}
function getResolvedEmailConfig() {
  const dbRow = readEmailSettingsRow();
  const dbGmailPass = dbRow?.gmail_app_password_enc ? decryptSecret(dbRow.gmail_app_password_enc).replace(/\s+/g, "") : "";
  const dbResendKey = dbRow?.resend_api_key_enc ? decryptSecret(dbRow.resend_api_key_enc).trim() : "";
  const dbBrevoKey = dbRow?.brevo_api_key_enc ? decryptSecret(dbRow.brevo_api_key_enc).trim() : "";
  const dbWebhookSecret = dbRow?.webhook_secret_enc ? decryptSecret(dbRow.webhook_secret_enc).trim() : "";
  const dbSmtpPass = dbRow?.smtp_pass_enc ? decryptSecret(dbRow.smtp_pass_enc).trim() : "";
  return resolveEmailDeliveryConfig({
    ownerPanel: dbRow ? {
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
      smtpPass: dbSmtpPass
    } : null,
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
      resendFrom: process.env.RESEND_FROM
    }
  });
}
var cachedGmailTransporter = null;
var cachedGmailKey = "";
function resetEmailTransportCache() {
  if (cachedGmailTransporter) {
    try {
      cachedGmailTransporter.close();
    } catch {
    }
  }
  cachedGmailTransporter = null;
  cachedGmailKey = "";
}
async function verifyGmailSmtpCredentials(gmailUser, gmailAppPassword) {
  const cleanUser = gmailUser.trim();
  const cleanPass = gmailAppPassword.replace(/\s+/g, "");
  const tryVerify = async (port) => {
    const t = nodemailer.createTransport({
      host: "smtp.gmail.com",
      port,
      secure: port === 465,
      auth: {
        user: cleanUser,
        pass: cleanPass
      },
      connectionTimeout: 1e4,
      greetingTimeout: 1e4,
      socketTimeout: 15e3
    });
    try {
      await t.verify();
    } finally {
      try {
        t.close();
      } catch {
      }
    }
  };
  try {
    await tryVerify(465);
  } catch (firstErr) {
    const msg = firstErr instanceof Error ? firstErr.message : "";
    if (/535|Invalid login|Username and Password not accepted|Application-specific password/i.test(msg)) {
      throw new Error(
        "Gmail rejected this App Password (535). Make sure 2-Step Verification is ON for that Gmail account and paste the exact 16-character Google App Password (not your regular Gmail password)."
      );
    }
    try {
      await tryVerify(587);
    } catch (secondErr) {
      const msg2 = secondErr instanceof Error ? secondErr.message : msg;
      if (/535|Invalid login|Username and Password not accepted|Application-specific password/i.test(msg2)) {
        throw new Error(
          "Gmail rejected this App Password (535). Make sure 2-Step Verification is ON for that Gmail account and paste the exact 16-character Google App Password (not your regular Gmail password)."
        );
      }
      if (/timeout|ETIMEDOUT|ECONNREFUSED|ENETUNREACH/i.test(msg2)) {
        throw new Error(
          "Unable to verify Gmail SMTP login: Connection timeout. Render & cloud servers block outbound SMTP ports 465/587. Use Brevo HTTPS API (free 300/day, no domain needed) or Gmail Apps Script HTTPS Relay right above instead \u2014 both run on HTTPS port 443 and never time out."
        );
      }
      throw new Error(`Unable to verify Gmail SMTP login: ${msg2}`);
    }
  }
}
async function verifyCustomSmtpCredentials(host, port, user, pass) {
  const t = nodemailer.createTransport({
    host: host.trim(),
    port: Number(port || 465),
    secure: Number(port || 465) === 465,
    auth: {
      user: user.trim(),
      pass
    },
    connectionTimeout: 1e4,
    greetingTimeout: 1e4,
    socketTimeout: 15e3
  });
  try {
    await t.verify();
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Unable to connect to SMTP server.";
    if (/timeout|ETIMEDOUT|ECONNREFUSED|ENETUNREACH/i.test(msg)) {
      throw new Error(
        `SMTP check failed (${msg}). Note: Render Free Tier & many cloud hosts block outbound SMTP ports 465/587 \u2014 use Brevo HTTPS API or Gmail Apps Script HTTPS Relay (port 443) instead.`
      );
    }
    throw err;
  } finally {
    try {
      t.close();
    } catch {
    }
  }
}
async function verifyBrevoCredentials(apiKey) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 1e4);
  try {
    const res = await fetch("https://api.brevo.com/v3/account", {
      method: "GET",
      headers: {
        "api-key": apiKey.trim(),
        Accept: "application/json"
      },
      signal: controller.signal
    });
    if (!res.ok) {
      const body = await res.text();
      if (res.status === 401) {
        throw new Error("Brevo rejected this API Key (401). Copy the v3 SMTP/Transactional API key (xkeysib-...) from Brevo > SMTP & API > API Keys.");
      }
      throw new Error(`Brevo API check failed (${res.status}): ${body.slice(0, 180)}`);
    }
    const data = await res.json();
    return { email: data.email };
  } finally {
    clearTimeout(timeout);
  }
}
function validateEmailWebhookUrl(rawUrl) {
  const trimmed = (rawUrl || "").trim();
  if (!trimmed) return { valid: false, cleanUrl: "", error: "Webhook URL is required." };
  try {
    const parsed = new URL(trimmed);
    const isLocalHttp = parsed.protocol === "http:" && (parsed.hostname === "localhost" || parsed.hostname === "127.0.0.1");
    if (parsed.protocol !== "https:" && !isLocalHttp) {
      return {
        valid: false,
        cleanUrl: trimmed,
        error: "HTTPS Email Relay URL must start with https:// (for example https://script.google.com/macros/s/.../exec)."
      };
    }
    return { valid: true, cleanUrl: parsed.toString() };
  } catch {
    return { valid: false, cleanUrl: trimmed, error: "Enter a valid HTTPS Email Relay URL." };
  }
}
function getEmailDeliveryStatus() {
  const dbRow = readEmailSettingsRow();
  const dbGmailPass = dbRow?.gmail_app_password_enc ? decryptSecret(dbRow.gmail_app_password_enc).replace(/\s+/g, "") : "";
  const dbResendKey = dbRow?.resend_api_key_enc ? decryptSecret(dbRow.resend_api_key_enc).trim() : "";
  const dbBrevoKey = dbRow?.brevo_api_key_enc ? decryptSecret(dbRow.brevo_api_key_enc).trim() : "";
  const dbWebhookSecret = dbRow?.webhook_secret_enc ? decryptSecret(dbRow.webhook_secret_enc).trim() : "";
  const dbSmtpPass = dbRow?.smtp_pass_enc ? decryptSecret(dbRow.smtp_pass_enc).trim() : "";
  const cfg = getResolvedEmailConfig();
  const sandboxOnly = Boolean(cfg && isResendSandboxOnly(cfg));
  const externalOtpReady = Boolean(cfg && !sandboxOnly);
  const savedBrevoInOwnerPanel = Boolean(dbBrevoKey && (dbRow?.brevo_sender_email || "").trim());
  const savedWebhookInOwnerPanel = Boolean((dbRow?.webhook_url || "").trim());
  const savedSmtpInOwnerPanel = Boolean((dbRow?.smtp_host || "").trim() && (dbRow?.smtp_user || "").trim() && dbSmtpPass);
  const savedAppPasswordInOwnerPanel = Boolean((dbRow?.gmail_user || "").trim() && dbGmailPass);
  const savedInOwnerPanel = Boolean(
    savedBrevoInOwnerPanel || savedWebhookInOwnerPanel || savedSmtpInOwnerPanel || savedAppPasswordInOwnerPanel || dbResendKey
  );
  const activePass = dbGmailPass || (cfg?.provider === "gmail-smtp" ? cfg.gmailAppPassword : "");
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
    brevoSenderEmail: dbRow?.brevo_sender_email || process.env.BREVO_SENDER_EMAIL || "",
    webhookUrl: dbRow?.webhook_url || process.env.EMAIL_WEBHOOK_URL || "",
    hasWebhookSecret: Boolean(dbWebhookSecret || process.env.EMAIL_WEBHOOK_SECRET?.trim()),
    resendFrom: dbRow?.resend_from || process.env.RESEND_FROM || "",
    smtpHost: dbRow?.smtp_host || process.env.SMTP_HOST || "",
    smtpPort: Number(dbRow?.smtp_port || process.env.SMTP_PORT || 465),
    smtpUser: dbRow?.smtp_user || process.env.SMTP_USER || "",
    hasSmtpPass: Boolean(dbSmtpPass || process.env.SMTP_PASS?.trim()),
    gmailUser: (cfg?.provider === "gmail-smtp" ? cfg.gmailUser : "") || dbRow?.gmail_user || process.env.OWNER_EMAIL || "gtsudip937@gmail.com",
    hasGmailAppPassword: Boolean(activePass),
    maskedAppPassword,
    savedAt: dbRow?.updated_at || null,
    hasResendApiKey: Boolean(dbResendKey || process.env.RESEND_API_KEY?.trim())
  };
}
async function sendRealEmailOtp(toEmail, code, purpose) {
  const cfg = getResolvedEmailConfig();
  if (!cfg) {
    throw new Error("EMAIL_OTP_NOT_CONFIGURED");
  }
  const subject = purpose === "recovery" ? `VIBE TRIBE Account Recovery OTP: ${code}` : purpose === "signup" ? `VIBE TRIBE Sign Up Verification OTP: ${code}` : purpose === "test" ? `VIBE TRIBE Test OTP Verification: ${code}` : `VIBE TRIBE Verification OTP: ${code}`;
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
  if (cfg.provider === "gmail-smtp") {
    const cacheKey = `${cfg.gmailUser}:${cfg.gmailAppPassword}`;
    const sendViaPort = async (port) => {
      if (port === 465) {
        if (!cachedGmailTransporter || cachedGmailKey !== cacheKey) {
          resetEmailTransportCache();
          cachedGmailTransporter = nodemailer.createTransport({
            pool: true,
            maxConnections: 3,
            maxMessages: 100,
            host: "smtp.gmail.com",
            port: 465,
            secure: true,
            auth: {
              user: cfg.gmailUser,
              pass: cfg.gmailAppPassword
            },
            connectionTimeout: 1e4,
            greetingTimeout: 1e4,
            socketTimeout: 15e3
          });
          cachedGmailKey = cacheKey;
        }
        await cachedGmailTransporter.sendMail({
          from: `"VIBE TRIBE" <${cfg.gmailUser}>`,
          replyTo: cfg.gmailUser,
          to: toEmail,
          subject,
          text,
          html
        });
        return;
      }
      const fallbackTransporter = nodemailer.createTransport({
        host: "smtp.gmail.com",
        port: 587,
        secure: false,
        auth: {
          user: cfg.gmailUser,
          pass: cfg.gmailAppPassword
        },
        connectionTimeout: 1e4,
        greetingTimeout: 1e4,
        socketTimeout: 15e3
      });
      await fallbackTransporter.sendMail({
        from: `"VIBE TRIBE" <${cfg.gmailUser}>`,
        replyTo: cfg.gmailUser,
        to: toEmail,
        subject,
        text,
        html
      });
    };
    try {
      await sendViaPort(465);
      return;
    } catch (firstErr) {
      resetEmailTransportCache();
      const msg = firstErr instanceof Error ? firstErr.message : "";
      if (/535|Invalid login|Username and Password not accepted|Application-specific password/i.test(msg)) {
        if (cfg.source === "owner-dashboard") {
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
          if (cfg.source === "owner-dashboard") {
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
  if (cfg.provider === "smtp") {
    const transporter = nodemailer.createTransport({
      host: cfg.host,
      port: cfg.port,
      secure: cfg.port === 465,
      auth: {
        user: cfg.user,
        pass: cfg.pass
      },
      connectionTimeout: 1e4,
      greetingTimeout: 1e4
    });
    await transporter.sendMail({
      from: `"VIBE TRIBE" <${cfg.user}>`,
      replyTo: cfg.user,
      to: toEmail,
      subject,
      text,
      html
    });
    return;
  }
  if (cfg.provider === "brevo") {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 12e3);
    try {
      const res = await fetch("https://api.brevo.com/v3/smtp/email", {
        method: "POST",
        headers: {
          "api-key": cfg.apiKey,
          "Content-Type": "application/json",
          Accept: "application/json"
        },
        body: JSON.stringify({
          sender: { name: cfg.senderName || "VIBE TRIBE", email: cfg.senderEmail },
          to: [{ email: toEmail }],
          subject,
          textContent: text,
          htmlContent: html
        }),
        signal: controller.signal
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
  if (cfg.provider === "webhook") {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 15e3);
    try {
      const res = await fetch(cfg.webhookUrl, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Accept: "application/json",
          ...cfg.webhookSecret ? { "X-Webhook-Secret": cfg.webhookSecret } : {}
        },
        body: JSON.stringify({
          to: toEmail,
          subject,
          text,
          html,
          code,
          purpose,
          secret: cfg.webhookSecret || void 0
        }),
        redirect: "follow",
        signal: controller.signal
      });
      const bodyText = await res.text();
      if (!res.ok) {
        throw new Error(`HTTPS Email Relay failed (${res.status}): ${bodyText.slice(0, 180)}`);
      }
      if (bodyText.trim().startsWith("{")) {
        try {
          const parsed = JSON.parse(bodyText);
          if (parsed.ok === false) {
            throw new Error(parsed.error || "HTTPS Email Relay rejected the request.");
          }
        } catch (parseErr) {
          if (parseErr instanceof Error && !parseErr.message.includes("JSON")) {
            throw parseErr;
          }
        }
      }
      return;
    } finally {
      clearTimeout(timeout);
    }
  }
  if (cfg.provider === "resend") {
    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${cfg.apiKey}`,
        "Content-Type": "application/json"
      },
      body: JSON.stringify({
        from: cfg.fromAddr,
        to: [toEmail],
        subject,
        text,
        html
      })
    });
    if (!res.ok) {
      const errText = await res.text();
      if (errText.includes("only send testing emails to your own email address")) {
        throw new Error(
          "Resend onboarding@resend.dev sirf owner email par test bhej sakta hai. New users ko OTP bhejne ke liye Owner Admin > Email & SMTP me Brevo API Key (free 300/day, no domain needed) ya Gmail HTTPS Relay (Google Apps Script) save karein."
        );
      }
      throw new Error(`Resend email delivery failed: ${errText}`);
    }
  }
}
authRouter.get("/providers", (_req, res) => {
  const status2 = getEmailDeliveryStatus();
  const razorpayConfigured = Boolean(process.env.RAZORPAY_KEY_ID && process.env.RAZORPAY_KEY_SECRET);
  const serverCfg = getServerDeploymentConfig();
  const hasBundledApk = fs4.existsSync(path5.resolve(process.cwd(), "public", "VIBE-TRIBE.apk"));
  const apkDownloadReady = Boolean(serverCfg.apkDownloadUrl || hasBundledApk);
  res.json({
    emailOtpConfigured: status2.externalOtpReady,
    resendSandboxOnly: status2.sandboxOnly,
    emailProvider: status2.provider,
    razorpayConfigured,
    apkDownloadReady,
    apkDownloadPath: apkDownloadReady ? "/download-apk" : "",
    directAccountSignupAvailable: true,
    hasGoogleSignIn: false,
    hasAutoFirebaseEmailVerify: false
  });
});
authRouter.get("/check-username", (req, res) => {
  const raw = typeof req.query.username === "string" ? req.query.username : "";
  const excludeUserId = typeof req.query.excludeUserId === "string" ? req.query.excludeUserId : "";
  const parsed = validateUsernameFormat(raw);
  if (!parsed.valid) {
    res.json({
      available: false,
      normalized: parsed.username,
      reason: parsed.reason,
      suggestion: parsed.username.length >= 2 ? findAvailableUsername(parsed.username) : void 0
    });
    return;
  }
  const existing = db.prepare("SELECT id FROM users WHERE lower(username) = ?").get(parsed.username);
  if (existing && existing.id !== excludeUserId) {
    const suggestion = findAvailableUsername(parsed.username);
    res.json({
      available: false,
      normalized: parsed.username,
      reason: `@${parsed.username} is already registered.`,
      suggestion
    });
    return;
  }
  res.json({ available: true, normalized: parsed.username });
});
authRouter.post("/send-email-otp", async (req, res) => {
  const { email, purpose, username, phoneNumber, countryCode } = req.body;
  const cleanEmail = normalizeEmail(email || "");
  if (!cleanEmail) {
    res.status(400).json({ error: "Enter a valid Gmail or email address." });
    return;
  }
  if (purpose === "recovery") {
    const ownerEmailNorm2 = normalizeEmail(process.env.OWNER_EMAIL || "gtsudip937@gmail.com");
    let existingAccount = db.prepare("SELECT id FROM users WHERE lower(trim(email)) = ?").get(cleanEmail);
    if (!existingAccount && ownerEmailNorm2 && cleanEmail === ownerEmailNorm2) {
      existingAccount = db.prepare("SELECT id FROM users WHERE role = 'owner' LIMIT 1").get();
    }
    if (!existingAccount) {
      res.status(404).json({ error: "No VIBE TRIBE account is linked to this Gmail address." });
      return;
    }
  }
  if (purpose === "signup") {
    if (username !== void 0) {
      const parsedUser = validateUsernameFormat(username);
      if (!parsedUser.valid) {
        res.status(400).json({ error: parsedUser.reason || "Invalid username format.", field: "username" });
        return;
      }
      const existingUsername = db.prepare("SELECT id FROM users WHERE lower(username) = ?").get(parsedUser.username);
      if (existingUsername) {
        const suggestion = findAvailableUsername(parsedUser.username);
        res.status(409).json({
          error: `Username @${parsedUser.username} is already registered. Try @${suggestion} instead.`,
          field: "username",
          suggestion
        });
        return;
      }
    }
    const existingEmail = db.prepare("SELECT id FROM users WHERE lower(email) = ?").get(cleanEmail);
    if (existingEmail) {
      res.status(409).json({
        error: "This Gmail address is already registered. Switch to Sign In or use Forgot Password.",
        field: "email"
      });
      return;
    }
    if (phoneNumber && phoneNumber.trim()) {
      const phoneE164 = normalizeE164(countryCode || "+91", phoneNumber);
      if (!phoneE164) {
        res.status(400).json({ error: "Enter a valid mobile number.", field: "phone" });
        return;
      }
      const existingPhone = db.prepare("SELECT id FROM users WHERE phone_e164 = ?").get(phoneE164);
      if (existingPhone) {
        res.status(409).json({
          error: "This mobile number is already registered. Please Sign In instead.",
          field: "phone"
        });
        return;
      }
    }
  }
  const emailStatus = getEmailDeliveryStatus();
  if (!emailStatus.configured) {
    res.status(503).json({
      code: "EMAIL_OTP_NOT_CONFIGURED",
      error: "Email OTP delivery is not configured yet. Open Owner Admin > Email & SMTP and configure Brevo HTTPS API or Gmail HTTPS Relay (or sign up directly via Account tab)."
    });
    return;
  }
  const ownerEmailNorm = normalizeEmail(process.env.OWNER_EMAIL || "gtsudip937@gmail.com");
  if (emailStatus.sandboxOnly && cleanEmail !== ownerEmailNorm) {
    res.status(503).json({
      code: "EMAIL_SANDBOX_ONLY",
      error: "Resend onboarding@resend.dev sirf owner email par test bhej sakta hai. New users ke email par OTP bhejne ke liye Owner Admin > Email & SMTP me Brevo API Key (free, no domain needed) ya Gmail HTTPS Relay add karein \u2014 ya bina OTP ke Create Account use karein."
    });
    return;
  }
  const ip = req.ip || "unknown";
  if (!checkRateLimit(`email_otp:${cleanEmail}`, 8, 15 * 60 * 1e3) || !checkRateLimit(`email_otp_ip:${ip}`, 60, 15 * 60 * 1e3)) {
    res.status(429).json({ error: "Too many OTP requests. Please wait a few minutes before retrying." });
    return;
  }
  const latest = db.prepare("SELECT created_at FROM email_otp_codes WHERE email = ? ORDER BY created_at DESC LIMIT 1").get(cleanEmail);
  if (latest && Date.now() - latest.created_at < 43e3) {
    const remaining = Math.ceil((45e3 - (Date.now() - latest.created_at)) / 1e3);
    res.status(429).json({ error: `Please wait ${remaining}s before resending OTP.`, retryAfterSec: remaining });
    return;
  }
  const code = String(crypto5.randomInt(1e5, 1e6));
  const codeHash = hashPassword(code);
  const now = Date.now();
  const expiresAt = now + 5 * 60 * 1e3;
  const normalizedPurpose = purpose === "recovery" ? "recovery" : purpose === "signup" ? "signup" : "login";
  try {
    await sendRealEmailOtp(cleanEmail, code, normalizedPurpose);
    db.prepare("DELETE FROM email_otp_codes WHERE email = ?").run(cleanEmail);
    db.prepare(
      "INSERT INTO email_otp_codes (id, email, code_hash, purpose, attempts, expires_at, created_at) VALUES (?, ?, ?, ?, 0, ?, ?)"
    ).run(`eotp_${crypto5.randomUUID()}`, cleanEmail, codeHash, normalizedPurpose, expiresAt, now);
    recordSecurityEvent(null, "email_otp_sent", ip, `Sent Email OTP (${normalizedPurpose}) to ${cleanEmail}`);
    res.json({ ok: true, email: cleanEmail, expiresInSec: 300, resendCooldownSec: 60 });
  } catch (err) {
    const errMsg = err instanceof Error ? err.message : "Failed to send Email OTP.";
    const isBlocked = /timeout|ETIMEDOUT|ECONNREFUSED|onboarding@resend\.dev|only send testing emails/i.test(errMsg);
    res.status(502).json({
      code: isBlocked ? "EMAIL_DELIVERY_BLOCKED" : "EMAIL_SEND_FAILED",
      error: errMsg
    });
  }
});
authRouter.post("/verify-email-otp", (req, res) => {
  const { email, otp, displayName, username } = req.body;
  const cleanEmail = normalizeEmail(email || "");
  const cleanOtp = (otp || "").replace(/\D/g, "");
  if (!cleanEmail || cleanOtp.length !== 6) {
    res.status(400).json({ error: "Valid Gmail address and 6-digit OTP code are required." });
    return;
  }
  const row = db.prepare("SELECT * FROM email_otp_codes WHERE email = ? ORDER BY created_at DESC LIMIT 1").get(cleanEmail);
  if (!row) {
    res.status(400).json({ error: "No active OTP found for this email. Request a new code." });
    return;
  }
  if (isOtpExpired(row.expires_at, Date.now())) {
    db.prepare("DELETE FROM email_otp_codes WHERE id = ?").run(row.id);
    res.status(400).json({ error: "This Gmail OTP has expired. Request a fresh 6-digit code." });
    return;
  }
  if (row.attempts >= 5) {
    db.prepare("DELETE FROM email_otp_codes WHERE id = ?").run(row.id);
    res.status(429).json({ error: "Too many failed verification attempts. Request a new OTP." });
    return;
  }
  if (!verifyPassword(cleanOtp, row.code_hash)) {
    db.prepare("UPDATE email_otp_codes SET attempts = attempts + 1 WHERE id = ?").run(row.id);
    recordSecurityEvent(null, "email_otp_failed", req.ip, `Failed Gmail OTP check for ${cleanEmail}`);
    res.status(401).json({ error: "Invalid 6-digit Gmail OTP code." });
    return;
  }
  db.prepare("DELETE FROM email_otp_codes WHERE id = ?").run(row.id);
  let user = db.prepare("SELECT * FROM users WHERE lower(email) = ?").get(cleanEmail);
  const now = Date.now();
  if (!user) {
    const id = `user_${crypto5.randomUUID()}`;
    const localPart = cleanEmail.split("@")[0].replace(/[^a-z0-9._]/g, "").slice(0, 18) || "viber";
    const parsedPreferred = validateUsernameFormat(username || localPart);
    const candidateHandle = parsedPreferred.valid ? parsedPreferred.username : findAvailableUsername(localPart);
    const existsHandle = db.prepare("SELECT 1 FROM users WHERE lower(username) = ?").get(candidateHandle);
    const safeHandle = existsHandle ? findAvailableUsername(candidateHandle) : candidateHandle;
    const cleanName = (displayName || "").trim() || localPart;
    db.prepare(
      `INSERT INTO users (id, username, display_name, email, role, bio, interests_json, last_active_at, created_at)
       VALUES (?, ?, ?, ?, 'user', '', '[]', ?, ?)`
    ).run(id, safeHandle, cleanName, cleanEmail, now, now);
    user = db.prepare("SELECT * FROM users WHERE id = ?").get(id);
  }
  if (user.status === "banned") {
    res.status(403).json({ error: "This account has been permanently banned." });
    return;
  }
  if (user.status === "temp_blocked" && user.suspended_until && user.suspended_until > now) {
    res.status(403).json({ error: "Account temporarily blocked." });
    return;
  }
  const token = createSession(user.id);
  setSessionCookie(req, res, token);
  recordSecurityEvent(user.id, "email_otp_login", req.ip, `Verified Email OTP login for ${cleanEmail}`);
  res.json({ token, user: sanitizeUserPublic(user, true) });
});
authRouter.post("/check-availability", (req, res) => {
  const { username, email, phoneNumber, countryCode } = req.body;
  const parsedUser = validateUsernameFormat(username || "");
  if (!parsedUser.valid) {
    res.status(400).json({ error: parsedUser.reason || "Invalid username format.", field: "username" });
    return;
  }
  const existingUsername = db.prepare("SELECT id FROM users WHERE lower(username) = ?").get(parsedUser.username);
  if (existingUsername) {
    const suggestion = findAvailableUsername(parsedUser.username);
    res.status(409).json({
      error: `Username @${parsedUser.username} is already registered. Try @${suggestion} instead.`,
      field: "username",
      suggestion
    });
    return;
  }
  const cleanEmail = normalizeEmail(email || "");
  if (!cleanEmail) {
    res.status(400).json({ error: "Enter a valid Gmail / email address.", field: "email" });
    return;
  }
  const existingEmail = db.prepare("SELECT id FROM users WHERE lower(email) = ?").get(cleanEmail);
  if (existingEmail) {
    res.status(409).json({
      error: "This email address is already registered. Please Sign In instead.",
      field: "email"
    });
    return;
  }
  if (phoneNumber && phoneNumber.trim()) {
    const phoneE164 = normalizeE164(countryCode || "+91", phoneNumber);
    if (!phoneE164) {
      res.status(400).json({ error: "Enter a valid mobile number.", field: "phone" });
      return;
    }
    const existingPhone = db.prepare("SELECT id FROM users WHERE phone_e164 = ?").get(phoneE164);
    if (existingPhone) {
      res.status(409).json({
        error: "This mobile number is already registered. Please Sign In instead.",
        field: "phone"
      });
      return;
    }
  }
  res.json({ ok: true, username: parsedUser.username, email: cleanEmail });
});
authRouter.post("/reset-password-email-otp", (req, res) => {
  const { email, otp, newPassword } = req.body;
  const ip = req.ip || "unknown";
  if (!checkRateLimit(`reset_ip:${ip}`, 12, 15 * 60 * 1e3)) {
    res.status(429).json({ error: "Too many password reset attempts. Please try again later." });
    return;
  }
  const cleanEmail = normalizeEmail(email || "");
  const cleanOtp = (otp || "").replace(/\D/g, "");
  if (!cleanEmail || cleanOtp.length !== 6) {
    res.status(400).json({ error: "Registered Gmail address and 6-digit OTP code are required." });
    return;
  }
  const strength = validateResetPassword(newPassword || "");
  if (!strength.valid) {
    res.status(400).json({ error: strength.reason });
    return;
  }
  const row = db.prepare(
    "SELECT * FROM email_otp_codes WHERE email = ? AND purpose = 'recovery' ORDER BY created_at DESC LIMIT 1"
  ).get(cleanEmail);
  if (!row) {
    res.status(400).json({ error: "No active password reset OTP found. Request a fresh Gmail code." });
    return;
  }
  if (isOtpExpired(row.expires_at, Date.now())) {
    db.prepare("DELETE FROM email_otp_codes WHERE id = ?").run(row.id);
    res.status(400).json({ error: "This password reset OTP has expired. Request a new code." });
    return;
  }
  if (row.attempts >= 5) {
    db.prepare("DELETE FROM email_otp_codes WHERE id = ?").run(row.id);
    res.status(429).json({ error: "Too many failed verification attempts. Request a new OTP." });
    return;
  }
  if (!verifyPassword(cleanOtp, row.code_hash)) {
    db.prepare("UPDATE email_otp_codes SET attempts = attempts + 1 WHERE id = ?").run(row.id);
    recordSecurityEvent(null, "password_reset_otp_failed", ip, `Failed recovery OTP check for ${cleanEmail}`);
    res.status(401).json({ error: "Invalid 6-digit Gmail OTP code." });
    return;
  }
  const ownerEmailNorm = normalizeEmail(process.env.OWNER_EMAIL || "gtsudip937@gmail.com");
  let user = db.prepare("SELECT * FROM users WHERE lower(trim(email)) = ?").get(cleanEmail);
  if (!user && ownerEmailNorm && cleanEmail === ownerEmailNorm) {
    user = db.prepare("SELECT * FROM users WHERE role = 'owner' LIMIT 1").get();
  }
  if (!user) {
    res.status(404).json({ error: "Account not found for this Gmail address." });
    return;
  }
  db.prepare("DELETE FROM email_otp_codes WHERE id = ?").run(row.id);
  const newHash = hashPassword(newPassword);
  db.prepare("UPDATE users SET password_hash = ? WHERE id = ?").run(newHash, user.id);
  if (user.role === "owner") {
    db.prepare(
      `INSERT INTO owner_credentials (id, email, password_hash, claimed_at)
       VALUES (?, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET password_hash = excluded.password_hash, email = excluded.email`
    ).run("owner_primary", user.email || cleanEmail, newHash, Date.now());
  }
  db.prepare("DELETE FROM sessions WHERE user_id = ?").run(user.id);
  try {
    db.exec("PRAGMA wal_checkpoint(TRUNCATE);");
  } catch {
  }
  triggerRemoteDbSync(50);
  const token = createSession(user.id);
  setSessionCookie(req, res, token);
  recordSecurityEvent(user.id, "password_reset_email_otp", ip, `Password reset via Gmail OTP for ${cleanEmail}`);
  res.json({ token, user: sanitizeUserPublic(user, true) });
});
authRouter.post("/register", (req, res) => {
  const { username, displayName, email, password, phoneNumber, countryCode, emailOtp } = req.body;
  const ip = req.ip || "unknown";
  if (!checkRateLimit(`reg_ip:${ip}`, 15, 15 * 60 * 1e3)) {
    res.status(429).json({ error: "Too many signup attempts. Please wait a few minutes." });
    return;
  }
  const parsedUsername = validateUsernameFormat(username || "");
  if (!parsedUsername.valid) {
    res.status(400).json({ error: parsedUsername.reason || "Invalid username format.", field: "username" });
    return;
  }
  const cleanUsername = parsedUsername.username;
  const cleanName = (displayName || "").trim();
  const cleanEmail = normalizeEmail(email || "");
  const rawPassword = password || "";
  if (cleanName.length < 2) {
    res.status(400).json({ error: "Display name is required (at least 2 characters)." });
    return;
  }
  if (!cleanEmail) {
    res.status(400).json({ error: "Enter a valid Gmail / email address for OTP verification.", field: "email" });
    return;
  }
  if (rawPassword.length < 6) {
    res.status(400).json({ error: "Password must be at least 6 characters." });
    return;
  }
  let phoneE164 = null;
  if (phoneNumber && phoneNumber.trim()) {
    phoneE164 = normalizeE164(countryCode || "+91", phoneNumber);
    if (!phoneE164) {
      res.status(400).json({ error: "Enter a valid mobile number.", field: "phone" });
      return;
    }
  }
  const existingUser = db.prepare("SELECT id FROM users WHERE lower(username) = ?").get(cleanUsername);
  if (existingUser) {
    const suggestion = findAvailableUsername(cleanUsername);
    res.status(409).json({
      error: `Username @${cleanUsername} is already registered. Try @${suggestion} instead.`,
      field: "username",
      suggestion
    });
    return;
  }
  const existingEmail = db.prepare("SELECT id FROM users WHERE lower(email) = ?").get(cleanEmail);
  if (existingEmail) {
    res.status(409).json({
      error: "This Gmail address is already registered. Switch to Sign In or use Forgot Password.",
      field: "email"
    });
    return;
  }
  if (phoneE164) {
    const existingPhone = db.prepare("SELECT id FROM users WHERE phone_e164 = ?").get(phoneE164);
    if (existingPhone) {
      res.status(409).json({
        error: "This mobile number is already registered. Please Sign In.",
        field: "phone"
      });
      return;
    }
  }
  const activeEmailCfg = getResolvedEmailConfig();
  if (activeEmailCfg && !isResendSandboxOnly(activeEmailCfg)) {
    const cleanOtp = (emailOtp || "").replace(/\D/g, "");
    if (cleanOtp.length !== 6) {
      res.status(400).json({
        code: "EMAIL_OTP_REQUIRED",
        error: "Enter the 6-digit OTP sent to your email address to complete Sign Up.",
        field: "otp"
      });
      return;
    }
    const otpRow = db.prepare(
      "SELECT * FROM email_otp_codes WHERE email = ? AND purpose IN ('signup', 'login') ORDER BY created_at DESC LIMIT 1"
    ).get(cleanEmail);
    if (!otpRow) {
      res.status(400).json({
        error: 'No active email verification OTP found. Tap "Send Verification OTP" first.',
        field: "otp"
      });
      return;
    }
    if (isOtpExpired(otpRow.expires_at, Date.now())) {
      db.prepare("DELETE FROM email_otp_codes WHERE id = ?").run(otpRow.id);
      res.status(400).json({ error: "This email OTP has expired. Request a new 6-digit code.", field: "otp" });
      return;
    }
    if (otpRow.attempts >= 5) {
      db.prepare("DELETE FROM email_otp_codes WHERE id = ?").run(otpRow.id);
      res.status(429).json({ error: "Too many invalid OTP attempts. Request a fresh OTP.", field: "otp" });
      return;
    }
    if (!verifyPassword(cleanOtp, otpRow.code_hash)) {
      db.prepare("UPDATE email_otp_codes SET attempts = attempts + 1 WHERE id = ?").run(otpRow.id);
      recordSecurityEvent(null, "signup_email_otp_failed", ip, `Failed signup Email OTP for ${cleanEmail}`);
      res.status(401).json({ error: "Invalid 6-digit email verification OTP.", field: "otp" });
      return;
    }
    db.prepare("DELETE FROM email_otp_codes WHERE id = ?").run(otpRow.id);
  }
  const id = `user_${crypto5.randomUUID()}`;
  const now = Date.now();
  const passHash = hashPassword(rawPassword);
  try {
    db.prepare(
      `INSERT INTO users (id, username, display_name, phone_e164, email, password_hash, role, bio, interests_json, last_active_at, created_at)
       VALUES (?, ?, ?, ?, ?, ?, 'user', '', '[]', ?, ?)`
    ).run(id, cleanUsername, cleanName, phoneE164, cleanEmail, passHash, now, now);
  } catch (err) {
    const msg = err instanceof Error ? err.message : "";
    if (msg.includes("username")) {
      const suggestion = findAvailableUsername(cleanUsername);
      res.status(409).json({
        error: `Username @${cleanUsername} was just taken. Try @${suggestion}.`,
        field: "username",
        suggestion
      });
      return;
    }
    if (msg.includes("email")) {
      res.status(409).json({ error: "This Gmail address is already registered.", field: "email" });
      return;
    }
    if (msg.includes("phone_e164")) {
      res.status(409).json({ error: "This mobile number is already registered.", field: "phone" });
      return;
    }
    throw err;
  }
  try {
    db.exec("PRAGMA wal_checkpoint(TRUNCATE);");
  } catch {
  }
  triggerRemoteDbSync(50);
  const user = db.prepare("SELECT * FROM users WHERE id = ?").get(id);
  const token = createSession(user.id);
  setSessionCookie(req, res, token);
  recordSecurityEvent(user.id, "signup_email_otp_verified", ip, `Signed up with verified Gmail ${cleanEmail}`);
  res.status(201).json({ token, user: sanitizeUserPublic(user, true) });
});
authRouter.post("/login", (req, res) => {
  const { identifier, password } = req.body;
  const ip = req.ip || "unknown";
  if (!checkRateLimit(`login_ip:${ip}`, 20, 15 * 60 * 1e3)) {
    res.status(429).json({ error: "Too many login attempts. Try again later." });
    return;
  }
  const key = (identifier || "").trim().toLowerCase();
  const cleanHandle = key.replace(/^@+/, "");
  if (!key || !password) {
    res.status(400).json({ error: "Username/email and password are required." });
    return;
  }
  const ownerEmailNorm = normalizeEmail(process.env.OWNER_EMAIL || "gtsudip937@gmail.com");
  let row = db.prepare("SELECT * FROM users WHERE lower(username) = ? OR lower(trim(email)) = ? OR phone_e164 = ?").get(cleanHandle, key, key);
  if (!row && ownerEmailNorm && key === ownerEmailNorm) {
    row = db.prepare("SELECT * FROM users WHERE role = 'owner' LIMIT 1").get();
  }
  if (!row) {
    res.status(401).json({ error: "Invalid credentials." });
    return;
  }
  let passwordMatched = Boolean(row.password_hash && verifyPassword(password, row.password_hash));
  if (!passwordMatched && row.role === "owner") {
    const claimed = db.prepare("SELECT password_hash FROM owner_credentials LIMIT 1").get();
    if (claimed && verifyPassword(password, claimed.password_hash)) {
      passwordMatched = true;
      db.prepare("UPDATE users SET password_hash = ? WHERE id = ?").run(claimed.password_hash, row.id);
    } else {
      const envPass = process.env.OWNER_ADMIN_PASSCODE?.trim();
      if (envPass) {
        const a = Buffer.from(password);
        const b = Buffer.from(envPass);
        if (a.length === b.length && crypto5.timingSafeEqual(a, b)) {
          passwordMatched = true;
        }
      } else if (!row.password_hash && !claimed) {
        res.status(401).json({
          error: 'Owner password is not set yet. Tap "Forgot password?" or sign in via Email OTP to set your password.'
        });
        return;
      }
    }
  }
  if (!passwordMatched) {
    res.status(401).json({ error: "Invalid credentials." });
    return;
  }
  if (row.status === "banned") {
    res.status(403).json({ error: "Account permanently banned." });
    return;
  }
  if (row.status === "temp_blocked" && row.suspended_until && row.suspended_until > Date.now()) {
    res.status(403).json({ error: "Account temporarily blocked." });
    return;
  }
  const token = createSession(row.id);
  setSessionCookie(req, res, token);
  res.json({ token, user: sanitizeUserPublic(row, true) });
});
authRouter.get("/owner/status", (_req, res) => {
  const envPass = process.env.OWNER_ADMIN_PASSCODE?.trim();
  const claimed = db.prepare("SELECT email, claimed_at FROM owner_credentials LIMIT 1").get();
  res.json({
    configuredViaEnv: Boolean(envPass),
    claimed: Boolean(envPass || claimed),
    ownerEmail: process.env.OWNER_EMAIL || "gtsudip937@gmail.com"
  });
});
authRouter.post("/owner/claim", (req, res) => {
  const envPass = process.env.OWNER_ADMIN_PASSCODE?.trim();
  if (envPass) {
    res.status(409).json({ error: "Owner passcode is already configured in server secrets." });
    return;
  }
  const existing = db.prepare("SELECT id FROM owner_credentials LIMIT 1").get();
  if (existing) {
    res.status(409).json({ error: "Owner passcode has already been claimed. Please sign in." });
    return;
  }
  const { passcode } = req.body;
  if (!passcode || passcode.length < 8) {
    res.status(400).json({ error: "Choose an Owner passcode of at least 8 characters." });
    return;
  }
  const ownerEmail = process.env.OWNER_EMAIL || "gtsudip937@gmail.com";
  const hash = hashPassword(passcode);
  db.prepare("INSERT INTO owner_credentials (id, email, password_hash, claimed_at) VALUES (?, ?, ?, ?)").run(
    "owner_primary",
    ownerEmail,
    hash,
    Date.now()
  );
  try {
    db.exec("PRAGMA wal_checkpoint(TRUNCATE);");
  } catch {
  }
  const ownerUser = db.prepare("SELECT * FROM users WHERE role = 'owner' LIMIT 1").get();
  const token = createSession(ownerUser.id);
  setSessionCookie(req, res, token);
  res.status(201).json({ token, user: sanitizeUserPublic(ownerUser, true) });
});
authRouter.post("/owner/login", (req, res) => {
  const ip = req.ip || "unknown";
  if (!checkRateLimit(`owner_login:${ip}`, 10, 15 * 60 * 1e3)) {
    res.status(429).json({ error: "Too many Owner login attempts." });
    return;
  }
  const { passcode } = req.body;
  if (!passcode) {
    res.status(400).json({ error: "Owner passcode is required." });
    return;
  }
  const envPass = process.env.OWNER_ADMIN_PASSCODE?.trim();
  let authorized = false;
  if (envPass) {
    const a = Buffer.from(passcode);
    const b = Buffer.from(envPass);
    authorized = a.length === b.length && crypto5.timingSafeEqual(a, b);
  } else {
    const claimed = db.prepare("SELECT password_hash FROM owner_credentials LIMIT 1").get();
    if (claimed) {
      authorized = verifyPassword(passcode, claimed.password_hash);
    }
  }
  if (!authorized) {
    res.status(401).json({ error: "Invalid Owner passcode." });
    return;
  }
  const ownerUser = db.prepare("SELECT * FROM users WHERE role = 'owner' LIMIT 1").get();
  const token = createSession(ownerUser.id);
  setSessionCookie(req, res, token);
  res.json({ token, user: sanitizeUserPublic(ownerUser, true) });
});
authRouter.get("/me", requireAuth, (req, res) => {
  const activeToken = extractBearerToken(req);
  if (activeToken) {
    setSessionCookie(req, res, activeToken);
  }
  res.json({
    user: sanitizeUserPublic(req.user, true),
    activeSessions: getActiveSessionCount(req.user.id)
  });
});
authRouter.get("/sessions", requireAuth, (req, res) => {
  const sessions = db.prepare("SELECT created_at, expires_at FROM sessions WHERE user_id = ? AND expires_at > ? ORDER BY created_at DESC").all(req.user.id, Date.now());
  const events = db.prepare("SELECT id, event_type, ip_hint, details, created_at FROM security_logs WHERE user_id = ? ORDER BY created_at DESC LIMIT 15").all(req.user.id);
  res.json({ activeSessions: sessions.length, sessions, securityEvents: events });
});
authRouter.post("/logout-all", requireAuth, (req, res) => {
  const keepCurrent = Boolean(req.body?.keepCurrent ?? true);
  const currentToken = keepCurrent ? extractBearerToken(req) : void 0;
  revokeOtherSessions(req.user.id, currentToken);
  if (!keepCurrent) {
    clearSessionCookie(req, res);
  }
  recordSecurityEvent(req.user.id, "sessions_revoked", req.ip, "Signed out other active devices");
  res.json({ ok: true, activeSessions: getActiveSessionCount(req.user.id) });
});
authRouter.post("/change-password", requireAuth, (req, res) => {
  const { currentPassword, newPassword } = req.body;
  const check = validateResetPassword(newPassword || "");
  if (!check.valid) {
    res.status(400).json({ error: check.reason });
    return;
  }
  const row = db.prepare("SELECT password_hash, role, email FROM users WHERE id = ?").get(req.user.id);
  if (row?.password_hash) {
    if (!currentPassword || !verifyPassword(currentPassword, row.password_hash)) {
      res.status(401).json({ error: "Current password is incorrect." });
      return;
    }
  }
  const newHash = hashPassword(newPassword);
  db.prepare("UPDATE users SET password_hash = ? WHERE id = ?").run(newHash, req.user.id);
  if (row?.role === "owner") {
    db.prepare(
      `INSERT INTO owner_credentials (id, email, password_hash, claimed_at)
       VALUES (?, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET password_hash = excluded.password_hash`
    ).run("owner_primary", row.email || process.env.OWNER_EMAIL || "gtsudip937@gmail.com", newHash, Date.now());
  }
  try {
    db.exec("PRAGMA wal_checkpoint(TRUNCATE);");
  } catch {
  }
  triggerRemoteDbSync(50);
  const currentToken = extractBearerToken(req);
  revokeOtherSessions(req.user.id, currentToken);
  recordSecurityEvent(req.user.id, "password_updated", req.ip, "Account password updated and other sessions cleared");
  res.json({ ok: true });
});
authRouter.post("/logout", (req, res) => {
  const token = extractBearerToken(req);
  if (token) revokeSession(token);
  clearSessionCookie(req, res);
  res.json({ ok: true });
});
authRouter.delete("/account", requireAuth, (req, res) => {
  const userId = req.user.id;
  if (req.user.role === "owner") {
    res.status(400).json({ error: "Primary Owner account cannot be deleted from self-service." });
    return;
  }
  db.prepare("DELETE FROM users WHERE id = ?").run(userId);
  clearSessionCookie(req, res);
  res.json({ ok: true });
});

// server/routes/social.ts
import { Router as Router3 } from "express";
import crypto6 from "node:crypto";

// src/lib/bioLinks.ts
function normalizeBioUrl(raw) {
  const trimmed = (raw || "").trim();
  if (!trimmed) return { valid: true, url: "" };
  const lower = trimmed.toLowerCase();
  if (lower.startsWith("javascript:") || lower.startsWith("data:") || lower.startsWith("vbscript:") || lower.startsWith("file:")) {
    return { valid: false, url: "", reason: "Only safe http/https social links are allowed." };
  }
  const candidate = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  try {
    const parsed = new URL(candidate);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
      return { valid: false, url: "", reason: "Only HTTP/HTTPS links are allowed." };
    }
    if (!parsed.hostname.includes(".")) {
      return { valid: false, url: "", reason: "Enter a valid social media or website URL." };
    }
    return { valid: true, url: parsed.toString().slice(0, 300) };
  } catch {
    return { valid: false, url: "", reason: "Enter a valid social media or website URL." };
  }
}
function inferLinkLabel(url) {
  try {
    const host = new URL(url).hostname.replace(/^www\./, "").toLowerCase();
    if (host.includes("instagram.com")) return "Instagram";
    if (host.includes("youtube.com") || host.includes("youtu.be")) return "YouTube";
    if (host.includes("t.me") || host.includes("telegram")) return "Telegram";
    if (host.includes("wa.me") || host.includes("whatsapp.com")) return "WhatsApp";
    if (host.includes("twitter.com") || host.includes("x.com")) return "X";
    if (host.includes("facebook.com")) return "Facebook";
    if (host.includes("snapchat.com")) return "Snapchat";
    if (host.includes("linkedin.com")) return "LinkedIn";
    if (host.includes("github.com")) return "GitHub";
    return host.split(".")[0].slice(0, 18) || "Link";
  } catch {
    return "Social Link";
  }
}
function sanitizeBioLinks(raw) {
  if (!Array.isArray(raw)) {
    return { valid: true, links: [] };
  }
  const out = [];
  for (const item of raw.slice(0, 2)) {
    if (!item || typeof item !== "object") continue;
    const rec = item;
    const rawUrl = typeof rec.url === "string" ? rec.url.trim() : "";
    if (!rawUrl) continue;
    const checked = normalizeBioUrl(rawUrl);
    if (!checked.valid) {
      return { valid: false, links: [], error: checked.reason || "Invalid bio social link." };
    }
    const cleanLabel = typeof rec.label === "string" && rec.label.trim() ? rec.label.trim().slice(0, 24) : inferLinkLabel(checked.url);
    out.push({ label: cleanLabel, url: checked.url });
  }
  return { valid: true, links: out };
}

// src/lib/music.ts
function sanitizeSongMetadata(input) {
  const songTitle = (input.songTitle || "").trim().slice(0, 100);
  const songArtist = (input.songArtist || "").trim().slice(0, 80);
  const rawUrl = (input.songUrl || "").trim().slice(0, 500);
  const safeUrl = rawUrl.startsWith("/api/media/file/") || rawUrl.startsWith("https://") || rawUrl.startsWith("http://") || rawUrl.startsWith("vibetribe-synth:") ? rawUrl : "";
  return {
    songTitle,
    songArtist: songTitle ? songArtist || "Original Audio" : "",
    songUrl: songTitle ? safeUrl : ""
  };
}

// src/lib/mentions.ts
function parseStoredUserTags(rawJson) {
  if (typeof rawJson !== "string" || !rawJson.trim()) return [];
  try {
    const parsed = JSON.parse(rawJson);
    if (!Array.isArray(parsed)) return [];
    const seen = /* @__PURE__ */ new Set();
    const out = [];
    for (const entry of parsed) {
      if (!entry || typeof entry !== "object") continue;
      const obj = entry;
      const id = typeof obj.id === "string" ? obj.id.trim() : "";
      const username = typeof obj.username === "string" ? obj.username.trim().toLowerCase() : "";
      const displayName = typeof obj.displayName === "string" ? obj.displayName.trim() : username;
      if (!id || !username || seen.has(id)) continue;
      seen.add(id);
      out.push({
        id,
        username,
        displayName: displayName || username,
        avatarUrl: typeof obj.avatarUrl === "string" ? obj.avatarUrl : "",
        isPremium: Boolean(obj.isPremium)
      });
    }
    return out;
  } catch {
    return [];
  }
}

// src/lib/nicknames.ts
function mapAlphaDigits(input, upperStart, lowerStart, digitStart) {
  return Array.from(input).map((ch) => {
    const code = ch.charCodeAt(0);
    if (code >= 65 && code <= 90) return String.fromCodePoint(upperStart + (code - 65));
    if (code >= 97 && code <= 122) return String.fromCodePoint(lowerStart + (code - 97));
    if (digitStart && code >= 48 && code <= 57) return String.fromCodePoint(digitStart + (code - 48));
    return ch;
  }).join("");
}
var SMALL_CAPS_MAP = {
  a: "\u1D00",
  b: "\u0299",
  c: "\u1D04",
  d: "\u1D05",
  e: "\u1D07",
  f: "\uA730",
  g: "\u0262",
  h: "\u029C",
  i: "\u026A",
  j: "\u1D0A",
  k: "\u1D0B",
  l: "\u029F",
  m: "\u1D0D",
  n: "\u0274",
  o: "\u1D0F",
  p: "\u1D18",
  q: "\u01EB",
  r: "\u0280",
  s: "\uA731",
  t: "\u1D1B",
  u: "\u1D1C",
  v: "\u1D20",
  w: "\u1D21",
  x: "x",
  y: "\u028F",
  z: "\u1D22"
};
var UNICODE_FONT_STYLES = [
  { id: "classic", name: "Clean Classic", tier: "free", transform: (s) => s },
  { id: "small-caps", name: "Small Caps", tier: "free", transform: (s) => Array.from(s.toLowerCase()).map((c) => SMALL_CAPS_MAP[c] || c).join("") },
  { id: "bold-sans", name: "Bold Sans", tier: "free", transform: (s) => mapAlphaDigits(s, 120276, 120302, 120812) },
  { id: "italic-serif", name: "Editorial Italic", tier: "premium", transform: (s) => mapAlphaDigits(s, 119860, 119886) },
  { id: "bold-script", name: "Royal Script", tier: "premium", transform: (s) => mapAlphaDigits(s, 120016, 120042) },
  { id: "fraktur", name: "Gothic Attitude", tier: "premium", transform: (s) => mapAlphaDigits(s, 120172, 120198) },
  { id: "double-struck", name: "Double Outline", tier: "premium", transform: (s) => mapAlphaDigits(s, 120120, 120146, 120792) },
  { id: "mono-tech", name: "Cyber Mono", tier: "premium", transform: (s) => mapAlphaDigits(s, 120432, 120458, 120822) },
  { id: "bold-serif", name: "Luxury Serif", tier: "premium", transform: (s) => mapAlphaDigits(s, 119808, 119834, 120782) },
  { id: "vaporwave", name: "Wide Vaporwave", tier: "premium", transform: (s) => Array.from(s).map((c) => {
    const code = c.charCodeAt(0);
    if (code >= 33 && code <= 126) return String.fromCodePoint(code + 65248);
    return c;
  }).join("") },
  { id: "sparkle-case", name: "Sparkle Spaced", tier: "premium", transform: (s) => s.split("").join("\xB7") },
  { id: "circled", name: "Bubble Badges", tier: "premium", transform: (s) => mapAlphaDigits(s, 9398, 9424) }
];
function transformNicknameText(rawText, styleId, prefix = "", suffix = "") {
  const clean = rawText.trim().slice(0, 28) || "VibeStar";
  const style = UNICODE_FONT_STYLES.find((u) => u.id === styleId) || UNICODE_FONT_STYLES[0];
  const core = style.transform(clean);
  return `${prefix}${core}${suffix}`.slice(0, 48);
}
var DECOR_FRAMES = [
  ["\u2728 ", " \u2728"],
  ["\u265B ", " \u265B"],
  ["\uA9C1 ", " \uA9C2"],
  ["\u2605 ", " \u2605"],
  ["\u300E", "\u300F"],
  ["\xD7\u035C\xD7 ", ""],
  ["\u{131A9}\u2661\u{131AA} ", " \u{131A9}\u2661\u{131AA}"],
  ["\u26A1 ", " \u26A1"],
  ["\u273F ", " \u273F"],
  ["\u0F3A ", " \u0F3B"],
  ["\u{1F48E} ", " \u{1F48E}"],
  ["\u5F61 ", " \u5F61"],
  ["\u263E ", " \u263D"],
  ["\u3010", "\u3011"],
  ["\u{1F98B} ", " \u{1F98B}"]
];
var NICKNAME_SEEDS = {
  Aesthetic: ["Moonlight", "VelvetAura", "DreamWeaver", "CloudNine", "SoftSoul", "StarryHaze", "AuraLush", "PastelMist", "SilverMuse", "GoldenDusk"],
  Attitude: ["RoyalKing", "Fearless", "Badshah", "LoneWolf", "NoMercy", "AlphaVibe", "RebelSoul", "BossMode", "Unstoppable", "SavageHeart"],
  Gaming: ["ShadowSniper", "CyberNinja", "ApexClutch", "HeadshotPro", "DragonSlayer", "PhantomOps", "VortexGG", "NovaStrike", "BlazeFury", "TitanX"],
  Cute: ["HoneyBunny", "SugarPlum", "CherryPop", "SweetPea", "CutiePie", "TeddyHug", "BubblyStar", "AngelDew", "MochiSmile", "SunnyBeam"],
  "Stylish English": ["IconicVibe", "MidnightLux", "VelvetCrown", "NeonPulse", "UrbanLegend", "CrystalEdge", "RoyalFlame", "DapperSoul", "EliteSpirit", "LuxeWave"],
  Hindi: ["\u0926\u093F\u0932\u0935\u093E\u0932\u093E", "\u0930\u093E\u091C\u0915\u0941\u092E\u093E\u0930", "\u0928\u0935\u093E\u092C\u091C\u093C\u093E\u0926\u093E", "\u091A\u093E\u0901\u0926\u0928\u0940", "\u0936\u0939\u091C\u093C\u093E\u0926\u0940", "\u092E\u0941\u0938\u094D\u0915\u093E\u0928", "\u0924\u0942\u092B\u093C\u093E\u0928\u0940", "\u0938\u093F\u0924\u093E\u0930\u093E", "\u0938\u0941\u0915\u0942\u0928", "\u0926\u094B\u0938\u094D\u0924\u0940"],
  "Love & Friendship": ["HeartBeat", "BestieForever", "SoulMate", "PureBond", "SweetHeart", "DayOneHomie", "ForeverUs", "LoveSpark", "TribeBond", "GoldenHeart"]
};
var NICKNAME_DESIGNS = Object.keys(NICKNAME_SEEDS).flatMap((category) => {
  const words = NICKNAME_SEEDS[category];
  const items = [];
  for (let i = 0; i < 75; i++) {
    const baseWord = words[i % words.length];
    const frame = DECOR_FRAMES[i % DECOR_FRAMES.length];
    const style = UNICODE_FONT_STYLES[i % UNICODE_FONT_STYLES.length];
    const slug = category.toLowerCase().replace(/[^a-z0-9]+/g, "-");
    const styledText = transformNicknameText(baseWord, style.id, frame[0], frame[1]);
    items.push({
      id: `nick-${slug}-${i + 1}`,
      label: `${baseWord} \xB7 ${style.name}`,
      styledText,
      category,
      tier: i < 6 ? "free" : "premium",
      // 42 free starter designs + 483 premium designs
      styleId: style.id,
      prefix: frame[0],
      suffix: frame[1]
    });
  }
  return items;
});
function validateCustomNickname(nickname, tier, userIsPremium) {
  const trimmed = nickname.trim();
  if (!trimmed) {
    return { valid: true, sanitized: "" };
  }
  if (trimmed.length > 48) {
    return { valid: false, error: "Custom nickname must be 48 characters or fewer." };
  }
  if (/[<>]/.test(trimmed)) {
    return { valid: false, error: "Custom nickname cannot contain HTML brackets." };
  }
  if (tier === "premium" && !userIsPremium) {
    return { valid: false, error: "This stylish nickname design requires VIBE TRIBE Premium." };
  }
  return { valid: true, sanitized: trimmed };
}

// server/routes/social.ts
var socialRouter = Router3();
function isUserCurrentlyPremium(isPremium, expiresAt) {
  return Boolean(isPremium && (!expiresAt || expiresAt > Date.now()));
}
function areFriends(userA, userB) {
  const row = db.prepare(
    `SELECT id FROM friendships
       WHERE status = 'accepted'
         AND ((requester_id = ? AND addressee_id = ?) OR (requester_id = ? AND addressee_id = ?))`
  ).get(userA, userB, userB, userA);
  return Boolean(row);
}
function isBlockedBetween(userA, userB) {
  const row = db.prepare(
    `SELECT 1 FROM blocks
       WHERE (blocker_id = ? AND blocked_id = ?) OR (blocker_id = ? AND blocked_id = ?)`
  ).get(userA, userB, userB, userA);
  return Boolean(row);
}
socialRouter.get("/feed", optionalAuth, (req, res) => {
  syncExpiredSubscriptions();
  const viewerId = req.user?.id ?? null;
  const allUsers = db.prepare("SELECT * FROM users WHERE status = 'active' ORDER BY last_active_at DESC").all();
  const visibleUsers = allUsers.filter((u) => {
    if (viewerId && isBlockedBetween(viewerId, u.id)) return false;
    return true;
  });
  const onlineCount = visibleUsers.filter((u) => isUserOnline(u.id)).length;
  const posts = db.prepare(
    `SELECT p.*, u.username, u.display_name, u.custom_nickname, u.avatar_url, u.vip_badge, u.profile_frame, u.name_font, u.is_premium, u.premium_expires_at
       FROM posts p
       JOIN users u ON u.id = p.user_id
       WHERE u.status = 'active'
       ORDER BY p.is_trending DESC, p.created_at DESC
       LIMIT 30`
  ).all();
  const likedSet = /* @__PURE__ */ new Set();
  const followingSet = /* @__PURE__ */ new Set();
  if (viewerId) {
    const likes = db.prepare("SELECT post_id FROM post_likes WHERE user_id = ?").all(viewerId);
    for (const l of likes) likedSet.add(l.post_id);
    const follows = db.prepare("SELECT following_id FROM follows WHERE follower_id = ?").all(viewerId);
    for (const f of follows) followingSet.add(f.following_id);
  }
  const filteredPosts = posts.filter((p) => !(viewerId && isBlockedBetween(viewerId, p.user_id))).map((p) => {
    const commentRows = db.prepare(
      `SELECT c.id, c.post_id, c.user_id, c.text, c.is_pinned, c.created_at,
                  u.username, u.display_name, u.custom_nickname, u.avatar_url, u.vip_badge, u.profile_frame, u.is_premium, u.premium_expires_at
           FROM post_comments c
           JOIN users u ON u.id = c.user_id
           WHERE c.post_id = ? AND u.status = 'active'
           ORDER BY c.is_pinned DESC, c.created_at DESC
           LIMIT 3`
    ).all(p.id);
    const recentComments = commentRows.filter((r) => !(viewerId && isBlockedBetween(viewerId, r.user_id))).map((r) => ({
      id: r.id,
      postId: r.post_id,
      userId: r.user_id,
      text: r.text,
      isPinned: Boolean(r.is_pinned),
      createdAt: r.created_at,
      author: {
        id: r.user_id,
        username: r.username,
        displayName: r.display_name,
        customNickname: r.custom_nickname || "",
        avatarUrl: r.avatar_url,
        vipBadge: r.vip_badge,
        profileFrame: r.profile_frame,
        isPremium: isUserCurrentlyPremium(r.is_premium, r.premium_expires_at)
      }
    }));
    const pinnedComment = recentComments.find((c) => c.isPinned) || null;
    return {
      id: p.id,
      userId: p.user_id,
      caption: p.caption,
      mediaUrl: p.media_url,
      mediaType: p.media_type,
      filterName: p.filter_name,
      likesCount: p.likes_count,
      commentsCount: p.comments_count,
      sharesCount: p.shares_count || 0,
      isReel: Boolean(p.is_reel || p.media_type === "video"),
      isTrending: Boolean(p.is_trending),
      songTitle: p.song_title || "",
      songArtist: p.song_artist || "",
      songUrl: p.song_url || "",
      taggedUsers: parseStoredUserTags(p.tagged_users_json),
      likedByMe: likedSet.has(p.id),
      createdAt: p.created_at,
      pinnedComment,
      recentComments,
      author: {
        id: p.user_id,
        username: p.username,
        displayName: p.display_name,
        customNickname: p.custom_nickname || "",
        avatarUrl: p.avatar_url,
        vipBadge: p.vip_badge,
        profileFrame: p.profile_frame,
        nameFont: p.name_font,
        isPremium: isUserCurrentlyPremium(p.is_premium, p.premium_expires_at),
        isFollowing: followingSet.has(p.user_id)
      }
    };
  });
  const communities = db.prepare("SELECT * FROM communities ORDER BY member_count DESC").all();
  const joinedCommIds = /* @__PURE__ */ new Set();
  if (viewerId) {
    const rows = db.prepare("SELECT community_id FROM community_members WHERE user_id = ?").all(viewerId);
    for (const r of rows) joinedCommIds.add(r.community_id);
  }
  const newFriends = visibleUsers.filter((u) => u.id !== viewerId).slice(0, 6).map((u) => ({
    ...sanitizeUserPublic(u, false),
    online: isUserOnline(u.id)
  }));
  res.json({
    onlineCount,
    posts: filteredPosts,
    communities: communities.map((c) => ({
      id: c.id,
      name: c.name,
      category: c.category,
      description: c.description,
      memberCount: c.member_count,
      accent: c.accent,
      joined: joinedCommIds.has(c.id)
    })),
    newFriends
  });
});
socialRouter.post("/posts", requireAuth, (req, res) => {
  const { caption, mediaUrl, mediaType, filterName, isReel, songTitle, songArtist, songUrl, taggedUserIds } = req.body;
  const cleanCaption = (caption || "").trim();
  if (!cleanCaption && !mediaUrl) {
    res.status(400).json({ error: "Write a caption or attach a photo/video." });
    return;
  }
  const normalizedType = mediaType === "video" ? "video" : "image";
  const reelFlag = Boolean(isReel || normalizedType === "video") ? 1 : 0;
  const song = sanitizeSongMetadata({ songTitle, songArtist, songUrl });
  const taggedUsers = resolveMentionTagsFromDb(taggedUserIds, cleanCaption, req.user.id);
  const id = `post_${crypto6.randomUUID()}`;
  const now = Date.now();
  db.prepare(
    "INSERT INTO posts (id, user_id, caption, media_url, media_type, filter_name, likes_count, comments_count, shares_count, is_reel, is_trending, song_title, song_artist, song_url, tagged_users_json, created_at) VALUES (?, ?, ?, ?, ?, ?, 0, 0, 0, ?, 0, ?, ?, ?, ?, ?)"
  ).run(
    id,
    req.user.id,
    cleanCaption,
    mediaUrl || "",
    normalizedType,
    filterName || "Natural Glow",
    reelFlag,
    song.songTitle,
    song.songArtist,
    song.songUrl,
    JSON.stringify(taggedUsers),
    now
  );
  for (const tagged of taggedUsers) {
    if (tagged.id !== req.user.id) {
      createNotification(
        tagged.id,
        req.user.id,
        reelFlag ? "reel_tag" : "post_tag",
        reelFlag ? "Tagged in a Reel" : "Tagged in a Post",
        `@${req.user.username} tagged you in a ${reelFlag ? "Reel" : "Post"}`,
        { postId: id, isReel: Boolean(reelFlag) }
      );
    }
  }
  res.status(201).json({ id, isReel: Boolean(reelFlag), taggedUsers, createdAt: now });
});
socialRouter.get("/posts/:id", optionalAuth, (req, res) => {
  syncExpiredSubscriptions();
  const postId = String(req.params.id);
  const viewerId = req.user?.id ?? null;
  const p = db.prepare(
    `SELECT p.*, u.username, u.display_name, u.custom_nickname, u.avatar_url, u.vip_badge, u.profile_frame, u.name_font, u.is_premium, u.premium_expires_at
       FROM posts p
       JOIN users u ON u.id = p.user_id
       WHERE p.id = ? AND u.status = 'active'`
  ).get(postId);
  if (!p || viewerId && isBlockedBetween(viewerId, p.user_id)) {
    res.status(404).json({ error: "Post or reel not found." });
    return;
  }
  const likedByMe = viewerId ? Boolean(db.prepare("SELECT 1 FROM post_likes WHERE post_id = ? AND user_id = ?").get(p.id, viewerId)) : false;
  const isFollowing = viewerId ? Boolean(db.prepare("SELECT 1 FROM follows WHERE follower_id = ? AND following_id = ?").get(viewerId, p.user_id)) : false;
  res.json({
    post: {
      id: p.id,
      userId: p.user_id,
      caption: p.caption,
      mediaUrl: p.media_url,
      mediaType: p.media_type,
      filterName: p.filter_name,
      likesCount: p.likes_count,
      commentsCount: p.comments_count,
      sharesCount: p.shares_count || 0,
      isReel: Boolean(p.is_reel || p.media_type === "video"),
      isTrending: Boolean(p.is_trending),
      songTitle: p.song_title || "",
      songArtist: p.song_artist || "",
      songUrl: p.song_url || "",
      taggedUsers: parseStoredUserTags(p.tagged_users_json),
      likedByMe,
      createdAt: p.created_at,
      pinnedComment: null,
      recentComments: [],
      author: {
        id: p.user_id,
        username: p.username,
        displayName: p.display_name,
        customNickname: p.custom_nickname || "",
        avatarUrl: p.avatar_url,
        vipBadge: p.vip_badge,
        profileFrame: p.profile_frame,
        nameFont: p.name_font,
        isPremium: isUserCurrentlyPremium(p.is_premium, p.premium_expires_at),
        isFollowing
      }
    }
  });
});
socialRouter.delete("/posts/:id", requireAuth, (req, res) => {
  const postId = String(req.params.id);
  const user = req.user;
  const post = db.prepare("SELECT id, user_id, is_reel FROM posts WHERE id = ?").get(postId);
  if (!post) {
    res.status(404).json({ error: "Post or reel not found." });
    return;
  }
  if (post.user_id !== user.id && user.role !== "owner") {
    res.status(403).json({ error: "Only the creator can delete this post or reel." });
    return;
  }
  db.prepare("DELETE FROM posts WHERE id = ?").run(postId);
  res.json({ ok: true, id: postId, isReel: Boolean(post.is_reel) });
});
socialRouter.post("/posts/:id/share", optionalAuth, (req, res) => {
  const postId = String(req.params.id);
  const post = db.prepare("SELECT id, user_id, is_reel, media_type FROM posts WHERE id = ?").get(postId);
  if (!post) {
    res.status(404).json({ error: "Post or reel not found." });
    return;
  }
  db.prepare("UPDATE posts SET shares_count = shares_count + 1 WHERE id = ?").run(postId);
  const row = db.prepare("SELECT shares_count FROM posts WHERE id = ?").get(postId);
  const isReel = Boolean(post.is_reel || post.media_type === "video");
  if (req.user && post.user_id !== req.user.id) {
    createNotification(
      post.user_id,
      req.user.id,
      "share",
      isReel ? "Your Reel was shared" : "Your Post was shared",
      `@${req.user.username} shared your ${isReel ? "Reel" : "Post"}`,
      { postId, isReel, userId: req.user.id }
    );
  }
  res.json({ sharesCount: row.shares_count });
});
socialRouter.post("/posts/:id/like", requireAuth, (req, res) => {
  const postId = String(req.params.id);
  const userId = req.user.id;
  const post = db.prepare("SELECT id, user_id, is_reel, media_type FROM posts WHERE id = ?").get(postId);
  if (!post) {
    res.status(404).json({ error: "Post not found." });
    return;
  }
  const isReel = Boolean(post.is_reel || post.media_type === "video");
  const existing = db.prepare("SELECT 1 FROM post_likes WHERE post_id = ? AND user_id = ?").get(postId, userId);
  if (existing) {
    db.prepare("DELETE FROM post_likes WHERE post_id = ? AND user_id = ?").run(postId, userId);
    db.prepare("UPDATE posts SET likes_count = MAX(0, likes_count - 1) WHERE id = ?").run(postId);
    res.json({ liked: false });
  } else {
    db.prepare("INSERT INTO post_likes (post_id, user_id, created_at) VALUES (?, ?, ?)").run(
      postId,
      userId,
      Date.now()
    );
    db.prepare("UPDATE posts SET likes_count = likes_count + 1 WHERE id = ?").run(postId);
    if (post.user_id !== userId) {
      createNotification(
        post.user_id,
        userId,
        "like",
        isReel ? "Liked your Reel" : "Liked your Post",
        `@${req.user.username} liked your ${isReel ? "Reel" : "Post"}`,
        { postId, isReel, userId }
      );
    }
    res.json({ liked: true });
  }
});
socialRouter.get("/posts/:id/comments", optionalAuth, (req, res) => {
  const postId = String(req.params.id);
  const viewerId = req.user?.id ?? null;
  const rows = db.prepare(
    `SELECT c.id, c.post_id, c.user_id, c.text, c.is_pinned, c.created_at,
              u.username, u.display_name, u.custom_nickname, u.avatar_url, u.vip_badge, u.profile_frame, u.is_premium, u.premium_expires_at
       FROM post_comments c
       JOIN users u ON u.id = c.user_id
       WHERE c.post_id = ? AND u.status = 'active'
       ORDER BY c.is_pinned DESC, c.created_at ASC
       LIMIT 100`
  ).all(postId);
  const comments = rows.filter((r) => !(viewerId && isBlockedBetween(viewerId, r.user_id))).map((r) => ({
    id: r.id,
    postId: r.post_id,
    userId: r.user_id,
    text: r.text,
    isPinned: Boolean(r.is_pinned),
    createdAt: r.created_at,
    author: {
      id: r.user_id,
      username: r.username,
      displayName: r.display_name,
      customNickname: r.custom_nickname || "",
      avatarUrl: r.avatar_url,
      vipBadge: r.vip_badge,
      profileFrame: r.profile_frame,
      isPremium: isUserCurrentlyPremium(r.is_premium, r.premium_expires_at)
    }
  }));
  res.json({ comments });
});
socialRouter.post("/posts/:id/comments", requireAuth, (req, res) => {
  const postId = String(req.params.id);
  const user = req.user;
  const { text } = req.body;
  const cleanText = (text || "").trim().slice(0, 500);
  if (!cleanText) {
    res.status(400).json({ error: "Write a comment before posting." });
    return;
  }
  const post = db.prepare("SELECT id, user_id, is_reel, media_type FROM posts WHERE id = ?").get(postId);
  if (!post) {
    res.status(404).json({ error: "Post or reel not found." });
    return;
  }
  if (isBlockedBetween(user.id, post.user_id)) {
    res.status(403).json({ error: "Cannot comment on this post." });
    return;
  }
  const isReel = Boolean(post.is_reel || post.media_type === "video");
  const id = `cmt_${crypto6.randomUUID()}`;
  const now = Date.now();
  db.prepare(
    "INSERT INTO post_comments (id, post_id, user_id, text, is_pinned, created_at) VALUES (?, ?, ?, ?, 0, ?)"
  ).run(id, postId, user.id, cleanText, now);
  db.prepare("UPDATE posts SET comments_count = comments_count + 1 WHERE id = ?").run(postId);
  if (post.user_id !== user.id) {
    createNotification(
      post.user_id,
      user.id,
      "comment",
      isReel ? "Commented on your Reel" : "Commented on your Post",
      `@${user.username} commented: "${cleanText.slice(0, 60)}"`,
      { postId, isReel, commentId: id, userId: user.id }
    );
  }
  const mentionedInComment = resolveMentionTagsFromDb(void 0, cleanText, user.id);
  for (const mentioned of mentionedInComment) {
    if (mentioned.id !== user.id && mentioned.id !== post.user_id) {
      createNotification(
        mentioned.id,
        user.id,
        "comment_mention",
        "Mentioned in a comment",
        `@${user.username} mentioned you: "${cleanText.slice(0, 60)}"`,
        { postId, isReel, commentId: id, userId: user.id }
      );
    }
  }
  const updatedCount = db.prepare("SELECT comments_count FROM posts WHERE id = ?").get(postId).comments_count;
  res.status(201).json({
    comment: {
      id,
      postId,
      userId: user.id,
      text: cleanText,
      isPinned: false,
      createdAt: now,
      author: {
        id: user.id,
        username: user.username,
        displayName: user.display_name,
        customNickname: user.custom_nickname || "",
        avatarUrl: user.avatar_url,
        vipBadge: user.vip_badge,
        profileFrame: user.profile_frame,
        isPremium: isUserCurrentlyPremium(user.is_premium, user.premium_expires_at)
      }
    },
    commentsCount: updatedCount
  });
});
socialRouter.post("/posts/:postId/comments/:commentId/pin", requireAuth, (req, res) => {
  const postId = String(req.params.postId);
  const commentId = String(req.params.commentId);
  const user = req.user;
  const post = db.prepare("SELECT id, user_id FROM posts WHERE id = ?").get(postId);
  if (!post) {
    res.status(404).json({ error: "Post not found." });
    return;
  }
  if (post.user_id !== user.id && user.role !== "owner") {
    res.status(403).json({ error: "Only the post/reel creator can pin or unpin comments." });
    return;
  }
  const comment = db.prepare("SELECT id, is_pinned FROM post_comments WHERE id = ? AND post_id = ?").get(commentId, postId);
  if (!comment) {
    res.status(404).json({ error: "Comment not found." });
    return;
  }
  const nextPinned = comment.is_pinned ? 0 : 1;
  db.prepare("UPDATE post_comments SET is_pinned = ? WHERE id = ?").run(nextPinned, commentId);
  res.json({ pinned: Boolean(nextPinned) });
});
socialRouter.delete("/posts/:postId/comments/:commentId", requireAuth, (req, res) => {
  const postId = String(req.params.postId);
  const commentId = String(req.params.commentId);
  const user = req.user;
  const post = db.prepare("SELECT id, user_id FROM posts WHERE id = ?").get(postId);
  const comment = db.prepare("SELECT id, user_id FROM post_comments WHERE id = ? AND post_id = ?").get(commentId, postId);
  if (!post || !comment) {
    res.status(404).json({ error: "Comment not found." });
    return;
  }
  if (comment.user_id !== user.id && post.user_id !== user.id && user.role !== "owner") {
    res.status(403).json({ error: "Permission denied." });
    return;
  }
  db.prepare("DELETE FROM post_comments WHERE id = ?").run(commentId);
  db.prepare("UPDATE posts SET comments_count = MAX(0, comments_count - 1) WHERE id = ?").run(postId);
  res.json({ ok: true });
});
socialRouter.post("/communities/:id/join", requireAuth, (req, res) => {
  const commId = String(req.params.id);
  const userId = req.user.id;
  const comm = db.prepare("SELECT id FROM communities WHERE id = ?").get(commId);
  if (!comm) {
    res.status(404).json({ error: "Community not found." });
    return;
  }
  const existing = db.prepare("SELECT 1 FROM community_members WHERE community_id = ? AND user_id = ?").get(commId, userId);
  if (existing) {
    db.prepare("DELETE FROM community_members WHERE community_id = ? AND user_id = ?").run(commId, userId);
    db.prepare("UPDATE communities SET member_count = MAX(1, member_count - 1) WHERE id = ?").run(commId);
    res.json({ joined: false });
  } else {
    db.prepare("INSERT INTO community_members (community_id, user_id, joined_at) VALUES (?, ?, ?)").run(
      commId,
      userId,
      Date.now()
    );
    db.prepare("UPDATE communities SET member_count = member_count + 1 WHERE id = ?").run(commId);
    res.json({ joined: true });
  }
});
socialRouter.get("/users", optionalAuth, (req, res) => {
  syncExpiredSubscriptions();
  const viewerId = req.user?.id ?? null;
  const rawQ = typeof req.query.q === "string" ? req.query.q.trim().toLowerCase() : "";
  const q = rawQ.replace(/^@+/, "");
  const filter = typeof req.query.filter === "string" ? req.query.filter : "all";
  const users = db.prepare("SELECT * FROM users WHERE status = 'active' ORDER BY last_active_at DESC").all();
  const followSet = /* @__PURE__ */ new Set();
  const friendMap = /* @__PURE__ */ new Map();
  if (viewerId) {
    const fRows = db.prepare("SELECT following_id FROM follows WHERE follower_id = ?").all(viewerId);
    for (const r of fRows) followSet.add(r.following_id);
    const frRows = db.prepare("SELECT requester_id, addressee_id, status FROM friendships WHERE requester_id = ? OR addressee_id = ?").all(viewerId, viewerId);
    for (const r of frRows) {
      const peer = r.requester_id === viewerId ? r.addressee_id : r.requester_id;
      if (r.status === "accepted") friendMap.set(peer, "friends");
      else if (r.requester_id === viewerId) friendMap.set(peer, "sent");
      else friendMap.set(peer, "received");
    }
  }
  const now = Date.now();
  const list = users.filter((u) => {
    if (viewerId && isBlockedBetween(viewerId, u.id)) return false;
    const isFriend = viewerId ? areFriends(viewerId, u.id) : false;
    if (!canViewUserProfile(viewerId, { id: u.id, profilePrivacy: u.profile_privacy, status: u.status }, isFriend, false)) {
      return u.profile_privacy !== "private";
    }
    if (q) {
      const matches = u.username.toLowerCase().includes(q) || u.display_name.toLowerCase().includes(q) || u.bio.toLowerCase().includes(q) || u.interests_json.toLowerCase().includes(q);
      if (!matches) return false;
    }
    const online = isUserOnline(u.id);
    if (filter === "online" && !online) return false;
    if (filter === "recent" && now - u.last_active_at > 60 * 60 * 1e3) return false;
    return true;
  }).sort((a, b) => {
    if (!q) return 0;
    const au = a.username.toLowerCase();
    const bu = b.username.toLowerCase();
    const aExact = au === q ? 0 : au.startsWith(q) ? 1 : 2;
    const bExact = bu === q ? 0 : bu.startsWith(q) ? 1 : 2;
    return aExact - bExact;
  }).map((u) => ({
    ...sanitizeUserPublic(u, u.id === viewerId),
    online: isUserOnline(u.id),
    isFollowing: followSet.has(u.id),
    friendStatus: friendMap.get(u.id) || "none"
  }));
  res.json({ users: list });
});
socialRouter.get("/share-targets", optionalAuth, (req, res) => {
  syncExpiredSubscriptions();
  const viewerId = req.user?.id ?? null;
  const rawQ = typeof req.query.q === "string" ? req.query.q.trim().toLowerCase() : "";
  const q = rawQ.replace(/^@+/, "");
  const users = db.prepare("SELECT * FROM users WHERE status = 'active' ORDER BY last_active_at DESC").all();
  const followingSet = /* @__PURE__ */ new Set();
  const followerSet = /* @__PURE__ */ new Set();
  const friendSet = /* @__PURE__ */ new Set();
  if (viewerId) {
    const fRows = db.prepare("SELECT follower_id, following_id FROM follows WHERE follower_id = ? OR following_id = ?").all(viewerId, viewerId);
    for (const r of fRows) {
      if (r.follower_id === viewerId) followingSet.add(r.following_id);
      else followerSet.add(r.follower_id);
    }
    const frRows = db.prepare(
      "SELECT requester_id, addressee_id FROM friendships WHERE status = 'accepted' AND (requester_id = ? OR addressee_id = ?)"
    ).all(viewerId, viewerId);
    for (const r of frRows) {
      friendSet.add(r.requester_id === viewerId ? r.addressee_id : r.requester_id);
    }
  }
  const targets = users.filter((u) => {
    if (u.id === viewerId) return false;
    if (viewerId && isBlockedBetween(viewerId, u.id)) return false;
    if (q) {
      return u.username.toLowerCase().includes(q) || u.display_name.toLowerCase().includes(q);
    }
    return true;
  }).map((u) => {
    const isFollowing = followingSet.has(u.id);
    const followsMe = followerSet.has(u.id);
    const isFriend = friendSet.has(u.id);
    const relation = isFollowing && followsMe || isFriend ? "mutual" : isFollowing ? "following" : followsMe ? "follower" : "suggested";
    const rank = relation === "mutual" ? 0 : relation === "following" ? 1 : relation === "follower" ? 2 : 3;
    return {
      ...sanitizeUserPublic(u, false),
      online: isUserOnline(u.id),
      isFollowing,
      relation,
      _rank: rank
    };
  }).sort((a, b) => {
    if (a._rank !== b._rank) return a._rank - b._rank;
    if (a.online !== b.online) return a.online ? -1 : 1;
    return b.lastActiveAt - a.lastActiveAt;
  }).slice(0, 18).map(({ _rank: _ignored, ...rest }) => rest);
  res.json({ targets });
});
socialRouter.get("/profile-visitors", requireAuth, (req, res) => {
  const userId = req.user.id;
  syncExpiredSubscriptions(userId);
  const freshUser = db.prepare("SELECT is_premium, premium_expires_at, role FROM users WHERE id = ?").get(userId);
  const isPrem = Boolean(freshUser && isUserCurrentlyPremium(freshUser.is_premium, freshUser.premium_expires_at)) || freshUser?.role === "owner";
  if (!isPrem) {
    res.json({ visitors: [], locked: true });
    return;
  }
  const rows = db.prepare(
    `SELECT pv.visited_at, u.id, u.username, u.display_name, u.custom_nickname, u.avatar_url, u.profile_frame, u.is_premium, u.premium_expires_at
       FROM profile_visits pv
       JOIN users u ON u.id = pv.visitor_user_id
       WHERE pv.profile_user_id = ? AND u.status = 'active'
       ORDER BY pv.visited_at DESC
       LIMIT 30`
  ).all(userId);
  res.json({
    locked: false,
    visitors: rows.map((r) => ({
      visitorId: r.id,
      username: r.username,
      displayName: r.display_name,
      customNickname: r.custom_nickname || "",
      avatarUrl: r.avatar_url,
      profileFrame: r.profile_frame,
      isPremium: isUserCurrentlyPremium(r.is_premium, r.premium_expires_at),
      visitedAt: r.visited_at
    }))
  });
});
socialRouter.get("/users/:id", optionalAuth, (req, res) => {
  const targetParam = String(req.params.id || "").trim();
  const cleanHandle = targetParam.replace(/^@+/, "").toLowerCase();
  const viewerId = req.user?.id ?? null;
  let target = db.prepare("SELECT * FROM users WHERE id = ?").get(targetParam);
  if (!target && cleanHandle) {
    target = db.prepare("SELECT * FROM users WHERE lower(username) = ?").get(cleanHandle);
  }
  if (!target) {
    res.status(404).json({ error: "User not found." });
    return;
  }
  syncExpiredSubscriptions(target.id);
  const refreshedTarget = db.prepare("SELECT * FROM users WHERE id = ?").get(target.id) || target;
  const blocked = viewerId ? isBlockedBetween(viewerId, refreshedTarget.id) : false;
  const isFriend = viewerId ? areFriends(viewerId, refreshedTarget.id) : false;
  const allowed = canViewUserProfile(
    viewerId,
    { id: refreshedTarget.id, profilePrivacy: refreshedTarget.profile_privacy, status: refreshedTarget.status },
    isFriend,
    blocked,
    req.user?.role === "owner"
  );
  if (!allowed) {
    res.status(403).json({ error: "This profile is private." });
    return;
  }
  if (viewerId && viewerId !== refreshedTarget.id && !blocked) {
    const now = Date.now();
    const recentVisit = db.prepare(
      "SELECT id, visited_at FROM profile_visits WHERE profile_user_id = ? AND visitor_user_id = ? ORDER BY visited_at DESC LIMIT 1"
    ).get(refreshedTarget.id, viewerId);
    if (recentVisit && now - recentVisit.visited_at < 30 * 60 * 1e3) {
      db.prepare("UPDATE profile_visits SET visited_at = ? WHERE id = ?").run(now, recentVisit.id);
    } else {
      db.prepare(
        "INSERT INTO profile_visits (id, profile_user_id, visitor_user_id, visited_at) VALUES (?, ?, ?, ?)"
      ).run(`pv_${crypto6.randomUUID()}`, refreshedTarget.id, viewerId, now);
    }
  }
  let isFollowing = false;
  let friendStatus = "none";
  if (viewerId && viewerId !== refreshedTarget.id) {
    isFollowing = Boolean(
      db.prepare("SELECT 1 FROM follows WHERE follower_id = ? AND following_id = ?").get(viewerId, refreshedTarget.id)
    );
    const fr = db.prepare(
      "SELECT requester_id, addressee_id, status FROM friendships WHERE (requester_id = ? AND addressee_id = ?) OR (requester_id = ? AND addressee_id = ?) LIMIT 1"
    ).get(viewerId, refreshedTarget.id, refreshedTarget.id, viewerId);
    if (fr) {
      if (fr.status === "accepted") friendStatus = "friends";
      else if (fr.requester_id === viewerId) friendStatus = "sent";
      else friendStatus = "received";
    }
  }
  const rawPosts = db.prepare(
    `SELECT p.*, u.username, u.display_name, u.custom_nickname, u.avatar_url, u.vip_badge, u.profile_frame, u.name_font, u.is_premium, u.premium_expires_at
       FROM posts p
       JOIN users u ON u.id = p.user_id
       WHERE p.user_id = ? AND u.status = 'active'
       ORDER BY p.created_at DESC
       LIMIT 36`
  ).all(refreshedTarget.id);
  const likedSet = /* @__PURE__ */ new Set();
  if (viewerId) {
    const likes = db.prepare("SELECT post_id FROM post_likes WHERE user_id = ?").all(viewerId);
    for (const l of likes) likedSet.add(l.post_id);
  }
  const userPosts = rawPosts.map((p) => {
    const commentRows = db.prepare(
      `SELECT c.id, c.post_id, c.user_id, c.text, c.is_pinned, c.created_at,
                u.username, u.display_name, u.custom_nickname, u.avatar_url, u.vip_badge, u.profile_frame, u.is_premium, u.premium_expires_at
         FROM post_comments c
         JOIN users u ON u.id = c.user_id
         WHERE c.post_id = ? AND u.status = 'active'
         ORDER BY c.is_pinned DESC, c.created_at DESC
         LIMIT 3`
    ).all(p.id);
    const recentComments = commentRows.filter((r) => !(viewerId && isBlockedBetween(viewerId, r.user_id))).map((r) => ({
      id: r.id,
      postId: r.post_id,
      userId: r.user_id,
      text: r.text,
      isPinned: Boolean(r.is_pinned),
      createdAt: r.created_at,
      author: {
        id: r.user_id,
        username: r.username,
        displayName: r.display_name,
        customNickname: r.custom_nickname || "",
        avatarUrl: r.avatar_url,
        vipBadge: r.vip_badge,
        profileFrame: r.profile_frame,
        isPremium: isUserCurrentlyPremium(r.is_premium, r.premium_expires_at)
      }
    }));
    return {
      id: p.id,
      userId: p.user_id,
      caption: p.caption,
      mediaUrl: p.media_url,
      mediaType: p.media_type,
      filterName: p.filter_name,
      likesCount: p.likes_count,
      commentsCount: p.comments_count,
      sharesCount: p.shares_count || 0,
      isReel: Boolean(p.is_reel || p.media_type === "video"),
      isTrending: Boolean(p.is_trending),
      songTitle: p.song_title || "",
      songArtist: p.song_artist || "",
      songUrl: p.song_url || "",
      taggedUsers: parseStoredUserTags(p.tagged_users_json),
      likedByMe: likedSet.has(p.id),
      createdAt: p.created_at,
      pinnedComment: recentComments.find((c) => c.isPinned) || null,
      recentComments,
      author: {
        id: p.user_id,
        username: p.username,
        displayName: p.display_name,
        customNickname: p.custom_nickname || "",
        avatarUrl: p.avatar_url,
        vipBadge: p.vip_badge,
        profileFrame: p.profile_frame,
        nameFont: p.name_font,
        isPremium: isUserCurrentlyPremium(p.is_premium, p.premium_expires_at),
        isFollowing
      }
    };
  });
  res.json({
    user: {
      ...sanitizeUserPublic(refreshedTarget, viewerId === refreshedTarget.id),
      online: isUserOnline(refreshedTarget.id),
      isFollowing,
      friendStatus
    },
    posts: userPosts
  });
});
socialRouter.patch("/profile", requireAuth, (req, res) => {
  const userId = req.user.id;
  const {
    displayName,
    bio,
    bioLinks,
    interests,
    avatarUrl,
    coverUrl,
    profileFrame,
    profileTheme,
    nameFont,
    nameEffect,
    profileBackground,
    vipBadge,
    language,
    onlineVisible,
    profilePrivacy,
    allowMediaSave
  } = req.body;
  const u = req.user;
  syncExpiredSubscriptions(u.id);
  const freshUser = db.prepare("SELECT is_premium, premium_expires_at, role FROM users WHERE id = ?").get(u.id);
  const isPrem = isUserCurrentlyPremium(freshUser.is_premium, freshUser.premium_expires_at) || freshUser.role === "owner";
  const safeFrame = typeof profileFrame === "string" && (profileFrame === "none" || isPrem) ? profileFrame : u.profile_frame;
  const safeTheme = typeof profileTheme === "string" && (profileTheme === "midnight-violet" || profileTheme === "deep-navy" || isPrem) ? profileTheme : u.profile_theme;
  const safeFont = typeof nameFont === "string" && (nameFont === "outfit" || nameFont === "jakarta" || isPrem) ? nameFont : u.name_font;
  const safeEffect = typeof nameEffect === "string" && (nameEffect === "none" || isPrem) ? nameEffect : u.name_effect;
  const safeProfileBg = typeof profileBackground === "string" && (profileBackground === "" || isPrem) ? profileBackground.slice(0, 120) : u.profile_background || "";
  const safeBadge = typeof vipBadge === "string" && (vipBadge === "" || isPrem) ? vipBadge : u.vip_badge;
  let safeBioLinksJson = u.bio_links_json || "[]";
  if (bioLinks !== void 0) {
    const parsedLinks = sanitizeBioLinks(bioLinks);
    if (!parsedLinks.valid) {
      res.status(400).json({ error: parsedLinks.error || "Invalid bio social link." });
      return;
    }
    safeBioLinksJson = JSON.stringify(parsedLinks.links);
  }
  db.prepare(
    `UPDATE users SET
      display_name = ?,
      bio = ?,
      bio_links_json = ?,
      interests_json = ?,
      avatar_url = ?,
      cover_url = ?,
      profile_frame = ?,
      profile_theme = ?,
      name_font = ?,
      name_effect = ?,
      profile_background = ?,
      vip_badge = ?,
      language = ?,
      online_visible = ?,
      profile_privacy = ?,
      allow_media_save = ?
     WHERE id = ?`
  ).run(
    typeof displayName === "string" && displayName.trim().length >= 2 ? displayName.trim().slice(0, 50) : u.display_name,
    typeof bio === "string" ? bio.trim().slice(0, 240) : u.bio,
    safeBioLinksJson,
    Array.isArray(interests) ? JSON.stringify(interests.slice(0, 12)) : u.interests_json,
    typeof avatarUrl === "string" ? avatarUrl : u.avatar_url,
    typeof coverUrl === "string" ? coverUrl : u.cover_url,
    safeFrame,
    safeTheme,
    safeFont,
    safeEffect,
    safeProfileBg,
    safeBadge,
    typeof language === "string" ? language : u.language,
    typeof onlineVisible === "boolean" ? onlineVisible ? 1 : 0 : u.online_visible,
    profilePrivacy === "friends" || profilePrivacy === "private" || profilePrivacy === "public" ? profilePrivacy : u.profile_privacy,
    typeof allowMediaSave === "boolean" ? allowMediaSave ? 1 : 0 : u.allow_media_save,
    userId
  );
  const updated = db.prepare("SELECT * FROM users WHERE id = ?").get(userId);
  res.json({ user: sanitizeUserPublic(updated, true) });
});
socialRouter.patch("/nickname", requireAuth, (req, res) => {
  const userId = req.user.id;
  syncExpiredSubscriptions(userId);
  const freshUser = db.prepare("SELECT is_premium, premium_expires_at, role FROM users WHERE id = ?").get(userId);
  const isPrem = isUserCurrentlyPremium(freshUser.is_premium, freshUser.premium_expires_at) || freshUser.role === "owner";
  const { customNickname, tier } = req.body;
  const check = validateCustomNickname(customNickname || "", tier === "premium" ? "premium" : "free", isPrem);
  if (!check.valid) {
    res.status(403).json({ error: check.error || "Nickname update rejected." });
    return;
  }
  db.prepare("UPDATE users SET custom_nickname = ? WHERE id = ?").run(check.sanitized || "", userId);
  const updated = db.prepare("SELECT * FROM users WHERE id = ?").get(userId);
  res.json({ user: sanitizeUserPublic(updated, true) });
});
socialRouter.patch("/username", requireAuth, (req, res) => {
  const u = req.user;
  const { username } = req.body;
  const parsed = validateUsernameFormat(username || "");
  if (!parsed.valid) {
    res.status(400).json({ error: parsed.reason || "Invalid username." });
    return;
  }
  if (parsed.username === u.username.toLowerCase()) {
    res.status(400).json({ error: "That is already your current @username." });
    return;
  }
  const now = Date.now();
  const remainingMs = getUsernameCooldownRemainingMs(u.username_changed_at, now);
  if (remainingMs > 0) {
    res.status(429).json({
      error: `Username can only be changed once every 15 days. Try again in ${formatCooldownRemaining(remainingMs)}.`,
      remainingMs
    });
    return;
  }
  const taken = db.prepare("SELECT id FROM users WHERE lower(username) = ? AND id != ?").get(parsed.username, u.id);
  if (taken) {
    res.status(409).json({ error: "This @username is already taken. Try another one." });
    return;
  }
  db.prepare("UPDATE users SET username = ?, username_changed_at = ? WHERE id = ?").run(
    parsed.username,
    now,
    u.id
  );
  recordSecurityEvent(u.id, "username_changed", req.ip, `@${u.username} -> @${parsed.username}`);
  const updated = db.prepare("SELECT * FROM users WHERE id = ?").get(u.id);
  res.json({ user: sanitizeUserPublic(updated, true) });
});
socialRouter.post("/friends/request", requireAuth, (req, res) => {
  const requesterId = req.user.id;
  const { targetUserId } = req.body;
  if (!targetUserId || targetUserId === requesterId) {
    res.status(400).json({ error: "Invalid target user." });
    return;
  }
  const existing = db.prepare(
    "SELECT id, status FROM friendships WHERE (requester_id = ? AND addressee_id = ?) OR (requester_id = ? AND addressee_id = ?)"
  ).get(requesterId, targetUserId, targetUserId, requesterId);
  if (existing) {
    res.json({ status: existing.status, id: existing.id });
    return;
  }
  const id = `fr_${crypto6.randomUUID()}`;
  db.prepare(
    "INSERT INTO friendships (id, requester_id, addressee_id, status, created_at) VALUES (?, ?, ?, 'pending', ?)"
  ).run(id, requesterId, targetUserId, Date.now());
  createNotification(
    targetUserId,
    requesterId,
    "friend_request",
    "New friend request",
    `@${req.user.username} sent you a friend request`,
    { userId: requesterId }
  );
  res.status(201).json({ id, status: "pending" });
});
socialRouter.post("/friends/respond", requireAuth, (req, res) => {
  const userId = req.user.id;
  const { fromUserId, action } = req.body;
  if (!fromUserId) {
    res.status(400).json({ error: "fromUserId is required." });
    return;
  }
  if (action === "accept") {
    db.prepare(
      "UPDATE friendships SET status = 'accepted' WHERE requester_id = ? AND addressee_id = ?"
    ).run(fromUserId, userId);
    createNotification(
      fromUserId,
      userId,
      "friend_accept",
      "Friend request accepted",
      `@${req.user.username} accepted your friend request`,
      { userId }
    );
    res.json({ status: "friends" });
  } else {
    db.prepare("DELETE FROM friendships WHERE requester_id = ? AND addressee_id = ?").run(
      fromUserId,
      userId
    );
    res.json({ status: "none" });
  }
});
socialRouter.post("/users/:id/follow", requireAuth, (req, res) => {
  const followerId = req.user.id;
  const followingId = String(req.params.id);
  if (followerId === followingId) {
    res.status(400).json({ error: "Cannot follow yourself." });
    return;
  }
  const exists = db.prepare("SELECT 1 FROM follows WHERE follower_id = ? AND following_id = ?").get(followerId, followingId);
  if (exists) {
    db.prepare("DELETE FROM follows WHERE follower_id = ? AND following_id = ?").run(
      followerId,
      followingId
    );
    res.json({ following: false });
  } else {
    db.prepare("INSERT INTO follows (follower_id, following_id, created_at) VALUES (?, ?, ?)").run(
      followerId,
      followingId,
      Date.now()
    );
    createNotification(
      followingId,
      followerId,
      "follow",
      "New follower",
      `@${req.user.username} (${req.user.display_name}) started following you`,
      { userId: followerId }
    );
    res.json({ following: true });
  }
});
socialRouter.post("/users/:id/block", requireAuth, (req, res) => {
  const blockerId = req.user.id;
  const blockedId = String(req.params.id);
  if (blockerId === blockedId) {
    res.status(400).json({ error: "Cannot block yourself." });
    return;
  }
  const exists = db.prepare("SELECT 1 FROM blocks WHERE blocker_id = ? AND blocked_id = ?").get(blockerId, blockedId);
  if (exists) {
    db.prepare("DELETE FROM blocks WHERE blocker_id = ? AND blocked_id = ?").run(blockerId, blockedId);
    res.json({ blocked: false });
  } else {
    db.prepare("INSERT INTO blocks (blocker_id, blocked_id, created_at) VALUES (?, ?, ?)").run(
      blockerId,
      blockedId,
      Date.now()
    );
    db.prepare("DELETE FROM follows WHERE (follower_id = ? AND following_id = ?) OR (follower_id = ? AND following_id = ?)").run(
      blockerId,
      blockedId,
      blockedId,
      blockerId
    );
    res.json({ blocked: true });
  }
});
socialRouter.post("/users/:id/report", requireAuth, (req, res) => {
  const reporterId = req.user.id;
  const targetId = String(req.params.id);
  const { reason, details } = req.body;
  if (!reason) {
    res.status(400).json({ error: "Report reason is required." });
    return;
  }
  db.prepare(
    "INSERT INTO reports (id, reporter_id, target_user_id, reason, details, status, created_at) VALUES (?, ?, ?, ?, ?, 'open', ?)"
  ).run(`rep_${crypto6.randomUUID()}`, reporterId, targetId, reason, details || "", Date.now());
  res.status(201).json({ ok: true });
});
function getSupportSettings() {
  const row = db.prepare(
    "SELECT whatsapp_url, instagram_url, telegram_url, support_email, support_note FROM support_settings WHERE id = 'default'"
  ).get();
  const whatsappUrl = (row?.whatsapp_url || "").trim();
  const instagramUrl = (row?.instagram_url || "").trim();
  const telegramUrl = (row?.telegram_url || "").trim();
  const supportEmail = (row?.support_email || process.env.OWNER_EMAIL || "gtsudip937@gmail.com").trim();
  const supportNote = row?.support_note || "Need help with your account, stories, or payment verification? Contact support on WhatsApp, Instagram, Telegram, or Email.";
  return {
    whatsappUrl,
    instagramUrl,
    telegramUrl,
    supportEmail,
    supportNote,
    configured: Boolean(whatsappUrl || instagramUrl || telegramUrl)
  };
}
socialRouter.get("/support", (_req, res) => {
  res.json({ support: getSupportSettings() });
});

// server/routes/stories.ts
import { Router as Router4 } from "express";
import crypto7 from "node:crypto";
var storiesRouter = Router4();
storiesRouter.get("/", optionalAuth, (req, res) => {
  syncExpiredSubscriptions();
  const viewerId = req.user?.id ?? null;
  const now = Date.now();
  const rows = db.prepare(
    `SELECT s.*, u.username, u.display_name, u.custom_nickname, u.avatar_url, u.profile_frame, u.is_premium, u.premium_expires_at
       FROM stories s
       JOIN users u ON u.id = s.user_id
       WHERE s.expires_at > ? AND u.status = 'active'
       ORDER BY s.created_at DESC`
  ).all(now);
  const friendIds = /* @__PURE__ */ new Set();
  const followingIds = /* @__PURE__ */ new Set();
  const followerIds = /* @__PURE__ */ new Set();
  const connectedIds = /* @__PURE__ */ new Set();
  if (viewerId) {
    const fr = db.prepare(
      "SELECT requester_id, addressee_id FROM friendships WHERE status = 'accepted' AND (requester_id = ? OR addressee_id = ?)"
    ).all(viewerId, viewerId);
    for (const r of fr) {
      const peerId = r.requester_id === viewerId ? r.addressee_id : r.requester_id;
      friendIds.add(peerId);
      connectedIds.add(peerId);
    }
    const flRows = db.prepare("SELECT follower_id, following_id FROM follows WHERE follower_id = ? OR following_id = ?").all(viewerId, viewerId);
    for (const fl of flRows) {
      if (fl.follower_id === viewerId) {
        followingIds.add(fl.following_id);
        connectedIds.add(fl.following_id);
      } else {
        followerIds.add(fl.follower_id);
        connectedIds.add(fl.follower_id);
      }
    }
  }
  const visible = rows.filter((s) => {
    if (viewerId && s.user_id === viewerId) return true;
    if (s.privacy === "everyone") return true;
    if (!viewerId) return false;
    if (s.privacy === "friends") return connectedIds.has(s.user_id);
    if (s.privacy === "selected") {
      const allowed = JSON.parse(s.allowed_ids_json || "[]");
      return allowed.includes(viewerId);
    }
    return false;
  }).sort((a, b) => {
    if (viewerId) {
      const aScore = a.user_id === viewerId ? 0 : connectedIds.has(a.user_id) ? 1 : 2;
      const bScore = b.user_id === viewerId ? 0 : connectedIds.has(b.user_id) ? 1 : 2;
      if (aScore !== bScore) return aScore - bScore;
    }
    return b.created_at - a.created_at;
  });
  const enriched = visible.map((s) => {
    const isOwner = viewerId === s.user_id;
    const connectionRelation = isOwner ? "you" : friendIds.has(s.user_id) ? "friend" : followingIds.has(s.user_id) ? "following" : followerIds.has(s.user_id) ? "follower" : "public";
    const viewers = isOwner ? db.prepare(
      `SELECT sv.viewed_at, u.id, u.display_name, u.username, u.avatar_url
             FROM story_views sv
             JOIN users u ON u.id = sv.viewer_id
             WHERE sv.story_id = ?
             ORDER BY sv.viewed_at DESC`
    ).all(s.id) : [];
    const reactions = db.prepare(
      `SELECT sr.*, u.display_name, u.username
         FROM story_reactions sr
         JOIN users u ON u.id = sr.user_id
         WHERE sr.story_id = ?
         ORDER BY sr.created_at DESC LIMIT 20`
    ).all(s.id);
    return {
      id: s.id,
      userId: s.user_id,
      mediaUrl: s.media_url,
      mediaType: s.media_type,
      caption: s.caption,
      privacy: s.privacy,
      allowSave: Boolean(s.allow_save) || isOwner,
      songTitle: s.song_title || "",
      songArtist: s.song_artist || "",
      songUrl: s.song_url || "",
      mentions: parseStoredUserTags(s.mentions_json),
      sharedReelId: s.shared_reel_id || "",
      sharedReelAuthorUsername: s.shared_reel_author_username || "",
      sharedReelAuthorName: s.shared_reel_author_name || "",
      sharedReelCaption: s.shared_reel_caption || "",
      connectionRelation,
      expiresAt: s.expires_at,
      createdAt: s.created_at,
      author: {
        id: s.user_id,
        username: s.username,
        displayName: s.display_name,
        customNickname: s.custom_nickname || "",
        avatarUrl: s.avatar_url,
        profileFrame: s.profile_frame,
        isPremium: Boolean(s.is_premium && (!s.premium_expires_at || s.premium_expires_at > now))
      },
      viewers,
      viewersCount: db.prepare("SELECT COUNT(*) as c FROM story_views WHERE story_id = ?").get(s.id).c,
      reactions
    };
  });
  res.json({ stories: enriched });
});
storiesRouter.post("/", requireAuth, (req, res) => {
  const {
    mediaUrl,
    mediaType,
    caption,
    privacy,
    allowedIds,
    allowSave,
    songTitle,
    songArtist,
    songUrl,
    mentionIds,
    sharedReelId,
    sharedReelAuthorUsername,
    sharedReelAuthorName,
    sharedReelCaption
  } = req.body;
  let cleanMediaUrl = (mediaUrl || "").trim();
  let cleanMediaType = mediaType === "video" ? "video" : "image";
  let reelId = typeof sharedReelId === "string" ? sharedReelId.trim().slice(0, 80) : "";
  let reelAuthorUsername = (sharedReelAuthorUsername || "").trim().slice(0, 40);
  let reelAuthorName = (sharedReelAuthorName || "").trim().slice(0, 80);
  let reelCaption = (sharedReelCaption || "").trim().slice(0, 180);
  let reelOwnerId = null;
  if (reelId) {
    const reelRow = db.prepare(
      `SELECT p.id, p.user_id, p.media_url, p.media_type, p.caption, u.username, u.display_name
         FROM posts p JOIN users u ON u.id = p.user_id
         WHERE p.id = ? AND u.status = 'active'`
    ).get(reelId);
    if (reelRow) {
      reelOwnerId = reelRow.user_id;
      if (!cleanMediaUrl && reelRow.media_url) {
        cleanMediaUrl = reelRow.media_url;
        cleanMediaType = reelRow.media_type === "video" ? "video" : "image";
      }
      reelAuthorUsername = reelRow.username;
      reelAuthorName = reelRow.display_name;
      if (!reelCaption) reelCaption = reelRow.caption.slice(0, 180);
    } else {
      reelId = "";
    }
  }
  if (!cleanMediaUrl) {
    res.status(400).json({ error: "Story media is required." });
    return;
  }
  const cleanCaption = (caption || "").trim().slice(0, 180);
  const mentions = resolveMentionTagsFromDb(mentionIds, cleanCaption, req.user.id);
  const song = sanitizeSongMetadata({ songTitle, songArtist, songUrl });
  const now = Date.now();
  const id = `story_${crypto7.randomUUID()}`;
  const expiresAt = now + 24 * 60 * 60 * 1e3;
  db.prepare(
    `INSERT INTO stories (
       id, user_id, media_url, media_type, caption, privacy, allowed_ids_json, allow_save,
       song_title, song_artist, song_url, mentions_json,
       shared_reel_id, shared_reel_author_username, shared_reel_author_name, shared_reel_caption,
       expires_at, created_at
     )
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    id,
    req.user.id,
    cleanMediaUrl,
    cleanMediaType,
    cleanCaption,
    privacy === "friends" || privacy === "selected" ? privacy : "everyone",
    JSON.stringify(Array.isArray(allowedIds) ? allowedIds : []),
    allowSave === false ? 0 : 1,
    song.songTitle,
    song.songArtist,
    song.songUrl,
    JSON.stringify(mentions),
    reelId,
    reelAuthorUsername,
    reelAuthorName,
    reelCaption,
    expiresAt,
    now
  );
  for (const mentioned of mentions) {
    if (mentioned.id !== req.user.id) {
      createNotification(
        mentioned.id,
        req.user.id,
        "story_mention",
        "Mentioned in Story",
        `@${req.user.username} mentioned you in their 24h story`,
        { storyId: id }
      );
    }
  }
  if (reelOwnerId && reelOwnerId !== req.user.id && !mentions.some((m) => m.id === reelOwnerId)) {
    createNotification(
      reelOwnerId,
      req.user.id,
      "story_mention",
      "Reel shared to Story",
      `@${req.user.username} shared your Reel to their 24h story`,
      { storyId: id, postId: reelId }
    );
  }
  res.status(201).json({
    id,
    expiresAt,
    createdAt: now,
    mentions,
    sharedReelId: reelId
  });
});
storiesRouter.post("/:id/view", requireAuth, (req, res) => {
  const storyId = String(req.params.id);
  const viewerId = req.user.id;
  db.prepare("INSERT OR IGNORE INTO story_views (story_id, viewer_id, viewed_at) VALUES (?, ?, ?)").run(
    storyId,
    viewerId,
    Date.now()
  );
  res.json({ ok: true });
});
storiesRouter.post("/:id/react", requireAuth, (req, res) => {
  const storyId = String(req.params.id);
  const { emoji, replyText } = req.body;
  const story = db.prepare("SELECT user_id FROM stories WHERE id = ?").get(storyId);
  if (!story) {
    res.status(404).json({ error: "Story not found." });
    return;
  }
  if (!emoji && !replyText?.trim()) {
    res.status(400).json({ error: "Select an emoji or write a reply." });
    return;
  }
  db.prepare(
    "INSERT INTO story_reactions (id, story_id, user_id, emoji, reply_text, created_at) VALUES (?, ?, ?, ?, ?, ?)"
  ).run(
    `sr_${crypto7.randomUUID()}`,
    storyId,
    req.user.id,
    (emoji || "").slice(0, 8),
    (replyText || "").trim().slice(0, 200),
    Date.now()
  );
  if (story.user_id !== req.user.id) {
    createNotification(
      story.user_id,
      req.user.id,
      replyText ? "story_reply" : "story_reaction",
      replyText ? "Story reply" : "Story reaction",
      replyText ? `@${req.user.username} replied to your story: "${replyText.trim().slice(0, 60)}"` : `@${req.user.username} reacted ${emoji} to your story`,
      { storyId, userId: req.user.id }
    );
  }
  res.status(201).json({ ok: true });
});
storiesRouter.delete("/:id", requireAuth, (req, res) => {
  const storyId = String(req.params.id);
  db.prepare("DELETE FROM stories WHERE id = ? AND user_id = ?").run(storyId, req.user.id);
  res.json({ ok: true });
});

// server/routes/media.ts
import { Router as Router5 } from "express";
import multer from "multer";
import fs5 from "node:fs";
import path6 from "node:path";
import crypto8 from "node:crypto";

// src/lib/colorGrade.ts
var MOOD_PRESETS = [
  {
    keywords: ["night", "neon", "cyber", "club", "midnight", "party", "dark"],
    preset: { presetName: "Midnight Neon", brightness: 96, contrast: 124, saturation: 132, intensity: 88 }
  },
  {
    keywords: ["golden", "sunset", "sun", "warm", "beach", "cafe", "coffee", "summer"],
    preset: { presetName: "Golden Hour Warmth", brightness: 108, contrast: 110, saturation: 122, intensity: 82 }
  },
  {
    keywords: ["vintage", "retro", "film", "analog", "classic", "35mm", "old"],
    preset: { presetName: "35mm Vintage Film", brightness: 101, contrast: 114, saturation: 84, intensity: 78 }
  },
  {
    keywords: ["pastel", "korean", "soft", "morning", "bloom", "cute", "flower"],
    preset: { presetName: "Soft Pastel Bloom", brightness: 112, contrast: 95, saturation: 108, intensity: 74 }
  },
  {
    keywords: ["bw", "mono", "noir", "black", "monochrome", "portrait", "studio"],
    preset: { presetName: "Editorial Noir", brightness: 102, contrast: 128, saturation: 62, intensity: 92 }
  },
  {
    keywords: ["cinema", "movie", "dramatic", "skyline", "city", "rain", "travel"],
    preset: { presetName: "Twilight Editorial", brightness: 98, contrast: 118, saturation: 112, intensity: 84 }
  }
];
function clamp(n, min, max) {
  return Math.max(min, Math.min(max, Math.round(n)));
}
function generateSmartColorGrade(rawMood) {
  const mood = (rawMood || "").trim().slice(0, 80);
  const lower = mood.toLowerCase();
  for (const entry of MOOD_PRESETS) {
    if (entry.keywords.some((k) => lower.includes(k))) {
      return { ...entry.preset };
    }
  }
  let hash = 0;
  for (let i = 0; i < lower.length; i += 1) {
    hash = hash * 31 + lower.charCodeAt(i) >>> 0;
  }
  const label = mood ? `${mood.slice(0, 24)} Grade` : "Twilight Editorial";
  return {
    presetName: label,
    brightness: clamp(92 + hash % 24, 75, 125),
    contrast: clamp(102 + (hash >> 4) % 26, 80, 135),
    saturation: clamp(90 + (hash >> 8) % 44, 60, 150),
    intensity: clamp(72 + (hash >> 12) % 24, 60, 100)
  };
}

// server/routes/media.ts
var mediaRouter = Router5();
var ALLOWED_MIME_PREFIXES = ["image/", "video/", "audio/"];
var ALLOWED_EXTRA_MIMES = /* @__PURE__ */ new Set([
  "application/pdf",
  "application/x-pdf",
  "text/plain",
  "text/csv",
  "application/zip",
  "application/x-zip-compressed",
  "application/msword",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  "application/vnd.ms-excel",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  "application/vnd.ms-powerpoint",
  "application/vnd.openxmlformats-officedocument.presentationml.presentation"
]);
var storage = multer.diskStorage({
  destination: (req, _file, cb) => {
    const authedReq = req;
    const userFolder = authedReq.user?.id.replace(/[^a-zA-Z0-9_-]/g, "") || "public";
    const dest = path6.join(UPLOADS_DIR, userFolder);
    if (!fs5.existsSync(dest)) {
      fs5.mkdirSync(dest, { recursive: true });
    }
    cb(null, dest);
  },
  filename: (_req, file, cb) => {
    const ext = path6.extname(file.originalname).replace(/[^a-zA-Z0-9.]/g, "").slice(0, 10) || ".bin";
    cb(null, `${Date.now()}_${crypto8.randomBytes(6).toString("hex")}${ext}`);
  }
});
var ALLOWED_IMAGE_EXTS = /* @__PURE__ */ new Set([".jpg", ".jpeg", ".png", ".webp", ".gif", ".bmp", ".avif", ".heic", ".heif", ".svg"]);
var ALLOWED_VIDEO_EXTS = /* @__PURE__ */ new Set([".mp4", ".webm", ".mov", ".m4v", ".3gp"]);
var ALLOWED_AUDIO_EXTS = /* @__PURE__ */ new Set([".mp3", ".m4a", ".wav", ".ogg", ".aac", ".flac", ".opus"]);
var ALLOWED_DOC_EXTS = /* @__PURE__ */ new Set([".pdf", ".txt", ".csv", ".doc", ".docx", ".xls", ".xlsx", ".ppt", ".pptx", ".zip"]);
var upload = multer({
  storage,
  limits: { fileSize: 25 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    const ext = path6.extname(file.originalname || "").toLowerCase();
    const ok = ALLOWED_MIME_PREFIXES.some((p) => file.mimetype.startsWith(p)) || ALLOWED_EXTRA_MIMES.has(file.mimetype) || ALLOWED_IMAGE_EXTS.has(ext) || ALLOWED_VIDEO_EXTS.has(ext) || ALLOWED_AUDIO_EXTS.has(ext) || ALLOWED_DOC_EXTS.has(ext);
    if (!ok) {
      cb(new Error("Unsupported file type. Upload images, videos, songs/audio, PDF, TXT, DOC, XLS, PPT, or ZIP files."));
      return;
    }
    cb(null, true);
  }
});
mediaRouter.post("/upload", requireAuth, upload.array("files", 10), async (req, res) => {
  const files = req.files || [];
  if (files.length === 0) {
    res.status(400).json({ error: "Select at least one file to upload." });
    return;
  }
  const source = typeof req.body.source === "string" ? req.body.source : "gallery";
  const privacy = req.body.privacy === "friends" || req.body.privacy === "private" ? req.body.privacy : "public";
  const now = Date.now();
  const insert = db.prepare(
    `INSERT INTO media_library (id, user_id, file_path, url, media_type, source, privacy, original_name, size_bytes, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  );
  const items = await Promise.all(
    files.map(async (file) => {
      const id = `med_${crypto8.randomUUID()}`;
      const ext = path6.extname(file.originalname || "").toLowerCase();
      const mediaType = file.mimetype.startsWith("video/") || ALLOWED_VIDEO_EXTS.has(ext) ? "video" : file.mimetype.startsWith("image/") || ALLOWED_IMAGE_EXTS.has(ext) ? "image" : file.mimetype.startsWith("audio/") || ALLOWED_AUDIO_EXTS.has(ext) ? "audio" : "file";
      const url = `/api/media/file/${id}`;
      const relPath = path6.relative(UPLOADS_DIR, file.path);
      insert.run(
        id,
        req.user.id,
        relPath,
        url,
        mediaType,
        source,
        privacy,
        file.originalname.slice(0, 120),
        file.size,
        now
      );
      await saveRemoteMediaBlob(relPath, file.mimetype, file.path);
      return {
        id,
        url,
        mediaType,
        source,
        privacy,
        originalName: file.originalname,
        sizeBytes: file.size,
        createdAt: now
      };
    })
  );
  triggerRemoteDbSync();
  res.status(201).json({ items });
});
mediaRouter.get("/my", requireAuth, (req, res) => {
  const rows = db.prepare("SELECT * FROM media_library WHERE user_id = ? ORDER BY created_at DESC LIMIT 100").all(req.user.id);
  res.json({
    items: rows.map((r) => ({
      id: r.id,
      url: r.url,
      mediaType: r.media_type,
      source: r.source,
      privacy: r.privacy,
      originalName: r.original_name,
      sizeBytes: r.size_bytes,
      createdAt: r.created_at
    }))
  });
});
mediaRouter.get("/memes", optionalAuth, (req, res) => {
  const viewerId = req.user?.id ?? null;
  const rows = db.prepare(
    `SELECT m.*, u.username, u.display_name
       FROM user_memes m
       JOIN users u ON u.id = m.user_id
       WHERE m.status = 'approved' OR m.user_id = ?
       ORDER BY m.created_at DESC
       LIMIT 100`
  ).all(viewerId || "");
  res.json({
    memes: rows.map((r) => ({
      id: r.id,
      userId: r.user_id,
      authorUsername: r.username,
      authorDisplayName: r.display_name,
      title: r.title,
      category: r.category,
      topText: r.top_text,
      bottomText: r.bottom_text,
      mediaUrl: r.media_url,
      status: r.status,
      createdAt: r.created_at
    }))
  });
});
mediaRouter.post("/memes", requireAuth, (req, res) => {
  const { title, category, topText, bottomText, mediaUrl } = req.body;
  const cleanTitle = (title || "").trim().slice(0, 80);
  const cleanTop = (topText || "").trim().slice(0, 80);
  const cleanBottom = (bottomText || "").trim().slice(0, 80);
  const cleanUrl = (mediaUrl || "").trim().slice(0, 500);
  if (!cleanTitle && !cleanUrl) {
    res.status(400).json({ error: "Provide a meme title or image." });
    return;
  }
  const allowedCats = ["Trending Memes", "Funny Reaction", "Gaming Memes", "Friendship Memes"];
  const safeCategory = allowedCats.includes(category || "") ? category : "Trending Memes";
  const id = `umeme_${crypto8.randomUUID()}`;
  const now = Date.now();
  const status2 = req.user.role === "owner" ? "approved" : "pending";
  db.prepare(
    `INSERT INTO user_memes (id, user_id, title, category, top_text, bottom_text, media_url, status, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(id, req.user.id, cleanTitle || "Community Meme", safeCategory, cleanTop, cleanBottom, cleanUrl, status2, now);
  res.status(201).json({
    meme: {
      id,
      userId: req.user.id,
      authorUsername: req.user.username,
      authorDisplayName: req.user.display_name,
      title: cleanTitle || "Community Meme",
      category: safeCategory,
      topText: cleanTop,
      bottomText: cleanBottom,
      mediaUrl: cleanUrl,
      status: status2,
      createdAt: now
    }
  });
});
mediaRouter.get("/file/:id", optionalAuth, async (req, res) => {
  const mediaId = String(req.params.id);
  const row = db.prepare(
    `SELECT m.*, u.allow_media_save FROM media_library m
       JOIN users u ON u.id = m.user_id
       WHERE m.id = ?`
  ).get(mediaId);
  if (!row) {
    res.status(404).json({ error: "Media not found." });
    return;
  }
  const viewerId = req.user?.id ?? null;
  const isFriend = viewerId ? Boolean(
    db.prepare(
      "SELECT 1 FROM friendships WHERE status = 'accepted' AND ((requester_id = ? AND addressee_id = ?) OR (requester_id = ? AND addressee_id = ?))"
    ).get(viewerId, row.user_id, row.user_id, viewerId)
  ) : false;
  const isBlocked = viewerId ? Boolean(
    db.prepare(
      "SELECT 1 FROM blocks WHERE (blocker_id = ? AND blocked_id = ?) OR (blocker_id = ? AND blocked_id = ?)"
    ).get(viewerId, row.user_id, row.user_id, viewerId)
  ) : false;
  const isDownload = req.query.download === "1";
  if (isDownload) {
    const canSave = canDownloadUserMedia(
      viewerId,
      row.user_id,
      row.privacy,
      Boolean(row.allow_media_save),
      isFriend,
      isBlocked
    );
    if (!canSave) {
      res.status(403).json({ error: "Owner privacy settings do not allow downloading this media." });
      return;
    }
  } else if (row.privacy === "private" && viewerId !== row.user_id) {
    res.status(403).json({ error: "Private media access denied." });
    return;
  }
  const resolved = path6.resolve(UPLOADS_DIR, row.file_path);
  if (!isPathInsideDir(resolved, UPLOADS_DIR)) {
    res.status(404).json({ error: "File unavailable." });
    return;
  }
  if (!fs5.existsSync(resolved)) {
    const restored = await restoreRemoteMediaBlob(row.file_path, resolved);
    if (!restored || !fs5.existsSync(resolved)) {
      res.status(404).json({ error: "File unavailable." });
      return;
    }
  }
  if (isDownload) {
    res.download(resolved, row.original_name);
  } else {
    res.sendFile(resolved);
  }
});
mediaRouter.delete("/:id", requireAuth, (req, res) => {
  const mediaId = String(req.params.id);
  const row = db.prepare("SELECT id, file_path FROM media_library WHERE id = ? AND user_id = ?").get(mediaId, req.user.id);
  if (!row) {
    res.status(404).json({ error: "Media item not found." });
    return;
  }
  const resolved = path6.resolve(UPLOADS_DIR, row.file_path);
  if (isPathInsideDir(resolved, UPLOADS_DIR) && fs5.existsSync(resolved)) {
    fs5.unlinkSync(resolved);
  }
  db.prepare("DELETE FROM media_library WHERE id = ?").run(mediaId);
  void deleteRemoteMediaBlob(row.file_path);
  triggerRemoteDbSync();
  res.json({ ok: true });
});
mediaRouter.post("/ai-effect", requireAuth, (req, res) => {
  if (!req.user.is_premium && req.user.role !== "owner") {
    res.status(403).json({ error: "Smart Studio Effects require VIBE TRIBE Premium Membership." });
    return;
  }
  const { mood } = req.body;
  const preset = generateSmartColorGrade(mood);
  res.json({ preset });
});

// server/routes/chat.ts
import { Router as Router6 } from "express";
import crypto9 from "node:crypto";

// src/lib/chatHelpers.ts
function parseReactionsMap(rawJson) {
  if (!rawJson) return {};
  try {
    const parsed = JSON.parse(rawJson);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return {};
    const out = {};
    for (const [emoji, users] of Object.entries(parsed)) {
      if (typeof emoji === "string" && emoji.trim() && Array.isArray(users)) {
        const cleanUsers = Array.from(
          new Set(users.filter((u) => typeof u === "string" && u.length > 0))
        );
        if (cleanUsers.length > 0) {
          out[emoji] = cleanUsers;
        }
      }
    }
    return out;
  } catch {
    return {};
  }
}
function toggleReactionMap(current, emoji, userId) {
  const cleanEmoji = (emoji || "").trim();
  if (!cleanEmoji || cleanEmoji.length > 16 || !userId) {
    return current;
  }
  const next = {};
  for (const [k, v] of Object.entries(current)) {
    if (Array.isArray(v) && v.length > 0) {
      next[k] = [...v];
    }
  }
  const existing = next[cleanEmoji] || [];
  if (existing.includes(userId)) {
    const filtered = existing.filter((id) => id !== userId);
    if (filtered.length > 0) {
      next[cleanEmoji] = filtered;
    } else {
      delete next[cleanEmoji];
    }
  } else {
    next[cleanEmoji] = [...existing, userId];
  }
  return next;
}
function buildReplyPreview(msg) {
  const cleanText = (msg.text || "").replace(/\[VIBE_MEDIA:[^\]]+\]/g, "").replace(/https?:\/\/\S+\/\?post=\S+/gi, "").trim();
  if (cleanText) {
    return cleanText.length > 90 ? `${cleanText.slice(0, 87)}...` : cleanText;
  }
  if (msg.mediaType === "image") return "\u{1F4F7} Photo";
  if (msg.mediaType === "video") return "\u{1F3AC} Video";
  if (msg.mediaType === "location") return `\u{1F4CD} ${msg.fileName || "Location"}`;
  if (msg.fileName) return `\u{1F4C4} ${msg.fileName}`;
  if ((msg.text || "").includes("[VIBE_MEDIA:")) return "\u2728 GIF / Sticker";
  return "Message";
}

// server/routes/chat.ts
var chatRouter = Router6();
function serializeDmMessage(m) {
  return {
    id: m.id,
    senderId: m.sender_id,
    receiverId: m.receiver_id,
    text: m.text,
    mediaUrl: m.media_url,
    mediaType: m.media_type,
    fileName: m.file_name,
    status: m.status,
    replyTo: m.reply_to_id ? {
      id: m.reply_to_id,
      text: m.reply_preview || "Message",
      senderName: m.reply_sender_name || "User"
    } : null,
    reactions: parseReactionsMap(m.reactions_json),
    createdAt: m.created_at
  };
}
chatRouter.get("/conversations", requireAuth, (req, res) => {
  syncExpiredSubscriptions();
  const userId = req.user.id;
  const peers = db.prepare(
    `SELECT DISTINCT
         CASE WHEN sender_id = ? THEN receiver_id ELSE sender_id END AS peer_id
       FROM messages
       WHERE sender_id = ? OR receiver_id = ?`
  ).all(userId, userId, userId);
  const peerIds = new Set(peers.map((p) => p.peer_id));
  const otherUsers = db.prepare("SELECT id FROM users WHERE id != ? AND status = 'active' LIMIT 20").all(userId);
  for (const u of otherUsers) peerIds.add(u.id);
  const conversations = Array.from(peerIds).map((peerId) => {
    const peer = db.prepare(
      "SELECT id, username, display_name, avatar_url, vip_badge, profile_frame, is_premium, premium_expires_at FROM users WHERE id = ?"
    ).get(peerId);
    if (!peer) return null;
    const blocked = db.prepare(
      "SELECT 1 FROM blocks WHERE (blocker_id = ? AND blocked_id = ?) OR (blocker_id = ? AND blocked_id = ?)"
    ).get(userId, peerId, peerId, userId);
    if (blocked) return null;
    const lastMsg = db.prepare(
      `SELECT * FROM messages
           WHERE (sender_id = ? AND receiver_id = ?) OR (sender_id = ? AND receiver_id = ?)
           ORDER BY created_at DESC LIMIT 1`
    ).get(userId, peerId, peerId, userId);
    const unreadCount = db.prepare(
      "SELECT COUNT(*) as c FROM messages WHERE sender_id = ? AND receiver_id = ? AND status != 'read'"
    ).get(peerId, userId).c;
    return {
      peer: {
        id: peer.id,
        username: peer.username,
        displayName: peer.display_name,
        avatarUrl: peer.avatar_url,
        vipBadge: peer.vip_badge,
        profileFrame: peer.profile_frame,
        isPremium: Boolean(peer.is_premium && (!peer.premium_expires_at || peer.premium_expires_at > Date.now())),
        online: isUserOnline(peer.id)
      },
      lastMessage: lastMsg ? {
        id: lastMsg.id,
        text: lastMsg.text || (lastMsg.media_type ? `[${lastMsg.media_type}]` : ""),
        senderId: lastMsg.sender_id,
        status: lastMsg.status,
        createdAt: lastMsg.created_at
      } : null,
      unreadCount
    };
  }).filter(Boolean).sort((a, b) => (b.lastMessage?.createdAt || 0) - (a.lastMessage?.createdAt || 0));
  res.json({ conversations });
});
chatRouter.get("/messages/:peerId", requireAuth, (req, res) => {
  const userId = req.user.id;
  const peerId = String(req.params.peerId);
  const rows = db.prepare(
    `SELECT * FROM (
         SELECT * FROM messages
         WHERE (sender_id = ? AND receiver_id = ?) OR (sender_id = ? AND receiver_id = ?)
         ORDER BY created_at DESC LIMIT 500
       )
       ORDER BY created_at ASC`
  ).all(userId, peerId, peerId, userId);
  db.prepare(
    "UPDATE messages SET status = 'read' WHERE sender_id = ? AND receiver_id = ? AND status != 'read'"
  ).run(peerId, userId);
  sendToUser(peerId, "chat:read", { byUserId: userId });
  res.json({
    messages: rows.map(serializeDmMessage)
  });
});
chatRouter.post("/messages/:peerId", requireAuth, (req, res) => {
  const user = req.user;
  const peerId = String(req.params.peerId);
  const blocked = db.prepare(
    "SELECT 1 FROM blocks WHERE (blocker_id = ? AND blocked_id = ?) OR (blocker_id = ? AND blocked_id = ?)"
  ).get(user.id, peerId, peerId, user.id);
  if (blocked) {
    res.status(403).json({ error: "Cannot message a blocked user." });
    return;
  }
  const { text, mediaUrl, mediaType, fileName, replyToId } = req.body;
  const cleanText = (text || "").trim().slice(0, 2e3);
  if (!cleanText && !mediaUrl) {
    res.status(400).json({ error: "Message text or media attachment is required." });
    return;
  }
  let resolvedReplyId = "";
  let resolvedReplyPreview = "";
  let resolvedReplySender = "";
  if (replyToId && typeof replyToId === "string") {
    const target = db.prepare(
      `SELECT m.id, m.text, m.media_type, m.file_name, u.display_name
         FROM messages m
         JOIN users u ON u.id = m.sender_id
         WHERE m.id = ?
           AND ((m.sender_id = ? AND m.receiver_id = ?) OR (m.sender_id = ? AND m.receiver_id = ?))`
    ).get(replyToId.trim(), user.id, peerId, peerId, user.id);
    if (target) {
      resolvedReplyId = target.id;
      resolvedReplyPreview = buildReplyPreview({
        text: target.text,
        mediaType: target.media_type,
        fileName: target.file_name
      });
      resolvedReplySender = target.display_name;
    }
  }
  const id = `msg_${crypto9.randomUUID()}`;
  const now = Date.now();
  const initialStatus = isUserOnline(peerId) ? "delivered" : "sent";
  db.prepare(
    `INSERT INTO messages (
       id, sender_id, receiver_id, text, media_url, media_type, file_name, status,
       reply_to_id, reply_preview, reply_sender_name, reactions_json, created_at
     ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, '{}', ?)`
  ).run(
    id,
    user.id,
    peerId,
    cleanText,
    mediaUrl || "",
    mediaType || "",
    fileName || "",
    initialStatus,
    resolvedReplyId,
    resolvedReplyPreview,
    resolvedReplySender,
    now
  );
  const msgObj = {
    id,
    senderId: user.id,
    receiverId: peerId,
    text: cleanText,
    mediaUrl: mediaUrl || "",
    mediaType: mediaType || "",
    fileName: fileName || "",
    status: initialStatus,
    replyTo: resolvedReplyId ? { id: resolvedReplyId, text: resolvedReplyPreview, senderName: resolvedReplySender } : null,
    reactions: {},
    createdAt: now
  };
  sendToUser(peerId, "chat:message", msgObj);
  createNotification(
    peerId,
    user.id,
    "message",
    `New message from ${user.display_name}`,
    cleanText ? cleanText.slice(0, 80) : `Shared a ${mediaType || "file"}`,
    { peerId: user.id, chatTab: "direct", messageId: id }
  );
  res.status(201).json({ message: msgObj });
});
chatRouter.post("/messages/:peerId/:messageId/react", requireAuth, (req, res) => {
  const userId = req.user.id;
  const peerId = String(req.params.peerId);
  const messageId = String(req.params.messageId);
  const { emoji } = req.body;
  const cleanEmoji = (emoji || "").trim();
  if (!cleanEmoji || cleanEmoji.length > 16) {
    res.status(400).json({ error: "Valid reaction emoji is required." });
    return;
  }
  const row = db.prepare(
    `SELECT id, sender_id, receiver_id, reactions_json FROM messages
       WHERE id = ? AND ((sender_id = ? AND receiver_id = ?) OR (sender_id = ? AND receiver_id = ?))`
  ).get(messageId, userId, peerId, peerId, userId);
  if (!row) {
    res.status(404).json({ error: "Message not found in this conversation." });
    return;
  }
  const updated = toggleReactionMap(parseReactionsMap(row.reactions_json), cleanEmoji, userId);
  db.prepare("UPDATE messages SET reactions_json = ? WHERE id = ?").run(JSON.stringify(updated), row.id);
  const eventPayload = {
    messageId: row.id,
    senderId: row.sender_id,
    receiverId: row.receiver_id,
    reactions: updated
  };
  sendToUser(peerId, "chat:react", eventPayload);
  sendToUser(userId, "chat:react", eventPayload);
  res.json({ messageId: row.id, reactions: updated });
});
chatRouter.delete("/messages/:peerId/:messageId", requireAuth, (req, res) => {
  const userId = req.user.id;
  const peerId = String(req.params.peerId);
  const messageId = String(req.params.messageId);
  const row = db.prepare(
    `SELECT id, sender_id, receiver_id FROM messages
       WHERE id = ? AND ((sender_id = ? AND receiver_id = ?) OR (sender_id = ? AND receiver_id = ?))`
  ).get(messageId, userId, peerId, peerId, userId);
  if (!row) {
    res.status(404).json({ error: "Message not found." });
    return;
  }
  if (row.sender_id !== userId) {
    res.status(403).json({ error: "Only the sender can delete this message." });
    return;
  }
  db.prepare("DELETE FROM messages WHERE id = ?").run(row.id);
  const eventPayload = {
    messageId: row.id,
    senderId: row.sender_id,
    receiverId: row.receiver_id
  };
  sendToUser(peerId, "chat:delete", eventPayload);
  sendToUser(userId, "chat:delete", eventPayload);
  res.json({ ok: true, deletedId: row.id });
});
chatRouter.get("/calls", requireAuth, (req, res) => {
  const userId = req.user.id;
  const rows = db.prepare(
    `SELECT c.*,
         cu.display_name AS caller_name, cu.avatar_url AS caller_avatar,
         ru.display_name AS callee_name, ru.avatar_url AS callee_avatar
       FROM calls c
       JOIN users cu ON cu.id = c.caller_id
       JOIN users ru ON ru.id = c.callee_id
       WHERE c.caller_id = ? OR c.callee_id = ?
       ORDER BY c.started_at DESC LIMIT 50`
  ).all(userId, userId);
  res.json({ calls: rows });
});
chatRouter.get("/notifications", requireAuth, (req, res) => {
  const now = Date.now();
  const rows = db.prepare(
    `SELECT n.*,
              a.username AS actor_username,
              a.display_name AS actor_display_name,
              a.avatar_url AS actor_avatar_url,
              a.is_premium AS actor_is_premium,
              a.premium_expires_at AS actor_premium_expires_at
       FROM notifications n
       LEFT JOIN users a ON a.id = n.actor_id
       WHERE n.user_id = ?
       ORDER BY n.created_at DESC
       LIMIT 80`
  ).all(req.user.id);
  res.json({
    notifications: rows.map((n) => {
      let meta = {};
      if (n.meta_json) {
        try {
          meta = JSON.parse(n.meta_json);
        } catch {
          meta = {};
        }
      }
      const actor = n.actor_id && n.actor_username ? {
        id: n.actor_id,
        username: n.actor_username,
        displayName: n.actor_display_name || n.actor_username,
        avatarUrl: n.actor_avatar_url || "",
        isPremium: Boolean(
          n.actor_is_premium && (!n.actor_premium_expires_at || n.actor_premium_expires_at > now)
        )
      } : null;
      return {
        id: n.id,
        type: n.type,
        title: n.title,
        body: n.body,
        isRead: Boolean(n.is_read),
        actorId: n.actor_id,
        actor,
        meta,
        createdAt: n.created_at
      };
    })
  });
});
chatRouter.post("/notifications/read", requireAuth, (req, res) => {
  db.prepare("UPDATE notifications SET is_read = 1 WHERE user_id = ?").run(req.user.id);
  res.json({ ok: true });
});

// server/routes/payments.ts
import { Router as Router7 } from "express";
import crypto10 from "node:crypto";
import express from "express";

// src/lib/subscriptions.ts
var DAY_MS = 24 * 60 * 60 * 1e3;
var DEFAULT_SUBSCRIPTION_PLANS = [
  {
    id: "weekly",
    name: "Weekly",
    subtitle: "Starter",
    durationDays: 7,
    priceInr: 19,
    highlight: null,
    sortOrder: 1
  },
  {
    id: "monthly",
    name: "Monthly",
    subtitle: "Popular",
    durationDays: 30,
    priceInr: 49,
    highlight: "POPULAR",
    sortOrder: 2
  },
  {
    id: "quarterly",
    name: "3 Months",
    subtitle: "Best Value",
    durationDays: 90,
    priceInr: 129,
    highlight: null,
    sortOrder: 3
  },
  {
    id: "half_yearly",
    name: "6 Months",
    subtitle: "Smart Choice",
    durationDays: 180,
    priceInr: 229,
    highlight: null,
    sortOrder: 4
  },
  {
    id: "yearly",
    name: "Yearly",
    subtitle: "Best Deal",
    durationDays: 365,
    priceInr: 399,
    highlight: "BEST DEAL",
    sortOrder: 5
  }
];
var PREMIUM_BENEFITS = [
  {
    id: 1,
    title: "Premium Blue Badge",
    detail: "Signature animated VIBE TRIBE Premium checkmark beside your username across profiles, feed, comments, reels, stories, search, and chats."
  },
  {
    id: 2,
    title: "Exclusive Profile Themes",
    detail: "Unlock Royal Indigo, Velvet Rose, and deep midnight profile backdrops."
  },
  {
    id: 3,
    title: "Unlimited Chat",
    detail: "Seamless 1:1 messaging and media sharing across friends, subject to platform safety rules."
  },
  {
    id: 4,
    title: "Exclusive Stickers & Emojis",
    detail: "Access premium Snap Studio stickers, camera overlays, and creator reaction sets."
  },
  {
    id: 5,
    title: "Profile Visitor Insights",
    detail: "See which VIBE TRIBE members recently viewed your profile."
  },
  {
    id: 6,
    title: "Advanced Profile Customization",
    detail: "Unlock animated DP frames, editorial Playfair typography, and luminous glow name effects."
  },
  {
    id: 7,
    title: "Exclusive Premium Features",
    detail: "Access 200+ signature camera presets and VIBE TRIBE Smart Studio color grading."
  },
  {
    id: 8,
    title: "Ad-Free Experience",
    detail: "Browse feeds, stories, and reels with zero promotional clutter."
  },
  {
    id: 9,
    title: "Premium Profile Appearance",
    detail: "Distinctive luminous rings and elevated profile card styling."
  },
  {
    id: 10,
    title: "Special Premium Member Label",
    detail: "Featured Premium Member badge displayed on your profile card and dashboard."
  }
];
function isValidSubscriptionPlanId(planId) {
  return DEFAULT_SUBSCRIPTION_PLANS.some((p) => p.id === planId);
}
function computeSubscriptionPeriod(durationDays, currentExpiresAt, nowMs = Date.now()) {
  const safeDays = Math.max(1, Math.round(durationDays));
  const baseStart = currentExpiresAt && Number.isFinite(currentExpiresAt) && currentExpiresAt > nowMs ? currentExpiresAt : nowMs;
  return {
    startedAt: nowMs,
    expiresAt: baseStart + safeDays * DAY_MS
  };
}
function isSubscriptionActive(expiresAt, status2, nowMs = Date.now()) {
  if (status2 && status2 !== "active") return false;
  if (!expiresAt || !Number.isFinite(expiresAt)) return false;
  return expiresAt > nowMs;
}
function getRemainingDays(expiresAt, nowMs = Date.now()) {
  if (!expiresAt || !Number.isFinite(expiresAt) || expiresAt <= nowMs) return 0;
  return Math.max(1, Math.ceil((expiresAt - nowMs) / DAY_MS));
}
function validatePlanUpdate(priceInr, durationDays) {
  const p = Math.round(Number(priceInr));
  const d = Math.round(Number(durationDays));
  if (!Number.isFinite(p) || p < 1 || p > 99999) {
    return { valid: false, error: "Plan price must be between \u20B91 and \u20B999,999." };
  }
  if (!Number.isFinite(d) || d < 1 || d > 3650) {
    return { valid: false, error: "Validity duration must be between 1 and 3,650 days." };
  }
  return { valid: true, priceInr: p, durationDays: d };
}
function sanitizeAdminAdjustment(action, durationDays) {
  const allowed = ["activate", "extend", "suspend", "cancel", "expire"];
  if (!allowed.includes(action)) {
    return { valid: false, error: "Invalid subscription management action." };
  }
  if (action === "activate" || action === "extend") {
    const days = Math.round(Number(durationDays || 30));
    if (!Number.isFinite(days) || days < 1 || days > 3650) {
      return { valid: false, error: "Duration must be between 1 and 3,650 days." };
    }
    return { valid: true, normalizedAction: action, days };
  }
  return { valid: true, normalizedAction: action };
}

// server/routes/payments.ts
var OFFICIAL_PAYTM_QR_SQUARE_URL = "/assets/payments/paytm_qr_square.jpg";
var OFFICIAL_PAYTM_QR_URL = "/assets/payments/paytm_qr_full.jpg";
var paymentsRouter = Router7();
function getSubscriptionPlans() {
  const rows = db.prepare("SELECT * FROM subscription_plans ORDER BY sort_order ASC").all();
  return rows.map((p) => ({
    id: p.id,
    name: p.name,
    subtitle: p.subtitle,
    durationDays: p.duration_days,
    priceInr: p.price_inr,
    highlight: p.highlight === "POPULAR" || p.highlight === "BEST DEAL" ? p.highlight : null,
    sortOrder: p.sort_order,
    active: Boolean(p.active)
  }));
}
function getRazorpayConfig() {
  const keyId = process.env.RAZORPAY_KEY_ID?.trim();
  const keySecret = process.env.RAZORPAY_KEY_SECRET?.trim();
  const webhookSecret = process.env.RAZORPAY_WEBHOOK_SECRET?.trim();
  return { keyId, keySecret, webhookSecret };
}
function getManualPaymentSettings() {
  const row = db.prepare("SELECT upi_id, payee_name, qr_image_url, instructions, updated_at FROM payment_settings WHERE id = 'default'").get();
  const upiId = (row?.upi_id || process.env.MANUAL_UPI_ID || "sudip0007@ptyes").trim();
  const payeeName = (row?.payee_name || process.env.MANUAL_PAYEE_NAME || "Sudip Dutta").trim();
  const rawQr = (row?.qr_image_url || "").trim();
  const qrImageUrl = rawQr && rawQr !== "/owner-upi-qr.png" ? rawQr : OFFICIAL_PAYTM_QR_SQUARE_URL;
  const qrAlternateUrl = qrImageUrl === OFFICIAL_PAYTM_QR_URL ? OFFICIAL_PAYTM_QR_SQUARE_URL : OFFICIAL_PAYTM_QR_URL;
  const instructions = row?.instructions || "Scan this Paytm QR code (or pay to sudip0007@ptyes), enter the exact plan amount, and submit your UTR number + optional screenshot for Owner bank verification.";
  return {
    upiId,
    payeeName,
    qrImageUrl,
    qrAlternateUrl,
    instructions,
    configured: Boolean(qrImageUrl || upiId)
  };
}
function activateVerifiedSubscriptionForUser(userId, planId, orderId, paymentId, reviewerId, ownerNote) {
  const now = Date.now();
  syncExpiredSubscriptions(userId);
  const existingOrderSub = db.prepare("SELECT id FROM user_subscriptions WHERE order_id = ?").get(orderId);
  if (existingOrderSub) {
    return;
  }
  if (paymentId) {
    const existingPaymentSub = db.prepare("SELECT id FROM user_subscriptions WHERE payment_id = ? AND payment_id != ''").get(paymentId);
    if (existingPaymentSub) {
      return;
    }
  }
  const effectivePlanId = isValidSubscriptionPlanId(planId) ? planId : "monthly";
  const plan = db.prepare("SELECT * FROM subscription_plans WHERE id = ?").get(effectivePlanId);
  const planName = plan?.name || "Monthly";
  const durationDays = plan?.duration_days || 30;
  const priceInr = plan?.price_inr || 49;
  const currentUser = db.prepare("SELECT premium_expires_at, premium_started_at FROM users WHERE id = ?").get(userId);
  const prevActiveSub = db.prepare(
    "SELECT id, renewed_count, expires_at FROM user_subscriptions WHERE user_id = ? AND status = 'active' ORDER BY expires_at DESC LIMIT 1"
  ).get(userId);
  const currentExpiry = Math.max(currentUser?.premium_expires_at || 0, prevActiveSub?.expires_at || 0);
  const { startedAt, expiresAt } = computeSubscriptionPeriod(durationDays, currentExpiry || null, now);
  const effectiveStartedAt = currentExpiry > now && currentUser?.premium_started_at ? currentUser.premium_started_at : startedAt;
  const priorHistoryCount = db.prepare("SELECT COUNT(*) as c FROM user_subscriptions WHERE user_id = ?").get(userId).c;
  const renewedCount = priorHistoryCount > 0 ? priorHistoryCount : 0;
  if (prevActiveSub) {
    db.prepare("UPDATE user_subscriptions SET status = 'expired', updated_at = ? WHERE user_id = ? AND status = 'active'").run(
      now,
      userId
    );
  }
  db.prepare(
    `UPDATE transactions
     SET status = 'verified',
         payment_id = CASE WHEN ? != '' THEN ? ELSE payment_id END,
         reviewed_by = COALESCE(?, reviewed_by),
         reviewed_at = ?,
         owner_note = COALESCE(?, owner_note),
         verified_at = ?
     WHERE order_id = ?`
  ).run(paymentId, paymentId, reviewerId || null, now, ownerNote || null, now, orderId);
  const subId = `sub_${crypto10.randomUUID()}`;
  db.prepare(
    `INSERT INTO user_subscriptions (
       id, user_id, plan_id, plan_name, price_inr, duration_days, status,
       started_at, expires_at, renewed_count, order_id, payment_id, created_at, updated_at
     ) VALUES (?, ?, ?, ?, ?, ?, 'active', ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    subId,
    userId,
    effectivePlanId,
    planName,
    priceInr,
    durationDays,
    startedAt,
    expiresAt,
    renewedCount,
    orderId,
    paymentId,
    now,
    now
  );
  db.prepare(
    `UPDATE users
     SET is_premium = 1,
         premium_plan_id = ?,
         premium_started_at = ?,
         premium_expires_at = ?,
         chat_call_unlocked = 1,
         vip_badge = CASE WHEN vip_badge = '' THEN 'VIP' ELSE vip_badge END
     WHERE id = ?`
  ).run(effectivePlanId, effectiveStartedAt, expiresAt, userId);
  const expiryStr = new Date(expiresAt).toLocaleDateString("en-IN", {
    day: "numeric",
    month: "short",
    year: "numeric"
  });
  createNotification(
    userId,
    reviewerId || null,
    "payment",
    "VIBE TRIBE Premium Active",
    `Your ${planName} (${durationDays} Days) subscription is active until ${expiryStr}. Your Premium Blue Badge is live!`
  );
  const freshUser = db.prepare("SELECT * FROM users WHERE id = ?").get(userId);
  if (freshUser) {
    sendToUser(userId, "user:entitlements_updated", {
      purpose: "premium_subscription",
      planId: effectivePlanId,
      user: sanitizeUserPublic(freshUser, true)
    });
  }
}
function unlockFeatureForUser(userId, purpose, orderId, paymentId, reviewerId, ownerNote, planIdHint) {
  if (purpose === "premium_subscription" || purpose === "premium_membership") {
    activateVerifiedSubscriptionForUser(
      userId,
      planIdHint || "monthly",
      orderId,
      paymentId,
      reviewerId,
      ownerNote
    );
    return;
  }
  const now = Date.now();
  db.prepare(
    `UPDATE transactions
     SET status = 'verified',
         payment_id = CASE WHEN ? != '' THEN ? ELSE payment_id END,
         reviewed_by = COALESCE(?, reviewed_by),
         reviewed_at = ?,
         owner_note = COALESCE(?, owner_note),
         verified_at = ?
     WHERE order_id = ?`
  ).run(paymentId, paymentId, reviewerId || null, now, ownerNote || null, now, orderId);
  if (purpose === "chat_call_unlock") {
    db.prepare("UPDATE users SET chat_call_unlocked = 1 WHERE id = ?").run(userId);
  }
}
paymentsRouter.get("/catalog", (_req, res) => {
  const items = db.prepare("SELECT * FROM premium_items ORDER BY created_at ASC").all();
  const { keyId, keySecret } = getRazorpayConfig();
  const subscriptionPlans = getSubscriptionPlans();
  res.json({
    items,
    subscriptionPlans,
    benefits: PREMIUM_BENEFITS,
    gatewayConfigured: Boolean(keyId && keySecret),
    manualPayment: getManualPaymentSettings(),
    supportedMethods: ["Paytm QR (UPI)", "GPay / PhonePe", "UTR Verification"]
  });
});
paymentsRouter.get("/manual-settings", (_req, res) => {
  res.json({ manualPayment: getManualPaymentSettings() });
});
paymentsRouter.get("/subscription-status", requireAuth, (req, res) => {
  const userId = req.user.id;
  syncExpiredSubscriptions(userId);
  const freshUser = db.prepare("SELECT * FROM users WHERE id = ?").get(userId);
  const rows = db.prepare("SELECT * FROM user_subscriptions WHERE user_id = ? ORDER BY created_at DESC LIMIT 30").all(userId);
  const history = rows.map((r) => ({
    id: r.id,
    userId: r.user_id,
    planId: r.plan_id,
    planName: r.plan_name,
    priceInr: r.price_inr,
    durationDays: r.duration_days,
    status: r.status,
    startedAt: r.started_at,
    expiresAt: r.expires_at,
    renewedCount: r.renewed_count,
    orderId: r.order_id,
    paymentId: r.payment_id,
    cancelledBy: r.cancelled_by,
    cancelReason: r.cancel_reason,
    createdAt: r.created_at,
    updatedAt: r.updated_at
  }));
  const now = Date.now();
  const activeSub = history.find((s) => isSubscriptionActive(s.expiresAt, s.status, now)) || null;
  const latestSub = activeSub || history[0] || null;
  const isPrem = Boolean(
    freshUser.is_premium && (!freshUser.premium_expires_at || freshUser.premium_expires_at > now)
  );
  const remainingDays = isPrem ? getRemainingDays(activeSub?.expiresAt ?? freshUser.premium_expires_at, now) : 0;
  const { keyId, keySecret } = getRazorpayConfig();
  res.json({
    user: sanitizeUserPublic(freshUser, true),
    isPremium: isPrem,
    blueBadgeActive: isPrem,
    membershipStatus: isPrem ? "active" : latestSub?.status === "cancelled" || latestSub?.status === "suspended" ? latestSub.status : "expired",
    activeSubscription: activeSub,
    latestSubscription: latestSub,
    remainingDays,
    history,
    subscriptionPlans: getSubscriptionPlans(),
    benefits: PREMIUM_BENEFITS,
    gatewayConfigured: Boolean(keyId && keySecret),
    manualPayment: getManualPaymentSettings()
  });
});
paymentsRouter.post("/manual-submit", requireAuth, (req, res) => {
  const user = req.user;
  const { planId, amountInr, utr, utrReference, payerUpiId, screenshotUrl } = req.body;
  const resolvedPlanId = planId && isValidSubscriptionPlanId(planId) ? planId : null;
  if (!resolvedPlanId) {
    res.status(400).json({ error: "Select a valid VIBE TRIBE Premium subscription plan." });
    return;
  }
  const plan = db.prepare("SELECT * FROM subscription_plans WHERE id = ? AND active = 1").get(resolvedPlanId);
  if (!plan) {
    res.status(404).json({ error: "Selected subscription plan is currently unavailable." });
    return;
  }
  const check = validateManualPaytmSubmission({
    amountInr: Number(amountInr),
    expectedPriceInr: plan.price_inr,
    utr: String(utr || utrReference || ""),
    payerUpiId: payerUpiId ? String(payerUpiId) : "",
    screenshotUrl: screenshotUrl ? String(screenshotUrl) : ""
  });
  if (!check.valid || !check.cleanUtr || !check.amountInr) {
    res.status(400).json({ error: check.error || "Invalid Paytm payment details." });
    return;
  }
  const existingUtr = db.prepare(
    "SELECT id, status FROM transactions WHERE utr_reference = ? AND status IN ('pending', 'pending_approval', 'verified') LIMIT 1"
  ).get(check.cleanUtr);
  if (existingUtr) {
    res.status(409).json({
      error: existingUtr.status === "verified" ? "This UTR number has already been verified and redeemed." : "A payment request with this UTR number is already pending Owner verification."
    });
    return;
  }
  const now = Date.now();
  const txnId = `txn_${crypto10.randomUUID()}`;
  const orderId = `PAYTM_${now}_${crypto10.randomBytes(3).toString("hex").toUpperCase()}`;
  const amountPaise = Math.max(100, Math.round(plan.price_inr * 100));
  db.prepare(
    `INSERT INTO transactions (
       id, user_id, order_id, payment_id, purpose, plan_id, duration_days,
       amount_paise, submitted_amount_inr, currency, status, gateway, payment_method,
       utr_reference, payer_upi_id, screenshot_url, owner_note, created_at
     ) VALUES (?, ?, ?, '', 'premium_subscription', ?, ?, ?, ?, 'INR', 'pending', 'manual_paytm_qr', 'paytm_qr', ?, ?, ?, '', ?)`
  ).run(
    txnId,
    user.id,
    orderId,
    plan.id,
    plan.duration_days,
    amountPaise,
    check.amountInr,
    check.cleanUtr,
    check.cleanPayerUpi || "",
    check.cleanScreenshotUrl || "",
    now
  );
  const owners = db.prepare("SELECT id FROM users WHERE role = 'owner'").all();
  for (const owner of owners) {
    createNotification(
      owner.id,
      user.id,
      "payment",
      "New Paytm Payment Request",
      `@${user.username} submitted \u20B9${check.amountInr} (${plan.name}) \xB7 UTR ${check.cleanUtr}. Check Paytm/Bank before approving.`
    );
    sendToUser(owner.id, "owner:payment_request", {
      txnId,
      userId: user.id,
      username: user.username,
      planId: plan.id,
      amountInr: check.amountInr,
      utr: check.cleanUtr
    });
  }
  recordSecurityEvent(
    user.id,
    "manual_paytm_submitted",
    req.ip,
    `Pending Paytm QR request \u20B9${check.amountInr} (${plan.id}) UTR ${check.cleanUtr}`
  );
  const createdTxn = db.prepare("SELECT * FROM transactions WHERE id = ?").get(txnId);
  res.status(201).json({
    submitted: true,
    status: "pending",
    message: "Payment details submitted! Your Premium will activate immediately once Admin verifies actual credit in Paytm / bank.",
    transaction: createdTxn
  });
});
paymentsRouter.post("/create-order", requireAuth, async (req, res) => {
  const user = req.user;
  const { planId, purpose } = req.body;
  const resolvedPlanId = planId && isValidSubscriptionPlanId(planId) ? planId : purpose === "premium_membership" ? "monthly" : null;
  if (!resolvedPlanId) {
    res.status(400).json({ error: "Select a valid VIBE TRIBE Premium subscription plan." });
    return;
  }
  const plan = db.prepare("SELECT * FROM subscription_plans WHERE id = ? AND active = 1").get(resolvedPlanId);
  if (!plan) {
    res.status(404).json({ error: "Selected subscription plan is currently unavailable." });
    return;
  }
  const { keyId, keySecret } = getRazorpayConfig();
  if (!keyId || !keySecret) {
    res.status(503).json({
      code: "PAYMENT_NOT_CONFIGURED",
      error: "Online payment gateway (RAZORPAY_KEY_ID & RAZORPAY_KEY_SECRET) is not configured on the server yet. Add your Razorpay API credentials in environment variables to accept live UPI, Google Pay & PhonePe payments."
    });
    return;
  }
  const amountPaise = Math.max(100, Math.round(plan.price_inr * 100));
  const authHeader = Buffer.from(`${keyId}:${keySecret}`).toString("base64");
  try {
    const rzpRes = await fetch("https://api.razorpay.com/v1/orders", {
      method: "POST",
      headers: {
        Authorization: `Basic ${authHeader}`,
        "Content-Type": "application/json"
      },
      body: JSON.stringify({
        amount: amountPaise,
        currency: "INR",
        receipt: `vt_${resolvedPlanId}_${Date.now()}`,
        notes: {
          userId: user.id,
          planId: resolvedPlanId,
          durationDays: String(plan.duration_days),
          purpose: "premium_subscription"
        }
      })
    });
    if (!rzpRes.ok) {
      const errText = await rzpRes.text();
      res.status(502).json({ error: `Payment order creation failed: ${errText}` });
      return;
    }
    const orderData = await rzpRes.json();
    db.prepare(
      `INSERT INTO transactions (
         id, user_id, order_id, purpose, plan_id, duration_days,
         amount_paise, currency, status, gateway, payment_method, created_at
       ) VALUES (?, ?, ?, 'premium_subscription', ?, ?, ?, 'INR', 'pending', 'razorpay', 'razorpay_upi', ?)`
    ).run(
      `txn_${crypto10.randomUUID()}`,
      user.id,
      orderData.id,
      resolvedPlanId,
      plan.duration_days,
      amountPaise,
      Date.now()
    );
    res.status(201).json({
      orderId: orderData.id,
      amount: orderData.amount,
      currency: orderData.currency,
      keyId,
      planId: resolvedPlanId,
      planName: plan.name,
      durationDays: plan.duration_days
    });
  } catch (err) {
    res.status(502).json({
      error: err instanceof Error ? err.message : "Unable to reach Razorpay Orders API."
    });
  }
});
paymentsRouter.post("/verify", requireAuth, async (req, res) => {
  const { razorpay_order_id, razorpay_payment_id, razorpay_signature } = req.body;
  if (!razorpay_order_id || !razorpay_payment_id || !razorpay_signature) {
    res.status(400).json({ error: "Missing payment verification fields." });
    return;
  }
  const { keyId, keySecret } = getRazorpayConfig();
  if (!keyId || !keySecret) {
    res.status(503).json({ error: "Payment gateway credentials not configured on server." });
    return;
  }
  const txn = db.prepare("SELECT * FROM transactions WHERE order_id = ? AND user_id = ?").get(razorpay_order_id, req.user.id);
  if (!txn) {
    res.status(404).json({ error: "Transaction order not found." });
    return;
  }
  if (txn.status === "verified") {
    const freshUser2 = db.prepare("SELECT * FROM users WHERE id = ?").get(req.user.id);
    res.json({ verified: true, duplicate: true, user: sanitizeUserPublic(freshUser2, true) });
    return;
  }
  const duplicatePaymentId = db.prepare("SELECT id FROM transactions WHERE payment_id = ? AND status = 'verified'").get(razorpay_payment_id);
  if (duplicatePaymentId) {
    res.status(409).json({ error: "This payment reference has already been verified and applied." });
    return;
  }
  const expectedSig = crypto10.createHmac("sha256", keySecret).update(`${razorpay_order_id}|${razorpay_payment_id}`).digest("hex");
  const sigBuf = Buffer.from(razorpay_signature, "utf8");
  const expBuf = Buffer.from(expectedSig, "utf8");
  if (sigBuf.length !== expBuf.length || !crypto10.timingSafeEqual(sigBuf, expBuf)) {
    db.prepare("UPDATE transactions SET status = 'failed' WHERE order_id = ?").run(razorpay_order_id);
    recordSecurityEvent(req.user.id, "payment_signature_failed", req.ip, `Bad signature for ${razorpay_order_id}`);
    res.status(400).json({ error: "Payment signature verification failed. Premium remains locked." });
    return;
  }
  const authHeader = Buffer.from(`${keyId}:${keySecret}`).toString("base64");
  const pmtRes = await fetch(
    `https://api.razorpay.com/v1/payments/${encodeURIComponent(razorpay_payment_id)}`,
    { headers: { Authorization: `Basic ${authHeader}` } }
  );
  if (!pmtRes.ok) {
    res.status(502).json({ error: "Unable to confirm payment status with payment gateway." });
    return;
  }
  const pmtData = await pmtRes.json();
  if (pmtData.order_id !== razorpay_order_id || pmtData.amount !== txn.amount_paise || pmtData.status !== "captured" && pmtData.status !== "authorized") {
    db.prepare("UPDATE transactions SET status = 'failed', raw_event_json = ? WHERE order_id = ?").run(
      JSON.stringify(pmtData),
      razorpay_order_id
    );
    res.status(400).json({ error: "Payment was not captured by gateway. Premium remains locked." });
    return;
  }
  if (pmtData.method) {
    db.prepare("UPDATE transactions SET payment_method = ?, raw_event_json = ? WHERE order_id = ?").run(
      pmtData.method,
      JSON.stringify(pmtData),
      razorpay_order_id
    );
  }
  unlockFeatureForUser(
    req.user.id,
    txn.purpose,
    razorpay_order_id,
    razorpay_payment_id,
    void 0,
    `Verified via Razorpay (${pmtData.method || "UPI"})`,
    txn.plan_id || "monthly"
  );
  recordSecurityEvent(req.user.id, "premium_payment_verified", req.ip, `Verified ${txn.plan_id} (${razorpay_payment_id})`);
  const freshUser = db.prepare("SELECT * FROM users WHERE id = ?").get(req.user.id);
  res.json({ verified: true, user: sanitizeUserPublic(freshUser, true) });
});
var razorpayWebhookHandler = [
  express.raw({ type: "application/json" }),
  (req, res) => {
    const { webhookSecret } = getRazorpayConfig();
    if (!webhookSecret) {
      res.status(503).json({ error: "RAZORPAY_WEBHOOK_SECRET not configured." });
      return;
    }
    const signature = req.headers["x-razorpay-signature"];
    if (typeof signature !== "string" || !Buffer.isBuffer(req.body)) {
      res.status(400).json({ error: "Invalid webhook payload or signature header." });
      return;
    }
    const expected = crypto10.createHmac("sha256", webhookSecret).update(req.body).digest("hex");
    const a = Buffer.from(signature, "utf8");
    const b = Buffer.from(expected, "utf8");
    if (a.length !== b.length || !crypto10.timingSafeEqual(a, b)) {
      res.status(401).json({ error: "Invalid webhook signature." });
      return;
    }
    const event = JSON.parse(req.body.toString("utf8"));
    const payment = event.payload?.payment?.entity;
    if (payment?.order_id) {
      const txn = db.prepare("SELECT * FROM transactions WHERE order_id = ?").get(payment.order_id);
      if (txn) {
        if (event.event === "payment.captured" && txn.status !== "verified") {
          if (typeof payment.amount === "number" && payment.amount !== txn.amount_paise) {
            res.status(400).json({ error: "Amount mismatch in webhook payload." });
            return;
          }
          if (payment.method) {
            db.prepare("UPDATE transactions SET payment_method = ?, raw_event_json = ? WHERE order_id = ?").run(
              payment.method,
              JSON.stringify(event),
              payment.order_id
            );
          }
          unlockFeatureForUser(
            txn.user_id,
            txn.purpose,
            payment.order_id,
            payment.id || "",
            void 0,
            `Verified via Razorpay Webhook (${payment.method || "gateway"})`,
            txn.plan_id || "monthly"
          );
        } else if (event.event === "payment.failed" && txn.status !== "verified") {
          db.prepare(
            "UPDATE transactions SET status = 'failed', payment_id = ?, raw_event_json = ? WHERE order_id = ?"
          ).run(payment.id || "", JSON.stringify(event), payment.order_id);
        }
      }
    }
    res.json({ received: true });
  }
];
paymentsRouter.get("/history", requireAuth, (req, res) => {
  const rows = db.prepare("SELECT * FROM transactions WHERE user_id = ? ORDER BY created_at DESC LIMIT 50").all(req.user.id);
  res.json({ transactions: rows });
});

// server/routes/owner.ts
import fs6 from "node:fs";
import path7 from "node:path";
import { Router as Router8 } from "express";
import crypto11 from "node:crypto";

// src/lib/standalone.ts
var APK_WEBVIEW_ORIGINS = /* @__PURE__ */ new Set([
  "https://localhost",
  "http://localhost",
  "capacitor://localhost",
  "ionic://localhost"
]);
function normalizeOriginOrHostEntry(raw) {
  const trimmed = raw.trim();
  if (!trimmed || trimmed === "MY_APP_URL") return [];
  const results = [];
  try {
    const parsed = trimmed.includes("://") ? new URL(trimmed) : new URL(`https://${trimmed}`);
    results.push(parsed.origin.toLowerCase());
    results.push(parsed.host.toLowerCase());
    if (!parsed.hostname.startsWith("www.") && parsed.hostname.includes(".") && !parsed.hostname.includes(":")) {
      const wwwHost = `www.${parsed.host}`.toLowerCase();
      results.push(wwwHost);
      results.push(`${parsed.protocol}//${wwwHost}`.toLowerCase());
    }
  } catch {
    results.push(trimmed.toLowerCase());
  }
  return results;
}
function buildAllowedOriginsSet(env) {
  const set = /* @__PURE__ */ new Set();
  const rawEntries = [
    env.APP_URL,
    env.PUBLIC_URL,
    env.CUSTOM_DOMAIN,
    env.dbPublicUrl,
    env.dbCustomDomain,
    ...env.ALLOWED_ORIGINS ? env.ALLOWED_ORIGINS.split(",") : []
  ];
  for (const entry of rawEntries) {
    if (!entry) continue;
    for (const normalized of normalizeOriginOrHostEntry(entry)) {
      set.add(normalized);
    }
  }
  return set;
}
function isOriginAllowedForRequest(input) {
  if (!input.origin) {
    return { allowed: true, isApkOrigin: false };
  }
  let originUrl;
  try {
    originUrl = new URL(input.origin);
  } catch {
    return { allowed: false, isApkOrigin: false };
  }
  const originStr = originUrl.origin.toLowerCase();
  const originHost = originUrl.host.toLowerCase();
  const requestHost = (input.host || "").split(",")[0].trim().toLowerCase();
  if (requestHost && originHost === requestHost) {
    return { allowed: true, isApkOrigin: false };
  }
  if (input.allowedOrigins.has(originStr) || input.allowedOrigins.has(originHost)) {
    return { allowed: true, isApkOrigin: false };
  }
  if (APK_WEBVIEW_ORIGINS.has(originStr)) {
    return { allowed: input.hasBearerAuth, isApkOrigin: true };
  }
  return { allowed: false, isApkOrigin: false };
}
function isValidAndroidPackageName(pkg) {
  return /^[a-z][a-z0-9_]*(\.[a-z][a-z0-9_]*)+$/.test(pkg.trim());
}
function normalizeSha256Fingerprint(fp) {
  return fp.trim().toUpperCase();
}
function isValidSha256Fingerprint(fp) {
  return /^([0-9A-F]{2}:){31}[0-9A-F]{2}$/.test(normalizeSha256Fingerprint(fp));
}
function buildAndroidAssetLinks(params) {
  const pkg = (params.packageName || "").trim();
  if (!isValidAndroidPackageName(pkg)) {
    return [];
  }
  const validFps = Array.from(
    new Set(
      (params.sha256Fingerprints || []).map(normalizeSha256Fingerprint).filter((fp) => isValidSha256Fingerprint(fp))
    )
  );
  if (validFps.length === 0) {
    return [];
  }
  return [
    {
      relation: ["delegate_permission/common.handle_all_urls"],
      target: {
        namespace: "android_app",
        package_name: pkg,
        sha256_cert_fingerprints: validFps
      }
    }
  ];
}

// src/lib/apkDistribution.ts
function normalizeApkDownloadUrl(rawUrl) {
  const trimmed = (rawUrl || "").trim();
  if (!trimmed) {
    return { valid: true, url: "" };
  }
  if (trimmed.startsWith("/")) {
    if (trimmed.startsWith("//") || trimmed.includes("..")) {
      return { valid: false, url: "", reason: "Relative APK path is invalid." };
    }
    return { valid: true, url: trimmed };
  }
  let parsed;
  try {
    parsed = new URL(trimmed);
  } catch {
    return {
      valid: false,
      url: "",
      reason: "Enter a valid https:// download link (Google Drive or GitHub Release)."
    };
  }
  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
    return {
      valid: false,
      url: "",
      reason: "APK download link must start with https:// or http://."
    };
  }
  if (parsed.hostname === "drive.google.com") {
    const fileMatch = parsed.pathname.match(/^\/file\/d\/([^/]+)/);
    const idFromQuery = parsed.searchParams.get("id");
    const fileId = fileMatch?.[1] || idFromQuery || "";
    if (fileId && /^[A-Za-z0-9_-]{10,}$/.test(fileId)) {
      return {
        valid: true,
        url: `https://drive.google.com/uc?export=download&id=${encodeURIComponent(fileId)}`
      };
    }
  }
  if (parsed.hostname === "github.com" && parsed.pathname.includes("/blob/")) {
    const rawPath = parsed.pathname.replace("/blob/", "/");
    return {
      valid: true,
      url: `https://raw.githubusercontent.com${rawPath}`
    };
  }
  return { valid: true, url: parsed.toString() };
}

// server/routes/owner.ts
var ownerRouter = Router8();
ownerRouter.use(requireOwner);
function logAdminAction(adminId, action, targetType, targetId, details) {
  db.prepare(
    "INSERT INTO admin_logs (id, admin_id, action, target_type, target_id, details, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)"
  ).run(`adm_${crypto11.randomUUID()}`, adminId, action, targetType, targetId, details, Date.now());
}
ownerRouter.get("/overview", (_req, res) => {
  syncExpiredSubscriptions();
  const allUsers = db.prepare("SELECT * FROM users ORDER BY created_at DESC").all();
  const onlineCount = allUsers.filter((u) => isUserOnline(u.id)).length;
  const totalPosts = db.prepare("SELECT COUNT(*) as c FROM posts").get().c;
  const totalStories = db.prepare("SELECT COUNT(*) as c FROM stories").get().c;
  const openReports = db.prepare("SELECT COUNT(*) as c FROM reports WHERE status = 'open'").get().c;
  const verifiedRevenuePaise = db.prepare("SELECT COALESCE(SUM(amount_paise), 0) as total FROM transactions WHERE status = 'verified'").get().total;
  const premiumRevenuePaise = db.prepare(
    "SELECT COALESCE(SUM(amount_paise), 0) as total FROM transactions WHERE status = 'verified' AND (purpose = 'premium_subscription' OR purpose = 'premium_membership')"
  ).get().total;
  const subscriptions = db.prepare(
    `SELECT s.*, u.username, u.display_name, u.email, u.is_premium
       FROM user_subscriptions s
       JOIN users u ON u.id = s.user_id
       ORDER BY s.created_at DESC
       LIMIT 200`
  ).all();
  res.json({
    analytics: {
      totalRegistrations: allUsers.length,
      onlineUsers: onlineCount,
      premiumMembers: allUsers.filter((u) => u.is_premium && (!u.premium_expires_at || u.premium_expires_at > Date.now())).length,
      chatUnlockedUsers: allUsers.filter((u) => u.chat_call_unlocked).length,
      totalPosts,
      totalStories,
      openReports,
      verifiedRevenueInr: verifiedRevenuePaise / 100,
      premiumRevenueInr: premiumRevenuePaise / 100
    },
    users: allUsers.map((u) => ({
      ...sanitizeUserPublic(u, true),
      online: isUserOnline(u.id),
      suspendedUntil: u.suspended_until
    })),
    subscriptionPlans: getSubscriptionPlans(),
    subscriptions,
    reports: db.prepare(
      `SELECT r.*,
           ru.username AS reporter_username, ru.display_name AS reporter_name,
           tu.username AS target_username, tu.display_name AS target_name
         FROM reports r
         JOIN users ru ON ru.id = r.reporter_id
         JOIN users tu ON tu.id = r.target_user_id
         ORDER BY r.created_at DESC LIMIT 100`
    ).all(),
    transactions: db.prepare(
      `SELECT t.*, u.username, u.display_name, u.email
         FROM transactions t
         JOIN users u ON u.id = t.user_id
         ORDER BY CASE WHEN t.status IN ('pending', 'pending_approval') AND t.gateway IN ('manual_paytm_qr', 'manual_upi', 'paytm_qr') THEN 0 ELSE 1 END, t.created_at DESC LIMIT 150`
    ).all(),
    communities: db.prepare("SELECT * FROM communities ORDER BY created_at DESC").all(),
    premiumItems: db.prepare("SELECT * FROM premium_items ORDER BY created_at DESC").all(),
    paymentSettings: getManualPaymentSettings(),
    supportSettings: getSupportSettings(),
    emailSettings: getEmailDeliveryStatus(),
    serverConfig: {
      ...getServerDeploymentConfig(),
      nodeEnv: process.env.NODE_ENV || "development",
      distBuilt: fs6.existsSync(path7.resolve(process.cwd(), "dist", "index.html")),
      dataDir: DATA_DIR,
      persistence: getPersistenceStatus()
    },
    posts: db.prepare(
      `SELECT p.*, u.username, u.display_name FROM posts p JOIN users u ON u.id = p.user_id ORDER BY p.created_at DESC LIMIT 50`
    ).all(),
    userMemes: db.prepare(
      `SELECT m.*, u.username AS author_username, u.display_name AS author_display_name
         FROM user_memes m JOIN users u ON u.id = m.user_id
         ORDER BY CASE WHEN m.status = 'pending' THEN 0 ELSE 1 END, m.created_at DESC LIMIT 80`
    ).all().map((r) => ({
      id: r.id,
      userId: r.user_id,
      authorUsername: r.author_username,
      authorDisplayName: r.author_display_name,
      title: r.title,
      category: r.category,
      topText: r.top_text,
      bottomText: r.bottom_text,
      mediaUrl: r.media_url,
      status: r.status,
      createdAt: r.created_at
    })),
    logs: db.prepare("SELECT * FROM admin_logs ORDER BY created_at DESC LIMIT 100").all()
  });
});
ownerRouter.put("/subscription-plans/:planId", (req, res) => {
  const planId = String(req.params.planId);
  if (!isValidSubscriptionPlanId(planId)) {
    res.status(404).json({ error: "Subscription plan not found." });
    return;
  }
  const { priceInr, durationDays, subtitle, active } = req.body;
  const check = validatePlanUpdate(Number(priceInr), Number(durationDays));
  if (!check.valid) {
    res.status(400).json({ error: check.error });
    return;
  }
  db.prepare(
    `UPDATE subscription_plans
     SET price_inr = ?,
         duration_days = ?,
         subtitle = COALESCE(NULLIF(?, ''), subtitle),
         active = COALESCE(?, active),
         updated_at = ?
     WHERE id = ?`
  ).run(
    check.priceInr,
    check.durationDays,
    (subtitle || "").trim().slice(0, 40),
    typeof active === "boolean" ? active ? 1 : 0 : null,
    Date.now(),
    planId
  );
  logAdminAction(
    req.user.id,
    "update_subscription_plan",
    "subscription_plan",
    planId,
    `Updated ${planId} plan to \u20B9${check.priceInr} / ${check.durationDays} days`
  );
  res.json({ subscriptionPlans: getSubscriptionPlans() });
});
ownerRouter.post("/subscriptions/manage", (req, res) => {
  const { userId, action, planId, customDays, reason } = req.body;
  if (!userId) {
    res.status(400).json({ error: "Target userId is required." });
    return;
  }
  const target = db.prepare("SELECT * FROM users WHERE id = ?").get(userId);
  if (!target) {
    res.status(404).json({ error: "User not found." });
    return;
  }
  const selectedPlanId = planId && isValidSubscriptionPlanId(planId) ? planId : "monthly";
  const planRow = db.prepare("SELECT * FROM subscription_plans WHERE id = ?").get(selectedPlanId);
  const fallbackDays = planRow?.duration_days || 30;
  const check = sanitizeAdminAdjustment(action || "", customDays ?? fallbackDays);
  if (!check.valid || !check.normalizedAction) {
    res.status(400).json({ error: check.error });
    return;
  }
  const now = Date.now();
  const cleanReason = (reason || "Admin membership adjustment").trim().slice(0, 200);
  if (check.normalizedAction === "activate" || check.normalizedAction === "extend") {
    const days = check.days;
    const extendFrom = check.normalizedAction === "extend" ? target.premium_expires_at : null;
    const { startedAt, expiresAt } = computeSubscriptionPeriod(days, extendFrom, now);
    const effectiveStart = check.normalizedAction === "extend" && target.premium_started_at && (target.premium_expires_at || 0) > now ? target.premium_started_at : startedAt;
    db.prepare(
      "UPDATE user_subscriptions SET status = 'expired', updated_at = ? WHERE user_id = ? AND status = 'active'"
    ).run(now, userId);
    const priorCount = db.prepare("SELECT COUNT(*) as c FROM user_subscriptions WHERE user_id = ?").get(userId).c;
    db.prepare(
      `INSERT INTO user_subscriptions (
         id, user_id, plan_id, plan_name, price_inr, duration_days, status,
         started_at, expires_at, renewed_count, order_id, payment_id, cancel_reason, created_at, updated_at
       ) VALUES (?, ?, ?, ?, ?, ?, 'active', ?, ?, ?, ?, 'admin_adjustment', ?, ?, ?)`
    ).run(
      `sub_adm_${crypto11.randomUUID()}`,
      userId,
      selectedPlanId,
      planRow?.name || selectedPlanId,
      planRow?.price_inr || 0,
      days,
      startedAt,
      expiresAt,
      priorCount,
      `ADM_${now}`,
      cleanReason,
      now,
      now
    );
    db.prepare(
      `UPDATE users
       SET is_premium = 1,
           premium_plan_id = ?,
           premium_started_at = ?,
           premium_expires_at = ?,
           vip_badge = CASE WHEN vip_badge = '' THEN 'VIP' ELSE vip_badge END
       WHERE id = ?`
    ).run(selectedPlanId, effectiveStart, expiresAt, userId);
    createNotification(
      userId,
      req.user.id,
      "payment",
      "Premium Membership Updated",
      `Your VIBE TRIBE Premium (${planRow?.name || selectedPlanId}, ${days} days) is active.`
    );
    logAdminAction(
      req.user.id,
      `subscription_${check.normalizedAction}`,
      "user_subscription",
      userId,
      `${check.normalizedAction.toUpperCase()} @${target.username} (${selectedPlanId}, ${days}d): ${cleanReason}`
    );
  } else {
    const newStatus = check.normalizedAction === "suspend" ? "suspended" : check.normalizedAction === "cancel" ? "cancelled" : "expired";
    db.prepare(
      `UPDATE user_subscriptions
       SET status = ?, cancelled_by = ?, cancel_reason = ?, updated_at = ?
       WHERE user_id = ? AND status = 'active'`
    ).run(newStatus, req.user.id, cleanReason, now, userId);
    db.prepare(
      `UPDATE users
       SET is_premium = 0,
           premium_plan_id = '',
           premium_started_at = NULL,
           premium_expires_at = NULL,
           vip_badge = CASE WHEN vip_badge = 'VIP' THEN '' ELSE vip_badge END
       WHERE id = ?`
    ).run(userId);
    createNotification(
      userId,
      req.user.id,
      "payment",
      "Premium Membership Ended",
      `Your VIBE TRIBE Premium membership is now ${newStatus}. ${cleanReason}`
    );
    logAdminAction(
      req.user.id,
      `subscription_${newStatus}`,
      "user_subscription",
      userId,
      `Marked @${target.username} subscription ${newStatus}: ${cleanReason}`
    );
  }
  const freshUser = db.prepare("SELECT * FROM users WHERE id = ?").get(userId);
  sendToUser(userId, "user:entitlements_updated", {
    purpose: "premium_subscription",
    user: sanitizeUserPublic(freshUser, true)
  });
  res.json({ ok: true, user: sanitizeUserPublic(freshUser, true) });
});
ownerRouter.put("/payment-settings", (req, res) => {
  const { upiId, payeeName, qrImageUrl, instructions } = req.body;
  const cleanUpi = (upiId || "").trim();
  if (cleanUtrOrUpiEmptyCheck(cleanUpi) && !isValidUpiId(cleanUpi)) {
    res.status(400).json({ error: "Enter a valid UPI ID (e.g. yourname@okicici)." });
    return;
  }
  const cleanQr = (qrImageUrl || "").trim();
  if (cleanQr && cleanQr !== "/owner-upi-qr.png" && !cleanQr.startsWith("/assets/payments/") && !cleanQr.startsWith("/api/media/file/") && !cleanQr.startsWith("data:image/")) {
    res.status(400).json({ error: "QR image must be uploaded through the app or a valid local asset." });
    return;
  }
  const cleanPayee = (payeeName || "Sudip Dutta").trim().slice(0, 60);
  const cleanInstr = (instructions || "").trim().slice(0, 300) || "Scan the QR code with GPay, PhonePe, Paytm, or BHIM, pay the exact amount, and submit your 12-digit UTR / Reference ID for instant verification.";
  db.prepare(
    `INSERT INTO payment_settings (id, upi_id, payee_name, qr_image_url, instructions, updated_at)
     VALUES ('default', ?, ?, ?, ?, ?)
     ON CONFLICT(id) DO UPDATE SET
       upi_id = excluded.upi_id,
       payee_name = excluded.payee_name,
       qr_image_url = excluded.qr_image_url,
       instructions = excluded.instructions,
       updated_at = excluded.updated_at`
  ).run(cleanUpi, cleanPayee, cleanQr, cleanInstr, Date.now());
  logAdminAction(req.user.id, "update_payment_qr", "payment_settings", "default", `Updated UPI QR (${cleanUpi || "custom QR image"})`);
  res.json({ paymentSettings: getManualPaymentSettings() });
});
ownerRouter.put("/support-settings", (req, res) => {
  const { whatsappUrl, instagramUrl, telegramUrl, supportEmail, supportNote } = req.body;
  const wa = normalizeSupportLink(whatsappUrl || "", "whatsapp");
  if (!wa.valid) {
    res.status(400).json({ error: wa.error });
    return;
  }
  const ig = normalizeSupportLink(instagramUrl || "", "instagram");
  if (!ig.valid) {
    res.status(400).json({ error: ig.error });
    return;
  }
  const tg = normalizeSupportLink(telegramUrl || "", "telegram");
  if (!tg.valid) {
    res.status(400).json({ error: tg.error });
    return;
  }
  const rawEmail = (supportEmail || "").trim();
  const cleanEmail = rawEmail ? normalizeEmail(rawEmail) : process.env.OWNER_EMAIL || "gtsudip937@gmail.com";
  if (rawEmail && !cleanEmail) {
    res.status(400).json({ error: "Enter a valid support email address." });
    return;
  }
  const cleanNote = (supportNote || "").trim().slice(0, 300) || "Need help with your account, stories, or payment verification? Contact support on WhatsApp, Instagram, Telegram, or Email.";
  db.prepare(
    `INSERT INTO support_settings (id, whatsapp_url, instagram_url, telegram_url, support_email, support_note, updated_at)
     VALUES ('default', ?, ?, ?, ?, ?, ?)
     ON CONFLICT(id) DO UPDATE SET
       whatsapp_url = excluded.whatsapp_url,
       instagram_url = excluded.instagram_url,
       telegram_url = excluded.telegram_url,
       support_email = excluded.support_email,
       support_note = excluded.support_note,
       updated_at = excluded.updated_at`
  ).run(wa.url, ig.url, tg.url, cleanEmail, cleanNote, Date.now());
  logAdminAction(req.user.id, "update_support_links", "support_settings", "default", "Updated WhatsApp/Instagram/Telegram support channels");
  res.json({ supportSettings: getSupportSettings() });
});
ownerRouter.get("/email-settings", (_req, res) => {
  res.json({ emailSettings: getEmailDeliveryStatus() });
});
ownerRouter.put("/email-settings", async (req, res) => {
  const {
    brevoApiKey,
    brevoSenderEmail,
    webhookUrl,
    webhookSecret,
    gmailUser,
    gmailAppPassword,
    resendApiKey,
    resendFrom,
    smtpHost,
    smtpPort,
    smtpUser,
    smtpPass,
    clearCredentials
  } = req.body;
  if (clearCredentials) {
    db.prepare("DELETE FROM email_settings WHERE id = 'default'").run();
    clearEmailSettingsBackup();
    resetEmailTransportCache();
    logAdminAction(req.user.id, "clear_email_settings", "email_settings", "default", "Cleared Owner Email OTP settings");
    res.json({ emailSettings: getEmailDeliveryStatus() });
    return;
  }
  const existing = db.prepare(
    "SELECT gmail_user, gmail_app_password_enc, resend_api_key_enc, resend_from, brevo_api_key_enc, brevo_sender_email, webhook_url, webhook_secret_enc, smtp_host, smtp_port, smtp_user, smtp_pass_enc FROM email_settings WHERE id = 'default'"
  ).get();
  const cleanBrevoInput = (brevoApiKey || "").trim();
  const existingDecryptedBrevo = existing?.brevo_api_key_enc ? decryptSecret(existing.brevo_api_key_enc).trim() : "";
  const effectiveBrevoKey = cleanBrevoInput || existingDecryptedBrevo;
  const rawBrevoSender = (brevoSenderEmail ?? existing?.brevo_sender_email ?? "").trim();
  const normalizedBrevoSender = rawBrevoSender ? normalizeEmail(rawBrevoSender) : "";
  if (rawBrevoSender && !normalizedBrevoSender) {
    res.status(400).json({ error: "Enter a valid Brevo Verified Sender Email address (e.g. gtsudip937@gmail.com)." });
    return;
  }
  const effectiveBrevoSender = normalizedBrevoSender || "";
  if (cleanBrevoInput && !effectiveBrevoSender) {
    res.status(400).json({ error: "Enter the verified Sender Email configured in your Brevo account." });
    return;
  }
  if (cleanBrevoInput) {
    try {
      await verifyBrevoCredentials(cleanBrevoInput);
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : "Unable to verify Brevo API Key."
      });
      return;
    }
  }
  const cleanWebhookInput = (webhookUrl ?? existing?.webhook_url ?? "").trim();
  let effectiveWebhookUrl = "";
  if (cleanWebhookInput) {
    const parsedHook = validateEmailWebhookUrl(cleanWebhookInput);
    if (!parsedHook.valid) {
      res.status(400).json({ error: parsedHook.error });
      return;
    }
    effectiveWebhookUrl = parsedHook.cleanUrl;
  }
  const cleanWebhookSecretInput = (webhookSecret || "").trim();
  const existingWebhookSecret = existing?.webhook_secret_enc ? decryptSecret(existing.webhook_secret_enc).trim() : "";
  const effectiveWebhookSecret = cleanWebhookSecretInput || existingWebhookSecret;
  const cleanSmtpHost = (smtpHost ?? existing?.smtp_host ?? "").trim();
  const cleanSmtpPort = Number(smtpPort ?? existing?.smtp_port ?? 465) || 465;
  const cleanSmtpUser = (smtpUser ?? existing?.smtp_user ?? "").trim();
  const rawSmtpPass = (smtpPass || "").trim();
  const existingSmtpPass = existing?.smtp_pass_enc ? decryptSecret(existing.smtp_pass_enc) : "";
  const effectiveSmtpPass = rawSmtpPass || existingSmtpPass;
  if (cleanSmtpHost && cleanSmtpUser && (rawSmtpPass || smtpHost && smtpHost !== existing?.smtp_host)) {
    try {
      await verifyCustomSmtpCredentials(cleanSmtpHost, cleanSmtpPort, cleanSmtpUser, effectiveSmtpPass);
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Unable to connect to Custom SMTP server.";
      res.status(400).json({ error: msg });
      return;
    }
  }
  const rawGmail = (gmailUser || "").trim();
  const normalizedGmail = rawGmail ? normalizeEmail(rawGmail) : existing?.gmail_user || "";
  if (rawGmail && !normalizedGmail) {
    res.status(400).json({ error: "Enter a valid email address." });
    return;
  }
  const cleanGmail = normalizedGmail || "";
  const rawPassInput = (gmailAppPassword || "").trim();
  let cleanPass = "";
  if (rawPassInput) {
    const parsedPass = normalizeGoogleAppPassword(rawPassInput);
    if (!parsedPass.valid) {
      res.status(400).json({ error: parsedPass.error });
      return;
    }
    cleanPass = parsedPass.normalized;
  }
  const cleanResend = (resendApiKey || "").trim();
  if (cleanResend && !cleanResend.startsWith("re_")) {
    res.status(400).json({ error: "Resend API Key should start with re_." });
    return;
  }
  const effectiveResendFrom = (resendFrom ?? existing?.resend_from ?? "").trim().slice(0, 120);
  const existingDecryptedPass = existing?.gmail_app_password_enc ? decryptSecret(existing.gmail_app_password_enc) : "";
  const existingDecryptedResend = existing?.resend_api_key_enc ? decryptSecret(existing.resend_api_key_enc) : "";
  const effectiveGmailPass = cleanPass || existingDecryptedPass;
  const effectiveResend = cleanResend || existingDecryptedResend;
  const hasBrevo = Boolean(effectiveBrevoKey && effectiveBrevoSender);
  const hasWebhook = Boolean(effectiveWebhookUrl);
  const hasCustomSmtp = Boolean(cleanSmtpHost && cleanSmtpUser && effectiveSmtpPass);
  if (!hasBrevo && !hasWebhook && !hasCustomSmtp && !effectiveGmailPass && !effectiveResend) {
    res.status(400).json({
      error: "Enter Brevo API credentials, Gmail HTTPS Relay URL, Custom Domain SMTP, Resend API Key, or an App Password."
    });
    return;
  }
  if (cleanPass && !cleanGmail && !hasCustomSmtp) {
    res.status(400).json({ error: "Enter the email address matching this App Password." });
    return;
  }
  const needsLiveGmailVerify = Boolean(cleanPass) || Boolean(effectiveGmailPass && cleanGmail) && cleanGmail !== (existing?.gmail_user || "");
  if (needsLiveGmailVerify && effectiveGmailPass && cleanGmail) {
    try {
      await verifyGmailSmtpCredentials(cleanGmail, effectiveGmailPass);
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Unable to verify Email App Password.";
      res.status(400).json({ error: msg });
      return;
    }
  }
  const brevoEnc = effectiveBrevoKey ? encryptSecret(effectiveBrevoKey) : "";
  const webhookSecretEnc = effectiveWebhookSecret ? encryptSecret(effectiveWebhookSecret) : "";
  const passEnc = effectiveGmailPass ? encryptSecret(effectiveGmailPass) : "";
  const resendEnc = effectiveResend ? encryptSecret(effectiveResend) : "";
  const smtpPassEnc = effectiveSmtpPass ? encryptSecret(effectiveSmtpPass) : "";
  const updatedAt = Date.now();
  db.prepare(
    `INSERT INTO email_settings (
       id, gmail_user, gmail_app_password_enc, resend_api_key_enc, resend_from,
       brevo_api_key_enc, brevo_sender_email, webhook_url, webhook_secret_enc,
       smtp_host, smtp_port, smtp_user, smtp_pass_enc, updated_at
     ) VALUES ('default', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(id) DO UPDATE SET
       gmail_user = excluded.gmail_user,
       gmail_app_password_enc = excluded.gmail_app_password_enc,
       resend_api_key_enc = excluded.resend_api_key_enc,
       resend_from = excluded.resend_from,
       brevo_api_key_enc = excluded.brevo_api_key_enc,
       brevo_sender_email = excluded.brevo_sender_email,
       webhook_url = excluded.webhook_url,
       webhook_secret_enc = excluded.webhook_secret_enc,
       smtp_host = excluded.smtp_host,
       smtp_port = excluded.smtp_port,
       smtp_user = excluded.smtp_user,
       smtp_pass_enc = excluded.smtp_pass_enc,
       updated_at = excluded.updated_at`
  ).run(
    cleanGmail,
    passEnc,
    resendEnc,
    effectiveResendFrom,
    brevoEnc,
    effectiveBrevoSender,
    effectiveWebhookUrl,
    webhookSecretEnc,
    cleanSmtpHost,
    cleanSmtpPort,
    cleanSmtpUser,
    smtpPassEnc,
    updatedAt
  );
  writeEmailSettingsBackup({
    gmailUser: cleanGmail,
    gmailAppPasswordEnc: passEnc,
    resendApiKeyEnc: resendEnc,
    resendFrom: effectiveResendFrom,
    brevoApiKeyEnc: brevoEnc,
    brevoSenderEmail: effectiveBrevoSender,
    webhookUrl: effectiveWebhookUrl,
    webhookSecretEnc,
    smtpHost: cleanSmtpHost,
    smtpPort: cleanSmtpPort,
    smtpUser: cleanSmtpUser,
    smtpPassEnc,
    updatedAt
  });
  resetEmailTransportCache();
  const activeLabel = hasBrevo ? `Brevo HTTPS (${effectiveBrevoSender})` : hasWebhook ? "Gmail HTTPS Relay Webhook" : hasCustomSmtp ? cleanSmtpHost : cleanGmail || "Resend";
  logAdminAction(
    req.user.id,
    "update_email_settings",
    "email_settings",
    "default",
    `Verified & saved Email OTP sender (${activeLabel})`
  );
  res.json({
    ok: true,
    smtpVerified: hasBrevo || hasWebhook || hasCustomSmtp || Boolean(effectiveGmailPass && cleanGmail),
    emailSettings: getEmailDeliveryStatus()
  });
});
ownerRouter.post("/email-settings/test", async (req, res) => {
  const { testEmail } = req.body;
  const target = normalizeEmail(testEmail || req.user?.email || "gtsudip937@gmail.com");
  if (!target) {
    res.status(400).json({ error: "Enter a valid email address to send a test OTP." });
    return;
  }
  const testCode = String(crypto11.randomInt(1e5, 1e6));
  try {
    await sendRealEmailOtp(target, testCode, "test");
    logAdminAction(req.user.id, "test_email_otp", "email_settings", "default", `Sent test OTP email to ${target}`);
    res.json({ ok: true, sentTo: target });
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Unable to send test OTP.";
    res.status(502).json({
      error: msg === "EMAIL_OTP_NOT_CONFIGURED" ? "Save Brevo HTTPS API, Gmail HTTPS Relay, Custom Domain SMTP, or Resend credentials first before testing." : msg
    });
  }
});
function cleanUtrOrUpiEmptyCheck(v) {
  return v.length > 0;
}
ownerRouter.post("/payments/:id/decision", (req, res) => {
  const txnId = String(req.params.id);
  const { decision: rawDecision, bankVerified, note } = req.body;
  const decision = rawDecision === "accept" ? "approve" : rawDecision;
  if (decision !== "approve" && decision !== "reject") {
    res.status(400).json({ error: "Decision must be accept/approve or reject." });
    return;
  }
  const txn = db.prepare("SELECT * FROM transactions WHERE id = ?").get(txnId);
  if (!txn) {
    res.status(404).json({ error: "Transaction not found." });
    return;
  }
  if (txn.status === "verified") {
    res.status(409).json({ error: "Transaction is already verified and unlocked." });
    return;
  }
  if (txn.status === "rejected") {
    res.status(409).json({ error: "Transaction has already been rejected." });
    return;
  }
  let resolvedPlanId = txn.plan_id || "";
  if (!resolvedPlanId) {
    const amountInr = txn.submitted_amount_inr || Math.round(txn.amount_paise / 100);
    const matchedPlan = db.prepare("SELECT id FROM subscription_plans WHERE price_inr = ? ORDER BY sort_order ASC LIMIT 1").get(amountInr);
    resolvedPlanId = matchedPlan?.id || "monthly";
  }
  if (decision === "approve") {
    if (bankVerified !== true) {
      res.status(400).json({
        error: "Confirm that you checked your Paytm or Sarva Haryana Gramin Bank account and received the real payment credit before approving."
      });
      return;
    }
    if (txn.utr_reference) {
      const duplicateUtr = db.prepare("SELECT id FROM transactions WHERE utr_reference = ? AND status = 'verified' AND id != ?").get(txn.utr_reference, txn.id);
      if (duplicateUtr) {
        res.status(409).json({ error: "This UTR reference was already verified on another order." });
        return;
      }
    }
    const cleanNote = (note || "Verified in Paytm/Bank & accepted by Owner").trim().slice(0, 240);
    unlockFeatureForUser(
      txn.user_id,
      txn.purpose,
      txn.order_id,
      txn.utr_reference || txn.payment_id || txn.order_id,
      req.user.id,
      cleanNote,
      resolvedPlanId
    );
    logAdminAction(
      req.user.id,
      "approve_manual_payment",
      "transaction",
      txn.id,
      `Accepted \u20B9${txn.submitted_amount_inr || txn.amount_paise / 100} (${resolvedPlanId}) UTR ${txn.utr_reference || txn.order_id}`
    );
    recordSecurityEvent(
      txn.user_id,
      "payment_approved",
      req.ip,
      `Owner verified bank credit & accepted ${resolvedPlanId} (UTR ${txn.utr_reference || txn.order_id})`
    );
  } else {
    const cleanNote = (note || "Rejected by Owner \u2014 payment credit not received in Paytm/Bank").trim().slice(0, 240);
    db.prepare(
      "UPDATE transactions SET status = 'rejected', owner_note = ?, reviewed_by = ?, reviewed_at = ? WHERE id = ?"
    ).run(cleanNote, req.user.id, Date.now(), txn.id);
    createNotification(
      txn.user_id,
      req.user.id,
      "payment",
      "Payment Not Verified",
      cleanNote
    );
    sendToUser(txn.user_id, "user:payment_rejected", {
      txnId: txn.id,
      note: cleanNote
    });
    logAdminAction(
      req.user.id,
      "reject_manual_payment",
      "transaction",
      txn.id,
      `Rejected UTR ${txn.utr_reference || txn.order_id}: ${cleanNote}`
    );
    recordSecurityEvent(txn.user_id, "payment_rejected", req.ip, `Owner rejected UTR ${txn.utr_reference || txn.order_id}`);
  }
  res.json({ ok: true, status: decision === "approve" ? "verified" : "rejected", planId: resolvedPlanId });
});
ownerRouter.post("/users/:id/action", (req, res) => {
  const targetId = String(req.params.id);
  const { action, hours } = req.body;
  if (targetId === req.user.id) {
    res.status(400).json({ error: "Cannot perform moderation actions on the primary Owner account." });
    return;
  }
  const target = db.prepare("SELECT id, display_name FROM users WHERE id = ?").get(targetId);
  if (!target) {
    res.status(404).json({ error: "User not found." });
    return;
  }
  if (action === "delete") {
    db.prepare("DELETE FROM users WHERE id = ?").run(targetId);
    logAdminAction(req.user.id, "delete_account", "user", targetId, `Deleted ${target.display_name}`);
    res.json({ ok: true });
    return;
  }
  if (action === "suspend") {
    db.prepare("UPDATE users SET status = 'suspended', suspended_until = NULL WHERE id = ?").run(targetId);
    createNotification(
      targetId,
      req.user.id,
      "suspension",
      "Account Suspended",
      "Your account has been suspended by platform moderation."
    );
    logAdminAction(req.user.id, "suspend_user", "user", targetId, `Suspended ${target.display_name}`);
  } else if (action === "temp_block") {
    const durationMs = Math.max(1, Number(hours || 24)) * 60 * 60 * 1e3;
    const until = Date.now() + durationMs;
    db.prepare("UPDATE users SET status = 'temp_blocked', suspended_until = ? WHERE id = ?").run(
      until,
      targetId
    );
    logAdminAction(
      req.user.id,
      "temp_block_user",
      "user",
      targetId,
      `Temporarily blocked ${target.display_name} for ${hours || 24}h`
    );
  } else if (action === "ban") {
    db.prepare("UPDATE users SET status = 'banned', suspended_until = NULL WHERE id = ?").run(targetId);
    db.prepare("DELETE FROM sessions WHERE user_id = ?").run(targetId);
    logAdminAction(req.user.id, "ban_user", "user", targetId, `Permanently banned ${target.display_name}`);
  } else if (action === "unblock") {
    db.prepare("UPDATE users SET status = 'active', suspended_until = NULL WHERE id = ?").run(targetId);
    logAdminAction(req.user.id, "unblock_user", "user", targetId, `Unblocked ${target.display_name}`);
  } else {
    res.status(400).json({ error: "Invalid moderation action." });
    return;
  }
  res.json({ ok: true });
});
ownerRouter.post("/reports/:id/resolve", (req, res) => {
  const reportId = String(req.params.id);
  const { status: status2 } = req.body;
  const safeStatus = status2 === "reviewed" ? "reviewed" : "resolved";
  db.prepare("UPDATE reports SET status = ? WHERE id = ?").run(safeStatus, reportId);
  logAdminAction(req.user.id, "review_report", "report", reportId, `Marked report ${safeStatus}`);
  res.json({ ok: true });
});
ownerRouter.post("/communities", (req, res) => {
  const { name, category, description, accent } = req.body;
  if (!name?.trim() || !category?.trim()) {
    res.status(400).json({ error: "Community name and category are required." });
    return;
  }
  const id = `comm_${crypto11.randomUUID()}`;
  db.prepare(
    "INSERT INTO communities (id, name, category, description, member_count, accent, created_at) VALUES (?, ?, ?, ?, 1, ?, ?)"
  ).run(id, name.trim(), category.trim(), (description || "").trim(), accent || "#7C3AED", Date.now());
  logAdminAction(req.user.id, "create_community", "community", id, `Created community ${name}`);
  res.status(201).json({ id });
});
ownerRouter.post("/premium-items", (req, res) => {
  const { category, name, description, priceInr } = req.body;
  if (!category?.trim() || !name?.trim()) {
    res.status(400).json({ error: "Category and item name are required." });
    return;
  }
  const id = `prem_${crypto11.randomUUID()}`;
  db.prepare(
    "INSERT INTO premium_items (id, category, name, description, price_inr, preview_token, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)"
  ).run(id, category.trim(), name.trim(), (description || "").trim(), Number(priceInr || 19), "custom", Date.now());
  logAdminAction(req.user.id, "add_premium_item", "premium_item", id, `Added ${name}`);
  res.status(201).json({ id });
});
ownerRouter.delete("/posts/:id", (req, res) => {
  const postId = String(req.params.id);
  db.prepare("DELETE FROM posts WHERE id = ?").run(postId);
  logAdminAction(req.user.id, "remove_post", "post", postId, "Removed post via content moderation");
  res.json({ ok: true });
});
ownerRouter.post("/memes/:id/decision", (req, res) => {
  const memeId = String(req.params.id);
  const { decision } = req.body;
  const row = db.prepare("SELECT id, title FROM user_memes WHERE id = ?").get(memeId);
  if (!row) {
    res.status(404).json({ error: "Meme submission not found." });
    return;
  }
  if (decision === "delete") {
    db.prepare("DELETE FROM user_memes WHERE id = ?").run(memeId);
    logAdminAction(req.user.id, "delete_meme", "user_meme", memeId, `Deleted meme "${row.title}"`);
  } else if (decision === "approve" || decision === "reject") {
    const status2 = decision === "approve" ? "approved" : "rejected";
    db.prepare("UPDATE user_memes SET status = ? WHERE id = ?").run(status2, memeId);
    logAdminAction(req.user.id, `meme_${status2}`, "user_meme", memeId, `${status2.toUpperCase()} meme "${row.title}"`);
  } else {
    res.status(400).json({ error: "Decision must be approve, reject, or delete." });
    return;
  }
  res.json({ ok: true });
});
ownerRouter.get("/server-config", (_req, res) => {
  res.json({
    serverConfig: {
      ...getServerDeploymentConfig(),
      nodeEnv: process.env.NODE_ENV || "development",
      distBuilt: fs6.existsSync(path7.resolve(process.cwd(), "dist", "index.html")),
      dataDir: DATA_DIR,
      persistence: getPersistenceStatus()
    }
  });
});
ownerRouter.put("/server-config", (req, res) => {
  const { customDomain, publicUrl, androidPackageName, androidSha256, apkDownloadUrl } = req.body;
  let cleanDomain = (customDomain || "").trim().toLowerCase().replace(/^https?:\/\//, "").replace(/\/+$/, "");
  let cleanPublicUrl = (publicUrl || "").trim().replace(/\/+$/, "");
  if (cleanPublicUrl && !/^https?:\/\/[a-z0-9.-]+(:\d+)?$/i.test(cleanPublicUrl)) {
    res.status(400).json({ error: "Public URL must start with https:// or http:// (e.g. https://vibetribe.in)." });
    return;
  }
  if (!cleanDomain && cleanPublicUrl) {
    try {
      cleanDomain = new URL(cleanPublicUrl).host;
    } catch {
    }
  }
  if (cleanDomain && !/^[a-z0-9.-]+(:\d+)?$/i.test(cleanDomain)) {
    res.status(400).json({ error: "Enter a valid domain name (e.g. vibetribe.in)." });
    return;
  }
  const cleanPkg = (androidPackageName || "com.vibetribe.app").trim() || "com.vibetribe.app";
  if (!isValidAndroidPackageName(cleanPkg)) {
    res.status(400).json({ error: "Android package name must look like com.vibetribe.app." });
    return;
  }
  const rawFps = (androidSha256 || "").split(/[\n,]+/).map((s) => normalizeSha256Fingerprint(s)).filter(Boolean);
  for (const fp of rawFps) {
    if (!isValidSha256Fingerprint(fp)) {
      res.status(400).json({
        error: "Android SHA-256 fingerprint must be 32 colon-separated hex pairs (AA:BB:...:FF)."
      });
      return;
    }
  }
  const cleanSha = rawFps.join(",");
  const apkCheck = normalizeApkDownloadUrl(apkDownloadUrl || "");
  if (!apkCheck.valid) {
    res.status(400).json({ error: apkCheck.reason || "Invalid APK download URL." });
    return;
  }
  db.prepare(
    `INSERT INTO server_settings (id, custom_domain, public_url, android_package_name, android_sha256, apk_download_url, updated_at)
     VALUES ('default', ?, ?, ?, ?, ?, ?)
     ON CONFLICT(id) DO UPDATE SET
       custom_domain = excluded.custom_domain,
       public_url = excluded.public_url,
       android_package_name = excluded.android_package_name,
       android_sha256 = excluded.android_sha256,
       apk_download_url = excluded.apk_download_url,
       updated_at = excluded.updated_at`
  ).run(cleanDomain, cleanPublicUrl, cleanPkg, cleanSha, apkCheck.url, Date.now());
  logAdminAction(
    req.user.id,
    "update_server_config",
    "server_settings",
    "default",
    `Updated domain (${cleanDomain || "auto"}), APK link (${apkCheck.url ? "configured" : "unset"}) & AssetLinks (${cleanPkg})`
  );
  res.json({
    serverConfig: {
      ...getServerDeploymentConfig(),
      nodeEnv: process.env.NODE_ENV || "development",
      distBuilt: fs6.existsSync(path7.resolve(process.cwd(), "dist", "index.html")),
      dataDir: DATA_DIR,
      persistence: getPersistenceStatus()
    }
  });
});

// server/routes/groups.ts
import { Router as Router9 } from "express";
import crypto12 from "node:crypto";

// src/lib/groupThemes.ts
var GROUP_THEMES = [
  { id: "dark-premium", name: "Dark Premium", tier: "free", bgGradient: "linear-gradient(160deg, #070A12, #11162B)", headerBg: "rgba(13,17,33,0.92)", ownBubbleBg: "linear-gradient(135deg, #6D28D9, #9333EA)", peerBubbleBg: "rgba(30,41,59,0.78)", accentColor: "#A855F7", textColor: "#F8FAFC", badgeEmoji: "\u{1F5A4}" },
  { id: "neon-purple", name: "Neon Purple", tier: "premium", bgGradient: "linear-gradient(160deg, #1E1038, #3B0764)", headerBg: "rgba(38,14,68,0.90)", ownBubbleBg: "linear-gradient(135deg, #9333EA, #EC4899)", peerBubbleBg: "rgba(59,7,100,0.65)", accentColor: "#D946EF", textColor: "#FAF5FF", badgeEmoji: "\u26A1" },
  { id: "aesthetic-pink", name: "Aesthetic Pink", tier: "free", bgGradient: "linear-gradient(160deg, #3B0A24, #63123A)", headerBg: "rgba(65,12,40,0.90)", ownBubbleBg: "linear-gradient(135deg, #EC4899, #FB7185)", peerBubbleBg: "rgba(131,24,67,0.55)", accentColor: "#F472B6", textColor: "#FDF2F8", badgeEmoji: "\u{1F338}" },
  { id: "minimal-white", name: "Minimal White", tier: "free", bgGradient: "linear-gradient(160deg, #1E293B, #334155)", headerBg: "rgba(30,41,59,0.92)", ownBubbleBg: "linear-gradient(135deg, #475569, #64748B)", peerBubbleBg: "rgba(15,23,42,0.65)", accentColor: "#E2E8F0", textColor: "#F8FAFC", badgeEmoji: "\u{1F90D}" },
  { id: "luxury-gold", name: "Luxury Gold", tier: "premium", bgGradient: "linear-gradient(160deg, #1C1304, #3B2606)", headerBg: "rgba(34,23,5,0.92)", ownBubbleBg: "linear-gradient(135deg, #D97706, #F59E0B)", peerBubbleBg: "rgba(69,26,3,0.65)", accentColor: "#FBBF24", textColor: "#FEF3C7", badgeEmoji: "\u{1F451}" },
  { id: "midnight-blue", name: "Midnight Blue", tier: "free", bgGradient: "linear-gradient(160deg, #03071E, #0F1F4B)", headerBg: "rgba(8,18,48,0.92)", ownBubbleBg: "linear-gradient(135deg, #2563EB, #3B82F6)", peerBubbleBg: "rgba(30,58,138,0.55)", accentColor: "#60A5FA", textColor: "#EFF6FF", badgeEmoji: "\u{1F30C}" },
  { id: "sunset-glow", name: "Sunset Glow", tier: "free", bgGradient: "linear-gradient(160deg, #431407, #7C2D12)", headerBg: "rgba(67,20,7,0.90)", ownBubbleBg: "linear-gradient(135deg, #EA580C, #F97316)", peerBubbleBg: "rgba(124,45,18,0.55)", accentColor: "#FB923C", textColor: "#FFF7ED", badgeEmoji: "\u{1F305}" },
  { id: "emerald-vibe", name: "Emerald Vibe", tier: "free", bgGradient: "linear-gradient(160deg, #022C22, #064E3B)", headerBg: "rgba(4,47,36,0.90)", ownBubbleBg: "linear-gradient(135deg, #059669, #10B981)", peerBubbleBg: "rgba(6,78,59,0.60)", accentColor: "#34D399", textColor: "#ECFDF5", badgeEmoji: "\u{1F49A}" },
  { id: "cyber-glow", name: "Cyber Glow", tier: "premium", bgGradient: "linear-gradient(160deg, #082F49, #3B0764)", headerBg: "rgba(10,36,68,0.92)", ownBubbleBg: "linear-gradient(135deg, #06B6D4, #8B5CF6)", peerBubbleBg: "rgba(30,41,59,0.72)", accentColor: "#22D3EE", textColor: "#ECFEFF", badgeEmoji: "\u{1F9BE}" },
  { id: "pastel-dream", name: "Pastel Dream", tier: "premium", bgGradient: "linear-gradient(160deg, #312E81, #701A75)", headerBg: "rgba(55,48,107,0.88)", ownBubbleBg: "linear-gradient(135deg, #A78BFA, #F472B6)", peerBubbleBg: "rgba(76,29,149,0.55)", accentColor: "#DDD6FE", textColor: "#FAF5FF", badgeEmoji: "\u2601\uFE0F" },
  { id: "retro-synth", name: "Retro Synth", tier: "premium", bgGradient: "linear-gradient(160deg, #2E1065, #831843)", headerBg: "rgba(46,16,101,0.92)", ownBubbleBg: "linear-gradient(135deg, #EC4899, #F59E0B)", peerBubbleBg: "rgba(88,28,135,0.60)", accentColor: "#F43F5E", textColor: "#FFF1F2", badgeEmoji: "\u{1F579}\uFE0F" },
  { id: "ocean-wave", name: "Ocean Wave", tier: "premium", bgGradient: "linear-gradient(160deg, #042F2E, #0C4A6E)", headerBg: "rgba(8,51,68,0.92)", ownBubbleBg: "linear-gradient(135deg, #0284C7, #0D9488)", peerBubbleBg: "rgba(12,74,110,0.62)", accentColor: "#38BDF8", textColor: "#E0F2FE", badgeEmoji: "\u{1F30A}" },
  { id: "cosmic-galaxy", name: "Cosmic Galaxy", tier: "premium", bgGradient: "linear-gradient(160deg, #090D1F, #311042)", headerBg: "rgba(15,15,38,0.92)", ownBubbleBg: "linear-gradient(135deg, #6366F1, #C026D3)", peerBubbleBg: "rgba(49,16,66,0.65)", accentColor: "#C084FC", textColor: "#F5F3FF", badgeEmoji: "\u{1FA90}" },
  { id: "royal-red", name: "Royal Red", tier: "premium", bgGradient: "linear-gradient(160deg, #2D070F, #5B0E1D)", headerBg: "rgba(56,9,18,0.92)", ownBubbleBg: "linear-gradient(135deg, #DC2626, #E11D48)", peerBubbleBg: "rgba(127,29,29,0.58)", accentColor: "#FB7185", textColor: "#FFF1F2", badgeEmoji: "\u2666\uFE0F" },
  { id: "velvet-violet", name: "Velvet Violet", tier: "premium", bgGradient: "linear-gradient(160deg, #1A0B2E, #4C1D95)", headerBg: "rgba(36,14,68,0.92)", ownBubbleBg: "linear-gradient(135deg, #7C3AED, #A855F7)", peerBubbleBg: "rgba(76,29,149,0.60)", accentColor: "#C4B5FD", textColor: "#F5F3FF", badgeEmoji: "\u{1F347}" },
  { id: "forest-mist", name: "Forest Mist", tier: "premium", bgGradient: "linear-gradient(160deg, #0B1F16, #1B4332)", headerBg: "rgba(16,42,30,0.92)", ownBubbleBg: "linear-gradient(135deg, #15803D, #059669)", peerBubbleBg: "rgba(20,83,45,0.60)", accentColor: "#6EE7B7", textColor: "#ECFDF5", badgeEmoji: "\u{1F332}" },
  { id: "lavender-sky", name: "Lavender Sky", tier: "premium", bgGradient: "linear-gradient(160deg, #2E244D, #4C3A7A)", headerBg: "rgba(46,36,77,0.92)", ownBubbleBg: "linear-gradient(135deg, #8B5CF6, #818CF8)", peerBubbleBg: "rgba(67,56,202,0.50)", accentColor: "#DDD6FE", textColor: "#F5F3FF", badgeEmoji: "\u{1FABB}" },
  { id: "fire-blaze", name: "Fire Blaze", tier: "premium", bgGradient: "linear-gradient(160deg, #2A0805, #7F1D1D)", headerBg: "rgba(55,14,10,0.92)", ownBubbleBg: "linear-gradient(135deg, #EF4444, #F59E0B)", peerBubbleBg: "rgba(127,29,29,0.60)", accentColor: "#FCA5A5", textColor: "#FEF2F2", badgeEmoji: "\u{1F525}" },
  { id: "arctic-ice", name: "Arctic Ice", tier: "premium", bgGradient: "linear-gradient(160deg, #0B192C, #164E63)", headerBg: "rgba(14,38,60,0.92)", ownBubbleBg: "linear-gradient(135deg, #0EA5E9, #22D3EE)", peerBubbleBg: "rgba(22,78,99,0.58)", accentColor: "#7DD3FC", textColor: "#F0F9FF", badgeEmoji: "\u2744\uFE0F" },
  { id: "glassmorphism", name: "Glassmorphism", tier: "premium", bgGradient: "linear-gradient(160deg, #1E293B, #312E81)", headerBg: "rgba(255,255,255,0.08)", ownBubbleBg: "rgba(124,58,237,0.55)", peerBubbleBg: "rgba(255,255,255,0.10)", accentColor: "#E2E8F0", textColor: "#FFFFFF", badgeEmoji: "\u{1FAE7}" },
  { id: "rose-gold", name: "Rose Gold", tier: "premium", bgGradient: "linear-gradient(160deg, #2D1219, #572430)", headerBg: "rgba(52,20,28,0.92)", ownBubbleBg: "linear-gradient(135deg, #DB2777, #D97706)", peerBubbleBg: "rgba(131,24,67,0.48)", accentColor: "#FBCFE8", textColor: "#FDF2F8", badgeEmoji: "\u{1F339}" },
  { id: "electric-blue", name: "Electric Blue", tier: "premium", bgGradient: "linear-gradient(160deg, #06113C, #1D4ED8)", headerBg: "rgba(9,22,74,0.92)", ownBubbleBg: "linear-gradient(135deg, #2563EB, #06B6D4)", peerBubbleBg: "rgba(30,64,175,0.58)", accentColor: "#60A5FA", textColor: "#EFF6FF", badgeEmoji: "\u26A1" },
  { id: "street-neon", name: "Street Neon", tier: "premium", bgGradient: "linear-gradient(160deg, #18181B, #27272A)", headerBg: "rgba(24,24,27,0.95)", ownBubbleBg: "linear-gradient(135deg, #10B981, #22D3EE)", peerBubbleBg: "rgba(63,63,70,0.75)", accentColor: "#34D399", textColor: "#FAFAFA", badgeEmoji: "\u{1F6F9}" },
  { id: "moonlight-shadow", name: "Moonlight Shadow", tier: "premium", bgGradient: "linear-gradient(160deg, #020617, #1E293B)", headerBg: "rgba(9,13,26,0.94)", ownBubbleBg: "linear-gradient(135deg, #4F46E5, #6366F1)", peerBubbleBg: "rgba(30,41,59,0.78)", accentColor: "#A5B4FC", textColor: "#F1F5F9", badgeEmoji: "\u{1F319}" },
  { id: "cherry-blossom", name: "Cherry Blossom", tier: "premium", bgGradient: "linear-gradient(160deg, #3D0F24, #6B1D45)", headerBg: "rgba(65,16,38,0.90)", ownBubbleBg: "linear-gradient(135deg, #F472B6, #EC4899)", peerBubbleBg: "rgba(131,24,67,0.55)", accentColor: "#F9A8D4", textColor: "#FDF2F8", badgeEmoji: "\u{1F33A}" },
  { id: "deep-space", name: "Deep Space", tier: "premium", bgGradient: "linear-gradient(160deg, #030308, #17153B)", headerBg: "rgba(8,8,24,0.94)", ownBubbleBg: "linear-gradient(135deg, #5B21B6, #3B82F6)", peerBubbleBg: "rgba(30,27,75,0.72)", accentColor: "#818CF8", textColor: "#E0E7FF", badgeEmoji: "\u{1F680}" },
  { id: "rainbow-aura", name: "Rainbow Aura", tier: "premium", bgGradient: "linear-gradient(160deg, #311042, #1D4ED8)", headerBg: "rgba(34,20,68,0.90)", ownBubbleBg: "linear-gradient(135deg, #EC4899, #8B5CF6, #06B6D4)", peerBubbleBg: "rgba(49,46,129,0.60)", accentColor: "#FDE047", textColor: "#FFFFFF", badgeEmoji: "\u{1F308}" },
  { id: "monochrome-pro", name: "Monochrome Pro", tier: "premium", bgGradient: "linear-gradient(160deg, #09090B, #18181B)", headerBg: "rgba(18,18,22,0.96)", ownBubbleBg: "linear-gradient(135deg, #3F3F46, #52525B)", peerBubbleBg: "rgba(39,39,42,0.85)", accentColor: "#F4F4F5", textColor: "#FAFAFA", badgeEmoji: "\u{1F39E}\uFE0F" },
  { id: "golden-sunset", name: "Golden Sunset", tier: "premium", bgGradient: "linear-gradient(160deg, #451A03, #9A3412)", headerBg: "rgba(69,26,3,0.92)", ownBubbleBg: "linear-gradient(135deg, #F59E0B, #EF4444)", peerBubbleBg: "rgba(120,53,15,0.62)", accentColor: "#FCD34D", textColor: "#FFFBEB", badgeEmoji: "\u{1F307}" },
  { id: "creator-edition", name: "Creator Edition", tier: "premium", bgGradient: "linear-gradient(160deg, #1A0F2E, #0F172A)", headerBg: "rgba(24,16,52,0.94)", ownBubbleBg: "linear-gradient(135deg, #38BDF8, #8B5CF6)", peerBubbleBg: "rgba(30,41,59,0.75)", accentColor: "#38BDF8", textColor: "#F8FAFC", badgeEmoji: "\u{1F399}\uFE0F" }
];
function canUseGroupTheme(themeId, isPremium) {
  const found = GROUP_THEMES.find((t) => t.id === themeId);
  if (!found) return false;
  return found.tier === "free" || isPremium;
}
function canEditGroupSettings(memberRole) {
  return memberRole === "admin";
}

// server/routes/groups.ts
var groupsRouter = Router9();
function isUserCurrentlyPremium2(user) {
  if (!user) return false;
  if (user.role === "owner") return true;
  return Boolean(user.is_premium && (!user.premium_expires_at || user.premium_expires_at > Date.now()));
}
groupsRouter.get("/", requireAuth, (req, res) => {
  const userId = req.user.id;
  syncExpiredSubscriptions(userId);
  const rows = db.prepare(
    `SELECT g.*,
              (SELECT COUNT(*) FROM group_members gm WHERE gm.group_id = g.id) as members_count,
              (SELECT gm2.role FROM group_members gm2 WHERE gm2.group_id = g.id AND gm2.user_id = ?) as my_role
       FROM groups g
       ORDER BY g.updated_at DESC`
  ).all(userId);
  const groups = rows.map((g) => {
    const lastMsg = db.prepare(
      `SELECT m.id, m.text, m.created_at, u.display_name
         FROM group_messages m
         JOIN users u ON u.id = m.sender_id
         WHERE m.group_id = ?
         ORDER BY m.created_at DESC
         LIMIT 1`
    ).get(g.id);
    return {
      id: g.id,
      name: g.name,
      description: g.description,
      iconUrl: g.icon_url,
      coverUrl: g.cover_url,
      wallpaperUrl: g.wallpaper_url,
      themeId: g.theme_id,
      bgColor: g.bg_color,
      emoji: g.emoji,
      announcement: g.announcement,
      createdBy: g.created_by,
      createdAt: g.created_at,
      updatedAt: g.updated_at,
      membersCount: g.members_count,
      myRole: g.my_role,
      lastMessage: lastMsg ? {
        id: lastMsg.id,
        text: lastMsg.text,
        senderName: lastMsg.display_name,
        createdAt: lastMsg.created_at
      } : null
    };
  });
  res.json({ groups });
});
groupsRouter.post("/", requireAuth, (req, res) => {
  const userId = req.user.id;
  syncExpiredSubscriptions(userId);
  const freshUser = db.prepare("SELECT is_premium, premium_expires_at, role FROM users WHERE id = ?").get(userId);
  const isPrem = isUserCurrentlyPremium2(freshUser);
  const { name, description, themeId, bgColor, emoji, announcement, memberIds } = req.body;
  const cleanName = (name || "").trim().slice(0, 60);
  if (cleanName.length < 2) {
    res.status(400).json({ error: "Group name must be at least 2 characters." });
    return;
  }
  const chosenTheme = (themeId || "dark-premium").trim();
  if (!canUseGroupTheme(chosenTheme, isPrem)) {
    res.status(403).json({ error: "This Group Theme requires VIBE TRIBE Premium Membership." });
    return;
  }
  const id = `grp_${crypto12.randomUUID()}`;
  const now = Date.now();
  db.prepare(
    `INSERT INTO groups (id, name, description, theme_id, bg_color, emoji, announcement, created_by, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    id,
    cleanName,
    (description || "").trim().slice(0, 240),
    chosenTheme,
    (bgColor || "#0B0F1E").trim().slice(0, 30),
    (emoji || "\u{1F4AC}").trim().slice(0, 8),
    (announcement || "").trim().slice(0, 200),
    userId,
    now,
    now
  );
  db.prepare("INSERT INTO group_members (group_id, user_id, role, joined_at) VALUES (?, ?, ?, ?)").run(
    id,
    userId,
    "admin",
    now
  );
  if (Array.isArray(memberIds)) {
    for (const mid of memberIds.slice(0, 30)) {
      if (typeof mid === "string" && mid !== userId) {
        const exists = db.prepare("SELECT id FROM users WHERE id = ? AND status = 'active'").get(mid);
        if (exists) {
          db.prepare("INSERT OR IGNORE INTO group_members (group_id, user_id, role, joined_at) VALUES (?, ?, ?, ?)").run(
            id,
            mid,
            "member",
            now
          );
          createNotification(mid, userId, "group", "Added to Group", `You were added to ${cleanName}`);
        }
      }
    }
  }
  res.status(201).json({ id });
});
groupsRouter.get("/:groupId", requireAuth, (req, res) => {
  const groupId = String(req.params.groupId);
  const userId = req.user.id;
  syncExpiredSubscriptions();
  const groupRow = db.prepare("SELECT * FROM groups WHERE id = ?").get(groupId);
  if (!groupRow) {
    res.status(404).json({ error: "Group not found." });
    return;
  }
  let myMember = db.prepare("SELECT role FROM group_members WHERE group_id = ? AND user_id = ?").get(groupId, userId);
  if (!myMember && (groupId === "grp_vibe_lounge" || groupId === "grp_creators_club")) {
    db.prepare("INSERT OR IGNORE INTO group_members (group_id, user_id, role, joined_at) VALUES (?, ?, ?, ?)").run(
      groupId,
      userId,
      "member",
      Date.now()
    );
    myMember = { role: "member" };
  }
  const membersRows = db.prepare(
    `SELECT gm.role, gm.joined_at, u.id, u.username, u.display_name, u.custom_nickname, u.avatar_url, u.profile_frame, u.is_premium, u.premium_expires_at
       FROM group_members gm
       JOIN users u ON u.id = gm.user_id
       WHERE gm.group_id = ? AND u.status = 'active'
       ORDER BY CASE WHEN gm.role = 'admin' THEN 0 ELSE 1 END, gm.joined_at ASC`
  ).all(groupId);
  const messageRows = myMember ? db.prepare(
    `SELECT * FROM (
             SELECT m.*, u.username, u.display_name, u.custom_nickname, u.avatar_url, u.is_premium, u.premium_expires_at
             FROM group_messages m
             JOIN users u ON u.id = m.sender_id
             WHERE m.group_id = ?
             ORDER BY m.created_at DESC
             LIMIT 500
           )
           ORDER BY created_at ASC`
  ).all(groupId) : [];
  res.json({
    group: {
      id: groupRow.id,
      name: groupRow.name,
      description: groupRow.description,
      iconUrl: groupRow.icon_url,
      coverUrl: groupRow.cover_url,
      wallpaperUrl: groupRow.wallpaper_url,
      themeId: groupRow.theme_id,
      bgColor: groupRow.bg_color,
      emoji: groupRow.emoji,
      announcement: groupRow.announcement,
      createdBy: groupRow.created_by,
      createdAt: groupRow.created_at,
      updatedAt: groupRow.updated_at,
      membersCount: membersRows.length,
      myRole: myMember?.role ?? null
    },
    members: membersRows.map((m) => ({
      userId: m.id,
      username: m.username,
      displayName: m.display_name,
      customNickname: m.custom_nickname || "",
      avatarUrl: m.avatar_url,
      profileFrame: m.profile_frame,
      isPremium: isUserCurrentlyPremium2({ is_premium: m.is_premium, premium_expires_at: m.premium_expires_at }),
      role: m.role,
      joinedAt: m.joined_at
    })),
    messages: messageRows.map((msg) => ({
      id: msg.id,
      groupId: msg.group_id,
      senderId: msg.sender_id,
      text: msg.text,
      mediaUrl: msg.media_url,
      mediaType: msg.media_type,
      fileName: msg.file_name,
      replyTo: msg.reply_to_id ? {
        id: msg.reply_to_id,
        text: msg.reply_preview || "Message",
        senderName: msg.reply_sender_name || "Member"
      } : null,
      reactions: parseReactionsMap(msg.reactions_json),
      createdAt: msg.created_at,
      sender: {
        id: msg.sender_id,
        username: msg.username,
        displayName: msg.display_name,
        customNickname: msg.custom_nickname || "",
        avatarUrl: msg.avatar_url,
        isPremium: isUserCurrentlyPremium2({ is_premium: msg.is_premium, premium_expires_at: msg.premium_expires_at })
      }
    }))
  });
});
groupsRouter.post("/:groupId/join", requireAuth, (req, res) => {
  const groupId = String(req.params.groupId);
  const exists = db.prepare("SELECT id FROM groups WHERE id = ?").get(groupId);
  if (!exists) {
    res.status(404).json({ error: "Group not found." });
    return;
  }
  db.prepare("INSERT OR IGNORE INTO group_members (group_id, user_id, role, joined_at) VALUES (?, ?, ?, ?)").run(
    groupId,
    req.user.id,
    "member",
    Date.now()
  );
  res.json({ ok: true });
});
groupsRouter.post("/:groupId/members", requireAuth, (req, res) => {
  const groupId = String(req.params.groupId);
  const userId = req.user.id;
  const member = db.prepare("SELECT role FROM group_members WHERE group_id = ? AND user_id = ?").get(groupId, userId);
  if (!canEditGroupSettings(member?.role)) {
    res.status(403).json({ error: "Only group admins can add members to this group." });
    return;
  }
  const { usernameOrId } = req.body;
  const clean = (usernameOrId || "").trim().replace(/^@+/, "").toLowerCase();
  const target = db.prepare("SELECT id, display_name FROM users WHERE (id = ? OR lower(username) = ?) AND status = 'active'").get(usernameOrId || "", clean);
  if (!target) {
    res.status(404).json({ error: "User not found." });
    return;
  }
  db.prepare("INSERT OR IGNORE INTO group_members (group_id, user_id, role, joined_at) VALUES (?, ?, ?, ?)").run(
    groupId,
    target.id,
    "member",
    Date.now()
  );
  res.json({ ok: true, addedUserId: target.id });
});
groupsRouter.patch("/:groupId", requireAuth, (req, res) => {
  const groupId = String(req.params.groupId);
  const userId = req.user.id;
  syncExpiredSubscriptions(userId);
  const member = db.prepare("SELECT role FROM group_members WHERE group_id = ? AND user_id = ?").get(groupId, userId);
  if (!canEditGroupSettings(member?.role)) {
    res.status(403).json({ error: "Only group admins can edit shared group themes and settings." });
    return;
  }
  const groupRow = db.prepare("SELECT * FROM groups WHERE id = ?").get(groupId);
  if (!groupRow) {
    res.status(404).json({ error: "Group not found." });
    return;
  }
  const freshUser = db.prepare("SELECT is_premium, premium_expires_at, role FROM users WHERE id = ?").get(userId);
  const isPrem = isUserCurrentlyPremium2(freshUser);
  const {
    name,
    description,
    iconUrl,
    coverUrl,
    wallpaperUrl,
    themeId,
    bgColor,
    emoji,
    announcement
  } = req.body;
  if (typeof themeId === "string" && themeId !== groupRow.theme_id) {
    if (!canUseGroupTheme(themeId, isPrem)) {
      res.status(403).json({ error: "Selected Group Theme requires VIBE TRIBE Premium Membership." });
      return;
    }
  }
  const now = Date.now();
  const nextName = typeof name === "string" && name.trim().length >= 2 ? name.trim().slice(0, 60) : groupRow.name;
  const nextDesc = typeof description === "string" ? description.trim().slice(0, 240) : groupRow.description;
  const nextIcon = typeof iconUrl === "string" ? iconUrl.trim().slice(0, 500) : groupRow.icon_url;
  const nextCover = typeof coverUrl === "string" ? coverUrl.trim().slice(0, 500) : groupRow.cover_url;
  const nextWall = typeof wallpaperUrl === "string" ? wallpaperUrl.trim().slice(0, 500) : groupRow.wallpaper_url;
  const nextTheme = typeof themeId === "string" ? themeId.trim() : groupRow.theme_id;
  const nextBg = typeof bgColor === "string" ? bgColor.trim().slice(0, 30) : groupRow.bg_color;
  const nextEmoji = typeof emoji === "string" && emoji.trim() ? emoji.trim().slice(0, 8) : groupRow.emoji;
  const nextAnn = typeof announcement === "string" ? announcement.trim().slice(0, 220) : groupRow.announcement;
  db.prepare(
    `UPDATE groups
     SET name = ?, description = ?, icon_url = ?, cover_url = ?, wallpaper_url = ?,
         theme_id = ?, bg_color = ?, emoji = ?, announcement = ?, updated_at = ?
     WHERE id = ?`
  ).run(nextName, nextDesc, nextIcon, nextCover, nextWall, nextTheme, nextBg, nextEmoji, nextAnn, now, groupId);
  const payload = {
    id: groupId,
    name: nextName,
    description: nextDesc,
    iconUrl: nextIcon,
    coverUrl: nextCover,
    wallpaperUrl: nextWall,
    themeId: nextTheme,
    bgColor: nextBg,
    emoji: nextEmoji,
    announcement: nextAnn,
    updatedAt: now
  };
  sendToGroupMembers(groupId, "group:updated", payload);
  res.json({ group: payload });
});
groupsRouter.post("/:groupId/messages", requireAuth, (req, res) => {
  const groupId = String(req.params.groupId);
  const user = req.user;
  syncExpiredSubscriptions(user.id);
  const member = db.prepare("SELECT role FROM group_members WHERE group_id = ? AND user_id = ?").get(groupId, user.id);
  if (!member) {
    res.status(403).json({ error: "Join this group first to send messages." });
    return;
  }
  const { text, mediaUrl, mediaType, fileName, replyToId } = req.body;
  const cleanText = (text || "").trim().slice(0, 1500);
  const cleanMedia = (mediaUrl || "").trim().slice(0, 500);
  if (!cleanText && !cleanMedia) {
    res.status(400).json({ error: "Type a message or attach media/GIF/emoji." });
    return;
  }
  let resolvedReplyId = "";
  let resolvedReplyPreview = "";
  let resolvedReplySender = "";
  if (replyToId && typeof replyToId === "string") {
    const target = db.prepare(
      `SELECT m.id, m.text, m.media_type, m.file_name, u.display_name
         FROM group_messages m
         JOIN users u ON u.id = m.sender_id
         WHERE m.id = ? AND m.group_id = ?`
    ).get(replyToId.trim(), groupId);
    if (target) {
      resolvedReplyId = target.id;
      resolvedReplyPreview = buildReplyPreview({
        text: target.text,
        mediaType: target.media_type,
        fileName: target.file_name
      });
      resolvedReplySender = target.display_name;
    }
  }
  const id = `gmsg_${crypto12.randomUUID()}`;
  const now = Date.now();
  db.prepare(
    `INSERT INTO group_messages (
       id, group_id, sender_id, text, media_url, media_type, file_name,
       reply_to_id, reply_preview, reply_sender_name, reactions_json, created_at
     ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, '{}', ?)`
  ).run(
    id,
    groupId,
    user.id,
    cleanText,
    cleanMedia,
    (mediaType || "").slice(0, 30),
    (fileName || "").slice(0, 120),
    resolvedReplyId,
    resolvedReplyPreview,
    resolvedReplySender,
    now
  );
  db.prepare("UPDATE groups SET updated_at = ? WHERE id = ?").run(now, groupId);
  const freshUser = db.prepare("SELECT username, display_name, custom_nickname, avatar_url, is_premium, premium_expires_at, role FROM users WHERE id = ?").get(user.id);
  const message = {
    id,
    groupId,
    senderId: user.id,
    text: cleanText,
    mediaUrl: cleanMedia,
    mediaType: (mediaType || "").slice(0, 30),
    fileName: (fileName || "").slice(0, 120),
    replyTo: resolvedReplyId ? { id: resolvedReplyId, text: resolvedReplyPreview, senderName: resolvedReplySender } : null,
    reactions: {},
    createdAt: now,
    sender: {
      id: user.id,
      username: freshUser.username,
      displayName: freshUser.display_name,
      customNickname: freshUser.custom_nickname || "",
      avatarUrl: freshUser.avatar_url,
      isPremium: isUserCurrentlyPremium2(freshUser)
    }
  };
  sendToGroupMembers(groupId, "group:message", message);
  const groupMeta = db.prepare("SELECT name FROM groups WHERE id = ?").get(groupId);
  const otherMembers = db.prepare("SELECT user_id FROM group_members WHERE group_id = ? AND user_id != ?").all(groupId, user.id);
  const notifBody = cleanText ? cleanText.slice(0, 80) : `Shared a ${mediaType || "file"}`;
  for (const m of otherMembers) {
    createNotification(
      m.user_id,
      user.id,
      "message",
      `${groupMeta?.name || "Group"} \xB7 ${freshUser.display_name}`,
      notifBody,
      { groupId, chatTab: "groups", messageId: id }
    );
  }
  res.status(201).json({ message });
});
groupsRouter.post("/:groupId/messages/:messageId/react", requireAuth, (req, res) => {
  const groupId = String(req.params.groupId);
  const messageId = String(req.params.messageId);
  const userId = req.user.id;
  const member = db.prepare("SELECT role FROM group_members WHERE group_id = ? AND user_id = ?").get(groupId, userId);
  if (!member) {
    res.status(403).json({ error: "Join this group first to react to messages." });
    return;
  }
  const { emoji } = req.body;
  const cleanEmoji = (emoji || "").trim();
  if (!cleanEmoji || cleanEmoji.length > 16) {
    res.status(400).json({ error: "Valid reaction emoji is required." });
    return;
  }
  const row = db.prepare("SELECT id, reactions_json FROM group_messages WHERE id = ? AND group_id = ?").get(messageId, groupId);
  if (!row) {
    res.status(404).json({ error: "Group message not found." });
    return;
  }
  const updated = toggleReactionMap(parseReactionsMap(row.reactions_json), cleanEmoji, userId);
  db.prepare("UPDATE group_messages SET reactions_json = ? WHERE id = ?").run(JSON.stringify(updated), row.id);
  sendToGroupMembers(groupId, "group:message_react", {
    groupId,
    messageId: row.id,
    reactions: updated
  });
  res.json({ messageId: row.id, reactions: updated });
});
groupsRouter.delete("/:groupId/messages/:messageId", requireAuth, (req, res) => {
  const groupId = String(req.params.groupId);
  const messageId = String(req.params.messageId);
  const userId = req.user.id;
  const row = db.prepare("SELECT id, sender_id FROM group_messages WHERE id = ? AND group_id = ?").get(messageId, groupId);
  if (!row) {
    res.status(404).json({ error: "Group message not found." });
    return;
  }
  if (row.sender_id !== userId) {
    res.status(403).json({ error: "Only the message sender can delete this message." });
    return;
  }
  db.prepare("DELETE FROM group_messages WHERE id = ?").run(row.id);
  sendToGroupMembers(groupId, "group:message_delete", {
    groupId,
    messageId: row.id
  });
  res.json({ ok: true, deletedId: row.id });
});

// server.ts
async function startServer() {
  const app = express2();
  const host = (process.env.HOST || "0.0.0.0").trim();
  const port = Number(process.env.PORT || 3e3);
  const distDir = path8.resolve(process.cwd(), "dist");
  const isProd = process.env.NODE_ENV === "production" && fs7.existsSync(distDir);
  let serverBuildInfo = {
    buildId: isProd ? `vt-boot-${Date.now()}` : "dev",
    builtAt: Date.now()
  };
  if (isProd) {
    try {
      const manifestPath = path8.join(distDir, "app-version.json");
      if (fs7.existsSync(manifestPath)) {
        const parsed = JSON.parse(fs7.readFileSync(manifestPath, "utf8"));
        if (parsed.buildId) {
          serverBuildInfo = {
            buildId: parsed.buildId,
            builtAt: Number(parsed.builtAt || Date.now())
          };
        }
      }
    } catch {
    }
  }
  app.disable("x-powered-by");
  app.set("trust proxy", true);
  app.use((req, res, next) => {
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
    res.setHeader("Permissions-Policy", "camera=(self), microphone=(self), geolocation=()");
    const isCrossOriginMedia = req.path.startsWith("/api/media/file/") || req.path.startsWith("/assets/") || req.path === "/manifest.webmanifest" || req.path === "/.well-known/assetlinks.json";
    res.setHeader("Cross-Origin-Resource-Policy", isCrossOriginMedia ? "cross-origin" : "same-origin");
    next();
  });
  app.use((req, res, next) => {
    const origin = req.headers.origin;
    if (origin) {
      const cfg = getServerDeploymentConfig();
      const allowedOrigins = buildAllowedOriginsSet({
        APP_URL: process.env.APP_URL,
        PUBLIC_URL: process.env.PUBLIC_URL,
        CUSTOM_DOMAIN: process.env.CUSTOM_DOMAIN,
        ALLOWED_ORIGINS: process.env.ALLOWED_ORIGINS,
        dbCustomDomain: cfg.customDomain,
        dbPublicUrl: cfg.publicUrl
      });
      const reqHost = (req.headers["x-forwarded-host"] || req.headers.host || "").toString();
      const hasBearerAuth = typeof req.headers.authorization === "string" && req.headers.authorization.startsWith("Bearer ");
      const check = isOriginAllowedForRequest({
        origin,
        host: reqHost,
        hasBearerAuth: hasBearerAuth || req.method === "OPTIONS" || req.method === "GET",
        allowedOrigins
      });
      if (check.allowed) {
        res.setHeader("Access-Control-Allow-Origin", origin);
        res.setHeader("Access-Control-Allow-Credentials", "true");
        res.setHeader("Vary", "Origin");
        res.setHeader("Access-Control-Allow-Methods", "GET, POST, PUT, PATCH, DELETE, OPTIONS");
        res.setHeader("Access-Control-Allow-Headers", "Authorization, Content-Type, X-Requested-With");
      }
    }
    if (req.method === "OPTIONS") {
      res.status(204).end();
      return;
    }
    next();
  });
  app.post("/api/payments/webhook", ...razorpayWebhookHandler);
  app.use(express2.json({ limit: "5mb" }));
  app.use(express2.urlencoded({ extended: true, limit: "2mb" }));
  app.use("/api", (req, res, next) => {
    const ip = req.ip || "unknown";
    if (!checkRateLimit(`api_global:${ip}`, 240, 60 * 1e3)) {
      res.status(429).json({ error: "Rate limit exceeded. Slow down requests and retry shortly." });
      return;
    }
    if (req.method !== "GET" && req.method !== "HEAD" && req.method !== "OPTIONS") {
      const origin = req.headers.origin;
      const reqHost = (req.headers["x-forwarded-host"] || req.headers.host || "").toString().split(",")[0].trim();
      const cfg = getServerDeploymentConfig();
      const allowedOrigins = buildAllowedOriginsSet({
        APP_URL: process.env.APP_URL,
        PUBLIC_URL: process.env.PUBLIC_URL,
        CUSTOM_DOMAIN: process.env.CUSTOM_DOMAIN,
        ALLOWED_ORIGINS: process.env.ALLOWED_ORIGINS,
        dbCustomDomain: cfg.customDomain,
        dbPublicUrl: cfg.publicUrl
      });
      const hasBearerAuth = typeof req.headers.authorization === "string" && req.headers.authorization.startsWith("Bearer ");
      const hasCookieSession = typeof req.headers.cookie === "string" && req.headers.cookie.includes("vt_session=");
      const hasCustomHeader = Boolean(req.headers["x-requested-with"]);
      const originDecision = isOriginAllowedForRequest({
        origin,
        host: reqHost,
        hasBearerAuth,
        allowedOrigins
      });
      if (!originDecision.allowed || hasCookieSession && !origin && !hasCustomHeader && !hasBearerAuth) {
        res.status(403).json({ error: "Cross-origin mutation blocked by security policy." });
        return;
      }
      res.on("finish", () => {
        if (res.statusCode < 500) {
          triggerRemoteDbSync();
        }
      });
    }
    next();
  });
  app.get("/.well-known/assetlinks.json", (_req, res) => {
    const cfg = getServerDeploymentConfig();
    const fingerprints = (cfg.androidSha256 || "").split(/[\n,]+/).map((s) => s.trim()).filter(Boolean);
    const links = buildAndroidAssetLinks({
      packageName: cfg.androidPackageName || "com.vibetribe.app",
      sha256Fingerprints: fingerprints
    });
    res.setHeader("Content-Type", "application/json; charset=utf-8");
    res.json(links);
  });
  const handleApkDownload = (_req, res) => {
    const cfg = getServerDeploymentConfig();
    if (cfg.apkDownloadUrl) {
      res.redirect(302, cfg.apkDownloadUrl);
      return;
    }
    const bundledApk = path8.resolve(process.cwd(), "public", "VIBE-TRIBE.apk");
    if (fs7.existsSync(bundledApk)) {
      res.download(bundledApk, "VIBE-TRIBE.apk");
      return;
    }
    res.redirect(302, "/?install=1");
  };
  app.get("/download-apk", handleApkDownload);
  app.get("/api/apk/download", handleApkDownload);
  app.get("/api/app-version", (_req, res) => {
    res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate, proxy-revalidate");
    res.setHeader("Pragma", "no-cache");
    res.setHeader("Expires", "0");
    res.json({
      buildId: serverBuildInfo.buildId,
      builtAt: serverBuildInfo.builtAt,
      mode: isProd ? "production" : "development"
    });
  });
  app.get("/api/health", (_req, res) => {
    const cfg = getServerDeploymentConfig();
    const persistence = getPersistenceStatus();
    res.json({
      ok: true,
      service: "VIBE TRIBE",
      mode: isProd ? "production" : "development",
      buildId: serverBuildInfo.buildId,
      customDomain: cfg.customDomain || null,
      publicUrl: cfg.publicUrl || null,
      apkDownloadReady: Boolean(cfg.apkDownloadUrl),
      persistence: {
        mode: persistence.mode,
        connected: persistence.connected,
        lastSyncedAt: persistence.lastSyncedAt
      },
      uptimeSec: Math.floor(process.uptime())
    });
  });
  app.use("/api/auth", authRouter);
  app.use("/api/social", socialRouter);
  app.use("/api/stories", storiesRouter);
  app.use("/api/media", mediaRouter);
  app.use("/api/chat", chatRouter);
  app.use("/api/payments", paymentsRouter);
  app.use("/api/owner", ownerRouter);
  app.use("/api/groups", groupsRouter);
  app.use("/api/push", pushRouter);
  app.use("/api", (_req, res) => {
    res.status(404).json({ error: "API endpoint not found." });
  });
  app.use("/api", (err, _req, res, _next) => {
    res.status(400).json({ error: err.message || "Invalid API request." });
  });
  const httpServer = http.createServer(app);
  attachWebSocketServer(httpServer);
  if (!isProd) {
    const disableHmr = process.env.DISABLE_HMR === "true";
    const { createServer: createViteServer } = await import("vite");
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: disableHmr ? false : { server: httpServer, path: "/__vite_hmr" },
        ws: disableHmr ? false : void 0
      },
      appType: "spa"
    });
    app.use(vite.middlewares);
  } else {
    app.use(
      express2.static(distDir, {
        maxAge: "1h",
        setHeaders: (res, filePath) => {
          if (filePath.endsWith("index.html") || filePath.endsWith("sw.js") || filePath.endsWith("sw-push.js") || filePath.endsWith("registerSW.js") || filePath.endsWith("manifest.webmanifest") || filePath.endsWith("app-version.json")) {
            res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate, proxy-revalidate");
            res.setHeader("Pragma", "no-cache");
            res.setHeader("Expires", "0");
          } else if (filePath.includes(`${path8.sep}assets${path8.sep}`)) {
            res.setHeader("Cache-Control", "public, max-age=31536000, immutable");
          }
        }
      })
    );
    app.get("*", (_req, res) => {
      res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate, proxy-revalidate");
      res.setHeader("Pragma", "no-cache");
      res.setHeader("Expires", "0");
      res.sendFile(path8.join(distDir, "index.html"));
    });
  }
  httpServer.on("error", (err) => {
    console.error("HTTP server error:", err.message);
    if (err.code === "EADDRINUSE") {
      process.exit(1);
    }
  });
  httpServer.listen(port, host, () => {
    console.log(`VIBE TRIBE standalone server [${isProd ? "production" : "development"}] listening on http://${host}:${port}`);
  });
  const shutdown = () => {
    httpServer.close(async () => {
      try {
        await shutdownRemotePersistence(db, DB_FILE_PATH);
      } catch {
      }
      try {
        db.close();
      } catch {
      }
      process.exit(0);
    });
    setTimeout(() => process.exit(0), 7e3).unref();
  };
  process.on("SIGTERM", shutdown);
  process.on("SIGINT", shutdown);
}
startServer();
