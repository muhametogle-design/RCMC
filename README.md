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
npm test          # automated RBAC/security integration suite (32 checks)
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

PostgreSQL 16.16, UTF-8, 13 tables (see `docs/architecture.md` §4 for columns/constraints):

`courts` (incl. external `SC-NAT-EXT` Supreme Court, `controlled_by_regional_admin=false`) · `users` · `user_sessions` · `cases` · `case_confidential_access` · `case_documents` · `hearings` · `judgments` · `appeals` · `supreme_court_referrals` · `digital_archives` · `audit_logs` (hash-chained) · `system_settings` · `backup_records`

Court tiers: District Courts (Laas Caanood, Taleex, Xudun, Caynaba) → Sool Regional Court → Sool Court of Appeal → National Supreme Court (external tracking only). Appeal hierarchy and the Supreme-Court jurisdiction boundary are enforced in both DB constraints and the API.

## 3. Implemented features

All 12 pages are fully functional against PostgreSQL (no placeholders):

1. **Login** — lockout after 5 failures, audited attempts, one-click DEMO account autofill, real DB health indicator.
2. **Dashboard** — Total/Active/Closed cases, Upcoming hearings, Recent judgments, Pending appeals (+ referrals/archives), court-tier & category charts, panels, DEMO-labelled; confidential cases excluded per-user with a hidden-count notice.
3. **Courts** — registry with live case/staff counts, create/edit local courts; Supreme Court shown read-only with referral tracking tab.
4. **Users** — create/edit/suspend accounts, role assignment, court assignment, clearance management (privilege-guarded).
5. **Cases** — register, filter/search, detail view, redaction/hiding by confidentiality, document upload/download/verify (SHA-256), explicit confidential-access grants & revocation.
6. **Hearings** — schedule with server-side courtroom conflict detection (409), procedural minutes (explicitly non-judicial).
7. **Judgments** — record (judicial officers only, declaration required) → draft → approve & issue; admin/clerk attempts denied + audited.
8. **Appeals** — file against approved judgments with hierarchy validation, adjudicate (upheld/modified/remanded…).
9. **Supreme Court referrals** — prepare authorized referrals; update **external tracking only** (origin immutable).
10. **Digital archives** — register volumes, transfer closed cases, upload scans, verify integrity.
11. **Reports** — filterable totals, resolution rate, by-court/category/status, case aging, CSV export (audited).
12. **Audit logs** — filterable, expandable details + hashes, one-click **SHA-256 chain verification** (admin/chief only).
13. **Settings** — language (SO default), legal notices, security policy, backup creation + storage architecture, my account + full permission matrix, password change.

Cross-cutting: bilingual SOM/ENG UI, audited denials, session revocation, CSRF origin guard, Helmet CSP, confidentiality default-deny.

## 4. Features still incomplete / production roadmap

- **Email notifications / password reset flow** — accounts are administered by IT staff in this build.
- **MFA / SSO (OIDC)** for privileged roles; IP allow-listing for admin surfaces.
- **Scheduled/offsite backups & restore CLI** — on-demand backup works; cron + object-storage replication + `pg_restore` runbook are deployment tasks (checklist in `docs/architecture.md` §7).
- **Object storage** for documents (current: hardened private disk behind the API); virus scanning of uploads.
- **Signed judgment PDFs / e-signature** — judgments are structured records; wet/digital signature integration is future work.
- **Restore-from-snapshot utility** for the JSON fallback backup format (native `pg_dump` restores directly).
- **Horizontal scale-out** (shared-session store/rate limiter) and multi-instance audit ordering.
- Print-optimized court forms, public case-tracking portal (intentionally absent — this is a staff system), and Somali terminology legal review.

## 5. Security limitations (honest list)

- Demo secrets are code defaults when env vars are unset — **must** be rotated via `.env`/secret manager in production; demo accounts/password must never exist in production (seed is dev-only convenience).
- Sessions ride on `SameSite=Lax` cookies; set `FORCE_SECURE_COOKIES=true` behind HTTPS. No MFA yet.
- Passwords use `crypto.scrypt` (sound), but production should use Argon2id + HSM/KMS pepper.
- Login throttle is in-memory per instance (DB lockout is authoritative); audit-chain serialization assumes a single writer instance.
- Backup fallback snapshots exclude password hashes and need the future restore utility; the embedded PG package ships no `pg_dump` in this environment.
- This is an evaluation build: no penetration test, no DPIA, no legal sign-off has been performed. Do not load real records until §7 of `docs/architecture.md` is completed.

## 6. Instructions for testing the application

**Automated (recommended):**
```bash
npm test
```
Boots real PostgreSQL + API and runs 32 checks: health, login/lockout, session revocation, clerk denied sealed case (403 + list exclusion) vs judge access, admin/clerk judgment denial, judge record→approve, courtroom conflict (409), appeal hierarchy (400), Supreme Court creation denial (403), chief-only referrals, document upload/SHA-256/download + confidential-download denial, reports, settings/backup authorization, audit-chain verification, logout revocation.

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
