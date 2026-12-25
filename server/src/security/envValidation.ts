import { config } from '../config.js';

export interface EnvIssue {
  severity: 'fatal' | 'warning';
  key: string;
  message: string;
}

const DEV_DEFAULTS: Array<{ key: string; envVar: string; value: string; description: string }> = [
  { key: 'session secret', envVar: 'RCMS_SESSION_SECRET', value: 'rcms-sool-demo-session-secret-rotate-in-production-2026', description: 'session signing secret' },
  { key: 'audit HMAC secret', envVar: 'RCMS_AUDIT_SECRET', value: 'rcms-sool-demo-audit-chain-secret-rotate-in-prod', description: 'audit hash-chain HMAC secret' },
  { key: 'backup encryption key', envVar: 'RCMS_BACKUP_ENCRYPTION_KEY', value: 'rcms-demo-backup-key-change-in-production', description: 'backup encryption passphrase' },
  { key: 'embedded database password', envVar: 'PGPASSWORD', value: 'rcms_local_dev_password_change_in_prod', description: 'PostgreSQL owner password' },
  { key: 'runtime role password', envVar: 'RCMS_APP_DB_PASSWORD', value: 'rcms_app_dev_password_change_in_prod', description: 'least-privilege runtime role password' },
];

/**
 * Production environment gate. Any fatal issue aborts startup, so a deployment cannot
 * accidentally run with demo secrets, insecure cookies, an owner database connection or
 * demo credentials. In development the same findings are warnings.
 */
export function validateEnvironment(env: NodeJS.ProcessEnv = process.env, productionOverride?: boolean): EnvIssue[] {
  const production = productionOverride ?? config.env === 'production';
  const issues: EnvIssue[] = [];
  const push = (severity: EnvIssue['severity'], key: string, message: string) => issues.push({ severity, key, message });

  for (const item of DEV_DEFAULTS) {
    // The embedded PostgreSQL owner password only applies when the app boots its own cluster.
    // External deployments authenticate through DATABASE_URL/RCMS_RUNTIME_DATABASE_URL.
    if (item.envVar === 'PGPASSWORD' && env.DATABASE_URL) continue;
    const value = env[item.envVar] ?? (item.envVar === 'PGPASSWORD' ? env.PGPASSWORD : undefined);
    if (!value || value === item.value) {
      push(production ? 'fatal' : 'warning', item.envVar, `${item.description} still uses the shipped DEMO default — set ${item.envVar} to a strong unique value.`);
    }
  }
  if (production) {
    if (!env.DATABASE_URL) push('fatal', 'DATABASE_URL', 'Production requires an explicit PostgreSQL connection.');
    if (!env.RCMS_RUNTIME_DATABASE_URL) {
      push('fatal', 'RCMS_RUNTIME_DATABASE_URL', 'Production must connect the application with the restricted runtime role, not the database owner.');
    }
    if (!env.CORS_ALLOWED_ORIGINS) push('fatal', 'CORS_ALLOWED_ORIGINS', 'Production requires an explicit CORS allowlist.');
    if ((env.CORS_ALLOWED_ORIGINS ?? '').includes('*')) push('fatal', 'CORS_ALLOWED_ORIGINS', 'Wildcard CORS origins are not allowed in production.');
    if (env.RCMS_ENABLE_DEMO_MODE === 'true') push('fatal', 'RCMS_ENABLE_DEMO_MODE', 'DEMO mode (shared demo credentials) must be disabled in production.');
    if (!env.RCMS_TRUST_PROXY) {
      push('fatal', 'RCMS_TRUST_PROXY', 'Set RCMS_TRUST_PROXY to the exact proxy hops/CIDRs so client IPs and rate limits cannot be spoofed.');
    }
    if (env.RCMS_TRUST_PROXY === 'false') {
      push('fatal', 'RCMS_TRUST_PROXY', 'Proxy trust cannot be disabled behind the TLS terminator in production.');
    }
    if (env.RCMS_COOKIE_SECURE === 'false') {
      push('fatal', 'RCMS_COOKIE_SECURE', 'Secure cookies cannot be disabled in production.');
    }
    if (env.RCMS_COOKIE_SAMESITE === 'none' && env.RCMS_COOKIE_SECURE !== 'true') {
      push('fatal', 'RCMS_COOKIE_SAMESITE', 'SameSite=None requires RCMS_COOKIE_SECURE=true.');
    }
    if (!env.RCMS_AV_SCANNER) {
      push('fatal', 'RCMS_AV_SCANNER', 'Production requires an external antivirus engine for uploaded documents (fail-closed scanning).');
    }
    if (env.SESSION_TTL_HOURS && Number(env.SESSION_TTL_HOURS) > 12) {
      push('fatal', 'SESSION_TTL_HOURS', 'Absolute session lifetime above 12 hours is not permitted in production.');
    }
  }
  if (config.sessionIdleMinutes <= 0) push('fatal', 'SESSION_IDLE_MINUTES', 'Idle session expiry must be positive.');
  return issues;
}

export function enforceEnvironment(env: NodeJS.ProcessEnv = process.env): EnvIssue[] {
  const issues = validateEnvironment(env, config.env === 'production');
  for (const issue of issues) {
    const line = `[RCMS] ENV ${issue.severity.toUpperCase()}: ${issue.key} — ${issue.message}`;
    if (issue.severity === 'fatal' && config.env === 'production') console.error(line);
    else console.warn(line);
  }
  const fatal = issues.filter((i) => i.severity === 'fatal');
  if (config.env === 'production' && fatal.length > 0) {
    throw new Error(`Refusing to start in production with ${fatal.length} fatal environment issue(s): ${fatal.map((f) => f.key).join(', ')}`);
  }
  return issues;
}
