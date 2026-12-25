/**
 * Scheduled encrypted backup entrypoint (database rows + document bytes + audit logs).
 *
 * Usage (owner DATABASE_URL required):
 *   node server/dist/cli-backup.js
 *
 * Prints one JSON line with the artefact path, SHA-256 and counts for the backup loop / remote
 * replication script. The file itself is encrypted with RCMS_BACKUP_ENCRYPTION_KEY.
 */
import { initDatabase, closeDatabase, getOwnerPool } from './db/postgres.js';
import { captureSnapshot, serialiseEnvelope, writeEncryptedBackup, applyRetention } from './services/backupService.js';

async function main(): Promise<void> {
  if (!process.env.DATABASE_URL) {
    throw new Error('DATABASE_URL (owner connection) is required for scheduled backups.');
  }
  await initDatabase();
  const envelope = await captureSnapshot(getOwnerPool(), true);
  const written = writeEncryptedBackup(serialiseEnvelope(envelope));
  const retention = applyRetention();
  console.log(
    JSON.stringify({
      ok: true,
      artifact: written.fullPath,
      filename: written.filename,
      bytes: written.bytes,
      sha256: written.sha256,
      offhost_path: written.offhostPath,
      offhost_verified: written.offhostVerified,
      tables: envelope.tables.length,
      rows: envelope.tables.reduce((sum, t) => sum + t.rows.length, 0),
      documents: envelope.documents.length,
      document_bytes: envelope.documents.reduce((sum, d) => sum + d.size_bytes, 0),
      retention_deleted: retention.deleted.length,
      created_at: new Date().toISOString(),
    })
  );
  await closeDatabase();
}

main().catch(async (err) => {
  console.error('[rcms-backup] failed:', err);
  await closeDatabase().catch(() => undefined);
  process.exit(1);
});
