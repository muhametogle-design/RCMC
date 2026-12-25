import type {
  CaseAssignment,
  CaseClosure,
  CaseReview,
  CaseTimelineEvent,
  JudgmentRevision,
  UserProfile,
  UserRole,
} from '@rcms/shared';
import { getPool } from '../db/postgres.js';
import { dateOnly, isoDate, timeOnly } from '../security/guards.js';

/* ------------------------------------------------------------------ *
 * Role allow-lists for the workflow modules. Authorisation always also
 * requires the existing RBAC permission — these lists only narrow it.
 * ------------------------------------------------------------------ */
export const REGISTRAR_REVIEW_ROLES: UserRole[] = ['court_clerk', 'court_admin', 'chief_justice'];
export const JUDGE_ASSIGNMENT_ROLES: UserRole[] = ['court_admin', 'chief_justice'];

export function canReviewRegistrations(user: UserProfile): boolean {
  return REGISTRAR_REVIEW_ROLES.includes(user.role);
}

export function canAssignJudges(user: UserProfile): boolean {
  return JUDGE_ASSIGNMENT_ROLES.includes(user.role);
}

/** Court tiers whose judgments may only be approved by the Chief Justice. */
const CHIEF_ONLY_APPROVAL_TIERS = new Set(['court_of_appeal', 'supreme_court_external']);

export function requiresChiefJusticeApproval(courtLevel: string): boolean {
  return CHIEF_ONLY_APPROVAL_TIERS.has(courtLevel);
}

export interface WorkflowActor {
  id: string;
  username: string;
  role: UserRole;
  full_name_so: string;
  full_name_en: string;
}

export function actorFrom(user: UserProfile): WorkflowActor {
  return {
    id: user.id,
    username: user.username,
    role: user.role,
    full_name_so: user.full_name_so,
    full_name_en: user.full_name_en,
  };
}

/** Append to the unified case workflow event log (used by the case timeline). */
export async function recordCaseEvent(opts: {
  caseId: string;
  eventType: string;
  actor: WorkflowActor | null;
  summarySo: string;
  summaryEn: string;
  details?: Record<string, unknown>;
  occurredAt?: string;
}): Promise<void> {
  const pool = getPool();
  await pool.query(
    `INSERT INTO case_workflow_events (case_id, event_type, event_at, actor_id, actor_name_so, actor_name_en, actor_role, summary_so, summary_en, details, is_demo_data)
     VALUES ($1,$2,COALESCE($3::timestamptz, NOW()),$4,$5,$6,$7,$8,$9,$10::jsonb,TRUE)`,
    [
      opts.caseId,
      opts.eventType,
      opts.occurredAt ?? null,
      opts.actor?.id ?? null,
      opts.actor?.full_name_so ?? null,
      opts.actor?.full_name_en ?? null,
      opts.actor?.role ?? null,
      opts.summarySo,
      opts.summaryEn,
      JSON.stringify(opts.details ?? {}),
    ]
  );
}

/* ---------------------------- Mappers ---------------------------- */

export function mapReview(row: Record<string, unknown>): CaseReview {
  return {
    id: String(row.id),
    case_id: String(row.case_id),
    decision: row.decision as CaseReview['decision'],
    reason: String(row.reason ?? ''),
    notes: (row.notes as string | null) ?? null,
    decided_by_id: String(row.decided_by_id),
    decided_by_name_so: (row.decided_by_name_so as string | null) ?? undefined,
    decided_by_name_en: (row.decided_by_name_en as string | null) ?? undefined,
    decided_by_role: (row.decided_by_role as UserRole | null) ?? undefined,
    decided_at: isoDate(row.decided_at),
    resulting_status: row.resulting_status as CaseReview['resulting_status'],
    is_demo_data: Boolean(row.is_demo_data),
  };
}

export function mapAssignment(row: Record<string, unknown>): CaseAssignment {
  return {
    id: String(row.id),
    case_id: String(row.case_id),
    judge_id: String(row.judge_id),
    judge_name_so: (row.judge_name_so as string | null) ?? undefined,
    judge_name_en: (row.judge_name_en as string | null) ?? undefined,
    assigned_by_id: String(row.assigned_by_id),
    assigned_by_name_so: (row.assigned_by_name_so as string | null) ?? undefined,
    assigned_by_name_en: (row.assigned_by_name_en as string | null) ?? undefined,
    assignment_type: row.assignment_type as CaseAssignment['assignment_type'],
    reason: (row.reason as string | null) ?? null,
    assigned_at: isoDate(row.assigned_at),
    ended_at: row.ended_at ? isoDate(row.ended_at) : null,
    is_demo_data: Boolean(row.is_demo_data),
  };
}

export function mapClosure(row: Record<string, unknown>): CaseClosure {
  return {
    id: String(row.id),
    case_id: String(row.case_id),
    closure_type: row.closure_type as CaseClosure['closure_type'],
    reason_so: String(row.reason_so),
    reason_en: String(row.reason_en),
    closed_by_id: String(row.closed_by_id),
    closed_by_name_so: (row.closed_by_name_so as string | null) ?? undefined,
    closed_by_name_en: (row.closed_by_name_en as string | null) ?? undefined,
    closed_at: isoDate(row.closed_at),
    is_demo_data: Boolean(row.is_demo_data),
  };
}

export function mapRevision(row: Record<string, unknown>): JudgmentRevision {
  return {
    id: String(row.id),
    judgment_id: String(row.judgment_id),
    revision_number: Number(row.revision_number),
    revised_by_id: String(row.revised_by_id),
    revised_by_name_so: (row.revised_by_name_so as string | null) ?? undefined,
    revised_by_name_en: (row.revised_by_name_en as string | null) ?? undefined,
    previous_status: row.previous_status as JudgmentRevision['previous_status'],
    new_status: row.new_status as JudgmentRevision['new_status'],
    notes: String(row.notes),
    revised_at: isoDate(row.revised_at),
    is_demo_data: Boolean(row.is_demo_data),
  };
}

/* ----------------------- SQL fragments ----------------------- */

export const REVIEW_SELECT = `
  SELECT r.*, u.full_name_so AS decided_by_name_so, u.full_name_en AS decided_by_name_en, u.role AS decided_by_role
  FROM case_reviews r JOIN users u ON u.id = r.decided_by_id
`;

export const ASSIGNMENT_SELECT = `
  SELECT a.*,
    j.full_name_so AS judge_name_so, j.full_name_en AS judge_name_en,
    ab.full_name_so AS assigned_by_name_so, ab.full_name_en AS assigned_by_name_en
  FROM case_assignments a
  JOIN users j ON j.id = a.judge_id
  JOIN users ab ON ab.id = a.assigned_by_id
`;

export const CLOSURE_SELECT = `
  SELECT c.*, u.full_name_so AS closed_by_name_so, u.full_name_en AS closed_by_name_en
  FROM case_closures c JOIN users u ON u.id = c.closed_by_id
`;

export const REVISION_SELECT = `
  SELECT rv.*, u.full_name_so AS revised_by_name_so, u.full_name_en AS revised_by_name_en
  FROM judgment_revisions rv JOIN users u ON u.id = rv.revised_by_id
`;

/* ----------------------- Case timeline ----------------------- */

interface TimelineDraft {
  id: string;
  kind: CaseTimelineEvent['kind'];
  occurred_at: string;
  title_so: string;
  title_en: string;
  actor_name_so?: string | null;
  actor_name_en?: string | null;
  actor_role?: string | null;
  details: Record<string, unknown>;
  link_module?: string;
}

/**
 * Chronological workflow timeline for a case, composed from the existing
 * domain tables (cases, hearings, judgments, appeals, documents, archives) and
 * the additive workflow event log. Confidential redaction happens in the route
 * before this data is returned.
 */
export async function buildCaseTimeline(caseId: string): Promise<CaseTimelineEvent[]> {
  const pool = getPool();
  const events: TimelineDraft[] = [];

  const kase = await pool.query('SELECT * FROM cases WHERE id = $1', [caseId]);
  if (kase.rows.length === 0) return [];
  const c = kase.rows[0];

  const filer = await pool.query('SELECT full_name_so, full_name_en, role FROM users WHERE id = $1', [c.filed_by_id]);
  events.push({
    id: `registration-${c.id}`,
    kind: 'registration',
    occurred_at: isoDate(c.created_at) || `${dateOnly(c.filing_date)}T00:00:00.000Z`,
    title_so: 'Kiiska waa la diiwaangeliyay',
    title_en: 'Case registered',
    actor_name_so: (filer.rows[0]?.full_name_so as string | null) ?? null,
    actor_name_en: (filer.rows[0]?.full_name_en as string | null) ?? null,
    actor_role: (filer.rows[0]?.role as string | null) ?? null,
    details: { case_number: c.case_number, filing_date: dateOnly(c.filing_date) },
    link_module: '/cases',
  });

  const reviews = await pool.query(`${REVIEW_SELECT} WHERE r.case_id = $1 ORDER BY r.decided_at ASC`, [caseId]);
  for (const row of reviews.rows) {
    events.push({
      id: `review-${row.id}`,
      kind: 'review',
      occurred_at: isoDate(row.decided_at),
      title_so: row.decision === 'accepted' ? 'Dib-u-eegis: la aqbalay' : 'Dib-u-eegis: la celiyay sixitaan',
      title_en: row.decision === 'accepted' ? 'Review: accepted' : 'Review: returned for correction',
      actor_name_so: row.decided_by_name_so as string,
      actor_name_en: row.decided_by_name_en as string,
      actor_role: row.decided_by_role as string,
      details: { decision: row.decision, reason: row.reason, resulting_status: row.resulting_status },
      link_module: '/review',
    });
  }

  const assignments = await pool.query(`${ASSIGNMENT_SELECT} WHERE a.case_id = $1 ORDER BY a.assigned_at ASC`, [caseId]);
  for (const row of assignments.rows) {
    events.push({
      id: `assignment-${row.id}`,
      kind: 'assignment',
      occurred_at: isoDate(row.assigned_at),
      title_so: row.assignment_type === 'reassignment' ? 'Garsoore dib loo xilsaaray' : 'Garsoore la xilsaaray',
      title_en: row.assignment_type === 'reassignment' ? 'Judge reassigned' : 'Judge assigned',
      actor_name_so: row.assigned_by_name_so as string,
      actor_name_en: row.assigned_by_name_en as string,
      actor_role: 'court_admin',
      details: {
        judge: row.judge_name_en,
        assignment_type: row.assignment_type,
        reason: row.reason,
      },
      link_module: '/assignments',
    });
  }

  const docs = await pool.query(
    `SELECT d.id, d.title_so, d.title_en, d.document_type, d.created_at, u.full_name_so, u.full_name_en
     FROM case_documents d JOIN users u ON u.id = d.uploaded_by_id WHERE d.case_id = $1 ORDER BY d.created_at ASC`,
    [caseId]
  );
  for (const row of docs.rows) {
    events.push({
      id: `document-${row.id}`,
      kind: 'document',
      occurred_at: isoDate(row.created_at),
      title_so: `Dukumenti la soo geliyay: ${row.title_so}`,
      title_en: `Document filed: ${row.title_en}`,
      actor_name_so: row.full_name_so as string,
      actor_name_en: row.full_name_en as string,
      details: { document_type: row.document_type },
      link_module: '/cases',
    });
  }

  const hearings = await pool.query(
    `SELECT h.*, j.full_name_so, j.full_name_en
     FROM hearings h JOIN users j ON j.id = h.presiding_judge_id WHERE h.case_id = $1 ORDER BY h.scheduled_date ASC, h.scheduled_time ASC`,
    [caseId]
  );
  for (const row of hearings.rows) {
    events.push({
      id: `hearing-${row.id}`,
      kind: 'hearing',
      occurred_at: isoDate(row.created_at),
      title_so: `Dhageysi la qorsheeyay (${row.hearing_code})`,
      title_en: `Hearing scheduled (${row.hearing_code})`,
      actor_name_so: row.full_name_so as string,
      actor_name_en: row.full_name_en as string,
      actor_role: 'judge',
      details: {
        hearing_code: row.hearing_code,
        date: dateOnly(row.scheduled_date),
        time: timeOnly(row.scheduled_time),
        courtroom: row.courtroom,
        hearing_type: row.hearing_type,
      },
      link_module: '/hearings',
    });
    if (['completed', 'adjourned', 'cancelled'].includes(String(row.status))) {
      events.push({
        id: `hearing-outcome-${row.id}`,
        kind: 'hearing_outcome',
        occurred_at: isoDate(row.updated_at),
        title_so: `Natiijada dhageysiga (${row.hearing_code}): ${row.status}`,
        title_en: `Hearing outcome (${row.hearing_code}): ${row.status}`,
        actor_name_so: row.full_name_so as string,
        actor_name_en: row.full_name_en as string,
        details: {
          status: row.status,
          adjournment_reason: row.adjournment_reason ?? null,
          outcome_notes: row.outcome_notes ?? null,
        },
        link_module: '/hearings',
      });
    }
  }

  const judgments = await pool.query(
    `SELECT j.*, u.full_name_so, u.full_name_en, a.full_name_so AS approver_so, a.full_name_en AS approver_en
     FROM judgments j
     JOIN users u ON u.id = j.recorded_by_id
     LEFT JOIN users a ON a.id = j.approved_by_id
     WHERE j.case_id = $1 ORDER BY j.created_at ASC`,
    [caseId]
  );
  for (const row of judgments.rows) {
    events.push({
      id: `judgment-${row.id}`,
      kind: 'judgment',
      occurred_at: isoDate(row.created_at),
      title_so: `Go'aan la diiwaangeliyay (${row.judgment_number})`,
      title_en: `Judgment recorded (${row.judgment_number})`,
      actor_name_so: row.full_name_so as string,
      actor_name_en: row.full_name_en as string,
      actor_role: 'judge',
      details: { judgment_number: row.judgment_number, status: row.status, judgment_type: row.judgment_type },
      link_module: '/judgments',
    });
    if (row.approved_at) {
      events.push({
        id: `judgment-approval-${row.id}`,
        kind: 'judgment_approval',
        occurred_at: isoDate(row.approved_at),
        title_so: `Go'aan la ansixiyay (${row.judgment_number})`,
        title_en: `Judgment approved (${row.judgment_number})`,
        actor_name_so: (row.approver_so as string | null) ?? null,
        actor_name_en: (row.approver_en as string | null) ?? null,
        actor_role: 'judge',
        details: { judgment_number: row.judgment_number, approved_at: isoDate(row.approved_at) },
        link_module: '/judgments',
      });
    }
  }

  const revisions = await pool.query(
    `${REVISION_SELECT} JOIN judgments j ON j.id = rv.judgment_id WHERE j.case_id = $1 ORDER BY rv.revised_at ASC`,
    [caseId]
  );
  for (const row of revisions.rows) {
    events.push({
      id: `revision-${row.id}`,
      kind: 'judgment_revision',
      occurred_at: isoDate(row.revised_at),
      title_so: `Sixitaan go'aan #${row.revision_number}`,
      title_en: `Judgment revision #${row.revision_number}`,
      actor_name_so: row.revised_by_name_so as string,
      actor_name_en: row.revised_by_name_en as string,
      details: { notes: row.notes, new_status: row.new_status },
      link_module: '/judgments',
    });
  }

  const appeals = await pool.query(
    `SELECT ap.*, u.full_name_so, u.full_name_en, oc.name_so AS court_so, oc.name_en AS court_en
     FROM appeals ap
     JOIN users u ON u.id = ap.filed_by_id
     JOIN courts oc ON oc.id = ap.appellate_court_id
     WHERE ap.original_case_id = $1 ORDER BY ap.created_at ASC`,
    [caseId]
  );
  for (const row of appeals.rows) {
    events.push({
      id: `appeal-${row.id}`,
      kind: 'appeal',
      occurred_at: isoDate(row.created_at),
      title_so: `Racfaan la diiwaangeliyay (${row.appeal_number})`,
      title_en: `Appeal filed (${row.appeal_number})`,
      actor_name_so: row.full_name_so as string,
      actor_name_en: row.full_name_en as string,
      details: { appeal_number: row.appeal_number, appellate_court: row.court_en, status: row.status },
      link_module: '/appeals',
    });
  }

  const transfers = await pool.query(
    `SELECT t.*, fc.name_so AS from_so, fc.name_en AS from_en, tc.name_so AS to_so, tc.name_en AS to_en,
            u.full_name_so, u.full_name_en
     FROM appeal_transfers t
     JOIN appeals ap ON ap.id = t.appeal_id
     JOIN courts fc ON fc.id = t.from_court_id
     JOIN courts tc ON tc.id = t.to_court_id
     JOIN users u ON u.id = t.transferred_by_id
     WHERE ap.original_case_id = $1 ORDER BY t.transferred_at ASC`,
    [caseId]
  );
  for (const row of transfers.rows) {
    events.push({
      id: `transfer-${row.id}`,
      kind: 'appeal_transfer',
      occurred_at: isoDate(row.transferred_at),
      title_so: `Racfaan loo gudbiyay ${row.to_so}`,
      title_en: `Appeal transferred to ${row.to_en}`,
      actor_name_so: row.full_name_so as string,
      actor_name_en: row.full_name_en as string,
      details: { from_court: row.from_en, to_court: row.to_en, reason: row.reason },
      link_module: '/appeals',
    });
  }

  const closures = await pool.query(`${CLOSURE_SELECT} WHERE c.case_id = $1 ORDER BY c.closed_at ASC`, [caseId]);
  for (const row of closures.rows) {
    events.push({
      id: `closure-${row.id}`,
      kind: 'closure',
      occurred_at: isoDate(row.closed_at),
      title_so: 'Kiiska waa la xidhay',
      title_en: 'Case closed',
      actor_name_so: row.closed_by_name_so as string,
      actor_name_en: row.closed_by_name_en as string,
      actor_role: 'judge',
      details: { closure_type: row.closure_type, reason_so: row.reason_so, reason_en: row.reason_en },
      link_module: '/cases',
    });
  }

  const archives = await pool.query(
    `SELECT a.id, a.archive_code, a.archived_at, a.confidentiality_level
     FROM digital_archives a WHERE a.original_case_id = $1 ORDER BY a.archived_at ASC`,
    [caseId]
  );
  for (const row of archives.rows) {
    events.push({
      id: `archive-${row.id}`,
      kind: 'archive',
      occurred_at: isoDate(row.archived_at),
      title_so: `Kiiska waa la kaydiyay (${row.archive_code})`,
      title_en: `Case archived (${row.archive_code})`,
      details: { archive_code: row.archive_code, confidentiality: row.confidentiality_level },
      link_module: '/archives',
    });
  }

  const workflow = await pool.query(
    `SELECT * FROM case_workflow_events WHERE case_id = $1 ORDER BY event_at ASC`,
    [caseId]
  );
  const known = new Set(events.map((e) => e.id));
  for (const row of workflow.rows) {
    if (known.has(`workflow-${row.id}`)) continue;
    events.push({
      id: `workflow-${row.id}`,
      kind: (row.event_type as CaseTimelineEvent['kind']) ?? 'workflow',
      occurred_at: isoDate(row.event_at),
      title_so: String(row.summary_so),
      title_en: String(row.summary_en),
      actor_name_so: (row.actor_name_so as string | null) ?? null,
      actor_name_en: (row.actor_name_en as string | null) ?? null,
      actor_role: (row.actor_role as string | null) ?? null,
      details: (row.details as Record<string, unknown>) ?? {},
    });
  }

  return events
    .filter((e) => Boolean(e.occurred_at))
    .sort((a, b) => new Date(a.occurred_at).getTime() - new Date(b.occurred_at).getTime())
    .map((e) => ({
      id: e.id,
      kind: e.kind,
      occurred_at: e.occurred_at,
      title_so: e.title_so,
      title_en: e.title_en,
      actor_name_so: e.actor_name_so ?? null,
      actor_name_en: e.actor_name_en ?? null,
      actor_role: e.actor_role ?? null,
      details: e.details,
      link_module: e.link_module,
    }));
}
