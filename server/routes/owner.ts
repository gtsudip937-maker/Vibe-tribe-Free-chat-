import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import multer from 'multer';
import { Router } from 'express';
import crypto from 'node:crypto';
import { DATA_DIR, DB_FILE_PATH, UPLOADS_DIR, db, flushRemoteDbSync, getPersistenceStatus, getServerDeploymentConfig } from '../db.ts';
import {
  createAtomicBackupSnapshot,
  importRemoteDataFromPostgresUrl,
  restoreDbFromSqliteFile,
} from '../persistence.ts';
import { validatePostgresMigrateUrl } from '../../src/lib/backupValidation.ts';
import {
  requireOwner,
  recordSecurityEvent,
  sanitizeUserPublic,
  syncExpiredSubscriptions,
  encryptSecret,
  decryptSecret,
  type AuthedRequest,
  type AuthUser,
} from '../authUtils.ts';
import { createNotification, isUserOnline, sendToUser } from '../ws.ts';
import {
  getManualPaymentSettings,
  getOrCreateAutoVerifySecret,
  getPaymentAutoVerifyStatus,
  getSubscriptionPlans,
  processVerifiedBankCredit,
  scanGmailPaymentInboxNow,
  unlockFeatureForUser,
} from './payments.ts';
import { parseBankCreditAlert } from '../../src/lib/paymentVerification.ts';
import { getSupportSettings } from './social.ts';
import {
  SmsDeliveryError,
  getSmsDeliveryStatus,
  sendRealSmsOtp,
} from '../smsOtpService.ts';
import {
  maskPhoneNumber,
  normalizeFast2SmsRoute,
  normalizePhoneE164,
  validateSmsWebhookUrl,
} from '../../src/lib/smsOtp.ts';
import { generateNumericOtp } from '../../src/lib/otpPolicy.ts';
import {
  getEmailDeliveryStatus,
  resetEmailTransportCache,
  sendRealEmailOtp,
  validateEmailWebhookUrl,
  verifyBrevoCredentials,
  verifyCustomSmtpCredentials,
  verifyGmailSmtpCredentials,
  writeEmailSettingsBackup,
  clearEmailSettingsBackup,
} from './auth.ts';
import { isValidUpiId, normalizeEmail, normalizeSupportLink } from '../../src/lib/security.ts';
import { normalizeGoogleAppPassword } from '../../src/lib/emailConfig.ts';
import {
  computeSubscriptionPeriod,
  isValidSubscriptionPlanId,
  sanitizeAdminAdjustment,
  validatePlanUpdate,
} from '../../src/lib/subscriptions.ts';
import {
  OFFICIAL_ANDROID_PACKAGE_ID,
  isValidAndroidPackageName,
  isValidSha256Fingerprint,
  normalizeAndroidPackageName,
  normalizeSha256Fingerprint,
} from '../../src/lib/standalone.ts';
import { normalizeApkDownloadUrl } from '../../src/lib/apkDistribution.ts';

export const ownerRouter = Router();
ownerRouter.use(requireOwner);

function logAdminAction(
  adminId: string,
  action: string,
  targetType: string,
  targetId: string,
  details: string
) {
  db.prepare(
    'INSERT INTO admin_logs (id, admin_id, action, target_type, target_id, details, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)'
  ).run(`adm_${crypto.randomUUID()}`, adminId, action, targetType, targetId, details, Date.now());
}

ownerRouter.get('/overview', (_req, res) => {
  syncExpiredSubscriptions();
  const allUsers = db.prepare('SELECT * FROM users ORDER BY created_at DESC').all() as unknown as AuthUser[];
  const onlineCount = allUsers.filter((u) => isUserOnline(u.id)).length;
  const totalPosts = (db.prepare('SELECT COUNT(*) as c FROM posts').get() as { c: number }).c;
  const totalStories = (db.prepare('SELECT COUNT(*) as c FROM stories').get() as { c: number }).c;
  const openReports = (
    db.prepare("SELECT COUNT(*) as c FROM reports WHERE status = 'open'").get() as { c: number }
  ).c;
  const verifiedRevenuePaise = (
    db
      .prepare("SELECT COALESCE(SUM(amount_paise), 0) as total FROM transactions WHERE status = 'verified'")
      .get() as { total: number }
  ).total;
  const premiumRevenuePaise = (
    db
      .prepare(
        "SELECT COALESCE(SUM(amount_paise), 0) as total FROM transactions WHERE status = 'verified' AND (purpose = 'premium_subscription' OR purpose = 'premium_membership')"
      )
      .get() as { total: number }
  ).total;

  const subscriptions = db
    .prepare(
      `SELECT s.*, u.username, u.display_name, u.email, u.is_premium
       FROM user_subscriptions s
       JOIN users u ON u.id = s.user_id
       ORDER BY s.created_at DESC
       LIMIT 200`
    )
    .all();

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
      premiumRevenueInr: premiumRevenuePaise / 100,
    },
    users: allUsers.map((u) => ({
      ...sanitizeUserPublic(u, true, true),
      online: isUserOnline(u.id),
      suspendedUntil: u.suspended_until,
    })),
    subscriptionPlans: getSubscriptionPlans(),
    subscriptions,
    reports: db
      .prepare(
        `SELECT r.*,
           ru.username AS reporter_username, ru.display_name AS reporter_name, ru.avatar_url AS reporter_avatar_url,
           tu.username AS target_username, tu.display_name AS target_name, tu.avatar_url AS target_avatar_url,
           tu.status AS target_status, tu.suspended_until AS target_suspended_until, tu.role AS target_role,
           (SELECT COUNT(*) FROM reports r2 WHERE r2.target_user_id = r.target_user_id) AS target_total_reports,
           (SELECT COUNT(*) FROM reports r3 WHERE r3.target_user_id = r.target_user_id AND r3.status = 'open') AS target_open_reports
         FROM reports r
         JOIN users ru ON ru.id = r.reporter_id
         JOIN users tu ON tu.id = r.target_user_id
         ORDER BY CASE WHEN r.status = 'open' THEN 0 ELSE 1 END, r.created_at DESC
         LIMIT 200`
      )
      .all(),
    transactions: db
      .prepare(
        `SELECT t.*, u.username, u.display_name, u.email
         FROM transactions t
         JOIN users u ON u.id = t.user_id
         ORDER BY CASE WHEN t.status IN ('pending', 'pending_approval') AND t.gateway IN ('manual_paytm_qr', 'manual_upi', 'paytm_qr') THEN 0 ELSE 1 END, t.created_at DESC LIMIT 150`
      )
      .all(),
    communities: db.prepare('SELECT * FROM communities ORDER BY created_at DESC').all(),
    premiumItems: db.prepare('SELECT * FROM premium_items ORDER BY created_at DESC').all(),
    paymentSettings: getManualPaymentSettings(),
    autoVerifyStatus: getPaymentAutoVerifyStatus(),
    supportSettings: getSupportSettings(),
    emailSettings: getEmailDeliveryStatus(),
    smsSettings: getSmsDeliveryStatus(),
    serverConfig: {
      ...getServerDeploymentConfig(),
      nodeEnv: process.env.NODE_ENV || 'development',
      distBuilt: fs.existsSync(path.resolve(process.cwd(), 'dist', 'index.html')),
      dataDir: DATA_DIR,
      persistence: getPersistenceStatus(),
    },
    posts: db
      .prepare(
        `SELECT p.*, u.username, u.display_name FROM posts p JOIN users u ON u.id = p.user_id ORDER BY p.created_at DESC LIMIT 50`
      )
      .all(),
    userMemes: db
      .prepare(
        `SELECT m.*, u.username AS author_username, u.display_name AS author_display_name
         FROM user_memes m JOIN users u ON u.id = m.user_id
         ORDER BY CASE WHEN m.status = 'pending' THEN 0 ELSE 1 END, m.created_at DESC LIMIT 80`
      )
      .all()
      .map((r: Record<string, unknown>) => ({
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
        createdAt: r.created_at,
      })),
    logs: db.prepare('SELECT * FROM admin_logs ORDER BY created_at DESC LIMIT 100').all(),
  });
});

ownerRouter.put('/subscription-plans/:planId', (req: AuthedRequest, res) => {
  const planId = String(req.params.planId);
  if (!isValidSubscriptionPlanId(planId)) {
    res.status(404).json({ error: 'Subscription plan not found.' });
    return;
  }
  const { priceInr, durationDays, subtitle, active } = req.body as {
    priceInr?: number;
    durationDays?: number;
    subtitle?: string;
    active?: boolean;
  };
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
    check.priceInr!,
    check.durationDays!,
    (subtitle || '').trim().slice(0, 40),
    typeof active === 'boolean' ? (active ? 1 : 0) : null,
    Date.now(),
    planId
  );

  logAdminAction(
    req.user!.id,
    'update_subscription_plan',
    'subscription_plan',
    planId,
    `Updated ${planId} plan to ₹${check.priceInr} / ${check.durationDays} days`
  );
  res.json({ subscriptionPlans: getSubscriptionPlans() });
});

ownerRouter.post('/subscriptions/manage', (req: AuthedRequest, res) => {
  const { userId, action, planId, customDays, reason } = req.body as {
    userId?: string;
    action?: string;
    planId?: string;
    customDays?: number;
    reason?: string;
  };

  if (!userId) {
    res.status(400).json({ error: 'Target userId is required.' });
    return;
  }

  const target = db.prepare('SELECT * FROM users WHERE id = ?').get(userId) as unknown as AuthUser | undefined;
  if (!target) {
    res.status(404).json({ error: 'User not found.' });
    return;
  }

  const selectedPlanId = planId && isValidSubscriptionPlanId(planId) ? planId : 'monthly';
  const planRow = db
    .prepare('SELECT * FROM subscription_plans WHERE id = ?')
    .get(selectedPlanId) as { name: string; duration_days: number; price_inr: number } | undefined;

  const fallbackDays = planRow?.duration_days || 30;
  const check = sanitizeAdminAdjustment(action || '', customDays ?? fallbackDays);
  if (!check.valid || !check.normalizedAction) {
    res.status(400).json({ error: check.error });
    return;
  }

  const now = Date.now();
  const cleanReason = (reason || 'Admin membership adjustment').trim().slice(0, 200);

  if (check.normalizedAction === 'activate' || check.normalizedAction === 'extend') {
    const days = check.days!;
    const extendFrom = check.normalizedAction === 'extend' ? target.premium_expires_at : null;
    const { startedAt, expiresAt } = computeSubscriptionPeriod(days, extendFrom, now);
    const effectiveStart =
      check.normalizedAction === 'extend' && target.premium_started_at && (target.premium_expires_at || 0) > now
        ? target.premium_started_at
        : startedAt;

    db.prepare(
      "UPDATE user_subscriptions SET status = 'expired', updated_at = ? WHERE user_id = ? AND status = 'active'"
    ).run(now, userId);

    const priorCount = (
      db.prepare('SELECT COUNT(*) as c FROM user_subscriptions WHERE user_id = ?').get(userId) as { c: number }
    ).c;

    db.prepare(
      `INSERT INTO user_subscriptions (
         id, user_id, plan_id, plan_name, price_inr, duration_days, status,
         started_at, expires_at, renewed_count, order_id, payment_id, cancel_reason, created_at, updated_at
       ) VALUES (?, ?, ?, ?, ?, ?, 'active', ?, ?, ?, ?, 'admin_adjustment', ?, ?, ?)`
    ).run(
      `sub_adm_${crypto.randomUUID()}`,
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
      req.user!.id,
      'payment',
      'Premium Membership Updated',
      `Your VIBE TRIBE Premium (${planRow?.name || selectedPlanId}, ${days} days) is active.`
    );
    logAdminAction(
      req.user!.id,
      `subscription_${check.normalizedAction}`,
      'user_subscription',
      userId,
      `${check.normalizedAction.toUpperCase()} @${target.username} (${selectedPlanId}, ${days}d): ${cleanReason}`
    );
  } else {
    const newStatus =
      check.normalizedAction === 'suspend'
        ? 'suspended'
        : check.normalizedAction === 'cancel'
          ? 'cancelled'
          : 'expired';

    db.prepare(
      `UPDATE user_subscriptions
       SET status = ?, cancelled_by = ?, cancel_reason = ?, updated_at = ?
       WHERE user_id = ? AND status = 'active'`
    ).run(newStatus, req.user!.id, cleanReason, now, userId);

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
      req.user!.id,
      'payment',
      'Premium Membership Ended',
      `Your VIBE TRIBE Premium membership is now ${newStatus}. ${cleanReason}`
    );
    logAdminAction(
      req.user!.id,
      `subscription_${newStatus}`,
      'user_subscription',
      userId,
      `Marked @${target.username} subscription ${newStatus}: ${cleanReason}`
    );
  }

  const freshUser = db.prepare('SELECT * FROM users WHERE id = ?').get(userId) as unknown as AuthUser;
  sendToUser(userId, 'user:entitlements_updated', {
    purpose: 'premium_subscription',
    user: sanitizeUserPublic(freshUser, true),
  });

  res.json({ ok: true, user: sanitizeUserPublic(freshUser, true) });
});

ownerRouter.put('/payment-settings', (req: AuthedRequest, res) => {
  const {
    upiId,
    payeeName,
    qrImageUrl,
    instructions,
    razorpayKeyId,
    razorpayKeySecret,
    razorpayWebhookSecret,
    autoVerifyEnabled,
    gmailPaymentVerifyEnabled,
    trustedPaymentSenders,
    regenerateWebhookSecret,
  } = req.body as {
    upiId?: string;
    payeeName?: string;
    qrImageUrl?: string;
    instructions?: string;
    razorpayKeyId?: string;
    razorpayKeySecret?: string;
    razorpayWebhookSecret?: string;
    autoVerifyEnabled?: boolean;
    gmailPaymentVerifyEnabled?: boolean;
    trustedPaymentSenders?: string;
    regenerateWebhookSecret?: boolean;
  };

  const existing = db
    .prepare(
      "SELECT upi_id, payee_name, qr_image_url, instructions, razorpay_key_id, razorpay_key_secret_enc, razorpay_webhook_secret_enc, auto_verify_secret_enc, auto_verify_enabled, gmail_payment_verify_enabled, trusted_payment_senders FROM payment_settings WHERE id = 'default'"
    )
    .get() as
    | {
        upi_id?: string;
        payee_name?: string;
        qr_image_url?: string;
        instructions?: string;
        razorpay_key_id?: string;
        razorpay_key_secret_enc?: string;
        razorpay_webhook_secret_enc?: string;
        auto_verify_secret_enc?: string;
        auto_verify_enabled?: number;
        gmail_payment_verify_enabled?: number;
        trusted_payment_senders?: string;
      }
    | undefined;

  const cleanUpi = upiId !== undefined ? upiId.trim() : (existing?.upi_id || 'sudip0007@ptyes');
  if (cleanUtrOrUpiEmptyCheck(cleanUpi) && !isValidUpiId(cleanUpi)) {
    res.status(400).json({ error: 'Enter a valid UPI ID (e.g. yourname@okicici).' });
    return;
  }

  const cleanQr = qrImageUrl !== undefined ? qrImageUrl.trim() : (existing?.qr_image_url || '');
  if (
    cleanQr &&
    cleanQr !== '/owner-upi-qr.png' &&
    !cleanQr.startsWith('/assets/payments/') &&
    !cleanQr.startsWith('/api/media/file/') &&
    !cleanQr.startsWith('data:image/')
  ) {
    res.status(400).json({ error: 'QR image must be uploaded through the app or a valid local asset.' });
    return;
  }

  const cleanPayee =
    payeeName !== undefined ? payeeName.trim().slice(0, 60) || 'Sudip Dutta' : existing?.payee_name || 'Sudip Dutta';
  const cleanInstr =
    instructions !== undefined
      ? instructions.trim().slice(0, 300) ||
        'Scan the QR code with GPay, PhonePe, Paytm, or BHIM, pay the exact amount, and submit your 12-digit UTR / Reference ID for instant auto-verification.'
      : existing?.instructions ||
        'Scan the QR code with GPay, PhonePe, Paytm, or BHIM, pay the exact amount, and submit your 12-digit UTR / Reference ID for instant auto-verification.';

  const nextRazorpayKeyId =
    razorpayKeyId !== undefined ? razorpayKeyId.trim().slice(0, 80) : existing?.razorpay_key_id || '';
  const nextRazorpaySecretEnc =
    razorpayKeySecret && razorpayKeySecret.trim()
      ? encryptSecret(razorpayKeySecret.trim())
      : existing?.razorpay_key_secret_enc || '';
  const nextRazorpayWebhookEnc =
    razorpayWebhookSecret && razorpayWebhookSecret.trim()
      ? encryptSecret(razorpayWebhookSecret.trim())
      : existing?.razorpay_webhook_secret_enc || '';
  const nextAutoEnabled =
    typeof autoVerifyEnabled === 'boolean'
      ? autoVerifyEnabled
        ? 1
        : 0
      : existing?.auto_verify_enabled ?? 1;
  const nextGmailVerifyEnabled =
    typeof gmailPaymentVerifyEnabled === 'boolean'
      ? gmailPaymentVerifyEnabled
        ? 1
        : 0
      : existing?.gmail_payment_verify_enabled ?? 1;
  const nextTrustedSenders =
    trustedPaymentSenders !== undefined
      ? trustedPaymentSenders.trim().slice(0, 500)
      : existing?.trusted_payment_senders || '';

  db.prepare(
    `INSERT INTO payment_settings (
       id, upi_id, payee_name, qr_image_url, instructions,
       razorpay_key_id, razorpay_key_secret_enc, razorpay_webhook_secret_enc,
       auto_verify_enabled, gmail_payment_verify_enabled, trusted_payment_senders, updated_at
     ) VALUES ('default', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(id) DO UPDATE SET
       upi_id = excluded.upi_id,
       payee_name = excluded.payee_name,
       qr_image_url = excluded.qr_image_url,
       instructions = excluded.instructions,
       razorpay_key_id = excluded.razorpay_key_id,
       razorpay_key_secret_enc = excluded.razorpay_key_secret_enc,
       razorpay_webhook_secret_enc = excluded.razorpay_webhook_secret_enc,
       auto_verify_enabled = excluded.auto_verify_enabled,
       gmail_payment_verify_enabled = excluded.gmail_payment_verify_enabled,
       trusted_payment_senders = excluded.trusted_payment_senders,
       updated_at = excluded.updated_at`
  ).run(
    cleanUpi,
    cleanPayee,
    cleanQr,
    cleanInstr,
    nextRazorpayKeyId,
    nextRazorpaySecretEnc,
    nextRazorpayWebhookEnc,
    nextAutoEnabled,
    nextGmailVerifyEnabled,
    nextTrustedSenders,
    Date.now()
  );

  const revealedSecret = regenerateWebhookSecret ? getOrCreateAutoVerifySecret(true) : undefined;

  logAdminAction(
    req.user!.id,
    'update_payment_qr',
    'payment_settings',
    'default',
    `Updated Payment & Auto-Verify settings (${cleanUpi || 'custom QR'}${nextRazorpayKeyId ? ' + Razorpay' : ''})`
  );
  res.json({
    paymentSettings: getManualPaymentSettings(),
    autoVerifyStatus: getPaymentAutoVerifyStatus(),
    revealedSecret,
  });
});

ownerRouter.post('/scan-payment-emails', async (req: AuthedRequest, res) => {
  const scanResult = await scanGmailPaymentInboxNow(true);
  if (scanResult.ok) {
    logAdminAction(
      req.user!.id,
      'scan_payment_emails',
      'payment_settings',
      'default',
      `Scanned Owner Gmail Inbox (${scanResult.scannedCount} checked, ${scanResult.matchedOrdersCount} matched)`
    );
  }
  res.json({
    scanResult,
    autoVerifyStatus: getPaymentAutoVerifyStatus(),
  });
});

ownerRouter.post('/auto-verify-secret/reveal', (req: AuthedRequest, res) => {
  const { regenerate } = (req.body || {}) as { regenerate?: boolean };
  const secret = getOrCreateAutoVerifySecret(Boolean(regenerate));
  if (regenerate) {
    logAdminAction(req.user!.id, 'regenerate_bank_webhook_secret', 'payment_settings', 'default', 'Regenerated bank credit auto-verify Bearer token');
  }
  res.json({
    secret,
    autoVerifyStatus: getPaymentAutoVerifyStatus(),
  });
});

ownerRouter.post('/bank-credits', async (req: AuthedRequest, res) => {
  const { rawText, message, utr, amountInr, payerUpi } = (req.body || {}) as {
    rawText?: string;
    message?: string;
    utr?: string;
    amountInr?: number | string;
    payerUpi?: string;
  };

  let resolvedUtr = String(utr || '').trim();
  let resolvedAmount = Number(amountInr || 0);
  let resolvedPayerUpi = String(payerUpi || '').trim();

  const smsInput = String(rawText || message || '').trim();
  if (smsInput) {
    const parsed = parseBankCreditAlert(smsInput);
    if (!resolvedUtr && parsed.utr) resolvedUtr = parsed.utr;
    if ((!Number.isFinite(resolvedAmount) || resolvedAmount <= 0) && parsed.amountInr) {
      resolvedAmount = parsed.amountInr;
    }
    if (!resolvedPayerUpi && parsed.payerUpi) resolvedPayerUpi = parsed.payerUpi;
  }

  const outcome = await processVerifiedBankCredit({
    utr: resolvedUtr,
    amountInr: resolvedAmount,
    payerUpi: resolvedPayerUpi,
    source: 'owner_bank_sms_entry',
    rawPayload: { smsInput, utr: resolvedUtr, amountInr: resolvedAmount },
  });

  if (!outcome.ok) {
    res.status(400).json({ error: outcome.error });
    return;
  }

  logAdminAction(
    req.user!.id,
    outcome.autoApproved ? 'bank_credit_auto_approved' : 'bank_credit_recorded',
    'verified_bank_credit',
    outcome.utr || '',
    outcome.autoApproved
      ? `Verified bank credit ₹${outcome.amountInr} (UTR ${outcome.utr}) & auto-approved order ${outcome.matchedOrderId}`
      : `Logged verified bank credit ₹${outcome.amountInr} (UTR ${outcome.utr}) ready for auto-match`
  );

  res.status(201).json({
    ...outcome,
    autoVerifyStatus: getPaymentAutoVerifyStatus(),
  });
});

ownerRouter.put('/support-settings', (req: AuthedRequest, res) => {
  const { whatsappUrl, instagramUrl, telegramUrl, supportEmail, supportNote } = req.body as {
    whatsappUrl?: string;
    instagramUrl?: string;
    telegramUrl?: string;
    supportEmail?: string;
    supportNote?: string;
  };

  const wa = normalizeSupportLink(whatsappUrl || '', 'whatsapp');
  if (!wa.valid) {
    res.status(400).json({ error: wa.error });
    return;
  }
  const ig = normalizeSupportLink(instagramUrl || '', 'instagram');
  if (!ig.valid) {
    res.status(400).json({ error: ig.error });
    return;
  }
  const tg = normalizeSupportLink(telegramUrl || '', 'telegram');
  if (!tg.valid) {
    res.status(400).json({ error: tg.error });
    return;
  }

  const rawEmail = (supportEmail || '').trim();
  const cleanEmail = rawEmail ? normalizeEmail(rawEmail) : process.env.OWNER_EMAIL || 'gtsudip937@gmail.com';
  if (rawEmail && !cleanEmail) {
    res.status(400).json({ error: 'Enter a valid support email address.' });
    return;
  }

  const cleanNote =
    (supportNote || '').trim().slice(0, 300) ||
    'Need help with your account, stories, or payment verification? Contact support on WhatsApp, Instagram, Telegram, or Email.';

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

  logAdminAction(req.user!.id, 'update_support_links', 'support_settings', 'default', 'Updated WhatsApp/Instagram/Telegram support channels');
  res.json({ supportSettings: getSupportSettings() });
});

ownerRouter.get('/email-settings', (_req: AuthedRequest, res) => {
  res.json({ emailSettings: getEmailDeliveryStatus() });
});

ownerRouter.get('/sms-settings', (_req: AuthedRequest, res) => {
  res.json({ smsSettings: getSmsDeliveryStatus() });
});

ownerRouter.put('/sms-settings', (req: AuthedRequest, res) => {
  const {
    fast2smsApiKey,
    fast2smsRoute,
    fast2smsSenderId,
    fast2smsDltMessageId,
    twilioAccountSid,
    twilioAuthToken,
    twilioFromNumber,
    msg91AuthKey,
    msg91TemplateId,
    twofactorApiKey,
    webhookUrl,
    webhookSecret,
    clearCredentials,
  } = (req.body || {}) as {
    fast2smsApiKey?: string;
    fast2smsRoute?: string;
    fast2smsSenderId?: string;
    fast2smsDltMessageId?: string;
    twilioAccountSid?: string;
    twilioAuthToken?: string;
    twilioFromNumber?: string;
    msg91AuthKey?: string;
    msg91TemplateId?: string;
    twofactorApiKey?: string;
    webhookUrl?: string;
    webhookSecret?: string;
    clearCredentials?: boolean;
  };

  if (clearCredentials) {
    db.prepare("DELETE FROM sms_settings WHERE id = 'default'").run();
    logAdminAction(req.user!.id, 'clear_sms_settings', 'sms_settings', 'default', 'Cleared Owner SMS OTP settings');
    res.json({ smsSettings: getSmsDeliveryStatus() });
    return;
  }

  const webhookCheck = validateSmsWebhookUrl(webhookUrl);
  if (!webhookCheck.ok) {
    res.status(400).json({ error: webhookCheck.error });
    return;
  }

  const existing = db
    .prepare(
      `SELECT twilio_account_sid, twilio_auth_token_enc, twilio_from_number,
              fast2sms_api_key_enc, fast2sms_route, fast2sms_sender_id, fast2sms_dlt_message_id,
              msg91_auth_key_enc, msg91_template_id,
              twofactor_api_key_enc, webhook_url, webhook_secret_enc
       FROM sms_settings WHERE id = 'default'`
    )
    .get() as
    | {
        twilio_account_sid: string;
        twilio_auth_token_enc: string;
        twilio_from_number: string;
        fast2sms_api_key_enc: string;
        fast2sms_route?: string;
        fast2sms_sender_id?: string;
        fast2sms_dlt_message_id?: string;
        msg91_auth_key_enc: string;
        msg91_template_id: string;
        twofactor_api_key_enc: string;
        webhook_url: string;
        webhook_secret_enc: string;
      }
    | undefined;

  const nextFast2SmsEnc = fast2smsApiKey?.trim()
    ? encryptSecret(fast2smsApiKey.trim())
    : existing?.fast2sms_api_key_enc || '';
  const nextFast2SmsRoute =
    fast2smsRoute !== undefined
      ? normalizeFast2SmsRoute(fast2smsRoute)
      : normalizeFast2SmsRoute(existing?.fast2sms_route);
  const nextFast2SmsSenderId =
    fast2smsSenderId !== undefined
      ? fast2smsSenderId.trim().slice(0, 11)
      : existing?.fast2sms_sender_id || '';
  const nextFast2SmsDltMessageId =
    fast2smsDltMessageId !== undefined
      ? fast2smsDltMessageId.trim().slice(0, 64)
      : existing?.fast2sms_dlt_message_id || '';
  const nextTwilioSid =
    twilioAccountSid !== undefined ? twilioAccountSid.trim() : existing?.twilio_account_sid || '';
  const nextTwilioTokenEnc = twilioAuthToken?.trim()
    ? encryptSecret(twilioAuthToken.trim())
    : existing?.twilio_auth_token_enc || '';
  const nextTwilioFrom =
    twilioFromNumber !== undefined ? twilioFromNumber.trim() : existing?.twilio_from_number || '';
  const nextMsg91KeyEnc = msg91AuthKey?.trim()
    ? encryptSecret(msg91AuthKey.trim())
    : existing?.msg91_auth_key_enc || '';
  const nextMsg91Tpl =
    msg91TemplateId !== undefined ? msg91TemplateId.trim() : existing?.msg91_template_id || '';
  const nextTwoFactorEnc = twofactorApiKey?.trim()
    ? encryptSecret(twofactorApiKey.trim())
    : existing?.twofactor_api_key_enc || '';
  const nextWebhookUrl = webhookUrl !== undefined ? webhookCheck.url : existing?.webhook_url || '';
  const nextWebhookSecretEnc = webhookSecret?.trim()
    ? encryptSecret(webhookSecret.trim())
    : existing?.webhook_secret_enc || '';

  db.prepare(
    `INSERT INTO sms_settings (
       id, twilio_account_sid, twilio_auth_token_enc, twilio_from_number,
       fast2sms_api_key_enc, fast2sms_route, fast2sms_sender_id, fast2sms_dlt_message_id,
       msg91_auth_key_enc, msg91_template_id,
       twofactor_api_key_enc, webhook_url, webhook_secret_enc, updated_at
     ) VALUES ('default', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(id) DO UPDATE SET
       twilio_account_sid = excluded.twilio_account_sid,
       twilio_auth_token_enc = excluded.twilio_auth_token_enc,
       twilio_from_number = excluded.twilio_from_number,
       fast2sms_api_key_enc = excluded.fast2sms_api_key_enc,
       fast2sms_route = excluded.fast2sms_route,
       fast2sms_sender_id = excluded.fast2sms_sender_id,
       fast2sms_dlt_message_id = excluded.fast2sms_dlt_message_id,
       msg91_auth_key_enc = excluded.msg91_auth_key_enc,
       msg91_template_id = excluded.msg91_template_id,
       twofactor_api_key_enc = excluded.twofactor_api_key_enc,
       webhook_url = excluded.webhook_url,
       webhook_secret_enc = excluded.webhook_secret_enc,
       updated_at = excluded.updated_at`
  ).run(
    nextTwilioSid,
    nextTwilioTokenEnc,
    nextTwilioFrom,
    nextFast2SmsEnc,
    nextFast2SmsRoute,
    nextFast2SmsSenderId,
    nextFast2SmsDltMessageId,
    nextMsg91KeyEnc,
    nextMsg91Tpl,
    nextTwoFactorEnc,
    nextWebhookUrl,
    nextWebhookSecretEnc,
    Date.now()
  );

  logAdminAction(req.user!.id, 'update_sms_settings', 'sms_settings', 'default', 'Updated Phone SMS OTP provider settings');
  res.json({ smsSettings: getSmsDeliveryStatus() });
});

ownerRouter.post('/sms-settings/test', async (req: AuthedRequest, res) => {
  const { phoneNumber, countryCode } = (req.body || {}) as {
    phoneNumber?: string;
    countryCode?: string;
  };
  const phoneE164 = normalizePhoneE164(countryCode || '+91', phoneNumber || '');
  if (!phoneE164) {
    res.status(400).json({ error: 'Enter a valid mobile number to test SMS OTP delivery.' });
    return;
  }
  try {
    const code = generateNumericOtp();
    const result = await sendRealSmsOtp(phoneE164, code, 'test');
    logAdminAction(
      req.user!.id,
      'test_sms_otp',
      'sms_settings',
      'default',
      `Sent test SMS OTP via ${result.provider} to ${maskPhoneNumber(phoneE164)}`
    );
    res.json({ ok: true, provider: result.provider, sentTo: maskPhoneNumber(phoneE164) });
  } catch (err) {
    if (err instanceof SmsDeliveryError) {
      res.status(err.httpStatus).json({ error: err.message, code: err.code });
      return;
    }
    res.status(502).json({ error: err instanceof Error ? err.message : 'SMS test failed.' });
  }
});

ownerRouter.put('/email-settings', async (req: AuthedRequest, res) => {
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
    clearCredentials,
  } = req.body as {
    brevoApiKey?: string;
    brevoSenderEmail?: string;
    webhookUrl?: string;
    webhookSecret?: string;
    gmailUser?: string;
    gmailAppPassword?: string;
    resendApiKey?: string;
    resendFrom?: string;
    smtpHost?: string;
    smtpPort?: number | string;
    smtpUser?: string;
    smtpPass?: string;
    clearCredentials?: boolean;
  };

  if (clearCredentials) {
    db.prepare("DELETE FROM email_settings WHERE id = 'default'").run();
    clearEmailSettingsBackup();
    resetEmailTransportCache();
    logAdminAction(req.user!.id, 'clear_email_settings', 'email_settings', 'default', 'Cleared Owner Email OTP settings');
    res.json({ emailSettings: getEmailDeliveryStatus() });
    return;
  }

  const existing = db
    .prepare(
      "SELECT gmail_user, gmail_app_password_enc, resend_api_key_enc, resend_from, brevo_api_key_enc, brevo_sender_email, webhook_url, webhook_secret_enc, smtp_host, smtp_port, smtp_user, smtp_pass_enc FROM email_settings WHERE id = 'default'"
    )
    .get() as
    | {
        gmail_user: string;
        gmail_app_password_enc: string;
        resend_api_key_enc: string;
        resend_from?: string;
        brevo_api_key_enc?: string;
        brevo_sender_email?: string;
        webhook_url?: string;
        webhook_secret_enc?: string;
        smtp_host?: string;
        smtp_port?: number;
        smtp_user?: string;
        smtp_pass_enc?: string;
      }
    | undefined;

  // 1. Brevo HTTPS API (free 300/day, works on Render/cloud over port 443, no domain needed)
  const cleanBrevoInput = (brevoApiKey || '').trim();
  const existingDecryptedBrevo = existing?.brevo_api_key_enc ? decryptSecret(existing.brevo_api_key_enc).trim() : '';
  const effectiveBrevoKey = cleanBrevoInput || existingDecryptedBrevo;
  const rawBrevoSender = (brevoSenderEmail ?? existing?.brevo_sender_email ?? '').trim();
  const normalizedBrevoSender = rawBrevoSender ? normalizeEmail(rawBrevoSender) : '';
  if (rawBrevoSender && !normalizedBrevoSender) {
    res.status(400).json({ error: 'Enter a valid Brevo Verified Sender Email address (e.g. gtsudip937@gmail.com).' });
    return;
  }
  const effectiveBrevoSender = normalizedBrevoSender || '';
  if (cleanBrevoInput && !effectiveBrevoSender) {
    res.status(400).json({ error: 'Enter the verified Sender Email configured in your Brevo account.' });
    return;
  }
  if (cleanBrevoInput) {
    try {
      await verifyBrevoCredentials(cleanBrevoInput);
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Unable to verify Brevo API Key.',
      });
      return;
    }
  }

  // 2. HTTPS Email Relay Webhook (Google Apps Script / HTTPS endpoint on port 443)
  const cleanWebhookInput = (webhookUrl ?? existing?.webhook_url ?? '').trim();
  let effectiveWebhookUrl = '';
  if (cleanWebhookInput) {
    const parsedHook = validateEmailWebhookUrl(cleanWebhookInput);
    if (!parsedHook.valid) {
      res.status(400).json({ error: parsedHook.error });
      return;
    }
    effectiveWebhookUrl = parsedHook.cleanUrl;
  }
  const cleanWebhookSecretInput = (webhookSecret || '').trim();
  const existingWebhookSecret = existing?.webhook_secret_enc ? decryptSecret(existing.webhook_secret_enc).trim() : '';
  const effectiveWebhookSecret = cleanWebhookSecretInput || existingWebhookSecret;

  // 3. Custom Domain SMTP
  const cleanSmtpHost = (smtpHost ?? existing?.smtp_host ?? '').trim();
  const cleanSmtpPort = Number(smtpPort ?? existing?.smtp_port ?? 465) || 465;
  const cleanSmtpUser = (smtpUser ?? existing?.smtp_user ?? '').trim();
  const rawSmtpPass = (smtpPass || '').trim();
  const existingSmtpPass = existing?.smtp_pass_enc ? decryptSecret(existing.smtp_pass_enc) : '';
  const effectiveSmtpPass = rawSmtpPass || existingSmtpPass;

  if (cleanSmtpHost && cleanSmtpUser && (rawSmtpPass || (smtpHost && smtpHost !== existing?.smtp_host))) {
    try {
      await verifyCustomSmtpCredentials(cleanSmtpHost, cleanSmtpPort, cleanSmtpUser, effectiveSmtpPass);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to connect to Custom SMTP server.';
      res.status(400).json({ error: msg });
      return;
    }
  }

  // 4. Optional Gmail App Password SMTP (only verified when user explicitly submits an App Password)
  const rawGmail = (gmailUser || '').trim();
  const normalizedGmail = rawGmail ? normalizeEmail(rawGmail) : existing?.gmail_user || '';
  if (rawGmail && !normalizedGmail) {
    res.status(400).json({ error: 'Enter a valid email address.' });
    return;
  }
  const cleanGmail = normalizedGmail || '';

  const rawPassInput = (gmailAppPassword || '').trim();
  let cleanPass = '';
  if (rawPassInput) {
    const parsedPass = normalizeGoogleAppPassword(rawPassInput);
    if (!parsedPass.valid) {
      res.status(400).json({ error: parsedPass.error });
      return;
    }
    cleanPass = parsedPass.normalized;
  }

  // 5. Resend API Key + Optional Verified Sender Address
  const cleanResend = (resendApiKey || '').trim();
  if (cleanResend && !cleanResend.startsWith('re_')) {
    res.status(400).json({ error: 'Resend API Key should start with re_.' });
    return;
  }
  const effectiveResendFrom = (resendFrom ?? existing?.resend_from ?? '').trim().slice(0, 120);

  const existingDecryptedPass = existing?.gmail_app_password_enc ? decryptSecret(existing.gmail_app_password_enc) : '';
  const existingDecryptedResend = existing?.resend_api_key_enc ? decryptSecret(existing.resend_api_key_enc) : '';

  const effectiveGmailPass = cleanPass || existingDecryptedPass;
  const effectiveResend = cleanResend || existingDecryptedResend;
  const hasBrevo = Boolean(effectiveBrevoKey && effectiveBrevoSender);
  const hasWebhook = Boolean(effectiveWebhookUrl);
  const hasCustomSmtp = Boolean(cleanSmtpHost && cleanSmtpUser && effectiveSmtpPass);

  if (!hasBrevo && !hasWebhook && !hasCustomSmtp && !effectiveGmailPass && !effectiveResend) {
    res.status(400).json({
      error: 'Enter Brevo API credentials, Gmail HTTPS Relay URL, Custom Domain SMTP, Resend API Key, or an App Password.',
    });
    return;
  }

  if (cleanPass && !cleanGmail && !hasCustomSmtp) {
    res.status(400).json({ error: 'Enter the email address matching this App Password.' });
    return;
  }

  const needsLiveGmailVerify =
    Boolean(cleanPass) || (Boolean(effectiveGmailPass && cleanGmail) && cleanGmail !== (existing?.gmail_user || ''));

  if (needsLiveGmailVerify && effectiveGmailPass && cleanGmail) {
    try {
      await verifyGmailSmtpCredentials(cleanGmail, effectiveGmailPass);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to verify Email App Password.';
      res.status(400).json({ error: msg });
      return;
    }
  }

  const brevoEnc = effectiveBrevoKey ? encryptSecret(effectiveBrevoKey) : '';
  const webhookSecretEnc = effectiveWebhookSecret ? encryptSecret(effectiveWebhookSecret) : '';
  const passEnc = effectiveGmailPass ? encryptSecret(effectiveGmailPass) : '';
  const resendEnc = effectiveResend ? encryptSecret(effectiveResend) : '';
  const smtpPassEnc = effectiveSmtpPass ? encryptSecret(effectiveSmtpPass) : '';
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
    updatedAt,
  });

  resetEmailTransportCache();
  const activeLabel = hasBrevo
    ? `Brevo HTTPS (${effectiveBrevoSender})`
    : hasWebhook
      ? 'Gmail HTTPS Relay Webhook'
      : hasCustomSmtp
        ? cleanSmtpHost
        : cleanGmail || 'Resend';
  logAdminAction(
    req.user!.id,
    'update_email_settings',
    'email_settings',
    'default',
    `Verified & saved Email OTP sender (${activeLabel})`
  );
  res.json({
    ok: true,
    smtpVerified: hasBrevo || hasWebhook || hasCustomSmtp || Boolean(effectiveGmailPass && cleanGmail),
    emailSettings: getEmailDeliveryStatus(),
  });
});

ownerRouter.post('/email-settings/test', async (req: AuthedRequest, res) => {
  const { testEmail } = req.body as { testEmail?: string };
  const target = normalizeEmail(testEmail || req.user?.email || 'gtsudip937@gmail.com');
  if (!target) {
    res.status(400).json({ error: 'Enter a valid email address to send a test OTP.' });
    return;
  }

  const testCode = String(crypto.randomInt(100000, 1000000));
  try {
    await sendRealEmailOtp(target, testCode, 'test');
    logAdminAction(req.user!.id, 'test_email_otp', 'email_settings', 'default', `Sent test OTP email to ${target}`);
    res.json({ ok: true, sentTo: target });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Unable to send test OTP.';
    res.status(502).json({
      error:
        msg === 'EMAIL_OTP_NOT_CONFIGURED'
          ? 'Save Brevo HTTPS API, Gmail HTTPS Relay, Custom Domain SMTP, or Resend credentials first before testing.'
          : msg,
    });
  }
});

function cleanUtrOrUpiEmptyCheck(v: string): boolean {
  return v.length > 0;
}

ownerRouter.post('/payments/:id/decision', (req: AuthedRequest, res) => {
  const txnId = String(req.params.id);
  const { decision: rawDecision, bankVerified, note } = req.body as {
    decision?: 'approve' | 'accept' | 'reject';
    bankVerified?: boolean;
    note?: string;
  };

  const decision = rawDecision === 'accept' ? 'approve' : rawDecision;
  if (decision !== 'approve' && decision !== 'reject') {
    res.status(400).json({ error: 'Decision must be accept/approve or reject.' });
    return;
  }

  const txn = db.prepare('SELECT * FROM transactions WHERE id = ?').get(txnId) as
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

  if (!txn) {
    res.status(404).json({ error: 'Transaction not found.' });
    return;
  }

  if (txn.status === 'verified') {
    res.status(409).json({ error: 'Transaction is already verified and unlocked.' });
    return;
  }

  if (txn.status === 'rejected') {
    res.status(409).json({ error: 'Transaction has already been rejected.' });
    return;
  }

  let resolvedPlanId = txn.plan_id || '';
  if (!resolvedPlanId) {
    const amountInr = txn.submitted_amount_inr || Math.round(txn.amount_paise / 100);
    const matchedPlan = db
      .prepare('SELECT id FROM subscription_plans WHERE price_inr = ? ORDER BY sort_order ASC LIMIT 1')
      .get(amountInr) as { id: string } | undefined;
    resolvedPlanId = matchedPlan?.id || 'monthly';
  }

  if (decision === 'approve') {
    if (bankVerified !== true) {
      res.status(400).json({
        error:
          'Confirm that you checked your Paytm or Sarva Haryana Gramin Bank account and received the real payment credit before approving.',
      });
      return;
    }

    if (txn.utr_reference) {
      const duplicateUtr = db
        .prepare("SELECT id FROM transactions WHERE utr_reference = ? AND status = 'verified' AND id != ?")
        .get(txn.utr_reference, txn.id) as { id: string } | undefined;
      if (duplicateUtr) {
        res.status(409).json({ error: 'This UTR reference was already verified on another order.' });
        return;
      }
    }

    const cleanNote = (note || 'Verified in Paytm/Bank & accepted by Owner').trim().slice(0, 240);
    unlockFeatureForUser(
      txn.user_id,
      txn.purpose,
      txn.order_id,
      txn.utr_reference || txn.payment_id || txn.order_id,
      req.user!.id,
      cleanNote,
      resolvedPlanId
    );
    logAdminAction(
      req.user!.id,
      'approve_manual_payment',
      'transaction',
      txn.id,
      `Accepted ₹${txn.submitted_amount_inr || txn.amount_paise / 100} (${resolvedPlanId}) UTR ${txn.utr_reference || txn.order_id}`
    );
    recordSecurityEvent(
      txn.user_id,
      'payment_approved',
      req.ip,
      `Owner verified bank credit & accepted ${resolvedPlanId} (UTR ${txn.utr_reference || txn.order_id})`
    );
  } else {
    const cleanNote = (note || 'Rejected by Owner — payment credit not received in Paytm/Bank').trim().slice(0, 240);
    db.prepare(
      "UPDATE transactions SET status = 'rejected', owner_note = ?, reviewed_by = ?, reviewed_at = ? WHERE id = ?"
    ).run(cleanNote, req.user!.id, Date.now(), txn.id);

    createNotification(
      txn.user_id,
      req.user!.id,
      'payment',
      'Payment Not Verified',
      cleanNote
    );
    sendToUser(txn.user_id, 'user:payment_rejected', {
      txnId: txn.id,
      note: cleanNote,
    });
    logAdminAction(
      req.user!.id,
      'reject_manual_payment',
      'transaction',
      txn.id,
      `Rejected UTR ${txn.utr_reference || txn.order_id}: ${cleanNote}`
    );
    recordSecurityEvent(txn.user_id, 'payment_rejected', req.ip, `Owner rejected UTR ${txn.utr_reference || txn.order_id}`);
  }

  res.json({ ok: true, status: decision === 'approve' ? 'verified' : 'rejected', planId: resolvedPlanId });
});

ownerRouter.post('/users/:id/action', (req: AuthedRequest, res) => {
  const targetId = String(req.params.id);
  const { action, hours } = req.body as {
    action?: 'suspend' | 'temp_block' | 'ban' | 'unblock' | 'delete';
    hours?: number;
  };

  if (targetId === req.user!.id) {
    res.status(400).json({ error: 'Cannot perform moderation actions on the primary Owner account.' });
    return;
  }

  const target = db.prepare('SELECT id, display_name FROM users WHERE id = ?').get(targetId) as
    | { id: string; display_name: string }
    | undefined;
  if (!target) {
    res.status(404).json({ error: 'User not found.' });
    return;
  }

  if (action === 'delete') {
    db.prepare('DELETE FROM users WHERE id = ?').run(targetId);
    logAdminAction(req.user!.id, 'delete_account', 'user', targetId, `Deleted ${target.display_name}`);
    res.json({ ok: true });
    return;
  }

  if (action === 'suspend') {
    db.prepare("UPDATE users SET status = 'suspended', suspended_until = NULL WHERE id = ?").run(targetId);
    db.prepare('DELETE FROM sessions WHERE user_id = ?').run(targetId);
    createNotification(
      targetId,
      req.user!.id,
      'suspension',
      'Account Suspended',
      'Your account has been suspended by platform moderation.'
    );
    logAdminAction(req.user!.id, 'suspend_user', 'user', targetId, `Suspended ${target.display_name}`);
  } else if (action === 'temp_block') {
    const safeHours = Math.max(1, Math.min(24 * 365, Number(hours || 24)));
    const durationMs = safeHours * 60 * 60 * 1000;
    const until = Date.now() + durationMs;
    db.prepare("UPDATE users SET status = 'temp_blocked', suspended_until = ? WHERE id = ?").run(
      until,
      targetId
    );
    db.prepare('DELETE FROM sessions WHERE user_id = ?').run(targetId);
    createNotification(
      targetId,
      req.user!.id,
      'suspension',
      'Account Temporarily Suspended',
      `Your account has been temporarily suspended for ${safeHours} hour(s) by moderation.`
    );
    logAdminAction(
      req.user!.id,
      'temp_block_user',
      'user',
      targetId,
      `Temporarily blocked ${target.display_name} for ${safeHours}h`
    );
  } else if (action === 'ban') {
    db.prepare("UPDATE users SET status = 'banned', suspended_until = NULL WHERE id = ?").run(targetId);
    db.prepare('DELETE FROM sessions WHERE user_id = ?').run(targetId);
    createNotification(
      targetId,
      req.user!.id,
      'suspension',
      'Account Banned',
      'Your account has been permanently banned for violating community guidelines.'
    );
    logAdminAction(req.user!.id, 'ban_user', 'user', targetId, `Permanently banned ${target.display_name}`);
  } else if (action === 'unblock') {
    db.prepare("UPDATE users SET status = 'active', suspended_until = NULL WHERE id = ?").run(targetId);
    createNotification(
      targetId,
      req.user!.id,
      'moderation_warning',
      'Account Restored',
      'Your account has been restored by platform moderation.'
    );
    logAdminAction(req.user!.id, 'unblock_user', 'user', targetId, `Unblocked ${target.display_name}`);
  } else {
    res.status(400).json({ error: 'Invalid moderation action.' });
    return;
  }

  res.json({ ok: true });
});

ownerRouter.post('/reports/:id/resolve', (req: AuthedRequest, res) => {
  const reportId = String(req.params.id || '').trim();
  const { status, action, hours, adminNote } = (req.body || {}) as {
    status?: 'reviewed' | 'resolved' | 'dismissed';
    action?: 'none' | 'warn' | 'temp_block' | 'suspend' | 'ban' | 'unblock';
    hours?: number;
    adminNote?: string;
  };

  const report = db
    .prepare(
      `SELECT r.id, r.target_user_id, r.reporter_id, r.reason, tu.username AS target_username, tu.display_name AS target_name, tu.role AS target_role
       FROM reports r
       JOIN users tu ON tu.id = r.target_user_id
       WHERE r.id = ?`
    )
    .get(reportId) as
    | {
        id: string;
        target_user_id: string;
        reporter_id: string;
        reason: string;
        target_username: string;
        target_name: string;
        target_role: string;
      }
    | undefined;

  if (!report) {
    res.status(404).json({ error: 'Report not found.' });
    return;
  }

  const safeAction =
    action && ['none', 'warn', 'temp_block', 'suspend', 'ban', 'unblock'].includes(action)
      ? action
      : 'none';

  const safeStatus: 'reviewed' | 'resolved' | 'dismissed' =
    status === 'reviewed' || status === 'dismissed' ? status : 'resolved';
  const cleanNote = typeof adminNote === 'string' ? adminNote.trim().slice(0, 400) : '';

  if (safeAction !== 'none') {
    if (report.target_user_id === req.user!.id || report.target_role === 'owner') {
      res.status(400).json({ error: 'Cannot run moderation action on the Owner account.' });
      return;
    }

    if (safeAction === 'warn') {
      createNotification(
        report.target_user_id,
        req.user!.id,
        'moderation_warning',
        'Moderation Warning',
        cleanNote
          ? `Admin warning: ${cleanNote}`
          : 'You received an official warning from VIBE TRIBE moderation. Repeated reports can lead to suspension or ban.',
        { reportId }
      );
      logAdminAction(
        req.user!.id,
        'warn_user',
        'user',
        report.target_user_id,
        `Warned @${report.target_username} from report ${reportId}`
      );
    } else if (safeAction === 'temp_block') {
      const safeHours = Math.max(1, Math.min(24 * 365, Number(hours || 24)));
      const until = Date.now() + safeHours * 60 * 60 * 1000;
      db.prepare("UPDATE users SET status = 'temp_blocked', suspended_until = ? WHERE id = ?").run(
        until,
        report.target_user_id
      );
      db.prepare('DELETE FROM sessions WHERE user_id = ?').run(report.target_user_id);
      createNotification(
        report.target_user_id,
        req.user!.id,
        'suspension',
        'Account Temporarily Suspended',
        `Your account was suspended for ${safeHours} hour(s) after moderation review.${cleanNote ? ` Note: ${cleanNote}` : ''}`,
        { reportId }
      );
      logAdminAction(
        req.user!.id,
        'temp_block_user',
        'user',
        report.target_user_id,
        `Suspended @${report.target_username} for ${safeHours}h from report ${reportId}`
      );
    } else if (safeAction === 'suspend') {
      db.prepare("UPDATE users SET status = 'suspended', suspended_until = NULL WHERE id = ?").run(
        report.target_user_id
      );
      db.prepare('DELETE FROM sessions WHERE user_id = ?').run(report.target_user_id);
      createNotification(
        report.target_user_id,
        req.user!.id,
        'suspension',
        'Account Suspended',
        `Your account has been suspended by moderation.${cleanNote ? ` Note: ${cleanNote}` : ''}`,
        { reportId }
      );
      logAdminAction(
        req.user!.id,
        'suspend_user',
        'user',
        report.target_user_id,
        `Suspended @${report.target_username} from report ${reportId}`
      );
    } else if (safeAction === 'ban') {
      db.prepare("UPDATE users SET status = 'banned', suspended_until = NULL WHERE id = ?").run(
        report.target_user_id
      );
      db.prepare('DELETE FROM sessions WHERE user_id = ?').run(report.target_user_id);
      createNotification(
        report.target_user_id,
        req.user!.id,
        'suspension',
        'Account Banned',
        `Your account has been permanently banned for violating community guidelines.${cleanNote ? ` Note: ${cleanNote}` : ''}`,
        { reportId }
      );
      logAdminAction(
        req.user!.id,
        'ban_user',
        'user',
        report.target_user_id,
        `Permanently banned @${report.target_username} from report ${reportId}`
      );
    } else if (safeAction === 'unblock') {
      db.prepare("UPDATE users SET status = 'active', suspended_until = NULL WHERE id = ?").run(
        report.target_user_id
      );
      createNotification(
        report.target_user_id,
        req.user!.id,
        'moderation_warning',
        'Account Restored',
        'Your account has been restored by platform moderation.',
        { reportId }
      );
      logAdminAction(
        req.user!.id,
        'unblock_user',
        'user',
        report.target_user_id,
        `Restored @${report.target_username} from report ${reportId}`
      );
    }
  }

  db.prepare(
    'UPDATE reports SET status = ?, resolution_action = ?, admin_note = ?, reviewed_at = ? WHERE id = ?'
  ).run(safeStatus, safeAction === 'none' ? '' : safeAction, cleanNote, Date.now(), reportId);

  logAdminAction(
    req.user!.id,
    'review_report',
    'report',
    reportId,
    `Marked report ${safeStatus}${safeAction !== 'none' ? ` (${safeAction})` : ''}`
  );
  res.json({ ok: true, status: safeStatus, action: safeAction });
});

ownerRouter.post('/communities', (req: AuthedRequest, res) => {
  const { name, category, description, accent } = req.body as {
    name?: string;
    category?: string;
    description?: string;
    accent?: string;
  };
  if (!name?.trim() || !category?.trim()) {
    res.status(400).json({ error: 'Community name and category are required.' });
    return;
  }
  const id = `comm_${crypto.randomUUID()}`;
  db.prepare(
    'INSERT INTO communities (id, name, category, description, member_count, accent, created_at) VALUES (?, ?, ?, ?, 1, ?, ?)'
  ).run(id, name.trim(), category.trim(), (description || '').trim(), accent || '#7C3AED', Date.now());
  logAdminAction(req.user!.id, 'create_community', 'community', id, `Created community ${name}`);
  res.status(201).json({ id });
});

ownerRouter.post('/premium-items', (req: AuthedRequest, res) => {
  const { category, name, description, priceInr } = req.body as {
    category?: string;
    name?: string;
    description?: string;
    priceInr?: number;
  };
  if (!category?.trim() || !name?.trim()) {
    res.status(400).json({ error: 'Category and item name are required.' });
    return;
  }
  const id = `prem_${crypto.randomUUID()}`;
  db.prepare(
    'INSERT INTO premium_items (id, category, name, description, price_inr, preview_token, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)'
  ).run(id, category.trim(), name.trim(), (description || '').trim(), Number(priceInr || 19), 'custom', Date.now());
  logAdminAction(req.user!.id, 'add_premium_item', 'premium_item', id, `Added ${name}`);
  res.status(201).json({ id });
});

ownerRouter.delete('/posts/:id', (req: AuthedRequest, res) => {
  const postId = String(req.params.id);
  db.prepare('DELETE FROM posts WHERE id = ?').run(postId);
  logAdminAction(req.user!.id, 'remove_post', 'post', postId, 'Removed post via content moderation');
  res.json({ ok: true });
});

ownerRouter.post('/memes/:id/decision', (req: AuthedRequest, res) => {
  const memeId = String(req.params.id);
  const { decision } = req.body as { decision?: 'approve' | 'reject' | 'delete' };
  const row = db.prepare('SELECT id, title FROM user_memes WHERE id = ?').get(memeId) as
    | { id: string; title: string }
    | undefined;
  if (!row) {
    res.status(404).json({ error: 'Meme submission not found.' });
    return;
  }
  if (decision === 'delete') {
    db.prepare('DELETE FROM user_memes WHERE id = ?').run(memeId);
    logAdminAction(req.user!.id, 'delete_meme', 'user_meme', memeId, `Deleted meme "${row.title}"`);
  } else if (decision === 'approve' || decision === 'reject') {
    const status = decision === 'approve' ? 'approved' : 'rejected';
    db.prepare('UPDATE user_memes SET status = ? WHERE id = ?').run(status, memeId);
    logAdminAction(req.user!.id, `meme_${status}`, 'user_meme', memeId, `${status.toUpperCase()} meme "${row.title}"`);
  } else {
    res.status(400).json({ error: 'Decision must be approve, reject, or delete.' });
    return;
  }
  res.json({ ok: true });
});

ownerRouter.get('/server-config', (_req: AuthedRequest, res) => {
  res.json({
    serverConfig: {
      ...getServerDeploymentConfig(),
      nodeEnv: process.env.NODE_ENV || 'development',
      distBuilt: fs.existsSync(path.resolve(process.cwd(), 'dist', 'index.html')),
      dataDir: DATA_DIR,
      persistence: getPersistenceStatus(),
    },
  });
});

ownerRouter.put('/server-config', (req: AuthedRequest, res) => {
  const { customDomain, publicUrl, androidPackageName, androidSha256, apkDownloadUrl } = req.body as {
    customDomain?: string;
    publicUrl?: string;
    androidPackageName?: string;
    androidSha256?: string;
    apkDownloadUrl?: string;
  };

  let cleanDomain = (customDomain || '').trim().toLowerCase().replace(/^https?:\/\//, '').replace(/\/+$/, '');
  let cleanPublicUrl = (publicUrl || '').trim().replace(/\/+$/, '');
  if (cleanPublicUrl && !/^https?:\/\/[a-z0-9.-]+(:\d+)?$/i.test(cleanPublicUrl)) {
    res.status(400).json({ error: 'Public URL must start with https:// or http:// (e.g. https://vibetribeofficial.in).' });
    return;
  }
  if (!cleanDomain && cleanPublicUrl) {
    try {
      cleanDomain = new URL(cleanPublicUrl).host;
    } catch {
      // Ignore
    }
  }
  if (cleanDomain && !/^[a-z0-9.-]+(:\d+)?$/i.test(cleanDomain)) {
    res.status(400).json({ error: 'Enter a valid domain name (e.g. vibetribeofficial.in).' });
    return;
  }

  const cleanPkg = normalizeAndroidPackageName(androidPackageName || OFFICIAL_ANDROID_PACKAGE_ID);
  if (!isValidAndroidPackageName(cleanPkg)) {
    res.status(400).json({ error: 'Android package name must look like com.VibeTribeOfficial.app.' });
    return;
  }

  const rawFps = (androidSha256 || '')
    .split(/[\n,]+/)
    .map((s) => normalizeSha256Fingerprint(s))
    .filter(Boolean);
  for (const fp of rawFps) {
    if (!isValidSha256Fingerprint(fp)) {
      res.status(400).json({
        error: 'Android SHA-256 fingerprint must be 32 colon-separated hex pairs (AA:BB:...:FF).',
      });
      return;
    }
  }
  const cleanSha = rawFps.join(',');

  const apkCheck = normalizeApkDownloadUrl(apkDownloadUrl || '');
  if (!apkCheck.valid) {
    res.status(400).json({ error: apkCheck.reason || 'Invalid APK download URL.' });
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
    req.user!.id,
    'update_server_config',
    'server_settings',
    'default',
    `Updated domain (${cleanDomain || 'auto'}), APK link (${apkCheck.url ? 'configured' : 'unset'}) & AssetLinks (${cleanPkg})`
  );

  res.json({
    serverConfig: {
      ...getServerDeploymentConfig(),
      nodeEnv: process.env.NODE_ENV || 'development',
      distBuilt: fs.existsSync(path.resolve(process.cwd(), 'dist', 'index.html')),
      dataDir: DATA_DIR,
      persistence: getPersistenceStatus(),
    },
  });
});

// Disk-backed upload keeps RAM flat inside 256 MB Back4App free containers
const backupUpload = multer({
  dest: DATA_DIR,
  limits: { fileSize: 40 * 1024 * 1024 },
});

ownerRouter.get('/backup/export', (req: AuthedRequest, res) => {
  let tmpPath = '';
  try {
    tmpPath = createAtomicBackupSnapshot(db, DB_FILE_PATH);
    const stamp = new Date().toISOString().slice(0, 10);
    logAdminAction(req.user!.id, 'export_backup', 'database', 'primary', `Exported VIBE TRIBE backup (${stamp})`);
    res.download(tmpPath, `VIBE-TRIBE-backup-${stamp}.db`, () => {
      fs.promises.unlink(tmpPath).catch(() => {});
    });
  } catch (err) {
    if (tmpPath) {
      fs.promises.unlink(tmpPath).catch(() => {});
    }
    res.status(500).json({ error: err instanceof Error ? err.message : 'Unable to export backup snapshot.' });
  }
});

ownerRouter.post('/backup/import', backupUpload.single('backup'), async (req: AuthedRequest, res) => {
  const uploaded = req.file;
  if (!uploaded) {
    res.status(400).json({ error: 'Attach a VIBE TRIBE SQLite .db backup file.' });
    return;
  }
  try {
    const result = await restoreDbFromSqliteFile(uploaded.path, db, DB_FILE_PATH, DatabaseSync);
    logAdminAction(
      req.user!.id,
      'import_backup',
      'database',
      'primary',
      `Restored backup (${result.users} users, ${result.posts} posts, ${result.messages} msgs)`
    );
    res.json({
      ok: true,
      result: { ...result, mediaRestored: 0 },
      persistence: getPersistenceStatus(),
    });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Unable to restore backup file.' });
  } finally {
    fs.promises.unlink(uploaded.path).catch(() => {});
  }
});

ownerRouter.post('/backup/migrate-postgres', async (req: AuthedRequest, res) => {
  const { postgresUrl } = req.body as { postgresUrl?: string };
  const check = validatePostgresMigrateUrl(postgresUrl || '');
  if (!check.valid) {
    res.status(400).json({ error: check.reason || 'Invalid PostgreSQL URL.' });
    return;
  }
  try {
    const result = await importRemoteDataFromPostgresUrl(
      (postgresUrl || '').trim(),
      db,
      DB_FILE_PATH,
      UPLOADS_DIR,
      DatabaseSync
    );
    logAdminAction(
      req.user!.id,
      'migrate_from_postgres',
      'database',
      'primary',
      `Shifted old data from ${check.host} (${result.users} users, ${result.posts} posts, ${result.mediaRestored} media)`
    );
    res.json({
      ok: true,
      sourceHost: check.host,
      result,
      persistence: getPersistenceStatus(),
    });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Unable to migrate from PostgreSQL.' });
  }
});

ownerRouter.post('/backup/sync-cloud', async (req: AuthedRequest, res) => {
  const persistence = getPersistenceStatus();
  if (persistence.mode !== 'postgresql-cloud') {
    res.status(400).json({
      error: 'Set DATABASE_URL (free Neon/Supabase PostgreSQL) in your host environment variables first.',
    });
    return;
  }
  const ok = await flushRemoteDbSync();
  const updated = getPersistenceStatus();
  if (!ok) {
    res.status(502).json({ error: updated.lastError || 'Cloud PostgreSQL sync failed. Check DATABASE_URL.' });
    return;
  }
  logAdminAction(req.user!.id, 'sync_cloud_db', 'database', 'primary', `Synced snapshot to ${updated.host || 'PostgreSQL'}`);
  res.json({ ok: true, persistence: updated });
});
