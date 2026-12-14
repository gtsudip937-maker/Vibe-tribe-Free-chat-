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

import {
  buildReplyPreview,
  isScrollNearBottom,
  resolveChatAutoScrollBehavior,
  stripVoiceWaveToken,
} from './chatHelpers';
import {
  DEFAULT_VOICE_WAVEFORM_BARS,
  computeSeekTimeFromRatio,
  cycleVoicePlaybackRate,
  encodeVoiceNoteText,
  normalizeWaveformPeaks,
  parseVoiceNoteText,
  pushLiveWaveformSample,
} from './chatMedia';

test('chat scroll positioning snaps bottom on thread open/switch and preserves manual upward scroll', () => {
  // Opening or switching chat thread always snaps to bottom immediately
  assert.equal(
    resolveChatAutoScrollBehavior({
      threadChanged: true,
      isNearBottom: false,
      lastMessageSentByMe: false,
    }),
    'instant'
  );

  // Sending a message always smooth-scrolls to newest message
  assert.equal(
    resolveChatAutoScrollBehavior({
      threadChanged: false,
      isNearBottom: false,
      lastMessageSentByMe: true,
    }),
    'smooth'
  );

  // New message while user is reading older history does not hijack scroll
  assert.equal(
    resolveChatAutoScrollBehavior({
      threadChanged: false,
      isNearBottom: false,
      lastMessageSentByMe: false,
    }),
    'none'
  );

  // Near-bottom detection respects container bounds and threshold
  assert.equal(isScrollNearBottom(820, 1400, 500, 120), true); // 80px away <= 120
  assert.equal(isScrollNearBottom(200, 1400, 500, 120), false); // 700px away > 120
  assert.equal(isScrollNearBottom(0, 400, 500, 120), true); // shorter than viewport -> always near bottom
});

test('voice note waveform normalization, live speech encoding, playback speed cycling, and seeking work cleanly', () => {
  const defaultWave = normalizeWaveformPeaks([]);
  assert.equal(defaultWave.length, DEFAULT_VOICE_WAVEFORM_BARS);

  const rawSamples = Array.from({ length: 120 }, (_, i) => (i % 10) / 10);
  const normalized = normalizeWaveformPeaks(rawSamples, 36);
  assert.equal(normalized.length, 36);
  assert.ok(normalized.every((v) => v >= 0.14 && v <= 1));

  // Sliding live waveform stream appends new amplitude and trims to maxBars
  let live: number[] = [];
  for (let i = 0; i < 50; i++) {
    live = pushLiveWaveformSample(live, 0.85, 36);
  }
  assert.equal(live.length, 36);
  assert.equal(live[35], 0.85);

  // Speed cycling & proportional seeking
  assert.equal(cycleVoicePlaybackRate(1), 1.5);
  assert.equal(cycleVoicePlaybackRate(1.5), 2);
  assert.equal(cycleVoicePlaybackRate(2), 1);
  assert.equal(computeSeekTimeFromRatio(0.5, 42), 21);
  assert.equal(computeSeekTimeFromRatio(2, 42), 42);
  assert.equal(computeSeekTimeFromRatio(-1, 42), 0);

  // Metadata token round-trip + clean preview stripping
  const encoded = encodeVoiceNoteText({
    peaks: normalized,
    transcript: 'Hello bhai, meeting 5 baje hai',
  });
  assert.ok(encoded.startsWith('[VT_WAVE:'));
  assert.equal(stripVoiceWaveToken(encoded), 'Hello bhai, meeting 5 baje hai');
  assert.equal(
    buildReplyPreview({ text: encoded, mediaType: 'audio' }),
    '🎤 Hello bhai, meeting 5 baje hai'
  );

  const parsed = parseVoiceNoteText(encoded);
  assert.equal(parsed.peaks.length, DEFAULT_VOICE_WAVEFORM_BARS);
  assert.equal(parsed.transcript, 'Hello bhai, meeting 5 baje hai');
});

