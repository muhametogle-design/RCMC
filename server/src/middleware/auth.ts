import type { NextFunction, Request, Response } from 'express';
import type { Permission, UserProfile, UserRole } from '@rcms/shared';
import { hasPermission } from '@rcms/shared';
import { getPool } from '../db/postgres.js';
import { config } from '../config.js';
import { computeSessionTokenHash } from '../security/crypto.js';
import { recordAuditEvent } from '../security/audit.js';

declare global {
  namespace Express {
    interface Request {
      user?: UserProfile;
      sessionId?: string;
    }
  }
}

export function authFromRow(row: Record<string, unknown>): UserProfile {
  return {
    id: String(row.id),
    username: String(row.username),
    email: String(row.email),
    full_name_so: String(row.full_name_so),
    full_name_en: String(row.full_name_en),
    role: row.role as UserRole,
    court_id: row.court_id ? String(row.court_id) : null,
    court_name_so: (row.court_name_so as string | null) ?? null,
    court_name_en: (row.court_name_en as string | null) ?? null,
    court_code: (row.court_code as string | null) ?? null,
    confidential_clearance: Boolean(row.confidential_clearance),
    status: row.status as 'active' | 'suspended',
    last_login_at: row.last_login_at ? new Date(row.last_login_at as string).toISOString() : null,
    is_demo_data: Boolean(row.is_demo_data),
    created_at: row.created_at ? new Date(row.created_at as string).toISOString() : undefined,
    mfa_enabled: Boolean(row.mfa_enabled),
    mfa_enrolled_at: row.mfa_enrolled_at ? new Date(row.mfa_enrolled_at as string).toISOString() : null,
  };
}

const USER_SELECT = `
  SELECT u.*, c.name_so AS court_name_so, c.name_en AS court_name_en, c.code AS court_code
  FROM users u LEFT JOIN courts c ON c.id = u.court_id
`;

export async function requireAuth(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const rawToken = req.cookies?.[config.sessionCookieName] as string | undefined;
    if (!rawToken) {
      res.status(401).json({ error: 'UNAUTHENTICATED', message: 'Authentication required. Please sign in.' });
      return;
    }
    const tokenHash = computeSessionTokenHash(rawToken);
    const pool = getPool();
    const sessionRes = await pool.query(
      `SELECT s.id AS session_id, s.user_id, s.expires_at, s.revoked_at, s.last_seen_at,
              u.*
       FROM user_sessions s JOIN users u ON u.id = s.user_id
       LEFT JOIN courts c ON c.id = u.court_id
       WHERE s.token_hash = $1`,
      [tokenHash]
    );
    // Re-run with court names for a uniform profile shape
    const row = sessionRes.rows[0];
    if (!row || row.revoked_at || new Date(row.expires_at).getTime() < Date.now()) {
      res
        .status(401)
        .json({ error: 'UNAUTHENTICATED', message: 'Session is invalid or expired. Please sign in again.' });
      return;
    }
    // Idle-session expiry: a stolen cookie dies after SESSION_IDLE_MINUTES of inactivity,
    // independent of the absolute session TTL.
    const lastSeen = row.last_seen_at ? new Date(row.last_seen_at).getTime() : new Date(row.expires_at).getTime();
    const idleMs = config.sessionIdleMinutes * 60_000;
    if (config.sessionIdleMinutes > 0 && Date.now() - lastSeen > idleMs) {
      await pool.query('UPDATE user_sessions SET revoked_at = NOW() WHERE id = $1 AND revoked_at IS NULL', [row.session_id]);
      res.status(401).json({ error: 'SESSION_IDLE_EXPIRED', message: 'Your session expired after a period of inactivity. Please sign in again.' });
      return;
    }
    // Throttle the write: at most one last_seen_at update per minute per session.
    if (Date.now() - lastSeen > 60_000) {
      await pool.query('UPDATE user_sessions SET last_seen_at = NOW() WHERE id = $1', [row.session_id]).catch(() => undefined);
    }
    if (row.status === 'suspended') {
      res.status(403).json({ error: 'ACCOUNT_SUSPENDED', message: 'This account has been suspended by administration.' });
      return;
    }
    const profileRes = await pool.query(`${USER_SELECT} WHERE u.id = $1`, [row.user_id]);
    if (profileRes.rows.length === 0) {
      res.status(401).json({ error: 'UNAUTHENTICATED', message: 'Account no longer exists.' });
      return;
    }
    req.user = authFromRow(profileRes.rows[0]);
    req.sessionId = String(row.session_id);
    next();
  } catch (err) {
    next(err);
  }
}

export function requirePermission(permission: Permission) {
  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const user = req.user;
      if (!user) {
        res.status(401).json({ error: 'UNAUTHENTICATED', message: 'Authentication required.' });
        return;
      }
      if (!hasPermission(user.role, permission)) {
        await recordAuditEvent({
          actorId: user.id,
          actorUsername: user.username,
          actorRole: user.role,
          action: 'ACCESS_DENIED',
          entityType: 'permission',
          entityId: permission,
          outcome: 'DENIED',
          details: { requiredPermission: permission, path: req.baseUrl + req.path, method: req.method },
          req,
        }).catch(() => undefined);
        res.status(403).json({
          error: 'FORBIDDEN',
          message: `Your role (${user.role}) does not hold the required permission: ${permission}.`,
          requiredPermission: permission,
        });
        return;
      }
      next();
    } catch (err) {
      next(err);
    }
  };
}

/** Same-origin guard for state-changing requests (defense in depth alongside SameSite=Lax cookies). */
export function csrfGuard(req: Request, res: Response, next: NextFunction): void {
  if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) {
    next();
    return;
  }
  // Browsers label the request context; reject anything explicitly cross-site even if a
  // proxy stripped the Origin header.
  const fetchSite = req.headers['sec-fetch-site'];
  if (typeof fetchSite === 'string' && fetchSite === 'cross-site') {
    res.status(403).json({ error: 'CSRF_MISMATCH', message: 'Cross-site request rejected.' });
    return;
  }
  const origin = req.headers.origin;
  if (origin) {
    try {
      const originHost = new URL(origin).host;
      if (originHost !== req.headers.host) {
        res.status(403).json({ error: 'CSRF_MISMATCH', message: 'Cross-origin request rejected.' });
        return;
      }
    } catch {
      res.status(403).json({ error: 'CSRF_MISMATCH', message: 'Invalid Origin header.' });
      return;
    }
  }
  next();
}

export async function denyAndAudit(
  req: Request,
  res: Response,
  opts: { action: string; entityType: string; entityId?: string | null; reason: string; details?: Record<string, unknown> }
): Promise<void> {
  const user = req.user;
  if (user) {
    await recordAuditEvent({
      actorId: user.id,
      actorUsername: user.username,
      actorRole: user.role,
      action: opts.action,
      entityType: opts.entityType,
      entityId: opts.entityId ?? null,
      outcome: 'DENIED',
      details: { reason: opts.reason, ...(opts.details ?? {}) },
      req,
    }).catch(() => undefined);
  }
  res.status(403).json({ error: 'FORBIDDEN', message: opts.reason });
}

export const USER_SELECT_SQL = USER_SELECT;
