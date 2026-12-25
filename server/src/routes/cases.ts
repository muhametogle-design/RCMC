import { Router, type Request, type Response, type NextFunction } from 'express';
import { z } from 'zod';
import { hasPermission, ROLE_DEFINITIONS } from '@rcms/shared';
import { requireAuth, requirePermission, denyAndAudit } from '../middleware/auth.js';
import { getPool } from '../db/postgres.js';
import { recordAuditEvent } from '../security/audit.js';
import { dateOnly, getActiveGrantCaseIds, isConfidentialHidden, isPrivilegedForCase, redactCaseIfNeeded } from '../security/guards.js';
import { mapDocument } from './documents.js';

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
    const seqRes = await pool.query('SELECT COUNT(*)::int AS c FROM cases WHERE court_id = $1', [d.court_id]);
    const caseNumber = `RCMS/${courtCode}/${year}/${String(Number(seqRes.rows[0].c) + 1).padStart(4, '0')}`;

    const inserted = await pool.query(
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
    const body = req.body ?? {};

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
