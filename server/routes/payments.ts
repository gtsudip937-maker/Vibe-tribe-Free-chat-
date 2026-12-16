import { Router } from 'express';
import crypto from 'node:crypto';
import express from 'express';
import { db } from '../db.ts';
import {
  requireAuth,
  recordSecurityEvent,
  sanitizeUserPublic,
  syncExpiredSubscriptions,
  encryptSecret,
  decryptSecret,
  type AuthedRequest,
  type AuthUser,
} from '../authUtils.ts';
import { recordUserActivity } from '../activityUtils.ts';
import { createNotification, sendToUser } from '../ws.ts';
import {
  PREMIUM_BENEFITS,
  computeSubscriptionPeriod,
  getRemainingDays,
  isSubscriptionActive,
  isValidSubscriptionPlanId,
} from '../../src/lib/subscriptions.ts';
import { validateManualPaytmSubmission } from '../../src/lib/security.ts';
import {
  doesGatewayPaymentMatchOrder,
  doesVerifiedBankCreditMatchTransaction,
  generateAutoVerifyWebhookToken,
  normalizeUtrCode,
  parseBankCreditAlert,
} from '../../src/lib/paymentVerification.ts';
import {
  getGmailScannerStatus,
  getOwnerGmailImapConfig,
  runGmailPaymentInboxScan,
} from '../paymentEmailScanner.ts';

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

export function getRazorpayConfig() {
  const row = db
    .prepare(
      "SELECT razorpay_key_id, razorpay_key_secret_enc, razorpay_webhook_secret_enc FROM payment_settings WHERE id = 'default'"
    )
    .get() as
    | {
        razorpay_key_id?: string;
        razorpay_key_secret_enc?: string;
        razorpay_webhook_secret_enc?: string;
      }
    | undefined;

  const keyId = (process.env.RAZORPAY_KEY_ID || row?.razorpay_key_id || '').trim() || undefined;
  const keySecret =
    (process.env.RAZORPAY_KEY_SECRET || (row?.razorpay_key_secret_enc ? decryptSecret(row.razorpay_key_secret_enc) : '')).trim() ||
    undefined;
  const webhookSecret =
    (
      process.env.RAZORPAY_WEBHOOK_SECRET ||
      (row?.razorpay_webhook_secret_enc ? decryptSecret(row.razorpay_webhook_secret_enc) : '')
    ).trim() || undefined;
  return { keyId, keySecret, webhookSecret };
}

export function getOrCreateAutoVerifySecret(forceRegenerate = false): string {
  if (!forceRegenerate && process.env.AUTO_PAYMENT_WEBHOOK_SECRET?.trim()) {
    return process.env.AUTO_PAYMENT_WEBHOOK_SECRET.trim();
  }
  const row = db
    .prepare("SELECT auto_verify_secret_enc FROM payment_settings WHERE id = 'default'")
    .get() as { auto_verify_secret_enc?: string } | undefined;
  const existing = !forceRegenerate && row?.auto_verify_secret_enc ? decryptSecret(row.auto_verify_secret_enc).trim() : '';
  if (existing) return existing;

  const fresh = generateAutoVerifyWebhookToken();
  const enc = encryptSecret(fresh);
  db.prepare(
    `INSERT INTO payment_settings (id, auto_verify_secret_enc, auto_verify_enabled, updated_at)
     VALUES ('default', ?, 1, ?)
     ON CONFLICT(id) DO UPDATE SET
       auto_verify_secret_enc = excluded.auto_verify_secret_enc,
       updated_at = excluded.updated_at`
  ).run(enc, Date.now());
  return fresh;
}

export function getPaymentAutoVerifyStatus() {
  const row = db
    .prepare(
      "SELECT razorpay_key_id, razorpay_key_secret_enc, razorpay_webhook_secret_enc, auto_verify_secret_enc, auto_verify_enabled FROM payment_settings WHERE id = 'default'"
    )
    .get() as
    | {
        razorpay_key_id?: string;
        razorpay_key_secret_enc?: string;
        razorpay_webhook_secret_enc?: string;
        auto_verify_secret_enc?: string;
        auto_verify_enabled?: number;
      }
    | undefined;

  const { keyId, keySecret, webhookSecret } = getRazorpayConfig();
  const bankSecret = getOrCreateAutoVerifySecret(false);
  const maskedBankSecret = bankSecret.length > 10 ? `${bankSecret.slice(0, 6)}••••${bankSecret.slice(-4)}` : '••••••••';

  const recentBankCredits = db
    .prepare(
      'SELECT id, utr_reference, amount_inr, payer_upi_id, source, matched_order_id, matched_user_id, received_at, redeemed_at FROM verified_bank_credits ORDER BY received_at DESC LIMIT 30'
    )
    .all();

  const gmailCfg = getOwnerGmailImapConfig();
  return {
    autoVerifyEnabled: row?.auto_verify_enabled !== 0,
    gatewayConfigured: Boolean(keyId && keySecret),
    razorpayKeyId: keyId || '',
    hasRazorpaySecret: Boolean(keySecret),
    hasRazorpayWebhookSecret: Boolean(webhookSecret),
    webhookPath: '/api/payments/bank-credit-webhook',
    razorpayWebhookPath: '/api/payments/webhook',
    maskedBankWebhookSecret: maskedBankSecret,
    recentBankCredits,
    gmailPaymentVerifyEnabled: gmailCfg.enabled,
    trustedPaymentSenders: gmailCfg.trustedSendersRaw,
    gmailScanner: getGmailScannerStatus(),
  };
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
    'Scan this Paytm QR code (or pay to sudip0007@ptyes), enter the exact plan amount, and submit your UTR number + optional screenshot for instant auto-verification.';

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

  recordUserActivity({
    userId,
    category: 'account',
    action: 'subscription_purchased',
    title: `Activated ${planName} Premium`,
    details: `₹${priceInr} (${durationDays} Days) · ${ownerNote || `Order ${orderId}`}`,
    targetId: orderId,
    targetType: 'subscription',
  });

  const freshUser = db.prepare('SELECT * FROM users WHERE id = ?').get(userId) as unknown as AuthUser | undefined;
  if (freshUser) {
    const cleanUser = sanitizeUserPublic(freshUser, true);
    sendToUser(userId, 'user:entitlements_updated', {
      purpose: 'premium_subscription',
      planId: effectivePlanId,
      orderId,
      user: cleanUser,
    });
    sendToUser(userId, 'user:payment_verified', {
      orderId,
      planId: effectivePlanId,
      planName,
      user: cleanUser,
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

export async function tryAutoVerifyWithBankCreditOrGateway(txnIdOrOrderId: string): Promise<{
  verified: boolean;
  method: 'bank_credit_auto_match' | 'razorpay_api' | null;
  note?: string;
}> {
  const cfgRow = db
    .prepare("SELECT auto_verify_enabled FROM payment_settings WHERE id = 'default'")
    .get() as { auto_verify_enabled?: number } | undefined;
  if (cfgRow && cfgRow.auto_verify_enabled === 0) {
    return { verified: false, method: null };
  }

  const txn = db
    .prepare('SELECT * FROM transactions WHERE id = ? OR order_id = ? LIMIT 1')
    .get(txnIdOrOrderId, txnIdOrOrderId) as
    | {
        id: string;
        user_id: string;
        order_id: string;
        payment_id: string;
        purpose: string;
        plan_id: string;
        duration_days: number;
        amount_paise: number;
        submitted_amount_inr: number;
        status: string;
        gateway: string;
        utr_reference: string;
      }
    | undefined;

  if (!txn) return { verified: false, method: null };
  if (txn.status === 'verified') return { verified: true, method: 'bank_credit_auto_match' };
  if (txn.status !== 'pending' && txn.status !== 'pending_approval') {
    return { verified: false, method: null };
  }

  const effectivePlanId = isValidSubscriptionPlanId(txn.plan_id) ? txn.plan_id : 'monthly';
  const plan = db
    .prepare('SELECT * FROM subscription_plans WHERE id = ?')
    .get(effectivePlanId) as unknown as DbSubscriptionPlan | undefined;
  const expectedPriceInr = plan?.price_inr || Math.round((txn.amount_paise || 0) / 100);
  const expectedPaise = Math.max(100, Math.round(expectedPriceInr * 100));

  // 1. Check verified incoming Bank / Paytm credit ledger by exact UTR + exact plan amount
  if (txn.utr_reference) {
    const cleanUtr = normalizeUtrCode(txn.utr_reference);
    const credit = db
      .prepare('SELECT * FROM verified_bank_credits WHERE utr_reference = ? AND redeemed_at IS NULL LIMIT 1')
      .get(cleanUtr) as
      | {
          id: string;
          utr_reference: string;
          amount_inr: number;
          payer_upi_id: string;
          source: string;
        }
      | undefined;

    if (
      credit &&
      doesVerifiedBankCreditMatchTransaction({
        creditAmountInr: credit.amount_inr,
        creditUtr: credit.utr_reference,
        expectedPriceInr,
        submittedUtr: txn.utr_reference,
      })
    ) {
      const redeemNow = Date.now();
      const redeemRes = db
        .prepare(
          'UPDATE verified_bank_credits SET redeemed_at = ?, matched_order_id = ?, matched_user_id = ? WHERE id = ? AND redeemed_at IS NULL'
        )
        .run(redeemNow, txn.order_id, txn.user_id, credit.id);

      if (redeemRes.changes > 0) {
        const note = `Auto-verified real bank credit (₹${credit.amount_inr}, UTR ${credit.utr_reference} via ${credit.source})`;
        unlockFeatureForUser(
          txn.user_id,
          txn.purpose,
          txn.order_id,
          credit.utr_reference,
          undefined,
          note,
          effectivePlanId
        );
        recordSecurityEvent(
          txn.user_id,
          'payment_auto_verified',
          '',
          `Auto-approved ${effectivePlanId} for UTR ${credit.utr_reference} (₹${credit.amount_inr})`
        );
        return { verified: true, method: 'bank_credit_auto_match', note };
      }
    }

    // 1b. If not yet in DB ledger, trigger Owner Gmail Inbox scan (throttled every ~10s)
    //     so incoming PhonePe / Bank email notifications auto-verify seamlessly.
    const emailScan = await scanGmailPaymentInboxNow(false);
    if (!emailScan.skipped && emailScan.matchedOrdersCount > 0) {
      const updatedTxn = db
        .prepare('SELECT status, owner_note FROM transactions WHERE id = ?')
        .get(txn.id) as { status: string; owner_note?: string } | undefined;
      if (updatedTxn?.status === 'verified') {
        return {
          verified: true,
          method: 'bank_credit_auto_match',
          note: updatedTxn.owner_note || 'Auto-verified via Owner Gmail payment alert',
        };
      }
    }
  }

  // 2. Check live Razorpay Orders / Payments API if gateway credentials are configured
  const { keyId, keySecret } = getRazorpayConfig();
  if (keyId && keySecret) {
    const authHeader = Buffer.from(`${keyId}:${keySecret}`).toString('base64');
    try {
      if (txn.gateway === 'razorpay' && txn.order_id.startsWith('order_')) {
        const orderPmtRes = await fetch(
          `https://api.razorpay.com/v1/orders/${encodeURIComponent(txn.order_id)}/payments`,
          { headers: { Authorization: `Basic ${authHeader}` } }
        );
        if (orderPmtRes.ok) {
          const payload = (await orderPmtRes.json()) as {
            items?: Array<{
              id?: string;
              order_id?: string;
              amount?: number;
              currency?: string;
              status?: string;
              method?: string;
            }>;
          };
          const matchedPmt = (payload.items || []).find((p) =>
            doesGatewayPaymentMatchOrder({
              gatewayStatus: p.status,
              gatewayOrderId: p.order_id,
              gatewayAmountPaise: p.amount,
              gatewayCurrency: p.currency,
              expectedOrderId: txn.order_id,
              expectedAmountPaise: expectedPaise,
            })
          );
          if (matchedPmt?.id) {
            const note = `Auto-verified via Razorpay Orders API (${matchedPmt.method || 'UPI'})`;
            db.prepare('UPDATE transactions SET payment_method = ?, raw_event_json = ? WHERE id = ?').run(
              matchedPmt.method || 'razorpay',
              JSON.stringify(matchedPmt),
              txn.id
            );
            unlockFeatureForUser(
              txn.user_id,
              txn.purpose,
              txn.order_id,
              matchedPmt.id,
              undefined,
              note,
              effectivePlanId
            );
            return { verified: true, method: 'razorpay_api', note };
          }
        }
      } else if (txn.utr_reference) {
        const cleanUtr = normalizeUtrCode(txn.utr_reference);
        const recentPmtRes = await fetch('https://api.razorpay.com/v1/payments?count=25', {
          headers: { Authorization: `Basic ${authHeader}` },
        });
        if (recentPmtRes.ok) {
          const payload = (await recentPmtRes.json()) as {
            items?: Array<{
              id?: string;
              amount?: number;
              currency?: string;
              status?: string;
              method?: string;
              acquirer_data?: {
                rrn?: string;
                upi_transaction_id?: string;
              };
            }>;
          };
          const matchedRrn = (payload.items || []).find((p) => {
            const st = (p.status || '').toLowerCase();
            if (st !== 'captured' && st !== 'authorized') return false;
            if (p.amount !== expectedPaise) return false;
            if (p.currency && p.currency.toUpperCase() !== 'INR') return false;
            const rrn = normalizeUtrCode(p.acquirer_data?.rrn || '');
            const upiTxnId = normalizeUtrCode(p.acquirer_data?.upi_transaction_id || '');
            return (rrn && rrn === cleanUtr) || (upiTxnId && upiTxnId === cleanUtr);
          });
          if (matchedRrn?.id) {
            const note = `Auto-verified UPI RRN via Razorpay (${matchedRrn.id})`;
            db.prepare('UPDATE transactions SET payment_method = ?, raw_event_json = ? WHERE id = ?').run(
              matchedRrn.method || 'upi',
              JSON.stringify(matchedRrn),
              txn.id
            );
            unlockFeatureForUser(
              txn.user_id,
              txn.purpose,
              txn.order_id,
              matchedRrn.id,
              undefined,
              note,
              effectivePlanId
            );
            return { verified: true, method: 'razorpay_api', note };
          }
        }
      }
    } catch {
      // Non-fatal gateway probe failure; keep transaction pending safely
    }
  }

  return { verified: false, method: null };
}

export async function processVerifiedBankCredit(input: {
  utr: string;
  amountInr: number;
  payerUpi?: string;
  source?: string;
  rawPayload?: unknown;
}): Promise<{
  ok: boolean;
  error?: string;
  creditId?: string;
  utr?: string;
  amountInr?: number;
  autoApproved: boolean;
  matchedOrderId?: string;
  matchedUserId?: string;
}> {
  const cleanUtr = normalizeUtrCode(input.utr);
  const amountInr = Math.round(Number(input.amountInr));
  if (cleanUtr.length < 8) {
    return { ok: false, error: 'Valid UTR / Reference number (8+ chars) is required.', autoApproved: false };
  }
  if (!Number.isFinite(amountInr) || amountInr <= 0) {
    return { ok: false, error: 'Valid credited amount (INR) is required.', autoApproved: false };
  }

  const now = Date.now();
  const cleanUpi = (input.payerUpi || '').trim().toLowerCase().slice(0, 80);
  const source = (input.source || 'bank_webhook').trim().slice(0, 48);
  const existing = db
    .prepare('SELECT id, redeemed_at, matched_order_id, matched_user_id FROM verified_bank_credits WHERE utr_reference = ? LIMIT 1')
    .get(cleanUtr) as
    | { id: string; redeemed_at: number | null; matched_order_id: string; matched_user_id: string }
    | undefined;

  let creditId = existing?.id;
  if (existing && existing.redeemed_at) {
    return {
      ok: true,
      creditId: existing.id,
      utr: cleanUtr,
      amountInr,
      autoApproved: true,
      matchedOrderId: existing.matched_order_id,
      matchedUserId: existing.matched_user_id,
    };
  }

  if (!existing) {
    creditId = `crd_${crypto.randomUUID()}`;
    db.prepare(
      `INSERT INTO verified_bank_credits
         (id, utr_reference, amount_inr, payer_upi_id, source, raw_payload_json, received_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`
    ).run(creditId, cleanUtr, amountInr, cleanUpi, source, JSON.stringify(input.rawPayload || {}), now);
  }

  // Immediately scan pending transactions for an exact UTR + plan price match
  const pendingCandidates = db
    .prepare("SELECT id, order_id, user_id, utr_reference FROM transactions WHERE status IN ('pending', 'pending_approval')")
    .all() as Array<{ id: string; order_id: string; user_id: string; utr_reference: string }>;

  for (const cand of pendingCandidates) {
    if (normalizeUtrCode(cand.utr_reference) === cleanUtr) {
      const outcome = await tryAutoVerifyWithBankCreditOrGateway(cand.id);
      if (outcome.verified) {
        return {
          ok: true,
          creditId,
          utr: cleanUtr,
          amountInr,
          autoApproved: true,
          matchedOrderId: cand.order_id,
          matchedUserId: cand.user_id,
        };
      }
    }
  }

  // Notify owner(s) that bank credit was logged and is ready to auto-match when user submits UTR
  const owners = db.prepare("SELECT id FROM users WHERE role = 'owner'").all() as Array<{ id: string }>;
  for (const owner of owners) {
    sendToUser(owner.id, 'owner:payment_request', {
      type: 'bank_credit_logged',
      utr: cleanUtr,
      amountInr,
    });
  }

  return {
    ok: true,
    creditId,
    utr: cleanUtr,
    amountInr,
    autoApproved: false,
  };
}

export async function scanGmailPaymentInboxNow(force = false) {
  return runGmailPaymentInboxScan({
    force,
    reason: force ? 'owner_manual_scan' : 'auto_poll',
    onCreditFound: async (credit) => {
      const res = await processVerifiedBankCredit({
        utr: credit.utr,
        amountInr: credit.amountInr,
        payerUpi: credit.payerUpi,
        source: 'gmail_inbox_imap',
        rawPayload: {
          senderEmail: credit.senderEmail,
          subject: credit.subject,
          utrCandidates: credit.utrCandidates,
        },
      });
      return { autoApproved: res.autoApproved };
    },
  });
}

paymentsRouter.get('/catalog', (_req, res) => {
  const items = db.prepare('SELECT * FROM premium_items ORDER BY created_at ASC').all();
  const { keyId, keySecret } = getRazorpayConfig();
  const subscriptionPlans = getSubscriptionPlans();
  const autoStatus = getPaymentAutoVerifyStatus();
  res.json({
    items,
    subscriptionPlans,
    benefits: PREMIUM_BENEFITS,
    gatewayConfigured: Boolean(keyId && keySecret),
    autoVerifyEnabled: autoStatus.autoVerifyEnabled,
    manualPayment: getManualPaymentSettings(),
    supportedMethods: [
      'Direct FamPay / UPI App',
      'FamPay & Paytm QR + Auto-UTR Verify',
      'GPay / PhonePe / BHIM',
    ],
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
  const autoStatus = getPaymentAutoVerifyStatus();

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
    autoVerifyEnabled: autoStatus.autoVerifyEnabled,
    manualPayment: getManualPaymentSettings(),
  });
});

// Paytm QR / UPI Submission -> checks verified bank credit ledger & live payment gateway immediately.
// NEVER fakes approval: auto-unlocks ONLY when real bank credit / gateway capture matches exact amount & UTR.
paymentsRouter.post('/manual-submit', requireAuth, async (req: AuthedRequest, res) => {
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

  const cleanUtrNormalized = normalizeUtrCode(check.cleanUtr);
  const existingUtr = db
    .prepare(
      "SELECT id, status FROM transactions WHERE utr_reference = ? AND status IN ('pending', 'pending_approval', 'verified') LIMIT 1"
    )
    .get(cleanUtrNormalized) as { id: string; status: string } | undefined;

  if (existingUtr) {
    res.status(409).json({
      error:
        existingUtr.status === 'verified'
          ? 'This UTR number has already been verified and redeemed.'
          : 'A payment request with this UTR number is already pending verification.',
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
    cleanUtrNormalized,
    check.cleanPayerUpi || '',
    check.cleanScreenshotUrl || '',
    now
  );

  // Immediately run real bank-credit / payment-gateway auto-verification
  const autoCheck = await tryAutoVerifyWithBankCreditOrGateway(txnId);
  if (autoCheck.verified) {
    const freshUser = db.prepare('SELECT * FROM users WHERE id = ?').get(user.id) as unknown as AuthUser;
    const verifiedTxn = db.prepare('SELECT * FROM transactions WHERE id = ?').get(txnId);
    res.status(201).json({
      submitted: true,
      verified: true,
      autoApproved: true,
      status: 'verified',
      orderId,
      user: sanitizeUserPublic(freshUser, true),
      message: `Payment verified automatically! Your ${plan.name} (${plan.duration_days} Days) plan & Blue Badge are now active.`,
      transaction: verifiedTxn,
    });
    return;
  }

  // Not matched yet -> notify Owner(s) & keep polling / waiting for incoming bank credit alert
  const owners = db.prepare("SELECT id FROM users WHERE role = 'owner'").all() as Array<{ id: string }>;
  for (const owner of owners) {
    createNotification(
      owner.id,
      user.id,
      'payment',
      'New Paytm Payment Awaiting Auto/Bank Check',
      `@${user.username} submitted ₹${check.amountInr} (${plan.name}) · UTR ${cleanUtrNormalized}. Will auto-approve on bank credit match.`
    );
    sendToUser(owner.id, 'owner:payment_request', {
      txnId,
      userId: user.id,
      username: user.username,
      planId: plan.id,
      amountInr: check.amountInr,
      utr: cleanUtrNormalized,
    });
  }

  recordSecurityEvent(
    user.id,
    'manual_paytm_submitted',
    req.ip,
    `Pending Paytm QR request ₹${check.amountInr} (${plan.id}) UTR ${cleanUtrNormalized}`
  );

  const createdTxn = db.prepare('SELECT * FROM transactions WHERE id = ?').get(txnId);
  res.status(201).json({
    submitted: true,
    verified: false,
    autoApproved: false,
    status: 'pending',
    orderId,
    message:
      'Payment submitted! Live payment detection is verifying credit against your bank/Paytm account — your plan will activate automatically once matched.',
    transaction: createdTxn,
  });
});

// Live polling / manual re-check endpoint for a pending payment order
paymentsRouter.post('/verify-status/:orderId', requireAuth, async (req: AuthedRequest, res) => {
  const orderId = String(req.params.orderId || '').trim();
  const txn = db
    .prepare('SELECT * FROM transactions WHERE (order_id = ? OR id = ?) AND user_id = ? LIMIT 1')
    .get(orderId, orderId, req.user!.id) as
    | {
        id: string;
        order_id: string;
        status: string;
        owner_note: string;
        plan_id: string;
      }
    | undefined;

  if (!txn) {
    res.status(404).json({ error: 'Payment transaction not found.' });
    return;
  }

  if (txn.status === 'pending' || txn.status === 'pending_approval') {
    await tryAutoVerifyWithBankCreditOrGateway(txn.id);
  }

  const latest = db
    .prepare('SELECT id, order_id, status, owner_note, plan_id FROM transactions WHERE id = ?')
    .get(txn.id) as { id: string; order_id: string; status: string; owner_note: string; plan_id: string };

  const verified = latest.status === 'verified';
  const freshUser = verified
    ? (db.prepare('SELECT * FROM users WHERE id = ?').get(req.user!.id) as unknown as AuthUser | undefined)
    : undefined;

  res.json({
    orderId: latest.order_id,
    status: latest.status,
    verified,
    autoApproved: verified,
    planId: latest.plan_id,
    note: latest.owner_note || '',
    user: freshUser ? sanitizeUserPublic(freshUser, true) : undefined,
  });
});

// Authenticated Bank / Paytm SMS Credit Webhook (for MacroDroid / Tasker / SMS Forwarder / Payment Relay)
paymentsRouter.post('/bank-credit-webhook', async (req, res) => {
  const secret = getOrCreateAutoVerifySecret(false);
  const authHeader = String(req.headers.authorization || '');
  const bearerToken = authHeader.toLowerCase().startsWith('bearer ') ? authHeader.slice(7).trim() : '';
  const headerToken = String(req.headers['x-vibe-webhook-secret'] || bearerToken || '').trim();

  const a = Buffer.from(headerToken, 'utf8');
  const b = Buffer.from(secret, 'utf8');
  if (!headerToken || a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    res.status(401).json({ error: 'Invalid or missing webhook authorization secret.' });
    return;
  }

  const body = (req.body || {}) as {
    utr?: string;
    rrn?: string;
    amountInr?: number | string;
    amount?: number | string;
    payerUpi?: string;
    message?: string;
    text?: string;
    source?: string;
  };

  let utr = String(body.utr || body.rrn || '').trim();
  let amountInr = Number(body.amountInr ?? body.amount ?? 0);
  let payerUpi = String(body.payerUpi || '').trim();

  if ((!utr || !amountInr) && (body.message || body.text)) {
    const parsed = parseBankCreditAlert(String(body.message || body.text || ''));
    if (!utr && parsed.utr) utr = parsed.utr;
    if ((!Number.isFinite(amountInr) || amountInr <= 0) && parsed.amountInr) amountInr = parsed.amountInr;
    if (!payerUpi && parsed.payerUpi) payerUpi = parsed.payerUpi;
  }

  const result = await processVerifiedBankCredit({
    utr,
    amountInr,
    payerUpi,
    source: body.source || 'bank_webhook',
    rawPayload: body,
  });

  if (!result.ok) {
    res.status(400).json({ error: result.error });
    return;
  }

  res.status(200).json(result);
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
