import test from 'node:test';
import assert from 'node:assert/strict';
import { ALL_CATALOG_FILTERS } from './filters';
import {
  DEFAULT_STUDIO_ADJUSTMENTS,
  buildFilterThumbnailCss,
  countActiveEdits,
  hasCustomAdjustments,
} from './studioEditor';
import {
  isApkWebViewRequestHeader,
  isRunningInsideVibeTribeApk,
} from './apkDistribution';

test('studioEditor pure helpers detect adjustments, generate CSS previews, and count edits accurately', () => {
  assert.equal(hasCustomAdjustments(DEFAULT_STUDIO_ADJUSTMENTS), false);
  assert.equal(
    hasCustomAdjustments({ ...DEFAULT_STUDIO_ADJUSTMENTS, brightness: 115 }),
    true
  );

  const defaultFilter = ALL_CATALOG_FILTERS[0];
  const altFilter = ALL_CATALOG_FILTERS[1];

  assert.equal(
    countActiveEdits({
      filterId: defaultFilter.id,
      defaultFilterId: defaultFilter.id,
      hasEffect: false,
      hasTemplate: false,
      adjustments: DEFAULT_STUDIO_ADJUSTMENTS,
      rotation: 0,
      cropSquare: false,
      hasOverlayText: false,
      stickersCount: 0,
    }),
    0
  );

  assert.equal(
    countActiveEdits({
      filterId: altFilter.id,
      defaultFilterId: defaultFilter.id,
      hasEffect: true,
      hasTemplate: true,
      adjustments: { ...DEFAULT_STUDIO_ADJUSTMENTS, contrast: 120 },
      rotation: 90,
      cropSquare: true,
      hasOverlayText: true,
      stickersCount: 2,
    }),
    8
  );

  const previewCss = buildFilterThumbnailCss(altFilter);
  assert.equal(typeof previewCss, 'string');
  assert.ok(previewCss.length > 0);
});

test('isRunningInsideVibeTribeApk shows Get App on websites/social browsers and hides it inside VIBE TRIBE APK', () => {
  // Instagram / Facebook / WhatsApp in-app browsers + normal Chrome must see Get App (website)
  assert.equal(
    isRunningInsideVibeTribeApk({
      isStandalone: false,
      userAgent:
        'Mozilla/5.0 (Linux; Android 14; CPH2481; wv) AppleWebKit/537.36 Version/4.0 Chrome/126.0 Mobile Safari/537.36 Instagram 330.0',
    }),
    false
  );
  assert.equal(
    isRunningInsideVibeTribeApk({
      isStandalone: false,
      userAgent:
        'Mozilla/5.0 (Linux; Android 14; Pixel; wv) AppleWebKit/537.36 Chrome/126.0 [FBAN/EMA;FBAV/410.0]',
    }),
    false
  );
  assert.equal(
    isRunningInsideVibeTribeApk({
      isStandalone: false,
      userAgent: 'Mozilla/5.0 (Linux; Android 14; Pixel) AppleWebKit/537.36 Chrome/126.0 Mobile Safari/537.36',
    }),
    false
  );

  // VIBE TRIBE APK (legacy Android WebView, autostart=1, VibeTribeAPK UA, or native bridge) hides Get App
  assert.equal(
    isRunningInsideVibeTribeApk({
      isStandalone: false,
      userAgent: 'Mozilla/5.0 (Linux; Android 14; Pixel; wv) AppleWebKit/537.36 Chrome/126.0 Mobile Safari/537.36',
    }),
    true
  );
  assert.equal(
    isRunningInsideVibeTribeApk({
      isStandalone: false,
      userAgent: 'Mozilla/5.0 Chrome/130.0',
      isAutostartApp: true,
    }),
    true
  );
  assert.equal(
    isRunningInsideVibeTribeApk({
      isStandalone: false,
      userAgent: 'Mozilla/5.0 (Linux; Android 14; Pixel; wv) VibeTribeAPK/1.3.0 VibeTribeCode/4',
    }),
    true
  );
  assert.equal(
    isRunningInsideVibeTribeApk({
      isStandalone: false,
      userAgent: 'Mozilla/5.0 Chrome/130.0',
      hasAndroidBridge: true,
    }),
    true
  );
  assert.equal(
    isRunningInsideVibeTribeApk({
      isStandalone: true,
      userAgent: 'Mozilla/5.0 Chrome/130.0',
    }),
    true
  );
  assert.equal(
    isRunningInsideVibeTribeApk({
      isStandalone: false,
      userAgent: 'Mozilla/5.0 Chrome/130.0',
      hasApkWebViewHeader: true,
    }),
    true
  );

  assert.equal(
    isApkWebViewRequestHeader('com.VibeTribeOfficial.app', 'Mozilla/5.0 Chrome/130.0'),
    true
  );
  assert.equal(
    isApkWebViewRequestHeader('com.vibetribe.app', 'Mozilla/5.0 Chrome/130.0'),
    true
  );
  assert.equal(
    isApkWebViewRequestHeader('com.instagram.android', 'Mozilla/5.0 Instagram 330.0'),
    false
  );
  assert.equal(
    isApkWebViewRequestHeader('com.android.chrome', 'Mozilla/5.0 Chrome/130.0'),
    false
  );
  assert.equal(isApkWebViewRequestHeader(undefined, 'Mozilla/5.0 Chrome/130.0'), false);
});
