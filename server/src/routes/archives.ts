import { Router, type Request, type Response, type NextFunction } from 'express';
import { z } from 'zod';
import { requireAuth, requirePermission, denyAndAudit } from '../middleware/auth.js';
import { canMutateCase, canRegisterInCourt, hasRegionWideReadAccess } from '../security/courtScope.js';
import { getPool } from '../db/postgres.js';
import { recordAuditEvent } from '../security/audit.js';
import { archiveLevelToConfidentiality, fetchCaseAccessContext, getActiveGrantCaseIds, isPrivilegedForArchive, isPrivilegedForCase } from '../security/guards.js';
import { mapDocument } from './documents.js';

export const archivesRouter = Router();

/**
 * Allocate the next archive code for a year under an advisory lock, derived from the highest
 * existing suffix so concurrent registrations cannot collide or reuse a number.
 */
async function allocateArchiveCode(db: { query: (t: string, v?: unknown[]) => Promise<{ rows: any[] }> }, year: number): Promise<string> {
  const seq = await db.query(
    `SELECT COALESCE(MAX((regexp_match(archive_code, '([0-9]+)$'))[1]::int), 0)::int AS n
     FROM digital_archives WHERE archive_year = $1`,
    [year]
  );
  return `ARC-SOOL-${year}-${String(Number(seq.rows[0].n) + 1).padStart(3, '0')}`;
}
archivesRouter.use(requireAuth);

const ARCHIVE_SELECT = `
  SELECT a.*,
    c.name_so AS court_name_so, c.name_en AS court_name_en,
    u.full_name_en AS archived_by_name,
    (SELECT COUNT(*) FROM case_documents d WHERE d.archive_id = a.id) AS documents_count,
    cs2.case_type AS case_type,
    cs2.plaintiff_or_claimant_demo AS claimant_demo,
    cs2.defendant_or_respondent_demo AS respondent_demo
  FROM digital_archives a
  JOIN courts c ON c.id = a.court_id
  JOIN users u ON u.id = a.archived_by_id
  LEFT JOIN cases cs2 ON cs2.id = a.original_case_id
`;

function mapArchive(row: Record<string, unknown>, privileged: boolean) {
  const level = String(row.confidentiality_level);
  const restricted = level !== 'public_archive' && !privileged;
  return {
    id: String(row.id),
    archive_code: String(row.archive_code),
    original_case_id: row.original_case_id ? String(row.original_case_id) : null,
    original_case_number: restricted ? '[Restricted DEMO]' : String(row.original_case_number),
    court_id: String(row.court_id),
    court_name_so: (row.court_name_so as string | null) ?? undefined,
    court_name_en: (row.court_name_en as string | null) ?? undefined,
    district: String(row.district),
    archive_year: Number(row.archive_year),
    volume_box_ref: String(row.volume_box_ref),
    shelf_location: String(row.shelf_location),
    title_so: restricted ? '[Xaddidan — fasax]' : String(row.title_so),
    title_en: restricted ? '[Restricted archive — authorization required]' : String(row.title_en),
    confidentiality_level: row.confidentiality_level,
    retention_period: row.retention_period,
    digitization_status: row.digitization_status,
    integrity_sha256: restricted ? null : ((row.integrity_sha256 as string | null) ?? null),
    archived_by_id: String(row.archived_by_id),
    archived_by_name: (row.archived_by_name as string | null) ?? undefined,
    archived_at: row.archived_at ? new Date(row.archived_at as string).toISOString() : '',
    notes_so: restricted ? '[Xaddidan]' : String(row.notes_so),
    notes_en: restricted ? '[Restricted]' : String(row.notes_en),
    is_demo_data: Boolean(row.is_demo_data),
    documents_count: row.documents_count !== undefined && row.documents_count !== null ? Number(row.documents_count) : undefined,
    case_type: (row.case_type as string | null) ?? null,
    claimant_demo: restricted ? null : ((row.claimant_demo as string | null) ?? null),
    respondent_demo: restricted ? null : ((row.respondent_demo as string | null) ?? null),
    created_at: row.created_at ? new Date(row.created_at as string).toISOString() : '',
    updated_at: row.updated_at ? new Date(row.updated_at as string).toISOString() : '',
  };
}

async function privilegeForArchive(req: Request, row: Record<string, unknown>, grants: Set<string>): Promise<boolean> {
  let caseCtx: Awaited<ReturnType<typeof fetchCaseAccessContext>> = null;
  if (row.original_case_id) {
    caseCtx = await fetchCaseAccessContext(String(row.original_case_id));
  }
  return isPrivilegedForArchive(
    req.user!,
    {
      confidentiality_level: String(row.confidentiality_level),
      archived_by_id: row.archived_by_id ? String(row.archived_by_id) : null,
      original_case_id: row.original_case_id ? String(row.original_case_id) : null,
    },
    caseCtx ? { ...caseCtx, id: caseCtx.id } : undefined,
    grants
  );
}

archivesRouter.get('/', requirePermission('archives:view'), async (req: Request, res: Response, next: NextFunction) => {
  try {
    const pool = getPool();
    const grants = await getActiveGrantCaseIds(req.user!.id);
    // Server-side archive search: case number, party, court, year and case type.
    // Confidential archives are still removed/redacted by the loop below.
    const params: unknown[] = [];
    const clauses: string[] = [];
    const add = (clause: string, value: unknown) => {
      params.push(value);
      clauses.push(clause.replace('$?', `$${params.length}`));
    };
    if (typeof req.query.q === 'string' && req.query.q.trim()) {
      params.push(`%${req.query.q.trim()}%`);
      const p = `$${params.length}`;
      clauses.push(`(a.archive_code ILIKE ${p} OR a.original_case_number ILIKE ${p} OR a.title_so ILIKE ${p} OR a.title_en ILIKE ${p}
        OR cs2.case_number ILIKE ${p} OR cs2.plaintiff_or_claimant_demo ILIKE ${p} OR cs2.defendant_or_respondent_demo ILIKE ${p})`);
    }
    if (typeof req.query.court_id === 'string' && req.query.court_id) add('a.court_id = $?', req.query.court_id);
    // Read isolation: archives are regional records, so only the regional oversight roles
    // (Chief Justice, System Administrator, Records Officer) may search across courts.
    if (!hasRegionWideReadAccess(req.user!)) add('a.court_id = $?', req.user!.court_id);
    if (typeof req.query.year === 'string' && /^\d{4}$/.test(req.query.year)) add('a.archive_year = $?', Number(req.query.year));
    if (typeof req.query.case_type === 'string' && req.query.case_type && req.query.case_type !== 'all') add('cs2.case_type = $?', req.query.case_type);
    if (typeof req.query.confidentiality === 'string' && req.query.confidentiality && req.query.confidentiality !== 'all') {
      add('a.confidentiality_level = $?', req.query.confidentiality);
    }
    const where = clauses.length ? `WHERE ${clauses.join(' AND ')}` : '';
    const resDb = await pool.query(`${ARCHIVE_SELECT} ${where} ORDER BY a.archive_year DESC, a.archive_code DESC LIMIT 500`, params);
    const archives: ReturnType<typeof mapArchive>[] = [];
    for (const row of resDb.rows) {
      const level = archiveLevelToConfidentiality(String(row.confidentiality_level));
      const privileged = await privilegeForArchive(req, row, grants);
      if (level === 'confidential' && !privileged) continue;
      archives.push(mapArchive(row, privileged));
    }
    res.json({ archives });
  } catch (err) {
    next(err);
  }
});

archivesRouter.get('/:id', requirePermission('archives:view'), async (req: Request, res: Response, next: NextFunction) => {
  try {
    const pool = getPool();
    const grants = await getActiveGrantCaseIds(req.user!.id);
    const resDb = await pool.query(`${ARCHIVE_SELECT} WHERE a.id = $1`, [req.params.id]);
    if (resDb.rows.length === 0) {
      res.status(404).json({ error: 'NOT_FOUND', message: 'Archive record not found.' });
      return;
    }
    const row = resDb.rows[0];
    if (!hasRegionWideReadAccess(req.user!) && String(row.court_id) !== req.user!.court_id) {
      await denyAndAudit(req, res, {
        action: 'ARCHIVE_READ_DENIED',
        entityType: 'digital_archive',
        entityId: String(row.id),
        reason: 'This archive belongs to another court. Archive records are isolated to the owning court unless regional oversight authority applies.',
        details: { archiveCourt: row.court_id, actorCourt: req.user!.court_id },
      });
      return;
    }
    const privileged = await privilegeForArchive(req, row, grants);
    const level = archiveLevelToConfidentiality(String(row.confidentiality_level));
    if (level === 'confidential' && !privileged) {
      await denyAndAudit(req, res, {
        action: 'CONFIDENTIAL_ARCHIVE_ACCESS_DENIED',
        entityType: 'digital_archive',
        entityId: String(row.id),
        reason: 'This confidential archive is sealed. Access requires Chief Justice authorization or explicit case clearance.',
        details: { archiveCode: row.archive_code },
      });
      return;
    }
    const docs = await pool.query(
      `SELECT d.*, u.full_name_en AS uploaded_by_name FROM case_documents d JOIN users u ON u.id = d.uploaded_by_id WHERE d.archive_id = $1 ORDER BY d.created_at DESC`,
      [row.id]
    );
    res.json({ archive: mapArchive(row, privileged), documents: docs.rows.map((d: Record<string, unknown>) => mapDocument(d)) });
  } catch (err) {
    next(err);
  }
});

const createSchema = z.object({
  original_case_id: z.string().uuid().nullable().optional(),
  original_case_number: z.string().min(2).max(120),
  court_id: z.string().uuid(),
  district: z.string().min(2).max(120),
  archive_year: z.number().int().min(1970).max(2100),
  volume_box_ref: z.string().min(2).max(120),
  shelf_location: z.string().min(2).max(300),
  title_so: z.string().min(3).max(400),
  title_en: z.string().min(3).max(400),
  confidentiality_level: z.enum(['public_archive', 'restricted_archive', 'confidential_archive']).default('public_archive'),
  retention_period: z.enum(['permanent', '25_years', '10_years']).default('25_years'),
  digitization_status: z.enum(['digitized', 'indexed_only', 'pending_scan']).default('indexed_only'),
  integrity_sha256: z.string().max(128).nullable().optional(),
  notes_so: z.string().max(4000).default(''),
  notes_en: z.string().max(4000).default(''),
});

archivesRouter.post('/', requirePermission('archives:create'), async (req: Request, res: Response, next: NextFunction) => {
  try {
    const parsed = createSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'VALIDATION_ERROR', message: 'Invalid archive data.', details: parsed.error.issues });
      return;
    }
    const d = parsed.data;
    const pool = getPool();
    const courtRes = await pool.query('SELECT id FROM courts WHERE id = $1', [d.court_id]);
    if (courtRes.rows.length === 0) {
      res.status(400).json({ error: 'VALIDATION_ERROR', message: 'Court does not exist.' });
      return;
    }
    const regionWideArchiveRole = req.user!.role === 'records_officer' || req.user!.role === 'chief_justice';
    if (!regionWideArchiveRole && !canRegisterInCourt(req.user!, String(d.court_id))) {
      await denyAndAudit(req, res, {
        action: 'ARCHIVE_CREATE_DENIED',
        entityType: 'digital_archive',
        entityId: null,
        reason: 'Archive volumes may only be opened for your own court (records officers and the Chief Justice work region-wide).',
        details: { actorCourt: req.user!.court_id, requestedCourt: d.court_id },
      });
      return;
    }
    if (d.confidentiality_level === 'confidential_archive' && !regionWideArchiveRole) {
      await denyAndAudit(req, res, {
        action: 'ARCHIVE_CREATE_DENIED',
        entityType: 'digital_archive',
        entityId: null,
        reason: 'Confidential archive volumes may only be opened by the Chief Justice or the records officer.',
      });
      return;
    }
    if (d.original_case_id) {
      const caseRes = await pool.query('SELECT id FROM cases WHERE id = $1', [d.original_case_id]);
      if (caseRes.rows.length === 0) {
        res.status(400).json({ error: 'VALIDATION_ERROR', message: 'Original case does not exist.' });
        return;
      }
    }
    let archiveCode = '';
    const codeClient = await pool.connect();
    let inserted;
    try {
      await codeClient.query('BEGIN');
      await codeClient.query('SELECT pg_advisory_xact_lock(hashtext($1))', [`archive-seq:${d.archive_year}`]);
      archiveCode = await allocateArchiveCode(codeClient, d.archive_year);
      inserted = await codeClient.query(
      `INSERT INTO digital_archives (
         archive_code, original_case_id, original_case_number, court_id, district, archive_year,
         volume_box_ref, shelf_location, title_so, title_en, confidentiality_level, retention_period,
         digitization_status, integrity_sha256, archived_by_id, notes_so, notes_en, is_demo_data
       ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,TRUE) RETURNING id`,
      [
        archiveCode,
        d.original_case_id ?? null,
        d.original_case_number,
        d.court_id,
        d.district,
        d.archive_year,
        d.volume_box_ref,
        d.shelf_location,
        d.title_so,
        d.title_en,
        d.confidentiality_level,
        d.retention_period,
        d.digitization_status,
        d.integrity_sha256 ?? null,
        req.user!.id,
        d.notes_so,
        d.notes_en,
      ]
      );
      await codeClient.query('COMMIT');
    } catch (codeErr) {
      await codeClient.query('ROLLBACK').catch(() => undefined);
      throw codeErr;
    } finally {
      codeClient.release();
    }
    const fetched = await pool.query(`${ARCHIVE_SELECT} WHERE a.id = $1`, [inserted.rows[0].id]);
    const archive = mapArchive(fetched.rows[0], true);
    await recordAuditEvent({
      actorId: req.user!.id,
      actorUsername: req.user!.username,
      actorRole: req.user!.role,
      action: 'ARCHIVE_CREATED',
      entityType: 'digital_archive',
      entityId: archive.id,
      outcome: 'SUCCESS',
      details: { archiveCode, originalCaseNumber: d.original_case_number, confidentiality: d.confidentiality_level },
      req,
    });
    res.status(201).json({ archive });
  } catch (err) {
    next(err);
  }
});

/** POST /archives/transfer — move a closed case into the digital archive registry. */
const transferSchema = z.object({
  case_id: z.string().uuid(),
  volume_box_ref: z.string().min(2).max(120),
  shelf_location: z.string().min(2).max(300),
  retention_period: z.enum(['permanent', '25_years', '10_years']).default('25_years'),
  notes_so: z.string().max(4000).optional(),
  notes_en: z.string().max(4000).optional(),
});

archivesRouter.post('/transfer', requirePermission('archives:create'), async (req: Request, res: Response, next: NextFunction) => {
  try {
    const parsed = transferSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'VALIDATION_ERROR', message: 'Invalid transfer data.', details: parsed.error.issues });
      return;
    }
    const d = parsed.data;
    const pool = getPool();
    const caseRes = await pool.query('SELECT * FROM cases WHERE id = $1', [d.case_id]);
    if (caseRes.rows.length === 0) {
      res.status(404).json({ error: 'NOT_FOUND', message: 'Case not found.' });
      return;
    }
    const kase = caseRes.rows[0];
    const grants = await getActiveGrantCaseIds(req.user!.id);
    if (!isPrivilegedForCase(req.user!, { ...kase, id: kase.id }, grants) && kase.confidentiality_level !== 'public_record') {
      await denyAndAudit(req, res, {
        action: 'ARCHIVE_TRANSFER_DENIED',
        entityType: 'case',
        entityId: String(kase.id),
        reason: 'Restricted/confidential cases may only be archived by privileged judicial/records officers.',
      });
      return;
    }
    const archiveLevel =
      kase.confidentiality_level === 'confidential'
        ? 'confidential_archive'
        : kase.confidentiality_level === 'restricted'
          ? 'restricted_archive'
          : 'public_archive';
    const courtRes = await pool.query('SELECT district FROM courts WHERE id = $1', [kase.court_id]);
    const district = courtRes.rows[0]?.district ?? 'Sool';
    const docHashRes = await pool.query('SELECT sha256_hash FROM case_documents WHERE case_id = $1 ORDER BY created_at DESC LIMIT 1', [kase.id]);
    const integrity = docHashRes.rows[0]?.sha256_hash ?? null;
    if (!(req.user!.role === 'records_officer' || req.user!.role === 'chief_justice' || canMutateCase(req.user!, { court_id: String(kase.court_id), assigned_judge_id: kase.assigned_judge_id ?? null }))) {
      await denyAndAudit(req, res, {
        action: 'ARCHIVE_TRANSFER_DENIED',
        entityType: 'case',
        entityId: String(kase.id),
        reason: 'Only the records officer, the owning court, the assigned judge or the Chief Justice may transfer this case to the archive.',
        details: { actorCourt: req.user!.court_id, caseCourt: kase.court_id },
      });
      return;
    }
    const archiveYear = new Date().getFullYear();
    let archiveCode = '';
    const codeClient = await pool.connect();
    let inserted;
    try {
      await codeClient.query('BEGIN');
      await codeClient.query('SELECT pg_advisory_xact_lock(hashtext($1))', [`archive-seq:${archiveYear}`]);
      archiveCode = await allocateArchiveCode(codeClient, archiveYear);
      inserted = await codeClient.query(
      `INSERT INTO digital_archives (
         archive_code, original_case_id, original_case_number, court_id, district, archive_year,
         volume_box_ref, shelf_location, title_so, title_en, confidentiality_level, retention_period,
         digitization_status, integrity_sha256, archived_by_id, notes_so, notes_en, is_demo_data
       ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,'digitized',$13,$14,$15,$16,TRUE) RETURNING id`,
      [
        archiveCode,
        kase.id,
        kase.case_number,
        kase.court_id,
        district,
        archiveYear,
        d.volume_box_ref,
        d.shelf_location,
        `Kaydka Dijitaalka — ${kase.case_number}`,
        `Digital Archive — ${kase.case_number}`,
        archiveLevel,
        d.retention_period,
        integrity,
        req.user!.id,
        d.notes_so ?? 'Kiis loo wareejiyay kaydka dijitaalka (DEMO).',
        d.notes_en ?? 'Case transferred to the digital archive registry (DEMO).',
      ]
      );
      await codeClient.query('COMMIT');
    } catch (codeErr) {
      await codeClient.query('ROLLBACK').catch(() => undefined);
      throw codeErr;
    } finally {
      codeClient.release();
    }
    await pool.query(`UPDATE cases SET status = 'archived', updated_at = NOW() WHERE id = $1`, [kase.id]);
    // Link existing case documents to the new archive volume for single-file archive retrieval.
    await pool.query('UPDATE case_documents SET archive_id = $1 WHERE case_id = $2 AND archive_id IS NULL', [inserted.rows[0].id, kase.id]);
    const fetched = await pool.query(`${ARCHIVE_SELECT} WHERE a.id = $1`, [inserted.rows[0].id]);
    const archive = mapArchive(fetched.rows[0], true);
    await recordAuditEvent({
      actorId: req.user!.id,
      actorUsername: req.user!.username,
      actorRole: req.user!.role,
      action: 'CASE_ARCHIVED',
      entityType: 'digital_archive',
      entityId: archive.id,
      outcome: 'SUCCESS',
      details: { archiveCode, caseNumber: kase.case_number },
      req,
    });
    res.status(201).json({ archive });
  } catch (err) {
    next(err);
  }
});
