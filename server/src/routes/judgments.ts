import { Router, type Request, type Response, type NextFunction } from 'express';
import { z } from 'zod';
import { isJudicialOfficerRole } from '@rcms/shared';
import { requireAuth, requirePermission, denyAndAudit } from '../middleware/auth.js';
import { getPool } from '../db/postgres.js';
import { recordAuditEvent } from '../security/audit.js';
import { getActiveGrantCaseIds, isConfidentialHidden, isPrivilegedForCase } from '../security/guards.js';

export const judgmentsRouter = Router();
judgmentsRouter.use(requireAuth);

const JUDGMENT_SELECT = `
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

function mapJudgment(row: Record<string, unknown>, privileged: boolean) {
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

function ctxFromRow(row: Record<string, unknown>) {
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

    const courtCodeRes = await pool.query('SELECT code FROM courts WHERE id = $1', [kase.court_id]);
    const courtCode = courtCodeRes.rows[0]?.code ?? 'RC';
    const year = new Date().getFullYear();
    const seq = await pool.query('SELECT COUNT(*)::int AS c FROM judgments WHERE court_id = $1', [kase.court_id]);
    const judgmentNumber = `JDG/${courtCode}/${year}/${String(Number(seq.rows[0].c) + 1).padStart(4, '0')}`;

    const inserted = await pool.query(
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
    if (existing.status === 'approved_issued' || existing.status === 'sealed') {
      res.status(409).json({ error: 'CONFLICT', message: `Judgment is already ${existing.status} and cannot be approved again.` });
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
    res.json({ judgment });
  } catch (err) {
    next(err);
  }
});
