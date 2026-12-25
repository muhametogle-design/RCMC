/**
 * Verify a signed RCMS audit export offline.
 *
 * Usage: npx tsx scripts/verify-audit-export.ts <export.json>
 * Exit 0 when the payload hash, hash chain and HMAC signature are all valid.
 */
import fs from 'node:fs';
import { verifyAuditExport, type AuditExportPackage } from '../server/src/security/auditExport.js';

const file = process.argv[2];
if (!file) {
  console.error('Usage: npx tsx scripts/verify-audit-export.ts <export.json>');
  process.exit(2);
}
const pkg = JSON.parse(fs.readFileSync(file, 'utf8')) as AuditExportPackage;
const result = verifyAuditExport(pkg);
console.log(JSON.stringify(result, null, 2));
if (!result.valid) process.exit(1);
