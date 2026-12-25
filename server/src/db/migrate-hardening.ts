import type pg from 'pg';
import { getOwnerPool } from './postgres.js';

/**
 * 004 — runtime hardening (additive, idempotent).
 *
 *  - user_sessions.last_seen_at: supports idle-session expiry (fixed absolute TTL alone is not
 *    enough; a stolen cookie would otherwise stay valid for the full window).
 *  - users.mfa_*: MFA readiness (TOTP secret is stored encrypted, see security/mfa.ts).
 */
export async function runHardeningMigrations(target?: pg.Pool): Promise<void> {
  const pool = target ?? getOwnerPool();
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const exists = await client.query(`SELECT 1 FROM schema_migrations WHERE name = '004_runtime_hardening'`);
    if (exists.rows.length > 0) {
      await client.query('COMMIT');
      return;
    }
    await client.query(`
      ALTER TABLE user_sessions ADD COLUMN IF NOT EXISTS last_seen_at TIMESTAMPTZ NOT NULL DEFAULT NOW();
      ALTER TABLE users ADD COLUMN IF NOT EXISTS mfa_enabled BOOLEAN NOT NULL DEFAULT FALSE;
      ALTER TABLE users ADD COLUMN IF NOT EXISTS mfa_secret_encrypted TEXT NULL;
      ALTER TABLE users ADD COLUMN IF NOT EXISTS mfa_enrolled_at TIMESTAMPTZ NULL;
      ALTER TABLE users ADD COLUMN IF NOT EXISTS password_changed_at TIMESTAMPTZ NULL;
      CREATE INDEX IF NOT EXISTS idx_user_sessions_last_seen ON user_sessions (last_seen_at);
      INSERT INTO schema_migrations (name) VALUES ('004_runtime_hardening')
      ON CONFLICT (name) DO NOTHING;
    `);
    await client.query('COMMIT');
  } catch (err) {
    await client.query('ROLLBACK').catch(() => undefined);
    throw err;
  } finally {
    client.release();
  }
}
