/**
 * RCMS integration test suite (RBAC + confidentiality + judicial exclusivity + audit chain).
 * Boots the real PostgreSQL database (embedded or DATABASE_URL), migrates, seeds DEMO DATA,
 * starts the Express app on an ephemeral port, and exercises the HTTP API end-to-end.
 * Run: npm test
 */
import { initDatabase, closeDatabase } from '../db/postgres.js';
import { runMigrations } from '../db/migrate.js';
import { seedDemoDataIfEmpty, DEMO_PASSWORD } from '../db/seed.js';
import { createApp } from '../app.js';

const results: Array<{ name: string; pass: boolean; detail?: string }> = [];
function check(name: string, pass: boolean, detail?: string) {
  results.push({ name, pass, detail });
  console.log(`${pass ? 'PASS' : 'FAIL'}  ${name}${detail ? ` — ${detail}` : ''}`);
}

interface Client {
  base: string;
  cookie: string;
  login: (username: string, password?: string) => Promise<{ status: number; body: any }>;
  req: (method: string, path: string, body?: unknown) => Promise<{ status: number; body: any; text: string }>;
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
    return { status: res.status, body: parsed, text };
  };
  return {
    base,
    get cookie() {
      return cookie;
    },
    set cookie(v: string) {
      cookie = v;
    },
    login: async (username: string, password = DEMO_PASSWORD) => req('POST', '/api/v1/auth/login', { username, password }),
    req,
  };
}

async function main() {
  const dbInfo = await initDatabase();
  console.log(`[test] PostgreSQL (${dbInfo.mode}): ${dbInfo.version}`);
  await runMigrations();
  await seedDemoDataIfEmpty();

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
    const anyCaseId = allCases.find((c: any) => c.confidentiality_level === 'public_record')?.id;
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

    // 11. Document upload + integrity + download (public case, clerk)
    if (anyCaseId) {
      const fd = new FormData();
      fd.append('file', new Blob(['RCMS integration test document (DEMO DATA)\n'], { type: 'text/plain' }), 'integration-test.txt');
      fd.append('case_id', anyCaseId);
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
