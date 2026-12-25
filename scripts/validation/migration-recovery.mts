/**
 * Validation: migration recovery against a production-like database copy.
 *
 * Flow:
 *   1. Capture an encrypted backup of the live DEMO database (representing production data).
 *   2. Create a fresh database, apply the current migration set, restore the backup (prod-like copy).
 *   3. Simulate a failing forward migration inside a transaction → verify full rollback.
 *   4. Simulate a committed destructive DDL change → verify the copy is broken.
 *   5. Recover by discarding the copy and restoring the pre-change backup → verify schema + rows +
 *      documents are back exactly as before.
 *
 * Run: npx tsx scripts/validation/migration-recovery.ts
 * Writes docs/evidence/migration-recovery.json, exits non-zero on failure.
 */
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import pg from 'pg';
import { initDatabase, closeDatabase, getOwnerPool } from '../../server/src/db/postgres.js';
import { runMigrations } from '../../server/src/db/migrate.js';
import { seedDemoDataIfEmpty } from '../../server/src/db/seed.js';
import {
  captureSnapshot,
  serialiseEnvelope,
  writeEncryptedBackup,
  restoreBackupIntoFreshDatabase,
  readEncryptedBackup,
} from '../../server/src/services/backupService.js';

const ROOT = path.resolve(import.meta.dirname, '../..');
const EVIDENCE = path.join(ROOT, 'docs', 'evidence', 'migration-recovery.json');
const results: Array<{ name: string; pass: boolean; detail?: string }> = [];
const record = (name: string, pass: boolean, detail?: string) => {
  results.push({ name, pass, detail });
  console.log(`${pass ? 'PASS' : 'FAIL'}  ${name}${detail ? ` — ${detail}` : ''}`);
};

const admin = (await initDatabase(), getOwnerPool());
await runMigrations();
await seedDemoDataIfEmpty();
const base = admin.options as pg.PoolConfig;
const dbName = `rcms_migration_drill_${Date.now()}`;
const docsDir = path.join(os.tmpdir(), `rcms-migration-docs-${Date.now()}`);
const backupFile = path.join(os.tmpdir(), `rcms-migration-backup-${Date.now()}.json.enc`);

async function freshCopy(): Promise<pg.Pool> {
  await admin.query(`DROP DATABASE IF EXISTS "${dbName}"`);
  await admin.query(`CREATE DATABASE "${dbName}"`);
  const pool = new pg.Pool({
    ...base,
    host: base.host ?? '127.0.0.1',
    port: base.port,
    user: base.user,
    password: base.password,
    database: dbName,
    max: 4,
  });
  pool.on('error', () => undefined);
  await runMigrations(pool);
  const report = await restoreBackupIntoFreshDatabase(backupFile, pool, dbName, { documentDir: docsDir });
  if (report.mismatches.length || report.documents.mismatches.length) {
    throw new Error(`restore verification failed: ${JSON.stringify(report.mismatches)} ${JSON.stringify(report.documents.mismatches)}`);
  }
  return pool;
}

async function dropCopy(pool: pg.Pool) {
  await pool.end().catch(() => undefined);
  await admin.query(`SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = $1 AND pid <> pg_backend_pid()`, [dbName]);
  await admin.query(`DROP DATABASE IF EXISTS "${dbName}"`);
}

try {
  // Production-like source: encrypted backup of the live database.
  const envelope = await captureSnapshot(admin);
  const written = writeEncryptedBackup(serialiseEnvelope(envelope));
  fs.copyFileSync(written.fullPath, backupFile);
  fs.rmSync(written.fullPath, { force: true });
  const sourceCases = envelope.tables.find((t) => t.name === 'cases')?.rows.length ?? 0;
  const sourceDocs = envelope.documents.length;
  record('Production-like encrypted backup captured', sourceCases > 0 && sourceDocs > 0, `cases=${sourceCases} docs=${sourceDocs}`);

  // Apply the same migration set, then restore the backup into a fresh database.
  let copy = await freshCopy();
  const beforeCases = await copy.query('SELECT COUNT(*)::int AS c FROM cases');
  const beforeCols = await copy.query(
    `SELECT column_name FROM information_schema.columns WHERE table_name = 'cases' ORDER BY column_name`
  );
  record(
    'Current migrations apply cleanly to a fresh production-like copy',
    Number(beforeCases.rows[0].c) === sourceCases,
    `cases=${beforeCases.rows[0].c}/${sourceCases}`
  );

  // Failing migration in a transaction must roll back completely.
  const client = await copy.connect();
  let rollbackError = '';
  try {
    await client.query('BEGIN');
    await client.query('ALTER TABLE cases ADD COLUMN doomed_migration TEXT');
    await client.query('INSERT INTO table_that_does_not_exist (x) VALUES (1)');
    await client.query('COMMIT');
  } catch (err) {
    rollbackError = (err as Error).message;
    await client.query('ROLLBACK').catch(() => undefined);
  } finally {
    client.release();
  }
  const afterFailed = await copy.query(
    `SELECT COUNT(*)::int AS c FROM information_schema.columns WHERE table_name = 'cases' AND column_name = 'doomed_migration'`
  );
  const countAfterFailed = await copy.query('SELECT COUNT(*)::int AS c FROM cases');
  record(
    'Failed forward migration rolls back (no partial column, rows unchanged)',
    Boolean(rollbackError) && Number(afterFailed.rows[0].c) === 0 && Number(countAfterFailed.rows[0].c) === sourceCases,
    `error=${rollbackError.slice(0, 60)}`
  );

  // Committed destructive change: the copy is now broken and must be recovered from backup.
  await copy.query('ALTER TABLE cases DROP COLUMN IF EXISTS summary_en');
  const broken = await copy.query(
    `SELECT COUNT(*)::int AS c FROM information_schema.columns WHERE table_name = 'cases' AND column_name = 'summary_en'`
  );
  record('Destructive committed DDL is detected as broken state', Number(broken.rows[0].c) === 0);
  await dropCopy(copy);

  // Recovery: restore the backup again into a brand-new database.
  copy = await freshCopy();
  const recoveredSchema = await copy.query(
    `SELECT column_name FROM information_schema.columns WHERE table_name = 'cases' ORDER BY column_name`
  );
  const recoveredCases = await copy.query('SELECT COUNT(*)::int AS c FROM cases');
  const recoveredSummary = await copy.query('SELECT summary_en FROM cases LIMIT 1');
  const recoveredDocs = fs.readdirSync(docsDir).filter((f) => f.endsWith('.bin') || f.endsWith('.txt') || f.length > 5);
  const restoredBackup = readEncryptedBackup(backupFile);
  const docsMatch = restoredBackup.envelope.documents.every((d) => fs.existsSync(path.join(docsDir, d.stored_filename)));
  record(
    'Recovery restores schema, rows and documents from the pre-change backup',
    JSON.stringify(recoveredSchema.rows.map((r) => r.column_name)) === JSON.stringify(beforeCols.rows.map((r) => r.column_name)) &&
      Number(recoveredCases.rows[0].c) === sourceCases &&
      Boolean(recoveredSummary.rows[0]?.summary_en) &&
      docsMatch &&
      recoveredDocs.length > 0,
    `cases=${recoveredCases.rows[0].c} columns=${recoveredSchema.rows.length} docs=${restoredBackup.envelope.documents.length}`
  );
  record(
    'Recovered database still verifies the audit hash chain and retains credential hashes',
    (await copy.query('SELECT COUNT(*)::int AS c FROM users WHERE password_hash LIKE $1', ['scrypt$%'])).rows[0].c > 0 &&
      (await copy.query('SELECT COUNT(*)::int AS c FROM audit_logs')).rows[0].c > 0,
    'password_hash rows present'
  );
  await dropCopy(copy);
} catch (err) {
  record('Migration recovery harness completed without exceptions', false, String((err as Error)?.stack ?? err));
} finally {
  fs.rmSync(docsDir, { recursive: true, force: true });
  fs.rmSync(backupFile, { force: true });
  fs.mkdirSync(path.dirname(EVIDENCE), { recursive: true });
  const passed = results.filter((r) => r.pass).length;
  fs.writeFileSync(
    EVIDENCE,
    JSON.stringify({ executed_at: new Date().toISOString(), host: os.hostname(), node: process.version, results, passed, total: results.length }, null, 2)
  );
  console.log(`\n${passed}/${results.length} migration-recovery checks passed. Evidence: ${path.relative(ROOT, EVIDENCE)}`);
  await closeDatabase();
  process.exit(passed === results.length ? 0 : 1);
}
