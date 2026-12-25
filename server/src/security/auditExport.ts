import crypto from 'node:crypto';
import { config } from '../config.js';
import { GENESIS_AUDIT_HASH, computeAuditEntryHash, sha256Hex } from './crypto.js';

export interface AuditExportEntry {
  id: number;
  occurred_at: string;
  actor_id: string | null;
  actor_username: string;
  actor_role: string;
  action: string;
  entity_type: string;
  entity_id: string | null;
  outcome: string;
  details_json: Record<string, unknown>;
  ip_address: string | null;
  user_agent: string | null;
  prev_hash: string;
  entry_hash: string;
}

export interface AuditExportManifest {
  format: 'rcms_audit_export_v1';
  exported_at: string;
  first_id: number | null;
  last_id: number | null;
  entry_count: number;
  chain_head: string;
  chain_verified: boolean;
  payload_sha256: string;
  signature_algorithm: 'HMAC-SHA256';
  signature_key_id: 'RCMS_AUDIT_SECRET';
  signature: string;
  note: string;
}

export interface AuditExportPackage {
  manifest: AuditExportManifest;
  entries: AuditExportEntry[];
}

function signaturePayload(manifest: Omit<AuditExportManifest, 'signature'>): string {
  return [
    manifest.format,
    manifest.exported_at,
    String(manifest.first_id),
    String(manifest.last_id),
    String(manifest.entry_count),
    manifest.chain_head,
    manifest.payload_sha256,
  ].join('|');
}

export function signAuditManifest(manifest: Omit<AuditExportManifest, 'signature'>): string {
  return crypto.createHmac('sha256', config.auditHmacSecret).update(signaturePayload(manifest)).digest('hex');
}

/**
 * Build a SIEM-ready audit export: entries in chain order, a manifest carrying the chain head
 * and a keyed HMAC signature. The signature covers the payload hash, range and chain head, so a
 * downstream system can prove the export was produced by RCMS and has not been altered.
 */
export function buildAuditExport(rows: Array<Record<string, unknown>>, exportedAt = new Date().toISOString()): AuditExportPackage {
  const entries: AuditExportEntry[] = rows.map((row) => ({
    id: Number(row.id),
    occurred_at: new Date(row.occurred_at as string).toISOString(),
    actor_id: row.actor_id ? String(row.actor_id) : null,
    actor_username: String(row.actor_username),
    actor_role: String(row.actor_role),
    action: String(row.action),
    entity_type: String(row.entity_type),
    entity_id: (row.entity_id as string | null) ?? null,
    outcome: String(row.outcome),
    details_json: (row.details_json as Record<string, unknown>) ?? {},
    ip_address: (row.ip_address as string | null) ?? null,
    user_agent: (row.user_agent as string | null) ?? null,
    prev_hash: String(row.prev_hash),
    entry_hash: String(row.entry_hash),
  }));

  let expectedPrev = entries.length > 0 ? entries[0].prev_hash : GENESIS_AUDIT_HASH;
  let chainVerified = true;
  for (const entry of entries) {
    const recomputed = computeAuditEntryHash({
      prevHash: entry.prev_hash,
      occurredAt: entry.occurred_at,
      actorUsername: entry.actor_username,
      actorRole: entry.actor_role,
      action: entry.action,
      entityType: entry.entity_type,
      entityId: entry.entity_id,
      outcome: entry.outcome as never,
      detailsJson: entry.details_json,
    });
    if (recomputed !== entry.entry_hash || entry.prev_hash !== expectedPrev) chainVerified = false;
    expectedPrev = entry.entry_hash;
  }

  const ndjson = entries.map((e) => JSON.stringify(e)).join('\n');
  const payload_sha256 = sha256Hex(ndjson);
  const base = {
    format: 'rcms_audit_export_v1' as const,
    exported_at: exportedAt,
    first_id: entries[0]?.id ?? null,
    last_id: entries[entries.length - 1]?.id ?? null,
    entry_count: entries.length,
    chain_head: entries[entries.length - 1]?.entry_hash ?? GENESIS_AUDIT_HASH,
    chain_verified: chainVerified,
    payload_sha256,
    signature_algorithm: 'HMAC-SHA256' as const,
    signature_key_id: 'RCMS_AUDIT_SECRET' as const,
    note: 'Entries are in append order. Verify payload_sha256 against the NDJSON body, then the HMAC signature with the audit secret.',
  };
  return { manifest: { ...base, signature: signAuditManifest(base) }, entries };
}

/** Verify an export package independently of the database (used by ops/tests and the CLI). */
export function verifyAuditExport(pkg: AuditExportPackage): {
  valid: boolean;
  chainValid: boolean;
  signatureValid: boolean;
  payloadValid: boolean;
  errors: string[];
} {
  const errors: string[] = [];
  const ndjson = pkg.entries.map((e) => JSON.stringify(e)).join('\n');
  const payloadValid = sha256Hex(ndjson) === pkg.manifest.payload_sha256;
  if (!payloadValid) errors.push('payload_sha256 does not match the exported entries');

  const { signature, ...unsigned } = pkg.manifest;
  const signatureValid = signAuditManifest(unsigned) === signature;
  if (!signatureValid) errors.push('HMAC signature is invalid');

  let expectedPrev = pkg.entries[0]?.prev_hash ?? GENESIS_AUDIT_HASH;
  let chainValid = true;
  for (const entry of pkg.entries) {
    const recomputed = computeAuditEntryHash({
      prevHash: entry.prev_hash,
      occurredAt: entry.occurred_at,
      actorUsername: entry.actor_username,
      actorRole: entry.actor_role,
      action: entry.action,
      entityType: entry.entity_type,
      entityId: entry.entity_id,
      outcome: entry.outcome as never,
      detailsJson: entry.details_json,
    });
    if (recomputed !== entry.entry_hash || entry.prev_hash !== expectedPrev) chainValid = false;
    expectedPrev = entry.entry_hash;
  }
  if (!chainValid) errors.push('hash chain is broken');
  if (pkg.entries.length !== pkg.manifest.entry_count) errors.push('entry_count mismatch');
  return { valid: payloadValid && signatureValid && chainValid, chainValid, signatureValid, payloadValid, errors };
}
