import type { ConfidentialityLevel, UserProfile } from '@rcms/shared';
import { getPool } from '../db/postgres.js';

/**
 * Confidentiality model (server-side, default-deny for sealed records):
 *  - public_record/public_archive : visible to any authenticated user holding the page permission.
 *  - restricted/restricted_archive: metadata visible; sensitive fields redacted unless privileged.
 *  - confidential/confidential_archive: completely hidden unless privileged.
 *
 * Privileged for a case = Chief Justice, or the assigned/presiding Judge, or a user with an
 * active explicit grant in case_confidential_access. A bare `confidential_clearance` flag or
 * the System Administrator role does NOT by itself unlock sealed judicial cases (separation of duties).
 */
export interface CaseAccessContext {
  id?: string;
  confidentiality_level: string;
  assigned_judge_id?: string | null;
  filed_by_id?: string | null;
}

export async function getActiveGrantCaseIds(userId: string): Promise<Set<string>> {
  const pool = getPool();
  const res = await pool.query(
    'SELECT case_id FROM case_confidential_access WHERE user_id = $1 AND revoked_at IS NULL',
    [userId]
  );
  return new Set(res.rows.map((r: { case_id: string }) => String(r.case_id)));
}

export function isPrivilegedForCase(user: UserProfile, kase: CaseAccessContext, grantIds?: Set<string>): boolean {
  if (user.role === 'chief_justice') return true;
  if (kase.assigned_judge_id && kase.assigned_judge_id === user.id) return true;
  if (grantIds && grantIds.has(String((kase as unknown as { id?: string }).id ?? ''))) return true;
  return false;
}

export function canViewConfidential(user: UserProfile, kase: CaseAccessContext & { id?: string }, grantIds?: Set<string>): boolean {
  if (kase.confidentiality_level === 'public_record') return true;
  return isPrivilegedForCase(user, kase, grantIds);
}

export function isConfidentialHidden(user: UserProfile, kase: CaseAccessContext & { id?: string }, grantIds?: Set<string>): boolean {
  return kase.confidentiality_level === 'confidential' && !isPrivilegedForCase(user, kase, grantIds);
}

export function redactCaseIfNeeded<T extends Record<string, unknown>>(user: UserProfile, kase: T, grantIds?: Set<string>): T {
  const level = String(kase.confidentiality_level ?? 'public_record');
  const privileged = isPrivilegedForCase(
    user,
    kase as unknown as CaseAccessContext & { id?: string },
    grantIds
  );
  const out: Record<string, unknown> = { ...kase, has_confidential_access: privileged || level === 'public_record' };
  if (level !== 'public_record' && !privileged) {
    out.summary_so = '[Restricted — authorization required / Xaddidan — fasax ayaa loo baahan yahay]';
    out.summary_en = '[Restricted — authorization required / Xaddidan — fasax ayaa loo baahan yahay]';
    out.legal_notes = null;
    out.plaintiff_or_claimant_demo = '[Restricted DEMO]';
    out.defendant_or_respondent_demo = '[Restricted DEMO]';
  }
  return out as T;
}

export function archiveLevelToConfidentiality(level: string): ConfidentialityLevel {
  if (level === 'confidential_archive') return 'confidential';
  if (level === 'restricted_archive') return 'restricted';
  return 'public_record';
}

export function isPrivilegedForArchive(
  user: UserProfile,
  archive: { confidentiality_level: string; archived_by_id?: string | null; original_case_id?: string | null },
  caseCtx?: CaseAccessContext & { id?: string },
  grantIds?: Set<string>
): boolean {
  if (user.role === 'chief_justice') return true;
  if (archive.archived_by_id && archive.archived_by_id === user.id && user.role === 'records_officer') return true;
  if (caseCtx && isPrivilegedForCase(user, caseCtx, grantIds)) return true;
  if (user.role === 'records_officer' && user.confidential_clearance && archive.confidentiality_level !== 'confidential_archive') return true;
  return false;
}

export async function fetchCaseAccessContext(caseId: string): Promise<(CaseAccessContext & { id: string; court_id: string }) | null> {
  const pool = getPool();
  const res = await pool.query(
    'SELECT id, confidentiality_level, assigned_judge_id, filed_by_id, court_id FROM cases WHERE id = $1',
    [caseId]
  );
  return res.rows[0] ?? null;
}

export function isoDate(value: unknown): string {
  if (value === null || value === undefined) return '';
  if (value instanceof Date) return value.toISOString();
  return String(value);
}

export function dateOnly(value: unknown): string {
  if (value === null || value === undefined) return '';
  if (value instanceof Date) return value.toISOString().slice(0, 10);
  const s = String(value);
  return s.length >= 10 ? s.slice(0, 10) : s;
}

export function timeOnly(value: unknown): string {
  if (value === null || value === undefined) return '';
  const s = String(value);
  return s.slice(0, 8);
}
