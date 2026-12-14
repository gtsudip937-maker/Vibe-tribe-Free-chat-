import test from 'node:test';
import assert from 'node:assert/strict';
import {
  PROMO_REEL_MIN_FOLLOWERS,
  canCreatePromotionReel,
  getPromoReelEligibility,
  sanitizePromoLabel,
  validatePromotionLink,
} from './promoReels.ts';

test('Admin (owner) always has Promotion Reel access even with 0 followers', () => {
  assert.equal(canCreatePromotionReel({ role: 'owner', followersCount: 0 }), true);
  const status = getPromoReelEligibility({ role: 'owner', followersCount: 0 });
  assert.equal(status.eligible, true);
  assert.equal(status.isAdmin, true);
  assert.equal(status.remainingFollowers, 0);
  assert.equal(status.progressPct, 100);
});

test('Regular users require strictly 1000 followers for Promotion Reels', () => {
  assert.equal(PROMO_REEL_MIN_FOLLOWERS, 1000);
  assert.equal(canCreatePromotionReel(null), false);
  assert.equal(canCreatePromotionReel({ role: 'user', followersCount: 0 }), false);
  assert.equal(canCreatePromotionReel({ role: 'user', followersCount: 999 }), false);
  assert.equal(canCreatePromotionReel({ role: 'user', followersCount: 1000 }), true);
  assert.equal(canCreatePromotionReel({ role: 'user', followersCount: 5400 }), true);

  const locked = getPromoReelEligibility({ role: 'user', followersCount: 999 });
  assert.equal(locked.eligible, false);
  assert.equal(locked.isAdmin, false);
  assert.equal(locked.remainingFollowers, 1);
  assert.equal(locked.progressPct, 99);

  const unlocked = getPromoReelEligibility({ role: 'user', followersCount: 1000 });
  assert.equal(unlocked.eligible, true);
  assert.equal(unlocked.remainingFollowers, 0);
  assert.equal(unlocked.progressPct, 100);
});

test('validatePromotionLink accepts valid public product links and normalizes bare domains', () => {
  const amazon = validatePromotionLink('https://www.amazon.in/dp/B09XYZ123?tag=vt');
  assert.equal(amazon.valid, true);
  assert.equal(amazon.normalizedUrl, 'https://www.amazon.in/dp/B09XYZ123?tag=vt');
  assert.equal(amazon.hostname, 'amazon.in');

  const bare = validatePromotionLink('myshop.in/products/earbuds');
  assert.equal(bare.valid, true);
  assert.equal(bare.normalizedUrl, 'https://myshop.in/products/earbuds');
  assert.equal(bare.hostname, 'myshop.in');
});

test('validatePromotionLink blocks XSS schemes, credentials, and private/loopback SSRF targets', () => {
  for (const bad of [
    '',
    'javascript:alert(1)',
    '  JAVASCRIPT:alert(document.cookie)',
    'data:text/html,<script>alert(1)</script>',
    'vbscript:msgbox(1)',
    'file:///etc/passwd',
    'http://localhost:3000/admin',
    'https://127.0.0.1/secret',
    'http://169.254.169.254/latest/meta-data',
    'http://192.168.1.1/router',
    'http://10.0.0.5/internal',
    'https://user:pass@amazon.in/item',
    'http://intranet',
    'https://bad host.com/item',
  ]) {
    const res = validatePromotionLink(bad);
    assert.equal(res.valid, false, `Expected link to be rejected: ${bad}`);
  }
});

test('sanitizePromoLabel trims control characters, caps length, and defaults cleanly', () => {
  assert.equal(sanitizePromoLabel(''), 'Shop Product');
  assert.equal(sanitizePromoLabel('   \n\t  '), 'Shop Product');
  assert.equal(sanitizePromoLabel('  Buy\u0007 Headphones Now  '), 'Buy Headphones Now');
  assert.equal(sanitizePromoLabel('A'.repeat(60)).length, 36);
});
