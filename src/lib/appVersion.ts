export interface AppVersionManifest {
  buildId: string;
  builtAt: number;
  mode?: 'production' | 'development';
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

export function shouldPromptAppUpdate(input: {
  clientBuildId: string;
  serverBuildId: string;
  dismissedBuildId?: string | null;
}): boolean {
  const client = (input.clientBuildId || '').trim();
  const server = (input.serverBuildId || '').trim();
  const dismissed = (input.dismissedBuildId || '').trim();

  if (!server || server === 'dev') return false;
  if (!client || client === 'dev') return false;
  if (client === server) return false;
  if (dismissed && dismissed === server) return false;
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
          await reg.update();
        } catch {
          // Ignore update race
        }
      }
    }
  } catch {
    // Ignore SW errors inside WebView
  }

  const nextUrl = buildCacheBustedReloadUrl(window.location.href, targetBuildId);
  window.location.replace(nextUrl);
}
