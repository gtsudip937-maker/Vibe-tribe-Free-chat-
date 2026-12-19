const SQLITE_MAGIC_PREFIX = 'SQLite format 3\0';

export interface PostgresMigrateValidation {
  valid: boolean;
  host?: string;
  reason?: string;
}

export interface MemorySummaryMb {
  rss: number;
  heapUsed: number;
  heapTotal: number;
  external: number;
}

export function isValidSqliteHeader(bytes: Uint8Array): boolean {
  if (!bytes || bytes.byteLength < 100) return false;
  for (let i = 0; i < SQLITE_MAGIC_PREFIX.length; i++) {
    if (bytes[i] !== SQLITE_MAGIC_PREFIX.charCodeAt(i)) {
      return false;
    }
  }
  return true;
}

export function validatePostgresMigrateUrl(raw: string): PostgresMigrateValidation {
  const trimmed = (raw || '').trim();
  if (!trimmed) {
    return { valid: false, reason: 'Paste your old PostgreSQL DATABASE_URL first.' };
  }
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { valid: false, reason: 'Invalid URL format. Expected postgres:// or postgresql://.' };
  }

  if (parsed.protocol !== 'postgres:' && parsed.protocol !== 'postgresql:') {
    return { valid: false, reason: 'URL must start with postgres:// or postgresql://.' };
  }

  const host = (parsed.hostname || '').toLowerCase();
  if (!host) {
    return { valid: false, reason: 'PostgreSQL URL is missing a hostname.' };
  }

  // Block obvious loopback / cloud metadata SSRF targets
  if (
    host === 'localhost' ||
    host === '127.0.0.1' ||
    host === '::1' ||
    host === '0.0.0.0' ||
    host === '169.254.169.254' ||
    host.endsWith('.internal')
  ) {
    return { valid: false, reason: 'Only public cloud PostgreSQL hosts (Neon, Supabase, Render) are allowed.' };
  }

  return { valid: true, host };
}

export function summarizeMemoryMb(usage: {
  rss: number;
  heapUsed: number;
  heapTotal: number;
  external?: number;
}): MemorySummaryMb {
  const toMb = (bytes: number) => Math.round((Math.max(0, bytes) / (1024 * 1024)) * 10) / 10;
  return {
    rss: toMb(usage.rss),
    heapUsed: toMb(usage.heapUsed),
    heapTotal: toMb(usage.heapTotal),
    external: toMb(usage.external || 0),
  };
}
