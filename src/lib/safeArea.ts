export interface SafeAreaProbeInput {
  innerWidth: number;
  innerHeight: number;
  screenHeight: number;
  measuredInsetTopPx: number;
  measuredInsetBottomPx: number;
  isStandalone: boolean;
  userAgent: string;
  referrer?: string;
}

export interface SafeAreaResult {
  topPx: number;
  bottomPx: number;
}

export const ANDROID_STATUS_BAR_FALLBACK_PX = 50;
export const ANDROID_GESTURE_BAR_FALLBACK_PX = 16;

export function computeMobileSafeAreaFallbacks(input: SafeAreaProbeInput): SafeAreaResult {
  const measuredTop = Math.max(0, Math.round(input.measuredInsetTopPx || 0));
  const measuredBottom = Math.max(0, Math.round(input.measuredInsetBottomPx || 0));

  if (input.innerWidth >= 768) {
    return { topPx: measuredTop, bottomPx: measuredBottom };
  }

  const ua = input.userAgent || '';
  const ref = input.referrer || '';
  const isAndroidDevice = /Android/i.test(ua);
  const isAndroidWebView =
    /\bwv\b|; wv\)/i.test(ua) ||
    ref.startsWith('android-app://') ||
    (isAndroidDevice && /Version\/[\d.]+/i.test(ua));

  const heightDiff = input.screenHeight > 0 ? input.screenHeight - input.innerHeight : 0;
  // When no browser URL bar is present (APK WebView, TWA, fullscreen/edge-to-edge), heightDiff stays <= 96px (bottom nav bar at most)
  const isEdgeToEdgeViewport = input.screenHeight > 0 && heightDiff <= 96;

  const needsTopFallback =
    measuredTop === 0 && (input.isStandalone || isAndroidWebView || isEdgeToEdgeViewport);

  const needsBottomFallback =
    measuredBottom === 0 &&
    (input.isStandalone || isAndroidWebView || (input.screenHeight > 0 && heightDiff <= 48));

  return {
    topPx: needsTopFallback
      ? ANDROID_STATUS_BAR_FALLBACK_PX
      : isAndroidWebView || (isAndroidDevice && input.isStandalone)
        ? Math.max(measuredTop, ANDROID_STATUS_BAR_FALLBACK_PX)
        : measuredTop,
    bottomPx: needsBottomFallback ? ANDROID_GESTURE_BAR_FALLBACK_PX : measuredBottom,
  };
}
