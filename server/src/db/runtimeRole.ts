import type pg from 'pg';
import { config } from '../config.js';

export interface RuntimeRoleInfo {
  role: string;
  superuser: boolean;
  tableOwner: boolean;
  canUpdateAudit: boolean;
  canDeleteAudit: boolean;
  canTruncateAudit: boolean;
  canAlterAudit: boolean;
}

/** Quote a SQL identifier. */
function ident(name: string): string {
  return `"${name.replaceAll('"', '""')}"`;
}

/** Quote a SQL string literal. */
function literal(value: string): string {
  return `'${value.replaceAll("'", "''")}'`;
}

/**
 * Create (or refresh) the dedicated least-privilege runtime role. Must be executed on the
 * OWNER connection: only the owner can grant table privileges and default privileges.
 *
 * The runtime role deliberately gets:
 *   - SELECT/INSERT/UPDATE/DELETE on application tables (DML only)
 *   - USAGE/SELECT on sequences (numbering still happens under advisory locks)
 * and never gets:
 *   - ownership, SUPERUSER, CREATEROLE, CREATEDB, BYPASSRLS
 *   - TRIGGER / TRUNCATE / ALTER on audit_logs (audit immutability cannot be switched off)
 *   - UPDATE/DELETE on audit_logs at the privilege level (defence in depth on top of triggers)
 */
export async function ensureRuntimeRole(owner: pg.Pool | pg.Client, databaseName: string): Promise<string> {
  const role = config.database.runtimeRole;
  const exists = await owner.query('SELECT 1 FROM pg_roles WHERE rolname = $1', [role]);
  if (exists.rowCount === 0) {
    await owner.query(
      `CREATE ROLE ${ident(role)} LOGIN PASSWORD ${literal(config.database.runtimePassword)} NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT`
    );
  } else {
    await owner.query(`ALTER ROLE ${ident(role)} WITH LOGIN PASSWORD ${literal(config.database.runtimePassword)} NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT`);
  }
  await owner.query(`GRANT CONNECT ON DATABASE ${ident(databaseName)} TO ${ident(role)}`);
  await owner.query(`GRANT USAGE ON SCHEMA public TO ${ident(role)}`);
  await owner.query(`GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO ${ident(role)}`);
  await owner.query(`GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO ${ident(role)}`);
  await owner.query(`REVOKE ALL ON audit_logs FROM ${ident(role)}`);
  await owner.query(`GRANT SELECT, INSERT ON audit_logs TO ${ident(role)}`);
  await owner.query(`REVOKE UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER ON audit_logs FROM ${ident(role)}`);
  // Future tables/sequences created by the owner inherit the same DML-only grants.
  const ownerName = (await owner.query('SELECT current_user AS u')).rows[0]?.u;
  await owner.query(
    `ALTER DEFAULT PRIVILEGES FOR ROLE ${ident(String(ownerName))} IN SCHEMA public GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO ${ident(role)}`
  );
  await owner.query(
    `ALTER DEFAULT PRIVILEGES FOR ROLE ${ident(String(ownerName))} IN SCHEMA public GRANT USAGE, SELECT ON SEQUENCES TO ${ident(role)}`
  );
  return role;
}

/** Inspect the connected role and return its privilege profile. */
export async function inspectRuntimeRole(client: pg.Pool | pg.Client): Promise<RuntimeRoleInfo> {
  const who = await client.query(
    `SELECT current_user AS role, r.rolsuper AS superuser
       FROM pg_roles r WHERE r.rolname = current_user`
  );
  const owned = await client.query(
    `SELECT COUNT(*)::int AS c FROM pg_tables WHERE schemaname = 'public' AND tableowner = current_user`
  );
  const priv = await client.query(
    `SELECT has_table_privilege('audit_logs', 'UPDATE') AS upd,
            has_table_privilege('audit_logs', 'DELETE') AS del,
            has_table_privilege('audit_logs', 'TRUNCATE') AS trunc,
            has_table_privilege('audit_logs', 'TRIGGER') AS trg`
  );
  return {
    role: String(who.rows[0]?.role),
    superuser: Boolean(who.rows[0]?.superuser),
    tableOwner: Number(owned.rows[0]?.c ?? 0) > 0,
    canUpdateAudit: Boolean(priv.rows[0]?.upd),
    canDeleteAudit: Boolean(priv.rows[0]?.del),
    canTruncateAudit: Boolean(priv.rows[0]?.trunc),
    canAlterAudit: Boolean(priv.rows[0]?.trg),
  };
}

/**
 * Enforce least privilege on the live runtime connection. Any violation is fatal in
 * production and loudly reported otherwise, so a misconfigured deployment cannot silently
 * run as the database owner.
 */
export async function assertRuntimeLeastPrivilege(client: pg.Pool | pg.Client): Promise<RuntimeRoleInfo> {
  const info = await inspectRuntimeRole(client);
  const violations: string[] = [];
  if (info.superuser) violations.push('runtime connection is a SUPERUSER');
  if (info.tableOwner) violations.push('runtime connection owns application tables');
  if (info.canUpdateAudit || info.canDeleteAudit || info.canTruncateAudit || info.canAlterAudit) {
    violations.push('runtime connection can modify/detach the audit_logs protection');
  }
  if (violations.length > 0) {
    const message = `[RCMS] Least-privilege check failed for role "${info.role}": ${violations.join('; ')}`;
    if (config.env === 'production') throw new Error(message);
    console.warn(`${message} — allowed because NODE_ENV=${config.env}`);
  }
  return info;
}
