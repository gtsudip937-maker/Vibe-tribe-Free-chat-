import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import express from 'express';

test('Chat follow-gate integration: hides strangers from inbox and blocks messaging until at least one user follows the other', async (t) => {
  const tmpDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'vt-chat-follow-test-'));
  const prevDataDir = process.env.DATA_DIR;
  const prevSecret = process.env.SESSION_SECRET;

  process.env.DATA_DIR = tmpDataDir;
  process.env.SESSION_SECRET = 'chat-follow-test-secret-0123456789abcdef';

  const { db } = await import('../../server/db');
  const { createSession, hashPassword } = await import('../../server/authUtils');
  const { chatRouter } = await import('../../server/routes/chat');
  const { socialRouter } = await import('../../server/routes/social');

  const app = express();
  app.use(express.json());
  app.use('/api/chat', chatRouter);
  app.use('/api/social', socialRouter);

  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const addr = server.address() as { port: number };
  const baseUrl = `http://127.0.0.1:${addr.port}/api`;

  t.after(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    try {
      db.close();
    } catch {
      // Ignore
    }
    if (prevDataDir === undefined) delete process.env.DATA_DIR;
    else process.env.DATA_DIR = prevDataDir;
    if (prevSecret === undefined) delete process.env.SESSION_SECRET;
    else process.env.SESSION_SECRET = prevSecret;
    fs.rmSync(tmpDataDir, { recursive: true, force: true });
  });

  const now = Date.now();
  const pwHash = hashPassword('VibeTribe2026!');
  const insertUser = db.prepare(
    `INSERT INTO users (id, username, display_name, email, password_hash, role, bio, interests_json, status, last_active_at, created_at)
     VALUES (?, ?, ?, ?, ?, 'user', '', '[]', 'active', ?, ?)`
  );
  insertUser.run('user_alice', 'alice_vibe', 'Alice Vibe', 'alice@example.com', pwHash, now, now);
  insertUser.run('user_bob', 'bob_vibe', 'Bob Vibe', 'bob@example.com', pwHash, now, now);
  insertUser.run('user_charlie', 'charlie_vibe', 'Charlie Vibe', 'charlie@example.com', pwHash, now, now);

  const aliceToken = createSession('user_alice');
  const bobToken = createSession('user_bob');

  async function api(method: string, endpoint: string, token: string, body?: Record<string, unknown>) {
    const res = await fetch(`${baseUrl}${endpoint}`, {
      method,
      headers: {
        Authorization: `Bearer ${token}`,
        ...(body ? { 'Content-Type': 'application/json' } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
    });
    const json = (await res.json()) as Record<string, unknown>;
    return { status: res.status, json };
  }

  // 1. Conversations must NOT automatically include random users
  const initialConvs = await api('GET', '/chat/conversations', aliceToken);
  assert.equal(initialConvs.status, 200);
  assert.deepEqual(initialConvs.json.conversations, []);

  // 2. Explore directory / user lookup shows canMessage = false when neither follows the other
  const dirBefore = await api('GET', '/social/users', aliceToken);
  assert.equal(dirBefore.status, 200);
  const usersBefore = dirBefore.json.users as Array<Record<string, unknown>>;
  const bobBefore = usersBefore.find((u) => u.id === 'user_bob');
  const charlieBefore = usersBefore.find((u) => u.id === 'user_charlie');
  assert.equal(bobBefore?.canMessage, false);
  assert.equal(charlieBefore?.canMessage, false);

  // 3. Direct message blocked with 403 until one of the two follows the other
  const blockedSend = await api('POST', '/chat/messages/user_bob', aliceToken, { text: 'Hey Bob!' });
  assert.equal(blockedSend.status, 403);
  assert.equal(blockedSend.json.code, 'FOLLOW_REQUIRED_TO_MESSAGE');

  // 4. Bob follows Alice -> Alice should now be able to message Bob (even though Alice does not follow Bob)
  const bobFollowsAlice = await api('POST', '/social/users/user_alice/follow', bobToken);
  assert.equal(bobFollowsAlice.status, 200);
  assert.equal(bobFollowsAlice.json.following, true);

  const dirAfterBobFollow = await api('GET', '/social/users', aliceToken);
  const usersAfterBobFollow = dirAfterBobFollow.json.users as Array<Record<string, unknown>>;
  const bobCard = usersAfterBobFollow.find((u) => u.id === 'user_bob');
  const charlieCard = usersAfterBobFollow.find((u) => u.id === 'user_charlie');
  assert.equal(bobCard?.isFollowing, false);
  assert.equal(bobCard?.followsMe, true);
  assert.equal(bobCard?.canMessage, true);
  assert.equal(charlieCard?.canMessage, false);

  // DM Share targets must include Bob and exclude unrelated Charlie
  const dmTargets = await api('GET', '/social/share-targets?dmOnly=1', aliceToken);
  assert.equal(dmTargets.status, 200);
  const targetIds = (dmTargets.json.targets as Array<{ id: string }>).map((x) => x.id);
  assert.ok(targetIds.includes('user_bob'));
  assert.ok(!targetIds.includes('user_charlie'));

  // 5. Alice can now message Bob, and Bob appears in Alice's conversations while Charlie still does not
  const allowedSend = await api('POST', '/chat/messages/user_bob', aliceToken, { text: 'Hello Bob!' });
  assert.equal(allowedSend.status, 201);

  const convsAfterMsg = await api('GET', '/chat/conversations', aliceToken);
  const convPeerIds = (convsAfterMsg.json.conversations as Array<{ peer: { id: string } }>).map((c) => c.peer.id);
  assert.deepEqual(convPeerIds, ['user_bob']);

  // 6. Reverse direction: Alice follows Charlie -> can message; then Alice unfollows -> blocked again
  const aliceFollowsCharlie = await api('POST', '/social/users/user_charlie/follow', aliceToken);
  assert.equal(aliceFollowsCharlie.json.following, true);

  const sendCharlie = await api('POST', '/chat/messages/user_charlie', aliceToken, { text: 'Hi Charlie!' });
  assert.equal(sendCharlie.status, 201);

  const aliceUnfollowsCharlie = await api('POST', '/social/users/user_charlie/follow', aliceToken);
  assert.equal(aliceUnfollowsCharlie.json.following, false);

  const threadCharlie = await api('GET', '/chat/messages/user_charlie', aliceToken);
  assert.equal(threadCharlie.status, 200);
  assert.equal(threadCharlie.json.canMessage, false);

  const blockedAfterUnfollow = await api('POST', '/chat/messages/user_charlie', aliceToken, {
    text: 'Should be blocked after unfollow',
  });
  assert.equal(blockedAfterUnfollow.status, 403);
  assert.equal(blockedAfterUnfollow.json.code, 'FOLLOW_REQUIRED_TO_MESSAGE');
});
