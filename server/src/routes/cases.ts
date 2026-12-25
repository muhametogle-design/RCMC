import { Router, type Request, type Response, type NextFunction } from 'express';
import { z } from 'zod';
import { hasPermission, isJudicialOfficerRole, ROLE_DEFINITIONS } from '@rcms/shared';
import { requireAuth, requirePermission, denyAndAudit } from '../middleware/auth.js';
import {
  canRegisterInCourt,
  canReviewInCourt,
  canAssignInCourt,
  canCloseCase,
  canMutateCase,
  canReadCaseRecord,
  hasRegionWideReadAccess,
} from '../security/courtScope.js';
import { getPool } from '../db/postgres.js';
import { recordAuditEvent } from '../security/audit.js';
import { dateOnly, getActiveGrantCaseIds, isConfidentialHidden, isPrivilegedForCase, redactCaseIfNeeded } from '../security/guards.js';
import { mapDocument } from './documents.js';
import {
  ASSIGNMENT_SELECT,
  CLOSURE_SELECT,
  REVIEW_SELECT,
  actorFrom,
  buildCaseTimeline,
  canAssignJudges,
  canReviewRegistrations,
  mapAssignment,
  mapClosure,
  mapReview,
  recordCaseEvent,
} from '../services/caseWorkflow.js';
import { HEARING_SELECT, mapHearing } from './hearings.js';
import { JUDGMENT_SELECT, mapJudgment } from './judgments.js';
import { APPEAL_SELECT, ctxFromAppealRow, mapAppeal } from './appeals.js';

export const casesRouter = Router();
casesRouter.use(requireAuth);

const CASE_SELECT = `
  SELECT cs.*,
    c.name_so AS court_name_so, c.name_en AS court_name_en, c.code AS court_code,
    j.full_name_so AS assigned_judge_name_so, j.full_name_en AS assigned_judge_name_en, j.role AS assigned_judge_role
  FROM cases cs
  JOIN courts c ON c.id = cs.court_id
  LEFT JOIN users j ON j.id = cs.assigned_judge_id
`;

function mapCase(row: Record<string, unknown>) {
  return {
    id: String(row.id),
    case_number: String(row.case_number),
    title_so: String(row.title_so),
    title_en: String(row.title_en),
    case_type: row.case_type,
    court_id: String(row.court_id),
    court_name_so: (row.court_name_so as string | null) ?? undefined,
    court_name_en: (row.court_name_en as string | null) ?? undefined,
    court_code: (row.court_code as string | null) ?? undefined,
    assigned_judge_id: row.assigned_judge_id ? String(row.assigned_judge_id) : null,
    assigned_judge_name_so: (row.assigned_judge_name_so as string | null) ?? null,
    assigned_judge_name_en: (row.assigned_judge_name_en as string | null) ?? null,
    filed_by_id: String(row.filed_by_id),
    plaintiff_or_claimant_demo: String(row.plaintiff_or_claimant_demo),
    defendant_or_respondent_demo: String(row.defendant_or_respondent_demo),
    confidentiality_level: row.confidentiality_level,
    status: row.status,
    filing_date: dateOnly(row.filing_date),
    summary_so: String(row.summary_so),
    summary_en: String(row.summary_en),
    legal_notes: (row.legal_notes as string | null) ?? null,
    is_demo_data: Boolean(row.is_demo_data),
    created_at: row.created_at ? new Date(row.created_at as string).toISOString() : '',
    updated_at: row.updated_at ? new Date(row.updated_at as string).toISOString() : '',
  };
}

async function loadVisibleCase(req: Request, res: Response, caseId: string) {
  const pool = getPool();
  const resDb = await pool.query(`${CASE_SELECT} WHERE cs.id = $1`, [caseId]);
  if (resDb.rows.length === 0) {
    res.status(404).json({ error: 'NOT_FOUND', message: 'Case not found.' });
    return null;
  }
  const row = resDb.rows[0];
  const grants = await getActiveGrantCaseIds(req.user!.id);
  if (isConfidentialHidden(req.user!, row, grants)) {
    await denyAndAudit(req, res, {
      action: 'CONFIDENTIAL_CASE_ACCESS_DENIED',
      entityType: 'case',
      entityId: String(row.id),
      reason: 'This confidential case is sealed. Access is limited to the Chief Justice, the assigned Judge, or officers with explicit case authorization.',
      details: { caseNumber: row.case_number },
    });
    return null;
  }
  if (!canReadCaseRecord(req.user!, row, grants)) {
    await denyAndAudit(req, res, {
      action: 'CASE_READ_DENIED',
      entityType: 'case',
      entityId: String(row.id),
      reason: 'Case records are isolated to the court that owns them. Access requires an explicit case authorization, the assigned judge, or regional oversight authority.',
      details: { caseNumber: row.case_number, actorCourt: req.user!.court_id, caseCourt: row.court_id, actorRole: req.user!.role },
    });
    return null;
  }
  return { row, grants };
}

const createCaseSchema = z.object({
  title_so: z.string().min(3).max(400),
  title_en: z.string().min(3).max(400),
  case_type: z.enum(['civil', 'criminal', 'family', 'land_property', 'commercial', 'administrative', 'personal_status']),
  court_id: z.string().uuid(),
  assigned_judge_id: z.string().uuid().nullable().optional(),
  plaintiff_or_claimant_demo: z.string().min(2).max(300),
  defendant_or_respondent_demo: z.string().min(2).max(300),
  confidentiality_level: z.enum(['public_record', 'restricted', 'confidential']),
  status: z.enum(['registered', 'active', 'scheduled', 'under_judgment', 'closed', 'appealed', 'archived']).optional(),
  filing_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  summary_so: z.string().min(3).max(4000),
  summary_en: z.string().min(3).max(4000),
  legal_notes: z.string().max(4000).nullable().optional(),
});

casesRouter.get('/', requirePermission('cases:view'), async (req: Request, res: Response, next: NextFunction) => {
  try {
    const pool = getPool();
    const grants = await getActiveGrantCaseIds(req.user!.id);
    const params: unknown[] = [];
    const clauses: string[] = [];
    const add = (clause: string, value: unknown) => {
      params.push(value);
      clauses.push(clause.replace('$?', `$${params.length}`));
    };
    // Court-level read isolation: own court, assigned cases and explicit grants only.
    if (!hasRegionWideReadAccess(req.user!)) {
      params.push(req.user!.court_id);
      const courtParam = `$${params.length}`;
      params.push(req.user!.id);
      const judgeParam = `$${params.length}`;
      params.push(req.user!.id);
      const grantParam = `$${params.length}`;
      clauses.push(
        `(cs.court_id = ${courtParam} OR cs.assigned_judge_id = ${judgeParam} OR EXISTS (
           SELECT 1 FROM case_confidential_access g
           WHERE g.case_id = cs.id AND g.user_id = ${grantParam} AND g.revoked_at IS NULL))`
      );
    }
    if (typeof req.query.court_id === 'string' && req.query.court_id) add('cs.court_id = $?', req.query.court_id);
    if (typeof req.query.status === 'string' && req.query.status && req.query.status !== 'all') add('cs.status = $?', req.query.status);
    if (typeof req.query.case_type === 'string' && req.query.case_type && req.query.case_type !== 'all') add('cs.case_type = $?', req.query.case_type);
    if (typeof req.query.confidentiality === 'string' && req.query.confidentiality && req.query.confidentiality !== 'all') add('cs.confidentiality_level = $?', req.query.confidentiality);
    if (typeof req.query.q === 'string' && req.query.q.trim()) {
      params.push(`%${req.query.q.trim()}%`);
      clauses.push(`(cs.case_number ILIKE $${params.length} OR cs.title_so ILIKE $${params.length} OR cs.title_en ILIKE $${params.length} OR cs.plaintiff_or_claimant_demo ILIKE $${params.length} OR cs.defendant_or_respondent_demo ILIKE $${params.length})`);
    }
    const where = clauses.length ? `WHERE ${clauses.join(' AND ')}` : '';
    const limit = Math.min(Math.max(parseInt(String(req.query.limit ?? '100'), 10) || 100, 1), 200);
    const offset = Math.max(parseInt(String(req.query.offset ?? '0'), 10) || 0, 0);
    const resDb = await pool.query(`${CASE_SELECT} ${where} ORDER BY cs.filing_date DESC, cs.case_number DESC LIMIT $${params.length + 1} OFFSET $${params.length + 2}`, [
      ...params,
      limit,
      offset,
    ]);
    const totalRes = await pool.query(`SELECT COUNT(*)::int AS count FROM cases cs ${where}`, params);
    const allCtx = await pool.query('SELECT id, confidentiality_level, assigned_judge_id, filed_by_id FROM cases');
    const hiddenCount = allCtx.rows.filter((r: Record<string, unknown>) => isConfidentialHidden(req.user!, r as never, grants)).length;
    const cases = resDb.rows
      .filter((r: Record<string, unknown>) => !isConfidentialHidden(req.user!, r as never, grants))
      .map((r: Record<string, unknown>) => redactCaseIfNeeded(req.user!, mapCase(r) as unknown as Record<string, unknown>, grants));
    res.json({ cases, total: Number(totalRes.rows[0].count), hiddenConfidentialCount: hiddenCount });
  } catch (err) {
    next(err);
  }
});


/* ================================================================== *
 * MODULE 1 — REGISTRAR REVIEW
 * ================================================================== */

const REVIEW_QUEUE_SQL = `
  SELECT cs.*,
    c.name_so AS court_name_so, c.name_en AS court_name_en, c.code AS court_code,
    j.full_name_so AS assigned_judge_name_so, j.full_name_en AS assigned_judge_name_en,
    f.full_name_so AS submitted_by_name_so, f.full_name_en AS submitted_by_name_en, f.role AS submitted_by_role,
    lr.id AS review_id, lr.decision AS review_decision, lr.reason AS review_reason, lr.notes AS review_notes,
    lr.decided_at AS review_decided_at, lr.resulting_status AS review_resulting_status,
    lr.decided_by_id AS review_decided_by_id,
    ru.full_name_so AS review_decided_by_name_so, ru.full_name_en AS review_decided_by_name_en,
    ru.role AS review_decided_by_role,
    (SELECT COUNT(*)::int FROM case_reviews r2 WHERE r2.case_id = cs.id) AS review_count,
    (SELECT COUNT(*)::int FROM case_documents d WHERE d.case_id = cs.id) AS documents_count
  FROM cases cs
  JOIN courts c ON c.id = cs.court_id
  LEFT JOIN users j ON j.id = cs.assigned_judge_id
  JOIN users f ON f.id = cs.filed_by_id
  LEFT JOIN LATERAL (
    SELECT r.* FROM case_reviews r WHERE r.case_id = cs.id ORDER BY r.decided_at DESC LIMIT 1
  ) lr ON TRUE
  LEFT JOIN users ru ON ru.id = lr.decided_by_id
`;

function latestReviewFromRow(row: Record<string, unknown>) {
  if (!row.review_id) return null;
  return mapReview({
    id: row.review_id,
    case_id: row.id,
    decision: row.review_decision,
    reason: row.review_reason,
    notes: row.review_notes,
    decided_by_id: row.review_decided_by_id,
    decided_by_name_so: row.review_decided_by_name_so,
    decided_by_name_en: row.review_decided_by_name_en,
    decided_by_role: row.review_decided_by_role,
    decided_at: row.review_decided_at,
    resulting_status: row.review_resulting_status,
    is_demo_data: row.is_demo_data,
  });
}

/** GET /cases/review-queue — submitted cases awaiting registrar review. */
casesRouter.get('/review-queue', requirePermission('cases:update'), async (req: Request, res: Response, next: NextFunction) => {
  try {
    if (!canReviewRegistrations(req.user!)) {
      await denyAndAudit(req, res, {
        action: 'REGISTRAR_REVIEW_QUEUE_DENIED',
        entityType: 'case',
        entityId: null,
        reason: 'The registrar review queue is restricted to Court Clerks/Registrars, Court Administrators and the Chief Justice.',
      });
      return;
    }
    const pool = getPool();
    const grants = await getActiveGrantCaseIds(req.user!.id);
    const resDb = await pool.query(`${REVIEW_QUEUE_SQL} WHERE cs.status = 'registered' ORDER BY cs.filing_date ASC, cs.case_number ASC LIMIT 200`);
    const items = resDb.rows
      .filter((row: Record<string, unknown>) => !isConfidentialHidden(req.user!, row as never, grants))
      .map((row: Record<string, unknown>) => {
        const latest = latestReviewFromRow(row);
        return {
          case: redactCaseIfNeeded(req.user!, mapCase(row) as unknown as Record<string, unknown>, grants),
          latest_review: latest,
          review_count: Number(row.review_count ?? 0),
          submitted_by_name_so: (row.submitted_by_name_so as string | null) ?? null,
          submitted_by_name_en: (row.submitted_by_name_en as string | null) ?? null,
          submitted_by_role: (row.submitted_by_role as string | null) ?? null,
          documents_count: Number(row.documents_count ?? 0),
        };
      });
    res.json({
      items,
      pendingCount: items.filter((i) => !i.latest_review).length,
      returnedCount: items.filter((i) => i.latest_review?.decision === 'returned_for_correction').length,
    });
  } catch (err) {
    next(err);
  }
});

const reviewDecisionSchema = z.object({
  decision: z.enum(['accepted', 'returned_for_correction']),
  reason: z.string().max(2000).optional(),
  notes: z.string().max(2000).optional(),
});

/** POST /cases/:id/review — accept a submitted case or return it for correction. */
casesRouter.post('/:id/review', requirePermission('cases:update'), async (req: Request, res: Response, next: NextFunction) => {
  try {
    if (!canReviewRegistrations(req.user!)) {
      await denyAndAudit(req, res, {
        action: 'CASE_REVIEW_DENIED',
        entityType: 'case',
        entityId: req.params.id,
        reason: 'Only a Court Clerk/Registrar, Court Administrator or the Chief Justice may review submitted registrations.',
      });
      return;
    }
    const loaded = await loadVisibleCase(req, res, req.params.id);
    if (!loaded) return;
    const { row } = loaded;
    if (!canReviewInCourt(req.user!, row)) {
      await denyAndAudit(req, res, {
        action: 'CASE_REVIEW_DENIED',
        entityType: 'case',
        entityId: String(row.id),
        reason: 'Registrar review is limited to the court that owns the registration (or the Chief Justice).',
        details: { caseNumber: row.case_number, actorCourt: req.user!.court_id, caseCourt: row.court_id },
      });
      return;
    }
    if (String(row.status) !== 'registered') {
      res.status(409).json({
        error: 'ALREADY_REVIEWED',
        message: 'This case has already been accepted and is no longer awaiting registrar review.',
      });
      return;
    }
    const parsed = reviewDecisionSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({ error: 'VALIDATION_ERROR', message: 'Invalid review decision.', details: parsed.error.issues });
      return;
    }
    const decision = parsed.data.decision;
    const reason = (parsed.data.reason ?? '').trim();
    if (decision === 'returned_for_correction' && reason.length < 10) {
      res.status(400).json({
        error: 'REASON_REQUIRED',
        message: 'Returning a case for correction requires a written reason of at least 10 characters.',
      });
      return;
    }
    const pool = getPool();
    const resultingStatus = decision === 'accepted' ? 'active' : 'registered';
    if (decision === 'accepted') {
      await pool.query(`UPDATE cases SET status = 'active', updated_at = NOW() WHERE id = $1`, [row.id]);
    }
    const inserted = await pool.query(
      `INSERT INTO case_reviews (case_id, decision, reason, notes, decided_by_id, resulting_status, is_demo_data)
       VALUES ($1,$2,$3,$4,$5,$6,TRUE) RETURNING id`,
      [row.id, decision, reason, parsed.data.notes?.trim() || null, req.user!.id, resultingStatus]
    );
    const reviewRes = await pool.query(`${REVIEW_SELECT} WHERE r.id = $1`, [inserted.rows[0].id]);
    const review = mapReview(reviewRes.rows[0]);

    await recordCaseEvent({
      caseId: String(row.id),
      eventType: 'review',
      actor: actorFrom(req.user!),
      summarySo: decision === 'accepted' ? 'Dib-u-eegista diiwaanka: kiiska waa la aqbalay' : 'Dib-u-eegista diiwaanka: kiiska waa loo celiyay sixitaan',
      summaryEn: decision === 'accepted' ? 'Registrar review: case accepted' : 'Registrar review: returned for correction',
      details: { decision, reason, resulting_status: resultingStatus },
    });
    await recordAuditEvent({
      actorId: req.user!.id,
      actorUsername: req.user!.username,
      actorRole: req.user!.role,
      action: decision === 'accepted' ? 'CASE_REVIEW_ACCEPTED' : 'CASE_REVIEW_RETURNED',
      entityType: 'case',
      entityId: String(row.id),
      outcome: 'SUCCESS',
      details: { caseNumber: row.case_number, decision, reason, resultingStatus },
      req,
    });
    const fetched = await pool.query(`${CASE_SELECT} WHERE cs.id = $1`, [row.id]);
    res.status(201).json({ review, case: mapCase(fetched.rows[0]) });
  } catch (err) {
    next(err);
  }
});

/** GET /cases/:id/reviews — full registrar review history. */
casesRouter.get('/:id/reviews', requirePermission('cases:view'), async (req: Request, res: Response, next: NextFunction) => {
  try {
    const loaded = await loadVisibleCase(req, res, req.params.id);
    if (!loaded) return;
    const pool = getPool();
    const resDb = await pool.query(`${REVIEW_SELECT} WHERE r.case_id = $1 ORDER BY r.decided_at DESC`, [req.params.id]);
    res.json({ reviews: resDb.rows.map(mapReview) });
  } catch (err) {
    next(err);
  }
});

/* ================================================================== *
 * MODULE 2 — JUDICIAL ASSIGNMENT
 * ================================================================== */

const ASSIGNMENT_QUEUE_SQL = `
  SELECT cs.*,
    c.name_so AS court_name_so, c.name_en AS court_name_en, c.code AS court_code,
    j.full_name_so AS assigned_judge_name_so, j.full_name_en AS assigned_judge_name_en,
    (SELECT MAX(r.decided_at) FROM case_reviews r WHERE r.case_id = cs.id AND r.decision = 'accepted') AS accepted_at,
    (SELECT COUNT(*)::int FROM case_assignments a WHERE a.case_id = cs.id) AS assignment_count
  FROM cases cs
  JOIN courts c ON c.id = cs.court_id
  LEFT JOIN users j ON j.id = cs.assigned_judge_id
`;

/** GET /cases/assignment-queue — accepted cases awaiting assignment (+ eligible judges). */
casesRouter.get('/assignment-queue', requirePermission('cases:update'), async (req: Request, res: Response, next: NextFunction) => {
  try {
    if (!canAssignJudges(req.user!)) {
      await denyAndAudit(req, res, {
        action: 'ASSIGNMENT_QUEUE_DENIED',
        entityType: 'case',
        entityId: null,
        reason: 'Judicial assignment is restricted to Court Administrators and the Chief Justice.',
      });
      return;
    }
    const scope = req.query.scope === 'all' ? 'all' : 'pending';
    const pool = getPool();
    const grants = await getActiveGrantCaseIds(req.user!.id);
    const pendingClause = scope === 'pending' ? 'AND cs.assigned_judge_id IS NULL' : '';
    const resDb = await pool.query(
      `${ASSIGNMENT_QUEUE_SQL}
       WHERE cs.status IN ('active','scheduled','under_judgment') ${pendingClause}
       ORDER BY cs.filing_date ASC, cs.case_number ASC LIMIT 300`
    );
    const items = resDb.rows
      .filter((row: Record<string, unknown>) => !isConfidentialHidden(req.user!, row as never, grants))
      .map((row: Record<string, unknown>) => ({
        case: redactCaseIfNeeded(req.user!, mapCase(row) as unknown as Record<string, unknown>, grants),
        accepted_at: row.accepted_at ? new Date(row.accepted_at as string).toISOString() : null,
        assignment_count: Number(row.assignment_count ?? 0),
      }));
    const judgesRes = await pool.query(
      `SELECT u.id, u.username, u.email, u.full_name_so, u.full_name_en, u.role, u.court_id,
              u.confidential_clearance, u.status, u.last_login_at, u.is_demo_data,
              c.name_so AS court_name_so, c.name_en AS court_name_en, c.code AS court_code
       FROM users u LEFT JOIN courts c ON c.id = u.court_id
       WHERE u.role IN ('judge','chief_justice') AND u.status = 'active'
       ORDER BY u.full_name_en ASC`
    );
    res.json({
      items,
      scope,
      judges: judgesRes.rows.map((row: Record<string, unknown>) => ({
        id: String(row.id),
        username: String(row.username),
        email: String(row.email),
        full_name_so: String(row.full_name_so),
        full_name_en: String(row.full_name_en),
        role: row.role,
        court_id: row.court_id ? String(row.court_id) : null,
        court_name_so: (row.court_name_so as string | null) ?? null,
        court_name_en: (row.court_name_en as string | null) ?? null,
        court_code: (row.court_code as string | null) ?? null,
        confidential_clearance: Boolean(row.confidential_clearance),
        status: row.status,
        last_login_at: row.last_login_at ? new Date(row.last_login_at as string).toISOString() : null,
        is_demo_data: Boolean(row.is_demo_data),
      })),
    });
  } catch (err) {
    next(err);
  }
});

const assignSchema = z.object({
  judge_id: z.string().uuid(),
  reason: z.string().max(2000).optional(),
});

/** POST /cases/:id/assign — assign or reassign the presiding judge. */
casesRouter.post('/:id/assign', requirePermission('cases:update'), async (req: Request, res: Response, next: NextFunction) => {
  try {
    if (!canAssignJudges(req.user!)) {
      await denyAndAudit(req, res, {
        action: 'CASE_ASSIGN_DENIED',
        entityType: 'case',
        entityId: req.params.id,
        reason: 'Only a Court Administrator or the Chief Justice may assign or reassign judicial officers.',
      });
      return;
    }
    const loaded = await loadVisibleCase(req, res, req.params.id);
    if (!loaded) return;
    const { row } = loaded;
    if (!canAssignInCourt(req.user!, row)) {
      await denyAndAudit(req, res, {
        action: 'CASE_ASSIGN_DENIED',
        entityType: 'case',
        entityId: String(row.id),
        reason: 'Judicial assignment is limited to the administrator of the case\'s own court (or the Chief Justice).',
        details: { caseNumber: row.case_number, actorCourt: req.user!.court_id, caseCourt: row.court_id },
      });
      return;
    }
    if (['registered', 'closed', 'archived'].includes(String(row.status))) {
      res.status(409).json({
        error: 'NOT_ASSIGNABLE',
        message: 'Only accepted cases that are still in progress can be assigned a judge.',
      });
      return;
    }
    const parsed = assignSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({ error: 'VALIDATION_ERROR', message: 'A valid judge_id is required.', details: parsed.error.issues });
      return;
    }
    const pool = getPool();
    const judgeRes = await pool.query(
      `SELECT u.id, u.role, u.status, u.court_id, u.full_name_en, c.code AS court_code
       FROM users u LEFT JOIN courts c ON c.id = u.court_id WHERE u.id = $1`,
      [parsed.data.judge_id]
    );
    if (judgeRes.rows.length === 0) {
      res.status(400).json({ error: 'VALIDATION_ERROR', message: 'Selected user does not exist.' });
      return;
    }
    const judge = judgeRes.rows[0];
    if (!['judge', 'chief_justice'].includes(String(judge.role))) {
      res.status(400).json({ error: 'JUDGE_NOT_ELIGIBLE', message: 'The selected user is not an authorized judicial officer.' });
      return;
    }
    if (String(judge.status) !== 'active') {
      res.status(400).json({ error: 'JUDGE_NOT_ELIGIBLE', message: 'The selected judicial officer account is not active.' });
      return;
    }
    if (!judge.court_id || String(judge.court_id) !== String(row.court_id)) {
      res.status(400).json({
        error: 'JUDGE_COURT_MISMATCH',
        message: 'Judges may only be assigned to cases of their own court. The selected judge belongs to a different court.',
      });
      return;
    }
    const isReassignment = Boolean(row.assigned_judge_id);
    if (isReassignment && String(row.assigned_judge_id) === parsed.data.judge_id) {
      res.status(409).json({ error: 'ALREADY_ASSIGNED', message: 'This judge is already assigned to the case.' });
      return;
    }
    const reason = (parsed.data.reason ?? '').trim();
    if (isReassignment && reason.length < 10) {
      res.status(400).json({
        error: 'REASON_REQUIRED',
        message: 'Reassigning a case requires a written reason of at least 10 characters.',
      });
      return;
    }
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      await client.query(
        `UPDATE case_assignments SET ended_at = NOW() WHERE case_id = $1 AND ended_at IS NULL`,
        [row.id]
      );
      const inserted = await client.query(
        `INSERT INTO case_assignments (case_id, judge_id, assigned_by_id, assignment_type, reason, is_demo_data)
         VALUES ($1,$2,$3,$4,$5,TRUE) RETURNING id`,
        [row.id, parsed.data.judge_id, req.user!.id, isReassignment ? 'reassignment' : 'initial_assignment', reason || null]
      );
      await client.query('UPDATE cases SET assigned_judge_id = $1, updated_at = NOW() WHERE id = $2', [
        parsed.data.judge_id,
        row.id,
      ]);
      await client.query('COMMIT');
      const assignmentRes = await pool.query(`${ASSIGNMENT_SELECT} WHERE a.id = $1`, [inserted.rows[0].id]);
      const assignment = mapAssignment(assignmentRes.rows[0]);
      await recordCaseEvent({
        caseId: String(row.id),
        eventType: 'assignment',
        actor: actorFrom(req.user!),
        summarySo: isReassignment ? 'Kiiska waxaa dib loo xilsaaray garsoore' : 'Kiiska waxaa loo xilsaaray garsoore',
        summaryEn: isReassignment ? 'Case judge reassigned' : 'Case judge assigned',
        details: { judge: judge.full_name_en, assignment_type: assignment.assignment_type, reason: reason || null },
      });
      await recordAuditEvent({
        actorId: req.user!.id,
        actorUsername: req.user!.username,
        actorRole: req.user!.role,
        action: isReassignment ? 'CASE_JUDGE_REASSIGNED' : 'CASE_JUDGE_ASSIGNED',
        entityType: 'case',
        entityId: String(row.id),
        outcome: 'SUCCESS',
        details: { caseNumber: row.case_number, judgeId: parsed.data.judge_id, judgeCode: judge.court_code, reason },
        req,
      });
      const fetched = await pool.query(`${CASE_SELECT} WHERE cs.id = $1`, [row.id]);
      res.status(201).json({ assignment, case: mapCase(fetched.rows[0]) });
    } catch (err) {
      await client.query('ROLLBACK').catch(() => undefined);
      throw err;
    } finally {
      client.release();
    }
  } catch (err) {
    next(err);
  }
});

/** GET /cases/:id/assignments — judicial assignment history. */
casesRouter.get('/:id/assignments', requirePermission('cases:view'), async (req: Request, res: Response, next: NextFunction) => {
  try {
    const loaded = await loadVisibleCase(req, res, req.params.id);
    if (!loaded) return;
    const pool = getPool();
    const resDb = await pool.query(`${ASSIGNMENT_SELECT} WHERE a.case_id = $1 ORDER BY a.assigned_at DESC`, [req.params.id]);
    res.json({ assignments: resDb.rows.map(mapAssignment) });
  } catch (err) {
    next(err);
  }
});

/* ================================================================== *
 * MODULES 6 & 8 — CASE CLOSURE + DETAIL / TIMELINE
 * ================================================================== */

const closureSchema = z.object({
  closure_type: z.enum(['final_judgment', 'settlement', 'withdrawal', 'transfer_out', 'other']),
  reason_so: z.string().min(10).max(3000),
  reason_en: z.string().min(10).max(3000),
});

/** POST /cases/:id/closure — authorized judicial closure with mandatory reasons. */
casesRouter.post('/:id/closure', requirePermission('cases:close_judicial'), async (req: Request, res: Response, next: NextFunction) => {
  try {
    if (!isJudicialOfficerRole(req.user!.role)) {
      await denyAndAudit(req, res, {
        action: 'CASE_CLOSE_DENIED',
        entityType: 'case',
        entityId: req.params.id,
        reason: 'Only an authorized judicial officer (Judge / Chief Justice) may close a case.',
      });
      return;
    }
    const loaded = await loadVisibleCase(req, res, req.params.id);
    if (!loaded) return;
    const { row } = loaded;
    if (!canCloseCase(req.user!, row)) {
      await denyAndAudit(req, res, {
        action: 'CASE_CLOSE_DENIED',
        entityType: 'case',
        entityId: String(row.id),
        reason: 'A judge may only close a case of their own court, or one assigned to them; the Chief Justice may close any case.',
        details: { caseNumber: row.case_number, actorCourt: req.user!.court_id, caseCourt: row.court_id, assignedJudge: row.assigned_judge_id ?? null },
      });
      return;
    }
    if (['closed', 'archived'].includes(String(row.status))) {
      res.status(409).json({ error: 'ALREADY_CLOSED', message: 'This case is already closed.' });
      return;
    }
    const parsed = closureSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({
        error: 'VALIDATION_ERROR',
        message: 'A closure type and bilingual closure reasons (at least 10 characters each) are required.',
        details: parsed.error.issues,
      });
      return;
    }
    const pool = getPool();
    const inserted = await pool.query(
      `INSERT INTO case_closures (case_id, closure_type, reason_so, reason_en, closed_by_id, is_demo_data)
       VALUES ($1,$2,$3,$4,$5,TRUE) RETURNING id`,
      [row.id, parsed.data.closure_type, parsed.data.reason_so.trim(), parsed.data.reason_en.trim(), req.user!.id]
    );
    await pool.query(`UPDATE cases SET status = 'closed', updated_at = NOW() WHERE id = $1`, [row.id]);
    const closureRes = await pool.query(`${CLOSURE_SELECT} WHERE c.id = $1`, [inserted.rows[0].id]);
    const closure = mapClosure(closureRes.rows[0]);
    await recordCaseEvent({
      caseId: String(row.id),
      eventType: 'closure',
      actor: actorFrom(req.user!),
      summarySo: 'Kiiska waa la xidhay (go\'aan garsoor)',
      summaryEn: 'Case closed by judicial decision',
      details: { closure_type: closure.closure_type, reason_so: closure.reason_so, reason_en: closure.reason_en },
    });
    await recordAuditEvent({
      actorId: req.user!.id,
      actorUsername: req.user!.username,
      actorRole: req.user!.role,
      action: 'CASE_CLOSED',
      entityType: 'case',
      entityId: String(row.id),
      outcome: 'SUCCESS',
      details: { caseNumber: row.case_number, closureType: closure.closure_type },
      req,
    });
    const fetched = await pool.query(`${CASE_SELECT} WHERE cs.id = $1`, [row.id]);
    res.status(201).json({ closure, case: mapCase(fetched.rows[0]) });
  } catch (err) {
    next(err);
  }
});

/** GET /cases/:id/closure — closure history. */
casesRouter.get('/:id/closure', requirePermission('cases:view'), async (req: Request, res: Response, next: NextFunction) => {
  try {
    const loaded = await loadVisibleCase(req, res, req.params.id);
    if (!loaded) return;
    const pool = getPool();
    const resDb = await pool.query(`${CLOSURE_SELECT} WHERE c.case_id = $1 ORDER BY c.closed_at DESC`, [req.params.id]);
    const closures = resDb.rows.map(mapClosure);
    res.json({ closures, closure: closures[0] ?? null });
  } catch (err) {
    next(err);
  }
});

/** GET /cases/:id/timeline — chronological workflow events. */
casesRouter.get('/:id/timeline', requirePermission('cases:view'), async (req: Request, res: Response, next: NextFunction) => {
  try {
    const loaded = await loadVisibleCase(req, res, req.params.id);
    if (!loaded) return;
    const timeline = await buildCaseTimeline(req.params.id);
    res.json({ timeline });
  } catch (err) {
    next(err);
  }
});

/** GET /cases/:id/workspace — complete case bundle for the tabbed case detail view. */
casesRouter.get('/:id/workspace', requirePermission('cases:view'), async (req: Request, res: Response, next: NextFunction) => {
  try {
    const loaded = await loadVisibleCase(req, res, req.params.id);
    if (!loaded) return;
    const { row, grants } = loaded;
    const pool = getPool();
    const privileged = isPrivilegedForCase(req.user!, row, grants);
    const [docs, accessList, reviews, assignments, closures, hearings, judgments, appeals] = await Promise.all([
      pool.query(
        `SELECT d.*, u.full_name_en AS uploaded_by_name FROM case_documents d JOIN users u ON u.id = d.uploaded_by_id WHERE d.case_id = $1 ORDER BY d.created_at DESC`,
        [row.id]
      ),
      pool.query(
        `SELECT a.*, u.full_name_so, u.full_name_en, u.role AS user_role, g.full_name_en AS granted_by_name
         FROM case_confidential_access a
         JOIN users u ON u.id = a.user_id JOIN users g ON g.id = a.granted_by_id
         WHERE a.case_id = $1 ORDER BY a.granted_at DESC`,
        [row.id]
      ),
      pool.query(`${REVIEW_SELECT} WHERE r.case_id = $1 ORDER BY r.decided_at DESC`, [row.id]),
      pool.query(`${ASSIGNMENT_SELECT} WHERE a.case_id = $1 ORDER BY a.assigned_at DESC`, [row.id]),
      pool.query(`${CLOSURE_SELECT} WHERE c.case_id = $1 ORDER BY c.closed_at DESC`, [row.id]),
      pool.query(`${HEARING_SELECT} WHERE h.case_id = $1 ORDER BY h.scheduled_date DESC, h.scheduled_time DESC`, [row.id]),
      pool.query(`${JUDGMENT_SELECT} WHERE j.case_id = $1 ORDER BY j.created_at DESC`, [row.id]),
      pool.query(`${APPEAL_SELECT} WHERE a.original_case_id = $1 ORDER BY a.filed_date DESC`, [row.id]),
    ]);
    const timeline = await buildCaseTimeline(req.params.id);
    res.json({
      case: redactCaseIfNeeded(req.user!, mapCase(row) as unknown as Record<string, unknown>, grants),
      documents: docs.rows.map((d: Record<string, unknown>) => mapDocument(d)),
      confidentialAccess: accessList.rows.map((a: Record<string, unknown>) => ({
        id: String(a.id),
        case_id: String(a.case_id),
        user_id: String(a.user_id),
        user_full_name_so: String(a.full_name_so),
        user_full_name_en: String(a.full_name_en),
        user_role: a.user_role,
        granted_by_id: String(a.granted_by_id),
        granted_by_name: String(a.granted_by_name),
        reason: String(a.reason),
        granted_at: new Date(a.granted_at as string).toISOString(),
        revoked_at: a.revoked_at ? new Date(a.revoked_at as string).toISOString() : null,
      })),
      reviews: reviews.rows.map(mapReview),
      assignments: assignments.rows.map(mapAssignment),
      closures: closures.rows.map(mapClosure),
      closure: closures.rows[0] ? mapClosure(closures.rows[0]) : null,
      hearings: hearings.rows.map((h: Record<string, unknown>) => mapHearing(h, privileged)),
      judgments: judgments.rows.map((j: Record<string, unknown>) => mapJudgment(j, privileged)),
      appeals: appeals.rows.map((a: Record<string, unknown>) => mapAppeal(a, privileged)),
      timeline,
    });
  } catch (err) {
    next(err);
  }
});

casesRouter.get('/:id', requirePermission('cases:view'), async (req: Request, res: Response, next: NextFunction) => {
  try {
    const loaded = await loadVisibleCase(req, res, req.params.id);
    if (!loaded) return;
    const { row, grants } = loaded;
    const pool = getPool();
    const docs = await pool.query(
      `SELECT d.*, u.full_name_en AS uploaded_by_name FROM case_documents d JOIN users u ON u.id = d.uploaded_by_id WHERE d.case_id = $1 ORDER BY d.created_at DESC`,
      [row.id]
    );
    const accessList = await pool.query(
      `SELECT a.*, u.full_name_so, u.full_name_en, u.role AS user_role, g.full_name_en AS granted_by_name
       FROM case_confidential_access a
       JOIN users u ON u.id = a.user_id JOIN users g ON g.id = a.granted_by_id
       WHERE a.case_id = $1 ORDER BY a.granted_at DESC`,
      [row.id]
    );
    const kase = redactCaseIfNeeded(req.user!, mapCase(row) as unknown as Record<string, unknown>, grants);
    res.json({
      case: kase,
      documents: docs.rows.map((d: Record<string, unknown>) => mapDocument(d)),
      confidentialAccess: accessList.rows.map((a: Record<string, unknown>) => ({
        id: String(a.id),
        case_id: String(a.case_id),
        user_id: String(a.user_id),
        user_full_name_so: String(a.full_name_so),
        user_full_name_en: String(a.full_name_en),
        user_role: a.user_role,
        granted_by_id: String(a.granted_by_id),
        granted_by_name: String(a.granted_by_name),
        reason: String(a.reason),
        granted_at: new Date(a.granted_at as string).toISOString(),
        revoked_at: a.revoked_at ? new Date(a.revoked_at as string).toISOString() : null,
      })),
    });
  } catch (err) {
    next(err);
  }
});

casesRouter.post('/', requirePermission('cases:create'), async (req: Request, res: Response, next: NextFunction) => {
  try {
    const parsed = createCaseSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'VALIDATION_ERROR', message: 'Invalid case data.', details: parsed.error.issues });
      return;
    }
    const d = parsed.data;
    const pool = getPool();

    const courtRes = await pool.query('SELECT * FROM courts WHERE id = $1', [d.court_id]);
    if (courtRes.rows.length === 0) {
      res.status(400).json({ error: 'VALIDATION_ERROR', message: 'Court does not exist.' });
      return;
    }
    if (courtRes.rows[0].court_level === 'supreme_court_external') {
      res.status(400).json({ error: 'VALIDATION_ERROR', message: 'Cases cannot be registered at the external National Supreme Court in the regional system.' });
      return;
    }
    if (!canRegisterInCourt(req.user!, String(d.court_id))) {
      await denyAndAudit(req, res, {
        action: 'CASE_CREATE_DENIED',
        entityType: 'case',
        entityId: null,
        reason: 'Cases may only be registered at your own court (the Chief Justice may register anywhere in the region).',
        details: { requestedCourt: d.court_id, actorCourt: req.user!.court_id },
      });
      return;
    }

    if (d.assigned_judge_id) {
      const judgeRes = await pool.query('SELECT role, status FROM users WHERE id = $1', [d.assigned_judge_id]);
      if (judgeRes.rows.length === 0 || !['judge', 'chief_justice'].includes(judgeRes.rows[0].role)) {
        res.status(400).json({ error: 'VALIDATION_ERROR', message: 'Assigned officer must be an authorized Judge or Chief Justice.' });
        return;
      }
    }

    if (d.confidentiality_level === 'confidential' && !hasPermission(req.user!.role, 'cases:manage_confidential_access')) {
      await denyAndAudit(req, res, {
        action: 'CASE_CREATE_DENIED',
        entityType: 'case',
        entityId: null,
        reason: 'Only the Chief Justice or an authorized Judge may register a confidential (sealed) case.',
      });
      return;
    }

    const courtCode = String(courtRes.rows[0].code);
    const year = new Date().getFullYear();

    // Case numbers are allocated under a per-court advisory lock and derived from the highest
    // existing suffix, so concurrent registrations can neither collide nor reuse a number.
    let caseNumber = '';
    const seqClient = await pool.connect();
    let inserted;
    try {
      await seqClient.query('BEGIN');
      await seqClient.query('SELECT pg_advisory_xact_lock(hashtext($1))', [`case-seq:${d.court_id}`]);
      const seqRes = await seqClient.query(
        `SELECT COALESCE(MAX((regexp_match(case_number, '([0-9]+)$'))[1]::int), 0)::int AS n
         FROM cases WHERE court_id = $1`,
        [d.court_id]
      );
      caseNumber = `RCMS/${courtCode}/${year}/${String(Number(seqRes.rows[0].n) + 1).padStart(4, '0')}`;
      inserted = await seqClient.query(
        `INSERT INTO cases (
           case_number, title_so, title_en, case_type, court_id, assigned_judge_id, filed_by_id,
           plaintiff_or_claimant_demo, defendant_or_respondent_demo, confidentiality_level, status,
           filing_date, summary_so, summary_en, legal_notes, is_demo_data
         ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,TRUE) RETURNING id`,
        [
          caseNumber,
          d.title_so,
          d.title_en,
          d.case_type,
          d.court_id,
          d.assigned_judge_id ?? null,
          req.user!.id,
          d.plaintiff_or_claimant_demo,
          d.defendant_or_respondent_demo,
          d.confidentiality_level,
          d.status ?? 'registered',
          d.filing_date,
          d.summary_so,
          d.summary_en,
          d.legal_notes ?? null,
        ]
      );
      await seqClient.query('COMMIT');
    } catch (seqErr) {
      await seqClient.query('ROLLBACK').catch(() => undefined);
      throw seqErr;
    } finally {
      seqClient.release();
    }
    const fetched = await pool.query(`${CASE_SELECT} WHERE cs.id = $1`, [inserted.rows[0].id]);
    const kase = mapCase(fetched.rows[0]);
    await recordAuditEvent({
      actorId: req.user!.id,
      actorUsername: req.user!.username,
      actorRole: req.user!.role,
      action: 'CASE_REGISTERED',
      entityType: 'case',
      entityId: kase.id,
      outcome: 'SUCCESS',
      details: { caseNumber, confidentiality: d.confidentiality_level, courtCode },
      req,
    });
    res.status(201).json({ case: kase });
  } catch (err) {
    next(err);
  }
});

casesRouter.patch('/:id', requirePermission('cases:update'), async (req: Request, res: Response, next: NextFunction) => {
  try {
    const loaded = await loadVisibleCase(req, res, req.params.id);
    if (!loaded) return;
    const { row } = loaded;
    if (!canMutateCase(req.user!, row)) {
      await denyAndAudit(req, res, {
        action: 'CASE_UPDATE_DENIED',
        entityType: 'case',
        entityId: String(row.id),
        reason: 'Case editing is limited to the court that owns the case, its assigned judge, or the Chief Justice.',
        details: { caseNumber: row.case_number, actorCourt: req.user!.court_id, caseCourt: row.court_id },
      });
      return;
    }
    const body = req.body ?? {};

    // Closed/archived cases are immutable for non-judicial staff. Only holders of the
    // judicial closure authority (Judge / Chief Justice) may still amend them.
    if (['closed', 'archived'].includes(String(row.status)) && !hasPermission(req.user!.role, 'cases:close_judicial')) {
      await recordAuditEvent({
        actorId: req.user!.id,
        actorUsername: req.user!.username,
        actorRole: req.user!.role,
        action: 'CLOSED_CASE_UPDATE_DENIED',
        entityType: 'case',
        entityId: String(row.id),
        outcome: 'DENIED',
        details: { caseNumber: row.case_number, caseStatus: row.status },
        req,
      }).catch(() => undefined);
      res.status(409).json({
        error: 'CASE_CLOSED_LOCKED',
        message: 'This case is closed. Closed case records may only be amended by an authorized judicial officer.',
      });
      return;
    }

    const wantsClose = body.status === 'closed' || body.status === 'archived';
    if (wantsClose && String(row.status) !== body.status && !hasPermission(req.user!.role, 'cases:close_judicial')) {
      await denyAndAudit(req, res, {
        action: 'CASE_CLOSE_DENIED',
        entityType: 'case',
        entityId: String(row.id),
        reason: 'Only an authorized judicial officer may close a case judicially.',
        details: { caseNumber: row.case_number, attemptedStatus: body.status },
      });
      return;
    }

    if (body.confidentiality_level && body.confidentiality_level !== row.confidentiality_level) {
      if (!['public_record', 'restricted', 'confidential'].includes(body.confidentiality_level)) {
        res.status(400).json({ error: 'VALIDATION_ERROR', message: 'Invalid confidentiality_level.' });
        return;
      }
      if (!hasPermission(req.user!.role, 'cases:manage_confidential_access')) {
        await denyAndAudit(req, res, {
          action: 'CASE_UPDATE_DENIED',
          entityType: 'case',
          entityId: String(row.id),
          reason: 'Changing case confidentiality requires judicial confidential-access authority.',
        });
        return;
      }
    }

    const pool = getPool();
    if (body.assigned_judge_id) {
      const judgeRes = await pool.query('SELECT role FROM users WHERE id = $1', [body.assigned_judge_id]);
      if (judgeRes.rows.length === 0 || !['judge', 'chief_justice'].includes(judgeRes.rows[0].role)) {
        res.status(400).json({ error: 'VALIDATION_ERROR', message: 'Assigned officer must be a Judge or Chief Justice.' });
        return;
      }
    }

    const updates: string[] = [];
    const values: unknown[] = [];
    const push = (col: string, val: unknown) => {
      values.push(val);
      updates.push(`${col} = $${values.length}`);
    };
    const textFields = ['title_so', 'title_en', 'plaintiff_or_claimant_demo', 'defendant_or_respondent_demo', 'summary_so', 'summary_en'] as const;
    for (const f of textFields) if (typeof body[f] === 'string' && body[f].trim()) push(f, body[f]);
    if (typeof body.legal_notes === 'string' || body.legal_notes === null) push('legal_notes', body.legal_notes);
    if (body.case_type && ['civil', 'criminal', 'family', 'land_property', 'commercial', 'administrative', 'personal_status'].includes(body.case_type)) push('case_type', body.case_type);
    if (body.court_id) push('court_id', body.court_id);
    if (body.assigned_judge_id !== undefined) push('assigned_judge_id', body.assigned_judge_id);
    if (body.confidentiality_level) push('confidentiality_level', body.confidentiality_level);
    if (body.status && ['registered', 'active', 'scheduled', 'under_judgment', 'closed', 'appealed', 'archived'].includes(body.status)) push('status', body.status);
    if (typeof body.filing_date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(body.filing_date)) push('filing_date', body.filing_date);
    if (updates.length === 0) {
      res.status(400).json({ error: 'VALIDATION_ERROR', message: 'No editable fields supplied.' });
      return;
    }
    values.push(req.params.id);
    await pool.query(`UPDATE cases SET ${updates.join(', ')}, updated_at = NOW() WHERE id = $${values.length}`, values);
    const fetched = await pool.query(`${CASE_SELECT} WHERE cs.id = $1`, [req.params.id]);
    const kase = mapCase(fetched.rows[0]);
    await recordAuditEvent({
      actorId: req.user!.id,
      actorUsername: req.user!.username,
      actorRole: req.user!.role,
      action: 'CASE_UPDATED',
      entityType: 'case',
      entityId: kase.id,
      outcome: 'SUCCESS',
      details: { caseNumber: kase.case_number, changedFields: updates.map((u) => u.split('=')[0].trim()) },
      req,
    });
    res.json({ case: redactCaseIfNeeded(req.user!, kase as unknown as Record<string, unknown>, await getActiveGrantCaseIds(req.user!.id)) });
  } catch (err) {
    next(err);
  }
});

/** POST /cases/:id/confidential-access — explicit per-case authorization (Chief Justice / assigned Judge). */
casesRouter.post('/:id/confidential-access', requirePermission('cases:manage_confidential_access'), async (req: Request, res: Response, next: NextFunction) => {
  try {
    const pool = getPool();
    const caseRes = await pool.query('SELECT * FROM cases WHERE id = $1', [req.params.id]);
    if (caseRes.rows.length === 0) {
      res.status(404).json({ error: 'NOT_FOUND', message: 'Case not found.' });
      return;
    }
    const kase = caseRes.rows[0];
    const grants = await getActiveGrantCaseIds(req.user!.id);
    const privileged = isPrivilegedForCase(req.user!, { ...kase, id: kase.id }, grants);
    if (!privileged) {
      await denyAndAudit(req, res, {
        action: 'CONFIDENTIAL_GRANT_DENIED',
        entityType: 'case',
        entityId: String(kase.id),
        reason: 'Only the Chief Justice or the assigned Judge may grant confidential case access.',
      });
      return;
    }
    const userId = typeof req.body?.user_id === 'string' ? req.body.user_id : null;
    const reason = typeof req.body?.reason === 'string' ? req.body.reason.trim() : '';
    if (!userId || reason.length < 3) {
      res.status(400).json({ error: 'VALIDATION_ERROR', message: 'user_id and a stated reason are required.' });
      return;
    }
    const target = await pool.query('SELECT id, username, role FROM users WHERE id = $1', [userId]);
    if (target.rows.length === 0) {
      res.status(400).json({ error: 'VALIDATION_ERROR', message: 'Target user does not exist.' });
      return;
    }
    await pool.query(
      `INSERT INTO case_confidential_access (case_id, user_id, granted_by_id, reason, revoked_at)
       VALUES ($1,$2,$3,$4,NULL)
       ON CONFLICT (case_id, user_id) DO UPDATE SET granted_by_id = EXCLUDED.granted_by_id, reason = EXCLUDED.reason, granted_at = NOW(), revoked_at = NULL`,
      [kase.id, userId, req.user!.id, reason]
    );
    await recordAuditEvent({
      actorId: req.user!.id,
      actorUsername: req.user!.username,
      actorRole: req.user!.role,
      action: 'CONFIDENTIAL_ACCESS_GRANTED',
      entityType: 'case',
      entityId: String(kase.id),
      outcome: 'SUCCESS',
      details: { caseNumber: kase.case_number, granteeUserId: userId, granteeUsername: target.rows[0].username, reason },
      req,
    });
    const reloaded = await loadVisibleCase(req, res, req.params.id);
    if (!reloaded) return;
    res.status(201).json({ ok: true, caseNumber: kase.case_number, grantee: READonlyTarget(target.rows[0]) });
  } catch (err) {
    next(err);
  }
});

function READonlyTarget(row: Record<string, unknown>) {
  return { id: String(row.id), username: String(row.username), role: String(row.role) };
}

/** DELETE /cases/:id/confidential-access/:userId — revoke an explicit grant. */
casesRouter.delete('/:id/confidential-access/:userId', requirePermission('cases:manage_confidential_access'), async (req: Request, res: Response, next: NextFunction) => {
  try {
    const loaded = await loadVisibleCase(req, res, req.params.id);
    if (!loaded) return;
    const pool = getPool();
    await pool.query(
      'UPDATE case_confidential_access SET revoked_at = NOW() WHERE case_id = $1 AND user_id = $2 AND revoked_at IS NULL',
      [req.params.id, req.params.userId]
    );
    await recordAuditEvent({
      actorId: req.user!.id,
      actorUsername: req.user!.username,
      actorRole: req.user!.role,
      action: 'CONFIDENTIAL_ACCESS_REVOKED',
      entityType: 'case',
      entityId: req.params.id,
      outcome: 'SUCCESS',
      details: { revokedUserId: req.params.userId },
      req,
    });
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

// Re-export used for type completeness in bundled builds
export const _roleLabels = ROLE_DEFINITIONS;
