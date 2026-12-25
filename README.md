# Regional Court Management System (RCMS) — Sool Region, Somalia

A secure, full-stack judicial administration platform for the courts of Sool Region — case registration, hearings, judgments (by authorized judicial officers only), appeals, Supreme Court external referral tracking, digital archives, reports and a tamper-evident audit log — backed by a real PostgreSQL database.

> **DEMO DATA:** every court, person, case, judgment, statistic and document in this build is fictitious demonstration data. No real court records are used. The system **never makes judicial decisions**; only Judges and the Chief Justice can record or approve judgments. Regional administration does **not** control the National Supreme Court — Supreme Court workflows are authorized referral + external tracking only.

**Default language: Somali (SO)** — English (EN) is available from the top-bar toggle. Formal government design: dark navy `#0B1F3A`, white, subtle gold `#C59B3F`; left sidebar + top bar; responsive desktop/tablet layouts.

---

## Quick start

Requirements: Node.js 22+, npm. (No system PostgreSQL needed — an embedded PostgreSQL 16.16 boots automatically on first run.)

```bash
npm install
npm run build     # shared → client → server
npm start         # unified production server on http://0.0.0.0:3000
npm test          # automated RBAC/security/workflow/audit integration suite (156 checks)
```

Open the printed URL, sign in with a DEMO account (below). First boot creates the UTF-8 PostgreSQL cluster in `data/pgdata`, applies migrations, and seeds Sool Region DEMO DATA.

Development mode (optional): `npm run dev` (API with watch) + `npm run dev -w client` (Vite on :5173, proxies `/api` to :3000).

### DEMO accounts (password `Demo@RCMS2026!` for all)

| Username | Role | Try this |
|---|---|---|
| `admin.demo` | System Administrator | Settings/backup/audit-chain; note: **cannot** record judgments or see sealed cases |
| `chiefjustice.demo` | Chief Justice | Approvals, confidential grants, Supreme Court referrals |
| `courtadmin.demo` | Court Administrator | Administration & calendars (no judicial powers) |
| `judge.demo` | Judge | Hearings, record/approve judgments, sealed case `RCMS/RC/2026/0202` |
| `clerk.demo` | Court Clerk | Case intake/documents; **blocked** from the sealed case (403) |
| `records.demo` | Records Officer | Archives & SHA-256 integrity |

---

## 1. Technology stack used

| Layer | Technology |
|---|---|
| Frontend | React 18 + TypeScript + Vite 6 + Tailwind CSS 4 + React Router 7 + Recharts + Lucide icons |
| Backend | Node.js 22 + TypeScript + Express 4, Zod validation, Helmet, CORS, multer 2 |
| Database | **PostgreSQL 16.16** (embedded binaries via `embedded-postgres` when `DATABASE_URL` is unset; standard `DATABASE_URL` in production), `pg` driver, UTF-8 (`--encoding=UTF8`) |
| AuthN/Z | scrypt password hashing, DB-backed HttpOnly SameSite=Lax sessions, 36-permission RBAC (6 roles), per-case confidentiality grants |
| Documents | Private server-side storage (UUID names), SHA-256 hashing/verification, allow-listed types, authorized downloads |
| Audit | Append-only PostgreSQL log, HMAC-SHA256 hash chain + verification endpoint |
| Backups | On-demand `pg_dump` (when client tools exist) or structured JSON snapshot, SHA-256 checksummed |
| Shared | `@rcms/shared`: domain types, RBAC matrix, full Somali/English i18n dictionaries |

**Platform limitations encountered** (full analysis in [`docs/architecture.md`](docs/architecture.md)): the sandbox has no apt mirrors, so system PostgreSQL/`pg_dump` could not be installed — the embedded PostgreSQL package (genuine PG 16.16 server binaries) is used instead, and backups fall back to a structured snapshot here (native `pg_dump` in production). The preview environment serves one port per host, so the final server serves API + SPA together on port 3000 with relative URLs. `npm audit` is clean (multer 2.x, react-router 7.x, zod 4.x).

## 2. Database structure

PostgreSQL 16.16, UTF-8, 19 tables (see `docs/architecture.md` §4 for columns/constraints):

`courts` (incl. external `SC-NAT-EXT` Supreme Court, `controlled_by_regional_admin=false`) · `users` · `user_sessions` · `cases` · `case_confidential_access` · `case_documents` · `hearings` · `judgments` · `appeals` · `supreme_court_referrals` · `digital_archives` · `audit_logs` (hash-chained) · `system_settings` · `backup_records` · and the workflow tables added by migration `002_workflow_modules`: `case_reviews`, `case_assignments`, `case_closures`, `appeal_transfers`, `judgment_revisions`, `case_workflow_events` (additive only — no existing table or row was replaced)

Court tiers: District Courts (Laas Caanood, Taleex, Xudun, Caynaba) → Sool Regional Court → Sool Court of Appeal → National Supreme Court (external tracking only). Appeal hierarchy and the Supreme-Court jurisdiction boundary are enforced in both DB constraints and the API.

## 3. Implemented features

All 13 pages plus the three new workflow workspaces are fully functional against PostgreSQL (no placeholders, no decorative buttons):

1. **Login** — lockout after 5 failures, audited attempts, one-click DEMO account autofill, real DB health indicator.
2. **Dashboard** — Total/Active/Closed cases, Upcoming hearings, Recent judgments, Pending appeals (+ referrals/archives), court-tier & category charts, panels, DEMO-labelled; confidential cases excluded per-user with a hidden-count notice.
3. **Courts** — registry with live case/staff counts, create/edit local courts; Supreme Court shown read-only with referral tracking tab.
4. **Users** — create/edit/suspend accounts, role assignment, court assignment, clearance management (privilege-guarded).
5. **Cases** — register, server-side filter/search, list → tabbed case workspace, redaction/hiding by confidentiality, document upload/download/verify (SHA-256), explicit confidential-access grants & revocation.
6. **Hearings** — upcoming/past calendars, live debounced conflict preview (courtroom + judge), schedule form with date/time/duration validation, 409 conflict payloads, attendance/outcome recording, mandatory adjournment reason, authorized next-hearing creation (conflict-checked), procedural minutes (explicitly non-judicial).
7. **Judgments** — record (judicial officers only, declaration required) → draft → documented revision (append-only revision history) → approve & issue; chief-only approval for appellate-tier judgments; author/presiding rule for judges; admin/clerk approval attempts denied + audited.
8. **Appeals** — register against approved judgments with client + server hierarchy validation (same/lower tier and Supreme Court targets rejected), adjudicate (upheld/modified/remanded…), authorized upward transfer with retained transfer history.
9. **Supreme Court referrals** — prepare authorized referrals; update **external tracking only** (origin immutable).
10. **Digital archives** — register volumes, transfer closed cases, upload scans, server-side search by case number/party/court/year/case type, integrity status + per-document SHA-256 verification, confidential archives excluded from non-privileged lists.
11. **Reports** — filterable totals, resolution rate, by-court/category/status, case aging, CSV export (audited).
12. **Audit logs** — filterable, expandable details + hashes, one-click **SHA-256 chain verification** (admin/chief only).
13. **Settings** — language (SO default), legal notices, security policy, backup creation + storage architecture, my account + full permission matrix, password change.

14. **Registrar review workspace** (`/review`) — awaiting/returned queues, document + review-history inspection, accept, return-for-correction with a mandatory written reason, confirmation before the sensitive action.
15. **Judicial assignment workspace** (`/assignments`) — accepted cases awaiting a judge, eligible judges limited to the case's own court, reassignment with a mandatory reason, complete assignment history.
16. **Case detail workspace** (`/cases/:id`) — Overview, Parties, Documents, Hearings, Judgments, Appeals, Timeline and History tabs with a clear current status, plus judicial case closure (bilingual reason, closure history, closed cases immutable).
17. **Dashboard action queues** — role-specific pending-task tiles (registrar review, returned cases, assignment backlog, judgments awaiting approval, hearings needing minutes, closed-but-not-archived) that deep-link into each workflow module.

Cross-cutting: bilingual SOM/ENG UI (Somali default), audited denials, session revocation, CSRF origin guard, Helmet CSP, confidentiality default-deny, confirmation dialogs before sensitive judicial actions, loading/error states, responsive desktop/tablet layouts.

## 4. Features still incomplete / production roadmap

- **Email notifications / password reset flow** — accounts are administered by IT staff in this build.
- **MFA / SSO (OIDC)** for privileged roles; IP allow-listing for admin surfaces.
- **Scheduled/offsite backups & restore CLI** — on-demand backup works; cron + object-storage replication + `pg_restore` runbook are deployment tasks (checklist in `docs/architecture.md` §7).
- **Object storage** for documents (current: hardened private disk behind the API); virus scanning of uploads.
- **Signed judgment PDFs / e-signature** — judgments are structured records; wet/digital signature integration is future work.
- **Restore-from-snapshot utility** for the JSON fallback backup format (native `pg_dump` restores directly).
- **Horizontal scale-out** (shared-session store/rate limiter) and multi-instance audit ordering.
- Print-optimized court forms, public case-tracking portal (intentionally absent — this is a staff system), and Somali terminology legal review.
- **Court-scoped read isolation** for public/restricted records (sealed records are already denied) — current model is region-wide oversight; see `docs/security-audit.md` blocker 1.
- **Least-privilege database role + WORM audit export**, automated backups with a **tested restore runbook**, MFA/SSO and a password reset/breach-check flow — see `docs/security-audit.md` §5.

## 5. Security limitations (honest list)

Production-readiness work on branch `arena/9601a3ea-rcmc` added court-level read isolation, a
least-privilege PostgreSQL runtime role, encrypted backups with a real restore drill, a production
environment gate, password policy/MFA readiness, global rate limiting, idle sessions and antivirus
scanning. Evidence and exact scope: [`docs/security-audit.md`](docs/security-audit.md) §5.

Remaining limitations:

- **Browser E2E executed with Chromium 138 (8/8)** against a dedicated release server
  (`docs/evidence/browser-e2e.txt`). It has **not** run on GitHub-hosted CI: workflow is provided
  at `docs/ci/browser-e2e.yml`, but this session's GitHub App token cannot push workflow files.
- **Rate limiting is per process.** Multi-instance deployments need a shared limiter store
  (sessions, audit and data sharing are validated across two instances).
- **Backup scheduling and true off-site replication are operational.** Encryption, retention,
  copy to a separate off-host directory, full restore and **document bytes** are tested; cron and
  geographic replication live in `docs/disaster-recovery.md`.
- **Audit export is signed and verifiable, but not pushed to WORM/SIEM.** See
  `docs/audit-export.md`.
- **MFA is readiness, not a full programme.** TOTP enroll/activate/enforcement exist; recovery
  codes, role-based enforcement and SSO/OIDC do not.
- **No password reset or breach-list check.** Password policy is 12+ chars with upper/lower/digit/
  symbol, common-password and username checks.
- **DEMO accounts must never reach production.** Seeding is disabled unless
  `RCMS_ENABLE_DEMO_MODE=true`; production startup aborts if DEMO accounts exist.
- Passwords use `crypto.scrypt` (sound); production should use Argon2id + HSM/KMS pepper.
- This is an evaluation build: no penetration test, no DPIA, no legal sign-off. Do not load real
  records until §7 of `docs/architecture.md` is completed.

## 6. Instructions for testing the application

**Automated (recommended):**
```bash
npm test
```
Boots real PostgreSQL + API and runs 156 checks: health, login/lockout, session revocation, clerk denied sealed case (403 + list exclusion) vs judge access, admin/clerk judgment denial, judge record→revise→approve, courtroom/judge conflict (409) + conflict lookup, appeal hierarchy (400), Supreme Court creation denial (403), chief-only referrals, document upload/SHA-256/download + confidential-download denial, registrar review accept/return (+ mandatory reason, duplicate-accept 409, review history), judicial assignment (court-scope 400, duplicate 409, history), case closure (judicial-only 403, bilingual reason 400, duplicate 409, closed-case immutability 409), case workspace timeline aggregation, hearing attendance/adjournment rules + authorized next hearing, judgment revision history + approval scoping, appeal transfer hierarchy + history, archive search filters + confidential filtering, dashboard task queues, reports, settings/backup authorization, audit-chain verification, logout revocation.

Security-audit regressions (section 18): cross-court mutation **and read** isolation, user-administration
privilege escalation, database-level audit immutability, least-privilege runtime role, concurrent case
numbering, concurrent hearing double-booking and reschedules, CSRF `Sec-Fetch-Site`, CORS origin
reflection, malformed-JSON handling, upload content spoofing, executable rejection, duplicate case-number
backstop, archive court/confidential scope and migration idempotency.

Production-hardening regressions (section 19): encrypted backup + tamper detection + **real restore drill
into a throwaway database**, **off-host copy restored after deleting the local artefact**, document bytes
restored and hash-verified, retention, production env gate, password policy, global rate limiting,
idle-session expiry, MFA enrollment/enforcement, antivirus fail-closed scanning, signed audit export
(tamper detection) and regional-oversight read policy for System Administrator/Records Officer.

Disaster recovery: [`docs/disaster-recovery.md`](docs/disaster-recovery.md). Migration recovery:
[`docs/migration-recovery.md`](docs/migration-recovery.md). Audit export:
[`docs/audit-export.md`](docs/audit-export.md). Final release validation with executed evidence:
[`docs/final-release-validation.md`](docs/final-release-validation.md). Full findings and remaining
production limitations: [`docs/security-audit.md`](docs/security-audit.md).

Additional validation scripts:

```bash
npm run validate:multi       # two instances, concurrent sessions, runtime-role restart recovery
npm run validate:migration   # restore prod-like copy, failed migration rollback, recovery
npm run verify:audit-export -- export.json
```

Frontend checks: `npx tsc -p client/tsconfig.json --noEmit` and `npm run build -w client` are clean; every button/form on the new pages calls an endpoint exercised by the suite above (no client-side-only actions).

Browser E2E: `npm run test:e2e` against a running server (`npm start`, or set `E2E_BASE_URL`);
install Playwright's Chromium or point `E2E_CHROMIUM_PATH` at a Chromium binary. The suite covers
District, Regional, Court of Appeal and Supreme Court levels plus Chief Justice oversight and the
System Administrator/Records Officer read policy. It executed **8/8** with Chromium 138 during final
validation (`docs/evidence/browser-e2e.txt`). GitHub-hosted CI is not enabled because the session's
GitHub App token cannot push workflow files (`docs/ci/browser-e2e.yml` is ready to install).

**Manual smoke script:**
1. Sign in as `clerk.demo` → Cases: sealed case `RCMS/RC/2026/0202` is absent; Dashboard shows hidden-count notice.
2. Sign in as `judge.demo` → open the sealed case, download its document, verify SHA-256.
3. As `judge.demo` create a judgment draft on any public case, approve it; as `admin.demo` confirm the Judgments page offers no record/approve actions (API returns 403 if attempted).
4. Schedule two hearings in the same courtroom/time → second is rejected with a conflict message.
5. As `chiefjustice.demo`, prepare a Supreme Court referral; as `admin.demo` update only its external tracking status.
6. As `admin.demo`, run **Verify Audit Chain** on Audit Logs (expect VALID) and create a backup in Settings (expect a checksummed file listed).
7. Toggle SO/EN — Somali is default on first load.

**API spot-checks:**
```bash
curl -s http://localhost:3000/api/v1/health
curl -s -c /tmp/c.txt -H 'Content-Type: application/json' \
  -d '{"username":"judge.demo","password":"Demo@RCMS2026!"}' \
  http://localhost:3000/api/v1/auth/login
curl -s -b /tmp/c.txt http://localhost:3000/api/v1/reports/dashboard
```

---

*RCMS Sool Region — built as a production-shaped foundation for a real judicial case-management platform. See `docs/architecture.md` for the full design, threat model and deployment hardening checklist.*

## 7. Staging deployment (prepared, not deployed)

A Docker staging stack is committed for maintainers:

- `Dockerfile` — multi-stage Node 22 image, non-root, health check, bundled ClamAV scanner.
- `deploy/staging/docker-compose.staging.yml` — PostgreSQL 16, app on the restricted
  `rcms_app_runtime` role, ClamAV, Caddy automatic HTTPS, 6-hourly encrypted backups and an
  rclone mirror to S3-compatible storage.
- `deploy/staging/.env.staging.example` — placeholders only; the filled file is gitignored.
- `scripts`/CLIs: `cli-provision-uat`, `cli-verify-staging`, `cli-backup`, `cli-restore`.

```bash
cp deploy/staging/.env.staging.example deploy/staging/.env.staging
chmod 600 deploy/staging/.env.staging   # fill every REPLACE_* value
docker compose --env-file deploy/staging/.env.staging \
  -f deploy/staging/docker-compose.staging.yml up -d --build
```

Full commands, infrastructure requirements, UAT accounts and the production demo-credential
gate: [`docs/staging-deployment.md`](docs/staging-deployment.md). Rollback:
[`docs/staging-rollback.md`](docs/staging-rollback.md). UAT checklist:
[`docs/uat-checklist.md`](docs/uat-checklist.md). Residual risks:
[`docs/staging-risks.md`](docs/staging-risks.md). CI workflow installation:
[`docs/ci/README.md`](docs/ci/README.md).

The staging image/Compose stack was **not executed in the validation sandbox** (no Docker
daemon). The underlying application behaviour was executed in production mode against
PostgreSQL 16; see the evidence index in `docs/staging-deployment.md` and `docs/evidence/`.
