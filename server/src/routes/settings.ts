import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { Router, type Request, type Response, type NextFunction } from 'express';
import { z } from 'zod';
import { requireAuth, requirePermission } from '../middleware/auth.js';
import { getPool, getOwnerPool } from '../db/postgres.js';
import { config, REPO_ROOT } from '../config.js';
import { recordAuditEvent } from '../security/audit.js';
import { applyRetention, captureSnapshot, serialiseEnvelope, writeEncryptedBackup } from '../services/backupService.js';
import { getStorageMetrics } from '../storage/documents.js';

export const settingsRouter = Router();
settingsRouter.use(requireAuth);

function mapSetting(row: Record<string, unknown>) {
  return {
    key: String(row.key),
    value_json: (row.value_json as Record<string, unknown>) ?? {},
    category: row.category,
    description_so: String(row.description_so),
    description_en: String(row.description_en),
    updated_by_id: row.updated_by_id ? String(row.updated_by_id) : null,
    updated_at: row.updated_at ? new Date(row.updated_at as string).toISOString() : '',
  };
}

settingsRouter.get('/', requirePermission('settings:view'), async (_req: Request, res: Response, next: NextFunction) => {
  try {
    const pool = getPool();
    const resDb = await pool.query('SELECT * FROM system_settings ORDER BY category, key ASC');
    res.json({ settings: resDb.rows.map(mapSetting) });
  } catch (err) {
    next(err);
  }
});

const updateSchema = z.object({
  key: z.string().min(2).max(120),
  value_json: z.record(z.string(), z.unknown()),
});

settingsRouter.put('/:key', requirePermission('settings:manage'), async (req: Request, res: Response, next: NextFunction) => {
  try {
    const parsed = updateSchema.safeParse({ ...req.body, key: req.params.key });
    if (!parsed.success) {
      res.status(400).json({ error: 'VALIDATION_ERROR', message: 'Invalid setting value.', details: parsed.error.issues });
      return;
    }
    const pool = getPool();
    const existing = await pool.query('SELECT * FROM system_settings WHERE key = $1', [req.params.key]);
    if (existing.rows.length === 0) {
      res.status(404).json({ error: 'NOT_FOUND', message: 'Setting key not found.' });
      return;
    }
    const updated = await pool.query(
      `UPDATE system_settings SET value_json = $1, updated_by_id = $2, updated_at = NOW() WHERE key = $3 RETURNING *`,
      [JSON.stringify(parsed.data.value_json), req.user!.id, req.params.key]
    );
    const setting = mapSetting(updated.rows[0]);
    await recordAuditEvent({
      actorId: req.user!.id,
      actorUsername: req.user!.username,
      actorRole: req.user!.role,
      action: 'SETTING_UPDATED',
      entityType: 'system_setting',
      entityId: setting.key,
      outcome: 'SUCCESS',
      details: { category: setting.category },
      req,
    });
    res.json({ setting });
  } catch (err) {
    next(err);
  }
});

function mapBackup(row: Record<string, unknown>) {
  return {
    id: String(row.id),
    filename: String(row.filename),
    file_size_bytes: Number(row.file_size_bytes),
    sha256_hash: String(row.sha256_hash),
    backup_type: row.backup_type,
    status: row.status,
    triggered_by_id: String(row.triggered_by_id),
    triggered_by_name: (row.triggered_by_name as string | null) ?? undefined,
    notes: (row.notes as string | null) ?? null,
    created_at: row.created_at ? new Date(row.created_at as string).toISOString() : '',
  };
}

settingsRouter.get('/backups', requirePermission('settings:view'), async (_req: Request, res: Response, next: NextFunction) => {
  try {
    const pool = getPool();
    const resDb = await pool.query(
      `SELECT b.*, u.full_name_en AS triggered_by_name FROM backup_records b JOIN users u ON u.id = b.triggered_by_id ORDER BY b.created_at DESC LIMIT 100`
    );
    res.json({ backups: resDb.rows.map(mapBackup), storage: getStorageMetrics() });
  } catch (err) {
    next(err);
  }
});

function findPgDumpBinary(): string | null {
  const candidates: string[] = [];
  const nm = path.join(REPO_ROOT, 'node_modules', '@embedded-postgres');
  try {
    if (fs.existsSync(nm)) {
      for (const entry of fs.readdirSync(nm)) {
        candidates.push(path.join(nm, entry, 'bin', 'pg_dump'));
        candidates.push(path.join(nm, entry, 'native', 'bin', 'pg_dump'));
      }
    }
  } catch {
    // ignore
  }
  const walk = (dir: string, depth: number) => {
    if (depth > 4) return;
    let entries: fs.Dirent[] = [];
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const e of entries) {
      const p = path.join(dir, e.name);
      if (e.isFile() && e.name === 'pg_dump') candidates.push(p);
      else if (e.isDirectory()) walk(p, depth + 1);
    }
  };
  walk(nm, 0);
  candidates.push('pg_dump');
  for (const c of candidates) {
    try {
      if (c === 'pg_dump' || fs.existsSync(c)) {
        execFileSync(c, ['--version'], { stdio: 'ignore', timeout: 5000 });
        return c;
      }
    } catch {
      // try next
    }
  }
  return null;
}

/**
 * POST /settings/backups — create an ENCRYPTED backup (AES-256-GCM).
 *
 * Two formats are supported:
 *   - pg_dump custom archive when a pg_dump binary is available (preferred in production)
 *   - full logical snapshot (all tables, including credential hashes) otherwise
 * Both are encrypted before they touch disk and are recorded with the SHA-256 of the
 * ciphertext. Retention (RCMS_BACKUP_RETENTION_DAYS / RCMS_BACKUP_MAX_FILES) is applied
 * after each successful backup.
 */
settingsRouter.post('/backups', requirePermission('backup:create'), async (req: Request, res: Response, next: NextFunction) => {
  try {
    const pool = getOwnerPool();
    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    let filename = '';
    let backupType: 'pg_dump' | 'manual_snapshot' = 'manual_snapshot';
    let notes = '';
    let plaintext: Buffer | null = null;

    const pgDump = findPgDumpBinary();
    if (pgDump) {
      const tmpPath = path.join(config.storage.backupsDir, `rcms-sool-${stamp}.dump.tmp`);
      try {
        const args = config.databaseUrl
          ? ['--dbname', config.databaseUrl, '--file', tmpPath, '--format=custom']
          : ['-h', '127.0.0.1', '-p', String(config.embeddedPg.port), '-U', config.embeddedPg.user, '-d', config.embeddedPg.database, '--file', tmpPath, '--format=custom'];
        execFileSync(pgDump, args, {
          env: { ...process.env, PGPASSWORD: config.databaseUrl ? (process.env.PGPASSWORD ?? '') : config.embeddedPg.password },
          stdio: 'pipe',
          timeout: 60000,
        });
        if (fs.existsSync(tmpPath) && fs.statSync(tmpPath).size > 0) {
          plaintext = fs.readFileSync(tmpPath);
          backupType = 'pg_dump';
          filename = `rcms-sool-${stamp}.dump.enc`;
          notes = 'Native PostgreSQL pg_dump (custom format), AES-256-GCM encrypted. Restore: decrypt then pg_restore into an empty database.';
        }
      } catch {
        plaintext = null;
      } finally {
        try {
          if (fs.existsSync(tmpPath)) fs.unlinkSync(tmpPath);
        } catch {
          // ignore temp cleanup failures
        }
      }
    }

    if (!plaintext) {
      const envelope = await captureSnapshot(pool);
      plaintext = serialiseEnvelope(envelope);
      notes = 'Full logical PostgreSQL snapshot (all tables, credential hashes included), AES-256-GCM encrypted. Restore with the bundled restore drill/service.';
    }

    const written = writeEncryptedBackup(plaintext, stamp);
    filename = written.filename;

    const inserted = await pool.query(
      `INSERT INTO backup_records (filename, file_size_bytes, sha256_hash, backup_type, status, triggered_by_id, notes)
       VALUES ($1,$2,$3,$4,'completed',$5,$6) RETURNING id`,
      [filename, written.bytes, written.sha256, backupType, req.user!.id, notes]
    );
    const retention = applyRetention();
    const fetched = await pool.query(
      `SELECT b.*, u.full_name_en AS triggered_by_name FROM backup_records b JOIN users u ON u.id = b.triggered_by_id WHERE b.id = $1`,
      [inserted.rows[0].id]
    );
    const backup = mapBackup(fetched.rows[0]);
    await recordAuditEvent({
      actorId: req.user!.id,
      actorUsername: req.user!.username,
      actorRole: req.user!.role,
      action: 'BACKUP_CREATED',
      entityType: 'backup',
      entityId: backup.id,
      outcome: 'SUCCESS',
      details: {
        filename,
        backupType,
        encrypted: true,
        sha256: written.sha256,
        sizeBytes: written.bytes,
        retentionDeleted: retention.deleted.length,
        offhostPath: written.offhostPath,
        offhostVerified: written.offhostVerified,
      },
      req,
    });
    res.status(201).json({
      backup,
      encryption: 'aes-256-gcm',
      offhost: { configured: Boolean(written.offhostPath), path: written.offhostPath, verified: written.offhostVerified },
      retention,
      storage: getStorageMetrics(),
    });
  } catch (err) {
    next(err);
  }
});
