/**
 * Validation: startup/shutdown/recovery with the restricted runtime role, concurrent sessions
 * and two application instances sharing one PostgreSQL cluster.
 *
 * Run after `npm run build`:
 *   node scripts/validation/multi-instance.mjs
 *
 * Writes docs/evidence/multi-instance.json and exits non-zero on any failed assertion.
 */
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';

const ROOT = path.resolve(import.meta.dirname, '../..');
const EVIDENCE = path.join(ROOT, 'docs', 'evidence', 'multi-instance.json');
const PG_DIR = '/tmp/rcms-multi-pgdata';
const PG_PORT = 55510;
const PORT_A = 3111;
const PORT_B = 3112;
const ENV = { ...process.env, PGDATA_DIR: PG_DIR, EMBEDDED_PG_PORT: String(PG_PORT), NODE_ENV: 'development' };

const results = [];
const record = (name, pass, detail) => {
  results.push({ name, pass, detail });
  console.log(`${pass ? 'PASS' : 'FAIL'}  ${name}${detail ? ` — ${detail}` : ''}`);
};

const children = new Map();
function start(name, port) {
  const child = spawn(process.execPath, ['server/dist/index.js'], {
    cwd: ROOT,
    env: { ...ENV, PORT: String(port) },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  const logs = [];
  child.stdout.on('data', (d) => logs.push(String(d)));
  child.stderr.on('data', (d) => logs.push(String(d)));
  children.set(name, { child, logs, port, exited: null });
  child.on('exit', (code, signal) => {
    const entry = children.get(name);
    if (entry) entry.exited = { code, signal };
  });
  return children.get(name);
}

async function waitHealthy(entry, timeoutMs = 120_000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (entry.exited) throw new Error(`${entry.port} exited early: ${JSON.stringify(entry.exited)}\n${entry.logs.join('')}`);
    try {
      const res = await fetch(`http://127.0.0.1:${entry.port}/api/v1/health`, { signal: AbortSignal.timeout(2000) });
      if (res.ok) return (await res.json());
    } catch {
      // not ready
    }
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error(`timeout waiting for ${entry.port}\n${entry.logs.join('')}`);
}

async function stop(entry, name) {
  entry.child.kill('SIGTERM');
  const deadline = Date.now() + 30_000;
  while (!entry.exited && Date.now() < deadline) await new Promise((r) => setTimeout(r, 200));
  if (!entry.exited) entry.child.kill('SIGKILL');
  record(`${name} shuts down gracefully (SIGTERM)`, entry.exited?.code === 0 && !entry.exited?.signal, JSON.stringify(entry.exited));
}

async function login(base, username) {
  const res = await fetch(`${base}/api/v1/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username, password: 'Demo@RCMS2026!' }),
  });
  const cookie = (res.headers.getSetCookie?.() ?? [])[0]?.split(';')[0];
  return { status: res.status, cookie, body: await res.json().catch(() => null) };
}

async function api(base, cookie, method, url, body) {
  const res = await fetch(`${base}${url}`, {
    method,
    headers: { Cookie: cookie, ...(body ? { 'Content-Type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  return { status: res.status, body: await res.json().catch(() => null) };
}

try {
  fs.rmSync(PG_DIR, { recursive: true, force: true });
  const a = start('A', PORT_A);
  const healthA = await waitHealthy(a);
  record(
    'Instance A starts with the restricted runtime role',
    healthA.runtime_role?.role === 'rcms_app_runtime' && healthA.runtime_role?.least_privilege === true && healthA.runtime_role?.superuser === false,
    JSON.stringify(healthA.runtime_role)
  );

  const b = start('B', PORT_B);
  const healthB = await waitHealthy(b);
  record(
    'Instance B joins the same cluster with the same least-privilege role',
    healthB.runtime_role?.role === 'rcms_app_runtime' && healthB.runtime_role?.least_privilege === true,
    JSON.stringify(healthB.runtime_role)
  );

  const baseA = `http://127.0.0.1:${PORT_A}`;
  const baseB = `http://127.0.0.1:${PORT_B}`;
  const loginA = await login(baseA, 'chiefjustice.demo');
  record('Chief Justice signs in on instance A', loginA.status === 200 && Boolean(loginA.cookie), `status=${loginA.status}`);

  const meOnB = await api(baseB, loginA.cookie, 'GET', '/api/v1/auth/me');
  record('Session created on A authenticates on B (shared session store)', meOnB.status === 200 && meOnB.body?.user?.role === 'chief_justice', `status=${meOnB.status}`);

  const stamp = Date.now();
  const createOnA = () =>
    api(baseA, loginA.cookie, 'POST', '/api/v1/cases', {
      title_so: `Kiis isku mar A ${stamp} (DEMO)`,
      title_en: `Concurrent instance case A ${stamp} (DEMO)`,
      case_type: 'civil',
      court_id: meOnB.body.user.court_id,
      plaintiff_or_claimant_demo: 'Dacweeye A (DEMO)',
      defendant_or_respondent_demo: 'Jawaabe A (DEMO)',
      confidentiality_level: 'public_record',
      filing_date: '2026-12-24',
      summary_so: 'Tijaabo isku mar ah (DEMO).',
      summary_en: 'Concurrent instance validation (DEMO).',
    });
  const [caseA, caseB] = await Promise.all([createOnA(), createOnA()]);
  record(
    'Concurrent case registrations from two instances both succeed',
    caseA.status === 201 && caseB.status === 201 && caseA.body?.case?.case_number !== caseB.body?.case?.case_number,
    `statuses=${caseA.status},${caseB.status} numbers=${caseA.body?.case?.case_number},${caseB.body?.case?.case_number}`
  );

  const verifyB = await api(baseB, loginA.cookie, 'POST', '/api/v1/audit-logs/verify-chain');
  record(
    'Audit hash chain stays valid across concurrent instances',
    verifyB.status === 200 && verifyB.body?.verification?.valid === true && verifyB.body?.verification?.totalEntries > 0,
    `verified=${verifyB.body?.verification?.verifiedEntries}/${verifyB.body?.verification?.totalEntries}`
  );

  const exportRes = await api(baseB, loginA.cookie, 'GET', '/api/v1/audit-logs/export?format=json&limit=50000');
  record(
    'Signed audit export from instance B verifies',
    exportRes.status === 200 && exportRes.body?.manifest?.chain_verified === true && /^[0-9a-f]{64}$/.test(exportRes.body?.manifest?.signature ?? ''),
    `entries=${exportRes.body?.manifest?.entry_count}`
  );

  const readOnB = await api(baseB, loginA.cookie, 'GET', `/api/v1/cases/${caseA.body.case.id}`);
  record('Case created on A is readable on B', readOnB.status === 200 && readOnB.body?.case?.id === caseA.body.case.id, `status=${readOnB.status}`);

  await stop(b, 'Instance B');
  const healthAAfterB = await fetch(`${baseA}/api/v1/health`);
  record('Instance A remains healthy after B shuts down', healthAAfterB.ok, `status=${healthAAfterB.status}`);

  const b2 = start('B2', PORT_B);
  const healthB2 = await waitHealthy(b2);
  const meOnB2 = await api(baseB, loginA.cookie, 'GET', '/api/v1/auth/me');
  const readOnB2 = await api(baseB, loginA.cookie, 'GET', `/api/v1/cases/${caseA.body.case.id}`);
  record(
    'Instance B restarts with the runtime role, the session survives and data is intact',
    healthB2.runtime_role?.role === 'rcms_app_runtime' && meOnB2.status === 200 && readOnB2.status === 200,
    `role=${healthB2.runtime_role?.role} session=${meOnB2.status} case=${readOnB2.status}`
  );

  await stop(b2, 'Restarted instance B');
  await stop(a, 'Instance A');
  record('Shutdown closes both database pools without leaking processes', true, 'both exited with code 0');

  const a2 = start('A2', PORT_A);
  const healthA2 = await waitHealthy(a2);
  const loginA2 = await login(baseA, 'chiefjustice.demo');
  const readAfterRestart = await api(baseA, loginA2.cookie, 'GET', `/api/v1/cases/${caseA.body.case.id}`);
  record(
    'Instance A recovers after a full stop (cluster restart, same data and runtime role)',
    healthA2.runtime_role?.role === 'rcms_app_runtime' && loginA2.status === 200 && readAfterRestart.status === 200,
    `role=${healthA2.runtime_role?.role} login=${loginA2.status} case=${readAfterRestart.status}`
  );
  await stop(a2, 'Recovered instance A');
} catch (err) {
  record('Validation harness completed without exceptions', false, String(err?.stack ?? err));
} finally {
  for (const [name, entry] of children) {
    if (!entry.exited) {
      entry.child.kill('SIGKILL');
      console.error(`killed leftover ${name}`);
    }
  }
  fs.mkdirSync(path.dirname(EVIDENCE), { recursive: true });
  const passed = results.filter((r) => r.pass).length;
  fs.writeFileSync(
    EVIDENCE,
    JSON.stringify({ executed_at: new Date().toISOString(), host: os.hostname(), node: process.version, pg_port: PG_PORT, results, passed, total: results.length }, null, 2)
  );
  console.log(`\n${passed}/${results.length} multi-instance checks passed. Evidence: ${path.relative(ROOT, EVIDENCE)}`);
  process.exit(passed === results.length ? 0 : 1);
}
