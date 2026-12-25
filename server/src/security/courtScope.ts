import type { UserProfile } from '@rcms/shared';

/**
 * Court-level authority model.
 *
 * Case records are administered by the court that owns them:
 *  - Chief Justice: region-wide authority (judicial head of the Sool Region).
 *  - System Administrator: no case-mutation permissions (separation of duties); region-wide
 *    oversight is limited to what its RBAC permissions already allow.
 *  - Records Officer: region-wide *read* role for archives; it holds no case/documents document
 *    mutation permissions except archive scans.
 *  - Court Clerk / Court Administrator: own court only.
 *  - Judge: own court, plus any case where they are the assigned/presiding judge.
 *
 * Confidentiality is a separate, orthogonal control (see security/guards.ts) and is always
 * applied on top of these checks.
 */
export interface CaseCourtContext {
  court_id: string;
  assigned_judge_id?: string | null;
}

export function isSameCourt(user: UserProfile, kase: CaseCourtContext): boolean {
  return Boolean(user.court_id) && String(kase.court_id) === String(user.court_id);
}

/**
 * Region-wide read oversight. The Chief Justice governs the region, the System Administrator
 * operates the platform (no judicial powers), and the Records Officer is the regional custodian
 * of closed/archived files. Every other role is read-scoped to its own court, plus cases where
 * it is the assigned judge or holds an explicit per-case authorization grant.
 */
export function hasRegionWideReadAccess(user: UserProfile): boolean {
  return ['chief_justice', 'system_admin', 'records_officer'].includes(user.role);
}

export interface CaseReadContext extends CaseCourtContext {
  id?: string;
}

export function canReadCaseRecord(user: UserProfile, kase: CaseReadContext, grantIds?: Set<string>): boolean {
  if (hasRegionWideReadAccess(user)) return true;
  if (isSameCourt(user, kase)) return true;
  if (user.role === 'judge' && kase.assigned_judge_id && String(kase.assigned_judge_id) === user.id) return true;
  if (grantIds && kase.id && grantIds.has(String(kase.id))) return true;
  return false;
}

/** Region-wide authority for case mutations. */
export function hasRegionWideCaseAuthority(user: UserProfile): boolean {
  return user.role === 'chief_justice';
}

/** Authority to edit/annotate an existing case record (registrar intake, admin, assigned judge). */
export function canMutateCase(user: UserProfile, kase: CaseCourtContext): boolean {
  if (hasRegionWideCaseAuthority(user)) return true;
  if (user.role === 'judge' && kase.assigned_judge_id && String(kase.assigned_judge_id) === user.id) return true;
  if (user.role === 'judge' || user.role === 'court_admin' || user.role === 'court_clerk') {
    return isSameCourt(user, kase);
  }
  return false;
}

/** Registrar review (accept / return) is limited to the court that owns the registration. */
export function canReviewInCourt(user: UserProfile, kase: CaseCourtContext): boolean {
  if (hasRegionWideCaseAuthority(user)) return true;
  return ['court_clerk', 'court_admin'].includes(user.role) && isSameCourt(user, kase);
}

/** Assignment/reassignment: the court's own administrator (or the Chief Justice). */
export function canAssignInCourt(user: UserProfile, kase: CaseCourtContext): boolean {
  if (hasRegionWideCaseAuthority(user)) return true;
  return user.role === 'court_admin' && isSameCourt(user, kase);
}

/**
 * Judicial closure: the assigned judge, the Chief Justice, or a judge of the owning court when
 * no judge has been assigned yet. A judge can never close another court's unassigned case.
 */
export function canCloseCase(user: UserProfile, kase: CaseCourtContext): boolean {
  if (user.role === 'chief_justice') return true;
  if (user.role !== 'judge') return false;
  if (kase.assigned_judge_id) return String(kase.assigned_judge_id) === user.id;
  return isSameCourt(user, kase);
}

/** Registration is filed into the officer's own court (Chief Justice may file anywhere). */
export function canRegisterInCourt(user: UserProfile, courtId: string): boolean {
  if (hasRegionWideCaseAuthority(user)) return true;
  return Boolean(user.court_id) && String(user.court_id) === String(courtId);
}

/**
 * User administration authority.
 *
 * Prevents privilege escalation through account creation/editing:
 *  - System Administrator accounts: only an existing System Administrator.
 *  - Chief Justice / Judge accounts: only the System Administrator or Chief Justice.
 *  - Court Administrator: may only manage clerical/records/administrator accounts inside
 *    their own court, and may never move a user to another court.
 */
export const SYSTEM_PRIVILEGED_ROLES = ['chief_justice', 'judge', 'system_admin'] as const;

export function canCreateUserWithRole(actor: UserProfile, role: string, courtId: string | null): boolean {
  if (role === 'system_admin') return actor.role === 'system_admin';
  if (role === 'chief_justice' || role === 'judge') {
    return actor.role === 'system_admin' || actor.role === 'chief_justice';
  }
  if (actor.role === 'system_admin' || actor.role === 'chief_justice') return true;
  if (actor.role === 'court_admin') {
    return Boolean(actor.court_id) && Boolean(courtId) && String(actor.court_id) === String(courtId);
  }
  return false;
}

export interface UserAdminTarget {
  id: string;
  role: string;
  court_id: string | null;
}

export function canModifyUser(actor: UserProfile, target: UserAdminTarget): boolean {
  if (target.role === 'system_admin') return actor.role === 'system_admin';
  if (target.role === 'chief_justice' || target.role === 'judge') {
    return actor.role === 'system_admin' || actor.role === 'chief_justice';
  }
  if (actor.role === 'system_admin' || actor.role === 'chief_justice') return true;
  if (actor.role === 'court_admin') {
    return Boolean(actor.court_id) && Boolean(target.court_id) && String(actor.court_id) === String(target.court_id);
  }
  return false;
}

export interface AppealCourtContext {
  appellate_court_id: string;
  assigned_judge_id?: string | null;
}

/** Appellate adjudication belongs to the court currently seized of the appeal (or its assigned judge). */
export function canAdjudicateAppeal(user: UserProfile, appeal: AppealCourtContext): boolean {
  if (user.role === 'chief_justice') return true;
  if (user.role !== 'judge') return false;
  if (appeal.assigned_judge_id && String(appeal.assigned_judge_id) === user.id) return true;
  return Boolean(user.court_id) && String(user.court_id) === String(appeal.appellate_court_id);
}

/** Only region-wide administrators may move an account between courts. */
export function canMoveUserToCourt(actor: UserProfile, courtId: string | null): boolean {
  if (courtId === null) return actor.role === 'system_admin' || actor.role === 'chief_justice';
  if (actor.role === 'system_admin' || actor.role === 'chief_justice') return true;
  return false;
}
