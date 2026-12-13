import test from 'node:test';
import assert from 'node:assert/strict';
import {
  OFFICIAL_ANDROID_PACKAGE_ID,
  OFFICIAL_APP_DOMAIN,
  OFFICIAL_PUBLIC_URL,
  buildAllowedOriginsSet,
  buildAndroidAssetLinks,
  isOriginAllowedForRequest,
  isValidAndroidPackageName,
  isValidSha256Fingerprint,
  normalizeAndroidPackageName,
} from './standalone';

test('custom domain allowed origins include apex and www subdomain', () => {
  const set = buildAllowedOriginsSet({
    APP_URL: OFFICIAL_PUBLIC_URL,
    APP_URL_UNUSED: undefined,
  } as { APP_URL: string });

  assert.equal(set.has('https://vibetribeofficial.in'), true);
  assert.equal(set.has('vibetribeofficial.in'), true);
  assert.equal(set.has('www.vibetribeofficial.in'), true);
  assert.equal(set.has('https://www.vibetribeofficial.in'), true);
});

test('origin check allows same-host, configured custom domains, and Bearer-authed APK WebView origins', () => {
  const allowed = buildAllowedOriginsSet({
    CUSTOM_DOMAIN: OFFICIAL_APP_DOMAIN,
  });

  assert.deepEqual(
    isOriginAllowedForRequest({
      origin: 'https://vibetribeofficial.in',
      host: 'vibetribeofficial.in',
      hasBearerAuth: false,
      allowedOrigins: allowed,
    }),
    { allowed: true, isApkOrigin: false }
  );

  assert.deepEqual(
    isOriginAllowedForRequest({
      origin: 'https://www.vibetribeofficial.in',
      host: 'vibetribeofficial.in',
      hasBearerAuth: false,
      allowedOrigins: allowed,
    }),
    { allowed: true, isApkOrigin: false }
  );

  // Native APK WebView allowed only with explicit Bearer token
  assert.deepEqual(
    isOriginAllowedForRequest({
      origin: 'https://localhost',
      host: 'vibetribeofficial.in',
      hasBearerAuth: true,
      allowedOrigins: allowed,
    }),
    { allowed: true, isApkOrigin: true }
  );

  assert.deepEqual(
    isOriginAllowedForRequest({
      origin: 'https://localhost',
      host: 'vibetribeofficial.in',
      hasBearerAuth: false,
      allowedOrigins: allowed,
    }),
    { allowed: false, isApkOrigin: true }
  );

  assert.deepEqual(
    isOriginAllowedForRequest({
      origin: 'https://evil-phish.example',
      host: 'vibetribeofficial.in',
      hasBearerAuth: true,
      allowedOrigins: allowed,
    }),
    { allowed: false, isApkOrigin: false }
  );
});

test('Android AssetLinks JSON builder validates VibeTribeOfficial package name and SHA-256 fingerprint', () => {
  const validFp = 'AA:BB:CC:DD:EE:FF:00:11:22:33:44:55:66:77:88:99:AA:BB:CC:DD:EE:FF:00:11:22:33:44:55:66:77:88:99';
  assert.equal(normalizeAndroidPackageName('VibeTribeOfficial'), OFFICIAL_ANDROID_PACKAGE_ID);
  assert.equal(isValidAndroidPackageName(OFFICIAL_ANDROID_PACKAGE_ID), true);
  assert.equal(isValidAndroidPackageName('Invalid Package'), false);
  assert.equal(isValidSha256Fingerprint(validFp.toLowerCase()), true);
  assert.equal(isValidSha256Fingerprint('BAD:FP'), false);

  const links = buildAndroidAssetLinks({
    packageName: OFFICIAL_ANDROID_PACKAGE_ID,
    sha256Fingerprints: [validFp.toLowerCase(), 'invalid'],
  });
  assert.equal(links.length, 1);
  assert.equal(links[0].target.package_name, OFFICIAL_ANDROID_PACKAGE_ID);
  assert.deepEqual(links[0].target.sha256_cert_fingerprints, [validFp]);
});
