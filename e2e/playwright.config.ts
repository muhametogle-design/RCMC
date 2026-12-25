import { defineConfig } from '@playwright/test';

/**
 * Browser E2E configuration for RCMS.
 *
 * Prerequisites:
 *   1. npm run build            (or npm run dev in another terminal)
 *   2. npm run start            (serves the API + built client on :3000)
 *   3. npx playwright install chromium
 *   4. npx playwright test --config e2e/playwright.config.ts
 *
 * The suite is read-only apart from role login: it exercises the four court levels
 * (Supreme Court external tracking, Court of Appeal, Regional Court, District Court)
 * and their permission boundaries against a running DEMO instance.
 */
export default defineConfig({
  testDir: '.',
  timeout: 45_000,
  expect: { timeout: 10_000 },
  retries: process.env.CI ? 1 : 0,
  fullyParallel: false,
  reporter: [['list']],
  use: {
    baseURL: process.env.E2E_BASE_URL || 'http://127.0.0.1:3000',
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    ignoreHTTPSErrors: true,
  },
});
