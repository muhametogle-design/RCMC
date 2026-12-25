import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { config } from '../config.js';

/**
 * Private document storage.
 *
 * Files are written to a private directory (mode 0700/0600) using opaque UUID
 * filenames — the original filename is kept in the database only, so a stored
 * file can never be reached by guessing a user-supplied name. Every stored
 * file is hashed with SHA-256 at write time; the hash is persisted by the
 * caller (case_documents.sha256_hash) and can be re-computed on demand to
 * provide tamper evidence.
 */

const MIME_ALLOWLIST = new Set<string>([
  'application/pdf',
  'image/jpeg',
  'image/png',
  'image/tiff',
  'image/webp',
  'text/plain',
  'text/csv',
  'application/msword',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.ms-excel',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'application/zip',
  'application/octet-stream',
]);

const EXTENSION_ALLOWLIST = new Set<string>([
  '.pdf',
  '.jpg',
  '.jpeg',
  '.png',
  '.tif',
  '.tiff',
  '.webp',
  '.txt',
  '.csv',
  '.doc',
  '.docx',
  '.xls',
  '.xlsx',
  '.zip',
]);

const BLOCKED_EXTENSIONS = new Set<string>([
  '.exe',
  '.dll',
  '.bat',
  '.cmd',
  '.sh',
  '.ps1',
  '.js',
  '.mjs',
  '.cjs',
  '.html',
  '.htm',
  '.svg',
  '.php',
  '.jar',
  '.msi',
  '.scr',
]);

function ensureDocumentsDir(): void {
  if (!fs.existsSync(config.storage.documentsDir)) {
    fs.mkdirSync(config.storage.documentsDir, { recursive: true, mode: 0o700 });
  }
}

/** Deterministic, storage-safe filename: opaque UUID + allow-listed extension. */
function buildStoredFilename(originalFilename: string): string {
  const ext = path.extname(originalFilename || '').toLowerCase();
  const safeExt = EXTENSION_ALLOWLIST.has(ext) ? ext : '.bin';
  return `${crypto.randomUUID()}${safeExt}`;
}

/** Resolve a stored filename to an absolute path, refusing traversal attempts. */
export function getSecureDocumentPath(storedFilename: string): string {
  const base = path.resolve(config.storage.documentsDir);
  const candidate = path.resolve(base, storedFilename);
  if (candidate !== base && !candidate.startsWith(`${base}${path.sep}`)) {
    throw new Error('Invalid stored filename (path traversal refused).');
  }
  return candidate;
}

export interface StoredDocument {
  storedFilename: string;
  fileSizeBytes: number;
  sha256Hash: string;
}

/** Persist a buffer privately and return its opaque name, size and SHA-256. */
export function storeSecureBuffer(originalFilename: string, buffer: Buffer): StoredDocument {
  ensureDocumentsDir();
  const storedFilename = buildStoredFilename(originalFilename);
  const fullPath = getSecureDocumentPath(storedFilename);
  fs.writeFileSync(fullPath, buffer, { mode: 0o600 });
  const sha256Hash = crypto.createHash('sha256').update(buffer).digest('hex');
  return { storedFilename, fileSizeBytes: buffer.byteLength, sha256Hash };
}

export interface UploadValidation {
  valid: boolean;
  reason?: string;
}

const SIGNATURES: Record<string, (buf: Buffer) => boolean> = {
  '.pdf': (b) => b.subarray(0, 5).toString('latin1') === '%PDF-',
  '.jpg': (b) => b.length > 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff,
  '.jpeg': (b) => b.length > 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff,
  '.png': (b) => b.length > 8 && b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])),
  '.tif': (b) => b.length > 4 && (b.subarray(0, 4).toString('latin1') === 'II*\0' || b.subarray(0, 4).toString('latin1') === 'MM\0*'),
  '.tiff': (b) => b.length > 4 && (b.subarray(0, 4).toString('latin1') === 'II*\0' || b.subarray(0, 4).toString('latin1') === 'MM\0*'),
  '.webp': (b) => b.length > 12 && b.subarray(0, 4).toString('latin1') === 'RIFF' && b.subarray(8, 12).toString('latin1') === 'WEBP',
  // OOXML (docx/xlsx) and plain zip archives share the ZIP local-file signature.
  '.zip': (b) => b.length > 4 && b.subarray(0, 4).equals(Buffer.from([0x50, 0x4b, 0x03, 0x04])),
  '.docx': (b) => b.length > 4 && b.subarray(0, 4).equals(Buffer.from([0x50, 0x4b, 0x03, 0x04])),
  '.xlsx': (b) => b.length > 4 && b.subarray(0, 4).equals(Buffer.from([0x50, 0x4b, 0x03, 0x04])),
  // Legacy MS Office (OLE compound file).
  '.doc': (b) => b.length > 8 && b.subarray(0, 8).equals(Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1])),
  '.xls': (b) => b.length > 8 && b.subarray(0, 8).equals(Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1])),
};

/** Plain-text formats must decode as UTF-8 and must not contain NUL bytes. */
function isPlainText(buf: Buffer): boolean {
  if (buf.includes(0)) return false;
  const decoded = buf.toString('utf8');
  return !decoded.includes('\uFFFD');
}

/**
 * Content sniffing: the bytes must match the claimed extension. This blocks executable or
 * script payloads renamed to .pdf/.jpg and cannot be bypassed by a forged multipart MIME type.
 */
export function validateUploadContent(originalFilename: string, buffer: Buffer): UploadValidation {
  const ext = path.extname(originalFilename || '').toLowerCase();
  if (ext === '.txt' || ext === '.csv') {
    return isPlainText(buffer) ? { valid: true } : { valid: false, reason: 'The text file is not valid UTF-8 text.' };
  }
  const check = SIGNATURES[ext];
  if (!check) {
    return { valid: false, reason: `File type ${ext} is not on the accepted document list.` };
  }
  if (!check(buffer)) {
    return { valid: false, reason: `The uploaded content does not match the declared file type (${ext}).` };
  }
  return { valid: true };
}

/** Strip control characters and header-breaking characters from a filename used in headers. */
export function sanitizeDownloadFilename(originalFilename: string): string {
  const cleaned = String(originalFilename || 'document')
    .replace(/[\r\n\t]/g, ' ')
    .replace(/["\\]/g, '_')
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u001f\u007f]/g, '')
    .trim()
    .slice(0, 180);
  return cleaned || 'document';
}

/** Allow-list validation for uploaded court documents (extension + MIME + size). */
export function validateUploadFile(originalFilename: string, mimeType: string, sizeBytes: number): UploadValidation {
  if (!Number.isFinite(sizeBytes) || sizeBytes <= 0) {
    return { valid: false, reason: 'The uploaded file is empty.' };
  }
  if (sizeBytes > config.storage.maxUploadBytes) {
    return {
      valid: false,
      reason: `File exceeds the maximum upload size of ${Math.round(config.storage.maxUploadBytes / (1024 * 1024))} MB.`,
    };
  }
  const ext = path.extname(originalFilename || '').toLowerCase();
  if (!ext) {
    return { valid: false, reason: 'Files without an extension are not accepted.' };
  }
  if (BLOCKED_EXTENSIONS.has(ext)) {
    return { valid: false, reason: `File type ${ext} is not permitted for court records.` };
  }
  if (!EXTENSION_ALLOWLIST.has(ext)) {
    return { valid: false, reason: `File type ${ext} is not on the accepted document list.` };
  }
  const mime = (mimeType || 'application/octet-stream').toLowerCase();
  if (!MIME_ALLOWLIST.has(mime)) {
    return { valid: false, reason: `Content type ${mime} is not accepted for court records.` };
  }
  return { valid: true };
}

export interface StoredHashVerification {
  valid: boolean;
  exists: boolean;
  computedHash: string | null;
  sizeBytes: number | null;
}

/** Recompute the SHA-256 of a stored file and compare it with the recorded hash. */
export function verifyStoredDocumentHash(storedFilename: string, expectedHash: string): StoredHashVerification {
  try {
    const fullPath = getSecureDocumentPath(storedFilename);
    if (!fs.existsSync(fullPath)) {
      return { valid: false, exists: false, computedHash: null, sizeBytes: null };
    }
    const buffer = fs.readFileSync(fullPath);
    const computedHash = crypto.createHash('sha256').update(buffer).digest('hex');
    return {
      valid: computedHash === expectedHash,
      exists: true,
      computedHash,
      sizeBytes: buffer.byteLength,
    };
  } catch {
    return { valid: false, exists: false, computedHash: null, sizeBytes: null };
  }
}

export interface StorageMetrics {
  documentsDir: string;
  backupsDir: string;
  documentFileCount: number;
  totalDocumentBytes: number;
  backupFileCount: number;
  totalBackupBytes: number;
  maxUploadMb: number;
}

function directoryStats(dir: string): { count: number; bytes: number } {
  if (!fs.existsSync(dir)) return { count: 0, bytes: 0 };
  let count = 0;
  let bytes = 0;
  for (const entry of fs.readdirSync(dir)) {
    const full = path.join(dir, entry);
    try {
      const stat = fs.statSync(full);
      if (stat.isFile()) {
        count += 1;
        bytes += stat.size;
      }
    } catch {
      // Skip files that vanished between readdir and stat.
    }
  }
  return { count, bytes };
}

/** Aggregate storage usage for the Settings → Backups panel. */
export function getStorageMetrics(): StorageMetrics {
  const docs = directoryStats(config.storage.documentsDir);
  const backups = directoryStats(config.storage.backupsDir);
  return {
    documentsDir: config.storage.documentsDir,
    backupsDir: config.storage.backupsDir,
    documentFileCount: docs.count,
    totalDocumentBytes: docs.bytes,
    backupFileCount: backups.count,
    totalBackupBytes: backups.bytes,
    maxUploadMb: Math.round(config.storage.maxUploadBytes / (1024 * 1024)),
  };
}
