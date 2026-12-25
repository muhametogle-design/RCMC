import { Router, type Request, type Response, type NextFunction } from 'express';
import { z } from 'zod';
import { requireAuth, requirePermission, denyAndAudit } from '../middleware/auth.js';
import { getPool } from '../db/postgres.js';
import { recordAuditEvent } from '../security/audit.js';
import { isoDate } from '../security/guards.js';

export const courtsRouter = Router();
courtsRouter.use(requireAuth);

const courtCreateSchema = z.object({
  code: z.string().min(2).max(30),
  name_so: z.string().min(2).max(300),
  name_en: z.string().min(2).max(300),
  court_level: z.enum(['district_court', 'regional_court', 'court_of_appeal']),
  district: z.string().min(2).max(120),
  location: z.string().min(2).max(300),
  presiding_officer_demo: z.string().max(300).optional().default(''),
  status: z.enum(['active', 'inactive']).optional().default('active'),
});

function mapCourt(row: Record<string, unknown>) {
  return {
    id: String(row.id),
    code: String(row.code),
    name_so: String(row.name_so),
    name_en: String(row.name_en),
    court_level: row.court_level,
    jurisdiction_scope: row.jurisdiction_scope,
    controlled_by_regional_admin: Boolean(row.controlled_by_regional_admin),
    district: String(row.district),
    location: String(row.location),
    presiding_officer_demo: String(row.presiding_officer_demo),
    status: row.status,
    is_demo_data: Boolean(row.is_demo_data),
    active_cases_count: row.active_cases_count !== undefined && row.active_cases_count !== null ? Number(row.active_cases_count) : undefined,
    staff_count: row.staff_count !== undefined && row.staff_count !== null ? Number(row.staff_count) : undefined,
    created_at: isoDate(row.created_at),
    updated_at: isoDate(row.updated_at),
  };
}

courtsRouter.get('/', requirePermission('courts:view'), async (req: Request, res: Response, next: NextFunction) => {
  try {
    const pool = getPool();
    const resDb = await pool.query(`
      SELECT c.*,
        (SELECT COUNT(*) FROM cases cs WHERE cs.court_id = c.id AND cs.status IN ('registered','active','scheduled','under_judgment')) AS active_cases_count,
        (SELECT COUNT(*) FROM users u WHERE u.court_id = c.id AND u.status = 'active') AS staff_count
      FROM courts c
      ORDER BY CASE c.court_level WHEN 'district_court' THEN 1 WHEN 'regional_court' THEN 2 WHEN 'court_of_appeal' THEN 3 ELSE 4 END, c.name_so ASC
    `);
    res.json({ courts: resDb.rows.map(mapCourt) });
  } catch (err) {
    next(err);
  }
});

courtsRouter.get('/:id', requirePermission('courts:view'), async (req: Request, res: Response, next: NextFunction) => {
  try {
    const pool = getPool();
    const resDb = await pool.query(
      `SELECT c.*,
        (SELECT COUNT(*) FROM cases cs WHERE cs.court_id = c.id AND cs.status IN ('registered','active','scheduled','under_judgment')) AS active_cases_count,
        (SELECT COUNT(*) FROM users u WHERE u.court_id = c.id AND u.status = 'active') AS staff_count
       FROM courts c WHERE c.id = $1`,
      [req.params.id]
    );
    if (resDb.rows.length === 0) {
      res.status(404).json({ error: 'NOT_FOUND', message: 'Court not found.' });
      return;
    }
    res.json({ court: mapCourt(resDb.rows[0]) });
  } catch (err) {
    next(err);
  }
});

courtsRouter.post('/', requirePermission('courts:manage_local'), async (req: Request, res: Response, next: NextFunction) => {
  try {
    // Regional administrators may never create/control the National Supreme Court.
    if (req.body?.court_level === 'supreme_court_external') {
      await denyAndAudit(req, res, {
        action: 'COURT_CREATE_DENIED',
        entityType: 'court',
        entityId: null,
        reason: 'Regional administration cannot create or control the National Supreme Court. Supreme Court records are external, read-only tracking references.',
      });
      return;
    }
    const parsed = courtCreateSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'VALIDATION_ERROR', message: 'Invalid court data.', details: parsed.error.issues });
      return;
    }
    const d = parsed.data;
    const pool = getPool();
    const existing = await pool.query('SELECT id FROM courts WHERE code = $1', [d.code]);
    if (existing.rows.length > 0) {
      res.status(409).json({ error: 'CONFLICT', message: `Court code '${d.code}' already exists.` });
      return;
    }
    const inserted = await pool.query(
      `INSERT INTO courts (code, name_so, name_en, court_level, jurisdiction_scope, controlled_by_regional_admin, district, location, presiding_officer_demo, status, is_demo_data)
       VALUES ($1,$2,$3,$4,'regional',TRUE,$5,$6,$7,$8,TRUE) RETURNING *`,
      [d.code, d.name_so, d.name_en, d.court_level, d.district, d.location, d.presiding_officer_demo, d.status]
    );
    const court = mapCourt(inserted.rows[0]);
    await recordAuditEvent({
      actorId: req.user!.id,
      actorUsername: req.user!.username,
      actorRole: req.user!.role,
      action: 'COURT_CREATED',
      entityType: 'court',
      entityId: court.id,
      outcome: 'SUCCESS',
      details: { code: court.code, courtLevel: court.court_level },
      req,
    });
    res.status(201).json({ court });
  } catch (err) {
    next(err);
  }
});

courtsRouter.patch('/:id', requirePermission('courts:manage_local'), async (req: Request, res: Response, next: NextFunction) => {
  try {
    const pool = getPool();
    const existing = await pool.query('SELECT * FROM courts WHERE id = $1', [req.params.id]);
    if (existing.rows.length === 0) {
      res.status(404).json({ error: 'NOT_FOUND', message: 'Court not found.' });
      return;
    }
    const current = existing.rows[0];
    if (current.court_level === 'supreme_court_external') {
      await denyAndAudit(req, res, {
        action: 'COURT_UPDATE_DENIED',
        entityType: 'court',
        entityId: String(current.id),
        reason: 'The National Supreme Court is external to regional administration and cannot be edited from this system.',
      });
      return;
    }
    const allowed = ['name_so', 'name_en', 'district', 'location', 'presiding_officer_demo', 'status'] as const;
    const updates: string[] = [];
    const values: unknown[] = [];
    for (const field of allowed) {
      if (typeof req.body?.[field] === 'string' && req.body[field].trim().length > 0) {
        values.push(req.body[field]);
        updates.push(`${field} = $${values.length}`);
      }
    }
    if (updates.length === 0) {
      res.status(400).json({ error: 'VALIDATION_ERROR', message: 'No editable court fields supplied.' });
      return;
    }
    values.push(req.params.id);
    const updated = await pool.query(
      `UPDATE courts SET ${updates.join(', ')}, updated_at = NOW() WHERE id = $${values.length} RETURNING *`,
      values
    );
    const court = mapCourt(updated.rows[0]);
    await recordAuditEvent({
      actorId: req.user!.id,
      actorUsername: req.user!.username,
      actorRole: req.user!.role,
      action: 'COURT_UPDATED',
      entityType: 'court',
      entityId: court.id,
      outcome: 'SUCCESS',
      details: { code: court.code },
      req,
    });
    res.json({ court });
  } catch (err) {
    next(err);
  }
});
