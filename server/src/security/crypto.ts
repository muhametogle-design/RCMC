import crypto from 'node:crypto';
import { config } from '../config.js';

/**
 * Memory-hard password hashing using Node.js native crypto.scrypt
 * Format: scrypt$<saltHex>$<hashHex>
 * In production deployment, Argon2id or bcrypt with HSM-protected pepper is recommended.
 */
export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64, { N: 16384, r: 8, p: 1 });
  return `scrypt$${salt}$${derived.toString('hex')}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  const parts = storedHash.split('$');
  if (parts.length !== 3 || parts[0] !== 'scrypt') {
    return false;
  }
  const [, salt, expectedHex] = parts;
  const derived = crypto.scryptSync(password, salt, 64, { N: 16384, r: 8, p: 1 });
  const expected = Buffer.from(expectedHex, 'hex');
  if (derived.length !== expected.length) {
    return false;
  }
  return crypto.timingSafeEqual(derived, expected);
}

export function validatePasswordStrength(password: string): { valid: boolean; reason?: string } {
  if (!password || password.length < 10) {
    return { valid: false, reason: 'Password must be at least 10 characters long.' };
  }
  if (!/[A-Za-z]/.test(password) || !/[0-9]/.test(password)) {
    return { valid: false, reason: 'Password must contain both letters and numbers.' };
  }
  return { valid: true };
}

export function generateSessionToken(): string {
  return crypto.randomBytes(32).toString('base64url');
}

export function sha256Hex(input: string | Buffer): string {
  return crypto.createHash('sha256').update(input).digest('hex');
}

export function computeSessionTokenHash(rawToken: string): string {
  return crypto.createHmac('sha256', config.jwtSecret).update(rawToken).digest('hex');
}

/** Deterministic JSON serialization: object keys sorted recursively (JSONB in PostgreSQL reorders keys). */
export function canonicalStringify(value: unknown): string {
  if (value === null || typeof value !== 'object') {
    return JSON.stringify(value) ?? 'null';
  }
  if (Array.isArray(value)) {
    return `[${value.map((v) => canonicalStringify(v)).join(',')}]`;
  }
  const entries = Object.entries(value as Record<string, unknown>).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${canonicalStringify(v)}`).join(',')}}`;
}

export function computeAuditEntryHash(params: {
  prevHash: string;
  occurredAt: string;
  actorUsername: string;
  actorRole: string;
  action: string;
  entityType: string;
  entityId: string | null;
  outcome: string;
  detailsJson: Record<string, unknown>;
}): string {
  const canonical = canonicalStringify({
    prevHash: params.prevHash,
    occurredAt: params.occurredAt,
    actorUsername: params.actorUsername,
    actorRole: params.actorRole,
    action: params.action,
    entityType: params.entityType,
    entityId: params.entityId,
    outcome: params.outcome,
    detailsJson: params.detailsJson,
  });
  return crypto.createHmac('sha256', config.auditHmacSecret).update(canonical).digest('hex');
}

export const GENESIS_AUDIT_HASH = 'GENESIS_RCMS_SOOL_2026_00000000000000000000000000000000000000000000000000';
