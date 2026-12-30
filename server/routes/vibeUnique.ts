import { Router } from 'express';
import crypto from 'node:crypto';
import { db, triggerRemoteDbSync } from '../db.ts';
import { createNotification } from '../ws.ts';
import { optionalAuth, requireAuth, sanitizeUserPublic, type AuthedRequest, type AuthUser } from '../authUtils.ts';
import {
  QUIET_MODE_LIMIT_OPTIONS,
  computePollPercentages,
  computeVibeMatchPercent,
  getMoodAuraPreset,
  getNextStreakState,
  getUtcDayKey,
  isCapsuleUnlocked,
  isValidMoodAura,
  makeStreakPairKey,
  validateCapsuleInput,
  validateSafeCheckinInput,
  validateStoryPollInput,
} from '../../src/lib/vibeUniqueFeatures.ts';

export const vibeUniqueRouter = Router();

// --- 1. Live Mood Aura ---

vibeUniqueRouter.get('/aura/:userId', optionalAuth, (req: AuthedRequest, res) => {
  const userId = String(req.params.userId || '').trim();
  const row = db
    .prepare('SELECT user_id, aura_id, custom_note, updated_at FROM user_mood_aura WHERE user_id = ?')
    .get(userId) as { user_id: string; aura_id: string; custom_note: string; updated_at: number } | undefined;
  if (!row) {
    res.json({ aura: null });
    return;
  }
  const preset = getMoodAuraPreset(row.aura_id);
  res.json({
    aura: preset
      ? {
          userId: row.user_id,
          auraId: row.aura_id,
          label: preset.label,
          emoji: preset.emoji,
          tagline: row.custom_note || preset.tagline,
          customNote: row.custom_note,
          ringGradient: preset.ringGradient,
          glowClass: preset.glowClass,
          updatedAt: row.updated_at,
        }
      : null,
  });
});

vibeUniqueRouter.get('/auras', requireAuth, (req: AuthedRequest, res) => {
  const userId = req.user!.id;
  const rows = db
    .prepare(
      `SELECT m.user_id, m.aura_id, m.custom_note, m.updated_at,
              u.username, u.display_name, u.avatar_url
       FROM user_mood_aura m
       JOIN users u ON u.id = m.user_id
       WHERE u.status = 'active'
         AND (
           m.user_id = ?
           OR m.user_id IN (SELECT following_id FROM follows WHERE follower_id = ?)
           OR m.user_id IN (SELECT follower_id FROM follows WHERE following_id = ?)
         )
       ORDER BY m.updated_at DESC
       LIMIT 30`
    )
    .all(userId, userId, userId) as Array<{
    user_id: string;
    aura_id: string;
    custom_note: string;
    updated_at: number;
    username: string;
    display_name: string;
    avatar_url: string;
  }>;

  res.json({
    auras: rows
      .map((r) => {
        const preset = getMoodAuraPreset(r.aura_id);
        if (!preset) return null;
        return {
          userId: r.user_id,
          auraId: r.aura_id,
          label: preset.label,
          emoji: preset.emoji,
          tagline: r.custom_note || preset.tagline,
          customNote: r.custom_note,
          ringGradient: preset.ringGradient,
          glowClass: preset.glowClass,
          updatedAt: r.updated_at,
          user: {
            id: r.user_id,
            username: r.username,
            displayName: r.display_name,
            avatarUrl: r.avatar_url,
          },
        };
      })
      .filter(Boolean),
  });
});

vibeUniqueRouter.put('/aura', requireAuth, (req: AuthedRequest, res) => {
  const userId = req.user!.id;
  const { auraId, customNote } = (req.body || {}) as { auraId?: string; customNote?: string };
  if (!isValidMoodAura(auraId)) {
    res.status(400).json({ error: 'Choose a valid mood aura.' });
    return;
  }
  const cleanNote = typeof customNote === 'string' ? customNote.trim().slice(0, 60) : '';
  const now = Date.now();
  db.prepare(
    `INSERT OR REPLACE INTO user_mood_aura (user_id, aura_id, custom_note, updated_at)
     VALUES (?, ?, ?, ?)`
  ).run(userId, auraId, cleanNote, now);
  triggerRemoteDbSync(4000);
  const preset = getMoodAuraPreset(auraId)!;
  res.json({
    aura: {
      userId,
      auraId,
      label: preset.label,
      emoji: preset.emoji,
      tagline: cleanNote || preset.tagline,
      customNote: cleanNote,
      ringGradient: preset.ringGradient,
      glowClass: preset.glowClass,
      updatedAt: now,
    },
  });
});

vibeUniqueRouter.delete('/aura', requireAuth, (req: AuthedRequest, res) => {
  db.prepare('DELETE FROM user_mood_aura WHERE user_id = ?').run(req.user!.id);
  triggerRemoteDbSync(4000);
  res.json({ ok: true });
});

// --- 2. Secret Time-Capsule Messages ---

vibeUniqueRouter.get('/capsules', requireAuth, (req: AuthedRequest, res) => {
  const userId = req.user!.id;
  const now = Date.now();
  const rows = db
    .prepare(
      `SELECT tc.*,
              s.username AS sender_username, s.display_name AS sender_name, s.avatar_url AS sender_avatar,
              r.username AS recipient_username, r.display_name AS recipient_name, r.avatar_url AS recipient_avatar
       FROM time_capsules tc
       JOIN users s ON s.id = tc.sender_id
       JOIN users r ON r.id = tc.recipient_id
       WHERE tc.recipient_id = ? OR tc.sender_id = ?
       ORDER BY tc.unlock_at ASC
       LIMIT 80`
    )
    .all(userId, userId) as Array<Record<string, unknown>>;

  const capsules = rows.map((row) => {
    const unlockAt = Number(row.unlock_at || 0);
    const unlocked = isCapsuleUnlocked(unlockAt, now);
    const isSender = row.sender_id === userId;
    const isRecipient = row.recipient_id === userId;
    // Cryptographic-style server gate: recipients CANNOT read locked capsule content before unlock_at
    const canReadMessage = unlocked || isSender;
    return {
      id: row.id,
      theme: row.theme,
      title: row.title,
      message: canReadMessage ? row.message : null,
      unlockAt,
      unlocked,
      openedAt: Number(row.opened_at || 0),
      createdAt: Number(row.created_at || 0),
      isSender,
      isRecipient,
      sender: {
        id: row.sender_id,
        username: row.sender_username,
        displayName: row.sender_name,
        avatarUrl: row.sender_avatar,
      },
      recipient: {
        id: row.recipient_id,
        username: row.recipient_username,
        displayName: row.recipient_name,
        avatarUrl: row.recipient_avatar,
      },
    };
  });

  res.json({ capsules });
});

vibeUniqueRouter.post('/capsules', requireAuth, (req: AuthedRequest, res) => {
  const senderId = req.user!.id;
  const body = (req.body || {}) as {
    recipientId?: string;
    recipientUsername?: string;
    title?: string;
    message?: string;
    unlockAt?: number;
    theme?: string;
  };
  const check = validateCapsuleInput(body);
  if (!check.valid) {
    res.status(400).json({ error: check.error || 'Invalid time capsule.' });
    return;
  }

  let recipientId = senderId;
  if (typeof body.recipientId === 'string' && body.recipientId.trim()) {
    recipientId = body.recipientId.trim();
  } else if (typeof body.recipientUsername === 'string' && body.recipientUsername.trim()) {
    const cleanHandle = body.recipientUsername.trim().replace(/^@+/, '').toLowerCase();
    const target = db
      .prepare("SELECT id FROM users WHERE lower(username) = ? AND status = 'active'")
      .get(cleanHandle) as { id: string } | undefined;
    if (!target) {
      res.status(404).json({ error: `User @${cleanHandle} not found.` });
      return;
    }
    recipientId = target.id;
  }

  const recipientRow = db.prepare("SELECT id FROM users WHERE id = ? AND status = 'active'").get(recipientId);
  if (!recipientRow) {
    res.status(404).json({ error: 'Recipient not found.' });
    return;
  }

  const id = `cap_${crypto.randomUUID()}`;
  const now = Date.now();
  db.prepare(
    `INSERT INTO time_capsules (id, sender_id, recipient_id, theme, title, message, unlock_at, opened_at, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, 0, ?)`
  ).run(id, senderId, recipientId, check.theme, check.title, check.message, check.unlockAt, now);

  if (recipientId !== senderId) {
    createNotification(
      recipientId,
      senderId,
      'time_capsule',
      'Secret Time Capsule received!',
      `@${req.user!.username} sealed "${check.title}" for you — unlocks later.`,
      { capsuleId: id, unlockAt: check.unlockAt }
    );
  }
  triggerRemoteDbSync(4000);
  res.status(201).json({
    capsule: { id, theme: check.theme, title: check.title, unlockAt: check.unlockAt, unlocked: false, createdAt: now },
  });
});

vibeUniqueRouter.post('/capsules/:id/open', requireAuth, (req: AuthedRequest, res) => {
  const id = String(req.params.id || '').trim();
  const row = db
    .prepare('SELECT id, sender_id, recipient_id, title, message, unlock_at, opened_at FROM time_capsules WHERE id = ?')
    .get(id) as
    | { id: string; sender_id: string; recipient_id: string; title: string; message: string; unlock_at: number; opened_at: number }
    | undefined;
  if (!row) {
    res.status(404).json({ error: 'Capsule not found.' });
    return;
  }
  if (row.recipient_id !== req.user!.id && row.sender_id !== req.user!.id) {
    res.status(403).json({ error: 'Not authorized to open this capsule.' });
    return;
  }
  if (!isCapsuleUnlocked(row.unlock_at) && row.sender_id !== req.user!.id) {
    res.status(403).json({ error: 'This time capsule is still sealed!' });
    return;
  }
  const openedAt = row.opened_at || Date.now();
  if (!row.opened_at && row.recipient_id === req.user!.id && isCapsuleUnlocked(row.unlock_at)) {
    db.prepare('UPDATE time_capsules SET opened_at = ? WHERE id = ?').run(openedAt, id);
  }
  res.json({ ok: true, id: row.id, title: row.title, message: row.message, openedAt });
});

vibeUniqueRouter.delete('/capsules/:id', requireAuth, (req: AuthedRequest, res) => {
  const id = String(req.params.id || '').trim();
  const row = db.prepare('SELECT id, sender_id, recipient_id FROM time_capsules WHERE id = ?').get(id) as
    | { id: string; sender_id: string; recipient_id: string }
    | undefined;
  if (!row) {
    res.status(404).json({ error: 'Capsule not found.' });
    return;
  }
  if (row.sender_id !== req.user!.id && row.recipient_id !== req.user!.id) {
    res.status(403).json({ error: 'Not authorized.' });
    return;
  }
  db.prepare('DELETE FROM time_capsules WHERE id = ?').run(id);
  res.json({ ok: true });
});

// --- 3. Tribe Vibe Match % & Daily Spark Streak ---

vibeUniqueRouter.get('/match/:targetUserId', requireAuth, (req: AuthedRequest, res) => {
  const meId = req.user!.id;
  const targetId = String(req.params.targetUserId || '').trim();
  if (!targetId || targetId === meId) {
    res.json({ percent: 100, label: 'You', streakCount: 0, alreadySparkedToday: false });
    return;
  }
  const me = db.prepare('SELECT interests_json FROM users WHERE id = ?').get(meId) as { interests_json?: string } | undefined;
  const target = db.prepare('SELECT interests_json FROM users WHERE id = ?').get(targetId) as
    | { interests_json?: string }
    | undefined;
  if (!target) {
    res.status(404).json({ error: 'User not found.' });
    return;
  }
  const parseList = (raw?: string) => {
    try {
      const arr = JSON.parse(raw || '[]');
      return Array.isArray(arr) ? arr.map((x) => String(x).toLowerCase()) : [];
    } catch {
      return [];
    }
  };
  const myInterests = new Set(parseList(me?.interests_json));
  const sharedInterests = parseList(target.interests_json).filter((x) => myInterests.has(x)).length;

  const f1 = Boolean(db.prepare('SELECT 1 FROM follows WHERE follower_id = ? AND following_id = ?').get(meId, targetId));
  const f2 = Boolean(db.prepare('SELECT 1 FROM follows WHERE follower_id = ? AND following_id = ?').get(targetId, meId));

  const a1 = db.prepare('SELECT aura_id FROM user_mood_aura WHERE user_id = ?').get(meId) as { aura_id: string } | undefined;
  const a2 = db.prepare('SELECT aura_id FROM user_mood_aura WHERE user_id = ?').get(targetId) as { aura_id: string } | undefined;

  const pairKey = makeStreakPairKey(meId, targetId);
  const streak = db
    .prepare('SELECT streak_count, last_spark_date FROM user_streaks WHERE pair_key = ?')
    .get(pairKey) as { streak_count: number; last_spark_date: string } | undefined;

  const likesCount = Number(
    (
      db
        .prepare(
          `SELECT COUNT(*) AS c FROM post_likes pl
           JOIN posts p ON p.id = pl.post_id
           WHERE (pl.user_id = ? AND p.user_id = ?) OR (pl.user_id = ? AND p.user_id = ?)`
        )
        .get(meId, targetId, targetId, meId) as { c: number }
    ).c || 0
  );

  const todayKey = getUtcDayKey();
  const match = computeVibeMatchPercent({
    sharedInterests,
    mutualFollow: f1 && f2,
    streakDays: Number(streak?.streak_count || 0),
    sameAura: Boolean(a1 && a2 && a1.aura_id === a2.aura_id),
    interactionsCount: likesCount,
  });

  res.json({
    percent: match.percent,
    label: match.label,
    streakCount: Number(streak?.streak_count || 0),
    alreadySparkedToday: streak?.last_spark_date === todayKey,
    mutualFollow: f1 && f2,
  });
});

vibeUniqueRouter.post('/streak/:targetUserId', requireAuth, (req: AuthedRequest, res) => {
  const meId = req.user!.id;
  const targetId = String(req.params.targetUserId || '').trim();
  if (!targetId || targetId === meId) {
    res.status(400).json({ error: 'Choose another friend to send a daily spark.' });
    return;
  }
  const target = db.prepare("SELECT id FROM users WHERE id = ? AND status = 'active'").get(targetId);
  if (!target) {
    res.status(404).json({ error: 'User not found.' });
    return;
  }

  const pairKey = makeStreakPairKey(meId, targetId);
  const [userA, userB] = [meId, targetId].sort();
  const todayKey = getUtcDayKey();
  const yesterdayKey = getUtcDayKey(Date.now() - 86_400_000);
  const existing = db
    .prepare('SELECT streak_count, last_spark_date FROM user_streaks WHERE pair_key = ?')
    .get(pairKey) as { streak_count: number; last_spark_date: string } | undefined;

  const next = getNextStreakState({
    currentCount: Number(existing?.streak_count || 0),
    lastSparkDate: existing?.last_spark_date || '',
    todayKey,
    yesterdayKey,
  });

  if (!next.alreadySparkedToday) {
    db.prepare(
      `INSERT OR REPLACE INTO user_streaks (pair_key, user_a, user_b, streak_count, last_spark_date, last_spark_by, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`
    ).run(pairKey, userA, userB, next.count, todayKey, meId, Date.now());
    createNotification(
      targetId,
      meId,
      'daily_spark',
      `🔥 ${next.count}-day Tribe Streak!`,
      `@${req.user!.username} sent you a Daily Spark.`,
      { streakCount: next.count }
    );
    triggerRemoteDbSync(4000);
  }

  res.json({ streakCount: next.count, alreadySparkedToday: next.alreadySparkedToday });
});

// --- 4. Safe-Circle Check-In (Close Friends Only — ZERO phone numbers leaked!) ---

vibeUniqueRouter.get('/safe-circle', requireAuth, (req: AuthedRequest, res) => {
  const meId = req.user!.id;
  const rows = db
    .prepare(
      `SELECT u.*,
              sc.id AS checkin_id,
              sc.user_id AS checkin_user_id,
              sc.status AS checkin_status,
              sc.note AS checkin_note,
              sc.expires_at AS checkin_expires_at,
              sc.resolved_at AS checkin_resolved_at,
              sc.created_at AS checkin_created_at
       FROM safe_checkins sc
       JOIN users u ON u.id = sc.user_id
       WHERE sc.user_id = ?
          OR sc.user_id IN (SELECT owner_id FROM close_friends WHERE friend_id = ?)
       ORDER BY sc.created_at DESC
       LIMIT 30`
    )
    .all(meId, meId) as Array<Record<string, unknown>>;

  res.json({
    checkins: rows.map((r) => ({
      id: r.checkin_id,
      userId: r.checkin_user_id,
      status: r.checkin_status,
      note: r.checkin_note,
      expiresAt: Number(r.checkin_expires_at || 0),
      resolvedAt: Number(r.checkin_resolved_at || 0),
      createdAt: Number(r.checkin_created_at || 0),
      isMine: r.checkin_user_id === meId,
      user: sanitizeUserPublic(r as unknown as AuthUser, false, false),
    })),
  });
});

vibeUniqueRouter.post('/safe-circle', requireAuth, (req: AuthedRequest, res) => {
  const meId = req.user!.id;
  const check = validateSafeCheckinInput(req.body || {});
  if (!check.valid) {
    res.status(400).json({ error: check.error || 'Invalid check-in.' });
    return;
  }
  const now = Date.now();
  const expiresAt = check.timerMinutes > 0 ? now + check.timerMinutes * 60_000 : 0;
  const id = `sc_${crypto.randomUUID()}`;
  db.prepare(
    `INSERT INTO safe_checkins (id, user_id, status, note, expires_at, resolved_at, created_at)
     VALUES (?, ?, ?, ?, ?, 0, ?)`
  ).run(id, meId, check.status, check.note, expiresAt, now);

  const friends = db
    .prepare('SELECT friend_id FROM close_friends WHERE owner_id = ?')
    .all(meId) as Array<{ friend_id: string }>;
  const label =
    check.status === 'reached_safely'
      ? 'Reached Safely ✅'
      : check.status === 'heading_home'
        ? 'Heading Home 🚗'
        : 'Please Check On Me 🚨';
  for (const f of friends) {
    createNotification(
      f.friend_id,
      meId,
      'safe_checkin',
      `${label}`,
      `@${req.user!.username}: ${check.note || label}`,
      { checkinId: id, status: check.status }
    );
  }
  triggerRemoteDbSync(4000);
  res.status(201).json({
    checkin: { id, userId: meId, status: check.status, note: check.note, expiresAt, resolvedAt: 0, createdAt: now, isMine: true },
    notifiedCount: friends.length,
  });
});

vibeUniqueRouter.post('/safe-circle/:id/resolve', requireAuth, (req: AuthedRequest, res) => {
  const id = String(req.params.id || '').trim();
  const row = db.prepare('SELECT id, user_id FROM safe_checkins WHERE id = ?').get(id) as
    | { id: string; user_id: string }
    | undefined;
  if (!row) {
    res.status(404).json({ error: 'Check-in not found.' });
    return;
  }
  if (row.user_id !== req.user!.id) {
    res.status(403).json({ error: 'Only the creator can mark this check-in complete.' });
    return;
  }
  const now = Date.now();
  db.prepare("UPDATE safe_checkins SET resolved_at = ?, status = 'reached_safely' WHERE id = ?").run(now, id);
  res.json({ ok: true, resolvedAt: now });
});

// --- 5. Interactive Story Polls ---

function getStoryPollPayload(storyId: string, viewerId: string | null) {
  const poll = db
    .prepare('SELECT story_id, creator_id, question, option_a, option_b, created_at FROM story_polls WHERE story_id = ?')
    .get(storyId) as
    | { story_id: string; creator_id: string; question: string; option_a: string; option_b: string; created_at: number }
    | undefined;
  if (!poll) return null;

  const counts = db
    .prepare(
      `SELECT
         SUM(CASE WHEN choice = 'A' THEN 1 ELSE 0 END) AS votes_a,
         SUM(CASE WHEN choice = 'B' THEN 1 ELSE 0 END) AS votes_b
       FROM story_poll_votes
       WHERE story_id = ?`
    )
    .get(storyId) as { votes_a: number | null; votes_b: number | null };

  const myVoteRow = viewerId
    ? (db.prepare('SELECT choice FROM story_poll_votes WHERE story_id = ? AND user_id = ?').get(storyId, viewerId) as
        | { choice: string }
        | undefined)
    : undefined;

  const votesA = Number(counts?.votes_a || 0);
  const votesB = Number(counts?.votes_b || 0);
  const pct = computePollPercentages(votesA, votesB);

  return {
    storyId: poll.story_id,
    creatorId: poll.creator_id,
    question: poll.question,
    optionA: poll.option_a,
    optionB: poll.option_b,
    votesA,
    votesB,
    totalVotes: pct.total,
    pctA: pct.pctA,
    pctB: pct.pctB,
    myVote: myVoteRow?.choice || null,
  };
}

vibeUniqueRouter.get('/story-poll/:storyId', optionalAuth, (req: AuthedRequest, res) => {
  const storyId = String(req.params.storyId || '').trim();
  res.json({ poll: getStoryPollPayload(storyId, req.user?.id || null) });
});

vibeUniqueRouter.post('/story-poll/:storyId', requireAuth, (req: AuthedRequest, res) => {
  const storyId = String(req.params.storyId || '').trim();
  const story = db.prepare('SELECT id, user_id FROM stories WHERE id = ?').get(storyId) as
    | { id: string; user_id: string }
    | undefined;
  if (!story) {
    res.status(404).json({ error: 'Story not found.' });
    return;
  }
  if (story.user_id !== req.user!.id) {
    res.status(403).json({ error: 'Only the story author can add a poll.' });
    return;
  }
  const check = validateStoryPollInput(req.body || {});
  if (!check.valid) {
    res.status(400).json({ error: check.error || 'Invalid poll.' });
    return;
  }
  db.prepare(
    `INSERT OR REPLACE INTO story_polls (story_id, creator_id, question, option_a, option_b, created_at)
     VALUES (?, ?, ?, ?, ?, ?)`
  ).run(storyId, req.user!.id, check.question, check.optionA, check.optionB, Date.now());
  triggerRemoteDbSync(4000);
  res.status(201).json({ poll: getStoryPollPayload(storyId, req.user!.id) });
});

vibeUniqueRouter.post('/story-poll/:storyId/vote', requireAuth, (req: AuthedRequest, res) => {
  const storyId = String(req.params.storyId || '').trim();
  const choice = String((req.body || {}).choice || '').toUpperCase();
  if (choice !== 'A' && choice !== 'B') {
    res.status(400).json({ error: 'Vote must be A or B.' });
    return;
  }
  const poll = db.prepare('SELECT story_id FROM story_polls WHERE story_id = ?').get(storyId);
  if (!poll) {
    res.status(404).json({ error: 'Poll not found.' });
    return;
  }
  db.prepare(
    `INSERT OR REPLACE INTO story_poll_votes (story_id, user_id, choice, created_at)
     VALUES (?, ?, ?, ?)`
  ).run(storyId, req.user!.id, choice, Date.now());
  res.json({ poll: getStoryPollPayload(storyId, req.user!.id) });
});

// --- 6. Quiet Mode & Daily Time Limit ---

vibeUniqueRouter.get('/wellbeing', requireAuth, (req: AuthedRequest, res) => {
  const row = db
    .prepare('SELECT quiet_mode_enabled, quiet_start_hour, quiet_end_hour, daily_limit_minutes FROM user_wellbeing WHERE user_id = ?')
    .get(req.user!.id) as
    | { quiet_mode_enabled: number; quiet_start_hour: number; quiet_end_hour: number; daily_limit_minutes: number }
    | undefined;
  res.json({
    wellbeing: {
      quietModeEnabled: Boolean(row?.quiet_mode_enabled),
      quietStartHour: row ? Number(row.quiet_start_hour) : 22,
      quietEndHour: row ? Number(row.quiet_end_hour) : 7,
      dailyLimitMinutes: row ? Number(row.daily_limit_minutes) : 60,
    },
  });
});

vibeUniqueRouter.put('/wellbeing', requireAuth, (req: AuthedRequest, res) => {
  const body = (req.body || {}) as {
    quietModeEnabled?: boolean;
    quietStartHour?: number;
    quietEndHour?: number;
    dailyLimitMinutes?: number;
  };
  const quietModeEnabled = body.quietModeEnabled ? 1 : 0;
  const quietStartHour = Math.min(23, Math.max(0, Math.round(Number(body.quietStartHour ?? 22))));
  const quietEndHour = Math.min(23, Math.max(0, Math.round(Number(body.quietEndHour ?? 7))));
  const requestedLimit = Math.round(Number(body.dailyLimitMinutes ?? 60));
  const dailyLimitMinutes = (QUIET_MODE_LIMIT_OPTIONS as readonly number[]).includes(requestedLimit)
    ? requestedLimit
    : 60;

  db.prepare(
    `INSERT OR REPLACE INTO user_wellbeing (user_id, quiet_mode_enabled, quiet_start_hour, quiet_end_hour, daily_limit_minutes, updated_at)
     VALUES (?, ?, ?, ?, ?, ?)`
  ).run(req.user!.id, quietModeEnabled, quietStartHour, quietEndHour, dailyLimitMinutes, Date.now());
  triggerRemoteDbSync(4000);
  res.json({
    wellbeing: {
      quietModeEnabled: Boolean(quietModeEnabled),
      quietStartHour,
      quietEndHour,
      dailyLimitMinutes,
    },
  });
});
