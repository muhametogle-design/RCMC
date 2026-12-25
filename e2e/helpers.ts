import { expect, type Page } from '@playwright/test';

export const DEMO_PASSWORD = process.env.E2E_DEMO_PASSWORD || 'Demo@RCMS2026!';

export interface Session {
  page: Page;
  me: { id: string; username: string; role: string; court_id: string | null };
  courts: Array<{ id: string; code: string; court_level: string }>;
  cases: Array<{ id: string; case_number: string; court_id: string; assigned_judge_id?: string | null; confidentiality_level: string; status: string }>;
}

/** Sign in through the real login form, then return the API view of the session. */
export async function login(page: Page, username: string, password = DEMO_PASSWORD): Promise<Session> {
  await page.goto('/login');
  await page.locator('input[autocomplete="username"]').fill(username);
  await page.locator('input[autocomplete="current-password"]').fill(password);
  await page.locator('form button[type="submit"]').click();
  await expect(page).not.toHaveURL(/\/login/, { timeout: 15_000 });

  const meRes = await page.request.get('/api/v1/auth/me');
  expect(meRes.ok(), `auth/me for ${username}`).toBeTruthy();
  const me = (await meRes.json()).user as Session['me'];
  const courtsRes = await page.request.get('/api/v1/courts');
  expect(courtsRes.ok()).toBeTruthy();
  const courts = (await courtsRes.json()).courts ?? [];
  const casesRes = await page.request.get('/api/v1/cases?limit=200');
  expect(casesRes.ok()).toBeTruthy();
  const cases = (await casesRes.json()).cases ?? [];
  return { page, me, courts, cases };
}

export async function api<T = any>(page: Page, path: string, init?: { method?: string; data?: unknown }): Promise<{ status: number; body: T }> {
  const res = await page.request.fetch(`/api/v1${path}`, {
    method: init?.method ?? 'GET',
    data: init?.data as never,
  });
  let body: any = null;
  try {
    body = await res.json();
  } catch {
    body = null;
  }
  return { status: res.status(), body };
}

export function courtByLevel(session: Session, level: string) {
  return session.courts.find((c) => c.court_level === level);
}
