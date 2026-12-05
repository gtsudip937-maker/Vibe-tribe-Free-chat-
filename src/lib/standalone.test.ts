import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildAllowedOriginsSet,
  buildAndroidAssetLinks,
  isOriginAllowedForRequest,
  isValidAndroidPackageName,
  isValidSha256Fingerprint,
} from './standalone';

test('custom domain allowed origins include apex and www subdomain', () => {
  const set = buildAllowedOriginsSet({
    APP_URL: 'https://vibetribe.in',
    APP_URL_UNUSED: undefined,
  } as { APP_URL: string });

  assert.equal(set.has('https://vibetribe.in'), true);
  assert.equal(set.has('vibetribe.in'), true);
  assert.equal(set.has('www.vibetribe.in'), true);
  assert.equal(set.has('https://www.vibetribe.in'), true);
});

test('origin check allows same-host, configured custom domains, and Bearer-authed APK WebView origins', () => {
  const allowed = buildAllowedOriginsSet({
    CUSTOM_DOMAIN: 'vibetribe.in',
  });

  assert.deepEqual(
    isOriginAllowedForRequest({
      origin: 'https://vibetribe.in',
      host: 'vibetribe.in',
      hasBearerAuth: false,
      allowedOrigins: allowed,
    }),
    { allowed: true, isApkOrigin: false }
  );

  assert.deepEqual(
    isOriginAllowedForRequest({
      origin: 'https://www.vibetribe.in',
      host: 'vibetribe.in',
      hasBearerAuth: false,
      allowedOrigins: allowed,
    }),
    { allowed: true, isApkOrigin: false }
  );

  // Native APK WebView allowed only with explicit Bearer token
  assert.deepEqual(
    isOriginAllowedForRequest({
      origin: 'https://localhost',
      host: 'vibetribe.in',
      hasBearerAuth: true,
      allowedOrigins: allowed,
    }),
    { allowed: true, isApkOrigin: true }
  );

  assert.deepEqual(
    isOriginAllowedForRequest({
      origin: 'https://localhost',
      host: 'vibetribe.in',
      hasBearerAuth: false,
      allowedOrigins: allowed,
    }),
    { allowed: false, isApkOrigin: true }
  );

  assert.deepEqual(
    isOriginAllowedForRequest({
      origin: 'https://evil-phish.example',
      host: 'vibetribe.in',
      hasBearerAuth: true,
      allowedOrigins: allowed,
    }),
    { allowed: false, isApkOrigin: false }
  );
});

test('Android AssetLinks JSON builder validates package name and SHA-256 fingerprint', () => {
  const validFp = 'AA:BB:CC:DD:EE:FF:00:11:22:33:44:55:66:77:88:99:AA:BB:CC:DD:EE:FF:00:11:22:33:44:55:66:77:88:99';
  assert.equal(isValidAndroidPackageName('com.vibetribe.app'), true);
  assert.equal(isValidAndroidPackageName('Invalid Package'), false);
  assert.equal(isValidSha256Fingerprint(validFp.toLowerCase()), true);
  assert.equal(isValidSha256Fingerprint('BAD:FP'), false);

  const links = buildAndroidAssetLinks({
    packageName: 'com.vibetribe.app',
    sha256Fingerprints: [validFp.toLowerCase(), 'invalid'],
  });
  assert.equal(links.length, 1);
  assert.equal(links[0].target.package_name, 'com.vibetribe.app');
  assert.deepEqual(links[0].target.sha256_cert_fingerprints, [validFp]);
});
