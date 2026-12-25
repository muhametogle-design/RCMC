import type { Request } from 'express';
import type { AuditLogEntry, AuditOutcome } from '@rcms/shared';
import { getPool } from '../db/postgres.js';
import { GENESIS_AUDIT_HASH, computeAuditEntryHash } from './crypto.js';

export interface AuditEventInput {
  actorId?: string | null;
  actorUsername: string;
  actorRole: string;
  action: string;
  entityType: string;
  entityId?: string | null;
  outcome: AuditOutcome;
  details?: Record<string, unknown>;
  req?: Request;
}

export function getRequestIp(req?: Request): string {
  if (!req) return 'system';
  const fwd = req.headers['x-forwarded-for'];
  if (typeof fwd === 'string' && fwd.length > 0) {
    return fwd.split(',')[0].trim().slice(0, 100);
  }
  return (req.socket?.remoteAddress || 'unknown').slice(0, 100);
}

export function getUserAgent(req?: Request): string {
  if (!req) return 'system';
  const ua = req.headers['user-agent'];
  return typeof ua === 'string' ? ua.slice(0, 300) : 'unknown';
}

/**
 * Appends an immutable, SHA-256 HMAC hash-chained entry to PostgreSQL audit_logs.
 * Uses a transaction with a PostgreSQL advisory lock so concurrent writes never break the hash chain.
 */
export async function recordAuditEvent(input: AuditEventInput): Promise<AuditLogEntry> {
  const pool = getPool();
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    // Serialize audit log append so prev_hash -> entry_hash chain remains strictly linear
    await client.query('SELECT pg_advisory_xact_lock(74829104)');

    const lastRes = await client.query<{ entry_hash: string }>(
      'SELECT entry_hash FROM audit_logs ORDER BY id DESC LIMIT 1'
    );
    const prevHash = lastRes.rows[0]?.entry_hash || GENESIS_AUDIT_HASH;
    const occurredAt = new Date().toISOString();
    const detailsJson = input.details ?? {};
    const ipAddress = getRequestIp(input.req);
    const userAgent = getUserAgent(input.req);

    const entryHash = computeAuditEntryHash({
      prevHash,
      occurredAt,
      actorUsername: input.actorUsername,
      actorRole: input.actorRole,
      action: input.action,
      entityType: input.entityType,
      entityId: input.entityId ?? null,
      outcome: input.outcome,
      detailsJson,
    });

    const insertRes = await client.query(
      `INSERT INTO audit_logs (
         occurred_at, actor_id, actor_username, actor_role, action,
         entity_type, entity_id, outcome, details_json, ip_address, user_agent,
         prev_hash, entry_hash
       ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)
       RETURNING *`,
      [
        occurredAt,
        input.actorId ?? null,
        input.actorUsername,
        input.actorRole,
        input.action,
        input.entityType,
        input.entityId ?? null,
        input.outcome,
        JSON.stringify(detailsJson),
        ipAddress,
        userAgent,
        prevHash,
        entryHash,
      ]
    );

    await client.query('COMMIT');
    const row = insertRes.rows[0];
    return {
      ...row,
      id: Number(row.id),
      occurred_at: new Date(row.occurred_at).toISOString(),
    };
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}

export async function verifyAuditChain(): Promise<{
  valid: boolean;
  totalEntries: number;
  verifiedEntries: number;
  brokenAtId?: number;
  reason?: string;
}> {
  const pool = getPool();
  const res = await pool.query(
    'SELECT * FROM audit_logs ORDER BY id ASC'
  );
  let expectedPrev = GENESIS_AUDIT_HASH;
  let verified = 0;
  for (const row of res.rows) {
    const occurredIso = new Date(row.occurred_at).toISOString();
    if (row.prev_hash !== expectedPrev) {
      return {
        valid: false,
        totalEntries: res.rows.length,
        verifiedEntries: verified,
        brokenAtId: Number(row.id),
        reason: `Previous hash mismatch at audit log #${row.id}`,
      };
    }
    const recomputed = computeAuditEntryHash({
      prevHash: row.prev_hash,
      occurredAt: occurredIso,
      actorUsername: row.actor_username,
      actorRole: row.actor_role,
      action: row.action,
      entityType: row.entity_type,
      entityId: row.entity_id ?? null,
      outcome: row.outcome,
      detailsJson: row.details_json ?? {},
    });
    if (recomputed !== row.entry_hash) {
      return {
        valid: false,
        totalEntries: res.rows.length,
        verifiedEntries: verified,
        brokenAtId: Number(row.id),
        reason: `Entry hash mismatch at audit log #${row.id}`,
      };
    }
    expectedPrev = row.entry_hash;
    verified += 1;
  }
  return {
    valid: true,
    totalEntries: res.rows.length,
    verifiedEntries: verified,
  };
}
