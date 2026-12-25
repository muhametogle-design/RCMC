import { execFile } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { config } from '../config.js';

export interface ScanResult {
  clean: boolean;
  scanner: string;
  signature?: string;
  detail?: string;
}

/** Well-known antivirus test signature — detected even when no external engine is installed. */
const EICAR = 'X5O!P%@AP[4\\PZX54(P^)7CC)7}$EICAR-STANDARD-ANTIVIRUS-TEST-FILE!$H+H*';

/**
 * Document antivirus gate.
 *
 * An external engine is plugged in via RCMS_AV_SCANNER (e.g. `clamdscan --no-summary`); the
 * uploaded file is written to a private temp file, scanned, and deleted. Any scanner error,
 * timeout or non-zero exit FAILS CLOSED — uploads are rejected rather than stored unscanned.
 *
 * When no engine is configured, the built-in signature check (EICAR and executable/script
 * magic bytes already covered by content sniffing) still runs. Production deployments must
 * configure a real engine (enforced by security/envValidation.ts).
 */
export async function scanUpload(buffer: Buffer, originalFilename: string): Promise<ScanResult> {
  const text = buffer.subarray(0, Math.min(buffer.length, 8192)).toString('latin1');
  if (text.includes(EICAR)) {
    return { clean: false, scanner: 'builtin-eicar', signature: 'EICAR-Test-File', detail: 'Antivirus test signature detected.' };
  }

  const scanner = process.env.RCMS_AV_SCANNER?.trim();
  if (!scanner) {
    return { clean: true, scanner: 'builtin', detail: 'No external antivirus engine configured; built-in signature check only.' };
  }

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'rcms-av-'));
  const ext = path.extname(originalFilename).replace(/[^.\w]/g, '').slice(0, 12) || '.bin';
  const tmpFile = path.join(tmpDir, `upload-${crypto.randomBytes(8).toString('hex')}${ext}`);
  try {
    fs.writeFileSync(tmpFile, buffer, { mode: 0o600 });
    const [command, ...baseArgs] = scanner.split(/\s+/);
    const timeoutMs = Number(process.env.RCMS_AV_TIMEOUT_MS || 15000);
    const { code, stdout, stderr } = await new Promise<{ code: number; stdout: string; stderr: string }>((resolve, reject) => {
      execFile(command, [...baseArgs, tmpFile], { timeout: timeoutMs, maxBuffer: 1024 * 1024 }, (err, out, errOut) => {
        if (err && typeof (err as { code?: unknown }).code === 'string') {
          // Spawn failure (binary missing) — fail closed.
          reject(err);
          return;
        }
        resolve({ code: err ? Number((err as { code?: number }).code ?? 1) : 0, stdout: String(out), stderr: String(errOut) });
      });
    });
    if (code !== 0) {
      const detail = `${stdout}\n${stderr}`.trim().slice(0, 500);
      return { clean: false, scanner, signature: 'AV_ENGINE_FLAGGED', detail: detail || `Scanner exited with code ${code}.` };
    }
    return { clean: true, scanner };
  } catch (err) {
    return {
      clean: false,
      scanner,
      signature: 'AV_SCANNER_ERROR',
      detail: `Antivirus scan could not complete (${(err as Error).message}); upload rejected (fail closed).`,
    };
  } finally {
    try {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    } catch {
      // ignore temp cleanup failures
    }
  }
}

/** Startup notice so operators know whether uploads are really being scanned. */
export function antivirusStatus(): { configured: boolean; scanner: string | null; note: string } {
  const scanner = process.env.RCMS_AV_SCANNER?.trim() || null;
  return {
    configured: Boolean(scanner),
    scanner,
    note: scanner
      ? 'External antivirus engine configured; uploads fail closed.'
      : `No external engine configured (NODE_ENV=${config.env}); built-in EICAR check only.`,
  };
}
