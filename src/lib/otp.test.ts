import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import express from 'express';

import {
  OTP_RESEND_COOLDOWN_MS,
  classifyBrevoHttpError,
  computeBackoffDelayMs,
  computeResendCooldownState,
  generateNumericOtp,
  hashOtpCode,
  maskEmailAddress,
  parseBrevoSuccessResponse,
  verifyOtpCodeHash,
} from './otpPolicy';
import {
  EmailDeliveryError,
  InFlightOtpTracker,
  sendBrevoTransactionalEmail,
  setBrevoClientHooksForTest,
} from '../../server/emailOtpService';
import { resolveEmailDeliveryConfig } from './emailConfig';

test('OTP policy generates 6-digit codes, masks PII emails, hashes/verifies securely, and enforces cooldown', () => {
  const seen = new Set<string>();
  for (let i = 0; i < 30; i++) {
    const code = generateNumericOtp();
    assert.match(code, /^\d{6}$/);
    seen.add(code);
  }
  assert.ok(seen.size > 10);

  assert.equal(maskEmailAddress('gtsudip937@gmail.com'), 'gt***7@gmail.com');
  assert.equal(maskEmailAddress('ab@example.com'), 'a***@example.com');

  const secret = 'test-hmac-secret-key';
  const h1 = hashOtpCode('482910', secret);
  const h2 = hashOtpCode('482910', secret);
  assert.notEqual(h1, h2);
  assert.ok(h1.startsWith('hmac$'));
  assert.equal(verifyOtpCodeHash('482910', h1, secret), true);
  assert.equal(verifyOtpCodeHash('482911', h1, secret), false);
  assert.equal(verifyOtpCodeHash('482910', h1, 'wrong-secret'), false);

  const now = 1_700_000_000_000;
  assert.deepEqual(computeResendCooldownState(null, now), { allowed: true, retryAfterSec: 0 });
  const blocked = computeResendCooldownState(now - 10_000, now, OTP_RESEND_COOLDOWN_MS);
  assert.equal(blocked.allowed, false);
  assert.equal(blocked.retryAfterSec, 35);
  const allowed = computeResendCooldownState(now - OTP_RESEND_COOLDOWN_MS, now, OTP_RESEND_COOLDOWN_MS);
  assert.deepEqual(allowed, { allowed: true, retryAfterSec: 0 });
});

test('Brevo error classification, acceptance verification, exponential backoff, and retry logic handle 503, 523, timeouts, and permanent 401 cleanly', async () => {
  const cf523 = classifyBrevoHttpError(523, '<!DOCTYPE html><html><title>523 Origin Unreachable</title></html>');
  assert.equal(cf523.retryable, true);
  assert.ok(!cf523.message.includes('<!DOCTYPE'));

  const unauthIp = classifyBrevoHttpError(
    401,
    JSON.stringify({ code: 'unauthorized', message: 'unrecognised IP address' })
  );
  assert.equal(unauthIp.retryable, false);
  assert.equal(unauthIp.code, 'BREVO_IP_BLOCKED');

  assert.equal(parseBrevoSuccessResponse(201, 'application/json', '{"messageId":"<m1@brevo>"}').accepted, true);
  assert.equal(
    parseBrevoSuccessResponse(200, 'text/html', '<!DOCTYPE html><html>Cloudflare challenge</html>').accepted,
    false
  );

  const d0 = computeBackoffDelayMs(0, { baseDelayMs: 500, maxDelayMs: 4000, jitterRatio: 0 });
  const d1 = computeBackoffDelayMs(1, { baseDelayMs: 500, maxDelayMs: 4000, jitterRatio: 0 });
  const d2 = computeBackoffDelayMs(2, { baseDelayMs: 500, maxDelayMs: 4000, jitterRatio: 0 });
  assert.equal(d0, 500);
  assert.equal(d1, 1000);
  assert.equal(d2, 2000);
  assert.equal(
    computeBackoffDelayMs(0, { baseDelayMs: 500, maxDelayMs: 4000, jitterRatio: 0, retryAfterHeader: '3' }),
    3000
  );

  // 1. Transient 503 + Cloudflare 523 HTML -> recovers on 3rd attempt
  let calls = 0;
  const sleeps: number[] = [];
  const recovered = await sendBrevoTransactionalEmail({
    apiKey: 'xkeysib-test-secret-do-not-log',
    senderEmail: 'gtsudip937@gmail.com',
    toEmail: 'user@example.com',
    subject: 'Test OTP',
    textContent: 'Code 123456',
    htmlContent: '<p>123456</p>',
    maxAttempts: 3,
    baseDelayMs: 100,
    maxDelayMs: 1000,
    sleepImpl: async (ms: number) => {
      sleeps.push(ms);
    },
    fetchImpl: async () => {
      calls++;
      if (calls === 1) {
        return new Response('Service Unavailable', { status: 503 });
      }
      if (calls === 2) {
        return new Response('<!DOCTYPE html><html>Error 523 Origin Unreachable</html>', {
          status: 523,
          headers: { 'content-type': 'text/html' },
        });
      }
      return new Response(JSON.stringify({ messageId: '<ok-523@brevo.com>' }), {
        status: 201,
        headers: { 'content-type': 'application/json' },
      });
    },
  });
  assert.equal(calls, 3);
  assert.equal(sleeps.length, 2);
  assert.equal(recovered.messageId, '<ok-523@brevo.com>');
  assert.equal(recovered.attempts, 3);

  // 2. Timeout abort -> retries and succeeds
  let timeoutCalls = 0;
  const timeoutRecovered = await sendBrevoTransactionalEmail({
    apiKey: 'xkeysib-test-secret',
    senderEmail: 'gtsudip937@gmail.com',
    toEmail: 'user@example.com',
    subject: 'Test OTP',
    textContent: 'Code 654321',
    htmlContent: '<p>654321</p>',
    timeoutMs: 500,
    maxAttempts: 2,
    baseDelayMs: 50,
    sleepImpl: async () => {},
    fetchImpl: async () => {
      timeoutCalls++;
      if (timeoutCalls === 1) {
        const abortErr = new Error('The operation was aborted');
        abortErr.name = 'AbortError';
        throw abortErr;
      }
      return new Response(JSON.stringify({ messageId: '<timeout-recovered@brevo>' }), {
        status: 201,
        headers: { 'content-type': 'application/json' },
      });
    },
  });
  assert.equal(timeoutCalls, 2);
  assert.equal(timeoutRecovered.messageId, '<timeout-recovered@brevo>');

  // 3. Permanent 401 fails fast on attempt 1 with 0 retries
  let permCalls = 0;
  await assert.rejects(
    () =>
      sendBrevoTransactionalEmail({
        apiKey: 'xkeysib-bad-key',
        senderEmail: 'gtsudip937@gmail.com',
        toEmail: 'user@example.com',
        subject: 'Test',
        textContent: 'Code',
        htmlContent: 'Code',
        maxAttempts: 3,
        sleepImpl: async () => {},
        fetchImpl: async () => {
          permCalls++;
          return new Response(JSON.stringify({ code: 'unauthorized', message: 'Invalid API key' }), {
            status: 401,
            headers: { 'content-type': 'application/json' },
          });
        },
      }),
    (err: unknown) => err instanceof EmailDeliveryError && err.retryable === false && err.code === 'BREVO_UNAUTHORIZED'
  );
  assert.equal(permCalls, 1);
});

test('Render Free compatibility: Brevo uses HTTPS port 443 without SMTP dependencies and in-flight lock prevents duplicates', () => {
  const cfg = resolveEmailDeliveryConfig({
    ownerPanel: null,
    env: {
      brevoApiKey: 'xkeysib-render-env',
      brevoSenderEmail: 'gtsudip937@gmail.com',
      brevoSenderName: 'VIBE TRIBE',
    },
  });
  assert.deepEqual(cfg, {
    provider: 'brevo',
    source: 'secrets',
    apiKey: 'xkeysib-render-env',
    senderEmail: 'gtsudip937@gmail.com',
    senderName: 'VIBE TRIBE',
  });

  const tracker = new InFlightOtpTracker(10_000);
  assert.equal(tracker.tryAcquire('a@example.com', 1000), true);
  assert.equal(tracker.tryAcquire('a@example.com', 1500), false);
  tracker.release('a@example.com');
  assert.equal(tracker.tryAcquire('a@example.com', 1600), true);
});

test('End-to-end OTP integration: Signup, Login, Forgot Password, Invalid/Expired/Reuse rejection, Resend cooldown, Duplicate requests, and Brevo failure honesty', async (t) => {
  const tmpDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'vt-otp-test-'));
  const prevDataDir = process.env.DATA_DIR;
  const prevBrevoKey = process.env.BREVO_API_KEY;
  const prevBrevoSender = process.env.BREVO_SENDER_EMAIL;
  const prevSecret = process.env.SESSION_SECRET;

  process.env.DATA_DIR = tmpDataDir;
  process.env.BREVO_API_KEY = 'xkeysib-integration-secret-key';
  process.env.BREVO_SENDER_EMAIL = 'gtsudip937@gmail.com';
  process.env.SESSION_SECRET = 'integration-test-session-secret-0123456789abcdef';

  const { db } = await import('../../server/db');
  const { authRouter } = await import('../../server/routes/auth');

  const app = express();
  app.use(express.json());
  app.use('/api/auth', authRouter);

  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const addr = server.address() as { port: number };
  const baseUrl = `http://127.0.0.1:${addr.port}/api/auth`;

  const sentEmails: Array<{ to: string; otp: string; subject: string }> = [];
  let brevoHandler: (attemptIndex: number) => Promise<Response> | Response = async () =>
    new Response(JSON.stringify({ messageId: `<msg-${Date.now()}@brevo>` }), {
      status: 201,
      headers: { 'content-type': 'application/json' },
    });
  let fetchAttempt = 0;

  setBrevoClientHooksForTest({
    sleepImpl: async () => {},
    fetchImpl: async (_url: string | URL | Request, init?: RequestInit) => {
      fetchAttempt++;
      const res = await brevoHandler(fetchAttempt);
      if (res.ok && init?.body) {
        const parsed = JSON.parse(String(init.body)) as {
          to?: Array<{ email: string }>;
          subject?: string;
          textContent?: string;
        };
        const match = (parsed.textContent || '').match(/\b(\d{6})\b/);
        if (match && parsed.to?.[0]?.email) {
          sentEmails.push({
            to: parsed.to[0].email,
            otp: match[1],
            subject: parsed.subject || '',
          });
        }
      }
      return res;
    },
  });

  t.after(async () => {
    setBrevoClientHooksForTest(null);
    await new Promise<void>((resolve) => server.close(() => resolve()));
    try {
      db.close();
    } catch {
      // Ignore
    }
    if (prevDataDir === undefined) delete process.env.DATA_DIR;
    else process.env.DATA_DIR = prevDataDir;
    if (prevBrevoKey === undefined) delete process.env.BREVO_API_KEY;
    else process.env.BREVO_API_KEY = prevBrevoKey;
    if (prevBrevoSender === undefined) delete process.env.BREVO_SENDER_EMAIL;
    else process.env.BREVO_SENDER_EMAIL = prevBrevoSender;
    if (prevSecret === undefined) delete process.env.SESSION_SECRET;
    else process.env.SESSION_SECRET = prevSecret;
    fs.rmSync(tmpDataDir, { recursive: true, force: true });
  });

  async function postJson(endpoint: string, body: Record<string, unknown>) {
    const res = await fetch(`${baseUrl}${endpoint}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    const json = (await res.json()) as Record<string, unknown>;
    return { status: res.status, json };
  }

  // Scenario 1: Brevo returns 503 then recovers on retry during Signup OTP
  fetchAttempt = 0;
  let transientHits = 0;
  brevoHandler = async () => {
    transientHits++;
    if (transientHits === 1) {
      return new Response('Service Unavailable', { status: 503 });
    }
    return new Response(JSON.stringify({ messageId: '<signup-1@brevo>' }), {
      status: 201,
      headers: { 'content-type': 'application/json' },
    });
  };

  const signupSend = await postJson('/send-email-otp', {
    email: 'newuser@example.com',
    purpose: 'signup',
    username: 'new_viber_01',
  });
  assert.equal(signupSend.status, 200);
  assert.equal(signupSend.json.ok, true);
  assert.equal(transientHits, 2);
  const signupOtp = sentEmails.at(-1)!.otp;

  // Scenario 2: Complete Signup with valid OTP + reject OTP reuse
  const signupComplete = await postJson('/register', {
    username: 'new_viber_01',
    displayName: 'New Viber',
    email: 'newuser@example.com',
    password: 'Password123',
    emailOtp: signupOtp,
  });
  assert.equal(signupComplete.status, 201);
  assert.ok(typeof signupComplete.json.token === 'string');

  const signupReuse = await postJson('/register', {
    username: 'new_viber_02',
    displayName: 'Another User',
    email: 'newuser@example.com',
    password: 'Password123',
    emailOtp: signupOtp,
  });
  assert.equal(signupReuse.status, 409); // Email already registered

  // Scenario 3: Duplicate in-flight request prevention
  let releaseSlowFetch!: () => void;
  const slowGate = new Promise<void>((resolve) => {
    releaseSlowFetch = resolve;
  });
  let slowCallCount = 0;
  brevoHandler = async () => {
    slowCallCount++;
    await slowGate;
    return new Response(JSON.stringify({ messageId: '<login-1@brevo>' }), {
      status: 201,
      headers: { 'content-type': 'application/json' },
    });
  };

  const p1 = postJson('/send-email-otp', { email: 'loginuser@example.com', purpose: 'login' });
  await new Promise((r) => setTimeout(r, 25));
  const p2 = postJson('/send-email-otp', { email: 'loginuser@example.com', purpose: 'login' });
  const r2 = await p2;
  assert.equal(r2.status, 429);
  assert.equal(r2.json.code, 'DUPLICATE_OTP_REQUEST');

  releaseSlowFetch();
  const r1 = await p1;
  assert.equal(r1.status, 200);
  assert.equal(slowCallCount, 1);
  const loginOtp = sentEmails.at(-1)!.otp;

  // Scenario 4: Resend cooldown enforcement & after cooldown invalidates previous OTP
  const immediateResend = await postJson('/send-email-otp', { email: 'loginuser@example.com', purpose: 'login' });
  assert.equal(immediateResend.status, 429);
  assert.equal(immediateResend.json.code, 'OTP_RESEND_COOLDOWN');
  assert.ok(Number(immediateResend.json.retryAfterSec) >= 1);

  // Backdate created_at beyond cooldown to test legitimate Resend OTP
  db.prepare('UPDATE email_otp_codes SET created_at = ? WHERE email = ?').run(
    Date.now() - OTP_RESEND_COOLDOWN_MS - 2000,
    'loginuser@example.com'
  );
  brevoHandler = async () =>
    new Response(JSON.stringify({ messageId: '<login-resend@brevo>' }), {
      status: 201,
      headers: { 'content-type': 'application/json' },
    });
  const resendOk = await postJson('/send-email-otp', { email: 'loginuser@example.com', purpose: 'login' });
  assert.equal(resendOk.status, 200);
  const loginOtp2 = sentEmails.at(-1)!.otp;

  // Old OTP must fail, new OTP succeeds, and cannot be reused
  const oldOtpFail = await postJson('/verify-email-otp', {
    email: 'loginuser@example.com',
    otp: loginOtp === loginOtp2 ? '000000' : loginOtp,
  });
  assert.equal(oldOtpFail.status, 401);

  const loginVerifyOk = await postJson('/verify-email-otp', {
    email: 'loginuser@example.com',
    otp: loginOtp2,
    displayName: 'Login User',
  });
  assert.equal(loginVerifyOk.status, 200);
  assert.ok(typeof loginVerifyOk.json.token === 'string');

  const replayFail = await postJson('/verify-email-otp', {
    email: 'loginuser@example.com',
    otp: loginOtp2,
  });
  assert.equal(replayFail.status, 400);

  // Scenario 5: Forgot Password OTP + brute-force rejection + expired OTP rejection + valid reset
  const forgotSend = await postJson('/send-email-otp', {
    email: 'newuser@example.com',
    purpose: 'recovery',
  });
  assert.equal(forgotSend.status, 200);
  const recoveryOtp = sentEmails.at(-1)!.otp;

  // Incorrect OTP 5 times locks out
  for (let i = 0; i < 4; i++) {
    const badAttempt = await postJson('/reset-password-email-otp', {
      email: 'newuser@example.com',
      otp: recoveryOtp === '111111' ? '222222' : '111111',
      newPassword: 'UpdatedPass99',
    });
    assert.equal(badAttempt.status, 401);
  }
  const lockedAttempt = await postJson('/reset-password-email-otp', {
    email: 'newuser@example.com',
    otp: recoveryOtp === '111111' ? '222222' : '111111',
    newPassword: 'UpdatedPass99',
  });
  assert.equal(lockedAttempt.status, 429);

  // Backdate cooldown and issue a fresh recovery OTP, then expire it to verify expiration rejection
  db.prepare('DELETE FROM email_otp_codes WHERE email = ?').run('newuser@example.com');
  const forgotSend2 = await postJson('/send-email-otp', {
    email: 'newuser@example.com',
    purpose: 'recovery',
  });
  assert.equal(forgotSend2.status, 200);
  const recoveryOtp2 = sentEmails.at(-1)!.otp;
  db.prepare("UPDATE email_otp_codes SET expires_at = ? WHERE email = ? AND purpose = 'recovery'").run(
    Date.now() - 1000,
    'newuser@example.com'
  );
  const expiredReset = await postJson('/reset-password-email-otp', {
    email: 'newuser@example.com',
    otp: recoveryOtp2,
    newPassword: 'UpdatedPass99',
  });
  assert.equal(expiredReset.status, 400);
  assert.equal(expiredReset.json.code, 'OTP_EXPIRED');

  // Fresh recovery OTP -> complete reset -> login with new password
  const forgotSend3 = await postJson('/send-email-otp', {
    email: 'newuser@example.com',
    purpose: 'recovery',
  });
  assert.equal(forgotSend3.status, 200);
  const recoveryOtp3 = sentEmails.at(-1)!.otp;

  const validReset = await postJson('/reset-password-email-otp', {
    email: 'newuser@example.com',
    otp: recoveryOtp3,
    newPassword: 'UpdatedPass99',
  });
  assert.equal(validReset.status, 200);
  assert.ok(typeof validReset.json.token === 'string');

  const loginWithNewPass = await postJson('/login', {
    identifier: 'newuser@example.com',
    password: 'UpdatedPass99',
  });
  assert.equal(loginWithNewPass.status, 200);

  // Scenario 6: Never report OTP sent when Brevo stays down (persistent 503) & do not save orphan OTP
  brevoHandler = async () => new Response('Service Unavailable', { status: 503 });
  const failedSend = await postJson('/send-email-otp', {
    email: 'outage@example.com',
    purpose: 'login',
  });
  assert.equal(failedSend.status, 503);
  assert.equal(failedSend.json.ok, undefined);
  const orphanRow = db.prepare('SELECT id FROM email_otp_codes WHERE email = ?').get('outage@example.com');
  assert.equal(orphanRow, undefined);

  // Also ensure API key / plaintext OTP is never persisted in security_logs
  const logs = db.prepare('SELECT details FROM security_logs').all() as Array<{ details: string }>;
  for (const l of logs) {
    assert.ok(!l.details.includes('xkeysib-integration-secret-key'));
    assert.ok(!/\b\d{6}\b/.test(l.details));
    assert.ok(!l.details.includes('newuser@example.com'));
  }
});
