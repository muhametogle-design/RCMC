import { Router, type Request, type Response, type NextFunction } from 'express';
import { z } from 'zod';
import { isJudicialOfficerRole } from '@rcms/shared';
import { requireAuth, requirePermission, denyAndAudit } from '../middleware/auth.js';
import { canMutateCase, canReadCaseRecord, hasRegionWideReadAccess } from '../security/courtScope.js';
import { getPool } from '../db/postgres.js';
import { recordAuditEvent } from '../security/audit.js';
import { getActiveGrantCaseIds, isConfidentialHidden, isPrivilegedForCase } from '../security/guards.js';
import { REVISION_SELECT, actorFrom, mapRevision, recordCaseEvent, requiresChiefJusticeApproval } from '../services/caseWorkflow.js';

export const judgmentsRouter = Router();
judgmentsRouter.use(requireAuth);

export const JUDGMENT_SELECT = `
  SELECT j.*,
    cs.case_number, cs.title_so AS case_title_so, cs.title_en AS case_title_en,
    cs.confidentiality_level AS case_confidentiality, cs.assigned_judge_id AS case_assigned_judge_id,
    c.name_so AS court_name_so, c.name_en AS court_name_en,
    pj.full_name_so AS presiding_judge_name_so, pj.full_name_en AS presiding_judge_name_en,
    rb.full_name_en AS recorded_by_name,
    ab.full_name_en AS approved_by_name
  FROM judgments j
  JOIN cases cs ON cs.id = j.case_id
  JOIN courts c ON c.id = j.court_id
  JOIN users pj ON pj.id = j.presiding_judge_id
  JOIN users rb ON rb.id = j.recorded_by_id
  LEFT JOIN users ab ON ab.id = j.approved_by_id
`;

export function mapJudgment(row: Record<string, unknown>, privileged: boolean) {
  const restricted = row.case_confidentiality && row.case_confidentiality !== 'public_record' && !privileged;
  return {
    id: String(row.id),
    judgment_number: String(row.judgment_number),
    case_id: String(row.case_id),
    case_number: restricted ? '[Restricted DEMO]' : String(row.case_number),
    case_title_so: restricted ? '[Xaddidan — fasax]' : String(row.case_title_so),
    case_title_en: restricted ? '[Restricted — authorization required]' : String(row.case_title_en),
    case_confidentiality: row.case_confidentiality,
    court_id: String(row.court_id),
    court_name_so: (row.court_name_so as string | null) ?? undefined,
    court_name_en: (row.court_name_en as string | null) ?? undefined,
    presiding_judge_id: String(row.presiding_judge_id),
    presiding_judge_name_so: (row.presiding_judge_name_so as string | null) ?? undefined,
    presiding_judge_name_en: (row.presiding_judge_name_en as string | null) ?? undefined,
    judgment_type: row.judgment_type,
    title_so: restricted ? '[Xaddidan]' : String(row.title_so),
    title_en: restricted ? '[Restricted]' : String(row.title_en),
    legal_basis_so: restricted ? '[Xaddidan]' : String(row.legal_basis_so),
    legal_basis_en: restricted ? '[Restricted]' : String(row.legal_basis_en),
    operative_text_so: restricted ? '[Xaddidan — fasax ayaa loo baahan yahay]' : String(row.operative_text_so),
    operative_text_en: restricted ? '[Restricted — authorization required]' : String(row.operative_text_en),
    status: row.status,
    recorded_by_id: String(row.recorded_by_id),
    recorded_by_name: (row.recorded_by_name as string | null) ?? undefined,
    approved_by_id: row.approved_by_id ? String(row.approved_by_id) : null,
    approved_by_name: (row.approved_by_name as string | null) ?? null,
    approved_at: row.approved_at ? new Date(row.approved_at as string).toISOString() : null,
    is_demo_data: Boolean(row.is_demo_data),
    created_at: row.created_at ? new Date(row.created_at as string).toISOString() : '',
    updated_at: row.updated_at ? new Date(row.updated_at as string).toISOString() : '',
  };
}

export function ctxFromRow(row: Record<string, unknown>) {
  return {
    confidentiality_level: String(row.case_confidentiality),
    assigned_judge_id: (row.case_assigned_judge_id as string | null) ?? null,
    id: String(row.case_id),
  };
}

const createSchema = z.object({
  case_id: z.string().uuid(),
  presiding_judge_id: z.string().uuid().optional(),
  judgment_type: z.enum(['final_judgment', 'interlocutory_order', 'consent_decree', 'dismissal', 'appellate_ruling']),
  title_so: z.string().min(3).max(400),
  title_en: z.string().min(3).max(400),
  legal_basis_so: z.string().min(3).max(4000),
  legal_basis_en: z.string().min(3).max(4000),
  operative_text_so: z.string().min(3).max(12000),
  operative_text_en: z.string().min(3).max(12000),
  judicial_declaration: z.boolean(),
});

judgmentsRouter.get('/', requirePermission('judgments:view'), async (req: Request, res: Response, next: NextFunction) => {
  try {
    const pool = getPool();
    const grants = await getActiveGrantCaseIds(req.user!.id);
    const params: unknown[] = [];
    const clauses: string[] = [];
    if (typeof req.query.status === 'string' && req.query.status && req.query.status !== 'all') {
      params.push(req.query.status);
      clauses.push(`j.status = $${params.length}`);
    }
    if (typeof req.query.court_id === 'string' && req.query.court_id) {
      params.push(req.query.court_id);
      clauses.push(`j.court_id = $${params.length}`);
    }
    // Read isolation: judgments of the caller's court, judgments the caller recorded or
    // presided over, and judgments on explicitly authorized cases.
    if (!hasRegionWideReadAccess(req.user!)) {
      params.push(req.user!.court_id);
      const courtParam = `$${params.length}`;
      params.push(req.user!.id);
      const ownParam = `$${params.length}`;
      params.push(req.user!.id);
      const grantParam = `$${params.length}`;
      clauses.push(
        `(j.court_id = ${courtParam} OR j.recorded_by_id = ${ownParam} OR j.presiding_judge_id = ${ownParam} OR EXISTS (
           SELECT 1 FROM case_confidential_access g
           WHERE g.case_id = j.case_id AND g.user_id = ${grantParam} AND g.revoked_at IS NULL))`
      );
    }
    if (typeof req.query.case_id === 'string' && req.query.case_id) {
      params.push(req.query.case_id);
      clauses.push(`j.case_id = $${params.length}`);
    }
    const where = clauses.length ? `WHERE ${clauses.join(' AND ')}` : '';
    const resDb = await pool.query(`${JUDGMENT_SELECT} ${where} ORDER BY j.created_at DESC LIMIT 200`, params);
    const judgments = resDb.rows
      .filter((r: Record<string, unknown>) => !isConfidentialHidden(req.user!, ctxFromRow(r), grants))
      .map((r: Record<string, unknown>) => mapJudgment(r, isPrivilegedForCase(req.user!, ctxFromRow(r), grants)));
    res.json({ judgments });
  } catch (err) {
    next(err);
  }
});

judgmentsRouter.post('/', requirePermission('judgments:record'), async (req: Request, res: Response, next: NextFunction) => {
  try {
    if (!isJudicialOfficerRole(req.user!.role)) {
      await denyAndAudit(req, res, {
        action: 'JUDGMENT_RECORD_DENIED',
        entityType: 'judgment',
        entityId: null,
        reason: 'Only authorized judicial officers (Judge / Chief Justice) may record judicial judgments. This system never makes judicial decisions.',
      });
      return;
    }
    const parsed = createSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'VALIDATION_ERROR', message: 'Invalid judgment data.', details: parsed.error.issues });
      return;
    }
    if (parsed.data.judicial_declaration !== true) {
      res.status(400).json({
        error: 'VALIDATION_ERROR',
        message: 'A judicial declaration confirming independent judicial authorship is required before recording.',
      });
      return;
    }
    const d = parsed.data;
    const pool = getPool();
    const caseRes = await pool.query('SELECT * FROM cases WHERE id = $1', [d.case_id]);
    if (caseRes.rows.length === 0) {
      res.status(400).json({ error: 'VALIDATION_ERROR', message: 'Case does not exist.' });
      return;
    }
    const kase = caseRes.rows[0];
    const grants = await getActiveGrantCaseIds(req.user!.id);
    if (isConfidentialHidden(req.user!, { ...kase, id: kase.id }, grants)) {
      await denyAndAudit(req, res, {
        action: 'JUDGMENT_RECORD_DENIED',
        entityType: 'case',
        entityId: String(kase.id),
        reason: 'This case is confidential and sealed from your account.',
      });
      return;
    }

    if (!canMutateCase(req.user!, { court_id: String(kase.court_id), assigned_judge_id: kase.assigned_judge_id ?? null })) {
      await denyAndAudit(req, res, {
        action: 'JUDGMENT_RECORD_DENIED',
        entityType: 'case',
        entityId: String(kase.id),
        reason: 'Judgments may only be recorded for cases of your own court or cases assigned to you (the Chief Justice may record region-wide).',
        details: { actorCourt: req.user!.court_id, caseCourt: kase.court_id },
      });
      return;
    }

    const presidingId = d.presiding_judge_id ?? req.user!.id;
    const judgeRes = await pool.query('SELECT role, status FROM users WHERE id = $1', [presidingId]);
    if (judgeRes.rows.length === 0 || !isJudicialOfficerRole(judgeRes.rows[0].role as never)) {
      res.status(400).json({ error: 'VALIDATION_ERROR', message: 'Presiding judge must be an authorized judicial officer (Judge / Chief Justice).' });
      return;
    }
    if (judgeRes.rows[0].status !== 'active') {
      res.status(400).json({ error: 'VALIDATION_ERROR', message: 'Presiding judge account is not active.' });
      return;
    }
    const presidingCourt = await pool.query('SELECT court_id FROM users WHERE id = $1', [presidingId]);
    if (!presidingCourt.rows[0]?.court_id || String(presidingCourt.rows[0].court_id) !== String(kase.court_id)) {
      res.status(400).json({ error: 'JUDGE_COURT_MISMATCH', message: 'The presiding judge must belong to the court that owns the case.' });
      return;
    }

    const courtCodeRes = await pool.query('SELECT code FROM courts WHERE id = $1', [kase.court_id]);
    const courtCode = courtCodeRes.rows[0]?.code ?? 'RC';
    const year = new Date().getFullYear();

    // Serialize per-court judgment numbering (MAX suffix + advisory lock) to avoid collisions.
    let judgmentNumber = '';
    const seqClient = await pool.connect();
    let inserted;
    try {
      await seqClient.query('BEGIN');
      await seqClient.query('SELECT pg_advisory_xact_lock(hashtext($1))', [`judgment-seq:${kase.court_id}`]);
      const seq = await seqClient.query(
        `SELECT COALESCE(MAX((regexp_match(judgment_number, '([0-9]+)$'))[1]::int), 0)::int AS n
         FROM judgments WHERE court_id = $1`,
        [kase.court_id]
      );
      judgmentNumber = `JDG/${courtCode}/${year}/${String(Number(seq.rows[0].n) + 1).padStart(4, '0')}`;
      inserted = await seqClient.query(
        `INSERT INTO judgments (
           judgment_number, case_id, court_id, presiding_judge_id, judgment_type,
           title_so, title_en, legal_basis_so, legal_basis_en, operative_text_so, operative_text_en,
           status, recorded_by_id, is_demo_data
         ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,'draft_pending_signature',$12,TRUE) RETURNING id`,
        [
          judgmentNumber,
          d.case_id,
          kase.court_id,
          presidingId,
          d.judgment_type,
          d.title_so,
          d.title_en,
          d.legal_basis_so,
          d.legal_basis_en,
          d.operative_text_so,
          d.operative_text_en,
          req.user!.id,
        ]
      );
      await seqClient.query('COMMIT');
    } catch (seqErr) {
      await seqClient.query('ROLLBACK').catch(() => undefined);
      throw seqErr;
    } finally {
      seqClient.release();
    }
    const fetched = await pool.query(`${JUDGMENT_SELECT} WHERE j.id = $1`, [inserted.rows[0].id]);
    const judgment = mapJudgment(fetched.rows[0], true);
    await recordAuditEvent({
      actorId: req.user!.id,
      actorUsername: req.user!.username,
      actorRole: req.user!.role,
      action: 'JUDGMENT_RECORDED',
      entityType: 'judgment',
      entityId: judgment.id,
      outcome: 'SUCCESS',
      details: { judgmentNumber, caseNumber: kase.case_number, judicialDeclaration: true },
      req,
    });
    await recordCaseEvent({
      caseId: String(kase.id),
      eventType: 'judgment',
      actor: actorFrom(req.user!),
      summarySo: `Go'aan la diiwaangeliyay (${judgmentNumber})`,
      summaryEn: `Judgment recorded (${judgmentNumber})`,
      details: { judgment_number: judgmentNumber, judgment_type: d.judgment_type, status: 'draft_pending_signature' },
    });
    res.status(201).json({ judgment });
  } catch (err) {
    next(err);
  }
});

/** POST /judgments/:id/approve — judicial exclusivity enforced again server-side. */
judgmentsRouter.post('/:id/approve', requirePermission('judgments:approve'), async (req: Request, res: Response, next: NextFunction) => {
  try {
    if (!isJudicialOfficerRole(req.user!.role)) {
      await denyAndAudit(req, res, {
        action: 'JUDGMENT_APPROVE_DENIED',
        entityType: 'judgment',
        entityId: req.params.id,
        reason: 'Only authorized judicial officers may approve and issue judicial judgments.',
      });
      return;
    }
    const pool = getPool();
    const existingRes = await pool.query(`${JUDGMENT_SELECT} WHERE j.id = $1`, [req.params.id]);
    if (existingRes.rows.length === 0) {
      res.status(404).json({ error: 'NOT_FOUND', message: 'Judgment not found.' });
      return;
    }
    const existing = existingRes.rows[0];
    const grants = await getActiveGrantCaseIds(req.user!.id);
    if (isConfidentialHidden(req.user!, ctxFromRow(existing), grants)) {
      await denyAndAudit(req, res, {
        action: 'JUDGMENT_APPROVE_DENIED',
        entityType: 'judgment',
        entityId: String(existing.id),
        reason: 'This judgment belongs to a confidential case sealed from your account.',
      });
      return;
    }
    if (!canMutateCase(req.user!, { court_id: String(existing.court_id), assigned_judge_id: (existing.case_assigned_judge_id as string | null) ?? null })) {
      await denyAndAudit(req, res, {
        action: 'JUDGMENT_APPROVE_DENIED',
        entityType: 'judgment',
        entityId: String(existing.id),
        reason: 'Only the court that owns the case, its judicial author/presiding judge, or the Chief Justice may approve this judgment.',
        details: { actorCourt: req.user!.court_id, judgmentCourt: existing.court_id },
      });
      return;
    }
    if (existing.status === 'approved_issued' || existing.status === 'sealed') {
      res.status(409).json({ error: 'CONFLICT', message: `Judgment is already ${existing.status} and cannot be approved again.` });
      return;
    }
    // Court approval policy: appellate-tier judgments need the Chief Justice, and a
    // Judge may only approve a determination they presided over or recorded.
    const courtLevelRes = await pool.query('SELECT court_level FROM courts WHERE id = $1', [existing.court_id]);
    const courtLevel = String(courtLevelRes.rows[0]?.court_level ?? '');
    if (requiresChiefJusticeApproval(courtLevel) && req.user!.role !== 'chief_justice') {
      await denyAndAudit(req, res, {
        action: 'JUDGMENT_APPROVE_DENIED',
        entityType: 'judgment',
        entityId: String(existing.id),
        reason: `Court policy: judgments of the ${courtLevel} may only be approved and issued by the Chief Justice.`,
        details: { courtLevel, judgmentNumber: existing.judgment_number },
      });
      return;
    }
    const isPresidingJudge = String(existing.presiding_judge_id) === req.user!.id;
    const isRecorder = String(existing.recorded_by_id) === req.user!.id;
    if (req.user!.role !== 'chief_justice' && !isPresidingJudge && !isRecorder) {
      await denyAndAudit(req, res, {
        action: 'JUDGMENT_APPROVE_DENIED',
        entityType: 'judgment',
        entityId: String(existing.id),
        reason: 'Court policy: a Judge may only approve a judgment they presided over or recorded. The Chief Justice may approve any judgment.',
        details: { judgmentNumber: existing.judgment_number },
      });
      return;
    }
    const updated = await pool.query(
      `UPDATE judgments SET status = 'approved_issued', approved_by_id = $1, approved_at = NOW(), updated_at = NOW()
       WHERE id = $2 RETURNING id`,
      [req.user!.id, req.params.id]
    );
    // Move the underlying case to under_judgment/closed bookkeeping without making any judicial determination.
    await pool.query(
      `UPDATE cases SET status = CASE WHEN status IN ('closed','archived','appealed') THEN status ELSE 'under_judgment' END, updated_at = NOW() WHERE id = $1`,
      [existing.case_id]
    );
    const fetched = await pool.query(`${JUDGMENT_SELECT} WHERE j.id = $1`, [updated.rows[0].id]);
    const judgment = mapJudgment(fetched.rows[0], true);
    await recordAuditEvent({
      actorId: req.user!.id,
      actorUsername: req.user!.username,
      actorRole: req.user!.role,
      action: 'JUDGMENT_APPROVED',
      entityType: 'judgment',
      entityId: judgment.id,
      outcome: 'SUCCESS',
      details: { judgmentNumber: judgment.judgment_number, caseNumber: existing.case_number },
      req,
    });
    await recordCaseEvent({
      caseId: String(existing.case_id),
      eventType: 'judgment_approval',
      actor: actorFrom(req.user!),
      summarySo: `Go'aan la ansixiyay (${judgment.judgment_number})`,
      summaryEn: `Judgment approved (${judgment.judgment_number})`,
      details: { judgment_number: judgment.judgment_number, status: judgment.status },
    });
    res.json({ judgment });
  } catch (err) {
    next(err);
  }
});

/* ================================================================== *
 * MODULE 4 — JUDGMENT DRAFTING, REVISION & APPROVAL HISTORY
 * ================================================================== */

const reviseSchema = z.object({
  notes: z.string().min(10).max(4000),
  judgment_type: z.enum(['final_judgment', 'interlocutory_order', 'consent_decree', 'dismissal', 'appellate_ruling']).optional(),
  title_so: z.string().min(3).max(400).optional(),
  title_en: z.string().min(3).max(400).optional(),
  legal_basis_so: z.string().min(3).max(4000).optional(),
  legal_basis_en: z.string().min(3).max(4000).optional(),
  operative_text_so: z.string().min(3).max(12000).optional(),
  operative_text_en: z.string().min(3).max(12000).optional(),
});

/** PATCH /judgments/:id/revise — recorded revision (never a silent edit). */
judgmentsRouter.patch('/:id/revise', requirePermission('judgments:record'), async (req: Request, res: Response, next: NextFunction) => {
  try {
    if (!isJudicialOfficerRole(req.user!.role)) {
      await denyAndAudit(req, res, {
        action: 'JUDGMENT_REVISE_DENIED',
        entityType: 'judgment',
        entityId: req.params.id,
        reason: 'Only authorized judicial officers may revise a judgment.',
      });
      return;
    }
    const pool = getPool();
    const existingRes = await pool.query(`${JUDGMENT_SELECT} WHERE j.id = $1`, [req.params.id]);
    if (existingRes.rows.length === 0) {
      res.status(404).json({ error: 'NOT_FOUND', message: 'Judgment not found.' });
      return;
    }
    const existing = existingRes.rows[0];
    const grants = await getActiveGrantCaseIds(req.user!.id);
    if (isConfidentialHidden(req.user!, ctxFromRow(existing), grants)) {
      await denyAndAudit(req, res, {
        action: 'JUDGMENT_REVISE_DENIED',
        entityType: 'judgment',
        entityId: String(existing.id),
        reason: 'This judgment belongs to a confidential case sealed from your account.',
      });
      return;
    }
    if (existing.status === 'sealed') {
      res.status(409).json({ error: 'CONFLICT', message: 'Sealed judgments cannot be revised.' });
      return;
    }
    if (!canMutateCase(req.user!, { court_id: String(existing.court_id), assigned_judge_id: (existing.case_assigned_judge_id as string | null) ?? null })) {
      await denyAndAudit(req, res, {
        action: 'JUDGMENT_REVISE_DENIED',
        entityType: 'judgment',
        entityId: String(existing.id),
        reason: 'Judgments may only be revised by the court that owns the case, its judicial author/presiding judge, or the Chief Justice.',
        details: { actorCourt: req.user!.court_id, judgmentCourt: existing.court_id },
      });
      return;
    }
    const parsed = reviseSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({
        error: 'VALIDATION_ERROR',
        message: 'A revision requires a written reason of at least 10 characters.',
        details: parsed.error.issues,
      });
      return;
    }
    const isIssued = ['approved_issued', 'amended'].includes(String(existing.status));
    const isAuthor = String(existing.recorded_by_id) === req.user!.id;
    const isPresiding = String(existing.presiding_judge_id) === req.user!.id;
    if (isIssued && req.user!.role !== 'chief_justice' && !isAuthor) {
      await denyAndAudit(req, res, {
        action: 'JUDGMENT_REVISE_DENIED',
        entityType: 'judgment',
        entityId: String(existing.id),
        reason: 'An approved & issued judgment may only be revised by its author or the Chief Justice (recorded as an amendment).',
      });
      return;
    }
    if (!isIssued && req.user!.role !== 'chief_justice' && !isAuthor && !isPresiding) {
      await denyAndAudit(req, res, {
        action: 'JUDGMENT_REVISE_DENIED',
        entityType: 'judgment',
        entityId: String(existing.id),
        reason: 'Only the judgment author, the presiding judge, or the Chief Justice may revise this draft.',
      });
      return;
    }
    const d = parsed.data;
    const updates: string[] = [];
    const values: unknown[] = [];
    const push = (col: string, val: unknown) => {
      values.push(val);
      updates.push(`${col} = $${values.length}`);
    };
    for (const field of ['judgment_type', 'title_so', 'title_en', 'legal_basis_so', 'legal_basis_en', 'operative_text_so', 'operative_text_en'] as const) {
      if (d[field] !== undefined) push(field, d[field]);
    }
    if (updates.length === 0) {
      res.status(400).json({ error: 'VALIDATION_ERROR', message: 'No revised content was supplied.' });
      return;
    }
    const newStatus = isIssued ? 'amended' : String(existing.status);
    push('status', newStatus);
    values.push(req.params.id);
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      const seq = await client.query('SELECT COALESCE(MAX(revision_number), 0)::int AS n FROM judgment_revisions WHERE judgment_id = $1', [existing.id]);
      const revisionNumber = Number(seq.rows[0].n) + 1;
      const snapshot = {
        judgment_type: existing.judgment_type,
        title_so: existing.title_so,
        title_en: existing.title_en,
        legal_basis_so: existing.legal_basis_so,
        legal_basis_en: existing.legal_basis_en,
        operative_text_so: existing.operative_text_so,
        operative_text_en: existing.operative_text_en,
        status: existing.status,
      };
      await client.query(
        `INSERT INTO judgment_revisions (judgment_id, revision_number, revised_by_id, previous_status, new_status, notes, content_snapshot, is_demo_data)
         VALUES ($1,$2,$3,$4,$5,$6,$7::jsonb,TRUE)`,
        [existing.id, revisionNumber, req.user!.id, existing.status, newStatus, d.notes.trim(), JSON.stringify(snapshot)]
      );
      await client.query(`UPDATE judgments SET ${updates.join(', ')}, updated_at = NOW() WHERE id = $${values.length}`, values);
      await client.query('COMMIT');
    } catch (err) {
      await client.query('ROLLBACK').catch(() => undefined);
      throw err;
    } finally {
      client.release();
    }
    const fetched = await pool.query(`${JUDGMENT_SELECT} WHERE j.id = $1`, [req.params.id]);
    const judgment = mapJudgment(fetched.rows[0], true);
    const revisionsRes = await pool.query(`${REVISION_SELECT} WHERE rv.judgment_id = $1 ORDER BY rv.revision_number DESC LIMIT 1`, [existing.id]);
    await recordAuditEvent({
      actorId: req.user!.id,
      actorUsername: req.user!.username,
      actorRole: req.user!.role,
      action: 'JUDGMENT_REVISED',
      entityType: 'judgment',
      entityId: judgment.id,
      outcome: 'SUCCESS',
      details: { judgmentNumber: judgment.judgment_number, previousStatus: existing.status, newStatus, notes: d.notes.trim() },
      req,
    });
    await recordCaseEvent({
      caseId: String(existing.case_id),
      eventType: 'judgment_revision',
      actor: actorFrom(req.user!),
      summarySo: `Sixitaan go'aan (${judgment.judgment_number})`,
      summaryEn: `Judgment revised (${judgment.judgment_number})`,
      details: { judgment_number: judgment.judgment_number, new_status: newStatus, notes: d.notes.trim() },
    });
    res.json({ judgment, revision: revisionsRes.rows[0] ? mapRevision(revisionsRes.rows[0]) : null });
  } catch (err) {
    next(err);
  }
});

/** GET /judgments/:id/revisions — author, approval and revision history. */
judgmentsRouter.get('/:id/revisions', requirePermission('judgments:view'), async (req: Request, res: Response, next: NextFunction) => {
  try {
    const pool = getPool();
    const existingRes = await pool.query(`${JUDGMENT_SELECT} WHERE j.id = $1`, [req.params.id]);
    if (existingRes.rows.length === 0) {
      res.status(404).json({ error: 'NOT_FOUND', message: 'Judgment not found.' });
      return;
    }
    const existing = existingRes.rows[0];
    const grants = await getActiveGrantCaseIds(req.user!.id);
    if (!canReadCaseRecord(req.user!, { id: String(existing.case_id), court_id: String(existing.court_id), assigned_judge_id: (existing.case_assigned_judge_id as string | null) ?? null }, grants)) {
      await denyAndAudit(req, res, {
        action: 'JUDGMENT_HISTORY_DENIED',
        entityType: 'judgment',
        entityId: String(existing.id),
        reason: 'This judgment belongs to another court. Case files are isolated to the owning court unless regional oversight authority applies.',
        details: { caseCourt: existing.court_id, actorCourt: req.user!.court_id },
      });
      return;
    }
    if (isConfidentialHidden(req.user!, ctxFromRow(existing), grants)) {
      await denyAndAudit(req, res, {
        action: 'JUDGMENT_HISTORY_DENIED',
        entityType: 'judgment',
        entityId: String(existing.id),
        reason: 'This judgment belongs to a confidential case sealed from your account.',
      });
      return;
    }
    const revisions = await pool.query(`${REVISION_SELECT} WHERE rv.judgment_id = $1 ORDER BY rv.revision_number ASC`, [existing.id]);
    const privileged = isPrivilegedForCase(req.user!, ctxFromRow(existing), grants);
    res.json({
      judgment: mapJudgment(existing, privileged),
      revisions: revisions.rows.map(mapRevision),
      author: {
        id: String(existing.recorded_by_id),
        name_so: existing.recorded_by_name ?? null,
        name_en: existing.recorded_by_name ?? null,
        recorded_at: existing.created_at ? new Date(existing.created_at as string).toISOString() : null,
      },
      approval: existing.approved_by_id
        ? {
            id: String(existing.approved_by_id),
            name: existing.approved_by_name ?? null,
            approved_at: existing.approved_at ? new Date(existing.approved_at as string).toISOString() : null,
          }
        : null,
    });
  } catch (err) {
    next(err);
  }
});
