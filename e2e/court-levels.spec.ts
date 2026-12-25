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
    const district = courtByLevel(s, 'district_court');
    expect(district).toBeTruthy();
    expect(s.cases.length).toBeGreaterThan(0);
    expect(s.cases.every((c) => c.court_id === district!.id)).toBeTruthy();

    await page.goto('/cases');
    await expect(page.locator('main')).toContainText(/case|kiis/i);
  });

  test('regional court administrator cannot read or review a district case', async ({ page }) => {
    const s = await login(page, 'courtadmin.demo');
    const regional = courtByLevel(s, 'regional_court')!;
    expect(s.cases.every((c) => c.court_id === regional.id)).toBeTruthy();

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
