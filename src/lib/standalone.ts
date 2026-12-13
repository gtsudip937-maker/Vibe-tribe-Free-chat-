export interface OriginCheckInput {
  origin: string | undefined;
  host: string | undefined;
  hasBearerAuth: boolean;
  allowedOrigins: Set<string>;
}

const APK_WEBVIEW_ORIGINS = new Set([
  'https://localhost',
  'http://localhost',
  'capacitor://localhost',
  'ionic://localhost',
]);

export function normalizeOriginOrHostEntry(raw: string): string[] {
  const trimmed = raw.trim();
  if (!trimmed || trimmed === 'MY_APP_URL') return [];
  const results: string[] = [];

  try {
    const parsed = trimmed.includes('://') ? new URL(trimmed) : new URL(`https://${trimmed}`);
    results.push(parsed.origin.toLowerCase());
    results.push(parsed.host.toLowerCase());
    if (!parsed.hostname.startsWith('www.') && parsed.hostname.includes('.') && !parsed.hostname.includes(':')) {
      const wwwHost = `www.${parsed.host}`.toLowerCase();
      results.push(wwwHost);
      results.push(`${parsed.protocol}//${wwwHost}`.toLowerCase());
    }
  } catch {
    results.push(trimmed.toLowerCase());
  }

  return results;
}

export function buildAllowedOriginsSet(env: {
  APP_URL?: string;
  PUBLIC_URL?: string;
  CUSTOM_DOMAIN?: string;
  ALLOWED_ORIGINS?: string;
  dbCustomDomain?: string;
  dbPublicUrl?: string;
}): Set<string> {
  const set = new Set<string>();
  const rawEntries = [
    env.APP_URL,
    env.PUBLIC_URL,
    env.CUSTOM_DOMAIN,
    env.dbPublicUrl,
    env.dbCustomDomain,
    ...(env.ALLOWED_ORIGINS ? env.ALLOWED_ORIGINS.split(',') : []),
  ];

  for (const entry of rawEntries) {
    if (!entry) continue;
    for (const normalized of normalizeOriginOrHostEntry(entry)) {
      set.add(normalized);
    }
  }
  return set;
}

export function isOriginAllowedForRequest(input: OriginCheckInput): {
  allowed: boolean;
  isApkOrigin: boolean;
} {
  if (!input.origin) {
    return { allowed: true, isApkOrigin: false };
  }

  let originUrl: URL;
  try {
    originUrl = new URL(input.origin);
  } catch {
    return { allowed: false, isApkOrigin: false };
  }

  const originStr = originUrl.origin.toLowerCase();
  const originHost = originUrl.host.toLowerCase();
  const requestHost = (input.host || '').split(',')[0].trim().toLowerCase();

  if (requestHost && originHost === requestHost) {
    return { allowed: true, isApkOrigin: false };
  }

  if (input.allowedOrigins.has(originStr) || input.allowedOrigins.has(originHost)) {
    return { allowed: true, isApkOrigin: false };
  }

  if (APK_WEBVIEW_ORIGINS.has(originStr)) {
    return { allowed: input.hasBearerAuth, isApkOrigin: true };
  }

  return { allowed: false, isApkOrigin: false };
}

export const OFFICIAL_APP_DOMAIN = 'vibetribeofficial.in';
export const OFFICIAL_PUBLIC_URL = 'https://vibetribeofficial.in';
export const OFFICIAL_ANDROID_PACKAGE_ID = 'com.VibeTribeOfficial.app';
export const OFFICIAL_APP_PACKAGE_LABEL = 'VibeTribeOfficial';

export function normalizeAndroidPackageName(rawPkg: string): string {
  const trimmed = (rawPkg || '').trim();
  if (!trimmed) return OFFICIAL_ANDROID_PACKAGE_ID;
  if (/^vibetribeofficial$/i.test(trimmed)) {
    return OFFICIAL_ANDROID_PACKAGE_ID;
  }
  return trimmed;
}

export function isValidAndroidPackageName(pkg: string): boolean {
  return /^[A-Za-z][A-Za-z0-9_]*(\.[A-Za-z][A-Za-z0-9_]*)+$/.test(pkg.trim());
}

export function normalizeSha256Fingerprint(fp: string): string {
  return fp.trim().toUpperCase();
}

export function isValidSha256Fingerprint(fp: string): boolean {
  return /^([0-9A-F]{2}:){31}[0-9A-F]{2}$/.test(normalizeSha256Fingerprint(fp));
}

export function buildAndroidAssetLinks(params: {
  packageName?: string;
  sha256Fingerprints?: string[];
}) {
  const pkg = normalizeAndroidPackageName(params.packageName || '');
  if (!isValidAndroidPackageName(pkg)) {
    return [];
  }

  const validFps = Array.from(
    new Set(
      (params.sha256Fingerprints || [])
        .map(normalizeSha256Fingerprint)
        .filter((fp) => isValidSha256Fingerprint(fp))
    )
  );

  if (validFps.length === 0) {
    return [];
  }

  return [
    {
      relation: ['delegate_permission/common.handle_all_urls'],
      target: {
        namespace: 'android_app',
        package_name: pkg,
        sha256_cert_fingerprints: validFps,
      },
    },
  ];
}
