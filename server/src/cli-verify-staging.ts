/**
 * Staging deployment verification. Read-only except for a failed DEMO login attempt.
 *
 * Required:
 *   DATABASE_URL              owner connection (for role/DB checks)
 *   STAGING_BASE_URL          e.g. https://staging.rcms.example
 *   STAGING_UAT_USERNAME      a provisioned UAT account
 *   STAGING_UAT_PASSWORD      its password (never printed)
 * Optional:
 *   STAGING_ALLOW_HTTP=true   allow http:// for a local smoke test (not for staging sign-off)
 *   STAGING_INSECURE_TLS=true accept a self-signed certificate in local smoke tests
 *
 * Prints JSON results and exits non-zero when any check fails.
 */
import pg from 'pg';

interface Check {
  name: string;
  pass: boolean;
  detail?: string;
}

const results: Check[] = [];
const check = (name: string, pass: boolean, detail?: string) => {
  results.push({ name, pass, detail });
  console.log(`${pass ? 'PASS' : 'FAIL'}  ${name}${detail ? ` — ${detail}` : ''}`);
};

async function main(): Promise<void> {
  const base = (process.env.STAGING_BASE_URL ?? (process.env.STAGING_DOMAIN ? `https://${process.env.STAGING_DOMAIN}` : '')).replace(/\/$/, '');
  const ownerUrl = process.env.DATABASE_URL;
  const username = process.env.STAGING_UAT_USERNAME ?? 'uat.district.clerk';
  const password = process.env.STAGING_UAT_PASSWORD ?? process.env.UAT_DISTRICT_CLERK_PASSWORD;
  if (!base || !ownerUrl || !username || !password) {
    throw new Error('DATABASE_URL, STAGING_BASE_URL and a UAT credential (STAGING_UAT_PASSWORD or UAT_DISTRICT_CLERK_PASSWORD) are required.');
  }
  if (process.env.STAGING_INSECURE_TLS === 'true') process.env.NODE_TLS_REJECT_UNAUTHORIZED = '0';

  check('Staging URL uses HTTPS', base.startsWith('https://') || process.env.STAGING_ALLOW_HTTP === 'true', base);

  // 1. Database: no DEMO accounts, restricted role, audit table not writable by runtime role.
  const db = new pg.Client({ connectionString: ownerUrl });
  await db.connect();
  try {
    const demo = await db.query(`SELECT COUNT(*)::int AS c FROM users WHERE is_demo_data = TRUE OR username LIKE '%.demo'`);
    check('No DEMO accounts in the staging database', Number(demo.rows[0].c) === 0, `demo_users=${demo.rows[0].c}`);

    const role = await db.query(
      `SELECT rolcanlogin, rolsuper, rolcreatedb, rolcreaterole, rolbypassrls, rolinherit FROM pg_roles WHERE rolname = 'rcms_app_runtime'`
    );
    const r = role.rows[0];
    check(
      'rcms_app_runtime exists with LOGIN and no superuser/createdb/createrole/bypassrls/inherit',
      Boolean(r?.rolcanlogin) && !r?.rolsuper && !r?.rolcreatedb && !r?.rolcreaterole && !r?.rolbypassrls && !r?.rolinherit,
      r ? JSON.stringify(r) : 'role missing'
    );

    const owned = await db.query(
      `SELECT COUNT(*)::int AS c FROM pg_tables WHERE schemaname = 'public' AND tableowner = 'rcms_app_runtime'`
    );
    check('Runtime role owns no application tables', Number(owned.rows[0].c) === 0, `owned_tables=${owned.rows[0].c}`);

    const priv = await db.query(
      `SELECT has_table_privilege('rcms_app_runtime','audit_logs','UPDATE') AS upd,
              has_table_privilege('rcms_app_runtime','audit_logs','DELETE') AS del,
              has_table_privilege('rcms_app_runtime','audit_logs','TRUNCATE') AS trunc,
              has_table_privilege('rcms_app_runtime','audit_logs','TRIGGER') AS trg`
    );
    const p = priv.rows[0] ?? {};
    check('Runtime role cannot UPDATE/DELETE/TRUNCATE/TRIGGER audit_logs', !p.upd && !p.del && !p.trunc && !p.trg, JSON.stringify(p));

    const policy = await db.query(`SELECT value_json->>'allow_demo_quick_login' AS allow FROM system_settings WHERE key = 'security.policy'`);
    check('DEMO quick-login policy absent or disabled', policy.rows[0]?.allow !== 'true', String(policy.rows[0]?.allow ?? 'absent'));
  } finally {
    await db.end();
  }

  // 2. Runtime health proves the app is connected through the restricted role.
  const healthRes = await fetch(`${base}/api/v1/health`, { headers: { Accept: 'application/json' } });
  const health = (await healthRes.json()) as { status?: string; demo_data?: boolean; runtime_role?: { role?: string; least_privilege?: boolean } };
  check('Health endpoint is OK', healthRes.status === 200 && health.status === 'ok', `status=${healthRes.status}`);
  check('Health reports DEMO mode disabled', health.demo_data === false, `demo_data=${health.demo_data}`);
  check(
    'Health reports the restricted runtime role',
    health.runtime_role?.role === 'rcms_app_runtime' && health.runtime_role?.least_privilege === true,
    JSON.stringify(health.runtime_role)
  );

  // 3. Shared DEMO credentials cannot authenticate.
  const demoLogin = await fetch(`${base}/api/v1/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username: 'admin.demo', password: 'Demo@RCMS2026!' }),
  });
  check('Shared DEMO credentials are rejected', demoLogin.status === 401 || demoLogin.status === 423, `status=${demoLogin.status}`);

  // 4. UAT login must return a Secure/HttpOnly session cookie.
  const login = await fetch(`${base}/api/v1/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username, password }),
  });
  const setCookie = (login.headers.getSetCookie?.() ?? []).join(';');
  check('UAT account can sign in', login.status === 200, `status=${login.status}`);
  check(
    'Session cookie is HttpOnly, Secure and SameSite',
    /HttpOnly/i.test(setCookie) && /Secure/i.test(setCookie) && /SameSite=(Lax|Strict)/i.test(setCookie),
    setCookie.includes('rcms_session') ? setCookie.replace(/rcms_session=[^;]+/, 'rcms_session=<redacted>') : 'no cookie'
  );

  // 5. CORS allowlist: staging origin allowed, unknown origin not reflected.
  const allowedOrigin = new URL(base).origin;
  const allowed = await fetch(`${base}/api/v1/health`, { headers: { Origin: allowedOrigin } });
  const denied = await fetch(`${base}/api/v1/health`, { headers: { Origin: 'https://not-allowed.example' } });
  check('Configured staging origin is allowed by CORS', allowed.headers.get('access-control-allow-origin') === allowedOrigin, String(allowed.headers.get('access-control-allow-origin')));
  check('Unknown origin is not reflected by CORS', denied.headers.get('access-control-allow-origin') === null, String(denied.headers.get('access-control-allow-origin')));

  const passed = results.filter((r) => r.pass).length;
  console.log(JSON.stringify({ checks: results, passed, total: results.length }, null, 2));
  process.exit(passed === results.length ? 0 : 1);
}

main().catch((err) => {
  console.error('[rcms-staging-verify] failed:', err);
  process.exit(2);
});
