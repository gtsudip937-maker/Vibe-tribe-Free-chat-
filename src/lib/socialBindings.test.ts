import test from 'node:test';
import assert from 'node:assert/strict';
import {
  formatSocialBindingLabel,
  normalizeFacebookBinding,
  normalizeInstagramBinding,
  normalizeWhatsAppBinding,
  parseSocialBindingsJson,
  sanitizeSocialBindings,
} from './socialBindings';

test('normalizes Instagram handles and URLs and rejects unsafe schemes', () => {
  assert.deepEqual(normalizeInstagramBinding('@sudip.vibes'), {
    valid: true,
    value: 'https://instagram.com/sudip.vibes',
  });
  assert.deepEqual(normalizeInstagramBinding('https://www.instagram.com/vibetribe_in/?hl=en'), {
    valid: true,
    value: 'https://instagram.com/vibetribe_in',
  });
  assert.equal(normalizeInstagramBinding('javascript:alert(1)').valid, false);
  assert.equal(normalizeInstagramBinding('https://evil.example/foo').valid, false);
});

test('normalizes WhatsApp numbers and wa.me URLs cleanly', () => {
  assert.deepEqual(normalizeWhatsAppBinding('+91 98765-43210'), {
    valid: true,
    value: 'https://wa.me/919876543210',
  });
  assert.deepEqual(normalizeWhatsAppBinding('wa.me/919876543210'), {
    valid: true,
    value: 'https://wa.me/919876543210',
  });
  assert.equal(normalizeWhatsAppBinding('123').valid, false);
  assert.equal(normalizeWhatsAppBinding('data:text/html,hi').valid, false);
});

test('normalizes Facebook handles and links cleanly', () => {
  assert.deepEqual(normalizeFacebookBinding('sudip.dutta'), {
    valid: true,
    value: 'https://facebook.com/sudip.dutta',
  });
  assert.equal(
    normalizeFacebookBinding('https://facebook.com/profile.php?id=10001234').value,
    'https://facebook.com/profile.php?id=10001234'
  );
  assert.equal(normalizeFacebookBinding('javascript:void(0)').valid, false);
});

test('sanitizeSocialBindings and parseSocialBindingsJson handle partial/corrupt inputs safely', () => {
  const checked = sanitizeSocialBindings({
    instagram: '@demo_ig',
    whatsapp: '+91 9876543210',
    facebook: '',
  });
  assert.equal(checked.valid, true);
  assert.deepEqual(checked.bindings, {
    instagram: 'https://instagram.com/demo_ig',
    whatsapp: 'https://wa.me/919876543210',
  });
  assert.deepEqual(parseSocialBindingsJson('not-json'), {});
  assert.equal(formatSocialBindingLabel('instagram', 'https://instagram.com/demo_ig'), '@demo_ig');
  assert.equal(formatSocialBindingLabel('whatsapp', 'https://wa.me/919876543210'), '+919876543210');
  assert.equal(formatSocialBindingLabel('facebook', 'https://facebook.com/demo_fb'), '@demo_fb');
});
