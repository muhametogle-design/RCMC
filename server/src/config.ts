import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Resolve repository root regardless of whether running from src/ or dist/
export const REPO_ROOT = path.resolve(__dirname, '../..');

const env = process.env.NODE_ENV || 'development';

/** Comma-separated allowlist; never a wildcard. Same-origin (no Origin header) is always allowed. */
function parseOrigins(raw: string | undefined): string[] {
  return (raw ?? '')
    .split(',')
    .map((origin) => origin.trim())
    .filter(Boolean);
}

export const config = {
  env,
  port: Number(process.env.PORT || 3000),
  trustProxy: (() => {
    const raw = process.env.RCMS_TRUST_PROXY;
    if (raw === undefined) return 1;
    if (raw === 'false') return false;
    if (/^\d+$/.test(raw)) return Number(raw);
    return raw;
  })(),
  host: '0.0.0.0',
  databaseUrl: process.env.DATABASE_URL || '',
  embeddedPg: {
    dataDir: process.env.PGDATA_DIR || path.join(REPO_ROOT, 'data', 'pgdata'),
    port: Number(process.env.EMBEDDED_PG_PORT || 55432),
    user: process.env.PGUSER || 'rcms_admin',
    password: process.env.PGPASSWORD || 'rcms_local_dev_password_change_in_prod',
    database: process.env.PGDATABASE || 'rcms_sool',
  },
  // Least-privilege runtime role. The application connects with this role; migrations,
  // seeding and backups use the owner connection. In production the password must be set
  // explicitly (see validateRuntimeConfig in security/envValidation.ts).
  database: {
    runtimeRole: process.env.RCMS_DB_RUNTIME_ROLE || 'rcms_app_runtime',
    runtimePassword: process.env.RCMS_APP_DB_PASSWORD || 'rcms_app_dev_password_change_in_prod',
    runtimeUrl: process.env.RCMS_RUNTIME_DATABASE_URL || '',
    enableRuntimeRole: process.env.RCMS_DISABLE_RUNTIME_ROLE !== 'true',
  },
  backup: {
    encryptionKey: process.env.RCMS_BACKUP_ENCRYPTION_KEY || 'rcms-demo-backup-key-change-in-production',
    retentionDays: Number(process.env.RCMS_BACKUP_RETENTION_DAYS || 30),
    maxFiles: Number(process.env.RCMS_BACKUP_MAX_FILES || 30),
    offhostDir: process.env.RCMS_BACKUP_OFFHOST_DIR || '',
  },
  // Staging and production must run with NODE_ENV=production. Secure cookies can be forced on
  // independently for HTTPS terminations that do not set NODE_ENV.
  cookieSecure: process.env.RCMS_COOKIE_SECURE ? process.env.RCMS_COOKIE_SECURE === 'true' : env === 'production',
  cookieSameSite: (process.env.RCMS_COOKIE_SAMESITE as 'lax' | 'strict' | 'none' | undefined) || 'lax',
  corsOrigins: parseOrigins(process.env.CORS_ALLOWED_ORIGINS),
  sessionCookieName: 'rcms_session',
  sessionTtlHours: Number(process.env.SESSION_TTL_HOURS || 8),
  sessionIdleMinutes: Number(process.env.SESSION_IDLE_MINUTES || 30),
  demoMode: process.env.RCMS_ENABLE_DEMO_MODE
    ? process.env.RCMS_ENABLE_DEMO_MODE === 'true'
    : (process.env.NODE_ENV || 'development') !== 'production',
  rateLimit: {
    perMinute: Number(process.env.RCMS_RATE_LIMIT_PER_MINUTE || 300),
  },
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
