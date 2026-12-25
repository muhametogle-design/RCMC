import { Router, type Request, type Response, type NextFunction } from 'express';
import { z } from 'zod';
import { ALL_ROLES, ROLE_DEFINITIONS, hasPermission } from '@rcms/shared';
import { requireAuth, requirePermission, authFromRow, USER_SELECT_SQL, denyAndAudit } from '../middleware/auth.js';
import { getPool } from '../db/postgres.js';
import { hashPassword, validatePasswordStrength } from '../security/crypto.js';
import { recordAuditEvent } from '../security/audit.js';
import { isoDate } from '../security/guards.js';
import { canCreateUserWithRole, canModifyUser, canMoveUserToCourt } from '../security/courtScope.js';

export const usersRouter = Router();
usersRouter.use(requireAuth);

const createSchema = z.object({
  username: z.string().min(3).max(80).regex(/^[a-zA-Z0-9._-]+$/, 'Username may contain letters, numbers, dot, underscore or hyphen.'),
  email: z.string().email().max(200),
  full_name_so: z.string().min(2).max(200),
  full_name_en: z.string().min(2).max(200),
  role: z.enum(['system_admin', 'chief_justice', 'court_admin', 'judge', 'court_clerk', 'records_officer']),
  court_id: z.string().uuid().nullable().optional(),
  password: z.string().min(10).max(200),
  confidential_clearance: z.boolean().optional(),
});

function mapUser(row: Record<string, unknown>) {
  const base = authFromRow(row);
  return { ...base, created_at: row.created_at ? isoDate(row.created_at) : undefined };
}

usersRouter.get('/', requirePermission('users:view'), async (req: Request, res: Response, next: NextFunction) => {
  try {
    const pool = getPool();
    const roleFilter = typeof req.query.role === 'string' ? req.query.role : null;
    const q = typeof req.query.q === 'string' ? req.query.q : null;
    const params: unknown[] = [];
    const clauses: string[] = [];
    if (roleFilter && roleFilter !== 'all') {
      params.push(roleFilter);
      clauses.push(`u.role = $${params.length}`);
    }
    if (q) {
      params.push(`%${q}%`);
      clauses.push(`(u.username ILIKE $${params.length} OR u.full_name_so ILIKE $${params.length} OR u.full_name_en ILIKE $${params.length} OR u.email ILIKE $${params.length})`);
    }
    // Court-scoped staff only enumerate their own court's accounts.
    if (!['system_admin', 'chief_justice'].includes(req.user!.role)) {
      params.push(req.user!.court_id);
      clauses.push(`u.court_id = $${params.length}`);
    }
    const where = clauses.length ? `WHERE ${clauses.join(' AND ')}` : '';
    const resDb = await pool.query(`${USER_SELECT_SQL} ${where} ORDER BY u.role, u.full_name_en ASC`, params);
    res.json({ users: resDb.rows.map(mapUser) });
  } catch (err) {
    next(err);
  }
});

usersRouter.get('/judicial-officers', requirePermission('users:view'), async (req: Request, res: Response, next: NextFunction) => {
  try {
    const pool = getPool();
    const scoped = !['system_admin', 'chief_justice'].includes(req.user!.role);
    const resDb = await pool.query(
      `${USER_SELECT_SQL} WHERE u.role IN ('judge','chief_justice') AND u.status = 'active'
       ${scoped ? 'AND u.court_id = $1' : ''} ORDER BY u.full_name_en ASC`,
      scoped ? [req.user!.court_id] : []
    );
    res.json({ users: resDb.rows.map(mapUser) });
  } catch (err) {
    next(err);
  }
});

usersRouter.post('/', requirePermission('users:create'), async (req: Request, res: Response, next: NextFunction) => {
  try {
    const parsed = createSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'VALIDATION_ERROR', message: 'Invalid user data.', details: parsed.error.issues });
      return;
    }
    const d = parsed.data;
    const strength = validatePasswordStrength(d.password, { username: d.username, email: d.email });
    if (!strength.valid) {
      res.status(400).json({ error: 'WEAK_PASSWORD', message: strength.reason });
      return;
    }

    if (!canCreateUserWithRole(req.user!, d.role, d.court_id ?? null)) {
      await denyAndAudit(req, res, {
        action: 'USER_CREATE_DENIED',
        entityType: 'user',
        entityId: null,
        reason:
          'You may not create an account with that role or in that court. Chief Justice/Judge accounts require the Chief Justice or System Administrator; court administrators may only create clerical accounts inside their own court.',
        details: { requestedRole: d.role, requestedCourt: d.court_id ?? null, actorRole: req.user!.role, actorCourt: req.user!.court_id },
      });
      return;
    }

    // Clearance grants require the dedicated permission (separation of duties).
    const wantsClearance = d.confidential_clearance === true;
    if (wantsClearance && !hasPermission(req.user!.role, 'users:manage_clearance')) {
      await denyAndAudit(req, res, {
        action: 'USER_CREATE_DENIED',
        entityType: 'user',
        entityId: null,
        reason: 'Only authorized administrators may grant confidential clearance at account creation.',
      });
      return;
    }

    // Nobody may mint a System Administrator unless they already hold users:create with admin role.
    if (d.role === 'system_admin' && req.user!.role !== 'system_admin') {
      await denyAndAudit(req, res, {
        action: 'USER_CREATE_DENIED',
        entityType: 'user',
        entityId: null,
        reason: 'Only an existing System Administrator may create another System Administrator account.',
      });
      return;
    }

    const pool = getPool();
    if (d.court_id) {
      const court = await pool.query('SELECT id, court_level FROM courts WHERE id = $1', [d.court_id]);
      if (court.rows.length === 0) {
        res.status(400).json({ error: 'VALIDATION_ERROR', message: 'Assigned court does not exist.' });
        return;
      }
      if (court.rows[0].court_level === 'supreme_court_external') {
        res.status(400).json({ error: 'VALIDATION_ERROR', message: 'Users cannot be assigned to the external National Supreme Court.' });
        return;
      }
    }
    const dupe = await pool.query('SELECT id FROM users WHERE username = $1 OR email = $2', [d.username, d.email]);
    if (dupe.rows.length > 0) {
      res.status(409).json({ error: 'CONFLICT', message: 'Username or email already exists.' });
      return;
    }

    const roleDef = ROLE_DEFINITIONS[d.role];
    const clearance = wantsClearance ? true : roleDef.defaultConfidentialClearance && (d.role === 'chief_justice' || d.role === 'judge') ? roleDef.defaultConfidentialClearance : false;
    const inserted = await pool.query(
      `INSERT INTO users (username, email, full_name_so, full_name_en, role, court_id, password_hash, confidential_clearance, status, is_demo_data, must_change_password)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,'active',TRUE,TRUE) RETURNING id`,
      [d.username, d.email, d.full_name_so, d.full_name_en, d.role, d.court_id ?? null, hashPassword(d.password), clearance]
    );
    const created = await pool.query(`${USER_SELECT_SQL} WHERE u.id = $1`, [inserted.rows[0].id]);
    const user = mapUser(created.rows[0]);
    await recordAuditEvent({
      actorId: req.user!.id,
      actorUsername: req.user!.username,
      actorRole: req.user!.role,
      action: 'USER_CREATED',
      entityType: 'user',
      entityId: user.id,
      outcome: 'SUCCESS',
      details: { username: user.username, role: user.role, confidentialClearance: user.confidential_clearance },
      req,
    });
    res.status(201).json({ user });
  } catch (err) {
    next(err);
  }
});

usersRouter.patch('/:id', requirePermission('users:update'), async (req: Request, res: Response, next: NextFunction) => {
  try {
    const pool = getPool();
    const existing = await pool.query(`${USER_SELECT_SQL} WHERE u.id = $1`, [req.params.id]);
    if (existing.rows.length === 0) {
      res.status(404).json({ error: 'NOT_FOUND', message: 'User not found.' });
      return;
    }
    const target = existing.rows[0];
    const body = req.body ?? {};
    const isSelf = req.user!.id === String(target.id);

    if (!canModifyUser(req.user!, { id: String(target.id), role: String(target.role), court_id: target.court_id ? String(target.court_id) : null })) {
      await denyAndAudit(req, res, {
        action: 'USER_UPDATE_DENIED',
        entityType: 'user',
        entityId: String(target.id),
        reason:
          'You may not modify this account. Chief Justice/Judge accounts require the Chief Justice or System Administrator, and court administrators may only manage accounts inside their own court.',
        details: { targetRole: target.role, targetCourt: target.court_id ?? null, actorRole: req.user!.role, actorCourt: req.user!.court_id },
      });
      return;
    }

    if (body.court_id !== undefined && String(body.court_id ?? '') !== String(target.court_id ?? '')) {
      if (!canMoveUserToCourt(req.user!, body.court_id ?? null)) {
        await denyAndAudit(req, res, {
          action: 'USER_UPDATE_DENIED',
          entityType: 'user',
          entityId: String(target.id),
          reason: 'Only the Chief Justice or System Administrator may move an account to another court.',
        });
        return;
      }
    }

    // Field-level authorization
    if (body.role !== undefined && body.role !== target.role) {
      if (req.user!.role !== 'system_admin' && req.user!.role !== 'chief_justice') {
        await denyAndAudit(req, res, { action: 'USER_UPDATE_DENIED', entityType: 'user', entityId: String(target.id), reason: 'Only System Administrator or Chief Justice may change user roles.' });
        return;
      }
      if (isSelf) {
        await denyAndAudit(req, res, { action: 'USER_UPDATE_DENIED', entityType: 'user', entityId: String(target.id), reason: 'You cannot change your own role.' });
        return;
      }
      if (!ALL_ROLES.includes(body.role)) {
        res.status(400).json({ error: 'VALIDATION_ERROR', message: 'Invalid role.' });
        return;
      }
    }
    if (body.confidential_clearance !== undefined && Boolean(body.confidential_clearance) !== Boolean(target.confidential_clearance)) {
      if (!hasPermission(req.user!.role, 'users:manage_clearance')) {
        await denyAndAudit(req, res, { action: 'USER_UPDATE_DENIED', entityType: 'user', entityId: String(target.id), reason: 'Confidential clearance requires the users:manage_clearance permission.' });
        return;
      }
      if (isSelf) {
        await denyAndAudit(req, res, { action: 'USER_UPDATE_DENIED', entityType: 'user', entityId: String(target.id), reason: 'You cannot modify your own confidential clearance.' });
        return;
      }
    }
    if (body.status !== undefined && body.status !== target.status) {
      if (isSelf) {
        await denyAndAudit(req, res, { action: 'USER_UPDATE_DENIED', entityType: 'user', entityId: String(target.id), reason: 'You cannot suspend your own account.' });
        return;
      }
      if (!['active', 'suspended'].includes(body.status)) {
        res.status(400).json({ error: 'VALIDATION_ERROR', message: 'Invalid status.' });
        return;
      }
    }

    const updates: string[] = [];
    const values: unknown[] = [];
    const pushField = (column: string, value: unknown) => {
      values.push(value);
      updates.push(`${column} = $${values.length}`);
    };
    if (typeof body.full_name_so === 'string' && body.full_name_so.trim()) pushField('full_name_so', body.full_name_so);
    if (typeof body.full_name_en === 'string' && body.full_name_en.trim()) pushField('full_name_en', body.full_name_en);
    if (typeof body.email === 'string' && body.email.includes('@')) pushField('email', body.email);
    if (body.role !== undefined) pushField('role', body.role);
    if (body.court_id !== undefined) pushField('court_id', body.court_id);
    if (body.confidential_clearance !== undefined) pushField('confidential_clearance', Boolean(body.confidential_clearance));
    if (body.status !== undefined) pushField('status', body.status);
    if (updates.length === 0) {
      res.status(400).json({ error: 'VALIDATION_ERROR', message: 'No editable fields supplied.' });
      return;
    }
    values.push(req.params.id);
    const updated = await pool.query(
      `UPDATE users SET ${updates.join(', ')}, updated_at = NOW() WHERE id = $${values.length} RETURNING id`,
      values
    );
    if (body.status === 'suspended' || body.confidential_clearance === false || body.role !== undefined || body.court_id !== undefined) {
      await pool.query('UPDATE user_sessions SET revoked_at = NOW() WHERE user_id = $1 AND revoked_at IS NULL', [req.params.id]);
    }
    const fetched = await pool.query(`${USER_SELECT_SQL} WHERE u.id = $1`, [updated.rows[0].id]);
    const user = mapUser(fetched.rows[0]);
    await recordAuditEvent({
      actorId: req.user!.id,
      actorUsername: req.user!.username,
      actorRole: req.user!.role,
      action: 'USER_UPDATED',
      entityType: 'user',
      entityId: user.id,
      outcome: 'SUCCESS',
      details: { username: user.username, changedFields: updates.map((u) => u.split('=')[0].trim()) },
      req,
    });
    res.json({ user });
  } catch (err) {
    next(err);
  }
});
