import { Router } from 'express';
import { db, triggerRemoteDbSync } from '../db.ts';
import { requireAuth, type AuthedRequest } from '../authUtils.ts';
import { isValidEcdhPublicJwk, isWrappedGroupKey } from '../../src/lib/e2ee.ts';

export const e2eeRouter = Router();

// Publish or update the authenticated user's PUBLIC ECDH P-256 key only (private `d` rejected)
e2eeRouter.post('/keys', requireAuth, (req: AuthedRequest, res) => {
  const userId = req.user!.id;
  const { publicKey } = req.body as { publicKey?: unknown };
  if (!isValidEcdhPublicJwk(publicKey)) {
    res.status(400).json({ error: 'Valid ECDH P-256 public key JWK is required (no private key).' });
    return;
  }
  const cleanJson = JSON.stringify({
    kty: 'EC',
    crv: 'P-256',
    x: publicKey.x,
    y: publicKey.y,
  });
  const now = Date.now();
  db.prepare(
    'UPDATE users SET e2ee_public_key = ?, e2ee_key_updated_at = ? WHERE id = ?'
  ).run(cleanJson, now, userId);
  triggerRemoteDbSync(400);
  res.json({ ok: true, updatedAt: now });
});

// Fetch a single user's public E2EE key
e2eeRouter.get('/keys/:userId', requireAuth, (req: AuthedRequest, res) => {
  const targetId = String(req.params.userId || '').trim();
  if (!targetId) {
    res.status(400).json({ error: 'User ID is required.' });
    return;
  }
  const row = db
    .prepare("SELECT e2ee_public_key, e2ee_key_updated_at FROM users WHERE id = ? AND status = 'active'")
    .get(targetId) as { e2ee_public_key?: string; e2ee_key_updated_at?: number } | undefined;

  if (!row?.e2ee_public_key) {
    res.json({ publicKey: null, updatedAt: 0 });
    return;
  }
  try {
    const parsed = JSON.parse(row.e2ee_public_key);
    res.json({
      publicKey: isValidEcdhPublicJwk(parsed) ? parsed : null,
      updatedAt: Number(row.e2ee_key_updated_at || 0),
    });
  } catch {
    res.json({ publicKey: null, updatedAt: 0 });
  }
});

// Batch-fetch public E2EE keys for group key wrapping
e2eeRouter.post('/keys/batch', requireAuth, (req: AuthedRequest, res) => {
  const { userIds } = req.body as { userIds?: unknown };
  if (!Array.isArray(userIds)) {
    res.status(400).json({ error: 'userIds array is required.' });
    return;
  }
  const cleanIds = Array.from(
    new Set(
      userIds
        .filter((x): x is string => typeof x === 'string' && x.trim().length > 0 && x.trim().length <= 100)
        .map((x) => x.trim())
    )
  ).slice(0, 200);

  const keys: Record<string, unknown> = {};
  if (cleanIds.length > 0) {
    const placeholders = cleanIds.map(() => '?').join(',');
    const rows = db
      .prepare(
        `SELECT id, e2ee_public_key FROM users WHERE id IN (${placeholders}) AND status = 'active'`
      )
      .all(...cleanIds) as Array<{ id: string; e2ee_public_key?: string }>;
    for (const r of rows) {
      if (!r.e2ee_public_key) {
        keys[r.id] = null;
        continue;
      }
      try {
        const parsed = JSON.parse(r.e2ee_public_key);
        keys[r.id] = isValidEcdhPublicJwk(parsed) ? parsed : null;
      } catch {
        keys[r.id] = null;
      }
    }
  }
  res.json({ keys });
});

// Retrieve caller's own wrapped E2EE symmetric key envelope for a group
e2eeRouter.get('/groups/:groupId/key', requireAuth, (req: AuthedRequest, res) => {
  const groupId = String(req.params.groupId || '').trim();
  const userId = req.user!.id;

  const isMember = db
    .prepare('SELECT 1 FROM group_members WHERE group_id = ? AND user_id = ?')
    .get(groupId, userId);
  if (!isMember) {
    res.status(403).json({ error: 'Not a member of this group.' });
    return;
  }

  const row = db
    .prepare(
      `SELECT k.wrapped_key, k.sender_user_id, k.key_version, u.e2ee_public_key AS sender_public_key
       FROM group_e2ee_keys k
       JOIN users u ON u.id = k.sender_user_id
       WHERE k.group_id = ? AND k.user_id = ?
       ORDER BY k.key_version DESC
       LIMIT 1`
    )
    .get(groupId, userId) as
    | {
        wrapped_key: string;
        sender_user_id: string;
        key_version: number;
        sender_public_key?: string;
      }
    | undefined;

  if (!row) {
    res.json({ envelope: null });
    return;
  }

  let senderPublicKey = null;
  if (row.sender_public_key) {
    try {
      const parsed = JSON.parse(row.sender_public_key);
      if (isValidEcdhPublicJwk(parsed)) senderPublicKey = parsed;
    } catch {
      senderPublicKey = null;
    }
  }

  res.json({
    envelope: {
      wrappedKey: row.wrapped_key,
      senderUserId: row.sender_user_id,
      senderPublicKey,
      keyVersion: row.key_version,
    },
  });
});

// Store per-member wrapped E2EE group key envelopes (server only stores opaque wrapped blobs)
e2eeRouter.post('/groups/:groupId/keys', requireAuth, (req: AuthedRequest, res) => {
  const groupId = String(req.params.groupId || '').trim();
  const senderId = req.user!.id;
  const { keyVersion, envelopes } = req.body as {
    keyVersion?: number;
    envelopes?: Array<{ userId?: string; wrappedKey?: string }>;
  };

  const isMember = db
    .prepare('SELECT 1 FROM group_members WHERE group_id = ? AND user_id = ?')
    .get(groupId, senderId);
  if (!isMember) {
    res.status(403).json({ error: 'Not a member of this group.' });
    return;
  }
  if (!Array.isArray(envelopes) || envelopes.length === 0) {
    res.status(400).json({ error: 'Key envelopes are required.' });
    return;
  }

  const version = Math.max(1, Math.min(100, Number(keyVersion) || 1));
  const now = Date.now();
  const checkMember = db.prepare('SELECT 1 FROM group_members WHERE group_id = ? AND user_id = ?');
  const upsert = db.prepare(
    `INSERT OR REPLACE INTO group_e2ee_keys (group_id, user_id, sender_user_id, wrapped_key, key_version, updated_at)
     VALUES (?, ?, ?, ?, ?, ?)`
  );

  let stored = 0;
  for (const env of envelopes.slice(0, 200)) {
    if (!env || typeof env.userId !== 'string' || typeof env.wrappedKey !== 'string' || !isWrappedGroupKey(env.wrappedKey)) continue;
    if (!checkMember.get(groupId, env.userId)) continue;
    upsert.run(groupId, env.userId, senderId, env.wrappedKey, version, now);
    stored++;
  }

  if (stored > 0) triggerRemoteDbSync(400);
  res.json({ ok: true, stored, keyVersion: version });
});
