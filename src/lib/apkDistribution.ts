export const GITHUB_DEFAULT_APK_RELEASE_URL =
  'https://github.com/gtsudip937-maker/Vibe-tribe-Free-chat-/releases/latest/download/VIBE-TRIBE.apk';

export interface ApkUrlValidationResult {
  valid: boolean;
  url: string;
  reason?: string;
}

export function normalizeApkDownloadUrl(rawUrl: string): ApkUrlValidationResult {
  const trimmed = (rawUrl || '').trim();
  if (!trimmed) {
    return { valid: true, url: '' };
  }

  if (trimmed.startsWith('/')) {
    if (trimmed.startsWith('//') || trimmed.includes('..')) {
      return { valid: false, url: '', reason: 'Relative APK path is invalid.' };
    }
    return { valid: true, url: trimmed };
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return {
      valid: false,
      url: '',
      reason: 'Enter a valid https:// download link (Google Drive or GitHub Release).',
    };
  }

  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    return {
      valid: false,
      url: '',
      reason: 'APK download link must start with https:// or http://.',
    };
  }

  // Convert Google Drive file share URLs into direct-download links automatically
  if (parsed.hostname === 'drive.google.com') {
    const fileMatch = parsed.pathname.match(/^\/file\/d\/([^/]+)/);
    const idFromQuery = parsed.searchParams.get('id');
    const fileId = fileMatch?.[1] || idFromQuery || '';
    if (fileId && /^[A-Za-z0-9_-]{10,}$/.test(fileId)) {
      return {
        valid: true,
        url: `https://drive.google.com/uc?export=download&id=${encodeURIComponent(fileId)}`,
      };
    }
  }

  // Convert GitHub file view (blob) URLs to raw file download URLs
  if (parsed.hostname === 'github.com' && parsed.pathname.includes('/blob/')) {
    const rawPath = parsed.pathname.replace('/blob/', '/');
    return {
      valid: true,
      url: `https://raw.githubusercontent.com${rawPath}`,
    };
  }

  return { valid: true, url: parsed.toString() };
}

export function isRunningInsideAndroidApkOrApp(input: {
  isStandalone: boolean;
  userAgent: string;
  referrer?: string;
}): boolean {
  if (input.isStandalone) return true;
  const ua = input.userAgent || '';
  const ref = input.referrer || '';
  if (ref.startsWith('android-app://')) return true;
  if (/\bwv\b|; wv\)/i.test(ua)) return true;
  if (/Android/i.test(ua) && /Version\/[\d.]+/i.test(ua)) return true;
  return false;
}

export function buildAppSharePayload(input: {
  origin: string;
  hasApkDownload: boolean;
}): {
  title: string;
  text: string;
  url: string;
  apkShareUrl: string;
} {
  const cleanOrigin = (input.origin || '').replace(/\/+$/, '');
  const apkShareUrl = cleanOrigin ? `${cleanOrigin}/download-apk` : '/download-apk';
  const text = input.hasApkDownload
    ? `Join me on VIBE TRIBE by Sudip Dutta! Open website or download Android APK directly: ${apkShareUrl}`
    : 'Join me on VIBE TRIBE by Sudip Dutta! Open & tap Install App to add VIBE TRIBE to your phone.';

  return {
    title: 'VIBE TRIBE — Your World, Your People.',
    text,
    url: cleanOrigin || '/',
    apkShareUrl,
  };
}
