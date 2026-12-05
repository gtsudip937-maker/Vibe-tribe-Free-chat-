import { Router } from 'express';
import crypto from 'node:crypto';
import express from 'express';
import { db } from '../db.ts';
import {
  requireAuth,
  recordSecurityEvent,
  sanitizeUserPublic,
  syncExpiredSubscriptions,
  type AuthedRequest,
  type AuthUser,
} from '../authUtils.ts';
import { createNotification, sendToUser } from '../ws.ts';
import {
  PREMIUM_BENEFITS,
  computeSubscriptionPeriod,
  getRemainingDays,
  isSubscriptionActive,
  isValidSubscriptionPlanId,
} from '../../src/lib/subscriptions.ts';
import { validateManualPaytmSubmission } from '../../src/lib/security.ts';

export const OFFICIAL_PAYTM_QR_SQUARE_URL = '/assets/payments/paytm_qr_square.jpg';
export const OFFICIAL_PAYTM_QR_URL = '/assets/payments/paytm_qr_full.jpg';

export const paymentsRouter = Router();

export interface DbSubscriptionPlan {
  id: string;
  name: string;
  subtitle: string;
  duration_days: number;
  price_inr: number;
  highlight: string;
  sort_order: number;
  active: number;
  updated_at: number;
}

export function getSubscriptionPlans() {
  const rows = db
    .prepare('SELECT * FROM subscription_plans ORDER BY sort_order ASC')
    .all() as unknown as DbSubscriptionPlan[];
  return rows.map((p) => ({
    id: p.id,
    name: p.name,
    subtitle: p.subtitle,
    durationDays: p.duration_days,
    priceInr: p.price_inr,
    highlight: (p.highlight === 'POPULAR' || p.highlight === 'BEST DEAL' ? p.highlight : null) as
      | 'POPULAR'
      | 'BEST DEAL'
      | null,
    sortOrder: p.sort_order,
    active: Boolean(p.active),
  }));
}

function getRazorpayConfig() {
  const keyId = process.env.RAZORPAY_KEY_ID?.trim();
  const keySecret = process.env.RAZORPAY_KEY_SECRET?.trim();
  const webhookSecret = process.env.RAZORPAY_WEBHOOK_SECRET?.trim();
  return { keyId, keySecret, webhookSecret };
}

export function getManualPaymentSettings() {
  const row = db
    .prepare("SELECT upi_id, payee_name, qr_image_url, instructions, updated_at FROM payment_settings WHERE id = 'default'")
    .get() as
    | {
        upi_id: string;
        payee_name: string;
        qr_image_url: string;
        instructions: string;
        updated_at: number;
      }
    | undefined;

  const upiId = (row?.upi_id || process.env.MANUAL_UPI_ID || 'sudip0007@ptyes').trim();
  const payeeName = (row?.payee_name || process.env.MANUAL_PAYEE_NAME || 'Sudip Dutta').trim();
  const rawQr = (row?.qr_image_url || '').trim();
  const qrImageUrl = rawQr && rawQr !== '/owner-upi-qr.png' ? rawQr : OFFICIAL_PAYTM_QR_SQUARE_URL;
  const qrAlternateUrl =
    qrImageUrl === OFFICIAL_PAYTM_QR_URL ? OFFICIAL_PAYTM_QR_SQUARE_URL : OFFICIAL_PAYTM_QR_URL;
  const instructions =
    row?.instructions ||
    'Scan this Paytm QR code (or pay to sudip0007@ptyes), enter the exact plan amount, and submit your UTR number + optional screenshot for Owner bank verification.';

  return {
    upiId,
    payeeName,
    qrImageUrl,
    qrAlternateUrl,
    instructions,
    configured: Boolean(qrImageUrl || upiId),
  };
}

export function activateVerifiedSubscriptionForUser(
  userId: string,
  planId: string,
  orderId: string,
  paymentId: string,
  reviewerId?: string,
  ownerNote?: string
) {
  const now = Date.now();
  syncExpiredSubscriptions(userId);

  // Prevent duplicate activation for the exact same order_id or payment_id
  const existingOrderSub = db
    .prepare('SELECT id FROM user_subscriptions WHERE order_id = ?')
    .get(orderId) as { id: string } | undefined;
  if (existingOrderSub) {
    return;
  }
  if (paymentId) {
    const existingPaymentSub = db
      .prepare("SELECT id FROM user_subscriptions WHERE payment_id = ? AND payment_id != ''")
      .get(paymentId) as { id: string } | undefined;
    if (existingPaymentSub) {
      return;
    }
  }

  const effectivePlanId = isValidSubscriptionPlanId(planId) ? planId : 'monthly';
  const plan = db
    .prepare('SELECT * FROM subscription_plans WHERE id = ?')
    .get(effectivePlanId) as unknown as DbSubscriptionPlan | undefined;

  const planName = plan?.name || 'Monthly';
  const durationDays = plan?.duration_days || 30;
  const priceInr = plan?.price_inr || 49;

  const currentUser = db
    .prepare('SELECT premium_expires_at, premium_started_at FROM users WHERE id = ?')
    .get(userId) as { premium_expires_at: number | null; premium_started_at: number | null } | undefined;

  const prevActiveSub = db
    .prepare(
      "SELECT id, renewed_count, expires_at FROM user_subscriptions WHERE user_id = ? AND status = 'active' ORDER BY expires_at DESC LIMIT 1"
    )
    .get(userId) as { id: string; renewed_count: number; expires_at: number } | undefined;

  const currentExpiry = Math.max(currentUser?.premium_expires_at || 0, prevActiveSub?.expires_at || 0);
  const { startedAt, expiresAt } = computeSubscriptionPeriod(durationDays, currentExpiry || null, now);
  const effectiveStartedAt =
    currentExpiry > now && currentUser?.premium_started_at ? currentUser.premium_started_at : startedAt;
  const priorHistoryCount = (
    db.prepare('SELECT COUNT(*) as c FROM user_subscriptions WHERE user_id = ?').get(userId) as { c: number }
  ).c;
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

  const subId = `sub_${crypto.randomUUID()}`;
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

  const expiryStr = new Date(expiresAt).toLocaleDateString('en-IN', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
  createNotification(
    userId,
    reviewerId || null,
    'payment',
    'VIBE TRIBE Premium Active',
    `Your ${planName} (${durationDays} Days) subscription is active until ${expiryStr}. Your Premium Blue Badge is live!`
  );

  const freshUser = db.prepare('SELECT * FROM users WHERE id = ?').get(userId) as unknown as AuthUser | undefined;
  if (freshUser) {
    sendToUser(userId, 'user:entitlements_updated', {
      purpose: 'premium_subscription',
      planId: effectivePlanId,
      user: sanitizeUserPublic(freshUser, true),
    });
  }
}

export function unlockFeatureForUser(
  userId: string,
  purpose: string,
  orderId: string,
  paymentId: string,
  reviewerId?: string,
  ownerNote?: string,
  planIdHint?: string
) {
  if (purpose === 'premium_subscription' || purpose === 'premium_membership') {
    activateVerifiedSubscriptionForUser(
      userId,
      planIdHint || 'monthly',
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

  if (purpose === 'chat_call_unlock') {
    db.prepare('UPDATE users SET chat_call_unlocked = 1 WHERE id = ?').run(userId);
  }
}

paymentsRouter.get('/catalog', (_req, res) => {
  const items = db.prepare('SELECT * FROM premium_items ORDER BY created_at ASC').all();
  const { keyId, keySecret } = getRazorpayConfig();
  const subscriptionPlans = getSubscriptionPlans();
  res.json({
    items,
    subscriptionPlans,
    benefits: PREMIUM_BENEFITS,
    gatewayConfigured: Boolean(keyId && keySecret),
    manualPayment: getManualPaymentSettings(),
    supportedMethods: ['Paytm QR (UPI)', 'GPay / PhonePe', 'UTR Verification'],
  });
});

paymentsRouter.get('/manual-settings', (_req, res) => {
  res.json({ manualPayment: getManualPaymentSettings() });
});

paymentsRouter.get('/subscription-status', requireAuth, (req: AuthedRequest, res) => {
  const userId = req.user!.id;
  syncExpiredSubscriptions(userId);

  const freshUser = db.prepare('SELECT * FROM users WHERE id = ?').get(userId) as unknown as AuthUser;
  const rows = db
    .prepare('SELECT * FROM user_subscriptions WHERE user_id = ? ORDER BY created_at DESC LIMIT 30')
    .all(userId) as Array<{
    id: string;
    user_id: string;
    plan_id: string;
    plan_name: string;
    price_inr: number;
    duration_days: number;
    status: 'active' | 'expired' | 'cancelled' | 'suspended';
    started_at: number;
    expires_at: number;
    renewed_count: number;
    order_id: string;
    payment_id: string;
    cancelled_by: string | null;
    cancel_reason: string;
    created_at: number;
    updated_at: number;
  }>;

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
    updatedAt: r.updated_at,
  }));

  const now = Date.now();
  const activeSub =
    history.find((s) => isSubscriptionActive(s.expiresAt, s.status, now)) || null;
  const latestSub = activeSub || history[0] || null;
  const isPrem = Boolean(
    freshUser.is_premium && (!freshUser.premium_expires_at || freshUser.premium_expires_at > now)
  );
  const remainingDays = isPrem
    ? getRemainingDays(activeSub?.expiresAt ?? freshUser.premium_expires_at, now)
    : 0;
  const { keyId, keySecret } = getRazorpayConfig();

  res.json({
    user: sanitizeUserPublic(freshUser, true),
    isPremium: isPrem,
    blueBadgeActive: isPrem,
    membershipStatus: isPrem ? 'active' : latestSub?.status === 'cancelled' || latestSub?.status === 'suspended' ? latestSub.status : 'expired',
    activeSubscription: activeSub,
    latestSubscription: latestSub,
    remainingDays,
    history,
    subscriptionPlans: getSubscriptionPlans(),
    benefits: PREMIUM_BENEFITS,
    gatewayConfigured: Boolean(keyId && keySecret),
    manualPayment: getManualPaymentSettings(),
  });
});

// Temporary Manual Paytm QR Submission -> creates a PENDING request for Owner verification ONLY.
// NEVER unlocks premium until Owner manually verifies real Paytm/Bank credit and approves.
paymentsRouter.post('/manual-submit', requireAuth, (req: AuthedRequest, res) => {
  const user = req.user!;
  const { planId, amountInr, utr, utrReference, payerUpiId, screenshotUrl } = req.body as {
    planId?: string;
    amountInr?: number | string;
    utr?: string;
    utrReference?: string;
    payerUpiId?: string;
    screenshotUrl?: string;
  };

  const resolvedPlanId = planId && isValidSubscriptionPlanId(planId) ? planId : null;
  if (!resolvedPlanId) {
    res.status(400).json({ error: 'Select a valid VIBE TRIBE Premium subscription plan.' });
    return;
  }

  const plan = db
    .prepare('SELECT * FROM subscription_plans WHERE id = ? AND active = 1')
    .get(resolvedPlanId) as unknown as DbSubscriptionPlan | undefined;

  if (!plan) {
    res.status(404).json({ error: 'Selected subscription plan is currently unavailable.' });
    return;
  }

  const check = validateManualPaytmSubmission({
    amountInr: Number(amountInr),
    expectedPriceInr: plan.price_inr,
    utr: String(utr || utrReference || ''),
    payerUpiId: payerUpiId ? String(payerUpiId) : '',
    screenshotUrl: screenshotUrl ? String(screenshotUrl) : '',
  });

  if (!check.valid || !check.cleanUtr || !check.amountInr) {
    res.status(400).json({ error: check.error || 'Invalid Paytm payment details.' });
    return;
  }

  const existingUtr = db
    .prepare(
      "SELECT id, status FROM transactions WHERE utr_reference = ? AND status IN ('pending', 'pending_approval', 'verified') LIMIT 1"
    )
    .get(check.cleanUtr) as { id: string; status: string } | undefined;

  if (existingUtr) {
    res.status(409).json({
      error:
        existingUtr.status === 'verified'
          ? 'This UTR number has already been verified and redeemed.'
          : 'A payment request with this UTR number is already pending Owner verification.',
    });
    return;
  }

  const now = Date.now();
  const txnId = `txn_${crypto.randomUUID()}`;
  const orderId = `PAYTM_${now}_${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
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
    check.cleanPayerUpi || '',
    check.cleanScreenshotUrl || '',
    now
  );

  // Notify Owner(s) for real bank credit check (never auto-activates premium)
  const owners = db.prepare("SELECT id FROM users WHERE role = 'owner'").all() as Array<{ id: string }>;
  for (const owner of owners) {
    createNotification(
      owner.id,
      user.id,
      'payment',
      'New Paytm Payment Request',
      `@${user.username} submitted ₹${check.amountInr} (${plan.name}) · UTR ${check.cleanUtr}. Check Paytm/Bank before approving.`
    );
    sendToUser(owner.id, 'owner:payment_request', {
      txnId,
      userId: user.id,
      username: user.username,
      planId: plan.id,
      amountInr: check.amountInr,
      utr: check.cleanUtr,
    });
  }

  recordSecurityEvent(
    user.id,
    'manual_paytm_submitted',
    req.ip,
    `Pending Paytm QR request ₹${check.amountInr} (${plan.id}) UTR ${check.cleanUtr}`
  );

  const createdTxn = db.prepare('SELECT * FROM transactions WHERE id = ?').get(txnId);
  res.status(201).json({
    submitted: true,
    status: 'pending',
    message:
      'Payment details submitted! Your Premium will activate immediately once Admin verifies actual credit in Paytm / bank.',
    transaction: createdTxn,
  });
});

paymentsRouter.post('/create-order', requireAuth, async (req: AuthedRequest, res) => {
  const user = req.user!;
  const { planId, purpose } = req.body as {
    planId?: string;
    purpose?: string;
  };

  const resolvedPlanId =
    planId && isValidSubscriptionPlanId(planId)
      ? planId
      : purpose === 'premium_membership'
        ? 'monthly'
        : null;

  if (!resolvedPlanId) {
    res.status(400).json({ error: 'Select a valid VIBE TRIBE Premium subscription plan.' });
    return;
  }

  const plan = db
    .prepare('SELECT * FROM subscription_plans WHERE id = ? AND active = 1')
    .get(resolvedPlanId) as unknown as DbSubscriptionPlan | undefined;

  if (!plan) {
    res.status(404).json({ error: 'Selected subscription plan is currently unavailable.' });
    return;
  }

  const { keyId, keySecret } = getRazorpayConfig();
  if (!keyId || !keySecret) {
    res.status(503).json({
      code: 'PAYMENT_NOT_CONFIGURED',
      error:
        'Online payment gateway (RAZORPAY_KEY_ID & RAZORPAY_KEY_SECRET) is not configured on the server yet. Add your Razorpay API credentials in environment variables to accept live UPI, Google Pay & PhonePe payments.',
    });
    return;
  }

  const amountPaise = Math.max(100, Math.round(plan.price_inr * 100));
  const authHeader = Buffer.from(`${keyId}:${keySecret}`).toString('base64');

  try {
    const rzpRes = await fetch('https://api.razorpay.com/v1/orders', {
      method: 'POST',
      headers: {
        Authorization: `Basic ${authHeader}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        amount: amountPaise,
        currency: 'INR',
        receipt: `vt_${resolvedPlanId}_${Date.now()}`,
        notes: {
          userId: user.id,
          planId: resolvedPlanId,
          durationDays: String(plan.duration_days),
          purpose: 'premium_subscription',
        },
      }),
    });

    if (!rzpRes.ok) {
      const errText = await rzpRes.text();
      res.status(502).json({ error: `Payment order creation failed: ${errText}` });
      return;
    }

    const orderData = (await rzpRes.json()) as { id: string; amount: number; currency: string };
    db.prepare(
      `INSERT INTO transactions (
         id, user_id, order_id, purpose, plan_id, duration_days,
         amount_paise, currency, status, gateway, payment_method, created_at
       ) VALUES (?, ?, ?, 'premium_subscription', ?, ?, ?, 'INR', 'pending', 'razorpay', 'razorpay_upi', ?)`
    ).run(
      `txn_${crypto.randomUUID()}`,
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
      durationDays: plan.duration_days,
    });
  } catch (err) {
    res.status(502).json({
      error: err instanceof Error ? err.message : 'Unable to reach Razorpay Orders API.',
    });
  }
});

paymentsRouter.post('/verify', requireAuth, async (req: AuthedRequest, res) => {
  const { razorpay_order_id, razorpay_payment_id, razorpay_signature } = req.body as {
    razorpay_order_id?: string;
    razorpay_payment_id?: string;
    razorpay_signature?: string;
  };

  if (!razorpay_order_id || !razorpay_payment_id || !razorpay_signature) {
    res.status(400).json({ error: 'Missing payment verification fields.' });
    return;
  }

  const { keyId, keySecret } = getRazorpayConfig();
  if (!keyId || !keySecret) {
    res.status(503).json({ error: 'Payment gateway credentials not configured on server.' });
    return;
  }

  const txn = db
    .prepare('SELECT * FROM transactions WHERE order_id = ? AND user_id = ?')
    .get(razorpay_order_id, req.user!.id) as
    | {
        id: string;
        user_id: string;
        purpose: string;
        plan_id: string;
        duration_days: number;
        status: string;
        amount_paise: number;
      }
    | undefined;

  if (!txn) {
    res.status(404).json({ error: 'Transaction order not found.' });
    return;
  }

  // Prevent duplicate subscription activation from repeated verifications
  if (txn.status === 'verified') {
    const freshUser = db.prepare('SELECT * FROM users WHERE id = ?').get(req.user!.id) as unknown as AuthUser;
    res.json({ verified: true, duplicate: true, user: sanitizeUserPublic(freshUser, true) });
    return;
  }

  const duplicatePaymentId = db
    .prepare("SELECT id FROM transactions WHERE payment_id = ? AND status = 'verified'")
    .get(razorpay_payment_id);
  if (duplicatePaymentId) {
    res.status(409).json({ error: 'This payment reference has already been verified and applied.' });
    return;
  }

  const expectedSig = crypto
    .createHmac('sha256', keySecret)
    .update(`${razorpay_order_id}|${razorpay_payment_id}`)
    .digest('hex');

  const sigBuf = Buffer.from(razorpay_signature, 'utf8');
  const expBuf = Buffer.from(expectedSig, 'utf8');
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    db.prepare("UPDATE transactions SET status = 'failed' WHERE order_id = ?").run(razorpay_order_id);
    recordSecurityEvent(req.user!.id, 'payment_signature_failed', req.ip, `Bad signature for ${razorpay_order_id}`);
    res.status(400).json({ error: 'Payment signature verification failed. Premium remains locked.' });
    return;
  }

  // Server-side gateway confirmation via Razorpay Payments API
  const authHeader = Buffer.from(`${keyId}:${keySecret}`).toString('base64');
  const pmtRes = await fetch(
    `https://api.razorpay.com/v1/payments/${encodeURIComponent(razorpay_payment_id)}`,
    { headers: { Authorization: `Basic ${authHeader}` } }
  );
  if (!pmtRes.ok) {
    res.status(502).json({ error: 'Unable to confirm payment status with payment gateway.' });
    return;
  }

  const pmtData = (await pmtRes.json()) as {
    status?: string;
    order_id?: string;
    amount?: number;
    method?: string;
  };
  if (
    pmtData.order_id !== razorpay_order_id ||
    pmtData.amount !== txn.amount_paise ||
    (pmtData.status !== 'captured' && pmtData.status !== 'authorized')
  ) {
    db.prepare("UPDATE transactions SET status = 'failed', raw_event_json = ? WHERE order_id = ?").run(
      JSON.stringify(pmtData),
      razorpay_order_id
    );
    res.status(400).json({ error: 'Payment was not captured by gateway. Premium remains locked.' });
    return;
  }

  if (pmtData.method) {
    db.prepare('UPDATE transactions SET payment_method = ?, raw_event_json = ? WHERE order_id = ?').run(
      pmtData.method,
      JSON.stringify(pmtData),
      razorpay_order_id
    );
  }

  unlockFeatureForUser(
    req.user!.id,
    txn.purpose,
    razorpay_order_id,
    razorpay_payment_id,
    undefined,
    `Verified via Razorpay (${pmtData.method || 'UPI'})`,
    txn.plan_id || 'monthly'
  );
  recordSecurityEvent(req.user!.id, 'premium_payment_verified', req.ip, `Verified ${txn.plan_id} (${razorpay_payment_id})`);

  const freshUser = db.prepare('SELECT * FROM users WHERE id = ?').get(req.user!.id) as unknown as AuthUser;
  res.json({ verified: true, user: sanitizeUserPublic(freshUser, true) });
});

// Signed Razorpay Webhook handler (mounted with express.raw in server.ts)
export const razorpayWebhookHandler = [
  express.raw({ type: 'application/json' }),
  (req: express.Request, res: express.Response) => {
    const { webhookSecret } = getRazorpayConfig();
    if (!webhookSecret) {
      res.status(503).json({ error: 'RAZORPAY_WEBHOOK_SECRET not configured.' });
      return;
    }

    const signature = req.headers['x-razorpay-signature'];
    if (typeof signature !== 'string' || !Buffer.isBuffer(req.body)) {
      res.status(400).json({ error: 'Invalid webhook payload or signature header.' });
      return;
    }

    const expected = crypto
      .createHmac('sha256', webhookSecret)
      .update(req.body)
      .digest('hex');

    const a = Buffer.from(signature, 'utf8');
    const b = Buffer.from(expected, 'utf8');
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
      res.status(401).json({ error: 'Invalid webhook signature.' });
      return;
    }

    const event = JSON.parse(req.body.toString('utf8')) as {
      event?: string;
      payload?: {
        payment?: {
          entity?: {
            id?: string;
            order_id?: string;
            amount?: number;
            method?: string;
            status?: string;
          };
        };
      };
    };

    const payment = event.payload?.payment?.entity;
    if (payment?.order_id) {
      const txn = db
        .prepare('SELECT * FROM transactions WHERE order_id = ?')
        .get(payment.order_id) as
        | { user_id: string; purpose: string; plan_id: string; amount_paise: number; status: string }
        | undefined;

      if (txn) {
        if (event.event === 'payment.captured' && txn.status !== 'verified') {
          if (typeof payment.amount === 'number' && payment.amount !== txn.amount_paise) {
            res.status(400).json({ error: 'Amount mismatch in webhook payload.' });
            return;
          }
          if (payment.method) {
            db.prepare('UPDATE transactions SET payment_method = ?, raw_event_json = ? WHERE order_id = ?').run(
              payment.method,
              JSON.stringify(event),
              payment.order_id
            );
          }
          unlockFeatureForUser(
            txn.user_id,
            txn.purpose,
            payment.order_id,
            payment.id || '',
            undefined,
            `Verified via Razorpay Webhook (${payment.method || 'gateway'})`,
            txn.plan_id || 'monthly'
          );
        } else if (event.event === 'payment.failed' && txn.status !== 'verified') {
          db.prepare(
            "UPDATE transactions SET status = 'failed', payment_id = ?, raw_event_json = ? WHERE order_id = ?"
          ).run(payment.id || '', JSON.stringify(event), payment.order_id);
        }
      }
    }

    res.json({ received: true });
  },
];

paymentsRouter.get('/history', requireAuth, (req: AuthedRequest, res) => {
  const rows = db
    .prepare('SELECT * FROM transactions WHERE user_id = ? ORDER BY created_at DESC LIMIT 50')
    .all(req.user!.id);
  res.json({ transactions: rows });
});
