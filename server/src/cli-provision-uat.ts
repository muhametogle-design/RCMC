/**
 * Staging/UAT account provisioning.
 *
 * Creates the approved four-court-level UAT accounts plus Chief Justice, System Administrator
 * and Records Officer accounts with UNIQUE passwords supplied via environment variables.
 * Never reuses the shared DEMO password, never writes demo flags, and refuses to run in a
 * production deployment.
 *
 * Run (inside the staging app image, with DATABASE_URL pointing at PostgreSQL):
 *   RCMS_DEPLOYMENT_ENV=staging RCMS_ALLOW_UAT_PROVISION=true \
 *   UAT_SYSTEM_ADMIN_PASSWORD=... ... node server/dist/cli-provision-uat.js
 */
import { config } from './config.js';
import { initDatabase, getOwnerPool, closeDatabase } from './db/postgres.js';
import { runMigrations } from './db/migrate.js';
import { hashPassword, validatePasswordStrength } from './security/crypto.js';
import type { UserRole } from '@rcms/shared';

const COURTS = [
  { code: 'DC-LC', name_so: 'Maxkamadda Degmada Laas Caanood', name_en: 'Las Anod District Court', level: 'district_court', district: 'Laas Caanood', location: 'Laas Caanood, Xarunta Gobolka Sool', status: 'active', regional: true },
  { code: 'DC-TL', name_so: 'Maxkamadda Degmada Taleex', name_en: 'Taleh District Court', level: 'district_court', district: 'Taleex', location: 'Taleex, Gobolka Sool', status: 'active', regional: true },
  { code: 'DC-XD', name_so: 'Maxkamadda Degmada Xudun', name_en: 'Hudun District Court', level: 'district_court', district: 'Xudun', location: 'Xudun, Gobolka Sool', status: 'active', regional: true },
  { code: 'DC-CY', name_so: 'Maxkamadda Degmada Caynaba', name_en: 'Aynabo District Court', level: 'district_court', district: 'Caynaba', location: 'Caynaba, Gobolka Sool', status: 'active', regional: true },
  { code: 'RC-SOOL', name_so: 'Maxkamadda Gobolka Sool', name_en: 'Sool Regional Court', level: 'regional_court', district: 'Laas Caanood', location: 'Xarunta Garsoorka Gobolka Sool', status: 'active', regional: true },
  { code: 'CA-SOOL', name_so: 'Maxkamadda Racfaanka ee Gobolka Sool', name_en: 'Sool Regional Court of Appeal', level: 'court_of_appeal', district: 'Laas Caanood', location: 'Xarunta Garsoorka Gobolka Sool', status: 'active', regional: true },
  { code: 'SC-NAT-EXT', name_so: 'Maxkamadda Sare ee Qaranka (Dibadda — Gudbin Kaliya)', name_en: 'National Supreme Court (External — Referral Tracking Only)', level: 'supreme_court_external', district: 'Qaran (National)', location: 'Hay\u2019ad Qaran oo ka baxsan maamulka gobolka', status: 'external_tracking_only', regional: false },
];

interface UatAccount {
  username: string;
  email: string;
  full_name_so: string;
  full_name_en: string;
  role: UserRole;
  court: string | null;
  clearance: boolean;
  passwordEnv: string;
}

const ACCOUNTS: UatAccount[] = [
  { username: 'uat.system.admin', email: 'uat.system.admin@staging.rcms.example', full_name_so: 'Maamule Nidaam UAT', full_name_en: 'UAT System Administrator', role: 'system_admin', court: null, clearance: false, passwordEnv: 'UAT_SYSTEM_ADMIN_PASSWORD' },
  { username: 'uat.chief.justice', email: 'uat.chief.justice@staging.rcms.example', full_name_so: 'Guddoomiyaha Cadaaladda UAT', full_name_en: 'UAT Chief Justice', role: 'chief_justice', court: 'CA-SOOL', clearance: true, passwordEnv: 'UAT_CHIEF_JUSTICE_PASSWORD' },
  { username: 'uat.regional.admin', email: 'uat.regional.admin@staging.rcms.example', full_name_so: 'Maamule Maxkamadda Gobolka UAT', full_name_en: 'UAT Regional Court Administrator', role: 'court_admin', court: 'RC-SOOL', clearance: false, passwordEnv: 'UAT_REGIONAL_ADMIN_PASSWORD' },
  { username: 'uat.district.clerk', email: 'uat.district.clerk@staging.rcms.example', full_name_so: 'Kaaliye Diiwaanka Degmada UAT', full_name_en: 'UAT District Court Clerk', role: 'court_clerk', court: 'DC-LC', clearance: false, passwordEnv: 'UAT_DISTRICT_CLERK_PASSWORD' },
  { username: 'uat.district.judge', email: 'uat.district.judge@staging.rcms.example', full_name_so: 'Garsoore Degmada UAT', full_name_en: 'UAT District Court Judge', role: 'judge', court: 'DC-LC', clearance: true, passwordEnv: 'UAT_DISTRICT_JUDGE_PASSWORD' },
  { username: 'uat.regional.judge', email: 'uat.regional.judge@staging.rcms.example', full_name_so: 'Garsoore Gobolka UAT', full_name_en: 'UAT Regional Court Judge', role: 'judge', court: 'RC-SOOL', clearance: true, passwordEnv: 'UAT_REGIONAL_JUDGE_PASSWORD' },
  { username: 'uat.appeal.judge', email: 'uat.appeal.judge@staging.rcms.example', full_name_so: 'Garsoore Racfaanka UAT', full_name_en: 'UAT Court of Appeal Judge', role: 'judge', court: 'CA-SOOL', clearance: true, passwordEnv: 'UAT_APPEAL_JUDGE_PASSWORD' },
  { username: 'uat.records.officer', email: 'uat.records.officer@staging.rcms.example', full_name_so: 'Sarkaalka Kaydka UAT', full_name_en: 'UAT Records Officer', role: 'records_officer', court: 'RC-SOOL', clearance: false, passwordEnv: 'UAT_RECORDS_OFFICER_PASSWORD' },
];

function requireStagingGuard(): void {
  if (process.env.RCMS_DEPLOYMENT_ENV !== 'staging') {
    throw new Error('Refusing to run: set RCMS_DEPLOYMENT_ENV=staging (this CLI is not a production tool).');
  }
  if (process.env.RCMS_ALLOW_UAT_PROVISION !== 'true') {
    throw new Error('Refusing to run: set RCMS_ALLOW_UAT_PROVISION=true after confirming this is the staging database.');
  }
  if (config.demoMode) {
    throw new Error('Refusing to run with DEMO mode enabled. Set RCMS_ENABLE_DEMO_MODE=false for staging.');
  }
}

async function main(): Promise<void> {
  requireStagingGuard();
  if (!config.databaseUrl) {
    throw new Error('DATABASE_URL (owner connection) is required. Run inside the staging app container.');
  }
  await initDatabase();
  await runMigrations();
  const pool = getOwnerPool();

  const courtIds: Record<string, string> = {};
  for (const court of COURTS) {
    const result = await pool.query(
      `INSERT INTO courts (code, name_so, name_en, court_level, jurisdiction_scope, controlled_by_regional_admin, district, location, presiding_officer_demo, status, is_demo_data)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,FALSE)
       ON CONFLICT (code) DO UPDATE SET name_so = EXCLUDED.name_so, name_en = EXCLUDED.name_en, status = EXCLUDED.status,
         is_demo_data = FALSE, updated_at = NOW()
       RETURNING id`,
      [court.code, court.name_so, court.name_en, court.level, court.regional ? 'regional' : 'national_external', court.regional, court.district, court.location, 'Not designated — staging', court.status]
    );
    courtIds[court.code] = String(result.rows[0].id);
  }

  const created: Array<{ username: string; role: string; court: string | null }> = [];
  for (const account of ACCOUNTS) {
    const password = process.env[account.passwordEnv] ?? '';
    const strength = validatePasswordStrength(password, { username: account.username, email: account.email });
    if (!strength.valid) {
      throw new Error(`${account.passwordEnv} is missing or invalid: ${strength.reason}`);
    }
    if (password === 'Demo@RCMS2026!') {
      throw new Error(`${account.passwordEnv} must not reuse the shared DEMO password.`);
    }
    const courtId = account.court ? courtIds[account.court] : null;
    if (account.court && !courtId) throw new Error(`Unknown court code ${account.court}`);
    await pool.query(
      `INSERT INTO users (username, email, full_name_so, full_name_en, role, court_id, password_hash, confidential_clearance, status, is_demo_data, must_change_password)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,'active',FALSE,FALSE)
       ON CONFLICT (username) DO UPDATE SET
         email = EXCLUDED.email,
         full_name_so = EXCLUDED.full_name_so,
         full_name_en = EXCLUDED.full_name_en,
         role = EXCLUDED.role,
         court_id = EXCLUDED.court_id,
         password_hash = EXCLUDED.password_hash,
         confidential_clearance = EXCLUDED.confidential_clearance,
         status = 'active',
         is_demo_data = FALSE,
         failed_login_attempts = 0,
         locked_until = NULL,
         updated_at = NOW()`,
      [account.username, account.email, account.full_name_so, account.full_name_en, account.role, courtId, hashPassword(password), account.clearance]
    );
    created.push({ username: account.username, role: account.role, court: account.court });
  }

  const demo = await pool.query(`SELECT COUNT(*)::int AS c FROM users WHERE is_demo_data = TRUE OR username LIKE '%.demo'`);
  if (Number(demo.rows[0]?.c ?? 0) !== 0) {
    throw new Error(`Provisioning left ${demo.rows[0].c} DEMO account(s); investigate before starting the app.`);
  }

  console.log(
    JSON.stringify(
      {
        ok: true,
        deployment: process.env.RCMS_DEPLOYMENT_ENV,
        courts: COURTS.map((c) => c.code),
        accounts: created,
        demo_accounts: 0,
        note: 'Passwords were read from environment variables and are not printed. Rotate after the UAT cycle.',
      },
      null,
      2
    )
  );
  await closeDatabase();
}

main().catch(async (err) => {
  console.error('[rcms-staging-provision] failed:', err);
  await closeDatabase().catch(() => undefined);
  process.exit(1);
});
