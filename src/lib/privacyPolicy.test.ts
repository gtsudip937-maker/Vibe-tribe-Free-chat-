import test from 'node:test';
import assert from 'node:assert/strict';
import {
  PRIVACY_POLICY_SECTIONS,
  VIBE_TRIBE_APP_NAME,
  renderPrivacyPolicyHtml,
  renderPrivacyPolicyPlainText,
} from './privacyPolicy';

test('privacy policy includes all required VIBE TRIBE disclosures', () => {
  assert.ok(PRIVACY_POLICY_SECTIONS.length >= 6);
  const plain = renderPrivacyPolicyPlainText();
  assert.ok(plain.includes(VIBE_TRIBE_APP_NAME));
  assert.ok(plain.includes('Camera & Microphone'));
  assert.ok(plain.includes('Delete Account'));

  const html = renderPrivacyPolicyHtml('https://vibetribe.example');
  assert.ok(html.includes('<!doctype html>'));
  assert.ok(html.includes('Privacy Policy'));
  assert.ok(html.includes('https://vibetribe.example/'));
});
