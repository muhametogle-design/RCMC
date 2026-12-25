# RCMS — Regional Court Management System (Sool Region, Somalia)
## Architecture & Security Design

> **DEMO DATA environment.** All seeded courts, people, cases, judgments, statistics and documents are fictitious demonstration records created solely to evaluate the platform. No real court records, real names or confidential information are used anywhere in this system.

---

## 1. Pre-implementation stack decision (technology choices & platform limitations)

The following options were evaluated against this sandbox environment before implementation:

| Concern | Options considered | Decision | Rationale / limitation |
|---|---|---|---|
| Database | System PostgreSQL via apt; SQLite; **embedded PostgreSQL binaries via npm** | `embedded-postgres@16.16.0-beta.19` (genuine PostgreSQL 16.16) | The sandbox has **no apt mirror access** (`apt-cache policy postgresql` is empty; outbound network is restricted to GitHub/npm/PyPI), so a system PostgreSQL cannot be installed. SQLite would not satisfy the "PostgreSQL relational database" requirement. The embedded package ships real PostgreSQL 16.16 server binaries, giving a genuine relational database with identical SQL semantics. In production the same code connects to any standard PostgreSQL via `DATABASE_URL`. |
| Embedded PG encoding | Default initdb | `--encoding=UTF8 --locale=C.UTF-8` + `CREATE DATABASE ... ENCODING 'UTF8'` | Default init produced `SQL_ASCII`, which corrupts Somali UTF-8 punctuation (’, —). Verified end-to-end with Somali text. |
| Backend | FastAPI/Python; Node/Express | **Node.js 22 + TypeScript + Express 4 + `pg`** | Single-language monorepo, shared TypeScript types/RBAC/i18n between client and server, native `crypto.scrypt` (no extra crypto dependency). |
| Frontend | React SPA | **React 18 + Vite 6 + TypeScript + Tailwind CSS 4 + Recharts** | Responsive desktop/tablet government UI; production build is served by the same Express process (single port, same-origin cookies — required for the Arena preview proxy). |
| Password hashing | bcrypt (native dep), Argon2 (native dep) | **Node built-in `crypto.scrypt` + `timingSafeEqual`** | Memory-hard KDF with zero native-build risk. Production note: migrate to Argon2id with an HSM/KMS-held pepper. |
| File uploads | multer 1.x | **multer 2.x** | 1.x has published vulnerabilities (npm audit). 2.x audited clean (0 vulnerabilities across the repo). |
| pg_dump client tools | Provided by embedded package? | **Not shipped** (only `initdb`/`pg_ctl`/`postgres`) | On-demand backup therefore uses `pg_dump` automatically when a client binary exists (production), and falls back to a structured JSON snapshot (password hashes excluded) in this environment. Both are SHA-256 checksummed and audit-logged. |
| Preview networking | Two dev servers | **Unified server on `0.0.0.0:3000`** serving `/api/v1/*` + SPA | The Arena preview exposes one HTTPS host per port; browser code must never call `localhost`. Relative URLs + `credentials:'include'` are used throughout. |
| Avatar/branding | Generated imagery / external fonts | **Lucide icons + system serif/sans stack** | No external network dependency at runtime; fast, formal, print-friendly. |

**Known platform limitations of this environment** (documented honestly, not hidden):

1. No system PostgreSQL service, no `pg_dump`/`psql` binaries, no TLS termination, no Docker — the embedded PostgreSQL runs as a child process with data in `data/pgdata`.
2. Secrets are demo defaults via environment variables; production must inject real secrets (see §7).
3. Single-instance deployment (in-memory login throttle; advisory-lock audit chain assumes one writer — correct for a regional pilot, must be revisited for horizontal scale-out).
4. `data/` (embedded PG cluster + document storage) is git-ignored runtime state. If lost, the server re-migrates and re-seeds DEMO DATA automatically on boot (idempotent), and restores any missing seeded document files.

---

## 2. Repository layout

```
/home/user/RCMC
├── package.json                 npm workspaces root (build / start / test scripts)
├── tsconfig.base.json
├── shared/                      @rcms/shared — single source of truth
│   └── src/
│       ├── types.ts             Domain types (Court, UserProfile, CourtCase, Hearing,
│       │                        Judgment, Appeal, SupremeCourtReferral, DigitalArchive,
│       │                        AuditLogEntry, DashboardSummary, …)
│       ├── rbac.ts              6 roles, 36 permissions, ROLE_DEFINITIONS, helpers
│       └── i18n.ts              Full Somali (default) + English dictionaries,
│                                enum label maps for every status/type
├── server/                      @rcms/server — Express API + embedded PostgreSQL
│   └── src/
│       ├── index.ts             Boot: DB → migrate → seed → listen 0.0.0.0:3000
│       ├── app.ts               Middleware, /api/v1 mount, static SPA, error handler
│       ├── config.ts            Env config, storage paths (repo-relative)
│       ├── db/
│       │   ├── postgres.ts      Pool bootstrap (DATABASE_URL or embedded PG 16.16 UTF-8)
│       │   ├── migrate.ts       Idempotent PostgreSQL DDL (13 tables + indexes + checks)
│       │   ├── seed.ts          Sool Region DEMO DATA (courts, 7 users, 12 cases, …)
│       │   └── cli-migrate.ts / cli-seed.ts
│       ├── security/
│       │   ├── crypto.ts        scrypt passwords, HMAC session tokens, canonical
│       │   │                    SHA-256/HMAC audit hashing (sorted-key serialization)
│       │   ├── audit.ts         Append-only hash-chained audit writer (advisory lock)
│       │   │                    + chain verification
│       │   └── guards.ts        Confidentiality model (default-deny, per-case grants)
│       ├── middleware/auth.ts   Session auth, requirePermission (audited denials), CSRF origin guard
│       ├── storage/documents.ts Private file storage (UUID names, 0600, SHA-256), upload validation
│       ├── routes/              auth, courts, users, cases, documents, hearings,
│       │                        judgments, appeals (+supreme referrals), archives,
│       │                        reports (+dashboard), audit, settings (+backups)
│       └── tests/integration.test.ts   32-check RBAC/security test suite (npm test)
├── client/                      @rcms/client — React + Vite + Tailwind
│   └── src/
│       ├── lib/                 api.ts (typed fetch client), auth.tsx, i18n.tsx (SO default)
│       ├── components/          Layout.tsx (sidebar+topbar), ui.tsx (badges/modals/toasts)
│       ├── pages/               Login, Dashboard, Courts, Users, Cases, Hearings,
│       │                        Judgments, Appeals, Archives, Reports, AuditLogs, Settings
│       ├── App.tsx              Protected routes per permission
│       └── main.tsx / index.css  Navy #0B1F3A / White / Gold #C59B3F theme (Tailwind v4)
├── data/                        RUNTIME (git-ignored): pgdata/, storage/documents/, storage/backups/
└── docs/architecture.md         This file
```

Build & run (unified production mode):

```bash
npm install
npm run build        # shared → client → server
npm start            # node server/dist/index.js  → http://0.0.0.0:3000
npm test             # integration suite (boots its own DB/app instance)
```

---

## 3. Court structure & jurisdiction rules

Seeded hierarchy (`courts` table, `court_level` rank 1–4):

1. **District Courts (rank 1)** — Laas Caanood (`DC-LC`), Taleex (`DC-TL`), Xudun (`DC-XD`), Caynaba (`DC-CY`)
2. **Sool Regional Court (rank 2)** — `RC-SOOL`
3. **Sool Court of Appeal (rank 3)** — `CA-SOOL`
4. **National Supreme Court (rank 4, EXTERNAL)** — `SC-NAT-EXT`, `jurisdiction_scope='national_external'`, `controlled_by_regional_admin=FALSE`, `status='external_tracking_only'`

Enforced rules (DB `CHECK` constraint + server validation):

- A `supreme_court_external` row can never be `controlled_by_regional_admin=TRUE`.
- Regional administrators **cannot create or edit** any court record with level `supreme_court_external` (403 + audit `DENIED`). The seeded Supreme Court row is a read-only tracking reference.
- Cases cannot be registered at the external Supreme Court; users cannot be assigned to it.
- Appeals must go **up** the hierarchy (`courtLevelRank(appellate) > courtLevelRank(originating)`) — violations return `400 INVALID_HIERARCHY`. Appeals to the Supreme Court directly are rejected; the lawful path is appellate adjudication followed by an **authorized external referral**.
- `supreme_court_referrals` records only what the region controls: referring court, authorizing judicial officer, statutory authorization reference, grounds, transmission date, external registry reference and external status. The update endpoint accepts **external tracking fields only** — referral origin fields are immutable. Nothing in the system purports to decide, schedule, or administer cases inside the National Supreme Court.

---

## 4. Database structure (PostgreSQL 16.16, UTF-8)

13 tables (`server/src/db/migrate.ts`, all `CREATE TABLE IF NOT EXISTS`, safe to re-run):

| Table | Purpose | Key constraints |
|---|---|---|
| `courts` | Court registry incl. external Supreme Court reference | unique `code`; supreme-external CHECK |
| `users` | Accounts, role, court assignment, clearance, lockout state | unique `username`, `email`; role CHECK (6 roles) |
| `user_sessions` | Server-side sessions (HMAC token hash only) | FK cascade; expiry + revocation |
| `cases` | Registered cases (bilingual titles/summaries, parties DEMO) | unique `case_number`; confidentiality + status CHECKs |
| `case_confidential_access` | Explicit per-case confidentiality grants | unique (case,user); grantor + reason required |
| `case_documents` | Private stored files (UUID filename, SHA-256) | FK to case **or** archive; size/mime/hash recorded |
| `hearings` | Courtroom schedules + procedural minutes | courtroom conflict enforced in service layer |
| `judgments` | Judicial determinations entered by officers | status machine: draft → approved_issued |
| `appeals` | Appellate reviews against approved judgments | judgment must belong to original case |
| `supreme_court_referrals` | External Supreme Court transmission tracking | authorizer must hold initiate permission |
| `digital_archives` | Historical volumes, shelf/Box refs, retention | confidentiality + digitization CHECKs |
| `audit_logs` | Append-only SHA-256/HMAC hash chain | `prev_hash`, `entry_hash`, outcome CHECK |
| `system_settings` | general / security / backup / legal configuration | category CHECK |
| `backup_records` | Backup file registry with checksums | type + status CHECKs |

Relationships: `cases → courts/users`, `hearings/judgments → cases`, `appeals → cases + judgments`, `supreme_court_referrals → appeals? + cases`, `digital_archives → cases?`, `case_documents → cases? | digital_archives?`, `case_confidential_access → cases + users`.

Every seeded operational table carries `is_demo_data = TRUE`; the UI labels records/statistics **DEMO DATA / XOGTA TUSAALE** in the banner, KPI cards, and tables.

---

## 5. Roles & permission model (36 permissions)

Single source of truth: `shared/src/rbac.ts` (`ROLE_DEFINITIONS`), enforced **server-side on every route** via `requirePermission()`; the React UI only mirrors it for navigation/button visibility.

| Role | Focus | Judicial? | Clearance default |
|---|---|---|---|
| `system_admin` System Administrator | Accounts, settings, backups, audit verification, court registry | **No — can never record/approve judgments** | No |
| `chief_justice` Chief Justice / Court President | Everything judicial + confidential grants + Supreme referrals + settings view | Yes | Yes |
| `court_admin` Court Administrator | Administration, calendars, case registration | No | No |
| `judge` Judge | Hearings, judgments (record+approve), appeals, confidential grants for own cases | Yes | Yes |
| `court_clerk` Court Clerk / Registrar | Case intake, document filing, scheduling, minutes | No | No |
| `records_officer` Records Officer | Archives, digitization, integrity verification, reports export | No | No |

Notable separation-of-duties rules:

- `judgments:record` / `judgments:approve` exist **only** for `judge` and `chief_justice`. A second server-side `isJudicialOfficerRole` check guards both endpoints; a judicial declaration checkbox (independent authorship) is mandatory.
- `users:manage_clearance` exists only for `system_admin` and `chief_justice`; nobody can grant clearance to themselves.
- Only `system_admin` holds `settings:manage` and `backup:create`.
- Only `system_admin`/`chief_justice` hold `audit:verify_chain`.
- The **system never makes judicial decisions**: judgments start as `draft_pending_signature`, operative text is free text entered by the presiding judge, and no workflow auto-approves anything.

### Confidentiality model (default-deny)

`public_record` → visible with the page permission. `restricted` → metadata visible, sensitive fields redacted unless privileged. `confidential` → **completely hidden** (list exclusion + anticipated dashboard exclusion count) unless privileged. Privileged for a case = Chief Justice, **or** assigned Judge, **or** active explicit grant in `case_confidential_access`. A bare `confidential_clearance` flag and the System Administrator role do **not** unlock sealed cases. Archives mirror this with `public/restricted/confidential_archive`. Every denial is written to the audit log (`outcome=DENIED`).

---

## 6. Security architecture

- **Authentication**: scrypt password hashing (`crypto.scrypt`, per-user salt, `timingSafeEqual`); failed-login lockout (5 attempts → 15 min, DB-backed); per-IP login throttle; constant-work response for unknown usernames. Sessions are opaque random tokens; only HMAC-SHA256 hashes are stored (`user_sessions`), delivered as `HttpOnly; SameSite=Lax` cookies with server-side expiry/revocation (logout, suspension, password change revoke sessions).
- **Authorization**: deny-by-default RBAC on every endpoint + confidentiality guards (§5) + field-level rules (role/clearance changes, immutable referral origins, Supreme Court edit ban).
- **CSRF**: SameSite=Lax cookies plus an Origin/Host mismatch guard on state-changing requests.
- **Transport/headers**: `helmet` (CSP `default-src 'self'`, `object-src 'none'`, `frame-ancestors 'none'`), `x-powered-by` disabled, `Cache-Control: no-store` on downloads/reports, `nosniff` on file downloads.
- **Audit log**: append-only, serialized with a PostgreSQL advisory transaction lock; each entry stores `prev_hash → entry_hash = HMAC-SHA256(secret, canonical(sorted-key JSON))`. Canonical serialization is essential because PostgreSQL `JSONB` reorders keys — naive `JSON.stringify` verification would produce false mismatches (caught and fixed during testing). `POST /audit-logs/verify-chain` recomputes the full chain.
- **Documents**: private storage outside any static root, UUID filenames, `0600` files / `0700` dirs, extension allow-list (PDF/TXT/CSV/JSON/PNG/JPG/DOC/DOCX; executables/HTML/SVG blocked), 10 MB cap, SHA-256 recorded at upload and re-verifiable, downloads re-authorize against the linked case/archive and are audit-logged.
- **Backups**: on-demand `pg_dump` (custom format) when a client binary is present, otherwise a structured JSON snapshot of all operational tables **excluding password hashes**; SHA-256 checksum stored in `backup_records`; creation requires `backup:create` and is audited.
- **Input validation**: Zod schemas on all write endpoints; parameterized SQL everywhere (`pg`); generic error mapping (validation/conflict/integrity) without stack leakage.

---

## 7. Production hardening checklist (before any real deployment)

1. Set `DATABASE_URL` (owner, migrations only) and `RCMS_RUNTIME_DATABASE_URL` (least-privilege runtime role) to a managed PostgreSQL 16+ (TLS), terminate HTTPS in front (reverse proxy / load balancer), and enable HSTS at the proxy. Session cookies are `Secure` whenever `NODE_ENV=production`.
2. Rotate and inject real `RCMS_SESSION_SECRET` / `RCMS_AUDIT_SECRET` (≥32 random bytes, KMS/HSM-backed in a mature deployment); never reuse demo defaults. Consider Argon2id + pepper.
3. Install `postgresql-client` so backups use native `pg_dump`; schedule nightly backups off-host (object storage with versioning + immutability), test restores quarterly, encrypt at rest (AES-256 volume/KMS), define RPO/RTO drills.
4. Move document storage to encrypted object storage with signed, short-lived download URLs (or keep private-disk model behind the API as-is).
5. Replace the in-memory login throttle with Redis/rate-limit middleware if scaling beyond one instance; audit-chain advisory lock serializes writers — shard or accept single-writer throughput limits.
6. Add MFA for `system_admin`/`chief_justice`, SSO/OIDC integration with judiciary identity provider, IP allow-listing for admin surfaces, and centralized log shipping (the audit DB remains the system of record).
7. Legal review: Somali provisional constitution & judiciary statutes terminology, data-retention schedule approval, records classification sign-off by the Chief Justice, and a DPIA before ingesting any real records. **Do not seed DEMO accounts in production** — `seedDemoDataIfEmpty()` is a development convenience.
8. Accessibility (WCAG) and Somali terminology review by native speakers; load/perf testing; dependency scanning in CI (`npm audit` currently clean).

---

## 8. DEMO accounts (fictitious — development only)

Password for all: `Demo@RCMS2026!`

| Username | Role |
|---|---|
| `admin.demo` | System Administrator |
| `chiefjustice.demo` | Chief Justice / Court President |
| `courtadmin.demo` | Court Administrator |
| `judge.demo` | Judge (Sool Regional Court) |
| `judge.appeal.demo` | Judge (Court of Appeal) — extra seeded officer |
| `clerk.demo` | Court Clerk / Registrar |
| `records.demo` | Records Officer |

Seeded DEMO corpus: 7 courts, 12 cases (all categories/statuses/confidentiality tiers), 7 hearings, 6 judgments (one draft), 3 appeals, 1 Supreme Court external referral, 4 archive volumes, 4+ stored documents with real SHA-256 hashes, genesis audit entries.

## 9. Testing

```bash
npm test   # 32 integration checks: auth, lockout path, RBAC denials,
           # confidential-case hiding (clerk) vs access (judge),
           # judicial exclusivity, courtroom conflicts, appeal hierarchy,
           # Supreme-Court jurisdiction denials, document upload/verify/download,
           # reports, settings/backup authorization, audit-chain integrity, logout revocation
```

Manual exploratory scripts are documented in `README.md` § Testing.
