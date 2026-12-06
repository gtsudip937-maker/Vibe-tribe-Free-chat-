import fs from 'node:fs';
import path from 'node:path';
import type { DatabaseSync } from 'node:sqlite';
import { Pool } from 'pg';
import { resolvePostgresConnectionConfig } from '../src/lib/persistenceConfig.ts';

export interface PersistenceStatus {
  mode: 'postgresql-cloud' | 'local-sqlite';
  connected: boolean;
  host: string | null;
  lastRestoredAt: number | null;
  lastSyncedAt: number | null;
  lastError: string | null;
}

let pool: Pool | null = null;
let configuredHost: string | null = null;
let status: PersistenceStatus = {
  mode: 'local-sqlite',
  connected: false,
  host: null,
  lastRestoredAt: null,
  lastSyncedAt: null,
  lastError: null,
};

let syncTimer: ReturnType<typeof setTimeout> | null = null;
let firstPendingAt = 0;
let syncInFlight: Promise<boolean> | null = null;
let syncQueued = false;

async function ensureSchema(pgPool: Pool): Promise<void> {
  await pgPool.query(`
    CREATE TABLE IF NOT EXISTS vibe_tribe_state (
      id TEXT PRIMARY KEY,
      db_bytes BYTEA NOT NULL,
      updated_at BIGINT NOT NULL
    );
  `);
  await pgPool.query(`
    CREATE TABLE IF NOT EXISTS vibe_tribe_media (
      rel_path TEXT PRIMARY KEY,
      mime_type TEXT NOT NULL DEFAULT 'application/octet-stream',
      data BYTEA NOT NULL,
      created_at BIGINT NOT NULL
    );
  `);
}

function getOrCreatePool(): Pool | null {
  if (pool) return pool;
  const cfg = resolvePostgresConnectionConfig(process.env);
  if (!cfg) return null;

  configuredHost = cfg.host;
  pool = new Pool({
    connectionString: cfg.connectionString,
    ssl: cfg.ssl,
    max: 3,
    idleTimeoutMillis: 30_000,
    connectionTimeoutMillis: 12_000,
  });
  pool.on('error', (err) => {
    status.lastError = err.message;
  });
  return pool;
}

export function isRemotePersistenceEnabled(): boolean {
  return Boolean(resolvePostgresConnectionConfig(process.env));
}

export function getPersistenceStatus(): PersistenceStatus {
  return { ...status };
}

export async function restoreRemoteDbBeforeOpen(dbFilePath: string): Promise<PersistenceStatus> {
  const pgPool = getOrCreatePool();
  if (!pgPool) {
    status = {
      mode: 'local-sqlite',
      connected: false,
      host: null,
      lastRestoredAt: null,
      lastSyncedAt: null,
      lastError: null,
    };
    return getPersistenceStatus();
  }

  for (let attempt = 1; attempt <= 2; attempt++) {
    try {
      await ensureSchema(pgPool);
      const result = await pgPool.query<{ db_bytes: Buffer; updated_at: string }>(
        "SELECT db_bytes, updated_at FROM vibe_tribe_state WHERE id = 'primary'"
      );

      status = {
        mode: 'postgresql-cloud',
        connected: true,
        host: configuredHost,
        lastRestoredAt: null,
        lastSyncedAt: result.rows[0] ? Number(result.rows[0].updated_at) || null : null,
        lastError: null,
      };

      const snapshot = result.rows[0]?.db_bytes;
      if (snapshot && snapshot.length > 0) {
        fs.mkdirSync(path.dirname(dbFilePath), { recursive: true });
        for (const suffix of ['-wal', '-shm']) {
          const sidecar = `${dbFilePath}${suffix}`;
          if (fs.existsSync(sidecar)) {
            fs.rmSync(sidecar, { force: true });
          }
        }
        const tmpRestore = `${dbFilePath}.restore.${process.pid}.tmp`;
        fs.writeFileSync(tmpRestore, snapshot);
        fs.renameSync(tmpRestore, dbFilePath);
        status.lastRestoredAt = Date.now();
        console.log(
          `[Persistence] Restored VIBE TRIBE database (${Math.round(snapshot.length / 1024)} KB) from PostgreSQL (${configuredHost}).`
        );
      } else {
        console.log(`[Persistence] Connected to PostgreSQL (${configuredHost}); starting fresh state.`);
      }
      return getPersistenceStatus();
    } catch (err) {
      const message = err instanceof Error ? err.message : 'PostgreSQL restore failed';
      status.mode = 'postgresql-cloud';
      status.connected = false;
      status.host = configuredHost;
      status.lastError = message;
      if (attempt === 1) {
        await new Promise((r) => setTimeout(r, 1200));
      } else {
        console.error(`[Persistence] Remote restore error (${configuredHost}): ${message}`);
      }
    }
  }
  return getPersistenceStatus();
}

async function runSnapshotSync(db: DatabaseSync, dbFilePath: string): Promise<boolean> {
  const pgPool = getOrCreatePool();
  if (!pgPool) return false;

  const tmpSnap = `${dbFilePath}.snap.${process.pid}.${Date.now()}.tmp`;
  try {
    await ensureSchema(pgPool);
    const escapedPath = tmpSnap.replace(/'/g, "''");
    db.exec(`VACUUM INTO '${escapedPath}'`);
    const bytes = await fs.promises.readFile(tmpSnap);
    const now = Date.now();
    await pgPool.query(
      `INSERT INTO vibe_tribe_state (id, db_bytes, updated_at)
       VALUES ('primary', $1, $2)
       ON CONFLICT (id) DO UPDATE SET
         db_bytes = excluded.db_bytes,
         updated_at = excluded.updated_at`,
      [bytes, now]
    );
    status.mode = 'postgresql-cloud';
    status.connected = true;
    status.host = configuredHost;
    status.lastSyncedAt = now;
    status.lastError = null;
    return true;
  } catch (err) {
    status.lastError = err instanceof Error ? err.message : 'Snapshot sync failed';
    console.error(`[Persistence] Sync error: ${status.lastError}`);
    return false;
  } finally {
    fs.promises.unlink(tmpSnap).catch(() => {});
  }
}

export async function syncDbSnapshotNow(db: DatabaseSync, dbFilePath: string): Promise<boolean> {
  if (!isRemotePersistenceEnabled()) return false;
  if (syncTimer) {
    clearTimeout(syncTimer);
    syncTimer = null;
    firstPendingAt = 0;
  }
  if (syncInFlight) {
    syncQueued = true;
    await syncInFlight;
    if (!syncQueued) return true;
  }

  let ok = true;
  do {
    syncQueued = false;
    syncInFlight = runSnapshotSync(db, dbFilePath);
    ok = await syncInFlight;
    syncInFlight = null;
  } while (syncQueued);

  return ok;
}

export function scheduleDbSync(db: DatabaseSync, dbFilePath: string, delayMs = 800): void {
  if (!isRemotePersistenceEnabled()) return;
  const now = Date.now();
  if (!firstPendingAt) {
    firstPendingAt = now;
  }
  if (now - firstPendingAt >= 4000) {
    void syncDbSnapshotNow(db, dbFilePath);
    return;
  }
  if (syncTimer) {
    clearTimeout(syncTimer);
  }
  syncTimer = setTimeout(() => {
    syncTimer = null;
    firstPendingAt = 0;
    void syncDbSnapshotNow(db, dbFilePath);
  }, delayMs);
  syncTimer.unref?.();
}

export async function saveRemoteMediaBlob(
  relPath: string,
  mimeType: string,
  absFilePath: string
): Promise<boolean> {
  const pgPool = getOrCreatePool();
  if (!pgPool) return false;
  const cleanRel = relPath.replace(/\\/g, '/');
  try {
    await ensureSchema(pgPool);
    const data = await fs.promises.readFile(absFilePath);
    await pgPool.query(
      `INSERT INTO vibe_tribe_media (rel_path, mime_type, data, created_at)
       VALUES ($1, $2, $3, $4)
       ON CONFLICT (rel_path) DO UPDATE SET
         mime_type = excluded.mime_type,
         data = excluded.data`,
      [cleanRel, mimeType || 'application/octet-stream', data, Date.now()]
    );
    return true;
  } catch (err) {
    console.error('[Persistence] Media save error:', err instanceof Error ? err.message : err);
    return false;
  }
}

export async function restoreRemoteMediaBlob(relPath: string, absFilePath: string): Promise<boolean> {
  const pgPool = getOrCreatePool();
  if (!pgPool) return false;
  const cleanRel = relPath.replace(/\\/g, '/');
  try {
    const result = await pgPool.query<{ data: Buffer }>(
      'SELECT data FROM vibe_tribe_media WHERE rel_path = $1',
      [cleanRel]
    );
    const bytes = result.rows[0]?.data;
    if (!bytes || bytes.length === 0) return false;

    await fs.promises.mkdir(path.dirname(absFilePath), { recursive: true });
    const tmpFile = `${absFilePath}.dl.${process.pid}.tmp`;
    await fs.promises.writeFile(tmpFile, bytes);
    await fs.promises.rename(tmpFile, absFilePath);
    return true;
  } catch (err) {
    console.error('[Persistence] Media restore error:', err instanceof Error ? err.message : err);
    return false;
  }
}

export async function deleteRemoteMediaBlob(relPath: string): Promise<void> {
  const pgPool = getOrCreatePool();
  if (!pgPool) return;
  const cleanRel = relPath.replace(/\\/g, '/');
  try {
    await pgPool.query('DELETE FROM vibe_tribe_media WHERE rel_path = $1', [cleanRel]);
  } catch {
    // Best-effort cleanup
  }
}

export async function shutdownRemotePersistence(db: DatabaseSync, dbFilePath: string): Promise<void> {
  if (isRemotePersistenceEnabled()) {
    await syncDbSnapshotNow(db, dbFilePath);
  }
  if (pool) {
    const p = pool;
    pool = null;
    await p.end().catch(() => {});
  }
}
