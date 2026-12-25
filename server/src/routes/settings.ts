import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { Router, type Request, type Response, type NextFunction } from 'express';
import { z } from 'zod';
import { requireAuth, requirePermission } from '../middleware/auth.js';
import { getPool } from '../db/postgres.js';
import { config, REPO_ROOT } from '../config.js';
import { recordAuditEvent } from '../security/audit.js';
import { sha256Hex } from '../security/crypto.js';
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
  // Walk one level deeper (platform packages nest binaries under lib/)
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

async function createStructuredSnapshot(): Promise<{ data: Record<string, unknown[]>; tables: string[] }> {
  const pool = getPool();
  const tables: Array<{ name: string; sql: string }> = [
    { name: 'courts', sql: 'SELECT * FROM courts ORDER BY code' },
    { name: 'users_safe', sql: 'SELECT id, username, email, full_name_so, full_name_en, role, court_id, confidential_clearance, status, last_login_at, is_demo_data, created_at, updated_at FROM users ORDER BY username' },
    { name: 'cases', sql: 'SELECT * FROM cases ORDER BY case_number' },
    { name: 'case_confidential_access', sql: 'SELECT * FROM case_confidential_access ORDER BY case_id, user_id' },
    { name: 'case_documents', sql: 'SELECT id, case_id, archive_id, title_so, title_en, document_type, confidentiality_level, original_filename, stored_filename, mime_type, file_size_bytes, sha256_hash, uploaded_by_id, is_demo_data, created_at FROM case_documents ORDER BY created_at' },
    { name: 'hearings', sql: 'SELECT * FROM hearings ORDER BY hearing_code' },
    { name: 'judgments', sql: 'SELECT * FROM judgments ORDER BY judgment_number' },
    { name: 'appeals', sql: 'SELECT * FROM appeals ORDER BY appeal_number' },
    { name: 'supreme_court_referrals', sql: 'SELECT * FROM supreme_court_referrals ORDER BY referral_number' },
    { name: 'digital_archives', sql: 'SELECT * FROM digital_archives ORDER BY archive_code' },
    { name: 'system_settings', sql: 'SELECT * FROM system_settings ORDER BY key' },
    { name: 'audit_logs', sql: 'SELECT * FROM audit_logs ORDER BY id' },
  ];
  const data: Record<string, unknown[]> = {};
  for (const t of tables) {
    const r = await pool.query(t.sql);
    data[t.name] = r.rows.map((row: Record<string, unknown>) => {
      const out: Record<string, unknown> = {};
      for (const [k, v] of Object.entries(row)) {
        out[k] = v instanceof Date ? v.toISOString() : typeof v === 'bigint' ? Number(v) : v;
      }
      return out;
    });
  }
  return { data, tables: tables.map((t) => t.name) };
}

settingsRouter.post('/backups', requirePermission('backup:create'), async (req: Request, res: Response, next: NextFunction) => {
  try {
    const pool = getPool();
    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    let filename = '';
    let backupType: 'pg_dump' | 'manual_snapshot' = 'manual_snapshot';
    let notes = '';

    const pgDump = findPgDumpBinary();
    let dumped = false;
    if (pgDump) {
      filename = `rcms-sool-${stamp}.dump`;
      const outPath = path.join(config.storage.backupsDir, filename);
      try {
        if (config.databaseUrl) {
          execFileSync(pgDump, ['--dbname', config.databaseUrl, '--file', outPath, '--format=custom'], { stdio: 'pipe', timeout: 60000 });
        } else {
          execFileSync(
            pgDump,
            [
              '-h', '127.0.0.1',
              '-p', String(config.embeddedPg.port),
              '-U', config.embeddedPg.user,
              '-d', config.embeddedPg.database,
              '--file', outPath,
              '--format=custom',
            ],
            { env: { ...process.env, PGPASSWORD: config.embeddedPg.password }, stdio: 'pipe', timeout: 60000 }
          );
        }
        dumped = fs.existsSync(outPath) && fs.statSync(outPath).size > 0;
        if (dumped) {
          backupType = 'pg_dump';
          notes = 'Native PostgreSQL pg_dump (custom format). Restore with pg_restore into an empty database.';
        }
      } catch {
        dumped = false;
        try {
          if (fs.existsSync(outPath)) fs.unlinkSync(outPath);
        } catch {
          // ignore
        }
      }
    }

    if (!dumped) {
      filename = `rcms-sool-${stamp}.snapshot.json`;
      const snapshot = await createStructuredSnapshot();
      const payload = {
        metadata: {
          system: 'RCMS — Regional Court Management System (Sool Region, Somalia)',
          generated_at_eat: new Date().toISOString(),
          format: 'structured_json_snapshot_v1',
          note: 'DEMO backup generated by RCMS. Password hashes are excluded. Restore utility required for full rehydration; pg_dump is preferred in production.',
          triggered_by: req.user!.username,
          tables: snapshot.tables,
        },
        data: snapshot.data,
      };
      const buf = Buffer.from(JSON.stringify(payload, null, 2), 'utf8');
      fs.writeFileSync(path.join(config.storage.backupsDir, filename), buf, { mode: 0o600 });
      backupType = 'manual_snapshot';
      notes = 'Structured PostgreSQL snapshot (JSON). Password hashes excluded by design.';
    }

    const fullPath = path.join(config.storage.backupsDir, filename);
    const buf = fs.readFileSync(fullPath);
    const hash = sha256Hex(buf);
    const inserted = await pool.query(
      `INSERT INTO backup_records (filename, file_size_bytes, sha256_hash, backup_type, status, triggered_by_id, notes)
       VALUES ($1,$2,$3,$4,'completed',$5,$6) RETURNING id`,
      [filename, buf.length, hash, backupType, req.user!.id, notes]
    );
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
      details: { filename, backupType, sha256: hash, sizeBytes: buf.length },
      req,
    });
    res.status(201).json({ backup, storage: getStorageMetrics() });
  } catch (err) {
    next(err);
  }
});
