import fs from 'node:fs';
import { Router, type Request, type Response, type NextFunction } from 'express';
import multer from 'multer';
import { requireAuth, requirePermission, denyAndAudit } from '../middleware/auth.js';
import { getPool } from '../db/postgres.js';
import { recordAuditEvent } from '../security/audit.js';
import {
  storeSecureBuffer,
  validateUploadFile,
  validateUploadContent,
  sanitizeDownloadFilename,
  getSecureDocumentPath,
  verifyStoredDocumentHash,
} from '../storage/documents.js';
import { canMutateCase } from '../security/courtScope.js';
import { canReadCaseRecord, hasRegionWideReadAccess } from '../security/courtScope.js';
import { scanUpload } from '../security/antivirus.js';
import { fetchCaseAccessContext, getActiveGrantCaseIds, isPrivilegedForCase, archiveLevelToConfidentiality, isoDate } from '../security/guards.js';
import { config } from '../config.js';

export const documentsRouter = Router();
documentsRouter.use(requireAuth);

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: config.storage.maxUploadBytes, files: 1 },
});

export function mapDocument(row: Record<string, unknown>) {
  return {
    id: String(row.id),
    case_id: row.case_id ? String(row.case_id) : null,
    archive_id: row.archive_id ? String(row.archive_id) : null,
    title_so: String(row.title_so),
    title_en: String(row.title_en),
    document_type: row.document_type,
    confidentiality_level: row.confidentiality_level,
    original_filename: String(row.original_filename),
    mime_type: String(row.mime_type),
    file_size_bytes: Number(row.file_size_bytes),
    sha256_hash: String(row.sha256_hash),
    uploaded_by_id: String(row.uploaded_by_id),
    uploaded_by_name: (row.uploaded_by_name as string | null) ?? undefined,
    is_demo_data: Boolean(row.is_demo_data),
    created_at: isoDate(row.created_at),
  };
}

async function assertDocumentAccess(req: Request, res: Response, docRow: Record<string, unknown>): Promise<boolean> {
  const user = req.user!;
  const grants = await getActiveGrantCaseIds(user.id);
  let level = String(docRow.confidentiality_level);

  if (docRow.case_id) {
    const ctx = await fetchCaseAccessContext(String(docRow.case_id));
    if (!ctx) {
      res.status(404).json({ error: 'NOT_FOUND', message: 'Linked case not found.' });
      return false;
    }
    if (!canReadCaseRecord(user, ctx, grants)) {
      await denyAndAudit(req, res, {
        action: 'DOCUMENT_ACCESS_DENIED',
        entityType: 'case_document',
        entityId: String(docRow.id),
        reason: 'This document belongs to another court. Case files are isolated to the owning court unless regional oversight authority or an explicit case authorization applies.',
        details: { caseId: ctx.id, caseCourt: ctx.court_id, actorCourt: user.court_id },
      });
      return false;
    }
    level = ctx.confidentiality_level;
    if (level !== 'public_record' && !isPrivilegedForCase(user, { ...ctx, id: ctx.id }, grants)) {
      await denyAndAudit(req, res, {
        action: 'DOCUMENT_ACCESS_DENIED',
        entityType: 'case_document',
        entityId: String(docRow.id),
        reason: 'This document belongs to a restricted/confidential case. Access requires Chief Justice, assigned Judge, or explicit case authorization.',
        details: { caseId: ctx.id, confidentiality: level },
      });
      return false;
    }
    return true;
  }

  if (docRow.archive_id) {
    const pool = getPool();
    const arc = await pool.query('SELECT * FROM digital_archives WHERE id = $1', [docRow.archive_id]);
    if (arc.rows.length === 0) {
      res.status(404).json({ error: 'NOT_FOUND', message: 'Linked archive not found.' });
      return false;
    }
    const a = arc.rows[0];
    if (!hasRegionWideReadAccess(user) && String(a.court_id) !== user.court_id) {
      await denyAndAudit(req, res, {
        action: 'DOCUMENT_ACCESS_DENIED',
        entityType: 'case_document',
        entityId: String(docRow.id),
        reason: 'This archival document belongs to another court archive.',
        details: { archiveId: String(a.id), archiveCourt: a.court_id, actorCourt: user.court_id },
      });
      return false;
    }
    level = archiveLevelToConfidentiality(String(a.confidentiality_level));
    const privileged =
      user.role === 'chief_justice' ||
      (user.role === 'records_officer' && user.confidential_clearance) ||
      String(a.archived_by_id) === user.id;
    if (level !== 'public_record' && !privileged) {
      await denyAndAudit(req, res, {
        action: 'DOCUMENT_ACCESS_DENIED',
        entityType: 'case_document',
        entityId: String(docRow.id),
        reason: 'This archival document is restricted/confidential and requires explicit authorization.',
        details: { archiveId: String(a.id) },
      });
      return false;
    }
    return true;
  }
  return true;
}

/** POST /documents — upload to a case ({case_id}) or archive ({archive_id}). */
documentsRouter.post('/', requirePermission('documents:upload'), upload.single('file'), async (req: Request, res: Response, next: NextFunction) => {
  try {
    const file = req.file;
    if (!file) {
      res.status(400).json({ error: 'VALIDATION_ERROR', message: 'A file upload is required (field name: file).' });
      return;
    }
    const titleSo = typeof req.body?.title_so === 'string' && req.body.title_so.trim() ? req.body.title_so : file.originalname;
    const titleEn = typeof req.body?.title_en === 'string' && req.body.title_en.trim() ? req.body.title_en : file.originalname;
    const documentType = typeof req.body?.document_type === 'string' ? req.body.document_type : 'other';
    const allowedTypes = ['case_filing', 'evidence_record', 'hearing_minutes', 'judgment_order', 'appeal_submission', 'archival_scan', 'referral_package', 'other'];
    if (!allowedTypes.includes(documentType)) {
      res.status(400).json({ error: 'VALIDATION_ERROR', message: 'Invalid document_type.' });
      return;
    }
    const valid = validateUploadFile(file.originalname, file.mimetype, file.size);
    if (!valid.valid) {
      res.status(400).json({ error: 'UPLOAD_REJECTED', message: valid.reason });
      return;
    }
    const contentValid = validateUploadContent(file.originalname, file.buffer);
    if (!contentValid.valid) {
      await recordAuditEvent({
        actorId: req.user!.id,
        actorUsername: req.user!.username,
        actorRole: req.user!.role,
        action: 'DOCUMENT_UPLOAD_REJECTED',
        entityType: 'case_document',
        entityId: null,
        outcome: 'DENIED',
        details: { filename: file.originalname.slice(0, 200), mimeType: file.mimetype, size: file.size, reason: contentValid.reason },
        req,
      }).catch(() => undefined);
      res.status(400).json({
        error: 'UPLOAD_REJECTED',
        message: contentValid.reason ?? 'Uploaded content does not match the declared file type.',
      });
      return;
    }

    const caseId = typeof req.body?.case_id === 'string' && req.body.case_id ? req.body.case_id : null;
    const archiveId = typeof req.body?.archive_id === 'string' && req.body.archive_id ? req.body.archive_id : null;
    if (!caseId && !archiveId) {
      res.status(400).json({ error: 'VALIDATION_ERROR', message: 'case_id or archive_id is required.' });
      return;
    }

    const pool = getPool();
    let confidentiality = 'public_record';
    if (caseId) {
      const ctx = await fetchCaseAccessContext(caseId);
      if (!ctx) {
        res.status(404).json({ error: 'NOT_FOUND', message: 'Case not found.' });
        return;
      }
      if (!canMutateCase(req.user!, ctx)) {
        await denyAndAudit(req, res, {
          action: 'DOCUMENT_UPLOAD_DENIED',
          entityType: 'case',
          entityId: caseId,
          reason: 'You may only file documents into cases of your own court or cases assigned to you.',
          details: { actorCourt: req.user!.court_id, caseCourt: ctx.court_id },
        });
        return;
      }
      confidentiality = ctx.confidentiality_level;
      const grants = await getActiveGrantCaseIds(req.user!.id);
      if (confidentiality !== 'public_record' && !isPrivilegedForCase(req.user!, { ...ctx, id: ctx.id }, grants)) {
        await denyAndAudit(req, res, {
          action: 'DOCUMENT_UPLOAD_DENIED',
          entityType: 'case',
          entityId: caseId,
          reason: 'You are not authorized to file documents into a restricted/confidential case.',
        });
        return;
      }
    }
    if (archiveId) {
      const arc = await pool.query('SELECT * FROM digital_archives WHERE id = $1', [archiveId]);
      if (arc.rows.length === 0) {
        res.status(404).json({ error: 'NOT_FOUND', message: 'Archive not found.' });
        return;
      }
      if (!hasRegionWideReadAccess(req.user!) && String(arc.rows[0].court_id) !== req.user!.court_id) {
        res.status(403).json({ error: 'FORBIDDEN', message: 'You may only upload scans into archives of your own court.' });
        return;
      }
      confidentiality = archiveLevelToConfidentiality(String(arc.rows[0].confidentiality_level));
      if (confidentiality !== 'public_record' && req.user!.role !== 'chief_justice' && req.user!.role !== 'records_officer' && String(arc.rows[0].archived_by_id) !== req.user!.id) {
        await denyAndAudit(req, res, {
          action: 'DOCUMENT_UPLOAD_DENIED',
          entityType: 'digital_archive',
          entityId: archiveId,
          reason: 'You are not authorized to upload scans into this restricted/confidential archive.',
        });
        return;
      }
    }

    const scan = await scanUpload(file.buffer, file.originalname);
    if (!scan.clean) {
      await recordAuditEvent({
        actorId: req.user!.id,
        actorUsername: req.user!.username,
        actorRole: req.user!.role,
        action: 'DOCUMENT_UPLOAD_REJECTED',
        entityType: 'document_upload',
        entityId: null,
        outcome: 'DENIED',
        details: { filename: file.originalname.slice(0, 200), scanner: scan.scanner, signature: scan.signature, reason: scan.detail },
        req,
      }).catch(() => undefined);
      res.status(400).json({
        error: 'VIRUS_DETECTED',
        message: 'The uploaded file failed the antivirus scan and was rejected.',
        scanner: scan.scanner,
        signature: scan.signature,
      });
      return;
    }

    const stored = storeSecureBuffer(file.originalname, file.buffer);
    const inserted = await pool.query(
      `INSERT INTO case_documents (
         case_id, archive_id, title_so, title_en, document_type, confidentiality_level,
         original_filename, stored_filename, mime_type, file_size_bytes, sha256_hash, uploaded_by_id, is_demo_data
       ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,TRUE)
       RETURNING *, (SELECT full_name_en FROM users WHERE id = uploaded_by_id) AS uploaded_by_name`,
      [
        caseId,
        archiveId,
        titleSo,
        titleEn,
        documentType,
        confidentiality,
        file.originalname.slice(0, 255),
        stored.storedFilename,
        file.mimetype || 'application/octet-stream',
        stored.fileSizeBytes,
        stored.sha256Hash,
        req.user!.id,
      ]
    );
    const document = mapDocument(inserted.rows[0]);
    if (archiveId) {
      await pool.query('UPDATE digital_archives SET integrity_sha256 = $1, updated_at = NOW() WHERE id = $2', [stored.sha256Hash, archiveId]);
    }
    await recordAuditEvent({
      actorId: req.user!.id,
      actorUsername: req.user!.username,
      actorRole: req.user!.role,
      action: 'DOCUMENT_UPLOADED',
      entityType: 'case_document',
      entityId: document.id,
      outcome: 'SUCCESS',
      details: { caseId, archiveId, filename: document.original_filename, sha256: document.sha256_hash, confidentiality },
      req,
    });
    res.status(201).json({ document });
  } catch (err) {
    next(err);
  }
});

/** GET /documents/:id — metadata only after access check (no stored filename leaked). */
documentsRouter.get('/:id', requirePermission('documents:download'), async (req: Request, res: Response, next: NextFunction) => {
  try {
    const pool = getPool();
    const docRes = await pool.query(
      `SELECT d.*, u.full_name_en AS uploaded_by_name FROM case_documents d JOIN users u ON u.id = d.uploaded_by_id WHERE d.id = $1`,
      [req.params.id]
    );
    if (docRes.rows.length === 0) {
      res.status(404).json({ error: 'NOT_FOUND', message: 'Document not found.' });
      return;
    }
    if (!(await assertDocumentAccess(req, res, docRes.rows[0]))) return;
    res.json({ document: mapDocument(docRes.rows[0]) });
  } catch (err) {
    next(err);
  }
});

/** GET /documents/:id/download — streams the private file with audit logging. */
documentsRouter.get('/:id/download', requirePermission('documents:download'), async (req: Request, res: Response, next: NextFunction) => {
  try {
    const pool = getPool();
    const docRes = await pool.query('SELECT * FROM case_documents WHERE id = $1', [req.params.id]);
    if (docRes.rows.length === 0) {
      res.status(404).json({ error: 'NOT_FOUND', message: 'Document not found.' });
      return;
    }
    const doc = docRes.rows[0];
    if (!(await assertDocumentAccess(req, res, doc))) return;
    const fullPath = getSecureDocumentPath(String(doc.stored_filename));
    if (!fs.existsSync(fullPath)) {
      res.status(404).json({ error: 'NOT_FOUND', message: 'Stored file is missing on the server.' });
      return;
    }
    await recordAuditEvent({
      actorId: req.user!.id,
      actorUsername: req.user!.username,
      actorRole: req.user!.role,
      action: 'DOCUMENT_DOWNLOADED',
      entityType: 'case_document',
      entityId: String(doc.id),
      outcome: 'SUCCESS',
      details: { filename: doc.original_filename, caseId: doc.case_id ?? null, archiveId: doc.archive_id ?? null },
      req,
    });
    const safeFilename = sanitizeDownloadFilename(String(doc.original_filename));
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="${safeFilename.replace(/[^\x20-\x7e]/g, '_')}"; filename*=UTF-8''${encodeURIComponent(safeFilename)}`
    );
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'no-store');
    fs.createReadStream(fullPath).pipe(res);
  } catch (err) {
    next(err);
  }
});

/** POST /documents/:id/verify-integrity — recompute SHA-256 and compare. */
documentsRouter.post('/:id/verify-integrity', requirePermission('documents:verify_integrity'), async (req: Request, res: Response, next: NextFunction) => {
  try {
    const pool = getPool();
    const docRes = await pool.query('SELECT * FROM case_documents WHERE id = $1', [req.params.id]);
    if (docRes.rows.length === 0) {
      res.status(404).json({ error: 'NOT_FOUND', message: 'Document not found.' });
      return;
    }
    const doc = docRes.rows[0];
    if (!(await assertDocumentAccess(req, res, doc))) return;
    const result = verifyStoredDocumentHash(String(doc.stored_filename), String(doc.sha256_hash));
    await recordAuditEvent({
      actorId: req.user!.id,
      actorUsername: req.user!.username,
      actorRole: req.user!.role,
      action: 'DOCUMENT_INTEGRITY_CHECK',
      entityType: 'case_document',
      entityId: String(doc.id),
      outcome: result.valid ? 'SUCCESS' : 'WARNING',
      details: { expected: doc.sha256_hash, computed: result.computedHash, exists: result.exists, valid: result.valid },
      req,
    });
    res.json({ valid: result.valid, exists: result.exists, expectedHash: doc.sha256_hash, computedHash: result.computedHash, sizeBytes: result.sizeBytes });
  } catch (err) {
    next(err);
  }
});
