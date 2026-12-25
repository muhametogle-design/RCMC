import crypto from 'node:crypto';
import os from 'node:os';
import fs from 'node:fs';
import path from 'node:path';
import pg from 'pg';
import { config } from '../config.js';
import { decryptBackup, encryptBackup } from '../security/backupCrypto.js';
import { runMigrations } from '../db/migrate.js';

export interface TableSnapshot {
  name: string;
  columns: string[];
  rows: Array<Record<string, unknown>>;
}

export interface DocumentBlob {
  stored_filename: string;
  sha256: string;
  size_bytes: number;
  content_base64: string;
}

export interface BackupEnvelope {
  metadata: {
    system: string;
    format: 'rcms_full_snapshot_v3';
    generated_at: string;
    schema_version: string | null;
    tables: Array<{ name: string; row_count: number }>;
    document_count: number;
    document_bytes: number;
  };
  tables: TableSnapshot[];
  /** Encrypted document payloads travel with the database snapshot (DR covers files, not just metadata). */
  documents: DocumentBlob[];
}

/** Dependency-safe restore order; any remaining table is appended alphabetically. */
const RESTORE_ORDER = [
  'courts',
  'users',
  'cases',
  'case_confidential_access',
  'case_documents',
  'hearings',
  'judgments',
  'appeals',
  'supreme_court_referrals',
  'digital_archives',
  'system_settings',
  'backup_records',
  'audit_logs',
  'schema_migrations',
];

function quoteIdent(name: string): string {
  return `"${name.replaceAll('"', '""')}"`;
}

export function sha256Hex(buf: Buffer): string {
  return crypto.createHash('sha256').update(buf).digest('hex');
}

/** Full logical snapshot (includes password hashes, so a restore is actually usable). */
export async function captureSnapshot(source: pg.Pool, includeDocuments = true): Promise<BackupEnvelope> {
  const list = await source.query(
    `SELECT tablename FROM pg_tables WHERE schemaname = 'public' AND tablename NOT LIKE 'pg_%' ORDER BY tablename`
  );
  const names: string[] = list.rows.map((r: { tablename: string }) => r.tablename);
  const ordered = [...RESTORE_ORDER.filter((t) => names.includes(t)), ...names.filter((t) => !RESTORE_ORDER.includes(t)).sort()];
  const tables: TableSnapshot[] = [];
  for (const name of ordered) {
    const res = await source.query(`SELECT * FROM ${quoteIdent(name)}`);
    const columns = res.fields.map((f) => f.name);
    tables.push({
      name,
      columns,
      rows: res.rows.map((row) => {
        const out: Record<string, unknown> = {};
        for (const [k, v] of Object.entries(row)) {
          out[k] = v instanceof Date ? v.toISOString() : typeof v === 'bigint' ? Number(v) : v;
        }
        return out;
      }),
    });
  }
  let schemaVersion: string | null = null;
  try {
    const applied = await source.query('SELECT name FROM schema_migrations ORDER BY id DESC LIMIT 1');
    schemaVersion = applied.rows[0]?.name ?? null;
  } catch {
    schemaVersion = null;
  }
  // Documents are part of the disaster-recovery payload, not merely referenced by metadata.
  const documents: DocumentBlob[] = [];
  if (includeDocuments && fs.existsSync(config.storage.documentsDir)) {
    const walk = (dir: string, prefix = ''): Array<{ rel: string; full: string }> => {
      const out: Array<{ rel: string; full: string }> = [];
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const rel = prefix ? `${prefix}/${entry.name}` : entry.name;
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) out.push(...walk(full, rel));
        else if (entry.isFile()) out.push({ rel, full });
      }
      return out;
    };
    for (const file of walk(config.storage.documentsDir)) {
      const buf = fs.readFileSync(file.full);
      documents.push({
        stored_filename: file.rel,
        sha256: sha256Hex(buf),
        size_bytes: buf.length,
        content_base64: buf.toString('base64'),
      });
    }
  }
  return {
    metadata: {
      system: 'RCMS — Regional Court Management System (Sool Region, Somalia)',
      format: 'rcms_full_snapshot_v3',
      generated_at: new Date().toISOString(),
      schema_version: schemaVersion,
      tables: tables.map((t) => ({ name: t.name, row_count: t.rows.length })),
      document_count: documents.length,
      document_bytes: documents.reduce((sum, d) => sum + d.size_bytes, 0),
    },
    tables,
    documents,
  };
}

export function serialiseEnvelope(envelope: BackupEnvelope): Buffer {
  return Buffer.from(JSON.stringify(envelope), 'utf8');
}

/** Encrypted backup written with mode 0600; returns file metadata. */
export function offhostDir(): string {
  return (process.env.RCMS_BACKUP_OFFHOST_DIR ?? config.backup.offhostDir ?? '').trim();
}

export function writeEncryptedBackup(plaintext: Buffer, stamp = new Date().toISOString().replace(/[:.]/g, '-')): {
  filename: string;
  fullPath: string;
  bytes: number;
  sha256: string;
  offhostPath: string | null;
  offhostVerified: boolean;
} {
  fs.mkdirSync(config.storage.backupsDir, { recursive: true, mode: 0o700 });
  const filename = `rcms-sool-${stamp}.snapshot.json.enc`;
  const fullPath = path.join(config.storage.backupsDir, filename);
  const encrypted = encryptBackup(plaintext);
  // Write atomically so a concurrent rclone/backup reader never sees a partial artefact.
  const tmpPath = `${fullPath}.${process.pid}.tmp`;
  fs.writeFileSync(tmpPath, encrypted, { mode: 0o600 });
  fs.renameSync(tmpPath, fullPath);
  const sha256 = sha256Hex(encrypted);
  let offhostPath: string | null = null;
  let offhostVerified = false;
  const offsite = offhostDir();
  if (offsite) {
    if (path.resolve(offsite) === path.resolve(config.storage.backupsDir)) {
      throw new Error('RCMS_BACKUP_OFFHOST_DIR must differ from RCMS_BACKUPS_DIR.');
    }
    fs.mkdirSync(offsite, { recursive: true, mode: 0o700 });
    offhostPath = path.join(offsite, filename);
    const offhostTmp = `${offhostPath}.${process.pid}.tmp`;
    fs.copyFileSync(fullPath, offhostTmp);
    fs.chmodSync(offhostTmp, 0o600);
    fs.renameSync(offhostTmp, offhostPath);
    offhostVerified = sha256Hex(fs.readFileSync(offhostPath)) === sha256;
    if (!offhostVerified) throw new Error('Off-host backup copy failed SHA-256 verification.');
  }
  return { filename, fullPath, bytes: encrypted.length, sha256, offhostPath, offhostVerified };
}

export function readEncryptedBackup(fullPath: string): { envelope: BackupEnvelope; encryptedSha256: string } {
  const buf = fs.readFileSync(fullPath);
  const plaintext = decryptBackup(buf);
  return { envelope: JSON.parse(plaintext.toString('utf8')) as BackupEnvelope, encryptedSha256: sha256Hex(buf) };
}

/** Retention: delete encrypted backups older than the policy, keeping at most maxFiles. */
export function applyRetention(now = Date.now()): { deleted: string[] } {
  const dir = config.storage.backupsDir;
  if (!fs.existsSync(dir)) return { deleted: [] };
  const files = fs
    .readdirSync(dir)
    .filter((f) => f.endsWith('.enc'))
    .map((f) => {
      const full = path.join(dir, f);
      return { f, full, mtime: fs.statSync(full).mtimeMs };
    })
    .sort((a, b) => b.mtime - a.mtime);
  const cutoff = now - config.backup.retentionDays * 24 * 60 * 60 * 1000;
  const deleted: string[] = [];
  files.forEach((entry, index) => {
    if (entry.mtime < cutoff || index >= config.backup.maxFiles) {
      try {
        fs.unlinkSync(entry.full);
        deleted.push(entry.f);
      } catch {
        // ignore individual retention failures
      }
    }
  });
  return { deleted };
}

export interface RestoreReport {
  restored: Array<{ table: string; source_rows: number; restored_rows: number }>;
  mismatches: string[];
  schemaVersion: string | null;
  targetDatabase: string;
  documents: { source_count: number; restored_count: number; bytes: number; mismatches: string[] };
}

/**
 * Restore an encrypted backup into a FRESH database and verify row counts.
 *
 * The caller owns the lifecycle of `target` (a connection pool pointing at an empty database)
 * and the database itself. Migrations are applied first so the schema matches the code version,
 * then every table is rehydrated in dependency order.
 */
export async function restoreBackupIntoFreshDatabase(
  backupPath: string,
  target: pg.Pool,
  targetDatabase: string,
  options: { documentDir?: string } = {}
): Promise<RestoreReport> {
  const { envelope } = readEncryptedBackup(backupPath);
  await runMigrations(target);
  const client = await target.connect();
  const restored: RestoreReport['restored'] = [];
  const mismatches: string[] = [];
  try {
    await client.query('BEGIN');
    // The owner/migration role may bypass triggers during a bulk restore; audit rows are
    // inserted verbatim so the hash chain can still be verified afterwards.
    await client.query('SET session_replication_role = replica');
    for (const table of envelope.tables) {
      const countRes = await client.query(`SELECT COUNT(*)::int AS c FROM ${quoteIdent(table.name)}`);
      const existing = Number(countRes.rows[0]?.c ?? 0);
      if (existing === 0 && table.rows.length > 0) {
        const cols = table.columns.map(quoteIdent).join(', ');
        const BATCH = 200;
        for (let i = 0; i < table.rows.length; i += BATCH) {
          const batch = table.rows.slice(i, i + BATCH);
          const values: unknown[] = [];
          const tuples = batch.map((row) => {
            const placeholders = table.columns.map((col) => {
              values.push(row[col] ?? null);
              return `$${values.length}`;
            });
            return `(${placeholders.join(', ')})`;
          });
          await client.query(
            `INSERT INTO ${quoteIdent(table.name)} (${cols}) VALUES ${tuples.join(', ')} ON CONFLICT DO NOTHING`,
            values
          );
        }
      }
      const after = await client.query(`SELECT COUNT(*)::int AS c FROM ${quoteIdent(table.name)}`);
      const restoredRows = Number(after.rows[0]?.c ?? 0);
      restored.push({ table: table.name, source_rows: table.rows.length, restored_rows: restoredRows });
      if (restoredRows < table.rows.length) {
        mismatches.push(`${table.name}: restored ${restoredRows}/${table.rows.length}`);
      }
    }
    await client.query('COMMIT');

    // Restore document bytes and verify them against the hashes captured at backup time.
    const documentDir = options.documentDir;
    const documentMismatches: string[] = [];
    let restoredDocs = 0;
    let restoredBytes = 0;
    if (documentDir) {
      fs.mkdirSync(documentDir, { recursive: true, mode: 0o700 });
      for (const doc of envelope.documents ?? []) {
        const safeRel = doc.stored_filename.replaceAll('\\', '/').split('/').filter((p) => p && p !== '..' && p !== '.').join('/');
        if (!safeRel) {
          documentMismatches.push(`${doc.stored_filename}: unsafe path rejected`);
          continue;
        }
        const full = path.join(documentDir, safeRel);
        fs.mkdirSync(path.dirname(full), { recursive: true, mode: 0o700 });
        const buf = Buffer.from(doc.content_base64, 'base64');
        fs.writeFileSync(full, buf, { mode: 0o600 });
        const hash = sha256Hex(buf);
        if (hash !== doc.sha256) documentMismatches.push(`${safeRel}: hash mismatch`);
        else {
          restoredDocs += 1;
          restoredBytes += buf.length;
        }
      }
    }
    return {
      restored,
      mismatches,
      schemaVersion: envelope.metadata.schema_version,
      targetDatabase,
      documents: {
        source_count: envelope.documents?.length ?? 0,
        restored_count: restoredDocs,
        bytes: restoredBytes,
        mismatches: documentMismatches,
      },
    };
  } catch (err) {
    await client.query('ROLLBACK').catch(() => undefined);
    throw err;
  } finally {
    client.release();
  }
}

export interface DrillReport extends RestoreReport {
  created: boolean;
  dropped: boolean;
  encryption: 'aes-256-gcm';
  backup_sha256: string;
  document_dir_cleaned: boolean;
}

/**
 * End-to-end restore drill: create a throwaway database, apply migrations, restore the
 * encrypted backup, verify row counts, then drop the database. Used by the integration suite
 * and by scripts/restore-drill.mjs. Never touches the live database.
 */
export async function runRestoreDrill(admin: pg.Pool, backupPath: string): Promise<DrillReport> {
  const dbName = `rcms_restore_drill_${Date.now()}`;
  const documentDir = path.join(os.tmpdir(), `rcms-restore-docs-${dbName}`);
  await admin.query(`CREATE DATABASE ${quoteIdent(dbName)}`);
  const base = admin.options as pg.PoolConfig;
  const target = new pg.Pool({
    ...base,
    host: base.host ?? '127.0.0.1',
    port: base.port ?? config.embeddedPg.port,
    user: base.user ?? config.embeddedPg.user,
    password: base.password ?? config.embeddedPg.password,
    database: dbName,
    max: 4,
  });
  // A terminating backend during the throwaway-DB cleanup can surface on an idle client;
  // the drill is already complete at that point, so do not crash the process.
  target.on('error', () => undefined);
  let cleaned = false;
  try {
    const report = await restoreBackupIntoFreshDatabase(backupPath, target, dbName, { documentDir });
    const { encryptedSha256 } = readEncryptedBackup(backupPath);
    return {
      ...report,
      created: true,
      dropped: false,
      encryption: 'aes-256-gcm',
      backup_sha256: encryptedSha256,
      document_dir_cleaned: false,
    };
  } finally {
    fs.rmSync(documentDir, { recursive: true, force: true });
    cleaned = true;
    await target.end().catch(() => undefined);
    await admin.query(
      `SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = $1 AND pid <> pg_backend_pid()`,
      [dbName]
    );
    await admin.query(`DROP DATABASE IF EXISTS ${quoteIdent(dbName)}`);
    void cleaned;
  }
}
