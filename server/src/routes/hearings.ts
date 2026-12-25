import { Router, type Request, type Response, type NextFunction } from 'express';
import { z } from 'zod';
import { requireAuth, requirePermission, denyAndAudit } from '../middleware/auth.js';
import { getPool } from '../db/postgres.js';
import { recordAuditEvent } from '../security/audit.js';
import { dateOnly, getActiveGrantCaseIds, isConfidentialHidden, isPrivilegedForCase, timeOnly } from '../security/guards.js';

export const hearingsRouter = Router();
hearingsRouter.use(requireAuth);

const HEARING_SELECT = `
  SELECT h.*,
    cs.case_number, cs.title_so AS case_title_so, cs.title_en AS case_title_en,
    cs.confidentiality_level AS case_confidentiality, cs.assigned_judge_id AS case_assigned_judge_id,
    c.name_so AS court_name_so, c.name_en AS court_name_en,
    j.full_name_so AS presiding_judge_name_so, j.full_name_en AS presiding_judge_name_en
  FROM hearings h
  JOIN cases cs ON cs.id = h.case_id
  JOIN courts c ON c.id = h.court_id
  JOIN users j ON j.id = h.presiding_judge_id
`;

function mapHearing(row: Record<string, unknown>, privileged: boolean) {
  const restricted = row.case_confidentiality && row.case_confidentiality !== 'public_record' && !privileged;
  return {
    id: String(row.id),
    hearing_code: String(row.hearing_code),
    case_id: String(row.case_id),
    case_number: restricted ? '[Restricted DEMO]' : String(row.case_number),
    case_title_so: restricted ? '[Xaddidan — fasax ayaa loo baahan yahay]' : String(row.case_title_so),
    case_title_en: restricted ? '[Restricted — authorization required]' : String(row.case_title_en),
    case_confidentiality: row.case_confidentiality,
    court_id: String(row.court_id),
    court_name_so: (row.court_name_so as string | null) ?? undefined,
    court_name_en: (row.court_name_en as string | null) ?? undefined,
    courtroom: String(row.courtroom),
    presiding_judge_id: String(row.presiding_judge_id),
    presiding_judge_name_so: (row.presiding_judge_name_so as string | null) ?? undefined,
    presiding_judge_name_en: (row.presiding_judge_name_en as string | null) ?? undefined,
    scheduled_date: dateOnly(row.scheduled_date),
    scheduled_time: timeOnly(row.scheduled_time),
    duration_minutes: Number(row.duration_minutes),
    hearing_type: row.hearing_type,
    status: row.status,
    procedural_minutes: restricted ? null : ((row.procedural_minutes as string | null) ?? null),
    recorded_by_id: row.recorded_by_id ? String(row.recorded_by_id) : null,
    is_demo_data: Boolean(row.is_demo_data),
    created_at: row.created_at ? new Date(row.created_at as string).toISOString() : '',
    updated_at: row.updated_at ? new Date(row.updated_at as string).toISOString() : '',
  };
}

const createSchema = z.object({
  case_id: z.string().uuid(),
  courtroom: z.string().min(1).max(120),
  presiding_judge_id: z.string().uuid(),
  scheduled_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  scheduled_time: z.string().regex(/^\d{2}:\d{2}(:\d{2})?$/),
  duration_minutes: z.number().int().min(15).max(480).default(60),
  hearing_type: z.enum(['first_hearing', 'evidence_session', 'plea_hearing', 'judgment_delivery', 'appellate_review', 'case_management']),
  procedural_minutes: z.string().max(8000).nullable().optional(),
});

async function findCourtroomConflict(
  courtId: string,
  courtroom: string,
  date: string,
  time: string,
  durationMinutes: number,
  excludeId?: string
): Promise<boolean> {
  const pool = getPool();
  const startTime = time.length === 5 ? `${time}:00` : time;
  const res = await pool.query(
    `SELECT id FROM hearings
     WHERE court_id = $1 AND courtroom = $2 AND scheduled_date = $3
       AND status IN ('scheduled','completed')
       AND ($4::time) < (scheduled_time + (duration_minutes || ' minutes')::interval)
       AND (($4::time) + ($5 || ' minutes')::interval) > scheduled_time
       ${excludeId ? 'AND id <> $6' : ''}`,
    excludeId ? [courtId, courtroom, date, startTime, String(durationMinutes), excludeId] : [courtId, courtroom, date, startTime, String(durationMinutes)]
  );
  return res.rows.length > 0;
}

hearingsRouter.get('/', requirePermission('hearings:view'), async (req: Request, res: Response, next: NextFunction) => {
  try {
    const pool = getPool();
    const grants = await getActiveGrantCaseIds(req.user!.id);
    const params: unknown[] = [];
    const clauses: string[] = [];
    if (typeof req.query.status === 'string' && req.query.status && req.query.status !== 'all') {
      params.push(req.query.status);
      clauses.push(`h.status = $${params.length}`);
    }
    if (typeof req.query.court_id === 'string' && req.query.court_id) {
      params.push(req.query.court_id);
      clauses.push(`h.court_id = $${params.length}`);
    }
    if (typeof req.query.case_id === 'string' && req.query.case_id) {
      params.push(req.query.case_id);
      clauses.push(`h.case_id = $${params.length}`);
    }
    if (typeof req.query.upcoming === 'string' && req.query.upcoming === 'true') {
      clauses.push(`h.status = 'scheduled' AND h.scheduled_date >= CURRENT_DATE`);
    }
    const where = clauses.length ? `WHERE ${clauses.join(' AND ')}` : '';
    const resDb = await pool.query(`${HEARING_SELECT} ${where} ORDER BY h.scheduled_date ASC, h.scheduled_time ASC LIMIT 200`, params);
    const hearings = resDb.rows
      .filter((r: Record<string, unknown>) => !isConfidentialHidden(req.user!, {
        confidentiality_level: String(r.case_confidentiality),
        assigned_judge_id: (r.case_assigned_judge_id as string | null) ?? (r.presiding_judge_id as string),
        id: String(r.case_id),
      }, grants))
      .map((r: Record<string, unknown>) => mapHearing(r, isPrivilegedForCase(req.user!, {
        confidentiality_level: String(r.case_confidentiality),
        assigned_judge_id: (r.case_assigned_judge_id as string | null) ?? null,
        id: String(r.case_id),
      }, grants)));
    res.json({ hearings });
  } catch (err) {
    next(err);
  }
});

hearingsRouter.post('/', requirePermission('hearings:schedule'), async (req: Request, res: Response, next: NextFunction) => {
  try {
    const parsed = createSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'VALIDATION_ERROR', message: 'Invalid hearing data.', details: parsed.error.issues });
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
        action: 'HEARING_SCHEDULE_DENIED',
        entityType: 'case',
        entityId: String(kase.id),
        reason: 'This case is confidential and sealed from your account.',
      });
      return;
    }

    const judgeRes = await pool.query('SELECT role, status FROM users WHERE id = $1', [d.presiding_judge_id]);
    if (judgeRes.rows.length === 0 || !['judge', 'chief_justice'].includes(judgeRes.rows[0].role)) {
      res.status(400).json({ error: 'VALIDATION_ERROR', message: 'Presiding officer must be an authorized Judge or Chief Justice.' });
      return;
    }

    const courtId = String(kase.court_id);
    if (await findCourtroomConflict(courtId, d.courtroom, d.scheduled_date, d.scheduled_time, d.duration_minutes)) {
      await recordAuditEvent({
        actorId: req.user!.id,
        actorUsername: req.user!.username,
        actorRole: req.user!.role,
        action: 'HEARING_CONFLICT',
        entityType: 'hearing',
        entityId: null,
        outcome: 'WARNING',
        details: { courtId, courtroom: d.courtroom, date: d.scheduled_date, time: d.scheduled_time },
        req,
      });
      res.status(409).json({
        error: 'COURTROOM_CONFLICT',
        message: 'This courtroom is already booked at that date and time. Please choose another slot or courtroom.',
      });
      return;
    }

    const year = new Date().getFullYear();
    const seq = await pool.query('SELECT COUNT(*)::int AS c FROM hearings');
    const hearingCode = `HRG-${year}-${String(Number(seq.rows[0].c) + 1).padStart(4, '0')}`;

    const inserted = await pool.query(
      `INSERT INTO hearings (
         hearing_code, case_id, court_id, courtroom, presiding_judge_id,
         scheduled_date, scheduled_time, duration_minutes, hearing_type, status,
         procedural_minutes, recorded_by_id, is_demo_data
       ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,'scheduled',$10,$11,TRUE) RETURNING id`,
      [
        hearingCode,
        d.case_id,
        courtId,
        d.courtroom,
        d.presiding_judge_id,
        d.scheduled_date,
        d.scheduled_time,
        d.duration_minutes,
        d.hearing_type,
        d.procedural_minutes ?? null,
        d.procedural_minutes ? req.user!.id : null,
      ]
    );
    const fetched = await pool.query(`${HEARING_SELECT} WHERE h.id = $1`, [inserted.rows[0].id]);
    const hearing = mapHearing(fetched.rows[0], true);
    await recordAuditEvent({
      actorId: req.user!.id,
      actorUsername: req.user!.username,
      actorRole: req.user!.role,
      action: 'HEARING_SCHEDULED',
      entityType: 'hearing',
      entityId: hearing.id,
      outcome: 'SUCCESS',
      details: { hearingCode, caseNumber: hearing.case_number, date: hearing.scheduled_date, courtroom: hearing.courtroom },
      req,
    });
    res.status(201).json({ hearing });
  } catch (err) {
    next(err);
  }
});

hearingsRouter.patch('/:id', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const pool = getPool();
    const existing = await pool.query(`${HEARING_SELECT} WHERE h.id = $1`, [req.params.id]);
    if (existing.rows.length === 0) {
      res.status(404).json({ error: 'NOT_FOUND', message: 'Hearing not found.' });
      return;
    }
    const current = existing.rows[0];
    const grants = await getActiveGrantCaseIds(req.user!.id);
    if (isConfidentialHidden(req.user!, {
      confidentiality_level: String(current.case_confidentiality),
      assigned_judge_id: (current.case_assigned_judge_id as string | null) ?? null,
      id: String(current.case_id),
    }, grants)) {
      await denyAndAudit(req, res, {
        action: 'HEARING_ACCESS_DENIED',
        entityType: 'hearing',
        entityId: String(current.id),
        reason: 'This hearing belongs to a confidential case sealed from your account.',
      });
      return;
    }

    const body = req.body ?? {};
    const wantsMinutes = typeof body.procedural_minutes === 'string';
    const isReschedule = ['scheduled_date', 'scheduled_time', 'courtroom', 'duration_minutes'].some((k) => body[k] !== undefined);
    const isStatusChange = body.status !== undefined;

    if (wantsMinutes && req.user!.role !== 'court_clerk' && req.user!.role !== 'court_admin' && req.user!.role !== 'judge' && req.user!.role !== 'chief_justice') {
      await denyAndAudit(req, res, { action: 'HEARING_MINUTES_DENIED', entityType: 'hearing', entityId: String(current.id), reason: 'Your role may not record procedural hearing minutes.' });
      return;
    }
    if (isReschedule && !(req.user!.role === 'court_clerk' || req.user!.role === 'court_admin' || req.user!.role === 'judge' || req.user!.role === 'chief_justice')) {
      await denyAndAudit(req, res, { action: 'HEARING_UPDATE_DENIED', entityType: 'hearing', entityId: String(current.id), reason: 'Your role may not reschedule hearings.' });
      return;
    }

    const newDate = typeof body.scheduled_date === 'string' ? body.scheduled_date : dateOnly(current.scheduled_date);
    const newTime = typeof body.scheduled_time === 'string' ? body.scheduled_time : timeOnly(current.scheduled_time);
    const newCourtroom = typeof body.courtroom === 'string' ? body.courtroom : String(current.courtroom);
    const newDuration = typeof body.duration_minutes === 'number' ? body.duration_minutes : Number(current.duration_minutes);

    if (isReschedule && await findCourtroomConflict(String(current.court_id), newCourtroom, newDate, newTime, newDuration, String(current.id))) {
      res.status(409).json({ error: 'COURTROOM_CONFLICT', message: 'This courtroom is already booked at that date and time.' });
      return;
    }

    const updates: string[] = [];
    const values: unknown[] = [];
    const push = (col: string, val: unknown) => {
      values.push(val);
      updates.push(`${col} = $${values.length}`);
    };
    if (typeof body.scheduled_date === 'string') push('scheduled_date', body.scheduled_date);
    if (typeof body.scheduled_time === 'string') push('scheduled_time', body.scheduled_time);
    if (typeof body.courtroom === 'string') push('courtroom', body.courtroom);
    if (typeof body.duration_minutes === 'number') push('duration_minutes', body.duration_minutes);
    if (body.hearing_type && ['first_hearing', 'evidence_session', 'plea_hearing', 'judgment_delivery', 'appellate_review', 'case_management'].includes(body.hearing_type)) push('hearing_type', body.hearing_type);
    if (body.status && ['scheduled', 'completed', 'adjourned', 'cancelled'].includes(body.status)) push('status', body.status);
    if (wantsMinutes) {
      push('procedural_minutes', body.procedural_minutes);
      push('recorded_by_id', req.user!.id);
    }
    if (updates.length === 0) {
      res.status(400).json({ error: 'VALIDATION_ERROR', message: 'No editable fields supplied.' });
      return;
    }
    values.push(req.params.id);
    if (isStatusChange || isReschedule || wantsMinutes) {
      // Schedule changes need hearings:schedule or record-minutes authority; already role-checked above.
    }
    void isStatusChange;
    await pool.query(`UPDATE hearings SET ${updates.join(', ')}, updated_at = NOW() WHERE id = $${values.length}`, values);
    const fetched = await pool.query(`${HEARING_SELECT} WHERE h.id = $1`, [req.params.id]);
    const row = fetched.rows[0];
    const hearing = mapHearing(row, isPrivilegedForCase(req.user!, {
      confidentiality_level: String(row.case_confidentiality),
      assigned_judge_id: (row.case_assigned_judge_id as string | null) ?? null,
      id: String(row.case_id),
    }, grants));
    await recordAuditEvent({
      actorId: req.user!.id,
      actorUsername: req.user!.username,
      actorRole: req.user!.role,
      action: wantsMinutes ? 'HEARING_MINUTES_RECORDED' : 'HEARING_UPDATED',
      entityType: 'hearing',
      entityId: hearing.id,
      outcome: 'SUCCESS',
      details: { hearingCode: hearing.hearing_code, changedFields: updates.map((u) => u.split('=')[0].trim()) },
      req,
    });
    res.json({ hearing });
  } catch (err) {
    next(err);
  }
});
