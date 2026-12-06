export interface PostgresConnectionConfig {
  connectionString: string;
  host: string;
  ssl: false | { rejectUnauthorized: boolean };
}

export function resolvePostgresConnectionConfig(env: {
  DATABASE_URL?: string;
  POSTGRES_URL?: string;
  POSTGRESQL_URL?: string;
} = process.env): PostgresConnectionConfig | null {
  const raw = (env.DATABASE_URL || env.POSTGRES_URL || env.POSTGRESQL_URL || '').trim();
  if (!raw) return null;

  try {
    const parsed = new URL(raw);
    if (parsed.protocol !== 'postgres:' && parsed.protocol !== 'postgresql:') {
      return null;
    }
    const host = (parsed.hostname || '').toLowerCase();
    const sslMode = (parsed.searchParams.get('sslmode') || '').toLowerCase();
    const isLocal = host === 'localhost' || host === '127.0.0.1' || host === '::1';
    const disableSsl = isLocal || sslMode === 'disable';

    return {
      connectionString: raw,
      host,
      ssl: disableSsl ? false : { rejectUnauthorized: false },
    };
  } catch {
    return null;
  }
}
