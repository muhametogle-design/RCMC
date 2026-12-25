/**
 * Restore drill: prove an encrypted backup can be restored into a fresh database.
 *
 * Usage:
 *   PGDATA_DIR=/tmp/rcms-drill npx tsx scripts/restore-drill.ts <path-to-backup.enc>
 *
 * The target database is created and dropped by runRestoreDrill(); the live database is never
 * modified. Exits non-zero on any row-count mismatch.
 */
import path from 'node:path';
import { initDatabase, closeDatabase, getOwnerPool } from '../server/src/db/postgres.js';
import { runRestoreDrill } from '../server/src/services/backupService.js';

async function main(): Promise<void> {
  const arg = process.argv[2];
  if (!arg) {
    console.error('Usage: npx tsx scripts/restore-drill.ts <path-to-backup.enc>');
    process.exit(2);
  }
  const backupPath = path.resolve(arg);
  await initDatabase();
  const report = await runRestoreDrill(getOwnerPool(), backupPath);
  console.log(JSON.stringify({ target: report.targetDatabase, schemaVersion: report.schemaVersion, tables: report.restored, mismatches: report.mismatches }, null, 2));
  await closeDatabase();
  if (report.mismatches.length > 0) process.exit(1);
}

main().catch(async (err) => {
  console.error('[restore-drill] failed:', err);
  await closeDatabase().catch(() => undefined);
  process.exit(1);
});
