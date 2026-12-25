import { expect, test } from '@playwright/test';
import { api, courtByLevel, login } from './helpers.js';

/**
 * Four court levels and their read/permission boundaries.
 *
 *  - supreme_court_external : external tracking only, no case creation in RCMS
 *  - court_of_appeal        : appellate work, cannot close another court's case
 *  - regional_court         : registrar/administration for the region
 *  - district_court         : first-instance filing and clerical work
 */
test.describe('court levels', () => {
  test('district court clerk is scoped to the district court', async ({ page }) => {
    const s = await login(page, 'clerk.demo');
    const ownCourt = s.courts.find((c) => c.id === s.me.court_id)!;
    expect(s.me.role).toBe('court_clerk');
    expect(ownCourt.court_level).toBe('district_court');
    expect(s.cases.length).toBeGreaterThan(0);
    expect(s.cases.every((c) => c.court_id === s.me.court_id)).toBeTruthy();

    await page.goto('/cases');
    await expect(page.locator('main')).toContainText(/case|kiis/i);
  });

  test('regional court administrator cannot read or review a district case', async ({ page }) => {
    const s = await login(page, 'courtadmin.demo');
    expect(s.me.role).toBe('court_admin');
    expect(s.cases.every((c) => c.court_id === s.me.court_id)).toBeTruthy();

    // Find a district case via the Chief Justice (regional oversight) in a second context.
    const chiefContext = await page.context().browser()!.newContext({ baseURL: process.env.E2E_BASE_URL || 'http://127.0.0.1:3000' });
    const chief = await chiefContext.newPage();
    await login(chief, 'chiefjustice.demo');
    const all = (await api(chief, '/cases?limit=200')).body.cases as Array<{ id: string; court_id: string }>;
    const district = courtByLevel(s, 'district_court')!;
    const foreign = all.find((c) => c.court_id === district.id);
    expect(foreign, 'a district case in DEMO data').toBeTruthy();
    const denied = await api(s.page, `/cases/${foreign!.id}`);
    expect(denied.status).toBe(403);
    await chiefContext.close();
  });

  test('court of appeal judge sees appellate work and cannot close a district case', async ({ page }) => {
    const s = await login(page, 'judge.appeal.demo');
    const appeal = courtByLevel(s, 'court_of_appeal')!;
    expect(s.cases.every((c) => c.court_id === appeal.id || Boolean(c.assigned_judge_id))).toBeTruthy();

    const appeals = await api(s.page, '/appeals?limit=50');
    expect(appeals.status).toBe(200);
    expect(Array.isArray(appeals.body.appeals)).toBeTruthy();

    const districtCase = s.cases.find((c) => c.court_id !== appeal.id);
    if (districtCase) {
      const closure = await api(s.page, `/cases/${districtCase.id}/closure`, {
        method: 'POST',
        data: { closure_type: 'other', reason_so: 'Tijaabo demo ah oo la diiday.', reason_en: 'Denied cross-court closure attempt (E2E).' },
      });
      expect([403, 409]).toContain(closure.status);
    }
  });

  test('supreme court is external tracking only (cannot create supreme cases)', async ({ page }) => {
    const s = await login(page, 'chiefjustice.demo');
    const supreme = courtByLevel(s, 'supreme_court_external');
    expect(supreme).toBeTruthy();
    const create = await api(s.page, '/cases', {
      method: 'POST',
      data: {
        title_so: 'Kiis maxkamad sare oo aan la ogolayn (E2E)',
        title_en: 'Supreme court case that must be rejected (E2E)',
        case_type: 'civil',
        court_id: supreme!.id,
        plaintiff_or_claimant_demo: 'Dacweeye E2E',
        defendant_or_respondent_demo: 'Jawaabe E2E',
        confidentiality_level: 'public_record',
        filing_date: '2026-12-24',
        summary_so: 'Maxkamadda Sare waa dibadda oo keliya (E2E).',
        summary_en: 'The Supreme Court is external tracking only (E2E).',
      },
    });
    expect([400, 403]).toContain(create.status);
  });

  test('chief justice has explicit regional read oversight across courts', async ({ page }) => {
    const s = await login(page, 'chiefjustice.demo');
    const levels = new Set(s.cases.map((c) => c.court_id));
    expect(levels.size).toBeGreaterThan(1);
    const district = courtByLevel(s, 'district_court')!;
    const districtCase = s.cases.find((c) => c.court_id === district.id);
    expect(districtCase).toBeTruthy();
    const read = await api(s.page, `/cases/${districtCase!.id}`);
    expect(read.status).toBe(200);
  });
});

test.describe('regional oversight policy', () => {
  test('Chief Justice reads sealed cases and verifies the audit chain', async ({ page }) => {
    const s = await login(page, 'chiefjustice.demo');
    expect(s.me.role).toBe('chief_justice');
    const sealed = s.cases.find((c) => c.confidentiality_level === 'confidential');
    expect(sealed, 'a confidential case in DEMO data').toBeTruthy();
    const sealedRead = await api(s.page, `/cases/${sealed!.id}`);
    expect(sealedRead.status).toBe(200);

    const verify = await api(s.page, '/audit-logs/verify-chain', { method: 'POST' });
    expect(verify.status).toBe(200);
    expect(verify.body.verification.valid).toBe(true);

    const exportRes = await page.request.get('/api/v1/audit-logs/export?format=json&limit=50000');
    expect(exportRes.status()).toBe(200);
    const pkg = await exportRes.json();
    expect(pkg.manifest.chain_verified).toBe(true);
    expect(pkg.manifest.signature).toMatch(/^[0-9a-f]{64}$/);
  });

  test('System Administrator has regional read but no access to sealed cases', async ({ page }) => {
    const s = await login(page, 'admin.demo');
    expect(s.me.role).toBe('system_admin');
    const courtIds = new Set(s.cases.map((c) => c.court_id));
    expect(courtIds.size).toBeGreaterThan(1);

    const district = courtByLevel(s, 'district_court')!;
    const districtCase = s.cases.find((c) => c.court_id === district.id);
    expect(districtCase).toBeTruthy();
    const read = await api(s.page, `/cases/${districtCase!.id}`);
    expect(read.status).toBe(200);

    // Sealed cases are hidden from the administrator's list; discover one via the Chief Justice.
    const chiefContext = await page.context().browser()!.newContext({ baseURL: process.env.E2E_BASE_URL || 'http://127.0.0.1:3000' });
    const chiefPage = await chiefContext.newPage();
    const chief = await login(chiefPage, 'chiefjustice.demo');
    const sealed = chief.cases.find((c) => c.confidentiality_level === 'confidential');
    expect(sealed, 'a confidential case in DEMO data').toBeTruthy();
    const sealedRead = await api(s.page, `/cases/${sealed!.id}`);
    expect(sealedRead.status).toBe(403);
    await chiefContext.close();
  });

  test('Records Officer has regional read and archive access but no judicial powers', async ({ page }) => {
    const s = await login(page, 'records.demo');
    expect(s.me.role).toBe('records_officer');
    const courtIds = new Set(s.cases.map((c) => c.court_id));
    expect(courtIds.size).toBeGreaterThan(1);

    const archives = await api(s.page, '/archives');
    expect(archives.status).toBe(200);
    const archiveCourts = new Set((archives.body.archives as Array<{ court_id: string }>).map((a) => a.court_id));
    expect(archiveCourts.size).toBeGreaterThan(1);

    const caseId = s.cases[0]?.id;
    expect(caseId).toBeTruthy();
    const judgment = await api(s.page, '/judgments', {
      method: 'POST',
      data: {
        case_id: caseId,
        judgment_type: 'final',
        title_so: 'Xukun aan la ogolayn (E2E)',
        title_en: 'Unauthorized judgment (E2E)',
        legal_basis_so: 'Tijaabo (E2E).',
        legal_basis_en: 'Test (E2E).',
        decision_so: 'Tijaabo (E2E).',
        decision_en: 'Test (E2E).',
      },
    });
    expect(judgment.status).toBe(403);
  });
});
