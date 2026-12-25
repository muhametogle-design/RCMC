/**
 * Disaster-recovery / rollback restore into a NEW database (never overwrites the live one).
 *
 * Usage:
 *   node server/dist/cli-restore.js /var/lib/rcms/storage/backups/<artifact>.enc \
 *     [--database rcms_staging_rollback_YYYYMMDDHHMM] [--documents-dir /var/lib/rcms/storage/rollback-docs]
 *
 * Requires the owner DATABASE_URL (the owner must be able to CREATE DATABASE — true for the
 * staging PostgreSQL owner). The restore applies migrations, rehydrates every table, writes
 * document bytes to the requested directory and verifies every SHA-256. Prints the connection
 * values to point a rolled-back app instance at the new database.
 */
import pg from 'pg';
import path from 'node:path';
import { config } from './config.js';
import { restoreBackupIntoFreshDatabase } from './services/backupService.js';

function argValue(name: string): string | undefined {
  const index = process.argv.indexOf(name);
  return index >= 0 ? process.argv[index + 1] : undefined;
}

function quoteIdent(name: string): string {
  return `"${name.replaceAll('"', '""')}"`;
}

async function main(): Promise<void> {
  const artifact = process.argv[2];
  if (!artifact || artifact.startsWith('--')) {
    throw new Error('Usage: node server/dist/cli-restore.js <backup.enc> [--database name] [--documents-dir path]');
  }
  const ownerUrl = process.env.DATABASE_URL;
  if (!ownerUrl) throw new Error('DATABASE_URL (owner connection) is required to create the restore database.');

  const stamp = new Date().toISOString().replace(/[-:TZ.]/g, '').slice(0, 14);
  const targetDatabase = argValue('--database') ?? `rcms_restore_${stamp}`;
  if (!/^[a-z_][a-z0-9_]{0,62}$/.test(targetDatabase)) throw new Error('Invalid target database name.');
  const documentDir =
    argValue('--documents-dir') ?? path.join(config.storage.rootDir, `rollback-docs-${stamp}`);

  const adminUrl = new URL(ownerUrl);
  adminUrl.pathname = '/postgres';
  const admin = new pg.Client({ connectionString: adminUrl.toString() });
  await admin.connect();
  try {
    await admin.query(`CREATE DATABASE ${quoteIdent(targetDatabase)}`);
  } finally {
    await admin.end();
  }

  const targetUrl = new URL(ownerUrl);
  targetUrl.pathname = `/${targetDatabase}`;
  const target = new pg.Pool({ connectionString: targetUrl.toString(), max: 4 });
  try {
    const report = await restoreBackupIntoFreshDatabase(artifact, target, targetDatabase, { documentDir });
    const documentsOk = report.documents.mismatches.length === 0;
    console.log(
      JSON.stringify(
        {
          ok: report.mismatches.length === 0 && documentsOk,
          target_database: targetDatabase,
          schema_version: report.schemaVersion,
          tables: report.restored,
          mismatches: report.mismatches,
          documents: report.documents,
          documents_dir: documentDir,
          rollback_env: {
            DATABASE_URL: `postgres://<owner>:<password>@<host>:5432/${targetDatabase}`,
            RCMS_RUNTIME_DATABASE_URL: `postgres://rcms_app_runtime:<runtime-password>@<host>:5432/${targetDatabase}`,
            RCMS_DOCUMENTS_DIR: documentDir,
          },
        },
        null,
        2
      )
    );
    if (report.mismatches.length > 0 || !documentsOk) process.exitCode = 1;
  } finally {
    await target.end();
  }
}

main().catch((err) => {
  console.error('[rcms-restore] failed:', err);
  process.exit(1);
});
