import test from 'node:test';
import assert from 'node:assert/strict';
import {
  isValidSqliteHeader,
  summarizeMemoryMb,
  validatePostgresMigrateUrl,
} from './backupValidation';

test('isValidSqliteHeader accepts real SQLite 3 magic header and rejects invalid files', () => {
  const valid = new Uint8Array(128);
  const magic = 'SQLite format 3\0';
  for (let i = 0; i < magic.length; i++) {
    valid[i] = magic.charCodeAt(i);
  }
  assert.equal(isValidSqliteHeader(valid), true);

  const tooShort = valid.slice(0, 32);
  assert.equal(isValidSqliteHeader(tooShort), false);

  const fakeText = new TextEncoder().encode('not a sqlite database file at all '.repeat(5));
  assert.equal(isValidSqliteHeader(fakeText), false);
});

test('validatePostgresMigrateUrl accepts cloud hosts and blocks SSRF or malformed URLs', () => {
  assert.deepEqual(
    validatePostgresMigrateUrl('postgresql://user:pass@ep-cool-123.us-east-2.aws.neon.tech/neondb?sslmode=require'),
    { valid: true, host: 'ep-cool-123.us-east-2.aws.neon.tech' }
  );
  assert.deepEqual(
    validatePostgresMigrateUrl('postgres://postgres:secret@db.abcdef.supabase.co:5432/postgres'),
    { valid: true, host: 'db.abcdef.supabase.co' }
  );

  assert.equal(validatePostgresMigrateUrl('').valid, false);
  assert.equal(validatePostgresMigrateUrl('http://example.com').valid, false);
  assert.equal(validatePostgresMigrateUrl('postgresql://u:p@127.0.0.1:5432/db').valid, false);
  assert.equal(validatePostgresMigrateUrl('postgresql://u:p@localhost:5432/db').valid, false);
  assert.equal(validatePostgresMigrateUrl('postgresql://u:p@169.254.169.254/latest').valid, false);
  assert.equal(validatePostgresMigrateUrl('postgresql://u:p@metadata.google.internal/db').valid, false);
});

test('summarizeMemoryMb converts Node memoryUsage bytes to rounded MB safely', () => {
  const summary = summarizeMemoryMb({
    rss: 96 * 1024 * 1024,
    heapUsed: 42.34 * 1024 * 1024,
    heapTotal: 64 * 1024 * 1024,
    external: 5.5 * 1024 * 1024,
  });
  assert.equal(summary.rss, 96);
  assert.equal(summary.heapUsed, 42.3);
  assert.equal(summary.heapTotal, 64);
  assert.equal(summary.external, 5.5);
});
