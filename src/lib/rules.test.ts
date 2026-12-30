import test from 'node:test';
import assert from 'node:assert/strict';
import {
  INITIAL_FILTERS,
  ALL_CATALOG_FILTERS,
  FILTER_CATEGORIES,
  canUseFilter,
  buildCanvasFilterString,
} from './filters';
import { resolvePostgresConnectionConfig } from './persistenceConfig';
import {
  extractMentionUsernames,
  sanitizeUserTagIds,
  parseStoredUserTags,
  formatMentionTagSummary,
} from './mentions';
import {
  getNotificationVisualKind,
  filterNotificationsByCategory,
  formatNotificationActorHandle,
  isNotificationNavigable,
  isSocialActivityNotification,
  summarizeUnreadActivityCounts,
} from './notifications';
import {
  buildCacheBustedReloadUrl,
  parseClientApkVersionCode,
  shouldPromptApkUpdate,
  shouldPromptAppUpdate,
} from './appVersion';
import {
  resolveBackNavigationAction,
  shouldAllowRootBackExit,
} from './backNavigation';
import {
  buildRtcIceServers,
  clearPendingIceCandidates,
  computeIncomingCallBannerTopPx,
  drainPendingIceCandidates,
  enqueuePendingIceCandidate,
  formatCallMediaErrorMessage,
  resolveCallBackAction,
  shouldPreserveCallOnVisibilityChange,
  shouldTriggerIceRestart,
} from './callSignaling';
import type { AppNotification } from '../types/vibe';
import {
  DEFAULT_SUBSCRIPTION_PLANS,
  ULTIMATE_FEATURE_STATS,
  FREE_VS_PREMIUM_MATRIX,
  computeSubscriptionPeriod,
  isValidSubscriptionPlanId,
} from './subscriptions';
import {
  EFFECTS_CATALOG,
  TEMPLATES_CATALOG,
  canUseEffect,
  canUseTemplate,
} from './effectsAndTemplates';
import {
  GIF_LIBRARY,
  MEME_LIBRARY,
  EXCLUSIVE_EMOJIS,
  canAccessMediaAsset,
  encodeRichMediaToken,
  extractRichMediaFromText,
} from './mediaStickers';
import {
  NICKNAME_DESIGNS,
  UNICODE_FONT_STYLES,
  applyNicknameCase,
  applyNicknameSpacer,
  buildCustomNickname,
  transformNicknameText,
  validateCustomNickname,
} from './nicknames';
import {
  GROUP_THEMES,
  canUseGroupTheme,
  canEditGroupSettings,
} from './groupThemes';
import { SUPPORTED_LANGUAGES, getTranslations, isRtlLanguage } from './i18n';
import {
  normalizeE164,
  normalizeEmail,
  maskPhoneNumber,
  validatePasswordStrength,
  validateResetPassword,
  sanitizeUtrReference,
  isValidUpiId,
  isOtpExpired,
  getResendRemainingSec,
  isPathInsideDir,
  canViewUserProfile,
  canDownloadUserMedia,
  canInitiatePurchase,
  normalizeSupportLink,
  validateManualPaytmSubmission,
} from './security';
import {
  USERNAME_CHANGE_COOLDOWN_MS,
  validateUsernameFormat,
  getUsernameCooldownRemainingMs,
  formatCooldownRemaining,
  generateUsernameCandidates,
} from './username';
import { sanitizeBioLinks } from './bioLinks';
import {
  isResendSandboxOnly,
  normalizeGoogleAppPassword,
  maskGoogleAppPassword,
  resolveEmailDeliveryConfig,
} from './emailConfig';
import { generateSmartColorGrade } from './colorGrade';
import {
  SESSION_COOKIE_NAME,
  SESSION_TTL_MS,
  buildSessionCookieHeader,
  computeSessionExpiry,
  parseCookieValue,
  shouldClearAuthSessionOnError,
  shouldExtendSession,
} from './session';
import {
  ANDROID_GESTURE_BAR_FALLBACK_PX,
  ANDROID_STATUS_BAR_FALLBACK_PX,
  computeMobileSafeAreaFallbacks,
} from './safeArea';
import {
  GITHUB_DEFAULT_APK_RELEASE_URL,
  buildAppSharePayload,
  isRunningInsideAndroidApkOrApp,
  normalizeApkDownloadUrl,
} from './apkDistribution';

test('filters catalog has 20 categories and 220+ distinct filters (15 free + 205+ premium)', () => {
  assert.equal(INITIAL_FILTERS.length, 20);
  assert.equal(FILTER_CATEGORIES.length, 20);
  const freeFilters = INITIAL_FILTERS.filter((f) => f.tier === 'free');
  const initialPremium = INITIAL_FILTERS.filter((f) => f.tier === 'premium');
  assert.equal(freeFilters.length, 15);
  assert.equal(initialPremium.length, 5);
  assert.ok(ALL_CATALOG_FILTERS.length >= 220);
  const uniqueIds = new Set(ALL_CATALOG_FILTERS.map((f) => f.id));
  assert.equal(uniqueIds.size, ALL_CATALOG_FILTERS.length);
  assert.ok(ALL_CATALOG_FILTERS.filter((f) => f.tier === 'premium').length >= 200);
});

test('subscription plans, ultimate feature stats, and comparison matrix match requirements', () => {
  assert.equal(DEFAULT_SUBSCRIPTION_PLANS.length, 5);
  assert.deepEqual(
    DEFAULT_SUBSCRIPTION_PLANS.map((p) => ({ id: p.id, days: p.durationDays, price: p.priceInr })),
    [
      { id: 'weekly', days: 7, price: 19 },
      { id: 'monthly', days: 30, price: 49 },
      { id: 'quarterly', days: 90, price: 129 },
      { id: 'half_yearly', days: 180, price: 229 },
      { id: 'yearly', days: 365, price: 399 },
    ]
  );
  assert.equal(isValidSubscriptionPlanId('monthly'), true);
  assert.equal(isValidSubscriptionPlanId('lifetime'), false);
  const period = computeSubscriptionPeriod(30, null, 1_700_000_000_000);
  assert.equal(period.expiresAt - period.startedAt, 30 * 24 * 60 * 60 * 1000);
  assert.ok(ULTIMATE_FEATURE_STATS.length >= 8);
  assert.ok(FREE_VS_PREMIUM_MATRIX.length >= 8);
});

test('effects, templates, media stickers, nicknames, and group themes meet catalogs and access rules', () => {
  assert.ok(EFFECTS_CATALOG.length >= 22);
  assert.ok(TEMPLATES_CATALOG.length >= 22);
  assert.equal(canUseEffect(EFFECTS_CATALOG.find((e) => e.tier === 'free')!, false), true);
  assert.equal(canUseEffect(EFFECTS_CATALOG.find((e) => e.tier === 'premium')!, false), false);
  assert.equal(canUseEffect(EFFECTS_CATALOG.find((e) => e.tier === 'premium')!, true), true);
  assert.equal(canUseTemplate(TEMPLATES_CATALOG.find((t) => t.tier === 'premium')!, false), false);
  assert.equal(canUseTemplate(TEMPLATES_CATALOG.find((t) => t.tier === 'premium')!, true), true);

  assert.ok(GIF_LIBRARY.length >= 500);
  assert.ok(MEME_LIBRARY.length >= 300);
  assert.ok(EXCLUSIVE_EMOJIS.length >= 100);
  assert.equal(canAccessMediaAsset('free', false), true);
  assert.equal(canAccessMediaAsset('premium', false), false);
  assert.equal(canAccessMediaAsset('premium', true), true);

  const gif = GIF_LIBRARY[0];
  const token = encodeRichMediaToken({
    kind: 'gif',
    id: gif.id,
    title: gif.title,
    glyph: gif.glyph,
    category: gif.category,
    bgFrom: gif.bgFrom,
    bgTo: gif.bgTo,
    accent: gif.accent,
  });
  const parsed = extractRichMediaFromText(`Check this out ${token}`);
  assert.equal(parsed.cleanText, 'Check this out');
  assert.equal(parsed.items.length, 1);
  assert.equal(parsed.items[0].kind, 'gif');

  assert.ok(NICKNAME_DESIGNS.length >= 500);
  assert.ok(UNICODE_FONT_STYLES.length >= 10);
  assert.ok(transformNicknameText('Sudip', UNICODE_FONT_STYLES[1].id).length > 0);
  assert.equal(validateCustomNickname('King Sudip', 'premium', false).valid, false);
  assert.equal(validateCustomNickname('King Sudip', 'premium', true).valid, true);
  assert.equal(validateCustomNickname('<script>', 'free', true).valid, false);

  assert.equal(GROUP_THEMES.length, 30);
  assert.equal(canUseGroupTheme('dark-premium', false), true);
  assert.equal(canUseGroupTheme('neon-purple', false), false);
  assert.equal(canUseGroupTheme('neon-purple', true), true);
  assert.equal(canEditGroupSettings('admin'), true);
  assert.equal(canEditGroupSettings('member'), false);
});

test('filter gating & canvas filter string respects intensity and adjustments', () => {
  const freeFilter = INITIAL_FILTERS[0];
  const premFilter = INITIAL_FILTERS[15];
  assert.equal(canUseFilter(freeFilter, false), true);
  assert.equal(canUseFilter(premFilter, false), false);
  assert.equal(canUseFilter(premFilter, true), true);

  const str = buildCanvasFilterString(freeFilter, {
    intensity: 100,
    brightness: 100,
    contrast: 100,
    saturation: 100,
  });
  assert.ok(str.includes('brightness('));
  assert.ok(str.includes('contrast('));
  assert.ok(str.includes('saturate('));
});

test('multi-language registry supports all 22 languages and RTL scripts', () => {
  assert.equal(SUPPORTED_LANGUAGES.length, 22);
  assert.equal(isRtlLanguage('ur'), true);
  assert.equal(isRtlLanguage('ks'), true);
  assert.equal(isRtlLanguage('hi'), false);
  const hi = getTranslations('hi');
  assert.equal(hi.navHome, 'होम');
  assert.equal(hi.tagline, 'आपकी दुनिया, आपके लोग।');
  const sat = getTranslations('sat');
  assert.ok(sat.navHome.length > 0);
});

test('security helpers enforce email, phone, password strength, UTR, UPI, OTP timing, path confinement, and privacy', () => {
  assert.equal(normalizeE164('+91', '09876543210'), '+919876543210');
  assert.equal(normalizeE164('+91', '123'), null);
  assert.equal(normalizeEmail('  GTSudip937@Gmail.com '), 'gtsudip937@gmail.com');
  assert.equal(normalizeEmail('not-an-email'), null);
  assert.equal(maskPhoneNumber('+919876543210'), '+91••••210');

  assert.equal(validatePasswordStrength('short1').valid, false);
  assert.equal(validatePasswordStrength('onlyletters').valid, false);
  assert.equal(validatePasswordStrength('VibeTribe2026').valid, true);
  assert.equal(validateResetPassword('12345').valid, false);
  assert.equal(validateResetPassword('      ').valid, false);
  assert.equal(validateResetPassword('123456').valid, true);
  assert.equal(validateResetPassword('sudip99').valid, true);

  assert.equal(sanitizeUtrReference(' 432198765432 '), '432198765432');
  assert.equal(sanitizeUtrReference('123'), null);
  assert.equal(isValidUpiId('sudip@okicici'), true);
  assert.equal(isValidUpiId('invalid-upi'), false);

  assert.equal(isOtpExpired(1000, 1000), true);
  assert.equal(isOtpExpired(2000, 1000), false);
  assert.equal(getResendRemainingSec(10_000, 25_000, 60), 45);
  assert.equal(getResendRemainingSec(10_000, 90_000, 60), 0);

  assert.equal(isPathInsideDir('/data/uploads/u1/pic.jpg', '/data/uploads'), true);
  assert.equal(isPathInsideDir('/data/uploads/../secrets.txt', '/data/uploads'), false);

  assert.equal(
    canViewUserProfile('u2', { id: 'u1', profilePrivacy: 'friends', status: 'active' }, true, false),
    true
  );
  assert.equal(
    canViewUserProfile('u2', { id: 'u1', profilePrivacy: 'friends', status: 'active' }, false, false),
    false
  );
  assert.equal(
    canDownloadUserMedia('u2', 'u1', 'public', false, true, false),
    false
  );
  assert.equal(
    canDownloadUserMedia('u1', 'u1', 'private', false, false, false),
    true
  );
  assert.equal(canInitiatePurchase(true).allowed, false);
  assert.equal(canInitiatePurchase(false).allowed, true);

  assert.equal(normalizeSupportLink('+91 98765 43210', 'whatsapp').url, 'https://wa.me/919876543210');
  assert.equal(normalizeSupportLink('@sudip.vibe', 'instagram').url, 'https://instagram.com/sudip.vibe');
  assert.equal(normalizeSupportLink('@vibetribe_help', 'telegram').url, 'https://t.me/vibetribe_help');
  assert.equal(normalizeSupportLink('javascript:alert(1)', 'instagram').valid, false);
});

test('username validation and 15-day cooldown rules enforce valid handles and wait period', () => {
  assert.equal(validateUsernameFormat('ab').valid, false);
  assert.equal(validateUsernameFormat('admin').valid, false);
  assert.equal(validateUsernameFormat('sudip..dutta').valid, false);
  assert.deepEqual(validateUsernameFormat('@Sudip_007'), { valid: true, username: 'sudip_007' });

  const candidates = generateUsernameCandidates('@Sudip_Official');
  assert.ok(candidates.length >= 3);
  for (const c of candidates) {
    assert.equal(validateUsernameFormat(c).valid, true);
  }

  const t0 = 1_700_000_000_000;
  assert.equal(getUsernameCooldownRemainingMs(0, t0), 0);
  const fiveDaysLater = t0 + 5 * 24 * 60 * 60 * 1000;
  const remaining = getUsernameCooldownRemainingMs(t0, fiveDaysLater);
  assert.equal(remaining, 10 * 24 * 60 * 60 * 1000);
  assert.equal(formatCooldownRemaining(remaining), '10 days');
  assert.equal(getUsernameCooldownRemainingMs(t0, t0 + USERNAME_CHANGE_COOLDOWN_MS), 0);

  const bioRes = sanitizeBioLinks([
    { label: '', url: 'instagram.com/sudip' },
    { label: 'YT', url: 'https://youtube.com/@sudip' },
    { label: 'Extra', url: 'https://x.com/ignored' },
  ]);
  assert.equal(bioRes.valid, true);
  assert.equal(bioRes.links.length, 2);
  assert.equal(bioRes.links[0].label, 'Instagram');
  assert.equal(bioRes.links[0].url, 'https://instagram.com/sudip');
  assert.equal(sanitizeBioLinks([{ label: 'Bad', url: 'javascript:alert(1)' }]).valid, false);
});

test('email OTP config prioritizes Owner Panel credentials over env secrets and validates 16-char Google App Passwords', () => {
  assert.deepEqual(normalizeGoogleAppPassword('abcd efgh ijkl mnop'), {
    valid: true,
    normalized: 'abcdefghijklmnop',
  });
  assert.equal(normalizeGoogleAppPassword('shortpass').valid, false);
  assert.equal(maskGoogleAppPassword('abcdefghijklmnop'), '•••• •••• •••• mnop');

  const resolvedWithOwner = resolveEmailDeliveryConfig({
    ownerPanel: {
      gmailUser: 'gtsudip937@gmail.com',
      gmailAppPassword: 'abcd efgh ijkl mnop',
    },
    env: {
      gmailUser: 'stale@gmail.com',
      gmailAppPassword: 'zzzzzzzzzzzzzzzz',
    },
  });
  assert.deepEqual(resolvedWithOwner, {
    provider: 'gmail-smtp',
    source: 'owner-dashboard',
    gmailUser: 'gtsudip937@gmail.com',
    gmailAppPassword: 'abcdefghijklmnop',
  });

  const resolvedFallback = resolveEmailDeliveryConfig({
    ownerPanel: null,
    env: {
      gmailUser: 'fallback@gmail.com',
      gmailAppPassword: '1234567890abcdef',
    },
  });
  assert.deepEqual(resolvedFallback, {
    provider: 'gmail-smtp',
    source: 'secrets',
    gmailUser: 'fallback@gmail.com',
    gmailAppPassword: '1234567890abcdef',
  });

  const resolvedCustomSmtp = resolveEmailDeliveryConfig({
    ownerPanel: {
      smtpHost: 'smtp.hostinger.com',
      smtpPort: 465,
      smtpUser: 'noreply@vibetribe.in',
      smtpPass: 'supersecret-smtp-pass',
      gmailUser: 'gtsudip937@gmail.com',
      gmailAppPassword: 'abcd efgh ijkl mnop',
    },
    env: {
      smtpHost: 'smtp.stale.com',
      smtpUser: 'stale@stale.com',
      smtpPass: 'stalepass',
    },
  });
  assert.deepEqual(resolvedCustomSmtp, {
    provider: 'smtp',
    source: 'owner-dashboard',
    host: 'smtp.hostinger.com',
    port: 465,
    user: 'noreply@vibetribe.in',
    pass: 'supersecret-smtp-pass',
  });

  const resolvedBrevo = resolveEmailDeliveryConfig({
    ownerPanel: {
      brevoApiKey: 'xkeysib-123456',
      brevoSenderEmail: 'GTSudip937@Gmail.com',
      resendApiKey: 're_sandbox_123',
      smtpHost: 'smtp.hostinger.com',
      smtpUser: 'noreply@vibetribe.in',
      smtpPass: 'pass',
    },
    env: {},
  });
  assert.deepEqual(resolvedBrevo, {
    provider: 'brevo',
    source: 'owner-dashboard',
    apiKey: 'xkeysib-123456',
    senderEmail: 'gtsudip937@gmail.com',
    senderName: 'VIBE TRIBE',
  });
  assert.equal(isResendSandboxOnly(resolvedBrevo), false);

  const resolvedWebhook = resolveEmailDeliveryConfig({
    ownerPanel: {
      webhookUrl: 'https://script.google.com/macros/s/abc/exec',
      webhookSecret: 'sec_99',
      resendApiKey: 're_sandbox_123',
    },
    env: {},
  });
  assert.deepEqual(resolvedWebhook, {
    provider: 'webhook',
    source: 'owner-dashboard',
    webhookUrl: 'https://script.google.com/macros/s/abc/exec',
    webhookSecret: 'sec_99',
    senderEmail: '',
  });

  const resendSandbox = resolveEmailDeliveryConfig({
    ownerPanel: { resendApiKey: 're_test_123' },
    env: {},
  });
  assert.equal(isResendSandboxOnly(resendSandbox), true);

  const resendVerifiedDomain = resolveEmailDeliveryConfig({
    ownerPanel: { resendApiKey: 're_live_123', resendFrom: 'VIBE TRIBE <otp@vibetribe.in>' },
    env: {},
  });
  assert.equal(isResendSandboxOnly(resendVerifiedDomain), false);

  assert.equal(resolveEmailDeliveryConfig({ ownerPanel: null, env: {} }), null);
});

test('manual Paytm QR submission validation enforces exact amount, valid UTR, optional screenshot, and UPI format', () => {
  const ok = validateManualPaytmSubmission({
    amountInr: 49,
    expectedPriceInr: 49,
    utr: '432198765432',
    payerUpiId: 'user@paytm',
    screenshotUrl: '/api/media/file/media_123',
  });
  assert.equal(ok.valid, true);
  assert.equal(ok.cleanUtr, '432198765432');
  assert.equal(ok.cleanScreenshotUrl, '/api/media/file/media_123');

  const okNoScreenshot = validateManualPaytmSubmission({
    amountInr: 19,
    expectedPriceInr: 19,
    utr: '512345678901',
  });
  assert.equal(okNoScreenshot.valid, true);
  assert.equal(okNoScreenshot.cleanScreenshotUrl, '');

  const wrongAmount = validateManualPaytmSubmission({
    amountInr: 10,
    expectedPriceInr: 49,
    utr: '432198765432',
  });
  assert.equal(wrongAmount.valid, false);

  const shortUtr = validateManualPaytmSubmission({
    amountInr: 49,
    expectedPriceInr: 49,
    utr: '12345',
  });
  assert.equal(shortUtr.valid, false);

  const badShot = validateManualPaytmSubmission({
    amountInr: 49,
    expectedPriceInr: 49,
    utr: '432198765432',
    screenshotUrl: 'javascript:alert(1)',
  });
  assert.equal(badShot.valid, false);
});

import {
  parseReactionsMap,
  toggleReactionMap,
  buildReplyPreview,
  canMessageBetweenUsers,
  filterMessageableUsers,
} from './chatHelpers';

test('chat reaction toggling and reply preview helpers persist reactions and format attachments', () => {
  const initial = parseReactionsMap('{"❤️":["u1"]}');
  assert.deepEqual(initial, { '❤️': ['u1'] });

  const added = toggleReactionMap(initial, '❤️', 'u2');
  assert.deepEqual(added, { '❤️': ['u1', 'u2'] });

  const toggledOff = toggleReactionMap(added, '❤️', 'u1');
  assert.deepEqual(toggledOff, { '❤️': ['u2'] });

  const emptied = toggleReactionMap(toggledOff, '❤️', 'u2');
  assert.deepEqual(emptied, {});

  assert.deepEqual(parseReactionsMap('not-json'), {});
  assert.equal(buildReplyPreview({ text: 'Hey buddy! What up?' }), 'Hey buddy! What up?');
  assert.equal(buildReplyPreview({ text: '', mediaType: 'image' }), '📷 Photo');
  assert.equal(buildReplyPreview({ text: '', mediaType: 'file', fileName: 'notes.pdf' }), '📄 notes.pdf');
});

test('follow-gated chat helpers allow messaging only when either user follows the other', () => {
  assert.equal(canMessageBetweenUsers(null), false);
  assert.equal(canMessageBetweenUsers({ isFollowing: false, followsMe: false }), false);
  assert.equal(canMessageBetweenUsers({ isFollowing: true, followsMe: false }), true);
  assert.equal(canMessageBetweenUsers({ isFollowing: false, followsMe: true }), true);
  assert.equal(canMessageBetweenUsers({ isFollowing: true, followsMe: true }), true);
  assert.equal(canMessageBetweenUsers({ isFollowing: true, canMessage: false }), false);

  const candidates = [
    { id: 'u1', isFollowing: false, followsMe: false },
    { id: 'u2', isFollowing: true, followsMe: false },
    { id: 'u3', isFollowing: false, followsMe: true },
    { id: 'u4', isFollowing: true, followsMe: true },
  ];
  const existing = new Set(['u2']);
  const filtered = filterMessageableUsers(candidates, existing, (u) => u.id);
  assert.deepEqual(
    filtered.map((u) => u.id),
    ['u3', 'u4']
  );
});

test('local smart color-grading generates bounded mood presets independently without external AI keys', () => {
  const neon = generateSmartColorGrade('Midnight Neon City');
  assert.equal(neon.presetName, 'Midnight Neon');
  assert.ok(neon.brightness >= 75 && neon.brightness <= 125);
  assert.ok(neon.contrast >= 80 && neon.contrast <= 135);
  assert.ok(neon.saturation >= 60 && neon.saturation <= 150);
  assert.ok(neon.intensity >= 60 && neon.intensity <= 100);

  const customA = generateSmartColorGrade('Mountain Breeze');
  const customB = generateSmartColorGrade('Mountain Breeze');
  assert.deepEqual(customA, customB);
  assert.ok(customA.brightness >= 75 && customA.brightness <= 125);
  assert.ok(customA.contrast >= 80 && customA.contrast <= 135);
  assert.ok(customA.saturation >= 60 && customA.saturation <= 150);
  assert.ok(customA.intensity >= 60 && customA.intensity <= 100);
});

test('remote PostgreSQL DATABASE_URL parser handles Neon/Supabase SSL and local/invalid URLs safely', () => {
  assert.equal(resolvePostgresConnectionConfig({}), null);
  assert.equal(resolvePostgresConnectionConfig({ DATABASE_URL: 'not-a-url' }), null);
  assert.equal(resolvePostgresConnectionConfig({ DATABASE_URL: 'mysql://user:pass@host/db' }), null);

  const neon = resolvePostgresConnectionConfig({
    DATABASE_URL: 'postgresql://user:pass@ep-cool-feather.ap-southeast-1.aws.neon.tech/neondb?sslmode=require',
  });
  assert.ok(neon);
  assert.equal(neon.host, 'ep-cool-feather.ap-southeast-1.aws.neon.tech');
  assert.deepEqual(neon.ssl, { rejectUnauthorized: false });

  const local = resolvePostgresConnectionConfig({
    DATABASE_URL: 'postgres://postgres:pass@127.0.0.1:5432/vibetribe',
  });
  assert.ok(local);
  assert.equal(local.ssl, false);

  const disabled = resolvePostgresConnectionConfig({
    DATABASE_URL: 'postgres://postgres:pass@db.example.com:5432/vibetribe?sslmode=disable',
  });
  assert.ok(disabled);
  assert.equal(disabled.ssl, false);
});

test('mention and reel tag helpers extract @handles, sanitize IDs, and format tag summaries cleanly', () => {
  assert.deepEqual(
    extractMentionUsernames('Hangout with @Sudip_01 and @riya.vibe! Ignore email a@b.com and @ab and duplicate @sudip_01.'),
    ['sudip_01', 'riya.vibe']
  );
  assert.deepEqual(extractMentionUsernames(''), []);

  assert.deepEqual(
    sanitizeUserTagIds([' u1 ', 'u1', '', 42, 'u2', 'u3'], 2),
    ['u1', 'u2']
  );
  assert.deepEqual(sanitizeUserTagIds('not-an-array'), []);

  const parsed = parseStoredUserTags(
    JSON.stringify([
      { id: 'u1', username: 'Sudip', displayName: 'Sudip Dutta', isPremium: true },
      { id: 'u1', username: 'dup', displayName: 'Dup' },
      { id: '', username: 'invalid' },
      { id: 'u2', username: 'Aarav', avatarUrl: '/a.jpg' },
    ])
  );
  assert.equal(parsed.length, 2);
  assert.equal(parsed[0].username, 'sudip');
  assert.equal(parsed[0].isPremium, true);
  assert.equal(parsed[1].displayName, 'aarav');
  assert.deepEqual(parseStoredUserTags('invalid-json'), []);

  const summary = formatMentionTagSummary(
    [
      { id: '1', username: 'u1', displayName: 'U1' },
      { id: '2', username: 'u2', displayName: 'U2' },
      { id: '3', username: 'u3', displayName: 'U3' },
      { id: '4', username: 'u4', displayName: 'U4' },
    ],
    2
  );
  assert.equal(summary.visible.length, 2);
  assert.equal(summary.extraCount, 2);
});

test('notification helpers classify follow/like/comment/tag symbols, filter categories, and format actor @IDs', () => {
  assert.equal(getNotificationVisualKind('follow'), 'follow');
  assert.equal(getNotificationVisualKind('like'), 'like');
  assert.equal(getNotificationVisualKind('comment'), 'comment');
  assert.equal(getNotificationVisualKind('story_mention'), 'tag');
  assert.equal(getNotificationVisualKind('reel_tag'), 'tag');
  assert.equal(getNotificationVisualKind('story_reaction'), 'story');

  const items: AppNotification[] = [
    {
      id: 'n1',
      type: 'follow',
      title: 'New follower',
      body: '@friend2 started following you',
      isRead: false,
      actorId: 'u2',
      actor: { id: 'u2', username: 'friend2', displayName: 'Friend Two' },
      meta: { userId: 'u2' },
      createdAt: 1000,
    },
    {
      id: 'n2',
      type: 'like',
      title: 'Liked your Reel',
      body: '@friend2 liked your Reel',
      isRead: false,
      actorId: 'u2',
      actor: { id: 'u2', username: 'friend2', displayName: 'Friend Two' },
      meta: { postId: 'p1', isReel: true, userId: 'u2' },
      createdAt: 2000,
    },
    {
      id: 'n3',
      type: 'comment',
      title: 'Commented on your Post',
      body: '@friend2 commented: Nice!',
      isRead: true,
      actorId: 'u2',
      actor: { id: 'u2', username: 'friend2', displayName: 'Friend Two' },
      meta: { postId: 'p2', isReel: false, userId: 'u2' },
      createdAt: 3000,
    },
  ];

  assert.equal(filterNotificationsByCategory(items, 'all').length, 3);
  assert.deepEqual(
    filterNotificationsByCategory(items, 'follows').map((x) => x.id),
    ['n1']
  );
  assert.deepEqual(
    filterNotificationsByCategory(items, 'likes').map((x) => x.id),
    ['n2']
  );
  assert.deepEqual(
    filterNotificationsByCategory(items, 'comments').map((x) => x.id),
    ['n3']
  );
  assert.equal(formatNotificationActorHandle(items[0]), '@friend2');
  assert.equal(isNotificationNavigable(items[0]), true);
});

test('persistent session helpers compute 365-day sliding expiry, parse HttpOnly cookies, and keep login alive on transient errors', () => {
  const now = 1_700_000_000_000;
  assert.equal(computeSessionExpiry(now), now + SESSION_TTL_MS);
  assert.equal(shouldExtendSession(now + 340 * 24 * 60 * 60 * 1000, now), false);
  assert.equal(shouldExtendSession(now + 200 * 24 * 60 * 60 * 1000, now), true);
  assert.equal(shouldExtendSession(now - 1000, now), false);

  assert.equal(shouldClearAuthSessionOnError({ status: 401 }), true);
  assert.equal(shouldClearAuthSessionOnError({ status: 403 }), true);
  assert.equal(shouldClearAuthSessionOnError({ status: 500 }), false);
  assert.equal(shouldClearAuthSessionOnError({ status: 502 }), false);
  assert.equal(shouldClearAuthSessionOnError({ status: 503 }), false);
  assert.equal(shouldClearAuthSessionOnError(new Error('Failed to fetch')), false);

  const cookieHeader = `foo=bar; ${SESSION_COOKIE_NAME}=tok%2B123%3D; other=val`;
  assert.equal(parseCookieValue(cookieHeader, SESSION_COOKIE_NAME), 'tok+123=');
  assert.equal(parseCookieValue(cookieHeader, 'missing'), undefined);

  const httpsCookie = buildSessionCookieHeader({
    value: 'abc123',
    maxAgeSec: 31536000,
    isSecureContext: true,
  });
  assert.ok(httpsCookie.includes('HttpOnly'));
  assert.ok(httpsCookie.includes('SameSite=None'));
  assert.ok(httpsCookie.includes('Secure'));
  assert.ok(httpsCookie.includes('Partitioned'));
  assert.ok(httpsCookie.includes('Max-Age=31536000'));

  const httpLocalCookie = buildSessionCookieHeader({
    value: 'abc123',
    maxAgeSec: 31536000,
    isSecureContext: false,
  });
  assert.ok(httpLocalCookie.includes('HttpOnly'));
  assert.ok(httpLocalCookie.includes('SameSite=Lax'));
  assert.equal(httpLocalCookie.includes('Secure'), false);
});

test('mobile safe-area fallback protects header from Android status bar when WebView reports 0px top inset', () => {
  assert.deepEqual(
    computeMobileSafeAreaFallbacks({
      innerWidth: 1440,
      innerHeight: 900,
      screenHeight: 900,
      measuredInsetTopPx: 0,
      measuredInsetBottomPx: 0,
      isStandalone: true,
      userAgent: 'Mozilla/5.0 (Windows NT 10.0)',
    }),
    { topPx: 0, bottomPx: 0 }
  );

  assert.deepEqual(
    computeMobileSafeAreaFallbacks({
      innerWidth: 390,
      innerHeight: 844,
      screenHeight: 844,
      measuredInsetTopPx: 0,
      measuredInsetBottomPx: 0,
      isStandalone: false,
      userAgent: 'Mozilla/5.0 (Linux; Android 14; Pixel; wv)',
    }),
    {
      topPx: ANDROID_STATUS_BAR_FALLBACK_PX,
      bottomPx: ANDROID_GESTURE_BAR_FALLBACK_PX,
    }
  );

  // Android edge-to-edge WebView with 56px bottom system nav bar (no URL bar) still gets top status-bar clearance
  assert.deepEqual(
    computeMobileSafeAreaFallbacks({
      innerWidth: 390,
      innerHeight: 788,
      screenHeight: 844,
      measuredInsetTopPx: 0,
      measuredInsetBottomPx: 0,
      isStandalone: false,
      userAgent: 'Mozilla/5.0 (Linux; Android 14; Realme) Chrome/126.0',
    }),
    {
      topPx: ANDROID_STATUS_BAR_FALLBACK_PX,
      bottomPx: 0,
    }
  );

  // Regular mobile Chrome with browser URL bar + status bar (> 96px diff) should not get extra top padding
  assert.deepEqual(
    computeMobileSafeAreaFallbacks({
      innerWidth: 390,
      innerHeight: 700,
      screenHeight: 844,
      measuredInsetTopPx: 0,
      measuredInsetBottomPx: 0,
      isStandalone: false,
      userAgent: 'Mozilla/5.0 (Linux; Android 14; Pixel) Chrome/126.0',
    }),
    { topPx: 0, bottomPx: 0 }
  );

  // OS-provided non-zero inset is preserved verbatim (at least 44px on standalone/WebView)
  assert.deepEqual(
    computeMobileSafeAreaFallbacks({
      innerWidth: 390,
      innerHeight: 844,
      screenHeight: 844,
      measuredInsetTopPx: 47,
      measuredInsetBottomPx: 24,
      isStandalone: true,
      userAgent: 'Mozilla/5.0 (iPhone)',
    }),
    { topPx: 47, bottomPx: 24 }
  );
});

test('APK distribution helpers normalize Google Drive/GitHub links, detect APK WebView, and build share payloads', () => {
  assert.deepEqual(normalizeApkDownloadUrl(''), { valid: true, url: '' });
  assert.equal(normalizeApkDownloadUrl('javascript:alert(1)').valid, false);
  assert.equal(normalizeApkDownloadUrl('/../etc/passwd').valid, false);

  assert.deepEqual(
    normalizeApkDownloadUrl('https://drive.google.com/file/d/1AbCdEfGhIjKlMnOpQrStUvWxYz/view?usp=sharing'),
    {
      valid: true,
      url: 'https://drive.google.com/uc?export=download&id=1AbCdEfGhIjKlMnOpQrStUvWxYz',
    }
  );
  assert.deepEqual(normalizeApkDownloadUrl(GITHUB_DEFAULT_APK_RELEASE_URL), {
    valid: true,
    url: GITHUB_DEFAULT_APK_RELEASE_URL,
  });

  assert.equal(
    isRunningInsideAndroidApkOrApp({
      isStandalone: false,
      userAgent: 'Mozilla/5.0 (Linux; Android 14; Pixel; wv) Chrome/126.0',
    }),
    true
  );
  assert.equal(
    isRunningInsideAndroidApkOrApp({
      isStandalone: false,
      userAgent: 'Mozilla/5.0 (Linux; Android 14; Pixel) Chrome/126.0 Mobile Safari/537.36',
    }),
    false
  );

  const shareWithApk = buildAppSharePayload({
    origin: 'https://vibe-tribe-3or6.onrender.com',
    hasApkDownload: true,
  });
  assert.equal(shareWithApk.apkShareUrl, 'https://vibe-tribe-3or6.onrender.com/download-apk');
  assert.ok(shareWithApk.text.includes('/download-apk'));
});

test('live OTA update helpers compare build IDs, respect dismiss state, and bust cache without losing path', () => {
  assert.equal(
    shouldPromptAppUpdate({ clientBuildId: 'vt-100', serverBuildId: 'vt-100' }),
    false
  );
  assert.equal(
    shouldPromptAppUpdate({ clientBuildId: 'dev', serverBuildId: 'vt-200' }),
    false
  );
  assert.equal(
    shouldPromptAppUpdate({ clientBuildId: 'vt-100', serverBuildId: 'vt-200' }),
    true
  );
  assert.equal(
    shouldPromptAppUpdate({ clientBuildId: 'vt-100', serverBuildId: 'vt-200', dismissedBuildId: 'vt-200' }),
    false
  );
  assert.equal(
    buildCacheBustedReloadUrl('https://vibe-tribe-3or6.onrender.com/?tab=home', 'vt-200'),
    'https://vibe-tribe-3or6.onrender.com/?tab=home&v=vt-200'
  );
});

test('social activity summary separates follows/likes/comments from chat messages cleanly', () => {
  const sample: Array<Pick<AppNotification, 'type' | 'isRead'>> = [
    { type: 'follow', isRead: false },
    { type: 'follow', isRead: false },
    { type: 'follow', isRead: true },
    { type: 'like', isRead: false },
    { type: 'story_reaction', isRead: false },
    { type: 'comment', isRead: false },
    { type: 'message', isRead: false },
    { type: 'call', isRead: false },
  ];

  assert.equal(isSocialActivityNotification({ type: 'follow' }), true);
  assert.equal(isSocialActivityNotification({ type: 'like' }), true);
  assert.equal(isSocialActivityNotification({ type: 'comment' }), true);
  assert.equal(isSocialActivityNotification({ type: 'message' }), false);
  assert.equal(isSocialActivityNotification({ type: 'call' }), false);

  assert.deepEqual(summarizeUnreadActivityCounts(sample), {
    follows: 2,
    likes: 2,
    comments: 1,
    total: 5,
  });
});

test('back navigation closes top overlays, child sub-views, and returns to home before double-back exit', () => {
  assert.equal(
    resolveBackNavigationAction({ activeView: 'chats', hasAuthModal: true, hasChildOverlayOpen: true }),
    'close_auth_modal'
  );
  assert.equal(
    resolveBackNavigationAction({ activeView: 'chats', hasChildOverlayOpen: true }),
    'run_child_back'
  );
  assert.equal(
    resolveBackNavigationAction({ activeView: 'chats', hasChildOverlayOpen: false }),
    'navigate_home'
  );
  assert.equal(
    resolveBackNavigationAction({ activeView: 'home' }),
    'confirm_exit'
  );

  const first = shouldAllowRootBackExit(0, 1000);
  assert.equal(first.allowExit, false);
  assert.equal(first.nextLastPressMs, 1000);

  const secondFast = shouldAllowRootBackExit(first.nextLastPressMs, 2500);
  assert.equal(secondFast.allowExit, true);

  const secondSlow = shouldAllowRootBackExit(first.nextLastPressMs, 5000);
  assert.equal(secondSlow.allowExit, false);
});

test('android APK version detection and update suppression prevent repeat post-update popups', async () => {
  const {
    LATEST_ANDROID_APK_VERSION_CODE,
    resolveClientApkVersionCode,
    shouldPromptAppUpdate,
  } = await import('./appVersion');

  assert.equal(LATEST_ANDROID_APK_VERSION_CODE, 7);
  assert.equal(parseClientApkVersionCode('Mozilla/5.0 Chrome/130.0'), null);
  assert.equal(parseClientApkVersionCode('Mozilla/5.0 VibeTribeAPK/1.0'), 1);
  assert.equal(parseClientApkVersionCode('Mozilla/5.0 VibeTribeAPK/1.1.0 VibeTribeCode/2'), 2);
  assert.equal(parseClientApkVersionCode('Mozilla/5.0 VibeTribeAPK/1.2.0 VibeTribeCode/3'), 3);
  assert.equal(parseClientApkVersionCode('Mozilla/5.0 VibeTribeAPK/1.3.0 VibeTribeCode/4'), 4);
  assert.equal(parseClientApkVersionCode('Mozilla/5.0 VibeTribeAPK/1.4.0 VibeTribeCode/5'), 5);
  assert.equal(parseClientApkVersionCode('Mozilla/5.0 VibeTribeAPK/1.5.0 VibeTribeCode/6'), 6);
  assert.equal(parseClientApkVersionCode('Mozilla/5.0 VibeTribeAPK/1.6.0 VibeTribeCode/7'), 7);
  assert.equal(resolveClientApkVersionCode('Mozilla/5.0', 7), 7);

  assert.equal(
    shouldPromptApkUpdate({
      clientApkVersionCode: 1,
      serverApkVersionCode: 4,
      apkDownloadReady: true,
    }),
    true
  );
  assert.equal(
    shouldPromptApkUpdate({
      clientApkVersionCode: 3,
      serverApkVersionCode: 3,
      apkDownloadReady: true,
    }),
    false
  );
  assert.equal(
    shouldPromptApkUpdate({
      clientApkVersionCode: 1,
      serverApkVersionCode: 3,
      apkDownloadReady: true,
      dismissedApkVersion: 3,
    }),
    false
  );
  assert.equal(
    shouldPromptAppUpdate({
      clientBuildId: 'vt-100',
      serverBuildId: 'vt-200',
      appliedBuildId: 'vt-200',
    }),
    false
  );
  assert.equal(
    shouldPromptAppUpdate({
      clientBuildId: 'vt-200',
      serverBuildId: 'vt-300',
      appliedBuildId: 'vt-200',
    }),
    true
  );
});

test('WebRTC call signaling helper buffers early ICE candidates, returns STUN servers, and formats permission errors', () => {
  clearPendingIceCandidates();
  enqueuePendingIceCandidate('call_1', { candidate: 'candidate:1 1 udp 2122 1.2.3.4 5000 typ host' });
  enqueuePendingIceCandidate('call_1', { candidate: 'candidate:2 1 udp 2122 5.6.7.8 5001 typ srflx' });

  const drained = drainPendingIceCandidates('call_1');
  assert.equal(drained.length, 2);
  assert.equal(drainPendingIceCandidates('call_1').length, 0);

  const iceServers = buildRtcIceServers();
  assert.ok(iceServers.length >= 2);

  assert.ok(
    formatCallMediaErrorMessage({ name: 'NotAllowedError' }, 'video').includes('Camera & Microphone')
  );
});

test('calling overlay clears mobile status bar, minimizes on back instead of cutting, and recovers on disconnect', () => {
  // Mobile with 0px reported inset still stays well below the 42px status bar + 22px gap
  const mobileZeroInset = computeIncomingCallBannerTopPx({
    safeTopPx: 0,
    viewportWidth: 390,
  });
  assert.ok(mobileZeroInset >= 64);

  // Android APK with 50px status bar fallback adds 22px clearance cleanly
  assert.equal(
    computeIncomingCallBannerTopPx({ safeTopPx: 50, viewportWidth: 390 }),
    72
  );

  // Desktop leaves compact 18px top spacing
  assert.equal(
    computeIncomingCallBannerTopPx({ safeTopPx: 0, viewportWidth: 1280 }),
    18
  );

  // Back button minimizes expanded active call instead of disconnecting; minimized call passes navigation through
  assert.equal(
    resolveCallBackAction({ hasActiveCall: true, isMinimized: false }),
    'minimize_call'
  );
  assert.equal(
    resolveCallBackAction({ hasActiveCall: true, isMinimized: true }),
    'pass_through'
  );
  assert.equal(
    resolveCallBackAction({ hasActiveCall: false, isMinimized: false }),
    'pass_through'
  );

  // Screen lock / background visibility changes preserve active call and trigger ICE recovery on transient drop
  assert.equal(shouldPreserveCallOnVisibilityChange({ callId: 'call_42' }), true);
  assert.equal(shouldPreserveCallOnVisibilityChange(null), false);
  assert.equal(
    shouldTriggerIceRestart({
      hasActiveCall: true,
      iceConnectionState: 'disconnected',
      connectionState: 'disconnected',
    }),
    true
  );
  assert.equal(
    shouldTriggerIceRestart({
      hasActiveCall: true,
      iceConnectionState: 'connected',
      connectionState: 'connected',
    }),
    false
  );
  assert.equal(
    shouldTriggerIceRestart({
      hasActiveCall: true,
      iceConnectionState: 'failed',
      hasPendingRestart: true,
    }),
    false
  );
});

test('custom nickname builder applies case, letter spacing, Unicode fonts, prefix/suffix, and enforces 48-char cap', () => {
  assert.equal(applyNicknameCase('sudip dutta', 'upper'), 'SUDIP DUTTA');
  assert.equal(applyNicknameCase('SUDIP DUTTA', 'lower'), 'sudip dutta');
  assert.equal(applyNicknameCase('sudip dutta', 'title'), 'Sudip Dutta');
  assert.equal(applyNicknameCase('SuDiP', 'normal'), 'SuDiP');

  assert.equal(applyNicknameSpacer('Vibe', 'none'), 'Vibe');
  assert.equal(applyNicknameSpacer('Vibe', 'dot'), 'V·i·b·e');
  assert.equal(applyNicknameSpacer('Vibe', 'star'), 'V✦i✦b✦e');
  assert.equal(applyNicknameSpacer('Vibe', 'dash'), 'V•i•b•e');
  assert.equal(applyNicknameSpacer('Vibe', 'space'), 'V i b e');

  const styled = buildCustomNickname({
    baseText: 'sudip',
    styleId: 'bold-sans',
    prefix: '♛ ',
    suffix: ' ✨',
    caseMode: 'upper',
    spacerMode: 'dot',
  });
  assert.ok(styled.startsWith('♛ '));
  assert.ok(styled.endsWith(' ✨'));
  assert.ok(styled.includes('·'));
  assert.ok(styled.length <= 48);

  const clamped = buildCustomNickname({
    baseText: 'ABCDEFGHIJKLMNOPQRSTUVWXYZ12',
    styleId: 'classic',
    prefix: '꧁꧁꧁꧁꧁',
    suffix: '꧂꧂꧂꧂꧂',
    spacerMode: 'star',
  });
  assert.ok(clamped.length <= 48);
});
