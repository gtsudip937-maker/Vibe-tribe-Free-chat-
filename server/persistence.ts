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
let remoteStateVerified = false;
let lastBackupPrevAt = 0;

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

  for (let attempt = 1; attempt <= 4; attempt++) {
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
      remoteStateVerified = true;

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
      remoteStateVerified = false;
      if (attempt < 4) {
        const waitMs = attempt * 1500;
        await new Promise((r) => setTimeout(r, waitMs));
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

    // Safety guard: never overwrite an existing remote database if startup restore never succeeded
    if (!remoteStateVerified) {
      const existing = await pgPool.query<{ sz: string }>(
        "SELECT octet_length(db_bytes) AS sz FROM vibe_tribe_state WHERE id = 'primary'"
      );
      const existingBytes = existing.rows[0] ? Number(existing.rows[0].sz || 0) : 0;
      if (existingBytes > 0) {
        status.lastError = 'Sync paused safely to prevent overwriting un-restored remote database.';
        console.error(`[Persistence] ${status.lastError}`);
        return false;
      }
      remoteStateVerified = true;
    }

    const escapedPath = tmpSnap.replace(/'/g, "''");
    db.exec(`VACUUM INTO '${escapedPath}'`);
    const bytes = await fs.promises.readFile(tmpSnap);
    if (!bytes || bytes.length < 4096) {
      status.lastError = 'Skipped suspiciously small SQLite snapshot.';
      return false;
    }

    const now = Date.now();
    // Maintain a rolling backup_prev copy every 10 minutes before replacing primary
    if (now - lastBackupPrevAt >= 10 * 60 * 1000) {
      await pgPool.query(
        `INSERT INTO vibe_tribe_state (id, db_bytes, updated_at)
         SELECT 'backup_prev', db_bytes, updated_at FROM vibe_tribe_state WHERE id = 'primary' AND octet_length(db_bytes) >= 4096
         ON CONFLICT (id) DO UPDATE SET
           db_bytes = excluded.db_bytes,
           updated_at = excluded.updated_at`
      );
      lastBackupPrevAt = now;
    }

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

export function scheduleDbSync(db: DatabaseSync, dbFilePath: string, delayMs = 8_000): void {
  if (!isRemotePersistenceEnabled()) return;
  const now = Date.now();
  if (!firstPendingAt) {
    firstPendingAt = now;
  }
  if (now - firstPendingAt >= 30_000) {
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
  }, Math.max(delayMs, 2_000));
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

export interface MigrationSummaryCounts {
  users: number;
  posts: number;
  stories: number;
  messages: number;
  groups: number;
  transactions: number;
  mediaRestored: number;
  syncedToCloud: boolean;
}

export function createAtomicBackupSnapshot(db: DatabaseSync, dbFilePath: string): string {
  const backupPath = `${dbFilePath}.export.${process.pid}.${Date.now()}.tmp`;
  const escaped = backupPath.replace(/'/g, "''");
  db.exec(`VACUUM INTO '${escaped}'`);
  return backupPath;
}

function readTableCounts(db: DatabaseSync): Omit<MigrationSummaryCounts, 'mediaRestored' | 'syncedToCloud'> {
  const countTable = (name: string): number => {
    try {
      const row = db.prepare(`SELECT COUNT(*) as c FROM "${name}"`).get() as { c: number } | undefined;
      return Number(row?.c || 0);
    } catch {
      return 0;
    }
  };
  return {
    users: countTable('users'),
    posts: countTable('posts'),
    stories: countTable('stories'),
    messages: countTable('messages'),
    groups: countTable('groups'),
    transactions: countTable('transactions'),
  };
}

export async function restoreDbFromSqliteFile(
  sourceFilePath: string,
  targetDb: DatabaseSync,
  dbFilePath: string,
  DatabaseSyncCtor: typeof DatabaseSync
): Promise<Omit<MigrationSummaryCounts, 'mediaRestored'>> {
  const { isValidSqliteHeader } = await import('../src/lib/backupValidation.ts');
  const fd = await fs.promises.open(sourceFilePath, 'r');
  const headerBuf = Buffer.alloc(128);
  try {
    await fd.read(headerBuf, 0, 128, 0);
  } finally {
    await fd.close();
  }
  if (!isValidSqliteHeader(headerBuf)) {
    throw new Error('Invalid file. Upload a real VIBE TRIBE SQLite .db backup file.');
  }

  // Validate integrity & required table before mutating the live database
  const probe = new DatabaseSyncCtor(sourceFilePath, { readOnly: true });
  let sourceTables: string[] = [];
  try {
    const check = probe.prepare('PRAGMA integrity_check;').get() as { integrity_check?: string } | undefined;
    if (check?.integrity_check !== 'ok') {
      throw new Error('Backup database integrity check failed.');
    }
    const rows = probe
      .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'")
      .all() as Array<{ name: string }>;
    sourceTables = rows.map((r) => r.name);
    if (!sourceTables.includes('users')) {
      throw new Error('Backup does not contain VIBE TRIBE users table.');
    }
  } finally {
    try {
      probe.close();
    } catch {
      // Ignore
    }
  }

  // Save a single rotating safety copy of current live DB before swapping data
  const safetyCopy = `${dbFilePath}.pre-migrate.bak`;
  try {
    await fs.promises.unlink(safetyCopy).catch(() => {});
    const escapedSafety = safetyCopy.replace(/'/g, "''");
    targetDb.exec(`VACUUM INTO '${escapedSafety}'`);
  } catch {
    // Non-fatal
  }

  const destTableRows = targetDb
    .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'")
    .all() as Array<{ name: string }>;
  const destTableSet = new Set(destTableRows.map((r) => r.name));
  const commonTables = sourceTables.filter((t) => destTableSet.has(t));

  const escapedSrc = sourceFilePath.replace(/'/g, "''");
  targetDb.exec('PRAGMA foreign_keys = OFF;');
  targetDb.exec(`ATTACH DATABASE '${escapedSrc}' AS old_src;`);
  try {
    targetDb.exec('BEGIN TRANSACTION;');
    for (const table of commonTables) {
      const destCols = (
        targetDb.prepare(`PRAGMA main.table_info("${table}")`).all() as Array<{ name: string }>
      ).map((c) => c.name);
      const srcCols = new Set(
        (targetDb.prepare(`PRAGMA old_src.table_info("${table}")`).all() as Array<{ name: string }>).map(
          (c) => c.name
        )
      );
      const sharedCols = destCols.filter((c) => srcCols.has(c));
      if (sharedCols.length === 0) continue;
      const colList = sharedCols.map((c) => `"${c}"`).join(', ');
      targetDb.exec(`DELETE FROM main."${table}";`);
      targetDb.exec(`INSERT INTO main."${table}" (${colList}) SELECT ${colList} FROM old_src."${table}";`);
    }
    targetDb.exec('COMMIT;');
  } catch (err) {
    try {
      targetDb.exec('ROLLBACK;');
    } catch {
      // Ignore
    }
    throw err;
  } finally {
    try {
      targetDb.exec('DETACH DATABASE old_src;');
    } catch {
      // Ignore
    }
    targetDb.exec('PRAGMA foreign_keys = ON;');
  }

  const syncedToCloud = await syncDbSnapshotNow(targetDb, dbFilePath);
  const counts = readTableCounts(targetDb);
  return { ...counts, syncedToCloud };
}

export async function importRemoteDataFromPostgresUrl(
  pgUrl: string,
  targetDb: DatabaseSync,
  dbFilePath: string,
  uploadsDir: string,
  DatabaseSyncCtor: typeof DatabaseSync
): Promise<MigrationSummaryCounts> {
  const { resolvePostgresConnectionConfig } = await import('../src/lib/persistenceConfig.ts');
  const cfg = resolvePostgresConnectionConfig({ DATABASE_URL: pgUrl });
  if (!cfg) {
    throw new Error('Invalid PostgreSQL DATABASE_URL.');
  }

  const srcPool = new Pool({
    connectionString: cfg.connectionString,
    ssl: cfg.ssl,
    max: 2,
    connectionTimeoutMillis: 12_000,
  });

  const tmpFile = `${dbFilePath}.pgimport.${process.pid}.${Date.now()}.tmp`;
  try {
    const stateRes = await srcPool.query<{ db_bytes: Buffer }>(
      "SELECT db_bytes FROM vibe_tribe_state WHERE id = 'primary'"
    );
    const snapshot = stateRes.rows[0]?.db_bytes;
    if (!snapshot || snapshot.length === 0) {
      throw new Error('No saved VIBE TRIBE backup found inside that PostgreSQL database.');
    }

    await fs.promises.writeFile(tmpFile, snapshot);
    const tableResult = await restoreDbFromSqliteFile(tmpFile, targetDb, dbFilePath, DatabaseSyncCtor);

    // Also pull media blobs safely (one-by-one to keep RAM low inside 256 MB)
    let mediaRestored = 0;
    try {
      const mediaKeys = await srcPool.query<{ rel_path: string }>('SELECT rel_path FROM vibe_tribe_media');
      for (const row of mediaKeys.rows) {
        const cleanRel = String(row.rel_path || '').replace(/\\/g, '/').replace(/^\/+/, '');
        if (!cleanRel || cleanRel.includes('..')) continue;
        const blobRes = await srcPool.query<{ data: Buffer; mime_type: string }>(
          'SELECT data, mime_type FROM vibe_tribe_media WHERE rel_path = $1',
          [row.rel_path]
        );
        const blob = blobRes.rows[0];
        if (!blob?.data || blob.data.length === 0) continue;
        const absPath = path.resolve(uploadsDir, cleanRel);
        if (!absPath.startsWith(path.resolve(uploadsDir) + path.sep)) continue;
        await fs.promises.mkdir(path.dirname(absPath), { recursive: true });
        await fs.promises.writeFile(absPath, blob.data);
        await saveRemoteMediaBlob(cleanRel, blob.mime_type || 'application/octet-stream', absPath);
        mediaRestored++;
      }
    } catch {
      // Missing vibe_tribe_media table is fine
    }

    return { ...tableResult, mediaRestored };
  } finally {
    await srcPool.end().catch(() => {});
    await fs.promises.unlink(tmpFile).catch(() => {});
  }
}
