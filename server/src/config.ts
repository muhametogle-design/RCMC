import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Resolve repository root regardless of whether running from src/ or dist/
export const REPO_ROOT = path.resolve(__dirname, '../..');

export const config = {
  env: process.env.NODE_ENV || 'development',
  port: Number(process.env.PORT || 3000),
  host: '0.0.0.0',
  databaseUrl: process.env.DATABASE_URL || '',
  embeddedPg: {
    dataDir: process.env.PGDATA_DIR || path.join(REPO_ROOT, 'data', 'pgdata'),
    port: Number(process.env.EMBEDDED_PG_PORT || 55432),
    user: process.env.PGUSER || 'rcms_admin',
    password: process.env.PGPASSWORD || 'rcms_local_dev_password_change_in_prod',
    database: process.env.PGDATABASE || 'rcms_sool',
  },
  sessionCookieName: 'rcms_session',
  sessionTtlHours: Number(process.env.SESSION_TTL_HOURS || 8),
  jwtSecret:
    process.env.RCMS_SESSION_SECRET || 'rcms-sool-demo-session-secret-rotate-in-production-2026',
  auditHmacSecret:
    process.env.RCMS_AUDIT_SECRET || 'rcms-sool-demo-audit-chain-secret-rotate-in-prod',
  maxFailedLogins: Number(process.env.MAX_FAILED_LOGINS || 5),
  lockoutMinutes: Number(process.env.LOCKOUT_MINUTES || 15),
  storage: {
    rootDir: process.env.RCMS_STORAGE_DIR || path.join(REPO_ROOT, 'data', 'storage'),
    documentsDir:
      process.env.RCMS_DOCUMENTS_DIR || path.join(REPO_ROOT, 'data', 'storage', 'documents'),
    backupsDir:
      process.env.RCMS_BACKUPS_DIR || path.join(REPO_ROOT, 'data', 'storage', 'backups'),
    maxUploadBytes: Number(process.env.MAX_UPLOAD_BYTES || 10 * 1024 * 1024), // 10 MB
  },
  clientDistDir: path.join(REPO_ROOT, 'client', 'dist'),
};

export function ensureStorageDirs(): void {
  for (const dir of [config.storage.rootDir, config.storage.documentsDir, config.storage.backupsDir]) {
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
    }
  }
}
