import { Router, type Request, type Response, type NextFunction } from 'express';
import { requireAuth, requirePermission } from '../middleware/auth.js';
import { getPool } from '../db/postgres.js';
import { recordAuditEvent, verifyAuditChain } from '../security/audit.js';
import { buildAuditExport } from '../security/auditExport.js';

export const auditRouter = Router();
auditRouter.use(requireAuth);

function mapAudit(row: Record<string, unknown>) {
  return {
    id: Number(row.id),
    occurred_at: new Date(row.occurred_at as string).toISOString(),
    actor_id: row.actor_id ? String(row.actor_id) : null,
    actor_username: String(row.actor_username),
    actor_role: String(row.actor_role),
    action: String(row.action),
    entity_type: String(row.entity_type),
    entity_id: (row.entity_id as string | null) ?? null,
    outcome: row.outcome,
    details_json: (row.details_json as Record<string, unknown>) ?? {},
    ip_address: (row.ip_address as string | null) ?? null,
    user_agent: (row.user_agent as string | null) ?? null,
    prev_hash: String(row.prev_hash),
    entry_hash: String(row.entry_hash),
  };
}

auditRouter.get('/', requirePermission('audit:view'), async (req: Request, res: Response, next: NextFunction) => {
  try {
    const pool = getPool();
    const params: unknown[] = [];
    const clauses: string[] = [];
    if (typeof req.query.outcome === 'string' && req.query.outcome && req.query.outcome !== 'all') {
      params.push(req.query.outcome);
      clauses.push(`outcome = $${params.length}`);
    }
    if (typeof req.query.actor === 'string' && req.query.actor.trim()) {
      params.push(`%${req.query.actor.trim()}%`);
      clauses.push(`actor_username ILIKE $${params.length}`);
    }
    if (typeof req.query.action === 'string' && req.query.action.trim()) {
      params.push(`%${req.query.action.trim()}%`);
      clauses.push(`action ILIKE $${params.length}`);
    }
    if (typeof req.query.entity_type === 'string' && req.query.entity_type && req.query.entity_type !== 'all') {
      params.push(req.query.entity_type);
      clauses.push(`entity_type = $${params.length}`);
    }
    if (typeof req.query.date_from === 'string' && req.query.date_from) {
      params.push(req.query.date_from);
      clauses.push(`occurred_at::date >= $${params.length}`);
    }
    if (typeof req.query.date_to === 'string' && req.query.date_to) {
      params.push(req.query.date_to);
      clauses.push(`occurred_at::date <= $${params.length}`);
    }
    const limit = Math.min(Math.max(parseInt(String(req.query.limit ?? '100'), 10) || 100, 1), 500);
    const offset = Math.max(parseInt(String(req.query.offset ?? '0'), 10) || 0, 0);
    const where = clauses.length ? `WHERE ${clauses.join(' AND ')}` : '';
    const totalRes = await pool.query(`SELECT COUNT(*)::int AS c FROM audit_logs ${where}`, params);
    const resDb = await pool.query(
      `SELECT * FROM audit_logs ${where} ORDER BY id DESC LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
      [...params, limit, offset]
    );
    res.json({ logs: resDb.rows.map(mapAudit), total: Number(totalRes.rows[0].c), limit, offset });
  } catch (err) {
    next(err);
  }
});

/**
 * GET /audit-logs/export — signed, SIEM-ready audit export.
 *
 * `format=json` returns entries + manifest (default); `format=ndjson` streams the canonical
 * entry lines and exposes the manifest through response headers. The HMAC signature uses
 * RCMS_AUDIT_SECRET and covers the payload SHA-256, id range and chain head.
 */
auditRouter.get('/export', requirePermission('audit:view'), async (req: Request, res: Response, next: NextFunction) => {
  try {
    const pool = getPool();
    const limit = Math.min(Math.max(parseInt(String(req.query.limit ?? '50000'), 10) || 50000, 1), 100000);
    const rows = await pool.query('SELECT * FROM audit_logs ORDER BY id ASC LIMIT $1', [limit]);
    const pkg = buildAuditExport(rows.rows);
    await recordAuditEvent({
      actorId: req.user!.id,
      actorUsername: req.user!.username,
      actorRole: req.user!.role,
      action: 'AUDIT_EXPORTED',
      entityType: 'audit_log',
      entityId: null,
      outcome: 'SUCCESS',
      details: {
        format: pkg.manifest.format,
        first_id: pkg.manifest.first_id,
        last_id: pkg.manifest.last_id,
        entry_count: pkg.manifest.entry_count,
        payload_sha256: pkg.manifest.payload_sha256,
        signature: pkg.manifest.signature,
        chain_verified: pkg.manifest.chain_verified,
      },
      req,
    });
    res.setHeader('X-RCMS-Audit-Chain-Head', pkg.manifest.chain_head);
    res.setHeader('X-RCMS-Audit-Signature', pkg.manifest.signature);
    res.setHeader('X-RCMS-Audit-Payload-SHA256', pkg.manifest.payload_sha256);
    res.setHeader('X-RCMS-Audit-Entry-Count', String(pkg.manifest.entry_count));
    if (req.query.format === 'ndjson') {
      res.setHeader('Content-Type', 'application/x-ndjson; charset=utf-8');
      res.setHeader('Content-Disposition', `attachment; filename="rcms-audit-${Date.now()}.ndjson"`);
      res.send(pkg.entries.map((e) => JSON.stringify(e)).join('\n'));
      return;
    }
    res.json(pkg);
  } catch (err) {
    next(err);
  }
});

auditRouter.post('/verify-chain', requirePermission('audit:verify_chain'), async (req: Request, res: Response, next: NextFunction) => {
  try {
    const result = await verifyAuditChain();
    await recordAuditEvent({
      actorId: req.user!.id,
      actorUsername: req.user!.username,
      actorRole: req.user!.role,
      action: 'AUDIT_CHAIN_VERIFICATION',
      entityType: 'audit_log',
      entityId: null,
      outcome: result.valid ? 'SUCCESS' : 'WARNING',
      details: { valid: result.valid, totalEntries: result.totalEntries, verifiedEntries: result.verifiedEntries, brokenAtId: result.brokenAtId ?? null },
      req,
    });
    res.json({ verification: result });
  } catch (err) {
    next(err);
  }
});
