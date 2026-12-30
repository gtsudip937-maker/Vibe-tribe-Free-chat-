import 'dotenv/config';
import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import {
  restoreRemoteDbBeforeOpen,
  scheduleDbSync,
  syncDbSnapshotNow,
  getPersistenceStatus,
} from './persistence.ts';

export const DATA_DIR = path.resolve(process.env.DATA_DIR || path.join(process.cwd(), 'data'));
export const UPLOADS_DIR = path.join(DATA_DIR, 'uploads');
export const DB_FILE_PATH = path.join(DATA_DIR, 'vibe-tribe.db');

if (!fs.existsSync(DATA_DIR)) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
}
if (!fs.existsSync(UPLOADS_DIR)) {
  fs.mkdirSync(UPLOADS_DIR, { recursive: true });
}

const initialPersistenceStatus = await restoreRemoteDbBeforeOpen(DB_FILE_PATH);

export const db = new DatabaseSync(DB_FILE_PATH);
db.exec('PRAGMA journal_mode = WAL;');
db.exec('PRAGMA foreign_keys = ON;');

export function triggerRemoteDbSync(delayMs = 800): void {
  scheduleDbSync(db, DB_FILE_PATH, delayMs);
}

export function flushRemoteDbSync(): Promise<boolean> {
  return syncDbSnapshotNow(db, DB_FILE_PATH);
}

export { getPersistenceStatus };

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

  CREATE TABLE IF NOT EXISTS user_activity_history (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    category TEXT NOT NULL,
    action TEXT NOT NULL,
    title TEXT NOT NULL,
    details TEXT NOT NULL DEFAULT '',
    target_id TEXT NOT NULL DEFAULT '',
    target_type TEXT NOT NULL DEFAULT '',
    created_at INTEGER NOT NULL,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
  );

  CREATE INDEX IF NOT EXISTS idx_user_activity_user_time
    ON user_activity_history(user_id, created_at DESC);

  CREATE TABLE IF NOT EXISTS verified_bank_credits (
    id TEXT PRIMARY KEY,
    utr_reference TEXT UNIQUE NOT NULL,
    amount_inr INTEGER NOT NULL,
    payer_upi_id TEXT NOT NULL DEFAULT '',
    source TEXT NOT NULL DEFAULT 'webhook',
    raw_payload_json TEXT NOT NULL DEFAULT '{}',
    matched_order_id TEXT NOT NULL DEFAULT '',
    matched_user_id TEXT NOT NULL DEFAULT '',
    received_at INTEGER NOT NULL,
    redeemed_at INTEGER
  );

  CREATE INDEX IF NOT EXISTS idx_verified_bank_credits_utr
    ON verified_bank_credits(utr_reference, redeemed_at);
`);

for (const alterSql of [
  "ALTER TABLE transactions ADD COLUMN payment_method TEXT NOT NULL DEFAULT 'razorpay'",
  "ALTER TABLE transactions ADD COLUMN utr_reference TEXT NOT NULL DEFAULT ''",
  "ALTER TABLE transactions ADD COLUMN payer_upi_id TEXT NOT NULL DEFAULT ''",
  "ALTER TABLE transactions ADD COLUMN owner_note TEXT NOT NULL DEFAULT ''",
  'ALTER TABLE transactions ADD COLUMN reviewed_by TEXT',
  'ALTER TABLE transactions ADD COLUMN reviewed_at INTEGER',
  'ALTER TABLE users ADD COLUMN username_changed_at INTEGER NOT NULL DEFAULT 0',
  'ALTER TABLE post_comments ADD COLUMN is_pinned INTEGER NOT NULL DEFAULT 0',
  "ALTER TABLE users ADD COLUMN bio_links_json TEXT NOT NULL DEFAULT '[]'",
  'ALTER TABLE posts ADD COLUMN shares_count INTEGER NOT NULL DEFAULT 0',
  'ALTER TABLE posts ADD COLUMN is_reel INTEGER NOT NULL DEFAULT 0',
  "ALTER TABLE posts ADD COLUMN song_title TEXT NOT NULL DEFAULT ''",
  "ALTER TABLE posts ADD COLUMN song_artist TEXT NOT NULL DEFAULT ''",
  "ALTER TABLE posts ADD COLUMN song_url TEXT NOT NULL DEFAULT ''",
  "ALTER TABLE stories ADD COLUMN song_title TEXT NOT NULL DEFAULT ''",
  "ALTER TABLE stories ADD COLUMN song_artist TEXT NOT NULL DEFAULT ''",
  "ALTER TABLE stories ADD COLUMN song_url TEXT NOT NULL DEFAULT ''",
  "ALTER TABLE users ADD COLUMN premium_plan_id TEXT NOT NULL DEFAULT ''",
  'ALTER TABLE users ADD COLUMN premium_started_at INTEGER',
  'ALTER TABLE users ADD COLUMN premium_expires_at INTEGER',
  "ALTER TABLE transactions ADD COLUMN plan_id TEXT NOT NULL DEFAULT ''",
  'ALTER TABLE transactions ADD COLUMN duration_days INTEGER NOT NULL DEFAULT 0',
  "ALTER TABLE users ADD COLUMN custom_nickname TEXT NOT NULL DEFAULT ''",
  "ALTER TABLE users ADD COLUMN profile_background TEXT NOT NULL DEFAULT ''",
  "ALTER TABLE transactions ADD COLUMN screenshot_url TEXT NOT NULL DEFAULT ''",
  'ALTER TABLE transactions ADD COLUMN submitted_amount_inr INTEGER NOT NULL DEFAULT 0',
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
  "ALTER TABLE posts ADD COLUMN tagged_users_json TEXT NOT NULL DEFAULT '[]'",
  "ALTER TABLE payment_settings ADD COLUMN razorpay_key_id TEXT NOT NULL DEFAULT ''",
  "ALTER TABLE payment_settings ADD COLUMN razorpay_key_secret_enc TEXT NOT NULL DEFAULT ''",
  "ALTER TABLE payment_settings ADD COLUMN razorpay_webhook_secret_enc TEXT NOT NULL DEFAULT ''",
  "ALTER TABLE payment_settings ADD COLUMN auto_verify_secret_enc TEXT NOT NULL DEFAULT ''",
  "ALTER TABLE payment_settings ADD COLUMN auto_verify_enabled INTEGER NOT NULL DEFAULT 1",
  "ALTER TABLE payment_settings ADD COLUMN gmail_payment_verify_enabled INTEGER NOT NULL DEFAULT 1",
  "ALTER TABLE payment_settings ADD COLUMN trusted_payment_senders TEXT NOT NULL DEFAULT ''",
  'ALTER TABLE posts ADD COLUMN is_promotion INTEGER NOT NULL DEFAULT 0',
  "ALTER TABLE posts ADD COLUMN promo_url TEXT NOT NULL DEFAULT ''",
  "ALTER TABLE posts ADD COLUMN promo_label TEXT NOT NULL DEFAULT ''",
  "ALTER TABLE users ADD COLUMN social_bindings_json TEXT NOT NULL DEFAULT '{}'",
  "ALTER TABLE groups ADD COLUMN invite_code TEXT NOT NULL DEFAULT ''",
  'ALTER TABLE group_members ADD COLUMN mute_calls INTEGER NOT NULL DEFAULT 0',
  'ALTER TABLE group_members ADD COLUMN mute_messages INTEGER NOT NULL DEFAULT 0',
  'ALTER TABLE group_members ADD COLUMN mute_mentions INTEGER NOT NULL DEFAULT 0',
  'ALTER TABLE group_members ADD COLUMN dnd_enabled INTEGER NOT NULL DEFAULT 0',
  'ALTER TABLE users ADD COLUMN phone_hash TEXT',
  "ALTER TABLE users ADD COLUMN phone_enc TEXT NOT NULL DEFAULT ''",
  "ALTER TABLE users ADD COLUMN e2ee_public_key TEXT NOT NULL DEFAULT ''",
  'ALTER TABLE users ADD COLUMN e2ee_key_updated_at INTEGER NOT NULL DEFAULT 0',
  'ALTER TABLE messages ADD COLUMN encrypted INTEGER NOT NULL DEFAULT 0',
  'ALTER TABLE group_messages ADD COLUMN encrypted INTEGER NOT NULL DEFAULT 0',
  'ALTER TABLE posts ADD COLUMN is_pinned INTEGER NOT NULL DEFAULT 0',
  'ALTER TABLE posts ADD COLUMN pinned_at INTEGER NOT NULL DEFAULT 0',
  'ALTER TABLE posts ADD COLUMN hide_likes INTEGER NOT NULL DEFAULT 0',
  'ALTER TABLE posts ADD COLUMN comments_disabled INTEGER NOT NULL DEFAULT 0',
  'ALTER TABLE posts ADD COLUMN is_archived INTEGER NOT NULL DEFAULT 0',
  'ALTER TABLE posts ADD COLUMN edited_at INTEGER NOT NULL DEFAULT 0',
  "ALTER TABLE posts ADD COLUMN audience TEXT NOT NULL DEFAULT 'everyone'",
  "ALTER TABLE stories ADD COLUMN audience TEXT NOT NULL DEFAULT 'everyone'",
  "ALTER TABLE post_comments ADD COLUMN parent_comment_id TEXT NOT NULL DEFAULT ''",
  'ALTER TABLE messages ADD COLUMN view_limit INTEGER NOT NULL DEFAULT 0',
  'ALTER TABLE messages ADD COLUMN views_used INTEGER NOT NULL DEFAULT 0',
  "ALTER TABLE reports ADD COLUMN resolution_action TEXT NOT NULL DEFAULT ''",
  "ALTER TABLE reports ADD COLUMN admin_note TEXT NOT NULL DEFAULT ''",
  'ALTER TABLE reports ADD COLUMN reviewed_at INTEGER',
]) {
  try {
    db.exec(alterSql);
  } catch {
    // Column already exists
  }
}

try {
  db.exec(`
    CREATE UNIQUE INDEX IF NOT EXISTS idx_users_phone_hash
      ON users(phone_hash) WHERE phone_hash IS NOT NULL;
    CREATE TABLE IF NOT EXISTS sms_settings (
      id TEXT PRIMARY KEY,
      twilio_account_sid TEXT NOT NULL DEFAULT '',
      twilio_auth_token_enc TEXT NOT NULL DEFAULT '',
      twilio_from_number TEXT NOT NULL DEFAULT '',
      fast2sms_api_key_enc TEXT NOT NULL DEFAULT '',
      fast2sms_route TEXT NOT NULL DEFAULT 'otp',
      fast2sms_sender_id TEXT NOT NULL DEFAULT '',
      fast2sms_dlt_message_id TEXT NOT NULL DEFAULT '',
      msg91_auth_key_enc TEXT NOT NULL DEFAULT '',
      msg91_template_id TEXT NOT NULL DEFAULT '',
      twofactor_api_key_enc TEXT NOT NULL DEFAULT '',
      webhook_url TEXT NOT NULL DEFAULT '',
      webhook_secret_enc TEXT NOT NULL DEFAULT '',
      updated_at INTEGER NOT NULL DEFAULT 0
    );
    CREATE TABLE IF NOT EXISTS group_e2ee_keys (
      group_id TEXT NOT NULL,
      user_id TEXT NOT NULL,
      sender_user_id TEXT NOT NULL,
      wrapped_key TEXT NOT NULL,
      key_version INTEGER NOT NULL DEFAULT 1,
      updated_at INTEGER NOT NULL,
      PRIMARY KEY (group_id, user_id, key_version),
      FOREIGN KEY (group_id) REFERENCES groups(id) ON DELETE CASCADE,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );
    CREATE TABLE IF NOT EXISTS saved_posts (
      user_id TEXT NOT NULL,
      post_id TEXT NOT NULL,
      collection_name TEXT NOT NULL DEFAULT 'All Posts',
      created_at INTEGER NOT NULL,
      PRIMARY KEY (user_id, post_id),
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
      FOREIGN KEY (post_id) REFERENCES posts(id) ON DELETE CASCADE
    );
    CREATE INDEX IF NOT EXISTS idx_saved_posts_user ON saved_posts(user_id, created_at DESC);
    CREATE TABLE IF NOT EXISTS comment_likes (
      comment_id TEXT NOT NULL,
      user_id TEXT NOT NULL,
      created_at INTEGER NOT NULL,
      PRIMARY KEY (comment_id, user_id),
      FOREIGN KEY (comment_id) REFERENCES post_comments(id) ON DELETE CASCADE,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );
    CREATE TABLE IF NOT EXISTS user_notes (
      user_id TEXT PRIMARY KEY,
      text TEXT NOT NULL DEFAULT '',
      mood_emoji TEXT NOT NULL DEFAULT '',
      song_title TEXT NOT NULL DEFAULT '',
      expires_at INTEGER NOT NULL,
      created_at INTEGER NOT NULL,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );
    CREATE TABLE IF NOT EXISTS close_friends (
      owner_id TEXT NOT NULL,
      friend_id TEXT NOT NULL,
      created_at INTEGER NOT NULL,
      PRIMARY KEY (owner_id, friend_id),
      FOREIGN KEY (owner_id) REFERENCES users(id) ON DELETE CASCADE,
      FOREIGN KEY (friend_id) REFERENCES users(id) ON DELETE CASCADE
    );
    CREATE TABLE IF NOT EXISTS story_highlights (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      title TEXT NOT NULL,
      cover_url TEXT NOT NULL DEFAULT '',
      cover_emoji TEXT NOT NULL DEFAULT '✨',
      created_at INTEGER NOT NULL,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );
    CREATE INDEX IF NOT EXISTS idx_highlights_user ON story_highlights(user_id, created_at DESC);
    CREATE TABLE IF NOT EXISTS story_highlight_items (
      highlight_id TEXT NOT NULL,
      story_id TEXT NOT NULL,
      added_at INTEGER NOT NULL,
      PRIMARY KEY (highlight_id, story_id),
      FOREIGN KEY (highlight_id) REFERENCES story_highlights(id) ON DELETE CASCADE
    );
    CREATE TABLE IF NOT EXISTS search_history (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      query TEXT NOT NULL,
      created_at INTEGER NOT NULL,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );
    CREATE INDEX IF NOT EXISTS idx_search_history_user ON search_history(user_id, created_at DESC);

    CREATE TABLE IF NOT EXISTS user_mood_aura (
      user_id TEXT PRIMARY KEY,
      aura_id TEXT NOT NULL,
      custom_note TEXT NOT NULL DEFAULT '',
      updated_at INTEGER NOT NULL,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );
    CREATE TABLE IF NOT EXISTS time_capsules (
      id TEXT PRIMARY KEY,
      sender_id TEXT NOT NULL,
      recipient_id TEXT NOT NULL,
      theme TEXT NOT NULL DEFAULT 'surprise',
      title TEXT NOT NULL,
      message TEXT NOT NULL,
      unlock_at INTEGER NOT NULL,
      opened_at INTEGER NOT NULL DEFAULT 0,
      created_at INTEGER NOT NULL,
      FOREIGN KEY (sender_id) REFERENCES users(id) ON DELETE CASCADE,
      FOREIGN KEY (recipient_id) REFERENCES users(id) ON DELETE CASCADE
    );
    CREATE INDEX IF NOT EXISTS idx_time_capsules_recipient ON time_capsules(recipient_id, unlock_at ASC);
    CREATE INDEX IF NOT EXISTS idx_time_capsules_sender ON time_capsules(sender_id, created_at DESC);
    CREATE TABLE IF NOT EXISTS user_streaks (
      pair_key TEXT PRIMARY KEY,
      user_a TEXT NOT NULL,
      user_b TEXT NOT NULL,
      streak_count INTEGER NOT NULL DEFAULT 1,
      last_spark_date TEXT NOT NULL,
      last_spark_by TEXT NOT NULL,
      updated_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS safe_checkins (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      status TEXT NOT NULL,
      note TEXT NOT NULL DEFAULT '',
      expires_at INTEGER NOT NULL DEFAULT 0,
      resolved_at INTEGER NOT NULL DEFAULT 0,
      created_at INTEGER NOT NULL,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );
    CREATE INDEX IF NOT EXISTS idx_safe_checkins_user ON safe_checkins(user_id, created_at DESC);
    CREATE TABLE IF NOT EXISTS story_polls (
      story_id TEXT PRIMARY KEY,
      creator_id TEXT NOT NULL,
      question TEXT NOT NULL,
      option_a TEXT NOT NULL,
      option_b TEXT NOT NULL,
      created_at INTEGER NOT NULL,
      FOREIGN KEY (story_id) REFERENCES stories(id) ON DELETE CASCADE
    );
    CREATE TABLE IF NOT EXISTS story_poll_votes (
      story_id TEXT NOT NULL,
      user_id TEXT NOT NULL,
      choice TEXT NOT NULL,
      created_at INTEGER NOT NULL,
      PRIMARY KEY (story_id, user_id),
      FOREIGN KEY (story_id) REFERENCES story_polls(story_id) ON DELETE CASCADE
    );
    CREATE TABLE IF NOT EXISTS user_wellbeing (
      user_id TEXT PRIMARY KEY,
      quiet_mode_enabled INTEGER NOT NULL DEFAULT 0,
      quiet_start_hour INTEGER NOT NULL DEFAULT 22,
      quiet_end_hour INTEGER NOT NULL DEFAULT 7,
      daily_limit_minutes INTEGER NOT NULL DEFAULT 60,
      updated_at INTEGER NOT NULL,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );
  `);
} catch {
  // Ignore if already created
}

for (const alterSql of [
  "ALTER TABLE sms_settings ADD COLUMN fast2sms_route TEXT NOT NULL DEFAULT 'otp'",
  "ALTER TABLE sms_settings ADD COLUMN fast2sms_sender_id TEXT NOT NULL DEFAULT ''",
  "ALTER TABLE sms_settings ADD COLUMN fast2sms_dlt_message_id TEXT NOT NULL DEFAULT ''",
]) {
  try {
    db.exec(alterSql);
  } catch {
    // Column already exists
  }
}

export function resolveMentionTagsFromDb(
  rawIds: unknown,
  captionText: string,
  actorUserId: string
): Array<{ id: string; username: string; displayName: string; avatarUrl: string; isPremium: boolean }> {
  const handles = new Set<string>();
  const handleRegex = /(?:^|[\s(])@([a-zA-Z0-9._]{3,24})\b/g;
  let m: RegExpExecArray | null;
  while ((m = handleRegex.exec(captionText || '')) !== null) {
    const clean = m[1].toLowerCase().replace(/\.+$/, '');
    if (clean.length >= 3) handles.add(clean);
    if (handles.size >= 10) break;
  }

  const ids = Array.isArray(rawIds)
    ? Array.from(
        new Set(
          rawIds
            .filter((x): x is string => typeof x === 'string' && x.trim().length > 0 && x.trim().length <= 80)
            .map((x) => x.trim())
        )
      ).slice(0, 10)
    : [];

  if (ids.length === 0 && handles.size === 0) return [];

  const now = Date.now();
  const seen = new Set<string>();
  const resolved: Array<{ id: string; username: string; displayName: string; avatarUrl: string; isPremium: boolean }> = [];

  const addCandidate = (row: {
    id: string;
    username: string;
    display_name: string;
    avatar_url: string;
    is_premium: number;
    premium_expires_at: number | null;
  } | undefined) => {
    if (!row || seen.has(row.id)) return;
    const blocked = db
      .prepare('SELECT 1 FROM blocks WHERE (blocker_id = ? AND blocked_id = ?) OR (blocker_id = ? AND blocked_id = ?)')
      .get(actorUserId, row.id, row.id, actorUserId);
    if (blocked) return;
    seen.add(row.id);
    resolved.push({
      id: row.id,
      username: row.username,
      displayName: row.display_name,
      avatarUrl: row.avatar_url || '',
      isPremium: Boolean(row.is_premium && (!row.premium_expires_at || row.premium_expires_at > now)),
    });
  };

  for (const id of ids) {
    if (resolved.length >= 10) break;
    const row = db
      .prepare("SELECT id, username, display_name, avatar_url, is_premium, premium_expires_at FROM users WHERE id = ? AND status = 'active'")
      .get(id) as
      | { id: string; username: string; display_name: string; avatar_url: string; is_premium: number; premium_expires_at: number | null }
      | undefined;
    addCandidate(row);
  }

  for (const username of handles) {
    if (resolved.length >= 10) break;
    const row = db
      .prepare("SELECT id, username, display_name, avatar_url, is_premium, premium_expires_at FROM users WHERE lower(username) = ? AND status = 'active'")
      .get(username) as
      | { id: string; username: string; display_name: string; avatar_url: string; is_premium: number; premium_expires_at: number | null }
      | undefined;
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
  const defaultPlans: Array<[string, string, string, number, number, string, number]> = [
    ['weekly', 'Weekly', 'Starter', 7, 19, '', 1],
    ['monthly', 'Monthly', 'Popular', 30, 49, 'POPULAR', 2],
    ['quarterly', '3 Months', 'Best Value', 90, 129, '', 3],
    ['half_yearly', '6 Months', 'Smart Choice', 180, 229, '', 4],
    ['yearly', 'Yearly', 'Best Deal', 365, 399, 'BEST DEAL', 5],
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
    emoji TEXT NOT NULL DEFAULT '💬',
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
  db.exec('UPDATE users SET chat_call_unlocked = 1 WHERE chat_call_unlocked = 0;');
  db.exec("ALTER TABLE groups ADD COLUMN invite_code TEXT NOT NULL DEFAULT ''");
} catch {
  // Ignore
}
for (const groupAlter of [
  'ALTER TABLE group_members ADD COLUMN mute_calls INTEGER NOT NULL DEFAULT 0',
  'ALTER TABLE group_members ADD COLUMN mute_messages INTEGER NOT NULL DEFAULT 0',
  'ALTER TABLE group_members ADD COLUMN mute_mentions INTEGER NOT NULL DEFAULT 0',
  'ALTER TABLE group_members ADD COLUMN dnd_enabled INTEGER NOT NULL DEFAULT 0',
]) {
  try {
    db.exec(groupAlter);
  } catch {
    // Column already exists
  }
}
try {
  db.exec(
    `UPDATE group_members
     SET role = 'owner'
     WHERE EXISTS (
       SELECT 1 FROM groups g
       WHERE g.id = group_members.group_id AND g.created_by = group_members.user_id
     ) AND role != 'owner'`
  );
  const missingInvites = db
    .prepare("SELECT id FROM groups WHERE invite_code IS NULL OR trim(invite_code) = ''")
    .all() as Array<{ id: string }>;
  for (const row of missingInvites) {
    const code = `vt${crypto.randomBytes(6).toString('hex')}`;
    db.prepare('UPDATE groups SET invite_code = ? WHERE id = ?').run(code, row.id);
  }
} catch {
  // Ignore backfill failures
}

{
  const defaultUpiId = (process.env.MANUAL_UPI_ID || 'sudip0007@ptyes').trim();
  const defaultPayeeName = (process.env.MANUAL_PAYEE_NAME || 'Sudip Dutta').trim();
  const legacyFullQrUrl = '/assets/aistudio/Screenshot_2026-11-12-01-02-45-38_49b96b5fbae0d12a18edc4a3afe0dfd9_2edad78a.jpg';
  const legacySquareQrUrl = '/assets/aistudio/paytm_qr_square.jpg';
  const cleanFullQrUrl = '/assets/payments/paytm_qr_full.jpg';
  const defaultQrUrl = '/assets/payments/paytm_qr_square.jpg';
  const defaultInstructions =
    'Scan this Paytm QR code (or pay to sudip0007@ptyes), enter the exact plan amount, and submit your UTR number + optional screenshot for Owner bank verification.';

  const existingSetting = db
    .prepare("SELECT id, upi_id, qr_image_url FROM payment_settings WHERE id = 'default'")
    .get() as { id: string; upi_id: string; qr_image_url: string } | undefined;
  if (!existingSetting) {
    db.prepare(
      'INSERT INTO payment_settings (id, upi_id, payee_name, qr_image_url, instructions, updated_at) VALUES (?, ?, ?, ?, ?, ?)'
    ).run('default', defaultUpiId, defaultPayeeName, defaultQrUrl, defaultInstructions, Date.now());
  } else if (
    !existingSetting.qr_image_url ||
    existingSetting.qr_image_url === '/owner-upi-qr.png' ||
    existingSetting.qr_image_url === legacyFullQrUrl ||
    existingSetting.qr_image_url === legacySquareQrUrl
  ) {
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
    android_package_name TEXT NOT NULL DEFAULT 'com.VibeTribeOfficial.app',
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
  'ALTER TABLE email_settings ADD COLUMN smtp_port INTEGER NOT NULL DEFAULT 465;',
  "ALTER TABLE email_settings ADD COLUMN smtp_user TEXT NOT NULL DEFAULT '';",
  "ALTER TABLE email_settings ADD COLUMN smtp_pass_enc TEXT NOT NULL DEFAULT '';",
  "ALTER TABLE email_settings ADD COLUMN resend_from TEXT NOT NULL DEFAULT '';",
  "ALTER TABLE email_settings ADD COLUMN brevo_api_key_enc TEXT NOT NULL DEFAULT '';",
  "ALTER TABLE email_settings ADD COLUMN brevo_sender_email TEXT NOT NULL DEFAULT '';",
  "ALTER TABLE email_settings ADD COLUMN webhook_url TEXT NOT NULL DEFAULT '';",
  "ALTER TABLE email_settings ADD COLUMN webhook_secret_enc TEXT NOT NULL DEFAULT '';",
  "ALTER TABLE server_settings ADD COLUMN apk_download_url TEXT NOT NULL DEFAULT '';",
]) {
  try {
    db.exec(alterSql);
  } catch {
    // Column already exists
  }
}

export interface ServerDeploymentConfig {
  customDomain: string;
  publicUrl: string;
  androidPackageName: string;
  androidSha256: string;
  apkDownloadUrl: string;
  updatedAt: number;
}

export function getServerDeploymentConfig(): ServerDeploymentConfig {
  const row = db
    .prepare("SELECT * FROM server_settings WHERE id = 'default'")
    .get() as
    | {
        custom_domain?: string;
        public_url?: string;
        android_package_name?: string;
        android_sha256?: string;
        apk_download_url?: string;
        updated_at?: number;
      }
    | undefined;

  const envUrl =
    process.env.PUBLIC_URL && process.env.PUBLIC_URL !== 'MY_APP_URL'
      ? process.env.PUBLIC_URL
      : process.env.APP_URL && process.env.APP_URL !== 'MY_APP_URL'
        ? process.env.APP_URL
        : process.env.RENDER_EXTERNAL_URL || process.env.ZEABUR_WEB_URL || '';

  return {
    customDomain: (row?.custom_domain || process.env.CUSTOM_DOMAIN || '').trim(),
    publicUrl: (row?.public_url || envUrl || '').trim(),
    androidPackageName: (
      row?.android_package_name && row.android_package_name !== 'com.vibetribe.app'
        ? row.android_package_name
        : process.env.ANDROID_PACKAGE_NAME || 'com.VibeTribeOfficial.app'
    ).trim(),
    androidSha256: (row?.android_sha256 || process.env.ANDROID_SHA256_FINGERPRINTS || '').trim(),
    apkDownloadUrl: (row?.apk_download_url || process.env.APK_DOWNLOAD_URL || '').trim(),
    updatedAt: Number(row?.updated_at || 0),
  };
}

{
  const existingSupport = db
    .prepare("SELECT id FROM support_settings WHERE id = 'default'")
    .get() as { id: string } | undefined;
  if (!existingSupport) {
    db.prepare(
      'INSERT INTO support_settings (id, whatsapp_url, instagram_url, telegram_url, support_email, support_note, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)'
    ).run(
      'default',
      '',
      '',
      '',
      process.env.OWNER_EMAIL || 'gtsudip937@gmail.com',
      'Need help with your account, stories, or payment verification? Contact support on WhatsApp, Instagram, Telegram, or Email.',
      Date.now()
    );
  }
}

export function seedInitialData() {
  const existingCount = db.prepare('SELECT COUNT(*) as c FROM users').get() as { c: number };
  if (existingCount.c > 0) return;

  const now = Date.now();
  const oneDay = 24 * 60 * 60 * 1000;

  const insertUser = db.prepare(`
    INSERT INTO users (
      id, username, display_name, phone_e164, email, role, bio, interests_json,
      avatar_url, cover_url, profile_frame, profile_theme, name_font, name_effect,
      vip_badge, is_premium, chat_call_unlocked, online_visible, profile_privacy,
      allow_media_save, status, last_active_at, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  const ownerEmail = process.env.OWNER_EMAIL || 'gtsudip937@gmail.com';

  insertUser.run(
    'user_owner_sudip',
    'sudip_official',
    'Sudip',
    process.env.OWNER_PHONE || '+919000000001',
    ownerEmail,
    'owner',
    'Founder & Architect of VIBE TRIBE. Building spaces where your world and your people connect.',
    JSON.stringify(['Product Design', 'Photography', 'Music', 'Travel']),
    '/src/assets/images/vibe_avatar_aarav_1796239142060.jpg',
    '/src/assets/images/vibe_hero_community_1796239141284.jpg',
    'violet-aura',
    'royal-indigo',
    'outfit',
    'subtle-glow',
    'Founder',
    1,
    1,
    1,
    'public',
    1,
    'active',
    now,
    now - 30 * oneDay
  );

  insertUser.run(
    'user_ananya',
    'ananya.sen',
    'Ananya Sen',
    '+919830011223',
    'ananya@vibetribe.app',
    'user',
    'Visual designer in Kolkata & Bengaluru. Golden hour portraits, chai, and analog cinema.',
    JSON.stringify(['Visual Design', 'Analog Film', 'Indie Music', 'Cafes']),
    '/src/assets/images/vibe_avatar_ananya_1796239142699.jpg',
    '/src/assets/images/vibe_post_studio_1796239142815.jpg',
    'diamond-ring',
    'midnight-violet',
    'playfair',
    'none',
    'VIP',
    1,
    1,
    1,
    'public',
    1,
    'active',
    now - 2 * 60 * 1000,
    now - 20 * oneDay
  );

  insertUser.run(
    'user_kabir',
    'kabir_frames',
    'Kabir Kapoor',
    '+919820044556',
    'kabir@vibetribe.app',
    'user',
    '35mm street photographer chasing twilight skylines across Mumbai and Delhi.',
    JSON.stringify(['Photography', 'Architecture', 'Travel', 'Cinema']),
    '/src/assets/images/vibe_avatar_kabir_1796239143498.jpg',
    '/src/assets/images/vibe_post_skyline_1796239143206.jpg',
    'chrome-edge',
    'deep-navy',
    'outfit',
    'none',
    '',
    0,
    1,
    1,
    'public',
    1,
    'active',
    now - 5 * 60 * 1000,
    now - 18 * oneDay
  );

  insertUser.run(
    'user_aarav',
    'aarav.mehta',
    'Aarav Mehta',
    '+919811122334',
    'aarav@vibetribe.app',
    'user',
    'Creative director & rooftop music curator. Always up for weekend photo walks.',
    JSON.stringify(['Music', 'Startups', 'Photography', 'Coffee']),
    '/src/assets/images/vibe_avatar_aarav_1796239142060.jpg',
    '/src/assets/images/vibe_hero_community_1796239141284.jpg',
    'none',
    'midnight-violet',
    'jakarta',
    'none',
    '',
    0,
    1,
    1,
    'public',
    1,
    'active',
    now - 12 * 60 * 1000,
    now - 15 * oneDay
  );

  insertUser.run(
    'user_meera',
    'meera_nair',
    'Meera Nair',
    '+919845099887',
    'meera@vibetribe.app',
    'user',
    'Illustration, matcha, and rainy evenings in Kochi.',
    JSON.stringify(['Art', 'Illustration', 'Books', 'Travel']),
    '',
    '/src/assets/images/vibe_post_studio_1796239142815.jpg',
    'none',
    'midnight-violet',
    'jakarta',
    'none',
    '',
    0,
    0,
    0,
    'public',
    1,
    'active',
    now - 3 * 60 * 60 * 1000,
    now - 10 * oneDay
  );

  insertUser.run(
    'user_rohan',
    'rohan.verma',
    'Rohan Verma',
    '+919765432109',
    'rohan@vibetribe.app',
    'user',
    'Filmmaker & colorist testing Vintage Film & Cinematic presets.',
    JSON.stringify(['Filmmaking', 'Color Grading', 'Tech', 'Gaming']),
    '',
    '/src/assets/images/vibe_post_skyline_1796239143206.jpg',
    'violet-aura',
    'deep-navy',
    'outfit',
    'none',
    'VIP',
    1,
    1,
    1,
    'public',
    1,
    'active',
    now - 25 * 60 * 1000,
    now - 7 * oneDay
  );

  const insertPost = db.prepare(`
    INSERT INTO posts (id, user_id, caption, media_url, media_type, filter_name, likes_count, comments_count, is_trending, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  insertPost.run(
    'post_1',
    'user_ananya',
    'Morning light on the studio desk before edits begin. Shot with Korean Aesthetic preset.',
    '/src/assets/images/vibe_post_studio_1796239142815.jpg',
    'image',
    'Korean Aesthetic',
    142,
    18,
    1,
    now - 2 * 60 * 60 * 1000
  );
  insertPost.run(
    'post_2',
    'user_kabir',
    'Twilight glass terrace overlooking the city pulse. Cinematic grade at 80% intensity.',
    '/src/assets/images/vibe_post_skyline_1796239143206.jpg',
    'image',
    'Cinematic',
    218,
    31,
    1,
    now - 5 * 60 * 60 * 1000
  );
  insertPost.run(
    'post_3',
    'user_aarav',
    'Weekend rooftop session with the tribe — golden hour conversations that turned into midnight plans.',
    '/src/assets/images/vibe_hero_community_1796239141284.jpg',
    'image',
    'Golden Hour',
    189,
    24,
    1,
    now - 9 * 60 * 60 * 1000
  );

  const insertStory = db.prepare(`
    INSERT INTO stories (id, user_id, media_url, media_type, caption, privacy, allowed_ids_json, allow_save, expires_at, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  insertStory.run(
    'story_1',
    'user_ananya',
    '/src/assets/images/vibe_post_studio_1796239142815.jpg',
    'image',
    'Sketchbook + iced matcha morning',
    'everyone',
    '[]',
    1,
    now + 22 * 60 * 60 * 1000,
    now - 2 * 60 * 60 * 1000
  );
  insertStory.run(
    'story_2',
    'user_kabir',
    '/src/assets/images/vibe_post_skyline_1796239143206.jpg',
    'image',
    'Blue hour from the 34th floor',
    'everyone',
    '[]',
    1,
    now + 20 * 60 * 60 * 1000,
    now - 4 * 60 * 60 * 1000
  );
  insertStory.run(
    'story_3',
    'user_aarav',
    '/src/assets/images/vibe_hero_community_1796239141284.jpg',
    'image',
    'Rooftop acoustic night',
    'everyone',
    '[]',
    1,
    now + 18 * 60 * 60 * 1000,
    now - 6 * 60 * 60 * 1000
  );

  const insertCommunity = db.prepare(`
    INSERT INTO communities (id, name, category, description, member_count, accent, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `);
  insertCommunity.run('comm_photo', '35mm & Mobile Lenses', 'Photography', 'Daily photo walks, film grading tips, and raw camera presets.', 1840, '#8B5CF6', now - 14 * oneDay);
  insertCommunity.run('comm_design', 'Creators & Visual Studio', 'Design', 'Typography, minimal interfaces, and illustration feedback.', 1290, '#EC4899', now - 12 * oneDay);
  insertCommunity.run('comm_music', 'Late Night Lo-Fi & Indie', 'Music', 'Discover independent artists, playlists, and acoustic sessions.', 2410, '#6366F1', now - 10 * oneDay);
  insertCommunity.run('comm_travel', 'City Skylines & Hidden Cafes', 'Lifestyle', 'Curated rooftop spots, coffee corners, and weekend escapes.', 1620, '#A855F7', now - 8 * oneDay);

  const insertPremium = db.prepare(`
    INSERT INTO premium_items (id, category, name, description, price_inr, preview_token, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `);
  const catalogItems = [
    ['prem_filters', 'Filters', '220+ Signature & Category Filters', 'All 15 free + 205 curated presets across 20 aesthetic, film, neon, and portrait categories.', 19, 'filter-pack'],
    ['prem_frames', 'DP Frames', 'Animated Violet & Diamond DP Frames', 'Luminous animated rings and chrome borders for your profile picture.', 19, 'violet-aura'],
    ['prem_badges', 'VIP Badges', 'Verified-Style Blue & Creator Badges', 'Distinguished badge displayed next to your name in Feed, Chats, Groups, Reels & Explore.', 19, 'vip-crown'],
    ['prem_fonts', 'Name Styles', '500+ Stylish Nicknames & Unicode Fonts', 'Editorial fonts, Hindi & gaming nickname presets, and subtle violet-rose glow name styling.', 19, 'neon-name'],
    ['prem_themes', 'Profile Themes', '30 Group & Profile Luxury Themes', 'Exclusive animated profile backdrops and 30 shared group conversation themes.', 19, 'royal-indigo'],
    ['prem_stickers', 'Stickers & Avatars', '500+ GIFs, 300+ Memes & 100+ Emojis', 'Huge library of GIFs, reaction memes, animated stickers, and 3D emojis.', 19, 'sticker-pack'],
    ['prem_ai', 'AI Photo Effects', '22 Trending Studio Effects & AI Grading', 'Vintage VHS, RGB split, Glitch, Aurora Glow, and AI smart color grading.', 19, 'ai-grade'],
  ];
  for (const [id, cat, name, desc, price, token] of catalogItems) {
    insertPremium.run(id, cat, name, desc, price, token, now);
  }

  // Follow & friendship seeds
  db.prepare('INSERT OR IGNORE INTO follows (follower_id, following_id, created_at) VALUES (?, ?, ?)').run('user_ananya', 'user_kabir', now - oneDay);
  db.prepare('INSERT OR IGNORE INTO follows (follower_id, following_id, created_at) VALUES (?, ?, ?)').run('user_kabir', 'user_ananya', now - oneDay);
  db.prepare('INSERT OR IGNORE INTO friendships (id, requester_id, addressee_id, status, created_at) VALUES (?, ?, ?, ?, ?)').run(
    crypto.randomUUID(),
    'user_ananya',
    'user_kabir',
    'accepted',
    now - 2 * oneDay
  );
}

seedInitialData();

// Ensure initial posts/reels have real readable comments & at least one starter Reel even on existing DBs
{
  const now = Date.now();
  const hasPost1 = db.prepare("SELECT id FROM posts WHERE id = 'post_1'").get();
  const hasReel = db.prepare('SELECT id FROM posts WHERE is_reel = 1 LIMIT 1').get();
  if (!hasReel) {
    const ownerExists = db.prepare("SELECT id FROM users WHERE id = 'user_kabir'").get()
      ? 'user_kabir'
      : (db.prepare('SELECT id FROM users LIMIT 1').get() as { id: string } | undefined)?.id;
    if (ownerExists) {
      db.prepare(
        `INSERT OR IGNORE INTO posts (id, user_id, caption, media_url, media_type, filter_name, likes_count, comments_count, shares_count, is_reel, is_trending, created_at)
         VALUES (?, ?, ?, ?, 'image', 'Cinematic', 96, 2, 14, 1, 1, ?)`
      ).run(
        'post_reel_starter',
        ownerExists,
        'Late evening Mumbai skyline transition · Tap Upload Reel to drop your own video or photo reel!',
        '/src/assets/images/vibe_post_skyline_1796239143206.jpg',
        now - 90 * 60 * 1000
      );
    }
  }

  const commentCount = (db.prepare('SELECT COUNT(*) as c FROM post_comments').get() as { c: number }).c;
  if (commentCount === 0 && hasPost1) {
    const seedComments: Array<[string, string, string, string, number, number]> = [
      ['cmt_seed_1', 'post_1', 'user_owner_sudip', 'Clean Korean Aesthetic tones — love this workspace vibe!', 1, now - 85 * 60 * 1000],
      ['cmt_seed_2', 'post_1', 'user_kabir', 'Warm morning window light always hits different.', 0, now - 60 * 60 * 1000],
      ['cmt_seed_3', 'post_2', 'user_ananya', 'That dusk color grade looks straight out of cinema.', 1, now - 4 * 60 * 60 * 1000],
      ['cmt_seed_4', 'post_3', 'user_rohan', 'Count me in for the next acoustic rooftop jam!', 0, now - 7 * 60 * 60 * 1000],
      ['cmt_seed_5', 'post_reel_starter', 'user_ananya', 'Smooth framing on this skyline reel!', 1, now - 40 * 60 * 1000],
      ['cmt_seed_6', 'post_reel_starter', 'user_aarav', 'Dropping my weekend travel reel next.', 0, now - 25 * 60 * 1000],
    ];
    for (const [cid, pid, uid, txt, pinned, ts] of seedComments) {
      const userOk = db.prepare('SELECT 1 FROM users WHERE id = ?').get(uid);
      const postOk = db.prepare('SELECT 1 FROM posts WHERE id = ?').get(pid);
      if (userOk && postOk) {
        db.prepare(
          'INSERT OR IGNORE INTO post_comments (id, post_id, user_id, text, is_pinned, created_at) VALUES (?, ?, ?, ?, ?, ?)'
        ).run(cid, pid, uid, txt, pinned, ts);
      }
    }
    db.exec(`
      UPDATE posts
      SET comments_count = (SELECT COUNT(*) FROM post_comments c WHERE c.post_id = posts.id)
      WHERE id IN ('post_1', 'post_2', 'post_3', 'post_reel_starter');
    `);
  }

  // Ensure initial seeded premium accounts have active subscription windows
  const subCount = (db.prepare('SELECT COUNT(*) as c FROM user_subscriptions').get() as { c: number }).c;
  if (subCount === 0) {
    const premUsers = db
      .prepare("SELECT id, role FROM users WHERE is_premium = 1")
      .all() as Array<{ id: string; role: string }>;
    for (const pu of premUsers) {
      const planId = pu.role === 'owner' ? 'yearly' : 'monthly';
      const planName = pu.role === 'owner' ? 'Yearly' : 'Monthly';
      const priceInr = pu.role === 'owner' ? 399 : 49;
      const days = pu.role === 'owner' ? 365 : 30;
      const exp = now + days * 24 * 60 * 60 * 1000;
      db.prepare(
        'UPDATE users SET premium_plan_id = ?, premium_started_at = ?, premium_expires_at = ? WHERE id = ?'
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
        'verified_seed',
        now,
        now
      );
    }
  }

  // Ensure starter community groups exist
  const grpCount = (db.prepare('SELECT COUNT(*) as c FROM groups').get() as { c: number }).c;
  if (grpCount === 0) {
    const ownerRow = db.prepare("SELECT id FROM users WHERE role = 'owner' LIMIT 1").get() as { id: string } | undefined;
    const anyUser = (db.prepare('SELECT id FROM users ORDER BY created_at ASC LIMIT 1').get() as { id: string } | undefined)?.id;
    const creator = ownerRow?.id || anyUser;
    if (creator) {
      db.prepare(
        `INSERT OR IGNORE INTO groups (id, name, description, theme_id, bg_color, emoji, announcement, created_by, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).run(
        'grp_vibe_lounge',
        'VIBE TRIBE Lounge',
        'Official tribe hangout · drop GIFs, memes, songs & daily moments.',
        'neon-purple',
        '#1E1038',
        '💜',
        'Welcome to VIBE TRIBE Lounge! Tap Theme Studio to preview 30+ group themes.',
        creator,
        now - 3600 * 1000,
        now - 3600 * 1000
      );
      db.prepare(
        `INSERT OR IGNORE INTO groups (id, name, description, theme_id, bg_color, emoji, announcement, created_by, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).run(
        'grp_creators_club',
        'Creators & Photography Club',
        'Reels edits, 35mm film filters, templates & creative collaborations.',
        'creator-edition',
        '#1A0F2E',
        '🎬',
        'Share your latest edits with 220+ Studio Filters & 22 Trending Effects!',
        creator,
        now - 1800 * 1000,
        now - 1800 * 1000
      );
      const usersToJoin = db.prepare('SELECT id, role FROM users LIMIT 6').all() as Array<{ id: string; role: string }>;
      for (const u of usersToJoin) {
        const memberRole = u.id === creator ? 'admin' : 'member';
        db.prepare('INSERT OR IGNORE INTO group_members (group_id, user_id, role, joined_at) VALUES (?, ?, ?, ?)').run(
          'grp_vibe_lounge',
          u.id,
          memberRole,
          now
        );
        db.prepare('INSERT OR IGNORE INTO group_members (group_id, user_id, role, joined_at) VALUES (?, ?, ?, ?)').run(
          'grp_creators_club',
          u.id,
          memberRole,
          now
        );
      }
      db.prepare(
        'INSERT OR IGNORE INTO group_messages (id, group_id, sender_id, text, created_at) VALUES (?, ?, ?, ?, ?)'
      ).run(
        'gmsg_seed_1',
        'grp_vibe_lounge',
        creator,
        'Welcome to the new VIBE TRIBE Group Chat! Try out GIFs, Memes, 3D Emojis, and 30+ live themes.',
        now - 1200 * 1000
      );
    }
  }
}

if (initialPersistenceStatus.mode === 'postgresql-cloud' && initialPersistenceStatus.connected && !initialPersistenceStatus.lastRestoredAt) {
  triggerRemoteDbSync(1200);
}
