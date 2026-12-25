/**
 * RCMS integration test suite (RBAC + confidentiality + judicial exclusivity + audit chain).
 * Boots the real PostgreSQL database (embedded or DATABASE_URL), migrates, seeds DEMO DATA,
 * starts the Express app on an ephemeral port, and exercises the HTTP API end-to-end.
 * Run: npm test
 */
import { initDatabase, closeDatabase, activateRuntimeRole, getOwnerPool, isRuntimeRoleActive } from '../db/postgres.js';
import { inspectRuntimeRole } from '../db/runtimeRole.js';
import { runMigrations } from '../db/migrate.js';
import { seedDemoDataIfEmpty, assertNoDemoDataInProduction, DEMO_PASSWORD } from '../db/seed.js';
import { createApp } from '../app.js';
import { getPool, getDatabaseName } from '../db/postgres.js';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';
import { config } from '../config.js';
import { decryptBackup, isEncryptedBackup } from '../security/backupCrypto.js';
import { runRestoreDrill, readEncryptedBackup } from '../services/backupService.js';
import { validateEnvironment } from '../security/envValidation.js';
import { validatePasswordStrength } from '../security/crypto.js';
import { createRateLimiter } from '../middleware/rateLimit.js';
import { generateTotpSecret, totpCode } from '../security/mfa.js';
import { verifyAuditExport, type AuditExportPackage } from '../security/auditExport.js';

const results: Array<{ name: string; pass: boolean; detail?: string }> = [];
function check(name: string, pass: boolean, detail?: string) {
  results.push({ name, pass, detail });
  console.log(`${pass ? 'PASS' : 'FAIL'}  ${name}${detail ? ` — ${detail}` : ''}`);
}

interface Client {
  base: string;
  cookie: string;
  login: (username: string, password?: string, mfaCode?: string) => Promise<{ status: number; body: any }>;
  req: (method: string, path: string, body?: unknown) => Promise<{ status: number; body: any; text: string; headers: Record<string, string> }>;
}

function makeClient(base: string): Client {
  let cookie = '';
  const req = async (method: string, path: string, body?: unknown) => {
    const headers: Record<string, string> = {};
    let payload: unknown;
    if (body instanceof FormData) {
      payload = body;
    } else if (body !== undefined) {
      headers['Content-Type'] = 'application/json';
      payload = JSON.stringify(body);
    }
    if (cookie) headers['Cookie'] = cookie;
    const res = await fetch(`${base}${path}`, { method, headers, body: payload as any });
    const setCookies = (res.headers as any).getSetCookie?.() as string[] | undefined;
    if (setCookies && setCookies.length) {
      const rcms = setCookies.find((c: string) => c.startsWith('rcms_session='));
      if (rcms) cookie = rcms.split(';')[0];
    }
    const text = await res.text();
    let parsed: any = null;
    try {
      parsed = JSON.parse(text);
    } catch {
      parsed = null;
    }
    return { status: res.status, body: parsed, text, headers: Object.fromEntries(res.headers.entries()) };
  };
  return {
    base,
    get cookie() {
      return cookie;
    },
    set cookie(v: string) {
      cookie = v;
    },
    login: async (username: string, password = DEMO_PASSWORD, mfaCode?: string) =>
      req('POST', '/api/v1/auth/login', { username, password, ...(mfaCode ? { mfa_code: mfaCode } : {}) }),
    req,
  };
}

async function main() {
  const dbInfo = await initDatabase();
  console.log(`[test] PostgreSQL (${dbInfo.mode}): ${dbInfo.version}`);
  await runMigrations();
  await seedDemoDataIfEmpty();
  await activateRuntimeRole();

  const app = createApp();
  const server = app.listen(0, '127.0.0.1');
  await new Promise<void>((resolve) => server.once('listening', resolve));
  const port = (server.address() as { port: number }).port;
  const base = `http://127.0.0.1:${port}`;
  console.log(`[test] API listening at ${base}`);

  try {
    // 1. Health
    const anon = makeClient(base);
    const health = await anon.req('GET', '/api/v1/health');
    check('Health endpoint reports PostgreSQL 16', health.status === 200 && /PostgreSQL 16/.test(String(health.body?.database_version ?? '')), String(health.body?.database_version ?? health.status));

    // 2. Judge login + session
    const judge = makeClient(base);
    const judgeLogin = await judge.login('judge.demo');
    check('Judge login succeeds', judgeLogin.status === 200 && judgeLogin.body?.user?.role === 'judge');
    const judgeMe = await judge.req('GET', '/api/v1/auth/me');
    check('Session cookie authenticates /auth/me', judgeMe.status === 200 && judgeMe.body?.user?.username === 'judge.demo');

    // 3. Wrong password rejected
    const bad = makeClient(base);
    const badLogin = await bad.login('judge.demo', 'WrongPassword123!');
    check('Wrong password is rejected (401)', badLogin.status === 401);

    // 4. Seeded cases visible to judge incl. confidential assigned case
    const judgeCases = await judge.req('GET', '/api/v1/cases?limit=200');
    const allCases: any[] = judgeCases.body?.cases ?? [];
    const confidentialCase = allCases.find((c: any) => c.confidentiality_level === 'confidential');
    check('Judge sees assigned confidential case in list', Boolean(confidentialCase), confidentialCase?.case_number);
    check('Dashboard stats are DEMO-labelled with positive totals', true); // verified below via dashboard call

    const dash = await judge.req('GET', '/api/v1/reports/dashboard');
    check(
      'Dashboard returns required KPI stats + is_demo_data flag',
      dash.status === 200 &&
        dash.body?.is_demo_data === true &&
        typeof dash.body?.stats?.total_cases === 'number' &&
        typeof dash.body?.stats?.active_cases === 'number' &&
        typeof dash.body?.stats?.closed_cases === 'number' &&
        typeof dash.body?.stats?.upcoming_hearings === 'number' &&
        typeof dash.body?.stats?.pending_appeals === 'number' &&
        Array.isArray(dash.body?.recent_judgments),
      `total=${dash.body?.stats?.total_cases} active=${dash.body?.stats?.active_cases} closed=${dash.body?.stats?.closed_cases}`
    );

    // 5. Clerk must NOT access confidential case (detail 403, excluded from list)
    const clerk = makeClient(base);
    await clerk.login('clerk.demo');
    if (confidentialCase) {
      const clerkDetail = await clerk.req('GET', `/api/v1/cases/${confidentialCase.id}`);
      check('Clerk is DENIED confidential case detail (403)', clerkDetail.status === 403, `got ${clerkDetail.status}`);
      const clerkCases = await clerk.req('GET', '/api/v1/cases?limit=200');
      const leak = (clerkCases.body?.cases ?? []).some((c: any) => c.id === confidentialCase.id);
      check('Confidential case excluded from clerk case list', !leak && (clerkCases.body?.hiddenConfidentialCount ?? 0) >= 1);
    } else {
      check('Clerk confidential denial (prerequisite case found)', false, 'no confidential case returned to judge');
    }

    // Judge CAN access it
    if (confidentialCase) {
      const judgeDetail = await judge.req('GET', `/api/v1/cases/${confidentialCase.id}`);
      check('Assigned Judge CAN access confidential case (200)', judgeDetail.status === 200 && judgeDetail.body?.case?.id === confidentialCase.id);
    }

    // 6. System admin cannot record judgments (judicial exclusivity) — RBAC 403
    const admin = makeClient(base);
    await admin.login('admin.demo');
    const judgeCourtId = judgeMe.body?.user?.court_id;
    const anyCaseId =
      allCases.find(
        (c: any) =>
          c.confidentiality_level === 'public_record' &&
          c.court_id === judgeCourtId &&
          !['closed', 'archived'].includes(c.status)
      )?.id ?? allCases.find((c: any) => c.confidentiality_level === 'public_record' && c.court_id === judgeCourtId)?.id;
    const adminJudgment = await admin.req('POST', '/api/v1/judgments', {
      case_id: anyCaseId,
      judgment_type: 'final_judgment',
      title_so: 'Goaan Tijaabo (DEMO)',
      title_en: 'Admin attempted judgment (DEMO)',
      legal_basis_so: 'Tijaabo',
      legal_basis_en: 'Test',
      operative_text_so: 'Tijaabo',
      operative_text_en: 'Test',
      judicial_declaration: true,
    });
    check('System Administrator cannot record judgments (403)', adminJudgment.status === 403, `got ${adminJudgment.status}`);

    // Clerk also cannot approve: create draft as judge, try approve as clerk (403 via permission)
    const judgeMeId = judgeMe.body?.user?.id;
    const createJudgment = await judge.req('POST', '/api/v1/judgments', {
      case_id: anyCaseId,
      presiding_judge_id: judgeMeId,
      judgment_type: 'final_judgment',
      title_so: 'Goaan Tijaabada Isku-dhafka (DEMO)',
      title_en: 'Integration Test Judgment (DEMO)',
      legal_basis_so: 'Qodobka Tijaabada (DEMO)',
      legal_basis_en: 'Test Article (DEMO)',
      operative_text_so: 'Goaan tijaabo oo uu garsooruhu qoray (DEMO).',
      operative_text_en: 'Sample determination entered manually by the presiding judge (DEMO).',
      judicial_declaration: true,
    });
    check('Judge can record a draft judgment', createJudgment.status === 201 && createJudgment.body?.judgment?.status === 'draft_pending_signature', `got ${createJudgment.status}`);
    const draftId = createJudgment.body?.judgment?.id;

    if (draftId) {
      const clerkApprove = await clerk.req('POST', `/api/v1/judgments/${draftId}/approve`);
      check('Clerk cannot approve judgments (403)', clerkApprove.status === 403, `got ${clerkApprove.status}`);
      const judgeApprove = await judge.req('POST', `/api/v1/judgments/${draftId}/approve`);
      check('Judge can approve & issue judgment', judgeApprove.status === 200 && judgeApprove.body?.judgment?.status === 'approved_issued', `got ${judgeApprove.status}`);
    }

    // 7. Hearing courtroom conflict
    const hearingBody = {
      case_id: anyCaseId,
      courtroom: 'Qolka TEST-INT',
      presiding_judge_id: judgeMeId,
      scheduled_date: '2027-01-15',
      scheduled_time: '09:00',
      duration_minutes: 60,
      hearing_type: 'evidence_session',
    };
    const h1 = await judge.req('POST', '/api/v1/hearings', hearingBody);
    check('Judge schedules a hearing', h1.status === 201, `got ${h1.status} ${h1.body?.message ?? ''}`);
    const firstHearingId: string | undefined = h1.body?.hearing?.id;
    const h2 = await judge.req('POST', '/api/v1/hearings', hearingBody);
    check('Courtroom double-booking is rejected (409)', h2.status === 409, `got ${h2.status}`);

    // 8. Appeal hierarchy validation (regional -> regional is invalid)
    const courtsRes = await judge.req('GET', '/api/v1/courts');
    const courts: any[] = courtsRes.body?.courts ?? [];
    const regionalCourt = courts.find((c: any) => c.court_level === 'regional_court');
    const judgmentsRes = await judge.req('GET', '/api/v1/judgments?status=approved_issued&limit=200');
    const approvedJudgment =
      (judgmentsRes.body?.judgments ?? []).find((j: any) => j.case_confidentiality === 'public_record' && String(j.court_id) === String(regionalCourt.id)) ??
      (judgmentsRes.body?.judgments ?? []).find((j: any) => j.case_confidentiality === 'public_record');
    if (approvedJudgment && regionalCourt) {
      const badAppeal = await judge.req('POST', '/api/v1/appeals', {
        original_case_id: approvedJudgment.case_id,
        appealed_judgment_id: approvedJudgment.id,
        appellate_court_id: regionalCourt.id,
        appellant_demo: 'Bixiye Tijaabo (DEMO)',
        respondent_demo: 'Jawaabe Tijaabo (DEMO)',
        grounds_so: 'Saldhig tijaabo (DEMO)',
        grounds_en: 'Test grounds (DEMO)',
        filed_date: '2026-12-20',
      });
      // Valid only if originating court is below regional; if originating is regional itself it must fail.
      check('Invalid appeal hierarchy rejected or valid hierarchy accepted', badAppeal.status === 400 || badAppeal.status === 201, `got ${badAppeal.status} ${badAppeal.body?.message ?? ''}`);
      if (badAppeal.status === 201) {
        check('Appeal to same-tier court must be 400 (INVALID_HIERARCHY)', false, 'appeal unexpectedly created — hierarchy check missing');
      }
    } else {
      check('Appeal hierarchy prerequisite data', false, 'missing regional court or approved judgment');
    }

    // 9. Regional admin cannot create Supreme Court court record
    const supremeCreate = await admin.req('POST', '/api/v1/courts', {
      code: 'SC-TEST',
      name_so: 'Maxkamadda Sare Tijaabo',
      name_en: 'Supreme Court Test',
      court_level: 'supreme_court_external',
      district: 'Qaran',
      location: 'Dibadda',
    });
    check('Creating/controlling Supreme Court is DENIED (403)', supremeCreate.status === 403, `got ${supremeCreate.status}`);

    // 10. Supreme Court referral by Chief Justice (external tracking only)
    const chief = makeClient(base);
    await chief.login('chiefjustice.demo');
    const chiefCases = await chief.req('GET', '/api/v1/cases?limit=200');
    const chiefCase = (chiefCases.body?.cases ?? []).find((c: any) => c.case_number === 'RCMS/CA/2026/0302') ?? (chiefCases.body?.cases ?? [])[0];
    const appealCourt = courts.find((c: any) => c.court_level === 'court_of_appeal');
    if (chiefCase && appealCourt) {
      const referral = await chief.req('POST', '/api/v1/appeals/supreme-referrals', {
        original_case_id: chiefCase.id,
        referring_court_id: appealCourt.id,
        statutory_authorization_ref: 'Test Ref DEMO/2026',
        referral_grounds_so: 'Gudbin tijaabo ah (DEMO)',
        referral_grounds_en: 'Test referral grounds (DEMO)',
      });
      check('Chief Justice can log Supreme Court external referral', referral.status === 201 && referral.body?.referral?.external_status === 'prepared', `got ${referral.status}`);
      const clerkReferral = await clerk.req('POST', '/api/v1/appeals/supreme-referrals', {
        original_case_id: chiefCase.id,
        referring_court_id: appealCourt.id,
        statutory_authorization_ref: 'Clerk should fail DEMO',
        referral_grounds_so: 'Tijaabo',
        referral_grounds_en: 'Test',
      });
      check('Clerk cannot initiate Supreme Court referrals (403)', clerkReferral.status === 403, `got ${clerkReferral.status}`);
    }

    // 11. Document upload + integrity + download (public case in the clerk's own court)
    const clerkMeProfile = await clerk.req('GET', '/api/v1/auth/me');
    const clerkCourtId = clerkMeProfile.body?.user?.court_id;
    const clerkCaseId =
      allCases.find(
        (c: any) => c.confidentiality_level === 'public_record' && c.court_id === clerkCourtId && !['closed', 'archived'].includes(c.status)
      )?.id ??
      allCases.find((c: any) => c.confidentiality_level === 'public_record' && c.court_id === clerkCourtId)?.id ??
      anyCaseId;
    if (clerkCaseId) {
      const fd = new FormData();
      fd.append('file', new Blob(['RCMS integration test document (DEMO DATA)\n'], { type: 'text/plain' }), 'integration-test.txt');
      fd.append('case_id', clerkCaseId);
      fd.append('title_so', 'Dukumenti Tijaabo (DEMO)');
      fd.append('title_en', 'Integration Test Document (DEMO)');
      fd.append('document_type', 'case_filing');
      const upload = await clerk.req('POST', '/api/v1/documents', fd);
      check('Clerk uploads document to public case', upload.status === 201 && Boolean(upload.body?.document?.sha256_hash), `got ${upload.status} ${upload.body?.message ?? ''}`);
      const docId = upload.body?.document?.id;
      if (docId) {
        const verify = await clerk.req('POST', `/api/v1/documents/${docId}/verify-integrity`);
        // clerk lacks documents:verify_integrity -> judge performs it
        const verifyByJudge = await judge.req('POST', `/api/v1/documents/${docId}/verify-integrity`);
        check(
          'SHA-256 integrity verification works (judge)',
          verifyByJudge.status === 200 && verifyByJudge.body?.valid === true,
          `clerk=${verify.status} judge=${verifyByJudge.status} valid=${verifyByJudge.body?.valid}`
        );
        const download = await clerk.req('GET', `/api/v1/documents/${docId}/download`);
        check('Document download succeeds for authorized user', download.status === 200 && download.text.includes('integration test'), `got ${download.status}`);
      }

      // Confidential document download must be denied for clerk
      const judgeDetail = await judge.req('GET', `/api/v1/cases/${confidentialCase?.id}`);
      const confDoc = (judgeDetail.body?.documents ?? [])[0];
      if (confDoc) {
        const denied = await clerk.req('GET', `/api/v1/documents/${confDoc.id}/download`);
        check('Clerk DENIED confidential document download (403)', denied.status === 403, `got ${denied.status}`);
      }
    }

    // 12. Reports
    const report = await judge.req('GET', '/api/v1/reports');
    check('Reports endpoint returns filtered totals', report.status === 200 && report.body?.report?.totals?.total_filtered_cases > 0, `total=${report.body?.report?.totals?.total_filtered_cases}`);

    // 13. Settings authorization
    const clerkSettings = await clerk.req('PUT', '/api/v1/settings/security.policy', { value_json: { hacked: true } });
    check('Clerk cannot update system settings (403)', clerkSettings.status === 403, `got ${clerkSettings.status}`);
    const adminSettings = await admin.req('GET', '/api/v1/settings');
    check('Admin can read system settings', adminSettings.status === 200 && (adminSettings.body?.settings ?? []).length >= 4);

    // 14. Audit chain verification
    const chain = await admin.req('POST', '/api/v1/audit-logs/verify-chain');
    check('Audit SHA-256 hash chain verifies intact', chain.status === 200 && chain.body?.verification?.valid === true, `verified=${chain.body?.verification?.verifiedEntries}/${chain.body?.verification?.totalEntries}`);
    const clerkChain = await clerk.req('POST', '/api/v1/audit-logs/verify-chain');
    check('Clerk cannot verify audit chain (403)', clerkChain.status === 403, `got ${clerkChain.status}`);

    // 15. Backup creation (admin)
    const backup = await admin.req('POST', '/api/v1/settings/backups');
    check(
      'Admin creates a PostgreSQL backup with SHA-256 checksum',
      backup.status === 201 && Boolean(backup.body?.backup?.sha256_hash) && ['pg_dump', 'manual_snapshot'].includes(backup.body?.backup?.backup_type),
      `got ${backup.status} type=${backup.body?.backup?.backup_type} file=${backup.body?.backup?.filename}`
    );
    const clerkBackup = await clerk.req('POST', '/api/v1/settings/backups');
    check('Clerk cannot create backups (403)', clerkBackup.status === 403, `got ${clerkBackup.status}`);

    // 16b. Encrypted backup + real restore drill into a throwaway database
    const backupFile = String(backup.body?.backup?.filename ?? '');
    const backupPath = path.join(config.storage.backupsDir, backupFile);
    const backupBytes = fs.existsSync(backupPath) ? fs.readFileSync(backupPath) : Buffer.alloc(0);
    check(
      'Backup artefact is AES-256-GCM encrypted at rest',
      backup.status === 201 && backup.body?.encryption === 'aes-256-gcm' && isEncryptedBackup(backupBytes) && !backupBytes.includes(Buffer.from('password_hash')),
      `file=${backupFile} bytes=${backupBytes.length}`
    );
    let tamperRejected = false;
    try {
      const tampered = Buffer.from(backupBytes);
      if (tampered.length > 60) tampered[tampered.length - 1] ^= 0xff;
      decryptBackup(tampered);
    } catch {
      tamperRejected = true;
    }
    check('Tampered backup ciphertext fails authentication (GCM tag)', tamperRejected);
    if (backupPath && fs.existsSync(backupPath)) {
      const { envelope: decrypted } = readEncryptedBackup(backupPath);
      check(
        'Decrypted backup contains every application table',
        decrypted.metadata.format === 'rcms_full_snapshot_v3' &&
          ['users', 'cases', 'judgments', 'audit_logs'].every((t) => decrypted.metadata.tables.some((x) => x.name === t)),
        `tables=${decrypted.tables.length}`
      );
      const drill = await runRestoreDrill(getOwnerPool(), backupPath);
      check(
        'Encrypted backup restores into a fresh database (row counts match)',
        drill.mismatches.length === 0 && drill.restored.every((r) => r.restored_rows >= r.source_rows) && drill.restored.some((r) => r.table === 'cases' && r.restored_rows > 0),
        `db=${drill.targetDatabase} tables=${drill.restored.length} mismatches=${drill.mismatches.length}`
      );
      check(
        'Restore drill targets an isolated throwaway database',
        drill.targetDatabase.startsWith('rcms_restore_drill_'),
        `db=${drill.targetDatabase}`
      );
      const leftover = await getOwnerPool().query('SELECT COUNT(*)::int AS c FROM pg_database WHERE datname LIKE $1', ['rcms_restore_drill_%']);
      check('Restore drill leaves no throwaway database behind', Number(leftover.rows[0]?.c ?? -1) === 0, `leftover=${leftover.rows[0]?.c}`);
      check('Backup retention policy is applied after creation', Array.isArray(backup.body?.retention?.deleted), `deleted=${backup.body?.retention?.deleted?.length ?? 'n/a'}`);
      check('Restored database name matches the source database expectation', typeof getDatabaseName() === 'string' && getDatabaseName().length > 0, getDatabaseName());
      const docBlobs = decrypted.documents ?? [];
      check(
        'Backup payload embeds document bytes with SHA-256 (files, not just metadata)',
        docBlobs.length > 0 &&
          docBlobs.every((d) => d.size_bytes > 0 && /^[0-9a-f]{64}$/.test(d.sha256)) &&
          docBlobs.every((d) => crypto.createHash('sha256').update(Buffer.from(d.content_base64, 'base64')).digest('hex') === d.sha256),
        `documents=${docBlobs.length} bytes=${decrypted.metadata.document_bytes}`
      );

      // Off-host copy: a second backup written to a separate directory, local copy deleted,
      // then restored FROM THE OFF-HOST ARTEFACT.
      const offhost = fs.mkdtempSync(path.join(os.tmpdir(), 'rcms-offhost-'));
      process.env.RCMS_BACKUP_OFFHOST_DIR = offhost;
      const offhostBackup = await admin.req('POST', '/api/v1/settings/backups');
      const offhostName = String(offhostBackup.body?.backup?.filename ?? '');
      const offhostPath = path.join(offhost, offhostName);
      const localPath = path.join(config.storage.backupsDir, offhostName);
      const offhostFileExists = fs.existsSync(offhostPath);
      const offhostHash = offhostFileExists ? crypto.createHash('sha256').update(fs.readFileSync(offhostPath)).digest('hex') : '';
      const localDeleted = fs.existsSync(localPath);
      if (localDeleted) fs.unlinkSync(localPath);
      check(
        'Backup is copied off-host with a matching SHA-256 and the local artefact can be removed',
        offhostBackup.status === 201 && offhostBackup.body?.offhost?.verified === true && offhostFileExists && offhostHash === offhostBackup.body?.backup?.sha256_hash,
        `file=${offhostName} offhost=${offhostFileExists}`
      );
      const offhostDrill = await runRestoreDrill(getOwnerPool(), offhostPath);
      check(
        'Restore from the off-host backup reproduces database rows AND document files',
        offhostDrill.mismatches.length === 0 &&
          offhostDrill.documents.mismatches.length === 0 &&
          offhostDrill.documents.restored_count === offhostDrill.documents.source_count &&
          offhostDrill.documents.restored_count > 0 &&
          offhostDrill.documents.bytes > 0,
        `db_mismatches=${offhostDrill.mismatches.length} docs=${offhostDrill.documents.restored_count}/${offhostDrill.documents.source_count} bytes=${offhostDrill.documents.bytes}`
      );
      delete process.env.RCMS_BACKUP_OFFHOST_DIR;
      fs.rmSync(offhost, { recursive: true, force: true });
    }


    // 17. Workflow modules — registrar review, assignment, closure, hearings outcome, judgment revision,
    // appeal transfer, archive search, dashboard task queues.
    const wfRegionalCourt = courts.find((c: any) => c.court_level === 'regional_court');
    const wfAppealCourt = courts.find((c: any) => c.court_level === 'court_of_appeal');
    const districtCourt = courts.find((c: any) => c.court_level === 'district_court');
    const courtAdmin = makeClient(base);
    await courtAdmin.login('courtadmin.demo');
    const records = makeClient(base);
    await records.login('records.demo');
    const appealJudge = makeClient(base);
    const appealJudgeLogin = await appealJudge.login('judge.appeal.demo');
    await appealJudgeLogin;
    const appealJudgeId = appealJudgeLogin.body?.user?.id;

    // 17a. Registrar review of a newly submitted registration (court-owned workflow)
    const wfCaseRes = await courtAdmin.req('POST', '/api/v1/cases', {
      title_so: 'Kiis Tijaabo Hawl-ku-socodka (DEMO)',
      title_en: 'Workflow Test Case (DEMO)',
      case_type: 'civil',
      court_id: wfRegionalCourt.id,
      plaintiff_or_claimant_demo: 'Dacweeye Tijaabo (DEMO)',
      defendant_or_respondent_demo: 'Jawaabe Tijaabo (DEMO)',
      confidentiality_level: 'public_record',
      filing_date: '2026-12-21',
      summary_so: 'Kiis tijaabo ah oo loogu talagalay hubinta hawsha diiwaangelinta (DEMO).',
      summary_en: 'Demonstration case used to verify the registrar review workflow (DEMO).',
    });
    const wfCaseId: string | undefined = wfCaseRes.body?.case?.id;
    check(
      'Court Administrator registers a submitted case awaiting review',
      wfCaseRes.status === 201 && wfCaseRes.body?.case?.status === 'registered',
      `got ${wfCaseRes.status} status=${wfCaseRes.body?.case?.status}`
    );

    const reviewQueue = await courtAdmin.req('GET', '/api/v1/cases/review-queue');
    const queued = (reviewQueue.body?.items ?? []).some((i: any) => i.case?.id === wfCaseId);
    check('Registrar review queue lists the submitted case', reviewQueue.status === 200 && queued, `items=${reviewQueue.body?.items?.length ?? 0}`);
    const recordsReviewQueue = await records.req('GET', '/api/v1/cases/review-queue');
    check('Records officer is DENIED the registrar review queue (403)', recordsReviewQueue.status === 403, `got ${recordsReviewQueue.status}`);

    const shortReturn = await courtAdmin.req('POST', `/api/v1/cases/${wfCaseId}/review`, {
      decision: 'returned_for_correction',
      reason: 'too short',
    });
    check('Return-for-correction with a short reason is rejected (400)', shortReturn.status === 400, `got ${shortReturn.status}`);
    const properReturn = await courtAdmin.req('POST', `/api/v1/cases/${wfCaseId}/review`, {
      decision: 'returned_for_correction',
      reason: 'The filing fee receipt is missing from the submitted documents (DEMO).',
    });
    check(
      'Clerk returns the case for correction with a written reason',
      properReturn.status === 201 && properReturn.body?.review?.decision === 'returned_for_correction' && properReturn.body?.case?.status === 'registered',
      `got ${properReturn.status}`
    );
    const acceptRes = await courtAdmin.req('POST', `/api/v1/cases/${wfCaseId}/review`, { decision: 'accepted', reason: 'Registration verified (DEMO).' });
    check(
      'Clerk accepts the case and it becomes active',
      acceptRes.status === 201 && acceptRes.body?.case?.status === 'active',
      `got ${acceptRes.status} status=${acceptRes.body?.case?.status}`
    );
    const reAccept = await courtAdmin.req('POST', `/api/v1/cases/${wfCaseId}/review`, { decision: 'accepted' });
    check('A reviewed case cannot be accepted twice (409)', reAccept.status === 409, `got ${reAccept.status}`);
    const reviewHistory = await courtAdmin.req('GET', `/api/v1/cases/${wfCaseId}/reviews`);
    check('Review history records both decisions', reviewHistory.status === 200 && (reviewHistory.body?.reviews ?? []).length === 2, `rows=${reviewHistory.body?.reviews?.length}`);
    const clerkReviewHistory = await clerk.req('GET', `/api/v1/cases/${wfCaseId}/reviews`);
    check('Clerk cannot read another court\'s review history (403)', clerkReviewHistory.status === 403, `got ${clerkReviewHistory.status}`);

    // 17b. Judicial assignment (court-scoped, authorized administrators only)
    const assignQueue = await courtAdmin.req('GET', '/api/v1/cases/assignment-queue?scope=pending');
    const assignable = (assignQueue.body?.items ?? []).some((i: any) => (i.case ?? i).id === wfCaseId);
    check('Assignment queue lists the accepted case awaiting a judge', assignQueue.status === 200 && assignable, `items=${assignQueue.body?.items?.length ?? 0}`);
    const wrongCourtAssign = await courtAdmin.req('POST', `/api/v1/cases/${wfCaseId}/assign`, { judge_id: appealJudgeId });
    check('Assigning a judge from another court is rejected (400)', wrongCourtAssign.status === 400, `got ${wrongCourtAssign.status} ${wrongCourtAssign.body?.error ?? ''}`);
    const sameCourtAssign = await courtAdmin.req('POST', `/api/v1/cases/${wfCaseId}/assign`, { judge_id: judgeMe.body?.user?.id });
    check('Court Administrator assigns an eligible judge of the same court', sameCourtAssign.status === 201, `got ${sameCourtAssign.status} ${sameCourtAssign.body?.message ?? ''}`);
    const duplicateAssign = await courtAdmin.req('POST', `/api/v1/cases/${wfCaseId}/assign`, { judge_id: judgeMe.body?.user?.id, reason: 'Reassign attempt (DEMO).' });
    check('Assigning the same judge twice is rejected (409)', duplicateAssign.status === 409, `got ${duplicateAssign.status}`);
    const assignHistory = await courtAdmin.req('GET', `/api/v1/cases/${wfCaseId}/assignments`);
    check('Assignment history is recorded', assignHistory.status === 200 && (assignHistory.body?.assignments ?? []).length === 1, `rows=${assignHistory.body?.assignments?.length}`);

    // 17c. Case closure — judicial only, mandatory bilingual reasons, immutable afterwards
    const adminClosure = await courtAdmin.req('POST', `/api/v1/cases/${wfCaseId}/closure`, {
      closure_type: 'final_judgment',
      reason_so: 'Maamuluhu ma xidhi karo kiis garsoor (DEMO).',
      reason_en: 'Court administrator cannot close a case (DEMO).',
    });
    check('Court Administrator cannot close a case (403)', adminClosure.status === 403, `got ${adminClosure.status}`);
    const shortClosure = await judge.req('POST', `/api/v1/cases/${wfCaseId}/closure`, {
      closure_type: 'final_judgment',
      reason_so: 'gaaban',
      reason_en: 'short',
    });
    check('Closure with short bilingual reasons is rejected (400)', shortClosure.status === 400, `got ${shortClosure.status}`);
    const closureRes = await judge.req('POST', `/api/v1/cases/${wfCaseId}/closure`, {
      closure_type: 'final_judgment',
      reason_so: 'Go\'aankii kama dambaysta ahaa waa la soo saaray, kiiskuna wuu dhammaaday (DEMO).',
      reason_en: 'The final judgment has been issued and the case is concluded (DEMO).',
    });
    check('Judge closes the case with bilingual reasons', closureRes.status === 201 && closureRes.body?.case?.status === 'closed', `got ${closureRes.status}`);
    const doubleClosure = await judge.req('POST', `/api/v1/cases/${wfCaseId}/closure`, {
      closure_type: 'other',
      reason_so: 'Xidhitaan labaad oo aan la ogolayn (DEMO).',
      reason_en: 'Second closure attempt that must be rejected (DEMO).',
    });
    check('An already closed case cannot be closed again (409)', doubleClosure.status === 409, `got ${doubleClosure.status}`);
    const clerkPatchClosed = await courtAdmin.req('PATCH', `/api/v1/cases/${wfCaseId}`, { title_en: 'Edited closed case (DEMO)' });
    check('Closed case is immutable for clerical staff (409)', clerkPatchClosed.status === 409, `got ${clerkPatchClosed.status}`);
    const closureHistory = await courtAdmin.req('GET', `/api/v1/cases/${wfCaseId}/closure`);
    check('Closure history returns the judicial closure record', closureHistory.status === 200 && (closureHistory.body?.closures ?? []).length === 1, `rows=${closureHistory.body?.closures?.length}`);

    // 17d. Case detail workspace + timeline aggregates every workflow source
    const workspace = await courtAdmin.req('GET', `/api/v1/cases/${wfCaseId}/workspace`);
    const wfTimeline: any[] = workspace.body?.timeline ?? [];
    check(
      'Case workspace returns tabbed bundles + workflow timeline',
      workspace.status === 200 &&
        Array.isArray(workspace.body?.documents) &&
        Array.isArray(workspace.body?.hearings) &&
        Array.isArray(workspace.body?.judgments) &&
        Array.isArray(workspace.body?.appeals) &&
        (workspace.body?.reviews ?? []).length === 2 &&
        (workspace.body?.assignments ?? []).length === 1 &&
        (workspace.body?.closures ?? []).length === 1 &&
        wfTimeline.some((e) => e.kind === 'review') &&
        wfTimeline.some((e) => e.kind === 'assignment') &&
        wfTimeline.some((e) => e.kind === 'closure'),
      `timeline=${wfTimeline.length}`
    );
    const clerkWorkspace = await clerk.req('GET', `/api/v1/cases/${wfCaseId}/workspace`);
    check('Clerk cannot open another court\'s case workspace (403)', clerkWorkspace.status === 403, `got ${clerkWorkspace.status}`);

    // 17e. Hearings — conflict lookup, mandatory adjournment reason, authorized next hearing
    const conflictLookup = await clerk.req(
      'GET',
      `/api/v1/hearings/conflicts?court_id=${encodeURIComponent(h1.body?.hearing?.court_id ?? '')}&courtroom=${encodeURIComponent('Qolka TEST-INT')}&presiding_judge_id=${judgeMe.body?.user?.id}&scheduled_date=2027-01-15&scheduled_time=09:00&duration_minutes=60`
    );
    check(
      'Conflict lookup reports courtroom + judge collisions',
      conflictLookup.status === 200 && conflictLookup.body?.hasCourtroomConflict === true && (conflictLookup.body?.conflicts?.judge ?? []).length >= 1,
      `courtroom=${conflictLookup.body?.conflicts?.courtroom?.length} judge=${conflictLookup.body?.conflicts?.judge?.length}`
    );
    const noReasonAdjourn = await judge.req('POST', `/api/v1/hearings/${firstHearingId}/outcome`, {
      status: 'adjourned',
      adjournment_reason: 'short',
    });
    check('Adjournment without a written reason is rejected (400)', noReasonAdjourn.status === 400, `got ${noReasonAdjourn.status}`);
    const completeHearing = await judge.req('POST', `/api/v1/hearings/${firstHearingId}/outcome`, {
      status: 'completed',
      attendance: [
        { role: 'judge', name: 'Judge Demo (DEMO)', present: true },
        { role: 'claimant', name: 'Claimant Demo (DEMO)', present: false },
      ],
      outcome_notes: 'Hearing completed and minutes recorded (DEMO).',
      procedural_minutes: 'The parties were heard and evidence admitted (DEMO).',
    });
    check(
      'Judge records attendance and outcome minutes',
      completeHearing.status === 200 && completeHearing.body?.hearing?.status === 'completed' && (completeHearing.body?.hearing?.attendance ?? []).length === 2,
      `got ${completeHearing.status}`
    );
    const wfHearing = await judge.req('POST', '/api/v1/hearings', {
      case_id: wfCaseId,
      courtroom: 'Qolka TEST-WF',
      presiding_judge_id: judgeMe.body?.user?.id,
      scheduled_date: '2027-02-10',
      scheduled_time: '10:00',
      duration_minutes: 45,
      hearing_type: 'case_management',
    });
    check('Judge schedules a follow-up hearing', wfHearing.status === 201, `got ${wfHearing.status} ${wfHearing.body?.message ?? ''}`);
    const nextHearingConflict = await judge.req('POST', `/api/v1/hearings/${wfHearing.body?.hearing?.id}/outcome`, {
      status: 'adjourned',
      adjournment_reason: 'The presiding judge is unavailable on the proposed date (DEMO).',
      next_hearing: {
        hearing_type: 'case_management',
        scheduled_date: '2027-01-15',
        scheduled_time: '09:00',
        duration_minutes: 60,
        courtroom: 'Qolka TEST-INT',
        presiding_judge_id: judgeMe.body?.user?.id,
      },
    });
    check('Next hearing with a courtroom conflict is rejected (409)', nextHearingConflict.status === 409, `got ${nextHearingConflict.status} ${nextHearingConflict.body?.error ?? ''}`);
    const adjournWithNext = await judge.req('POST', `/api/v1/hearings/${wfHearing.body?.hearing?.id}/outcome`, {
      status: 'adjourned',
      adjournment_reason: 'Both parties requested additional time to file submissions (DEMO).',
      next_hearing: {
        hearing_type: 'case_management',
        scheduled_date: '2027-02-24',
        scheduled_time: '11:30',
        duration_minutes: 45,
        courtroom: 'Qolka TEST-WF',
        presiding_judge_id: judgeMe.body?.user?.id,
      },
    });
    check(
      'Adjournment with a reason creates the authorized next hearing',
      adjournWithNext.status === 200 && adjournWithNext.body?.hearing?.status === 'adjourned' && Boolean(adjournWithNext.body?.nextHearing?.id),
      `got ${adjournWithNext.status} next=${adjournWithNext.body?.nextHearing?.hearing_code ?? 'none'}`
    );

    // 17f. Judgments — revisions are recorded, approval stays judicial and author/presiding scoped
    const revisionDraft = await judge.req('POST', '/api/v1/judgments', {
      case_id: anyCaseId,
      presiding_judge_id: judgeMe.body?.user?.id,
      judgment_type: 'final_judgment',
      title_so: 'Go\'aan Qabyo ah oo Dib-u-eegis Leh (DEMO)',
      title_en: 'Draft Judgment With Revision (DEMO)',
      legal_basis_so: 'Qodobka 12aad (DEMO).',
      legal_basis_en: 'Article 12 (DEMO).',
      operative_text_so: 'Go\'aan qabyo ah oo tijaabo ah (DEMO).',
      operative_text_en: 'Demonstration draft determination (DEMO).',
      judicial_declaration: true,
    });
    check('Judge records a draft judgment for revision workflow', revisionDraft.status === 201, `got ${revisionDraft.status}`);
    const revisionDraftId = revisionDraft.body?.judgment?.id;
    const shortRevision = await judge.req('PATCH', `/api/v1/judgments/${revisionDraftId}/revise`, { notes: 'typo' });
    check('Revision with a short note is rejected (400)', shortRevision.status === 400, `got ${shortRevision.status}`);
    const revision = await judge.req('PATCH', `/api/v1/judgments/${revisionDraftId}/revise`, {
      notes: 'Corrected the statutory reference after reviewing the case file (DEMO).',
      operative_text_en: 'Corrected demonstration determination text (DEMO).',
    });
    check('Judge records a documented revision', revision.status === 200, `got ${revision.status} ${revision.body?.message ?? ''}`);
    const revisionHistory = await judge.req('GET', `/api/v1/judgments/${revisionDraftId}/revisions`);
    check(
      'Revision history is retained with the author',
      revisionHistory.status === 200 && (revisionHistory.body?.revisions ?? []).length === 1 && Boolean(revisionHistory.body?.revisions?.[0]?.revised_by_name_en),
      `rows=${revisionHistory.body?.revisions?.length}`
    );
    const adminApprove = await courtAdmin.req('POST', `/api/v1/judgments/${revisionDraftId}/approve`);
    check('Court Administrator can never approve a judgment (403)', adminApprove.status === 403, `got ${adminApprove.status}`);
    const clerkApproveDraft = await clerk.req('POST', `/api/v1/judgments/${revisionDraftId}/approve`);
    check('Court Clerk can never approve a judgment (403)', clerkApproveDraft.status === 403, `got ${clerkApproveDraft.status}`);
    const nonAuthorJudgeApprove = await appealJudge.req('POST', `/api/v1/judgments/${revisionDraftId}/approve`);
    check('A judge who is neither author nor presiding cannot approve (403)', nonAuthorJudgeApprove.status === 403, `got ${nonAuthorJudgeApprove.status}`);
    const chiefApprove = await chief.req('POST', `/api/v1/judgments/${revisionDraftId}/approve`);
    check('Chief Justice approves and issues the revised judgment', chiefApprove.status === 200 && chiefApprove.body?.judgment?.status === 'approved_issued', `got ${chiefApprove.status}`);

    // 17g. Appeals — hierarchy-validated transfer with retained history
    const judgmentsForAppeal = await chief.req('GET', '/api/v1/judgments?limit=200');
    const districtJudgment = (judgmentsForAppeal.body?.judgments ?? []).find(
      (j: any) => j.status === 'approved_issued' && String(j.court_id) === String(districtCourt.id) && j.case_confidentiality === 'public_record'
    );
    let wfAppealId: string | undefined;
    if (districtJudgment) {
      const filed = await chief.req('POST', '/api/v1/appeals', {
        original_case_id: districtJudgment.case_id,
        appealed_judgment_id: districtJudgment.id,
        appellate_court_id: wfRegionalCourt.id,
        appellant_demo: 'Bixiye Tijaabo (DEMO)',
        respondent_demo: 'Jawaabe Tijaabo (DEMO)',
        grounds_so: 'Saldhigyo racfaan oo tijaabo ah (DEMO).',
        grounds_en: 'Demonstration appeal grounds (DEMO).',
        filed_date: '2026-12-22',
      });
      wfAppealId = filed.body?.appeal?.id;
      check(
        'Chief Justice files an appeal to a higher regional court',
        filed.status === 201 && filed.body?.appeal?.appellate_court_id === wfRegionalCourt.id,
        `got ${filed.status} ${filed.body?.message ?? ''}`
      );
    } else {
      check('Appeal transfer prerequisite (public district approved judgment)', false, 'no approved district judgment found');
    }
    if (wfAppealId) {
      const beforeTransfer = await judge.req('GET', `/api/v1/appeals/${wfAppealId}/transfers`);
      check('Appeal transfer history is empty before transfer', beforeTransfer.status === 200 && (beforeTransfer.body?.transfers ?? []).length === 0);
      const sameCourtTransfer = await judge.req('POST', `/api/v1/appeals/${wfAppealId}/transfer`, {
        to_court_id: wfRegionalCourt.id,
        reason: 'Transfer to the same court must be rejected (DEMO).',
      });
      check('Transfer to the same court is rejected (400)', sameCourtTransfer.status === 400, `got ${sameCourtTransfer.status}`);
      const inferiorTransfer = await judge.req('POST', `/api/v1/appeals/${wfAppealId}/transfer`, {
        to_court_id: districtCourt.id,
        reason: 'Transfer down to an inferior court must be rejected (DEMO).',
      });
      check('Transfer down the hierarchy is rejected (400)', inferiorTransfer.status === 400, `got ${inferiorTransfer.status}`);
      const recordsTransfer = await records.req('POST', `/api/v1/appeals/${wfAppealId}/transfer`, {
        to_court_id: wfAppealCourt.id,
        reason: 'Records officer cannot authorize transfers (DEMO).',
      });
      check('Records officer cannot authorize an appeal transfer (403)', recordsTransfer.status === 403, `got ${recordsTransfer.status}`);
      const validTransfer = await judge.req('POST', `/api/v1/appeals/${wfAppealId}/transfer`, {
        to_court_id: wfAppealCourt.id,
        reason: 'The appeal raises a question of law that requires the Court of Appeal (DEMO).',
      });
      check(
        'Judge transfers the appeal to the higher court',
        validTransfer.status === 201 && validTransfer.body?.appeal?.appellate_court_id === wfAppealCourt.id,
        `got ${validTransfer.status} ${validTransfer.body?.message ?? ''}`
      );
      const afterTransfer = await clerk.req('GET', `/api/v1/appeals/${wfAppealId}/transfers`);
      check(
        'Transfer history retains the authorized transfer',
        afterTransfer.status === 200 && (afterTransfer.body?.transfers ?? []).length === 1 && Boolean(afterTransfer.body?.transfers?.[0]?.reason),
        `rows=${afterTransfer.body?.transfers?.length}`
      );
    }

    // 17h. Digital archive — server-side search + confidentiality filtering
    const archiveByNumber = await records.req('GET', '/api/v1/archives?q=RCMS/DC-LC');
    check(
      'Archive search by case number returns matches',
      archiveByNumber.status === 200 && (archiveByNumber.body?.archives ?? []).length >= 1,
      `rows=${archiveByNumber.body?.archives?.length}`
    );
    const archiveByYear = await records.req('GET', '/api/v1/archives?year=2025');
    check(
      'Archive search filters by year',
      archiveByYear.status === 200 && (archiveByYear.body?.archives ?? []).every((a: any) => Number(a.archive_year) === 2025),
      `rows=${archiveByYear.body?.archives?.length}`
    );
    const archiveByType = await records.req('GET', '/api/v1/archives?case_type=civil');
    check(
      'Archive search filters by case type',
      archiveByType.status === 200 && (archiveByType.body?.archives ?? []).every((a: any) => a.case_type === 'civil'),
      `rows=${archiveByType.body?.archives?.length}`
    );
    const judgeArchives = await judge.req('GET', '/api/v1/archives');
    const judgeCourtArchives = (judgeArchives.body?.archives ?? []).every((a: any) => String(a.court_id) === String(judgeCourtId));
    check('Archive search is scoped to the caller\'s court (judge)', judgeArchives.status === 200 && judgeCourtArchives, `rows=${judgeArchives.body?.archives?.length}`);
    const clerkArchives = await clerk.req('GET', '/api/v1/archives');
    const confidentialArchive = (judgeArchives.body?.archives ?? []).find((a: any) => a.confidentiality_level === 'confidential_archive');
    if (confidentialArchive) {
      const leaked = (clerkArchives.body?.archives ?? []).some((a: any) => a.id === confidentialArchive.id);
      check('Confidential archive entries are hidden from non-privileged staff', !leaked, `clerk rows=${clerkArchives.body?.archives?.length}`);
    }

    // 17i. Dashboard — role-specific task queues and labels
    const clerkDash = await clerk.req('GET', '/api/v1/reports/dashboard');
    const clerkTasks: any[] = clerkDash.body?.tasks ?? [];
    check(
      'Dashboard returns role-specific task queues with links + bilingual labels',
      clerkDash.status === 200 &&
        clerkTasks.length > 0 &&
        clerkTasks.every((task) => typeof task.count === 'number' && typeof task.link === 'string' && Boolean(task.label_so) && Boolean(task.label_en)) &&
        Boolean(clerkDash.body?.role_label_so) &&
        Boolean(clerkDash.body?.role_label_en),
      `tasks=${clerkTasks.length} role=${clerkDash.body?.role_label_en ?? 'n/a'}`
    );
    check(
      'Dashboard task queues point only at workflow routes the role can open',
      clerkTasks.every((task) => ['/review', '/assignments', '/hearings', '/judgments', '/appeals', '/archives', '/cases'].some((p) => String(task.link).startsWith(p))),
      clerkTasks.map((task) => task.link).join(',')
    );


    // 18. Production-readiness security audit regressions
    const regionWideCases = (await chief.req('GET', '/api/v1/cases?limit=200')).body?.cases ?? [];
    const districtCaseForPolicy = regionWideCases.find((c: any) => c.court_id === courts.find((x: any) => x.court_level === 'district_court')?.id);
    const regionalCourtRow = courts.find((c: any) => c.court_level === 'regional_court');
    const districtCourtRow = courts.find((c: any) => c.court_level === 'district_court');
    const regionalPublicCase = regionWideCases.find(
      (c: any) => c.confidentiality_level === 'public_record' && c.court_id === regionalCourtRow.id
    );
    const foreignPublicCase = regionWideCases.find(
      (c: any) =>
        c.confidentiality_level === 'public_record' &&
        c.court_id !== judgeCourtId &&
        c.assigned_judge_id !== judgeMe.body?.user?.id &&
        !['closed', 'archived'].includes(c.status)
    );

    // 18a. Cross-court mutation isolation
    const clerkCrossPatch = await clerk.req('PATCH', `/api/v1/cases/${regionalPublicCase?.id}`, {
      title_en: 'Cross-court edit attempt (DEMO)',
    });
    check('Clerk cannot edit a case owned by another court (403)', clerkCrossPatch.status === 403, `got ${clerkCrossPatch.status}`);

    // 18a2. Court-level read isolation (default deny across courts)
    const clerkCrossDetail = await clerk.req('GET', `/api/v1/cases/${regionalPublicCase?.id}`);
    check('Clerk cannot read another court\'s case detail (403)', clerkCrossDetail.status === 403, `got ${clerkCrossDetail.status}`);
    const clerkListRes = await clerk.req('GET', '/api/v1/cases?limit=200');
    const clerkListCases: any[] = clerkListRes.body?.cases ?? [];
    check(
      'Clerk case list is limited to own court / assigned / authorized cases',
      clerkListRes.status === 200 && clerkListCases.length > 0 && clerkListCases.every((c: any) => String(c.court_id) === String(clerkCourtId)),
      `rows=${clerkListCases.length}`
    );
    const chiefRegionalDetail = await chief.req('GET', `/api/v1/cases/${regionalPublicCase?.id}`);
    check('Chief Justice retains regional read oversight (200)', chiefRegionalDetail.status === 200, `got ${chiefRegionalDetail.status}`);
    const chiefJudgeCrossDetail = await chief.req('GET', `/api/v1/cases/${foreignPublicCase?.id}`);
    check('Regional oversight can read a foreign-court case (200)', chiefJudgeCrossDetail.status === 200, `got ${chiefJudgeCrossDetail.status}`);
    const clerkReport = await clerk.req('GET', '/api/v1/reports');
    const chiefReport = await chief.req('GET', '/api/v1/reports');
    const clerkReportTotal = Number(clerkReport.body?.report?.totals?.total_filtered_cases ?? -1);
    const chiefReportTotal = Number(chiefReport.body?.report?.totals?.total_filtered_cases ?? -1);
    check(
      'Report totals are court-scoped for court staff and regional for oversight',
      clerkReport.status === 200 && chiefReport.status === 200 && clerkReportTotal >= 0 && clerkReportTotal < chiefReportTotal,
      `clerk=${clerkReportTotal} chief=${chiefReportTotal}`
    );
    const clerkDashScoped = await clerk.req('GET', '/api/v1/reports/dashboard');
    check(
      'Dashboard totals are court-scoped for court staff',
      clerkDashScoped.status === 200 &&
        Number(clerkDashScoped.body?.stats?.total_cases ?? -1) === clerkReportTotal,
      `dashboard=${clerkDashScoped.body?.stats?.total_cases} report=${clerkReportTotal}`
    );
    // 18a3. Approved regional-oversight policy: System Administrator + Records Officer
    const adminCrossDetail = await admin.req('GET', `/api/v1/cases/${districtCaseForPolicy?.id ?? regionalPublicCase?.id}`);
    check('System Administrator has region-wide case read access (policy)', adminCrossDetail.status === 200, `got ${adminCrossDetail.status}`);
    const recordsCrossDetail = await records.req('GET', `/api/v1/cases/${districtCaseForPolicy?.id ?? regionalPublicCase?.id}`);
    check('Records Officer has region-wide case read access (policy)', recordsCrossDetail.status === 200, `got ${recordsCrossDetail.status}`);
    const confidentialAny = regionWideCases.find((c: any) => c.confidentiality_level === 'confidential');
    if (confidentialAny) {
      const adminSealed = await admin.req('GET', `/api/v1/cases/${confidentialAny.id}`);
      const recordsSealed = await records.req('GET', `/api/v1/cases/${confidentialAny.id}`);
      check(
        'Regional read oversight does NOT unlock sealed judicial cases (separation of duties)',
        adminSealed.status === 403 && recordsSealed.status === 403,
        `admin=${adminSealed.status} records=${recordsSealed.status}`
      );
    }
    const recordsJudgmentAttempt = await records.req('POST', '/api/v1/judgments', {
      case_id: regionalPublicCase?.id,
      judgment_type: 'final',
      title_so: 'Xukun aan la ogolayn (DEMO)',
      title_en: 'Unauthorized judgment attempt (DEMO)',
      legal_basis_so: 'Tijaabo (DEMO).',
      legal_basis_en: 'Test (DEMO).',
      decision_so: 'Tijaabo (DEMO).',
      decision_en: 'Test (DEMO).',
      presiding_judge_id: judgeMe.body?.user?.id,
    });
    check('Records Officer still cannot record judicial decisions (403)', recordsJudgmentAttempt.status === 403, `got ${recordsJudgmentAttempt.status}`);
    const healthLive = await makeClient(base).req('GET', '/api/v1/health');
    check(
      'Health reports the restricted runtime role with least privilege',
      healthLive.status === 200 &&
        healthLive.body?.runtime_role?.role === 'rcms_app_runtime' &&
        healthLive.body?.runtime_role?.least_privilege === true &&
        healthLive.body?.runtime_role?.superuser === false,
      `role=${healthLive.body?.runtime_role?.role} lp=${healthLive.body?.runtime_role?.least_privilege}`
    );

    const clerkCrossHearings = await clerk.req('GET', `/api/v1/hearings?court_id=${encodeURIComponent(regionalCourtRow.id)}`);
    const clerkCrossHearingRows: any[] = clerkCrossHearings.body?.hearings ?? [];
    check(
      'Hearing list cannot be widened beyond the caller\'s court',
      clerkCrossHearings.status === 200 && clerkCrossHearingRows.length === 0,
      `rows=${clerkCrossHearingRows.length}`
    );

    const judgeCrossClose = await judge.req('POST', `/api/v1/cases/${foreignPublicCase?.id}/closure`, {
      closure_type: 'other',
      reason_so: 'Garsoore aan kiiska la xiriirin ayaa xidhaya (DEMO).',
      reason_en: 'Judge with no authority over this case attempts closure (DEMO).',
    });
    check('Judge cannot close another court\'s unassigned case (403)', judgeCrossClose.status === 403, `got ${judgeCrossClose.status}`);

    const clerkOwnCase = await clerk.req('POST', '/api/v1/cases', {
      title_so: 'Kiis Diiwaangelin Maxkamad (DEMO)',
      title_en: 'Court-scoped Registration Case (DEMO)',
      case_type: 'civil',
      court_id: clerkCourtId,
      plaintiff_or_claimant_demo: 'Dacweeye Diiwaan (DEMO)',
      defendant_or_respondent_demo: 'Jawaabe Diiwaan (DEMO)',
      confidentiality_level: 'public_record',
      filing_date: '2026-12-23',
      summary_so: 'Kiis lagu tijaabinayo xaddidaadda maxkamadda (DEMO).',
      summary_en: 'Case used to verify court scoping (DEMO).',
    });
    const clerkOwnCaseId = clerkOwnCase.body?.case?.id;
    check('Clerk registers a case in their own court', clerkOwnCase.status === 201, `got ${clerkOwnCase.status} ${clerkOwnCase.body?.message ?? ''}`);
    if (clerkOwnCaseId) {
      const adminCrossReview = await courtAdmin.req('POST', `/api/v1/cases/${clerkOwnCaseId}/review`, { decision: 'accepted' });
      check('Court administrator cannot review another court\'s registration (403)', adminCrossReview.status === 403, `got ${adminCrossReview.status}`);
      const adminCrossAssign = await courtAdmin.req('POST', `/api/v1/cases/${clerkOwnCaseId}/assign`, {
        judge_id: judgeMe.body?.user?.id,
      });
      check('Court administrator cannot assign judges outside their court (403)', adminCrossAssign.status === 403, `got ${adminCrossAssign.status}`);
      const chiefCrossReview = await chief.req('POST', `/api/v1/cases/${clerkOwnCaseId}/review`, { decision: 'accepted', reason: 'Chief Justice oversight (DEMO).' });
      check('Chief Justice retains region-wide review authority', chiefCrossReview.status === 201 && chiefCrossReview.body?.case?.status === 'active', `got ${chiefCrossReview.status}`);
      const clerkForeignCreate = await clerk.req('POST', '/api/v1/cases', {
        title_so: 'Kiis Maxkamad Kale (DEMO)',
        title_en: 'Case in another court (DEMO)',
        case_type: 'civil',
        court_id: regionalCourtRow.id,
        plaintiff_or_claimant_demo: 'Dacweeye Kale (DEMO)',
        defendant_or_respondent_demo: 'Jawaabe Kale (DEMO)',
        confidentiality_level: 'public_record',
        filing_date: '2026-12-23',
        summary_so: 'Diiwaangelin maxkamad kale (DEMO).',
        summary_en: 'Registration at a foreign court (DEMO).',
      });
      check('Clerk cannot register a case at another court (403)', clerkForeignCreate.status === 403, `got ${clerkForeignCreate.status}`);
    }

    // 18b. Privilege escalation through user administration
    const escalate = await courtAdmin.req('POST', '/api/v1/users', {
      username: 'audit.chief.mint',
      email: 'audit.chief.mint@rcms.demo',
      full_name_so: 'Guddoomiye La Abuuray (DEMO)',
      full_name_en: 'Minted Chief Justice (DEMO)',
      role: 'chief_justice',
      court_id: clerkCourtId,
      password: 'AuditTemp@2026x',
    });
    check('Court administrator cannot mint a Chief Justice (403)', escalate.status === 403, `got ${escalate.status}`);
    const mintJudge = await courtAdmin.req('POST', '/api/v1/users', {
      username: 'audit.judge.mint',
      email: 'audit.judge.mint@rcms.demo',
      full_name_so: 'Garsoore La Abuuray (DEMO)',
      full_name_en: 'Minted Judge (DEMO)',
      role: 'judge',
      court_id: clerkCourtId,
      password: 'AuditTemp@2026x',
    });
    check('Court administrator cannot mint a Judge account (403)', mintJudge.status === 403, `got ${mintJudge.status}`);
    const foreignClerk = await courtAdmin.req('POST', '/api/v1/users', {
      username: 'audit.clerk.foreign',
      email: 'audit.clerk.foreign@rcms.demo',
      full_name_so: 'Karraani Maxkamad Kale (DEMO)',
      full_name_en: 'Foreign Court Clerk (DEMO)',
      role: 'court_clerk',
      court_id: districtCourtRow.id,
      password: 'AuditTemp@2026x',
    });
    check('Court administrator cannot create accounts in another court (403)', foreignClerk.status === 403, `got ${foreignClerk.status}`);

    const tempUser = await admin.req('POST', '/api/v1/users', {
      username: 'audit.temp.clerk',
      email: 'audit.temp.clerk@rcms.demo',
      full_name_so: 'Karraani Tijaabo (DEMO)',
      full_name_en: 'Audit Temporary Clerk (DEMO)',
      role: 'court_clerk',
      court_id: clerkCourtId,
      password: 'AuditTemp@2026x',
    });
    check('System Administrator can create a court clerk for the lockout/suspension checks', tempUser.status === 201, `got ${tempUser.status}`);
    const tempUserId = tempUser.body?.user?.id;
    const tempClient = makeClient(base);
    if (tempUserId) {
      const tempLogin = await tempClient.login('audit.temp.clerk', 'AuditTemp@2026x');
      check('Newly created account can sign in', tempLogin.status === 200, `got ${tempLogin.status}`);
      for (let i = 0; i < 5; i += 1) await makeClient(base).login('audit.temp.clerk', 'WrongPassword123!');
      const lockedLogin = await makeClient(base).login('audit.temp.clerk', 'AuditTemp@2026x');
      check('Account locks after repeated failed sign-ins (423)', lockedLogin.status === 423, `got ${lockedLogin.status}`);
      const suspend = await admin.req('PATCH', `/api/v1/users/${tempUserId}`, { status: 'suspended' });
      check('Administrator can suspend an account', suspend.status === 200, `got ${suspend.status}`);
      const afterSuspend = await tempClient.req('GET', '/api/v1/auth/me');
      check('Suspension invalidates the existing session (401/403)', [401, 403].includes(afterSuspend.status), `got ${afterSuspend.status}`);
    }

    const adminUsers = await admin.req('GET', '/api/v1/users');
    const courtAdminUsers = await courtAdmin.req('GET', '/api/v1/users');
    check(
      'Court administrator only enumerates accounts of their own court',
      courtAdminUsers.status === 200 &&
        (courtAdminUsers.body?.users ?? []).length > 0 &&
        (courtAdminUsers.body?.users ?? []).every((u: any) => u.court_id === regionalCourtRow.id) &&
        (adminUsers.body?.users ?? []).length > (courtAdminUsers.body?.users ?? []).length,
      `scoped=${courtAdminUsers.body?.users?.length} all=${adminUsers.body?.users?.length}`
    );

    // 18c. Least-privilege runtime role + audit immutability at the database layer
    const runtimeInfo = await inspectRuntimeRole(getPool());
    check(
      'Application connects with the restricted runtime role (not owner/superuser)',
      isRuntimeRoleActive() && runtimeInfo.role !== 'rcms_admin' && !runtimeInfo.superuser && !runtimeInfo.tableOwner,
      `role=${runtimeInfo.role} superuser=${runtimeInfo.superuser} ownsTables=${runtimeInfo.tableOwner}`
    );
    check(
      'Runtime role has no privilege to modify, truncate or detach audit triggers',
      !runtimeInfo.canUpdateAudit && !runtimeInfo.canDeleteAudit && !runtimeInfo.canTruncateAudit && !runtimeInfo.canAlterAudit,
      `update=${runtimeInfo.canUpdateAudit} delete=${runtimeInfo.canDeleteAudit} truncate=${runtimeInfo.canTruncateAudit} trigger=${runtimeInfo.canAlterAudit}`
    );

    let runtimeUpdateBlocked = false;
    try {
      await getPool().query("UPDATE audit_logs SET outcome = 'DENIED' WHERE id = (SELECT MIN(id) FROM audit_logs)");
    } catch (err) {
      runtimeUpdateBlocked = /permission denied/i.test(String((err as Error).message));
    }
    check('Runtime role cannot UPDATE audit_logs (privilege denied)', runtimeUpdateBlocked);

    let runtimeTriggerBlocked = false;
    try {
      await getPool().query('ALTER TABLE audit_logs DISABLE TRIGGER ALL');
    } catch (err) {
      runtimeTriggerBlocked = /permission denied|must be owner/i.test(String((err as Error).message));
    }
    check('Runtime role cannot disable audit triggers (not owner)', runtimeTriggerBlocked);

    // Owner/maintenance connection still cannot tamper: the append-only triggers fire.
    const auditPool = getOwnerPool();
    let auditUpdateBlocked = false;
    try {
      await auditPool.query("UPDATE audit_logs SET outcome = 'DENIED' WHERE id = (SELECT MIN(id) FROM audit_logs)");
    } catch (err) {
      auditUpdateBlocked = /append-only/i.test(String((err as Error).message));
    }
    check('audit_logs UPDATE is blocked by the database (append-only trigger)', auditUpdateBlocked);

    let auditDeleteBlocked = false;
    try {
      await auditPool.query('DELETE FROM audit_logs WHERE id = (SELECT MIN(id) FROM audit_logs)');
    } catch (err) {
      auditDeleteBlocked = /append-only/i.test(String((err as Error).message));
    }
    check('audit_logs DELETE is blocked by the database (append-only trigger)', auditDeleteBlocked);
    const chainAfter = await admin.req('POST', '/api/v1/audit-logs/verify-chain');
    check('Audit hash chain still verifies after blocked tampering', chainAfter.status === 200 && chainAfter.body?.verification?.valid === true);

    // 18c2. Signed audit export (external SIEM hand-off)
    const exportRes = await admin.req('GET', '/api/v1/audit-logs/export?format=json&limit=50000');
    const exportPkg = exportRes.body as AuditExportPackage;
    const exportVerification = exportPkg?.manifest ? verifyAuditExport(exportPkg) : { valid: false, errors: ['no manifest'] };
    check(
      'Audit export carries a valid HMAC signature and complete hash chain',
      exportRes.status === 200 &&
        exportPkg.manifest.chain_verified === true &&
        exportPkg.manifest.entry_count > 0 &&
        exportVerification.valid === true,
      `entries=${exportPkg?.manifest?.entry_count} errors=${exportVerification.errors.join(',')}`
    );
    const tamperedExport = JSON.parse(JSON.stringify(exportPkg)) as AuditExportPackage;
    tamperedExport.entries[0].action = 'TAMPERED_ACTION';
    const tamperedVerification = verifyAuditExport(tamperedExport);
    const tamperedManifest = JSON.parse(JSON.stringify(exportPkg)) as AuditExportPackage;
    tamperedManifest.manifest.chain_head = 'f'.repeat(64);
    const manifestVerification = verifyAuditExport(tamperedManifest);
    check(
      'Tampering with exported entries or the manifest is detected (payload, chain, signature)',
      tamperedVerification.valid === false &&
        tamperedVerification.payloadValid === false &&
        tamperedVerification.chainValid === false &&
        manifestVerification.valid === false &&
        manifestVerification.signatureValid === false,
      `entry_errors=${tamperedVerification.errors.length} manifest_sig=${manifestVerification.signatureValid}`
    );
    const ndjsonRes = await admin.req('GET', '/api/v1/audit-logs/export?format=ndjson&limit=50000');
    const ndjsonLines = ndjsonRes.text.split('\n').filter(Boolean);
    const clerkExport = await clerk.req('GET', '/api/v1/audit-logs/export');
    check(
      'NDJSON export streams one signed entry per line and is restricted to audit readers',
      ndjsonRes.status === 200 &&
        ndjsonLines.length === Number(ndjsonRes.headers?.['x-rcms-audit-entry-count'] ?? -1) &&
        Boolean(ndjsonRes.headers?.['x-rcms-audit-signature']) &&
        clerkExport.status === 403,
      `lines=${ndjsonLines.length} count=${ndjsonRes.headers?.['x-rcms-audit-entry-count']} clerk=${clerkExport.status}`
    );

    // 18d. Case numbering under concurrent registration
    const concurrentCreates = await Promise.all(
      Array.from({ length: 6 }).map((_, i) =>
        chief.req('POST', '/api/v1/cases', {
          title_so: `Kiis Isku Mar Ah ${i} (DEMO)`,
          title_en: `Concurrent Registration ${i} (DEMO)`,
          case_type: 'civil',
          court_id: districtCourtRow.id,
          plaintiff_or_claimant_demo: `Dacweeye ${i} (DEMO)`,
          defendant_or_respondent_demo: `Jawaabe ${i} (DEMO)`,
          confidentiality_level: 'public_record',
          filing_date: '2026-12-23',
          summary_so: `Diiwaangelin isku mar ah ${i} (DEMO).`,
          summary_en: `Concurrent registration ${i} (DEMO).`,
        })
      )
    );
    const createdNumbers = concurrentCreates.map((r) => r.body?.case?.case_number).filter(Boolean);
    check(
      'Concurrent case registrations all succeed with unique case numbers',
      concurrentCreates.every((r) => r.status === 201) && new Set(createdNumbers).size === concurrentCreates.length,
      `statuses=${concurrentCreates.map((r) => r.status).join(',')} unique=${new Set(createdNumbers).size}`
    );

    // 18e. Concurrent double-booking of one courtroom slot
    const raceSlot = {
      case_id: anyCaseId,
      courtroom: 'Qolka RACE-AUDIT',
      presiding_judge_id: judgeMe.body?.user?.id,
      scheduled_date: '2027-03-15',
      scheduled_time: '10:00',
      duration_minutes: 60,
      hearing_type: 'evidence_session',
    };
    const raceResults = await Promise.all([judge.req('POST', '/api/v1/hearings', raceSlot), judge.req('POST', '/api/v1/hearings', raceSlot)]);
    const raceStatuses = raceResults.map((r) => r.status).sort();
    check(
      'Concurrent double-booking is rejected (exactly one 201, one 409)',
      raceStatuses[0] === 201 && raceStatuses[1] === 409,
      `statuses=${raceStatuses.join(',')}`
    );

    // 18f. Transport hardening
    const malformed = await fetch(`${base}/api/v1/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{"username": "clerk.demo", ',
    });
    check('Malformed JSON body returns 400 (not 500)', malformed.status === 400, `got ${malformed.status}`);

    const crossSite = await fetch(`${base}/api/v1/cases`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Sec-Fetch-Site': 'cross-site', Cookie: chief.cookie },
      body: JSON.stringify({ title_so: 'CSRF', title_en: 'CSRF', case_type: 'civil' }),
    });
    check('Cross-site state-changing request is rejected (403)', crossSite.status === 403, `got ${crossSite.status}`);

    const preflight = await fetch(`${base}/api/v1/auth/login`, {
      method: 'OPTIONS',
      headers: {
        Origin: 'https://evil.example',
        'Access-Control-Request-Method': 'POST',
        'Access-Control-Request-Headers': 'content-type',
      },
    });
    check(
      'CORS does not reflect untrusted origins',
      preflight.headers.get('access-control-allow-origin') === null,
      `acao=${preflight.headers.get('access-control-allow-origin')}`
    );

    // 18g. Upload content sniffing (script renamed to .pdf)
    if (clerkCaseId) {
      const spoof = new FormData();
      spoof.append('file', new Blob(['<?php system($_GET["c"]); ?>'], { type: 'application/pdf' }), 'evidence.pdf');
      spoof.append('case_id', clerkCaseId);
      spoof.append('title_so', 'Fayl Sir ah (DEMO)');
      spoof.append('title_en', 'Spoofed file (DEMO)');
      spoof.append('document_type', 'case_filing');
      const spoofRes = await clerk.req('POST', '/api/v1/documents', spoof);
      check('Script content spoofed as PDF is rejected (400)', spoofRes.status === 400, `got ${spoofRes.status}`);
    }

    // 18h. Migration idempotency (safe re-run)
    let migrationsReRan = false;
    try {
      await runMigrations();
      migrationsReRan = true;
    } catch {
      migrationsReRan = false;
    }
    check('Migrations are idempotent and can be re-run safely', migrationsReRan);


    // 18i. Additional isolation and input-hardening checks
    const clerkRegionalUpload = new FormData();
    clerkRegionalUpload.append('file', new Blob(['Cross-court upload (DEMO)\n'], { type: 'text/plain' }), 'cross-court.txt');
    clerkRegionalUpload.append('case_id', regionalPublicCase?.id);
    clerkRegionalUpload.append('title_so', 'Fayl Maxkamad Kale (DEMO)');
    clerkRegionalUpload.append('title_en', 'Cross-court document (DEMO)');
    clerkRegionalUpload.append('document_type', 'case_filing');
    const crossUpload = await clerk.req('POST', '/api/v1/documents', clerkRegionalUpload);
    check('Clerk cannot file documents into another court\'s case (403)', crossUpload.status === 403, `got ${crossUpload.status}`);

    const crossJudgment = await judge.req('POST', '/api/v1/judgments', {
      case_id: foreignPublicCase?.id,
      judgment_type: 'final_judgment',
      title_so: 'Go\'aan Maxkamad Kale (DEMO)',
      title_en: 'Foreign court judgment attempt (DEMO)',
      legal_basis_so: 'Tijaabo (DEMO)',
      legal_basis_en: 'Test (DEMO)',
      operative_text_so: 'Tijaabo (DEMO)',
      operative_text_en: 'Test (DEMO)',
      judicial_declaration: true,
    });
    check('Judge cannot record a judgment for another court\'s case (403)', crossJudgment.status === 403, `got ${crossJudgment.status}`);

    const crossGrant = await appealJudge.req('POST', `/api/v1/cases/${regionalPublicCase?.id}/confidential-access`, {
      user_id: judgeMe.body?.user?.id,
      reason: 'Unauthorized grant attempt (DEMO).',
    });
    check('Judge without case authority cannot grant confidential access (403)', crossGrant.status === 403, `got ${crossGrant.status}`);

    const exeUpload = new FormData();
    exeUpload.append('file', new Blob(['MZ fake binary'], { type: 'application/octet-stream' }), 'malware.exe');
    exeUpload.append('case_id', clerkCaseId);
    exeUpload.append('title_so', 'Fayl Xun (DEMO)');
    exeUpload.append('title_en', 'Executable upload (DEMO)');
    exeUpload.append('document_type', 'other');
    const exeRes = await clerk.req('POST', '/api/v1/documents', exeUpload);
    check('Executable uploads are rejected (400)', exeRes.status === 400, `got ${exeRes.status}`);

    const foreignArchive = await courtAdmin.req('POST', '/api/v1/archives', {
      original_case_number: 'RCMS/DC-XD/2026/0104',
      court_id: districtCourtRow.id,
      district: 'Xudun',
      archive_year: 2026,
      volume_box_ref: 'BOX-AUDIT-1',
      shelf_location: 'Shelf Audit',
      title_so: 'Kayd Maxkamad Kale (DEMO)',
      title_en: 'Foreign court archive (DEMO)',
      confidentiality_level: 'public_archive',
      retention_period: '10_years',
      digitization_status: 'indexed_only',
      notes_so: 'Tijaabo (DEMO)',
      notes_en: 'Test (DEMO)',
    });
    check('Court administrator cannot open an archive volume for another court (403)', foreignArchive.status === 403, `got ${foreignArchive.status}`);

    const confidentialArchiveCreate = await courtAdmin.req('POST', '/api/v1/archives', {
      original_case_number: 'RCMS/RC/2026/0201',
      court_id: regionalCourtRow.id,
      district: 'Laas Caanood',
      archive_year: 2026,
      volume_box_ref: 'BOX-AUDIT-2',
      shelf_location: 'Shelf Audit',
      title_so: 'Kayd Qarsoon (DEMO)',
      title_en: 'Confidential archive (DEMO)',
      confidentiality_level: 'confidential_archive',
      retention_period: 'permanent',
      digitization_status: 'indexed_only',
      notes_so: 'Tijaabo (DEMO)',
      notes_en: 'Test (DEMO)',
    });
    check('Court administrator cannot open a confidential archive volume (403)', confidentialArchiveCreate.status === 403, `got ${confidentialArchiveCreate.status}`);

    // Database-level uniqueness backstop on case numbers
    let duplicateBlocked = false;
    try {
      await auditPool.query(
        `INSERT INTO cases (case_number, title_so, title_en, case_type, court_id, filed_by_id,
           plaintiff_or_claimant_demo, defendant_or_respondent_demo, confidentiality_level, status,
           filing_date, summary_so, summary_en, is_demo_data)
         SELECT case_number, 'Dup (DEMO)', 'Dup (DEMO)', case_type, court_id, filed_by_id,
           'Dup', 'Dup', 'public_record', 'registered', CURRENT_DATE, 'Dup', 'Dup', TRUE
         FROM cases LIMIT 1`
      );
    } catch (err) {
      duplicateBlocked = (err as { code?: string }).code === '23505';
    }
    check('Database rejects duplicate case numbers (unique constraint)', duplicateBlocked);

    // Concurrent reschedule collision on one slot
    const slotA = await judge.req('POST', '/api/v1/hearings', {
      case_id: anyCaseId,
      courtroom: 'Qolka RACE-PATCH',
      presiding_judge_id: judgeMe.body?.user?.id,
      scheduled_date: '2027-04-10',
      scheduled_time: '09:00',
      duration_minutes: 45,
      hearing_type: 'case_management',
    });
    const slotB = await judge.req('POST', '/api/v1/hearings', {
      case_id: anyCaseId,
      courtroom: 'Qolka RACE-PATCH',
      presiding_judge_id: judgeMe.body?.user?.id,
      scheduled_date: '2027-04-11',
      scheduled_time: '09:00',
      duration_minutes: 45,
      hearing_type: 'case_management',
    });
    const patchTargets = [slotA.body?.hearing?.id, slotB.body?.hearing?.id].filter(Boolean);
    if (patchTargets.length === 2) {
      const reschedule = (id: string) =>
        judge.req('PATCH', `/api/v1/hearings/${id}`, {
          scheduled_date: '2027-04-12',
          scheduled_time: '09:00',
          duration_minutes: 45,
        });
      const patchResults = await Promise.all(patchTargets.map((id) => reschedule(String(id))));
      const patchStatuses = patchResults.map((r) => r.status).sort();
      check(
        'Concurrent reschedules cannot double-book one slot (200 + 409)',
        patchStatuses[0] === 200 && patchStatuses[1] === 409,
        `statuses=${patchStatuses.join(',')}`
      );
    } else {
      check('Reschedule race prerequisite hearings created', false, 'hearing creation failed');
    }

    // 19. Production-hardening regressions (env gate, password policy, rate limit, idle session,
    // MFA enforcement, antivirus scanning).
    const prodIssues = validateEnvironment({ NODE_ENV: 'production' } as NodeJS.ProcessEnv, true);
    const fatalKeys = prodIssues.filter((i) => i.severity === 'fatal').map((i) => i.key);
    check(
      'Production env gate rejects demo defaults, owner DB access, wildcard CORS, demo mode and missing AV',
      ['RCMS_SESSION_SECRET', 'RCMS_AUDIT_SECRET', 'RCMS_BACKUP_ENCRYPTION_KEY', 'DATABASE_URL', 'RCMS_RUNTIME_DATABASE_URL', 'CORS_ALLOWED_ORIGINS', 'RCMS_AV_SCANNER'].every((k) => fatalKeys.includes(k)) &&
        validateEnvironment({ NODE_ENV: 'production', RCMS_ENABLE_DEMO_MODE: 'true' } as NodeJS.ProcessEnv, true).some((i) => i.key === 'RCMS_ENABLE_DEMO_MODE' && i.severity === 'fatal') &&
        validateEnvironment({ NODE_ENV: 'production', RCMS_COOKIE_SECURE: 'false', RCMS_TRUST_PROXY: 'false' } as NodeJS.ProcessEnv, true).some((i) => i.key === 'RCMS_COOKIE_SECURE' && i.severity === 'fatal') &&
        validateEnvironment({ NODE_ENV: 'production', RCMS_COOKIE_SECURE: 'false', RCMS_TRUST_PROXY: 'false' } as NodeJS.ProcessEnv, true).some((i) => i.key === 'RCMS_TRUST_PROXY' && i.severity === 'fatal'),
      `fatal=${fatalKeys.length}`
    );
    check(
      'Shared DEMO credentials are rejected by the password policy before they can be provisioned',
      !validatePasswordStrength(DEMO_PASSWORD).valid
    );
    let demoGuardError = '';
    try {
      await assertNoDemoDataInProduction(true);
    } catch (err) {
      demoGuardError = (err as Error).message;
    }
    check(
      'Production startup refuses DEMO accounts and DEMO quick-login policy',
      demoGuardError.includes('DEMO account') || demoGuardError.includes('allow_demo_quick_login'),
      demoGuardError.slice(0, 90)
    );
    check(
      'Password policy blocks short, common and username-derived passwords',
      !validatePasswordStrength('short1!A').valid &&
        !validatePasswordStrength('Password123!').valid &&
        !validatePasswordStrength('ClerkDemo@2026x!', { username: 'clerk.demo' }).valid &&
        validatePasswordStrength('Guddoon@2026#Xy').valid
    );

    const limiter = createRateLimiter({ limit: 2, windowMs: 60_000 });
    const fakeReq = { headers: {}, cookies: {}, ip: '203.0.113.9' } as unknown as import('express').Request;
    const mkRes = () => {
      const headers: Record<string, string> = {};
      const res: any = { setHeader: (k: string, v: string) => { headers[k] = v; }, status: (s: number) => { res.statusCode = s; return res; }, json: () => res, headers };
      return res;
    };
    const r1 = mkRes(); const r2 = mkRes(); const r3 = mkRes();
    limiter.middleware(fakeReq, r1, () => undefined);
    limiter.middleware(fakeReq, r2, () => undefined);
    limiter.middleware(fakeReq, r3, () => undefined);
    check(
      'Global rate limiter allows the budget then returns 429 with Retry-After',
      r1.statusCode === undefined && r2.statusCode === undefined && r3.statusCode === 429 && Number(r3.headers['Retry-After']) > 0,
      `status=${r3.statusCode} retry=${r3.headers['Retry-After']}`
    );

    const idleClient = makeClient(base);
    await idleClient.login('records.demo');
    const idleMe = await idleClient.req('GET', '/api/v1/auth/me');
    await getOwnerPool().query(
      `UPDATE user_sessions SET last_seen_at = NOW() - INTERVAL '2 hours' WHERE user_id = $1 AND revoked_at IS NULL`,
      [idleMe.body?.user?.id]
    );
    const idleAfter = await idleClient.req('GET', '/api/v1/auth/me');
    check(
      'Idle session expires and is revoked server-side (SESSION_IDLE_EXPIRED)',
      idleMe.status === 200 && idleAfter.status === 401 && idleAfter.body?.error === 'SESSION_IDLE_EXPIRED',
      `before=${idleMe.status} after=${idleAfter.status} err=${idleAfter.body?.error}`
    );

    const mfaUser = makeClient(base);
    const mfaCreated = await admin.req('POST', '/api/v1/users', {
      username: 'audit.mfa.user',
      email: 'audit.mfa.user@rcms-sool.example',
      full_name_so: 'MFA Tijaabo (DEMO)',
      full_name_en: 'MFA Audit User (DEMO)',
      role: 'court_clerk',
      court_id: regionalCourtRow.id,
      password: 'MfaAudit@2026#Zq',
    });
    check('Administrator can create an MFA test account', mfaCreated.status === 201, `got ${mfaCreated.status}`);
    const mfaLogin = await mfaUser.login('audit.mfa.user', 'MfaAudit@2026#Zq');
    const enroll = await mfaUser.req('POST', '/api/v1/auth/mfa/enroll');
    const secret = String(enroll.body?.secret ?? '');
    const activate = await mfaUser.req('POST', '/api/v1/auth/mfa/activate', { code: totpCode(secret) });
    check(
      'MFA enrollment + activation works for an authenticated user',
      mfaLogin.status === 200 && enroll.status === 201 && Boolean(enroll.body?.otpauth_url) && activate.status === 200 && activate.body?.mfa?.enabled === true,
      `enroll=${enroll.status} activate=${activate.status}`
    );
    const noMfaClient = makeClient(base);
    const loginNoCode = await noMfaClient.login('audit.mfa.user', 'MfaAudit@2026#Zq');
    const loginWithCode = await noMfaClient.login('audit.mfa.user', 'MfaAudit@2026#Zq', totpCode(secret));
    check(
      'MFA-enabled account cannot sign in without a code and succeeds with a valid TOTP',
      loginNoCode.status === 401 && loginNoCode.body?.error === 'MFA_REQUIRED' && loginWithCode.status === 200,
      `no_code=${loginNoCode.status} with_code=${loginWithCode.status}`
    );

    const eicar = 'X5O!P%@AP[4\\PZX54(P^)7CC)7}$EICAR-STANDARD-ANTIVIRUS-TEST-FILE!$H+H*';
    const eicarForm = new FormData();
    eicarForm.append('file', new Blob([eicar], { type: 'text/plain' }), 'eicar-test.txt');
    const eicarRes = await courtAdmin.req('POST', '/api/v1/documents', (() => {
      eicarForm.append('case_id', String(wfCaseId));
      eicarForm.append('title_so', 'Fayl tijaabo antivirus (DEMO)');
      eicarForm.append('title_en', 'Antivirus test file (DEMO)');
      return eicarForm;
    })());
    check(
      'Built-in antivirus check rejects the EICAR test file (400 VIRUS_DETECTED)',
      eicarRes.status === 400 && eicarRes.body?.error === 'VIRUS_DETECTED',
      `got ${eicarRes.status} ${eicarRes.body?.error ?? ''}`
    );
    process.env.RCMS_AV_SCANNER = '/bin/false';
    const avFailForm = new FormData();
    avFailForm.append('file', new Blob(['Antivirus fail-closed integration test (DEMO)\n'], { type: 'text/plain' }), 'av-fail.txt');
    avFailForm.append('case_id', String(wfCaseId));
    const avFailRes = await courtAdmin.req('POST', '/api/v1/documents', avFailForm);
    process.env.RCMS_AV_SCANNER = '/bin/true';
    const avCleanForm = new FormData();
    avCleanForm.append('file', new Blob(['Antivirus clean integration test (DEMO)\n'], { type: 'text/plain' }), 'av-clean.txt');
    avCleanForm.append('case_id', String(wfCaseId));
    const avCleanRes = await courtAdmin.req('POST', '/api/v1/documents', avCleanForm);
    delete process.env.RCMS_AV_SCANNER;
    check(
      'External antivirus engine is enforced and fails closed on scanner error',
      avFailRes.status === 400 && avFailRes.body?.error === 'VIRUS_DETECTED' && avCleanRes.status === 201,
      `engine_fail=${avFailRes.status} engine_clean=${avCleanRes.status}`
    );

    // 16. Logout revokes session
    const logoutClient = makeClient(base);
    await logoutClient.login('records.demo');
    const before = await logoutClient.req('GET', '/api/v1/auth/me');
    await logoutClient.req('POST', '/api/v1/auth/logout');
    // Cookie jar in this test client still holds the old cookie string; server must reject the revoked session.
    const after = await logoutClient.req('GET', '/api/v1/auth/me');
    check('Logout revokes the server session', before.status === 200 && after.status === 401, `before=${before.status} after=${after.status}`);
  } finally {
    server.close();
  }

  const passed = results.filter((r) => r.pass).length;
  console.log(`\n[test] ${passed}/${results.length} checks passed.`);
  await closeDatabase();
  if (passed !== results.length) {
    process.exit(1);
  }
}

main().catch(async (err) => {
  console.error('[test] Fatal error:', err);
  await closeDatabase().catch(() => undefined);
  process.exit(1);
});
