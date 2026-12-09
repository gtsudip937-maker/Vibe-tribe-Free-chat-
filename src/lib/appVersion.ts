export const LATEST_ANDROID_APK_VERSION_CODE = 3;
export const LATEST_ANDROID_APK_VERSION_NAME = '1.2.0';

const DISMISSED_BUILD_STORAGE_KEY = 'vt_dismissed_build_id';
const APPLIED_BUILD_STORAGE_KEY = 'vt_applied_build_id';
const DISMISSED_APK_STORAGE_KEY = 'vt_dismissed_apk_ver';

export interface AppVersionManifest {
  buildId: string;
  builtAt: number;
  mode?: 'production' | 'development';
  apkVersionCode?: number;
  apkVersionName?: string;
  apkDownloadReady?: boolean;
  apkDownloadUrl?: string;
}

export function getClientBuildId(): string {
  try {
    if (typeof __VIBE_BUILD_ID__ === 'string' && __VIBE_BUILD_ID__.trim()) {
      return __VIBE_BUILD_ID__.trim();
    }
  } catch {
    // Running outside Vite bundle (e.g. Node unit tests or server import)
  }
  return 'dev';
}

export function getClientBuildTime(): number {
  try {
    if (typeof __VIBE_BUILD_TIME__ === 'number' && Number.isFinite(__VIBE_BUILD_TIME__)) {
      return __VIBE_BUILD_TIME__;
    }
  } catch {
    // Ignore outside Vite bundle
  }
  return 0;
}

export function readDismissedBuildId(): string | null {
  if (typeof window === 'undefined') return null;
  try {
    return window.localStorage.getItem(DISMISSED_BUILD_STORAGE_KEY) || null;
  } catch {
    return null;
  }
}

export function persistDismissedBuildId(buildId: string | null): void {
  if (typeof window === 'undefined') return;
  try {
    if (buildId) window.localStorage.setItem(DISMISSED_BUILD_STORAGE_KEY, buildId);
    else window.localStorage.removeItem(DISMISSED_BUILD_STORAGE_KEY);
  } catch {
    // Ignore storage restriction
  }
}

export function readAppliedBuildId(): string | null {
  if (typeof window === 'undefined') return null;
  try {
    return window.localStorage.getItem(APPLIED_BUILD_STORAGE_KEY) || null;
  } catch {
    return null;
  }
}

export function persistAppliedBuildId(buildId: string | null): void {
  if (typeof window === 'undefined') return;
  try {
    if (buildId) window.localStorage.setItem(APPLIED_BUILD_STORAGE_KEY, buildId);
    else window.localStorage.removeItem(APPLIED_BUILD_STORAGE_KEY);
  } catch {
    // Ignore storage restriction
  }
}

export function readDismissedApkVersion(): number | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(DISMISSED_APK_STORAGE_KEY);
    if (!raw) return null;
    const num = Number.parseInt(raw, 10);
    return Number.isFinite(num) && num > 0 ? num : null;
  } catch {
    return null;
  }
}

export function persistDismissedApkVersion(versionCode: number | null): void {
  if (typeof window === 'undefined') return;
  try {
    if (versionCode && versionCode > 0) {
      window.localStorage.setItem(DISMISSED_APK_STORAGE_KEY, String(versionCode));
    } else {
      window.localStorage.removeItem(DISMISSED_APK_STORAGE_KEY);
    }
  } catch {
    // Ignore storage restriction
  }
}

export function parseClientApkVersionCode(userAgent: string): number | null {
  const ua = userAgent || '';
  const codeMatch = ua.match(/VibeTribeCode\/(\d+)/i);
  if (codeMatch?.[1]) {
    const parsed = Number.parseInt(codeMatch[1], 10);
    return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
  }
  const apkMatch = ua.match(/VibeTribeAPK\/(\d+)(?:\.(\d+))?/i);
  if (apkMatch) {
    const major = Number.parseInt(apkMatch[1] || '1', 10);
    const minor = Number.parseInt(apkMatch[2] || '0', 10);
    if (major === 1 && minor === 1) return 2;
    if (major === 1 && minor >= 2) return 3;
    return Number.isFinite(major) && major > 0 ? major : 1;
  }
  return null;
}

export function resolveClientApkVersionCode(
  userAgent: string,
  bridgeVersionCode?: number | null
): number | null {
  if (typeof bridgeVersionCode === 'number' && Number.isFinite(bridgeVersionCode) && bridgeVersionCode > 0) {
    return Math.floor(bridgeVersionCode);
  }
  return parseClientApkVersionCode(userAgent);
}

export function shouldPromptApkUpdate(input: {
  clientApkVersionCode: number | null;
  serverApkVersionCode?: number | null;
  apkDownloadReady?: boolean;
  dismissedApkVersion?: number | null;
}): boolean {
  if (!input.clientApkVersionCode || !input.apkDownloadReady) return false;
  const serverCode = Number(input.serverApkVersionCode || 0);
  if (!Number.isFinite(serverCode) || serverCode <= input.clientApkVersionCode) return false;
  if (input.dismissedApkVersion && input.dismissedApkVersion >= serverCode) return false;
  return true;
}

export function shouldPromptAppUpdate(input: {
  clientBuildId: string;
  serverBuildId: string;
  dismissedBuildId?: string | null;
  appliedBuildId?: string | null;
}): boolean {
  const client = (input.clientBuildId || '').trim();
  const server = (input.serverBuildId || '').trim();
  const dismissed = (input.dismissedBuildId || '').trim();
  const applied = (input.appliedBuildId || '').trim();

  if (!server || server === 'dev') return false;
  if (!client || client === 'dev') return false;
  if (client === server) return false;
  if (dismissed && dismissed === server) return false;
  if (applied && applied === server) return false;
  return true;
}

export function buildCacheBustedReloadUrl(currentHref: string, targetBuildId: string): string {
  try {
    const url = new URL(currentHref);
    const cleanBuild = (targetBuildId || String(Date.now())).replace(/[^a-zA-Z0-9._-]/g, '');
    url.searchParams.set('v', cleanBuild);
    return url.toString();
  } catch {
    const cleanBuild = encodeURIComponent(targetBuildId || String(Date.now()));
    return `/?v=${cleanBuild}`;
  }
}

export function formatReleaseTimestamp(builtAt: number): string {
  if (!builtAt || !Number.isFinite(builtAt)) return 'Just now';
  try {
    return new Date(builtAt).toLocaleString([], {
      day: '2-digit',
      month: 'short',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return 'Latest release';
  }
}

export async function clearAppCachesAndReload(targetBuildId: string): Promise<void> {
  if (typeof window === 'undefined') return;

  if (targetBuildId && targetBuildId !== 'dev') {
    persistAppliedBuildId(targetBuildId);
  }

  try {
    const bridge = (window as { VibeTribeAndroid?: { clearWebViewCache?: () => void } }).VibeTribeAndroid;
    bridge?.clearWebViewCache?.();
  } catch {
    // Ignore outside Android APK WebView
  }

  try {
    if ('caches' in window) {
      const keys = await window.caches.keys();
      await Promise.all(keys.map((key) => window.caches.delete(key)));
    }
  } catch {
    // Best-effort cache cleanup; preserves cookies/sessionStorage/localStorage login
  }

  try {
    if ('serviceWorker' in navigator) {
      const registrations = await navigator.serviceWorker.getRegistrations();
      for (const reg of registrations) {
        if (reg.waiting) {
          reg.waiting.postMessage({ type: 'SKIP_WAITING' });
        }
        try {
          await reg.unregister();
        } catch {
          // Ignore unregister race
        }
      }
    }
  } catch {
    // Ignore SW errors inside WebView
  }

  const nextUrl = buildCacheBustedReloadUrl(window.location.href, targetBuildId);
  try {
    await fetch(nextUrl, { cache: 'reload' });
  } catch {
    // Best-effort HTTP cache bust before reload
  }
  window.location.replace(nextUrl);
}
