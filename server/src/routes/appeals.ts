import { Router, type Request, type Response, type NextFunction } from 'express';
import { z } from 'zod';
import { courtLevelRank, isJudicialOfficerRole } from '@rcms/shared';
import { requireAuth, requirePermission, denyAndAudit } from '../middleware/auth.js';
import { canMutateCase, canAdjudicateAppeal, hasRegionWideReadAccess } from '../security/courtScope.js';
import { getPool } from '../db/postgres.js';
import { recordAuditEvent } from '../security/audit.js';
import { dateOnly, getActiveGrantCaseIds, isConfidentialHidden, isPrivilegedForCase } from '../security/guards.js';
import { actorFrom, recordCaseEvent } from '../services/caseWorkflow.js';

export const appealsRouter = Router();
appealsRouter.use(requireAuth);

export const APPEAL_SELECT = `
  SELECT a.*,
    cs.case_number AS original_case_number, cs.title_so AS original_case_title_so, cs.title_en AS original_case_title_en,
    cs.confidentiality_level AS case_confidentiality, cs.assigned_judge_id AS case_assigned_judge_id,
    j.judgment_number AS appealed_judgment_number,
    oc.name_so AS originating_court_name_so, oc.name_en AS originating_court_name_en, oc.court_level AS originating_level,
    ac.name_so AS appellate_court_name_so, ac.name_en AS appellate_court_name_en, ac.court_level AS appellate_level,
    aj.full_name_so AS assigned_judge_name_so, aj.full_name_en AS assigned_judge_name_en
  FROM appeals a
  JOIN cases cs ON cs.id = a.original_case_id
  JOIN judgments j ON j.id = a.appealed_judgment_id
  JOIN courts oc ON oc.id = a.originating_court_id
  JOIN courts ac ON ac.id = a.appellate_court_id
  LEFT JOIN users aj ON aj.id = a.assigned_judge_id
`;

export function ctxFromAppealRow(row: Record<string, unknown>) {
  return {
    confidentiality_level: String(row.case_confidentiality),
    assigned_judge_id: (row.case_assigned_judge_id as string | null) ?? (row.assigned_judge_id as string | null) ?? null,
    id: String(row.original_case_id),
  };
}

function appellatePrivileged(req: Request, row: Record<string, unknown>, grants: Set<string>) {
  const user = req.user!;
  if (isPrivilegedForCase(user, ctxFromAppealRow(row), grants)) return true;
  // Appellate assigned judge may also work the appeal file.
  if (row.assigned_judge_id && String(row.assigned_judge_id) === user.id) return true;
  return false;
}

export function mapAppeal(row: Record<string, unknown>, privileged: boolean) {
  const restricted = row.case_confidentiality && row.case_confidentiality !== 'public_record' && !privileged;
  return {
    id: String(row.id),
    appeal_number: String(row.appeal_number),
    original_case_id: String(row.original_case_id),
    original_case_number: restricted ? '[Restricted DEMO]' : String(row.original_case_number),
    original_case_title_so: restricted ? '[Xaddidan]' : String(row.original_case_title_so),
    original_case_title_en: restricted ? '[Restricted]' : String(row.original_case_title_en),
    appealed_judgment_id: String(row.appealed_judgment_id),
    appealed_judgment_number: String(row.appealed_judgment_number),
    originating_court_id: String(row.originating_court_id),
    originating_court_name_so: String(row.originating_court_name_so),
    originating_court_name_en: String(row.originating_court_name_en),
    appellate_court_id: String(row.appellate_court_id),
    appellate_court_name_so: String(row.appellate_court_name_so),
    appellate_court_name_en: String(row.appellate_court_name_en),
    appellant_demo: restricted ? '[Restricted DEMO]' : String(row.appellant_demo),
    respondent_demo: restricted ? '[Restricted DEMO]' : String(row.respondent_demo),
    grounds_so: restricted ? '[Xaddidan]' : String(row.grounds_so),
    grounds_en: restricted ? '[Restricted]' : String(row.grounds_en),
    assigned_judge_id: row.assigned_judge_id ? String(row.assigned_judge_id) : null,
    assigned_judge_name_so: (row.assigned_judge_name_so as string | null) ?? null,
    assigned_judge_name_en: (row.assigned_judge_name_en as string | null) ?? null,
    status: row.status,
    appellate_summary_so: restricted ? null : ((row.appellate_summary_so as string | null) ?? null),
    appellate_summary_en: restricted ? null : ((row.appellate_summary_en as string | null) ?? null),
    filed_by_id: String(row.filed_by_id),
    decided_by_id: row.decided_by_id ? String(row.decided_by_id) : null,
    filed_date: dateOnly(row.filed_date),
    decision_date: row.decision_date ? dateOnly(row.decision_date) : null,
    is_demo_data: Boolean(row.is_demo_data),
    created_at: row.created_at ? new Date(row.created_at as string).toISOString() : '',
    updated_at: row.updated_at ? new Date(row.updated_at as string).toISOString() : '',
  };
}

const createAppealSchema = z.object({
  original_case_id: z.string().uuid(),
  appealed_judgment_id: z.string().uuid(),
  appellate_court_id: z.string().uuid(),
  appellant_demo: z.string().min(2).max(300),
  respondent_demo: z.string().min(2).max(300),
  grounds_so: z.string().min(3).max(4000),
  grounds_en: z.string().min(3).max(4000),
  assigned_judge_id: z.string().uuid().nullable().optional(),
  filed_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
});

appealsRouter.get('/', requirePermission('appeals:view'), async (req: Request, res: Response, next: NextFunction) => {
  try {
    const pool = getPool();
    const grants = await getActiveGrantCaseIds(req.user!.id);
    const params: unknown[] = [];
    const clauses: string[] = [];
    if (typeof req.query.status === 'string' && req.query.status && req.query.status !== 'all') {
      params.push(req.query.status);
      clauses.push(`a.status = $${params.length}`);
    }
    // Read isolation: appeals are visible to the originating court, the appellate court,
    // the assigned appellate judge, and holders of an explicit grant on the original case.
    if (!hasRegionWideReadAccess(req.user!)) {
      params.push(req.user!.court_id);
      const courtParam = `$${params.length}`;
      params.push(req.user!.id);
      const judgeParam = `$${params.length}`;
      params.push(req.user!.id);
      const grantParam = `$${params.length}`;
      clauses.push(
        `(a.originating_court_id = ${courtParam} OR a.appellate_court_id = ${courtParam} OR a.assigned_judge_id = ${judgeParam} OR EXISTS (
           SELECT 1 FROM case_confidential_access g
           WHERE g.case_id = a.original_case_id AND g.user_id = ${grantParam} AND g.revoked_at IS NULL))`
      );
    }
    const where = clauses.length ? `WHERE ${clauses.join(' AND ')}` : '';
    const resDb = await pool.query(`${APPEAL_SELECT} ${where} ORDER BY a.filed_date DESC LIMIT 200`, params);
    const appeals = resDb.rows
      .filter((r: Record<string, unknown>) => !isConfidentialHidden(req.user!, ctxFromAppealRow(r), grants))
      .map((r: Record<string, unknown>) => mapAppeal(r, appellatePrivileged(req, r, grants)));
    res.json({ appeals });
  } catch (err) {
    next(err);
  }
});

appealsRouter.post('/', requirePermission('appeals:file'), async (req: Request, res: Response, next: NextFunction) => {
  try {
    const parsed = createAppealSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'VALIDATION_ERROR', message: 'Invalid appeal data.', details: parsed.error.issues });
      return;
    }
    const d = parsed.data;
    const pool = getPool();

    const caseRes = await pool.query('SELECT * FROM cases WHERE id = $1', [d.original_case_id]);
    if (caseRes.rows.length === 0) {
      res.status(400).json({ error: 'VALIDATION_ERROR', message: 'Original case does not exist.' });
      return;
    }
    const kase = caseRes.rows[0];
    const grants = await getActiveGrantCaseIds(req.user!.id);
    if (isConfidentialHidden(req.user!, { ...kase, id: kase.id }, grants)) {
      await denyAndAudit(req, res, {
        action: 'APPEAL_FILE_DENIED',
        entityType: 'case',
        entityId: String(kase.id),
        reason: 'This case is confidential and sealed from your account.',
      });
      return;
    }

    if (!canMutateCase(req.user!, { court_id: String(kase.court_id), assigned_judge_id: kase.assigned_judge_id ?? null })) {
      await denyAndAudit(req, res, {
        action: 'APPEAL_FILE_DENIED',
        entityType: 'case',
        entityId: String(kase.id),
        reason: 'Appeals may only be filed for cases of your own court or cases assigned to you (the Chief Justice may file region-wide).',
        details: { actorCourt: req.user!.court_id, caseCourt: kase.court_id },
      });
      return;
    }

    const judgmentRes = await pool.query('SELECT * FROM judgments WHERE id = $1', [d.appealed_judgment_id]);
    if (judgmentRes.rows.length === 0) {
      res.status(400).json({ error: 'VALIDATION_ERROR', message: 'Appealed judgment does not exist.' });
      return;
    }
    if (String(judgmentRes.rows[0].case_id) !== d.original_case_id) {
      res.status(400).json({ error: 'VALIDATION_ERROR', message: 'The appealed judgment does not belong to the selected original case.' });
      return;
    }
    if (judgmentRes.rows[0].status !== 'approved_issued' && judgmentRes.rows[0].status !== 'sealed') {
      res.status(400).json({ error: 'VALIDATION_ERROR', message: 'Only approved & issued judgments may be appealed.' });
      return;
    }

    const originatingRes = await pool.query('SELECT * FROM courts WHERE id = $1', [kase.court_id]);
    const appellateRes = await pool.query('SELECT * FROM courts WHERE id = $1', [d.appellate_court_id]);
    if (appellateRes.rows.length === 0) {
      res.status(400).json({ error: 'VALIDATION_ERROR', message: 'Appellate court does not exist.' });
      return;
    }
    const originating = originatingRes.rows[0];
    const appellate = appellateRes.rows[0];
    if (appellate.court_level === 'supreme_court_external') {
      res.status(400).json({
        error: 'VALIDATION_ERROR',
        message: 'Appeals cannot be filed directly to the National Supreme Court in this regional system. Use the authorized Supreme Court referral workflow after appellate adjudication.',
      });
      return;
    }
    if (courtLevelRank(String(appellate.court_level)) <= courtLevelRank(String(originating.court_level))) {
      res.status(400).json({
        error: 'INVALID_HIERARCHY',
        message: `The appellate court tier must rank above the originating court tier (${originating.court_level} -> ${appellate.court_level} is not valid).`,
      });
      return;
    }

    if (d.assigned_judge_id) {
      const judgeRes = await pool.query('SELECT role FROM users WHERE id = $1', [d.assigned_judge_id]);
      if (judgeRes.rows.length === 0 || !['judge', 'chief_justice'].includes(judgeRes.rows[0].role)) {
        res.status(400).json({ error: 'VALIDATION_ERROR', message: 'Assigned appellate officer must be a Judge or Chief Justice.' });
        return;
      }
    }

    const year = new Date().getFullYear();
    const filedDate = d.filed_date ?? new Date().toISOString().slice(0, 10);

    // Appeal numbers are allocated under an advisory lock from the highest existing suffix.
    let appealNumber = '';
    const seqClient = await pool.connect();
    let inserted;
    try {
      await seqClient.query('BEGIN');
      await seqClient.query("SELECT pg_advisory_xact_lock(hashtext('appeal-seq'))");
      const seq = await seqClient.query(
        `SELECT COALESCE(MAX((regexp_match(appeal_number, '([0-9]+)$'))[1]::int), 0)::int AS n FROM appeals`
      );
      appealNumber = `APL/CA/${year}/${String(Number(seq.rows[0].n) + 1).padStart(4, '0')}`;
      inserted = await seqClient.query(
        `INSERT INTO appeals (
           appeal_number, original_case_id, appealed_judgment_id, originating_court_id, appellate_court_id,
           appellant_demo, respondent_demo, grounds_so, grounds_en, assigned_judge_id, status,
           filed_by_id, filed_date, is_demo_data
         ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,'filed_pending_review',$11,$12,TRUE) RETURNING id`,
        [
          appealNumber,
          d.original_case_id,
          d.appealed_judgment_id,
          kase.court_id,
          d.appellate_court_id,
          d.appellant_demo,
          d.respondent_demo,
          d.grounds_so,
          d.grounds_en,
          d.assigned_judge_id ?? null,
          req.user!.id,
          filedDate,
        ]
      );
      await seqClient.query('COMMIT');
    } catch (seqErr) {
      await seqClient.query('ROLLBACK').catch(() => undefined);
      throw seqErr;
    } finally {
      seqClient.release();
    }
    await pool.query(`UPDATE cases SET status = 'appealed', updated_at = NOW() WHERE id = $1 AND status NOT IN ('archived')`, [d.original_case_id]);
    const fetched = await pool.query(`${APPEAL_SELECT} WHERE a.id = $1`, [inserted.rows[0].id]);
    const appeal = mapAppeal(fetched.rows[0], true);
    await recordAuditEvent({
      actorId: req.user!.id,
      actorUsername: req.user!.username,
      actorRole: req.user!.role,
      action: 'APPEAL_FILED',
      entityType: 'appeal',
      entityId: appeal.id,
      outcome: 'SUCCESS',
      details: { appealNumber, originalCaseNumber: kase.case_number, fromCourt: originating.code, toCourt: appellate.code },
      req,
    });
    await recordCaseEvent({
      caseId: kase.id,
      eventType: 'appeal',
      actor: actorFrom(req.user!),
      summarySo: `Racfaan la diiwaangeliyay (${appealNumber})`,
      summaryEn: `Appeal filed (${appealNumber})`,
      details: { appeal_number: appealNumber, appellate_court: appellate.name_en, status: 'filed_pending_review' },
    });
    res.status(201).json({ appeal });
  } catch (err) {
    next(err);
  }
});

const adjudicateSchema = z.object({
  status: z.enum(['admitted', 'under_deliberation', 'decided_upheld', 'decided_modified', 'decided_remanded', 'withdrawn']),
  appellate_summary_so: z.string().max(8000).nullable().optional(),
  appellate_summary_en: z.string().max(8000).nullable().optional(),
});

appealsRouter.post('/:id/adjudicate', requirePermission('appeals:adjudicate'), async (req: Request, res: Response, next: NextFunction) => {
  try {
    const parsed = adjudicateSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'VALIDATION_ERROR', message: 'Invalid appellate decision data.', details: parsed.error.issues });
      return;
    }
    const pool = getPool();
    const existingRes = await pool.query(`${APPEAL_SELECT} WHERE a.id = $1`, [req.params.id]);
    if (existingRes.rows.length === 0) {
      res.status(404).json({ error: 'NOT_FOUND', message: 'Appeal not found.' });
      return;
    }
    const existing = existingRes.rows[0];
    const grants = await getActiveGrantCaseIds(req.user!.id);
    if (isConfidentialHidden(req.user!, ctxFromAppealRow(existing), grants)) {
      await denyAndAudit(req, res, {
        action: 'APPEAL_ADJUDICATE_DENIED',
        entityType: 'appeal',
        entityId: String(existing.id),
        reason: 'This appeal belongs to a confidential case sealed from your account.',
      });
      return;
    }
    if (!canAdjudicateAppeal(req.user!, { appellate_court_id: String(existing.appellate_court_id), assigned_judge_id: (existing.assigned_judge_id as string | null) ?? null })) {
      await denyAndAudit(req, res, {
        action: 'APPEAL_ADJUDICATE_DENIED',
        entityType: 'appeal',
        entityId: String(existing.id),
        reason: 'Appellate decisions may only be recorded by the court seized of the appeal (or the Chief Justice).',
        details: { actorCourt: req.user!.court_id, appellateCourt: existing.appellate_court_id },
      });
      return;
    }
    const isDecided = parsed.data.status.startsWith('decided_') || parsed.data.status === 'withdrawn';
    await pool.query(
      `UPDATE appeals SET status = $1, appellate_summary_so = COALESCE($2, appellate_summary_so),
         appellate_summary_en = COALESCE($3, appellate_summary_en),
         decided_by_id = CASE WHEN $4 THEN $5 ELSE decided_by_id END,
         decision_date = CASE WHEN $4 THEN CURRENT_DATE ELSE decision_date END,
         updated_at = NOW() WHERE id = $6`,
      [
        parsed.data.status,
        parsed.data.appellate_summary_so ?? null,
        parsed.data.appellate_summary_en ?? null,
        isDecided,
        req.user!.id,
        req.params.id,
      ]
    );
    const fetched = await pool.query(`${APPEAL_SELECT} WHERE a.id = $1`, [req.params.id]);
    const appeal = mapAppeal(fetched.rows[0], true);
    await recordAuditEvent({
      actorId: req.user!.id,
      actorUsername: req.user!.username,
      actorRole: req.user!.role,
      action: 'APPEAL_ADJUDICATED',
      entityType: 'appeal',
      entityId: appeal.id,
      outcome: 'SUCCESS',
      details: { appealNumber: existing.appeal_number, newStatus: parsed.data.status },
      req,
    });
    res.json({ appeal });
  } catch (err) {
    next(err);
  }
});

/* ---------- Supreme Court external referrals (tracking only) ---------- */

const REFERRAL_SELECT = `
  SELECT r.*,
    cs.case_number AS original_case_number,
    c.name_so AS referring_court_name_so, c.name_en AS referring_court_name_en,
    u.full_name_en AS authorized_by_name
  FROM supreme_court_referrals r
  JOIN cases cs ON cs.id = r.original_case_id
  JOIN courts c ON c.id = r.referring_court_id
  JOIN users u ON u.id = r.authorized_by_id
`;

function mapReferral(row: Record<string, unknown>) {
  return {
    id: String(row.id),
    referral_number: String(row.referral_number),
    appeal_id: row.appeal_id ? String(row.appeal_id) : null,
    original_case_id: String(row.original_case_id),
    original_case_number: String(row.original_case_number),
    referring_court_id: String(row.referring_court_id),
    referring_court_name_so: String(row.referring_court_name_so),
    referring_court_name_en: String(row.referring_court_name_en),
    authorized_by_id: String(row.authorized_by_id),
    authorized_by_name: String(row.authorized_by_name),
    statutory_authorization_ref: String(row.statutory_authorization_ref),
    referral_grounds_so: String(row.referral_grounds_so),
    referral_grounds_en: String(row.referral_grounds_en),
    external_registry_ref: (row.external_registry_ref as string | null) ?? null,
    external_status: row.external_status,
    transmitted_date: row.transmitted_date ? dateOnly(row.transmitted_date) : null,
    external_notes: (row.external_notes as string | null) ?? null,
    is_demo_data: Boolean(row.is_demo_data),
    created_at: row.created_at ? new Date(row.created_at as string).toISOString() : '',
    updated_at: row.updated_at ? new Date(row.updated_at as string).toISOString() : '',
  };
}

appealsRouter.get('/supreme-referrals', requirePermission('appeals:view'), async (_req: Request, res: Response, next: NextFunction) => {
  try {
    const pool = getPool();
    const resDb = await pool.query(`${REFERRAL_SELECT} ORDER BY r.created_at DESC LIMIT 200`);
    res.json({ referrals: resDb.rows.map(mapReferral) });
  } catch (err) {
    next(err);
  }
});

const createReferralSchema = z.object({
  appeal_id: z.string().uuid().nullable().optional(),
  original_case_id: z.string().uuid(),
  referring_court_id: z.string().uuid(),
  statutory_authorization_ref: z.string().min(3).max(300),
  referral_grounds_so: z.string().min(3).max(4000),
  referral_grounds_en: z.string().min(3).max(4000),
  external_registry_ref: z.string().max(200).nullable().optional(),
  transmitted_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
});

appealsRouter.post('/supreme-referrals', requirePermission('appeals:initiate_supreme_referral'), async (req: Request, res: Response, next: NextFunction) => {
  try {
    const parsed = createReferralSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'VALIDATION_ERROR', message: 'Invalid referral data.', details: parsed.error.issues });
      return;
    }
    const d = parsed.data;
    const pool = getPool();

    const caseRes = await pool.query('SELECT * FROM cases WHERE id = $1', [d.original_case_id]);
    if (caseRes.rows.length === 0) {
      res.status(400).json({ error: 'VALIDATION_ERROR', message: 'Original case does not exist.' });
      return;
    }
    const courtRes = await pool.query('SELECT * FROM courts WHERE id = $1', [d.referring_court_id]);
    if (courtRes.rows.length === 0) {
      res.status(400).json({ error: 'VALIDATION_ERROR', message: 'Referring court does not exist.' });
      return;
    }
    if (courtRes.rows[0].court_level === 'supreme_court_external') {
      res.status(400).json({ error: 'VALIDATION_ERROR', message: 'The external Supreme Court cannot be recorded as a referring regional court.' });
      return;
    }
    if (d.appeal_id) {
      const appealRes = await pool.query('SELECT id, original_case_id FROM appeals WHERE id = $1', [d.appeal_id]);
      if (appealRes.rows.length === 0 || String(appealRes.rows[0].original_case_id) !== d.original_case_id) {
        res.status(400).json({ error: 'VALIDATION_ERROR', message: 'Linked appeal does not belong to the selected case.' });
        return;
      }
    }

    const year = new Date().getFullYear();
    const seq = await pool.query('SELECT COUNT(*)::int AS c FROM supreme_court_referrals');
    const referralNumber = `SCR/SOOL/${year}/${String(Number(seq.rows[0].c) + 1).padStart(4, '0')}`;

    const inserted = await pool.query(
      `INSERT INTO supreme_court_referrals (
         referral_number, appeal_id, original_case_id, referring_court_id, authorized_by_id,
         statutory_authorization_ref, referral_grounds_so, referral_grounds_en,
         external_registry_ref, external_status, transmitted_date, is_demo_data
       ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,'prepared',$10,TRUE) RETURNING id`,
      [
        referralNumber,
        d.appeal_id ?? null,
        d.original_case_id,
        d.referring_court_id,
        req.user!.id,
        d.statutory_authorization_ref,
        d.referral_grounds_so,
        d.referral_grounds_en,
        d.external_registry_ref ?? null,
        d.transmitted_date ?? null,
      ]
    );
    const fetched = await pool.query(`${REFERRAL_SELECT} WHERE r.id = $1`, [inserted.rows[0].id]);
    const referral = mapReferral(fetched.rows[0]);
    await recordAuditEvent({
      actorId: req.user!.id,
      actorUsername: req.user!.username,
      actorRole: req.user!.role,
      action: 'SUPREME_REFERRAL_PREPARED',
      entityType: 'supreme_court_referral',
      entityId: referral.id,
      outcome: 'SUCCESS',
      details: { referralNumber, statutoryRef: d.statutory_authorization_ref, scope: 'external_tracking_only' },
      req,
    });
    res.status(201).json({ referral });
  } catch (err) {
    next(err);
  }
});

const updateReferralSchema = z.object({
  external_status: z.enum(['prepared', 'submitted_external', 'acknowledged_by_registry', 'remanded_external', 'closed_external']).optional(),
  external_registry_ref: z.string().max(200).nullable().optional(),
  transmitted_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
  external_notes: z.string().max(4000).nullable().optional(),
});

appealsRouter.patch('/supreme-referrals/:id', requirePermission('appeals:update_supreme_referral'), async (req: Request, res: Response, next: NextFunction) => {
  try {
    const parsed = updateReferralSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'VALIDATION_ERROR', message: 'Invalid referral update.', details: parsed.error.issues });
      return;
    }
    const pool = getPool();
    const existing = await pool.query('SELECT * FROM supreme_court_referrals WHERE id = $1', [req.params.id]);
    if (existing.rows.length === 0) {
      res.status(404).json({ error: 'NOT_FOUND', message: 'Referral not found.' });
      return;
    }
    const updates: string[] = [];
    const values: unknown[] = [];
    const push = (col: string, val: unknown) => {
      values.push(val);
      updates.push(`${col} = $${values.length}`);
    };
    if (parsed.data.external_status) push('external_status', parsed.data.external_status);
    if (parsed.data.external_registry_ref !== undefined) push('external_registry_ref', parsed.data.external_registry_ref);
    if (parsed.data.transmitted_date !== undefined) push('transmitted_date', parsed.data.transmitted_date);
    if (parsed.data.external_notes !== undefined) push('external_notes', parsed.data.external_notes);
    if (updates.length === 0) {
      res.status(400).json({ error: 'VALIDATION_ERROR', message: 'No external tracking fields supplied. Referral origin fields are immutable.' });
      return;
    }
    values.push(req.params.id);
    await pool.query(`UPDATE supreme_court_referrals SET ${updates.join(', ')}, updated_at = NOW() WHERE id = $${values.length}`, values);
    const fetched = await pool.query(`${REFERRAL_SELECT} WHERE r.id = $1`, [req.params.id]);
    const referral = mapReferral(fetched.rows[0]);
    await recordAuditEvent({
      actorId: req.user!.id,
      actorUsername: req.user!.username,
      actorRole: req.user!.role,
      action: 'SUPREME_REFERRAL_UPDATED_EXTERNAL',
      entityType: 'supreme_court_referral',
      entityId: referral.id,
      outcome: 'SUCCESS',
      details: { referralNumber: referral.referral_number, externalStatus: referral.external_status, externalRegistryRef: referral.external_registry_ref },
      req,
    });
    res.json({ referral });
  } catch (err) {
    next(err);
  }
});

/* ================================================================== *
 * MODULE 5 — APPEAL RECEIVING-COURT TRANSFERS (hierarchy validated)
 * ================================================================== */

const TRANSFER_SELECT = `
  SELECT t.*,
    fc.name_so AS from_court_name_so, fc.name_en AS from_court_name_en,
    tc.name_so AS to_court_name_so, tc.name_en AS to_court_name_en,
    u.full_name_so AS transferred_by_name_so, u.full_name_en AS transferred_by_name_en
  FROM appeal_transfers t
  JOIN courts fc ON fc.id = t.from_court_id
  JOIN courts tc ON tc.id = t.to_court_id
  JOIN users u ON u.id = t.transferred_by_id
`;

function mapTransfer(row: Record<string, unknown>) {
  return {
    id: String(row.id),
    appeal_id: String(row.appeal_id),
    from_court_id: String(row.from_court_id),
    from_court_name_so: String(row.from_court_name_so),
    from_court_name_en: String(row.from_court_name_en),
    to_court_id: String(row.to_court_id),
    to_court_name_so: String(row.to_court_name_so),
    to_court_name_en: String(row.to_court_name_en),
    transferred_by_id: String(row.transferred_by_id),
    transferred_by_name_so: String(row.transferred_by_name_so),
    transferred_by_name_en: String(row.transferred_by_name_en),
    reason: String(row.reason),
    transferred_at: new Date(row.transferred_at as string).toISOString(),
    is_demo_data: Boolean(row.is_demo_data),
  };
}

/** GET /appeals/:id/transfers — receiving-court transfer history. */
appealsRouter.get('/:id/transfers', requirePermission('appeals:view'), async (req: Request, res: Response, next: NextFunction) => {
  try {
    const pool = getPool();
    const appealRes = await pool.query(`${APPEAL_SELECT} WHERE a.id = $1`, [req.params.id]);
    if (appealRes.rows.length === 0) {
      res.status(404).json({ error: 'NOT_FOUND', message: 'Appeal not found.' });
      return;
    }
    const row = appealRes.rows[0];
    const grants = await getActiveGrantCaseIds(req.user!.id);
    if (isConfidentialHidden(req.user!, ctxFromAppealRow(row), grants)) {
      await denyAndAudit(req, res, {
        action: 'APPEAL_TRANSFER_HISTORY_DENIED',
        entityType: 'appeal',
        entityId: req.params.id,
        reason: 'This appeal belongs to a confidential case sealed from your account.',
      });
      return;
    }
    const transfers = await pool.query(`${TRANSFER_SELECT} WHERE t.appeal_id = $1 ORDER BY t.transferred_at ASC`, [req.params.id]);
    res.json({ transfers: transfers.rows.map(mapTransfer) });
  } catch (err) {
    next(err);
  }
});

const transferSchema = z.object({
  to_court_id: z.string().uuid(),
  reason: z.string().min(10).max(3000),
});

/** POST /appeals/:id/transfer — escalate an appeal to a higher regional court. */
appealsRouter.post('/:id/transfer', requirePermission('appeals:adjudicate'), async (req: Request, res: Response, next: NextFunction) => {
  try {
    if (!isJudicialOfficerRole(req.user!.role)) {
      await denyAndAudit(req, res, {
        action: 'APPEAL_TRANSFER_DENIED',
        entityType: 'appeal',
        entityId: req.params.id,
        reason: 'Only an authorized judicial officer may authorise an appeal transfer.',
      });
      return;
    }
    const parsed = transferSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({
        error: 'VALIDATION_ERROR',
        message: 'A receiving court and a written transfer reason (at least 10 characters) are required.',
        details: parsed.error.issues,
      });
      return;
    }
    const pool = getPool();
    const appealRes = await pool.query(`${APPEAL_SELECT} WHERE a.id = $1`, [req.params.id]);
    if (appealRes.rows.length === 0) {
      res.status(404).json({ error: 'NOT_FOUND', message: 'Appeal not found.' });
      return;
    }
    const row = appealRes.rows[0];
    const grants = await getActiveGrantCaseIds(req.user!.id);
    if (isConfidentialHidden(req.user!, ctxFromAppealRow(row), grants)) {
      await denyAndAudit(req, res, {
        action: 'APPEAL_TRANSFER_DENIED',
        entityType: 'appeal',
        entityId: req.params.id,
        reason: 'This appeal belongs to a confidential case sealed from your account.',
      });
      return;
    }
    if (!canAdjudicateAppeal(req.user!, { appellate_court_id: String(row.appellate_court_id), assigned_judge_id: (row.assigned_judge_id as string | null) ?? null })) {
      await denyAndAudit(req, res, {
        action: 'APPEAL_TRANSFER_DENIED',
        entityType: 'appeal',
        entityId: String(row.id),
        reason: 'Appeal transfers may only be authorized by the court currently seized of the appeal (or the Chief Justice).',
        details: { actorCourt: req.user!.court_id, appellateCourt: row.appellate_court_id },
      });
      return;
    }
    if (String(row.status).startsWith('decided_') || row.status === 'withdrawn') {
      res.status(409).json({ error: 'APPEAL_DECIDED', message: 'A decided or withdrawn appeal cannot be transferred.' });
      return;
    }
    if (String(parsed.data.to_court_id) === String(row.appellate_court_id)) {
      res.status(400).json({ error: 'VALIDATION_ERROR', message: 'The appeal is already before the selected court.' });
      return;
    }
    const courtRes = await pool.query('SELECT * FROM courts WHERE id = $1', [parsed.data.to_court_id]);
    if (courtRes.rows.length === 0) {
      res.status(400).json({ error: 'VALIDATION_ERROR', message: 'Receiving court does not exist.' });
      return;
    }
    const target = courtRes.rows[0];
    if (target.court_level === 'supreme_court_external' || target.jurisdiction_scope === 'national_external') {
      res.status(400).json({
        error: 'SUPREME_COURT_RESTRICTION',
        message: 'Appeals cannot be transferred to the external National Supreme Court in this regional system. Use the authorized Supreme Court referral workflow.',
      });
      return;
    }
    if (!target.controlled_by_regional_admin) {
      res.status(400).json({ error: 'VALIDATION_ERROR', message: 'The receiving court is not administered by the regional judiciary.' });
      return;
    }
    const targetRank = courtLevelRank(String(target.court_level));
    const currentRank = courtLevelRank(String(row.appellate_level));
    const originRank = courtLevelRank(String(row.originating_level));
    if (targetRank <= originRank) {
      res.status(400).json({
        error: 'INVALID_HIERARCHY',
        message: 'The receiving court must rank above the originating court.',
      });
      return;
    }
    if (targetRank < currentRank) {
      res.status(400).json({
        error: 'INVALID_HIERARCHY',
        message: 'An appeal cannot be transferred down to a lower court tier.',
      });
      return;
    }
    const inserted = await pool.query(
      `INSERT INTO appeal_transfers (appeal_id, from_court_id, to_court_id, transferred_by_id, reason, is_demo_data)
       VALUES ($1,$2,$3,$4,$5,TRUE) RETURNING id`,
      [row.id, row.appellate_court_id, parsed.data.to_court_id, req.user!.id, parsed.data.reason.trim()]
    );
    await pool.query('UPDATE appeals SET appellate_court_id = $1, updated_at = NOW() WHERE id = $2', [
      parsed.data.to_court_id,
      row.id,
    ]);
    const transfers = await pool.query(`${TRANSFER_SELECT} WHERE t.id = $1`, [inserted.rows[0].id]);
    const transfer = mapTransfer(transfers.rows[0]);
    await recordAuditEvent({
      actorId: req.user!.id,
      actorUsername: req.user!.username,
      actorRole: req.user!.role,
      action: 'APPEAL_TRANSFERRED',
      entityType: 'appeal',
      entityId: String(row.id),
      outcome: 'SUCCESS',
      details: {
        appealNumber: row.appeal_number,
        fromCourt: transfer.from_court_name_en,
        toCourt: transfer.to_court_name_en,
        reason: transfer.reason,
      },
      req,
    });
    await recordCaseEvent({
      caseId: String(row.original_case_id),
      eventType: 'appeal_transfer',
      actor: actorFrom(req.user!),
      summarySo: `Racfaan loo gudbiyay ${transfer.to_court_name_so}`,
      summaryEn: `Appeal transferred to ${transfer.to_court_name_en}`,
      details: {
        appeal_number: row.appeal_number,
        from_court: transfer.from_court_name_en,
        to_court: transfer.to_court_name_en,
        reason: transfer.reason,
      },
    });
    const refreshed = await pool.query(`${APPEAL_SELECT} WHERE a.id = $1`, [row.id]);
    res.status(201).json({ transfer, appeal: mapAppeal(refreshed.rows[0], true) });
  } catch (err) {
    next(err);
  }
});
