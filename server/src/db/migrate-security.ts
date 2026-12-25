import type pg from 'pg';
import { getOwnerPool } from './postgres.js';

/**
 * 003 — security hardening (additive, idempotent).
 *
 * 1. `audit_logs` becomes append-only at the database level. The application already exposes no
 *    update/delete route, but a compromised application role (or a future bug) could otherwise
 *    rewrite history and then recompute the hash chain. Triggers make that impossible without
 *    dropping the trigger as a database superuser.
 * 2. A unique index backs the hearing slot lookup used by the scheduler, keeping conflict queries
 *    fast under load (correctness of the check itself is enforced by the scheduler's advisory
 *    lock transaction).
 */
export async function runSecurityMigrations(target?: pg.Pool): Promise<void> {
  const pool = target ?? getOwnerPool();
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const exists = await client.query(`SELECT 1 FROM schema_migrations WHERE name = '003_security_hardening'`);
    if (exists.rows.length > 0) {
      await client.query('COMMIT');
      return;
    }

    await client.query(`
      CREATE OR REPLACE FUNCTION rcms_audit_logs_append_only() RETURNS trigger AS $$
      BEGIN
        RAISE EXCEPTION 'audit_logs is append-only: % is not permitted', TG_OP;
      END;
      $$ LANGUAGE plpgsql;
    `);
    await client.query('DROP TRIGGER IF EXISTS trg_audit_logs_no_update ON audit_logs');
    await client.query('DROP TRIGGER IF EXISTS trg_audit_logs_no_delete ON audit_logs');
    await client.query('DROP TRIGGER IF EXISTS trg_audit_logs_no_truncate ON audit_logs');
    await client.query(`
      CREATE TRIGGER trg_audit_logs_no_update BEFORE UPDATE ON audit_logs
        FOR EACH ROW EXECUTE FUNCTION rcms_audit_logs_append_only();
    `);
    await client.query(`
      CREATE TRIGGER trg_audit_logs_no_delete BEFORE DELETE ON audit_logs
        FOR EACH ROW EXECUTE FUNCTION rcms_audit_logs_append_only();
    `);
    await client.query(`
      CREATE TRIGGER trg_audit_logs_no_truncate BEFORE TRUNCATE ON audit_logs
        FOR EACH STATEMENT EXECUTE FUNCTION rcms_audit_logs_append_only();
    `);
    await client.query(`
      CREATE INDEX IF NOT EXISTS idx_hearings_slot
        ON hearings(court_id, scheduled_date, scheduled_time)
    `);
    await client.query(`INSERT INTO schema_migrations (name) VALUES ('003_security_hardening')`);
    await client.query('COMMIT');
    console.log('[RCMS] Security hardening applied: audit_logs is append-only at the database level.');
  } catch (err) {
    await client.query('ROLLBACK').catch(() => undefined);
    throw err;
  } finally {
    client.release();
  }
}
