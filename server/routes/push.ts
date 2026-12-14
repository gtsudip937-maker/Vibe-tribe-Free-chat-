import { Router } from 'express';
import crypto from 'node:crypto';
import { createRequire } from 'node:module';
import type webPushModule from 'web-push';
import { db, triggerRemoteDbSync } from '../db.ts';
import { requireAuth, type AuthedRequest } from '../authUtils.ts';

const require = createRequire(import.meta.url);
const webpush = require('web-push') as typeof webPushModule;

export const pushRouter = Router();

interface VapidKeyPair {
  publicKey: string;
  privateKey: string;
}

let cachedVapidKeys: VapidKeyPair | null = null;

function getOrCreateVapidKeys(): VapidKeyPair {
  const envPublic = process.env.VAPID_PUBLIC_KEY?.trim();
  const envPrivate = process.env.VAPID_PRIVATE_KEY?.trim();
  if (envPublic && envPrivate) {
    return { publicKey: envPublic, privateKey: envPrivate };
  }

  if (cachedVapidKeys) return cachedVapidKeys;

  const row = db
    .prepare("SELECT public_key, private_key FROM push_vapid_keys WHERE id = 'default'")
    .get() as { public_key: string; private_key: string } | undefined;

  if (row?.public_key && row?.private_key) {
    cachedVapidKeys = { publicKey: row.public_key, privateKey: row.private_key };
    return cachedVapidKeys;
  }

  const generated = webpush.generateVAPIDKeys();
  db.prepare(
    'INSERT OR REPLACE INTO push_vapid_keys (id, public_key, private_key, created_at) VALUES (?, ?, ?, ?)'
  ).run('default', generated.publicKey, generated.privateKey, Date.now());
  try {
    db.exec('PRAGMA wal_checkpoint(TRUNCATE);');
  } catch {
    // Non-fatal
  }
  triggerRemoteDbSync(200);
  cachedVapidKeys = generated;
  return generated;
}

function getConfiguredWebPush() {
  const keys = getOrCreateVapidKeys();
  const ownerEmail = process.env.OWNER_EMAIL || 'gtsudip937@gmail.com';
  webpush.setVapidDetails(`mailto:${ownerEmail}`, keys.publicKey, keys.privateKey);
  return { webpush, keys };
}

export interface WebPushNotificationPayload {
  id: string;
  type: string;
  title: string;
  body: string;
  category: 'call' | 'message' | 'social';
  url: string;
  isCall?: boolean;
  tag?: string;
  callId?: string;
  peerId?: string;
  groupId?: string;
  messageId?: string;
}

export async function sendWebPushToUser(
  userId: string,
  payload: WebPushNotificationPayload
): Promise<number> {
  try {
    const subs = db
      .prepare('SELECT id, endpoint, p256dh, auth FROM push_subscriptions WHERE user_id = ?')
      .all(userId) as Array<{
      id: string;
      endpoint: string;
      p256dh: string;
      auth: string;
    }>;
    if (subs.length === 0) return 0;

    const { webpush: wp } = getConfiguredWebPush();
    const jsonPayload = JSON.stringify(payload);
    let delivered = 0;

    await Promise.allSettled(
      subs.map(async (sub) => {
        try {
          await wp.sendNotification(
            {
              endpoint: sub.endpoint,
              keys: {
                p256dh: sub.p256dh,
                auth: sub.auth,
              },
            },
            jsonPayload,
            {
              TTL: payload.isCall ? 60 : 86_400,
              urgency: payload.isCall || payload.category === 'message' ? 'high' : 'normal',
            }
          );
          delivered += 1;
        } catch (err) {
          const statusCode =
            typeof err === 'object' && err !== null && 'statusCode' in err
              ? Number((err as { statusCode?: number }).statusCode)
              : 0;
          if (statusCode === 404 || statusCode === 410) {
            db.prepare('DELETE FROM push_subscriptions WHERE id = ?').run(sub.id);
          }
        }
      })
    );
    return delivered;
  } catch {
    // Never let push delivery errors crash core messaging/social flows
    return 0;
  }
}

pushRouter.get('/vapid-key', (_req, res) => {
  const keys = getOrCreateVapidKeys();
  res.setHeader('Cache-Control', 'no-store');
  res.json({ publicKey: keys.publicKey });
});

pushRouter.get('/status', requireAuth, (req: AuthedRequest, res) => {
  const row = db
    .prepare('SELECT COUNT(*) AS count FROM push_subscriptions WHERE user_id = ?')
    .get(req.user!.id) as { count: number } | undefined;
  res.setHeader('Cache-Control', 'no-store');
  res.json({
    vapidConfigured: true,
    subscribedDevices: Number(row?.count || 0),
  });
});

pushRouter.post('/test', requireAuth, async (req: AuthedRequest, res) => {
  const userId = req.user!.id;
  const row = db
    .prepare('SELECT COUNT(*) AS count FROM push_subscriptions WHERE user_id = ?')
    .get(userId) as { count: number } | undefined;
  const subscribedDevices = Number(row?.count || 0);
  const sentToDevices = await sendWebPushToUser(userId, {
    id: `test_${Date.now()}`,
    type: 'test',
    title: 'VIBE TRIBE Alerts Active',
    body: 'Calls, messages, likes, follows & comments will notify you outside the app.',
    category: 'social',
    url: '/',
    tag: `vt-test-${Date.now()}`,
  });
  res.json({ ok: true, subscribedDevices, sentToDevices });
});

pushRouter.post('/subscribe', requireAuth, (req: AuthedRequest, res) => {
  const { endpoint, keys } = req.body as {
    endpoint?: string;
    keys?: { p256dh?: string; auth?: string };
  };

  if (
    !endpoint ||
    typeof endpoint !== 'string' ||
    !endpoint.startsWith('https://') ||
    !keys?.p256dh ||
    !keys?.auth
  ) {
    res.status(400).json({ error: 'Valid HTTPS push subscription endpoint and keys are required.' });
    return;
  }

  const ua = String(req.headers['user-agent'] || '').slice(0, 240);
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
  ).run(`push_${crypto.randomUUID()}`, req.user!.id, endpoint, keys.p256dh, keys.auth, ua, now);

  triggerRemoteDbSync(250);
  res.json({ ok: true });
});

pushRouter.post('/unsubscribe', requireAuth, (req: AuthedRequest, res) => {
  const { endpoint } = req.body as { endpoint?: string };
  if (endpoint) {
    db.prepare('DELETE FROM push_subscriptions WHERE user_id = ? AND endpoint = ?').run(
      req.user!.id,
      endpoint
    );
  } else {
    db.prepare('DELETE FROM push_subscriptions WHERE user_id = ?').run(req.user!.id);
  }
  triggerRemoteDbSync(250);
  res.json({ ok: true });
});
