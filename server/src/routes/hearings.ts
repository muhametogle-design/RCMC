import { Router, type Request, type Response, type NextFunction } from 'express';
import { z } from 'zod';
import { requireAuth, requirePermission, denyAndAudit } from '../middleware/auth.js';
import { canMutateCase, hasRegionWideReadAccess } from '../security/courtScope.js';
import { getPool } from '../db/postgres.js';
import { recordAuditEvent } from '../security/audit.js';
import { dateOnly, getActiveGrantCaseIds, isConfidentialHidden, isPrivilegedForCase, timeOnly } from '../security/guards.js';
import { actorFrom, recordCaseEvent } from '../services/caseWorkflow.js';

export const hearingsRouter = Router();
hearingsRouter.use(requireAuth);

/** Start time + duration → end time (HH:MM), used by the schedule/conflict views. */
export function hearingEndTime(startTime: string, durationMinutes: number): string {
  const [h, m] = timeOnly(startTime).split(':').map((v) => Number(v) || 0);
  const total = h * 60 + m + Math.max(0, durationMinutes || 0);
  const hh = Math.floor((total % (24 * 60)) / 60);
  const mm = total % 60;
  return `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
}

function normaliseAttendance(value: unknown): Array<{ role: string; name: string; present: boolean }> | null {
  if (!Array.isArray(value)) return null;
  return value
    .filter((entry): entry is Record<string, unknown> => Boolean(entry && typeof entry === 'object'))
    .slice(0, 40)
    .map((entry) => ({
      role: String(entry.role ?? 'party').slice(0, 60),
      name: String(entry.name ?? '').slice(0, 200),
      present: Boolean(entry.present),
    }));
}

export const HEARING_SELECT = `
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

export function mapHearing(row: Record<string, unknown>, privileged: boolean) {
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
    scheduled_end_time: hearingEndTime(timeOnly(row.scheduled_time), Number(row.duration_minutes)),
    attendance: restricted ? null : (normaliseAttendance(row.attendance_json) ?? null),
    outcome_notes: restricted ? null : ((row.outcome_notes as string | null) ?? null),
    adjournment_reason: restricted ? null : ((row.adjournment_reason as string | null) ?? null),
    next_hearing_id: row.next_hearing_id ? String(row.next_hearing_id) : null,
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

export interface ScheduleConflictItem {
  id: string;
  hearing_code: string;
  courtroom: string;
  scheduled_date: string;
  scheduled_time: string;
  scheduled_end_time: string;
  judge_name_en: string;
  judge_name_so: string;
}

export interface ScheduleConflicts {
  courtroom: ScheduleConflictItem[];
  judge: ScheduleConflictItem[];
}

/**
 * Detect courtroom and presiding-judge double bookings for a proposed slot.
 * A slot clashes when it overlaps an existing scheduled/completed hearing either
 * in the same courtroom or for the same judicial officer.
 */
async function findScheduleConflicts(
  courtId: string,
  courtroom: string,
  judgeId: string | null,
  date: string,
  time: string,
  durationMinutes: number,
  excludeId?: string
): Promise<ScheduleConflicts> {
  const pool = getPool();
  const startTime = time.length === 5 ? `${time}:00` : time;
  const params: unknown[] = [date, startTime, String(durationMinutes), courtId, courtroom, judgeId];
  let exclude = '';
  if (excludeId) {
    params.push(excludeId);
    exclude = `AND h.id <> $${params.length}`;
  }
  const res = await pool.query(
    `SELECT h.id, h.hearing_code, h.courtroom, h.scheduled_date, h.scheduled_time, h.duration_minutes,
            h.court_id, h.presiding_judge_id,
            j.full_name_en AS judge_name_en, j.full_name_so AS judge_name_so
     FROM hearings h JOIN users j ON j.id = h.presiding_judge_id
     WHERE h.status IN ('scheduled','completed')
       AND h.scheduled_date = $1
       AND ($2::time) < (h.scheduled_time + (h.duration_minutes || ' minutes')::interval)
       AND (($2::time) + ($3 || ' minutes')::interval) > h.scheduled_time
       AND ((h.court_id = $4 AND h.courtroom = $5) OR ($6::uuid IS NOT NULL AND h.presiding_judge_id = $6::uuid))
       ${exclude}
     ORDER BY h.scheduled_time ASC`,
    params
  );
  const courtroomConflicts: ScheduleConflictItem[] = [];
  const judgeConflicts: ScheduleConflictItem[] = [];
  for (const row of res.rows) {
    const item: ScheduleConflictItem = {
      id: String(row.id),
      hearing_code: String(row.hearing_code),
      courtroom: String(row.courtroom),
      scheduled_date: dateOnly(row.scheduled_date),
      scheduled_time: timeOnly(row.scheduled_time),
      scheduled_end_time: hearingEndTime(timeOnly(row.scheduled_time), Number(row.duration_minutes)),
      judge_name_en: String(row.judge_name_en ?? ''),
      judge_name_so: String(row.judge_name_so ?? ''),
    };
    if (String(row.court_id) === String(courtId) && String(row.courtroom) === String(courtroom)) {
      courtroomConflicts.push(item);
    }
    if (judgeId && String(row.presiding_judge_id) === String(judgeId)) judgeConflicts.push(item);
  }
  return { courtroom: courtroomConflicts, judge: judgeConflicts };
}

const conflictsQuerySchema = z.object({
  court_id: z.string().uuid(),
  courtroom: z.string().min(1).max(120),
  presiding_judge_id: z.string().uuid().optional(),
  scheduled_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  scheduled_time: z.string().regex(/^\d{2}:\d{2}(:\d{2})?$/),
  duration_minutes: z.coerce.number().int().min(15).max(480),
  exclude_hearing_id: z.string().uuid().optional(),
});

/** GET /hearings/conflicts — preview courtroom and judge conflicts before scheduling. */
hearingsRouter.get('/conflicts', requirePermission('hearings:view'), async (req: Request, res: Response, next: NextFunction) => {
  try {
    const parsed = conflictsQuerySchema.safeParse(req.query);
    if (!parsed.success) {
      res.status(400).json({ error: 'VALIDATION_ERROR', message: 'Invalid conflict query parameters.', details: parsed.error.issues });
      return;
    }
    const d = parsed.data;
    const conflicts = await findScheduleConflicts(
      d.court_id,
      d.courtroom,
      d.presiding_judge_id ?? null,
      d.scheduled_date,
      d.scheduled_time,
      d.duration_minutes,
      d.exclude_hearing_id
    );
    res.json({ conflicts, hasCourtroomConflict: conflicts.courtroom.length > 0, hasJudgeConflict: conflicts.judge.length > 0 });
  } catch (err) {
    next(err);
  }
});

interface Queryable {
  query: (text: string, values?: unknown[]) => Promise<{ rows: any[] }>;
}

export class ScheduleConflictError extends Error {
  constructor(public readonly conflicts: ScheduleConflicts) {
    super('SCHEDULE_CONFLICT');
  }
}

/**
 * Serialize scheduling for a courtroom/date and a judge/date inside one transaction so two
 * concurrent requests cannot both pass the conflict check and double-book the slot.
 */
async function withScheduleLocks<T>(
  courtId: string,
  courtroom: string,
  judgeId: string,
  date: string,
  fn: (client: Queryable) => Promise<T>
): Promise<T> {
  const pool = getPool();
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const keys = [`hearing-room:${courtId}:${courtroom.toLowerCase()}:${date}`, `hearing-judge:${judgeId}:${date}`].sort();
    for (const key of keys) {
      await client.query('SELECT pg_advisory_xact_lock(hashtext($1))', [key]);
    }
    const result = await fn(client as unknown as Queryable);
    await client.query('COMMIT');
    return result;
  } catch (err) {
    await client.query('ROLLBACK').catch(() => undefined);
    throw err;
  } finally {
    client.release();
  }
}

async function nextHearingCode(db: Queryable = getPool() as unknown as Queryable): Promise<string> {
  const pool = db;
  const year = new Date().getFullYear();
  // Derive the next sequence from the highest existing code suffix (COUNT would collide
  // with the seeded HRG-YYYY-00xx series once hearings are deleted or imported).
  const seq = await pool.query(
    `SELECT COALESCE(MAX(split_part(hearing_code, '-', 3)::int), 0)::int AS n
     FROM hearings WHERE hearing_code ~ '^HRG-[0-9]{4}-[0-9]+$'`
  );
  return `HRG-${year}-${String(Number(seq.rows[0].n) + 1).padStart(4, '0')}`;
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
    // Read isolation: hearings are visible only for cases in the caller's court, cases
    // assigned to the caller, or explicitly authorized cases.
    if (!hasRegionWideReadAccess(req.user!)) {
      params.push(req.user!.court_id);
      const courtParam = `$${params.length}`;
      params.push(req.user!.id);
      const judgeParam = `$${params.length}`;
      params.push(req.user!.id);
      const grantParam = `$${params.length}`;
      clauses.push(
        `(h.court_id = ${courtParam} OR cs.assigned_judge_id = ${judgeParam} OR EXISTS (
           SELECT 1 FROM case_confidential_access g
           WHERE g.case_id = h.case_id AND g.user_id = ${grantParam} AND g.revoked_at IS NULL))`
      );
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

    if (!canMutateCase(req.user!, { court_id: String(kase.court_id), assigned_judge_id: kase.assigned_judge_id ?? null })) {
      await denyAndAudit(req, res, {
        action: 'HEARING_SCHEDULE_DENIED',
        entityType: 'case',
        entityId: String(kase.id),
        reason: 'Hearings may only be scheduled for cases of your own court or cases assigned to you (the Chief Justice may schedule region-wide).',
        details: { actorCourt: req.user!.court_id, caseCourt: kase.court_id },
      });
      return;
    }

    const judgeRes = await pool.query('SELECT role, status FROM users WHERE id = $1', [d.presiding_judge_id]);
    if (judgeRes.rows.length === 0 || !['judge', 'chief_justice'].includes(judgeRes.rows[0].role)) {
      res.status(400).json({ error: 'VALIDATION_ERROR', message: 'Presiding officer must be an authorized Judge or Chief Justice.' });
      return;
    }
    const presidingCourt = await pool.query('SELECT court_id FROM users WHERE id = $1', [d.presiding_judge_id]);
    if (!presidingCourt.rows[0]?.court_id || String(presidingCourt.rows[0].court_id) !== String(kase.court_id)) {
      res.status(400).json({ error: 'JUDGE_COURT_MISMATCH', message: 'The presiding judge must belong to the court that owns the case.' });
      return;
    }

    const courtId = String(kase.court_id);
    const conflicts = await findScheduleConflicts(
      courtId,
      d.courtroom,
      d.presiding_judge_id,
      d.scheduled_date,
      d.scheduled_time,
      d.duration_minutes
    );
    if (conflicts.courtroom.length > 0 || conflicts.judge.length > 0) {
      await recordAuditEvent({
        actorId: req.user!.id,
        actorUsername: req.user!.username,
        actorRole: req.user!.role,
        action: 'HEARING_CONFLICT',
        entityType: 'hearing',
        entityId: null,
        outcome: 'WARNING',
        details: {
          courtId,
          courtroom: d.courtroom,
          date: d.scheduled_date,
          time: d.scheduled_time,
          courtroomConflicts: conflicts.courtroom.length,
          judgeConflicts: conflicts.judge.length,
        },
        req,
      });
      if (conflicts.courtroom.length > 0) {
        res.status(409).json({
          error: 'COURTROOM_CONFLICT',
          message: 'This courtroom is already booked at that date and time. Please choose another slot or courtroom.',
          conflicts,
        });
        return;
      }
      res.status(409).json({
        error: 'JUDGE_CONFLICT',
        message: 'The presiding judge already has a hearing at that date and time. Please choose another judge or slot.',
        conflicts,
      });
      return;
    }

    // Re-check and insert under per-slot advisory locks; the pre-check above is only a fast path.
    let hearingCode = '';
    let insertedId = '';
    try {
      await withScheduleLocks(courtId, d.courtroom, d.presiding_judge_id, d.scheduled_date, async (client) => {
        const lockedConflicts = await findScheduleConflicts(
          courtId,
          d.courtroom,
          d.presiding_judge_id,
          d.scheduled_date,
          d.scheduled_time,
          d.duration_minutes
        );
        if (lockedConflicts.courtroom.length > 0 || lockedConflicts.judge.length > 0) {
          throw new ScheduleConflictError(lockedConflicts);
        }
        hearingCode = await nextHearingCode(client);
        const ins = await client.query(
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
        insertedId = String(ins.rows[0].id);
      });
    } catch (lockErr) {
      if (lockErr instanceof ScheduleConflictError) {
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
          error: lockErr.conflicts.courtroom.length > 0 ? 'COURTROOM_CONFLICT' : 'JUDGE_CONFLICT',
          message:
            lockErr.conflicts.courtroom.length > 0
              ? 'This courtroom is already booked at that date and time. Please choose another slot or courtroom.'
              : 'The presiding judge already has a hearing at that date and time. Please choose another judge or slot.',
          conflicts: lockErr.conflicts,
        });
        return;
      }
      throw lockErr;
    }
    const inserted = { rows: [{ id: insertedId }] };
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
    await recordCaseEvent({
      caseId: hearing.case_id,
      eventType: 'hearing',
      actor: actorFrom(req.user!),
      summarySo: `Dhageysi la qorsheeyay (${hearingCode})`,
      summaryEn: `Hearing scheduled (${hearingCode})`,
      details: {
        hearing_code: hearingCode,
        date: hearing.scheduled_date,
        start_time: hearing.scheduled_time,
        end_time: hearing.scheduled_end_time,
        courtroom: hearing.courtroom,
      },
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
    if (!canMutateCase(req.user!, { court_id: String(current.court_id), assigned_judge_id: (current.case_assigned_judge_id as string | null) ?? null })) {
      await denyAndAudit(req, res, {
        action: 'HEARING_UPDATE_DENIED',
        entityType: 'hearing',
        entityId: String(current.id),
        reason: 'Hearings may only be amended by the court that owns the case, its assigned judge, or the Chief Justice.',
        details: { actorCourt: req.user!.court_id, hearingCourt: current.court_id },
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

    if (isReschedule) {
      const conflicts = await findScheduleConflicts(
        String(current.court_id),
        newCourtroom,
        String(current.presiding_judge_id),
        newDate,
        newTime,
        newDuration,
        String(current.id)
      );
      if (conflicts.courtroom.length > 0) {
        res.status(409).json({ error: 'COURTROOM_CONFLICT', message: 'This courtroom is already booked at that date and time.', conflicts });
        return;
      }
      if (conflicts.judge.length > 0) {
        res.status(409).json({ error: 'JUDGE_CONFLICT', message: 'The presiding judge already has a hearing at that date and time.', conflicts });
        return;
      }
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
    if (isReschedule) {
      try {
        await withScheduleLocks(String(current.court_id), newCourtroom, String(current.presiding_judge_id), newDate, async (client) => {
          const locked = await findScheduleConflicts(
            String(current.court_id),
            newCourtroom,
            String(current.presiding_judge_id),
            newDate,
            newTime,
            newDuration,
            String(current.id)
          );
          if (locked.courtroom.length > 0 || locked.judge.length > 0) throw new ScheduleConflictError(locked);
          await client.query(`UPDATE hearings SET ${updates.join(', ')}, updated_at = NOW() WHERE id = $${values.length}`, values);
        });
      } catch (lockErr) {
        if (lockErr instanceof ScheduleConflictError) {
          res.status(409).json({
            error: lockErr.conflicts.courtroom.length > 0 ? 'COURTROOM_CONFLICT' : 'JUDGE_CONFLICT',
            message: 'The new hearing slot is already booked. Please choose another date, time or courtroom.',
            conflicts: lockErr.conflicts,
          });
          return;
        }
        throw lockErr;
      }
    } else {
      await pool.query(`UPDATE hearings SET ${updates.join(', ')}, updated_at = NOW() WHERE id = $${values.length}`, values);
    }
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

/* ================================================================== *
 * MODULE 3 — HEARING OUTCOME, ATTENDANCE, ADJOURNMENT & NEXT HEARING
 * ================================================================== */

const outcomeSchema = z.object({
  status: z.enum(['completed', 'adjourned', 'cancelled']),
  attendance: z
    .array(z.object({ role: z.string().min(1).max(60), name: z.string().max(200), present: z.boolean() }))
    .max(40)
    .optional(),
  outcome_notes: z.string().max(8000).optional(),
  adjournment_reason: z.string().max(4000).optional(),
  procedural_minutes: z.string().max(8000).optional(),
  next_hearing: z
    .object({
      hearing_type: z.enum(['first_hearing', 'evidence_session', 'plea_hearing', 'judgment_delivery', 'appellate_review', 'case_management']),
      scheduled_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
      scheduled_time: z.string().regex(/^\d{2}:\d{2}(:\d{2})?$/),
      duration_minutes: z.number().int().min(15).max(480).default(60),
      courtroom: z.string().min(1).max(120).optional(),
      presiding_judge_id: z.string().uuid().optional(),
    })
    .nullable()
    .optional(),
});

/** POST /hearings/:id/outcome — attendance, outcome, adjournment reason, next hearing. */
hearingsRouter.post('/:id/outcome', requirePermission('hearings:record_minutes'), async (req: Request, res: Response, next: NextFunction) => {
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
        action: 'HEARING_OUTCOME_DENIED',
        entityType: 'hearing',
        entityId: String(current.id),
        reason: 'This hearing belongs to a confidential case sealed from your account.',
      });
      return;
    }
    if (!canMutateCase(req.user!, { court_id: String(current.court_id), assigned_judge_id: (current.case_assigned_judge_id as string | null) ?? null })) {
      await denyAndAudit(req, res, {
        action: 'HEARING_OUTCOME_DENIED',
        entityType: 'hearing',
        entityId: String(current.id),
        reason: 'Minutes may only be recorded for hearings of your own court or cases assigned to you.',
        details: { actorCourt: req.user!.court_id, hearingCourt: current.court_id },
      });
      return;
    }
    const parsed = outcomeSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({ error: 'VALIDATION_ERROR', message: 'Invalid hearing outcome data.', details: parsed.error.issues });
      return;
    }
    const d = parsed.data;
    const adjournmentReason = (d.adjournment_reason ?? '').trim();
    if (d.status === 'adjourned' && adjournmentReason.length < 10) {
      res.status(400).json({
        error: 'ADJOURNMENT_REASON_REQUIRED',
        message: 'Adjourning a hearing requires a written reason of at least 10 characters.',
      });
      return;
    }

    let nextHearingId: string | null = null;
    let nextHearing: ReturnType<typeof mapHearing> | null = null;
    if (d.next_hearing) {
      const nh = d.next_hearing;
      const caseId = String(current.case_id);
      const courtId = String(current.court_id);
      const courtroom = (nh.courtroom ?? String(current.courtroom)).trim();
      const judgeId = nh.presiding_judge_id ?? String(current.presiding_judge_id);
      const judgeRes = await pool.query('SELECT role, status FROM users WHERE id = $1', [judgeId]);
      if (judgeRes.rows.length === 0 || !['judge', 'chief_justice'].includes(String(judgeRes.rows[0].role))) {
        res.status(400).json({ error: 'VALIDATION_ERROR', message: 'Presiding officer must be an authorized Judge or Chief Justice.' });
        return;
      }
      const judgeCourt = await pool.query('SELECT court_id FROM users WHERE id = $1', [judgeId]);
      if (!judgeCourt.rows[0]?.court_id || String(judgeCourt.rows[0].court_id) !== courtId) {
        res.status(400).json({ error: 'JUDGE_COURT_MISMATCH', message: 'The presiding judge of the next hearing must belong to the case court.' });
        return;
      }
      let nextHearingCodeValue = '';
      try {
        await withScheduleLocks(courtId, courtroom, judgeId, nh.scheduled_date, async (client) => {
          const conflicts = await findScheduleConflicts(courtId, courtroom, judgeId, nh.scheduled_date, nh.scheduled_time, nh.duration_minutes);
          if (conflicts.courtroom.length > 0 || conflicts.judge.length > 0) {
            throw new ScheduleConflictError(conflicts);
          }
          const code = await nextHearingCode(client);
          nextHearingCodeValue = code;
          const inserted = await client.query(
            `INSERT INTO hearings (hearing_code, case_id, court_id, courtroom, presiding_judge_id, scheduled_date, scheduled_time,
               duration_minutes, hearing_type, status, is_demo_data)
             VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,'scheduled',TRUE) RETURNING id`,
            [code, caseId, courtId, courtroom, judgeId, nh.scheduled_date, nh.scheduled_time, nh.duration_minutes, nh.hearing_type]
          );
          nextHearingId = String(inserted.rows[0].id);
        });
      } catch (lockErr) {
        if (lockErr instanceof ScheduleConflictError) {
          res.status(409).json({
            error: lockErr.conflicts.courtroom.length > 0 ? 'COURTROOM_CONFLICT' : 'JUDGE_CONFLICT',
            message:
              lockErr.conflicts.courtroom.length > 0
                ? 'The courtroom for the next hearing is already booked at that date and time.'
                : 'The presiding judge already has a hearing at that date and time.',
            conflicts: lockErr.conflicts,
          });
          return;
        }
        throw lockErr;
      }
      const nextRes = await pool.query(`${HEARING_SELECT} WHERE h.id = $1`, [nextHearingId]);
      nextHearing = mapHearing(nextRes.rows[0], true);
      await recordCaseEvent({
        caseId,
        eventType: 'hearing',
        actor: actorFrom(req.user!),
        summarySo: `Dhageysiga xiga la qorsheeyay (${nextHearingCodeValue})`,
        summaryEn: `Next hearing scheduled (${nextHearingCodeValue})`,
        details: { hearing_code: nextHearingCodeValue, date: nh.scheduled_date, start_time: nh.scheduled_time, courtroom },
      });
    }

    const attendance = normaliseAttendance(d.attendance);
    const updates: string[] = ['status = $1', 'recorded_by_id = $2', 'updated_at = NOW()'];
    const values: unknown[] = [d.status, req.user!.id];
    const push = (col: string, val: unknown) => {
      values.push(val);
      updates.push(`${col} = $${values.length}`);
    };
    if (attendance) push('attendance_json', JSON.stringify(attendance));
    if (d.outcome_notes !== undefined) push('outcome_notes', d.outcome_notes.trim() || null);
    if (d.status === 'adjourned') push('adjournment_reason', adjournmentReason);
    else if (d.adjournment_reason !== undefined) push('adjournment_reason', adjournmentReason || null);
    if (d.procedural_minutes !== undefined) push('procedural_minutes', d.procedural_minutes.trim() || null);
    if (nextHearingId) push('next_hearing_id', nextHearingId);
    values.push(req.params.id);
    await pool.query(`UPDATE hearings SET ${updates.join(', ')} WHERE id = $${values.length}`, values);

    const fetched = await pool.query(`${HEARING_SELECT} WHERE h.id = $1`, [req.params.id]);
    const hearing = mapHearing(fetched.rows[0], isPrivilegedForCase(req.user!, {
      confidentiality_level: String(fetched.rows[0].case_confidentiality),
      assigned_judge_id: (fetched.rows[0].case_assigned_judge_id as string | null) ?? null,
      id: String(fetched.rows[0].case_id),
    }, grants));
    await recordCaseEvent({
      caseId: hearing.case_id,
      eventType: 'hearing_outcome',
      actor: actorFrom(req.user!),
      summarySo: `Natiijada dhageysiga (${hearing.hearing_code}): ${d.status}`,
      summaryEn: `Hearing outcome (${hearing.hearing_code}): ${d.status}`,
      details: {
        status: d.status,
        adjournment_reason: d.status === 'adjourned' ? adjournmentReason : null,
        attendance: attendance ?? [],
      },
    });
    await recordAuditEvent({
      actorId: req.user!.id,
      actorUsername: req.user!.username,
      actorRole: req.user!.role,
      action: 'HEARING_OUTCOME_RECORDED',
      entityType: 'hearing',
      entityId: hearing.id,
      outcome: 'SUCCESS',
      details: {
        hearingCode: hearing.hearing_code,
        status: d.status,
        adjournmentReason: d.status === 'adjourned' ? adjournmentReason : null,
        nextHearingId,
        attendanceEntries: attendance?.length ?? 0,
      },
      req,
    });
    res.json({ hearing, nextHearing });
  } catch (err) {
    next(err);
  }
});
