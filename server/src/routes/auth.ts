import { Router, type Request, type Response, type NextFunction } from 'express';
import { z } from 'zod';
import { ROLE_DEFINITIONS } from '@rcms/shared';
import { getPool } from '../db/postgres.js';
import { config } from '../config.js';
import { computeSessionTokenHash, generateSessionToken, hashPassword, validatePasswordStrength, verifyPassword } from '../security/crypto.js';
import { recordAuditEvent, getRequestIp, getUserAgent } from '../security/audit.js';
import { authFromRow, requireAuth, USER_SELECT_SQL } from '../middleware/auth.js';
import { decryptMfaSecret, encryptMfaSecret, generateTotpSecret, otpauthUrl, verifyTotp } from '../security/mfa.js';

export const authRouter = Router();

const loginSchema = z.object({
  username: z.string().min(1).max(120),
  password: z.string().min(1).max(200),
  mfa_code: z.string().max(10).optional(),
});

const changePasswordSchema = z.object({
  currentPassword: z.string().min(1),
  newPassword: z.string().min(12).max(200),
});

// In-memory per-IP throttle for login attempts (defense in depth; DB lockout is authoritative).
const loginAttempts = new Map<string, { count: number; windowStart: number }>();
function loginThrottleHit(key: string): boolean {
  const now = Date.now();
  const entry = loginAttempts.get(key);
  if (!entry || now - entry.windowStart > 60_000) {
    loginAttempts.set(key, { count: 1, windowStart: now });
    return false;
  }
  entry.count += 1;
  return entry.count > 20;
}

authRouter.post('/login', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const parsed = loginSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'VALIDATION_ERROR', message: 'Username and password are required.' });
      return;
    }
    const { username, password } = parsed.data;
    const ip = getRequestIp(req);
    if (loginThrottleHit(`${ip}:${username.toLowerCase()}`)) {
      res.status(429).json({ error: 'TOO_MANY_ATTEMPTS', message: 'Too many sign-in attempts. Please wait one minute.' });
      return;
    }

    const pool = getPool();
    const userRes = await pool.query(`${USER_SELECT_SQL} WHERE u.username = $1`, [username]);
    const user = userRes.rows[0];

    const fail = async (reason: string, actorId: string | null = null, actorRole = 'anonymous') => {
      await recordAuditEvent({
        actorId,
        actorUsername: username || 'unknown',
        actorRole,
        action: 'LOGIN_FAILED',
        entityType: 'user_session',
        entityId: null,
        outcome: 'DENIED',
        details: { reason },
        req,
      }).catch(() => undefined);
    };

    if (!user) {
      // Burn equivalent scrypt work to avoid trivial username enumeration timing differences.
      verifyPassword(password, 'scrypt$00000000000000000000000000000000$' + '0'.repeat(128));
      await fail('Invalid credentials');
      res.status(401).json({ error: 'INVALID_CREDENTIALS', message: 'Invalid username or password.' });
      return;
    }

    if (user.locked_until && new Date(user.locked_until).getTime() > Date.now()) {
      await fail('Account temporarily locked', String(user.id), String(user.role));
      res.status(423).json({
        error: 'ACCOUNT_LOCKED',
        message: 'Account is temporarily locked after repeated failed sign-in attempts. Please contact the system administrator.',
      });
      return;
    }

    if (user.status === 'suspended') {
      await fail('Account suspended', String(user.id), String(user.role));
      res.status(403).json({ error: 'ACCOUNT_SUSPENDED', message: 'This account has been suspended.' });
      return;
    }

    const ok = verifyPassword(password, String(user.password_hash));
    if (!ok) {
      const attempts = Number(user.failed_login_attempts ?? 0) + 1;
      const lockedUntil =
        attempts >= config.maxFailedLogins
          ? new Date(Date.now() + config.lockoutMinutes * 60_000).toISOString()
          : null;
      await pool.query('UPDATE users SET failed_login_attempts = $1, locked_until = $2 WHERE id = $3', [
        attempts,
        lockedUntil,
        user.id,
      ]);
      await fail(lockedUntil ? 'Account locked after repeated failures' : 'Invalid credentials', String(user.id), String(user.role));
      res.status(401).json({ error: 'INVALID_CREDENTIALS', message: 'Invalid username or password.' });
      return;
    }

    // MFA (TOTP) enforcement. Enrolled accounts must present a valid 6-digit code.
    if (user.mfa_enabled) {
      const code = parsed.data.mfa_code;
      if (!code) {
        await fail('MFA code required', String(user.id), String(user.role));
        res.status(401).json({ error: 'MFA_REQUIRED', message: 'This account requires a one-time authenticator code.', mfaRequired: true });
        return;
      }
      const secret = user.mfa_secret_encrypted ? decryptMfaSecret(String(user.mfa_secret_encrypted)) : '';
      if (!secret || !verifyTotp(secret, code)) {
        await fail('Invalid MFA code', String(user.id), String(user.role));
        res.status(401).json({ error: 'MFA_INVALID', message: 'The authenticator code is invalid or expired.', mfaRequired: true });
        return;
      }
    }

    await pool.query(
      'UPDATE users SET failed_login_attempts = 0, locked_until = NULL, last_login_at = NOW() WHERE id = $1',
      [user.id]
    );

    const rawToken = generateSessionToken();
    const tokenHash = computeSessionTokenHash(rawToken);
    const expiresAt = new Date(Date.now() + config.sessionTtlHours * 3600_000).toISOString();
    await pool.query(
      'INSERT INTO user_sessions (user_id, token_hash, ip_address, user_agent, expires_at) VALUES ($1,$2,$3,$4,$5)',
      [user.id, tokenHash, ip, getUserAgent(req), expiresAt]
    );

    res.cookie(config.sessionCookieName, rawToken, {
      httpOnly: true,
      sameSite: config.cookieSameSite,
      path: '/',
      maxAge: config.sessionTtlHours * 3600_000,
      secure: config.cookieSecure,
    });

    const profile = authFromRow(user);
    await recordAuditEvent({
      actorId: profile.id,
      actorUsername: profile.username,
      actorRole: profile.role,
      action: 'LOGIN_SUCCESS',
      entityType: 'user_session',
      entityId: null,
      outcome: 'SUCCESS',
      details: { role: profile.role },
      req,
    });

    res.json({
      user: profile,
      roleDefinition: ROLE_DEFINITIONS[profile.role],
      permissions: ROLE_DEFINITIONS[profile.role].permissions,
    });
  } catch (err) {
    next(err);
  }
});

authRouter.post('/logout', requireAuth, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const pool = getPool();
    if (req.sessionId) {
      await pool.query('UPDATE user_sessions SET revoked_at = NOW() WHERE id = $1', [req.sessionId]);
    }
    if (req.user) {
      await recordAuditEvent({
        actorId: req.user.id,
        actorUsername: req.user.username,
        actorRole: req.user.role,
        action: 'LOGOUT',
        entityType: 'user_session',
        entityId: req.sessionId ?? null,
        outcome: 'SUCCESS',
        req,
      });
    }
    res.clearCookie(config.sessionCookieName, { path: '/' });
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

authRouter.get('/me', requireAuth, async (req: Request, res: Response) => {
  const user = req.user!;
  res.json({
    user,
    roleDefinition: ROLE_DEFINITIONS[user.role],
    permissions: ROLE_DEFINITIONS[user.role].permissions,
  });
});

/** MFA readiness endpoints (TOTP enrollment for the signed-in user). */
authRouter.get('/mfa/status', requireAuth, async (req: Request, res: Response) => {
  res.json({ mfa: { enabled: Boolean(req.user!.mfa_enabled), enrolled_at: req.user!.mfa_enrolled_at ?? null } });
});

authRouter.post('/mfa/enroll', requireAuth, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const pool = getPool();
    const secret = generateTotpSecret();
    await pool.query('UPDATE users SET mfa_secret_encrypted = $1, mfa_enabled = FALSE WHERE id = $2', [encryptMfaSecret(secret), req.user!.id]);
    await recordAuditEvent({
      actorId: req.user!.id,
      actorUsername: req.user!.username,
      actorRole: req.user!.role,
      action: 'MFA_ENROLL_STARTED',
      entityType: 'user',
      entityId: req.user!.id,
      outcome: 'SUCCESS',
      req,
    });
    res.status(201).json({ secret, otpauth_url: otpauthUrl(secret, req.user!.username), next: 'POST /api/v1/auth/mfa/activate with { code }' });
  } catch (err) {
    next(err);
  }
});

authRouter.post('/mfa/activate', requireAuth, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const code = typeof req.body?.code === 'string' ? req.body.code : '';
    const pool = getPool();
    const row = await pool.query('SELECT mfa_secret_encrypted FROM users WHERE id = $1', [req.user!.id]);
    const stored = row.rows[0]?.mfa_secret_encrypted as string | undefined;
    if (!stored) {
      res.status(400).json({ error: 'MFA_NOT_ENROLLED', message: 'Start enrollment with POST /api/v1/auth/mfa/enroll first.' });
      return;
    }
    if (!verifyTotp(decryptMfaSecret(stored), code)) {
      res.status(400).json({ error: 'MFA_INVALID', message: 'The authenticator code is invalid or expired.' });
      return;
    }
    await pool.query('UPDATE users SET mfa_enabled = TRUE, mfa_enrolled_at = NOW() WHERE id = $1', [req.user!.id]);
    await recordAuditEvent({
      actorId: req.user!.id,
      actorUsername: req.user!.username,
      actorRole: req.user!.role,
      action: 'MFA_ACTIVATED',
      entityType: 'user',
      entityId: req.user!.id,
      outcome: 'SUCCESS',
      req,
    });
    res.json({ mfa: { enabled: true } });
  } catch (err) {
    next(err);
  }
});

authRouter.post('/change-password', requireAuth, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const parsed = changePasswordSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'VALIDATION_ERROR', message: 'Current and new password are required.' });
      return;
    }
    const strength = validatePasswordStrength(parsed.data.newPassword, { username: req.user!.username, email: req.user!.email });
    if (!strength.valid) {
      res.status(400).json({ error: 'WEAK_PASSWORD', message: strength.reason });
      return;
    }
    const pool = getPool();
    const userRes = await pool.query('SELECT password_hash FROM users WHERE id = $1', [req.user!.id]);
    const current = userRes.rows[0];
    if (!current || !verifyPassword(parsed.data.currentPassword, String(current.password_hash))) {
      await recordAuditEvent({
        actorId: req.user!.id,
        actorUsername: req.user!.username,
        actorRole: req.user!.role,
        action: 'PASSWORD_CHANGE_FAILED',
        entityType: 'user',
        entityId: req.user!.id,
        outcome: 'DENIED',
        details: { reason: 'Current password incorrect' },
        req,
      });
      res.status(401).json({ error: 'INVALID_CREDENTIALS', message: 'Current password is incorrect.' });
      return;
    }
    await pool.query('UPDATE users SET password_hash = $1, must_change_password = FALSE WHERE id = $2', [
      hashPassword(parsed.data.newPassword),
      req.user!.id,
    ]);
    // Revoke every other session for this user.
    const rawToken = req.cookies?.[config.sessionCookieName] as string | undefined;
    const keepHash = rawToken ? computeSessionTokenHash(rawToken) : null;
    if (keepHash) {
      await pool.query('UPDATE user_sessions SET revoked_at = NOW() WHERE user_id = $1 AND token_hash <> $2 AND revoked_at IS NULL', [
        req.user!.id,
        keepHash,
      ]);
    }
    await recordAuditEvent({
      actorId: req.user!.id,
      actorUsername: req.user!.username,
      actorRole: req.user!.role,
      action: 'PASSWORD_CHANGED',
      entityType: 'user',
      entityId: req.user!.id,
      outcome: 'SUCCESS',
      req,
    });
    res.json({ ok: true, message: 'Password changed successfully.' });
  } catch (err) {
    next(err);
  }
});
