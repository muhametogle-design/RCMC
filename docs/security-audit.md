# RCMS production-readiness & security audit

Date: 2026-12-25 · Scope: whole repository. First pass at `5300b71`; production-readiness follow-up
completed on `arena/9601a3ea-rcmc` on top of `4d2b384` (PR #2, unmerged).
Method: full source review of auth/RBAC, routes, guards, migrations, storage, audit and client routing;
automated black-box + database-level tests against a real PostgreSQL 16.16 instance (`npm test`,
now **143 checks**). Playwright browser specs for the four court levels are committed but **could not be
executed**: this sandbox blocks the Playwright browser download, so no browser E2E result is claimed.

Everything listed under "fixed" has a regression test in `server/src/tests/integration.test.ts`
(section 18 "Production-readiness security audit regressions").

---

## 1. Critical vulnerabilities (fixed)

### C1. Privilege escalation through user administration — FIXED
**Evidence:** `POST /users` only blocked minting `system_admin`. A `court_admin` (held `users:create`)
could create a **Chief Justice** or **Judge** account (with confidential clearance) in any court, then
sign in as it and approve judgments / read sealed cases. The same role could edit or suspend accounts
of other courts, including the Chief Justice (denial of service), and could move users between courts.

**Fix:** central matrix in `server/src/security/courtScope.ts`
(`canCreateUserWithRole`, `canModifyUser`, `canMoveUserToCourt`) applied in `routes/users.ts`:
- `system_admin` accounts: only an existing System Administrator.
- `chief_justice` / `judge` accounts: only System Administrator or Chief Justice.
- `court_admin`: only clerical/records/administrator accounts **inside their own court**; no court moves.
- `GET /users` and `/users/judicial-officers` are court-scoped for non-region-wide roles.

**Tests:** "Court administrator cannot mint a Chief Justice (403)", "…cannot mint a Judge", "…cannot
create accounts in another court", "Court administrator only enumerates accounts of their own court".

---

## 2. High-risk defects (fixed)

### H1. Cross-court mutation of judicial records — FIXED
Any clerk/judge/administrator could mutate case records of any court: registrar review, judicial
assignment, case edits, closure, hearing scheduling/minutes, judgment drafting/approval/revision,
document upload, appeal filing, archive creation and case-to-archive transfer.

**Fix:** `canMutateCase` / `canReviewInCourt` / `canAssignInCourt` / `canCloseCase` /
`canRegisterInCourt` (`security/courtScope.ts`) applied across `cases`, `documents`, `hearings`,
`judgments`, `appeals`, `archives` routes with explicit region-wide authority for the Chief Justice,
assigned-judge authority, and the records officer's archive role. Denials are audited.
Additional court checks: presiding judge must belong to the case court; archive volumes may only be
opened for your own court and `confidential_archive` only by Chief Justice/records officer.

**Tests:** 10 regression checks (clerk edit, judge closure, admin review/assignment, clerk registration,
foreign document upload, foreign judgment, archive volume creation, Chief Justice positive control…).

### H2. Audit log was mutable at the database level — FIXED
No UPDATE/DELETE route existed, but the DB permitted rewriting rows and recomputing the SHA-256 chain.

**Fix:** migration `003_security_hardening` adds `BEFORE UPDATE/DELETE/TRUNCATE` triggers that raise
`audit_logs is append-only`. Tests attempt both statements directly with the application pool and
confirm they fail, then confirm the hash chain still verifies.

### H3. Numbering races (cases, judgments, appeals, archives) — FIXED
Numbers were derived from `COUNT(*)` outside a transaction: concurrent submissions could produce
duplicate numbers (500 + unique violation) or reuse numbers after deletions.

**Fix:** per-scope PostgreSQL advisory lock + `MAX(suffix)` inside one transaction for case numbers
(per court), judgment numbers (per court), appeal numbers and archive codes (per year). Verified by six
simultaneous case registrations returning six unique numbers, plus the DB unique constraint backstop.

### H4. Hearing double-booking race — FIXED
`POST /hearings`, next-hearing creation and `PATCH /hearings/:id` reschedules checked conflicts without
serialization, so two simultaneous requests could both succeed for one courtroom/judge slot.

**Fix:** per-courtroom/date and per-judge/date advisory locks in a transaction, re-checking conflicts
inside the lock for create, reschedule and next-hearing. Tests fire two concurrent creations and two
concurrent reschedules at the same slot and require exactly one success + one 409.

---

## 3. Medium-risk defects (fixed)

| # | Finding | Fix | Regression test |
|---|---|---|---|
| M1 | CSRF guard ignored `Sec-Fetch-Site`; a proxy stripping `Origin` allowed cross-site writes | Reject `Sec-Fetch-Site: cross-site` in `csrfGuard` | "Cross-site state-changing request is rejected (403)" |
| M2 | CORS reflected **any** origin with credentials (`origin: true`) | Same-origin by default, explicit `CORS_ALLOWED_ORIGINS` allow-list, no reflection | "CORS does not reflect untrusted origins" |
| M3 | Malformed JSON / oversized bodies surfaced as generic 500 | Map `entity.parse.failed` → 400, `entity.too.large` → 413 | "Malformed JSON body returns 400 (not 500)" |
| M4 | Upload validation trusted the multipart MIME/extension only | Content sniffing for PDF/JPEG/PNG/TIFF/WebP/ZIP-OOXML/OLE + UTF-8 text check; rejection audited | "Script content spoofed as PDF is rejected (400)" |
| M5 | Download `Content-Disposition` built from the user-supplied filename (CRLF/quote exposure) | `sanitizeDownloadFilename` + RFC 5987 `filename*`, ASCII fallback | Covered by existing download tests |
| M6 | Cross-court user enumeration | Court-scoped `/users` and `/users/judicial-officers` | See C1 tests |
| M7 | Archive volumes could be opened for foreign/confidential scope | Court scope + confidential-archive role restriction | "…cannot open an archive volume for another court", "…confidential archive volume" |

---

## 4. Passed checks (reviewed + tested)

- **Authentication:** scrypt hashes, DB-backed HttpOnly `SameSite=Lax` sessions, 8-hour TTL, session
  revocation on logout, password change (other sessions), suspension, role/court/clearance change.
  Account lockout after 5 failures returns **423** (tested); suspended sessions are rejected (tested);
  wrong password returns 401; timing-equalised for unknown usernames.
- **RBAC:** 36-permission matrix across 6 roles enforced server-side on every route; admin/clerk/clerk
  cannot record or approve judgments (403 + audited); judicial exclusivity tests pass.
- **Confidentiality:** default-deny for sealed cases, restricted-field redaction, per-case grants,
  privilege limited to Chief Justice/assigned judge/grantee (clearance flag alone is insufficient);
  clerk denied sealed detail, list and document download (existing + audit tests).
- **Input validation:** Zod schemas on all mutating routes; UUID/date/time/enum validation; SQL reviewed
  — every value is parameterised; dynamic column fragments come from hard-coded call sites only.
- **Document security:** opaque UUID storage names, 0600 files in private 0700 directory, SHA-256 at
  write and on-demand verification, path-traversal refusal, extension+MIME+content allow-lists,
  10 MB limit, `nosniff`/`no-store` on download.
- **Audit trail:** append-only inserts with HMAC-SHA256 chain, serialized by advisory lock, verified
  through the API; denials, uploads, downloads, integrity checks and workflow transitions all recorded.
- **Judicial workflow:** review accept/return rules, closure immutability, judgment revision history,
  approval policy (Chief Justice for appellate tier, author/presiding rule), appeal hierarchy and
  transfer restrictions, Supreme Court external-referral limits — all covered by tests.
- **Migrations:** additive and idempotent; re-running `runMigrations()` twice is tested.
- **Transport/headers:** Helmet CSP (no inline scripts, no framing), `X-Powered-By` disabled,
  reference-integrity errors mapped to 400/409 instead of 500.
- **Frontend:** routes gated by permission **and** role (`/review`, `/assignments`, case workspace),
  nav mirrors the guards, 401/403 handled, no client-only mutations (every action calls the API).

---

## 5. Production-readiness follow-up — item-by-item evidence

Everything below is implemented on branch `arena/9601a3ea-rcmc` and covered by the 143-check suite
unless the row explicitly says otherwise.

| # | Requirement | Status | Implementation | Evidence / regression test | Residual limitation |
| --- | --- | --- | --- | --- | --- |
| 1 | Court-level read isolation (default deny, explicit regional oversight) | **Done** | `security/courtScope.ts`: `hasRegionWideReadAccess`, `canReadCaseRecord`. Enforced in `cases.ts` (list + `loadVisibleCase` → `CASE_READ_DENIED`), `documents.ts`, `hearings.ts`, `judgments.ts`, `appeals.ts`, `archives.ts`, and the report/dashboard seed `visibleCaseIds` (+ archive counts). Oversight exception is explicit: Chief Justice, System Administrator, Records Officer. | "Clerk cannot read another court's case detail (403)", "Clerk case list is limited to own court / assigned / authorized cases", "Chief Justice retains regional read oversight (200)", "Regional oversight can read a foreign-court case (200)", "Report totals are court-scoped…", "Dashboard totals are court-scoped…", "Hearing list cannot be widened beyond the caller's court", "Archive search is scoped to the caller's court (judge)" | Oversight is role-based, not a separately granted permission; a per-user "regional auditor" grant would be a policy refinement. |
| 2 | Restricted PostgreSQL runtime role; app must not connect as owner; must not disable audit triggers | **Done** | `db/runtimeRole.ts` creates `rcms_app_runtime` (NOSUPERUSER/NOCREATEDB/NOCREATEROLE/NOINHERIT) with DML-only grants, no audit UPDATE/DELETE/TRUNCATE/TRIGGER, default privileges for future tables. `db/postgres.ts` keeps an owner pool for migrations/seed/backups and swaps the app pool after startup (`activateRuntimeRole`). DDL runners use `getOwnerPool()`. | "Application connects with the restricted runtime role (not owner/superuser)", "Runtime role has no privilege to modify, truncate or detach audit triggers", "Runtime role cannot UPDATE audit_logs (privilege denied)", "Runtime role cannot disable audit triggers (not owner)", plus owner-path trigger checks | Owner URL remains in the process environment for migrations/backup; production requires `RCMS_RUNTIME_DATABASE_URL` and the startup gate rejects a missing runtime URL. |
| 3 | Automated encrypted backups, retention, documented DR | **Done** | `security/backupCrypto.ts` (AES-256-GCM, scrypt-derived key), `services/backupService.ts` (full-table snapshot incl. credential hashes, encrypted `pg_dump` when available, SHA-256 of ciphertext, retention), `routes/settings.ts` POST /settings/backups, `docs/disaster-recovery.md`. | "Backup artefact is AES-256-GCM encrypted at rest", "Tampered backup ciphertext fails authentication (GCM tag)", "Decrypted backup contains every application table", "Backup retention policy is applied after creation" | Scheduling is documented via host cron calling the API; no in-app scheduler. Off-host replication is an operations responsibility. |
| 4 | Actual database restoration test | **Done** | `runRestoreDrill` creates a throwaway database, applies migrations, decrypts and rehydrates every table in dependency order, compares row counts, drops the database. Also available as `npm run db:restore-drill`. | "Encrypted backup restores into a fresh database (row counts match)" (21 tables, 0 mismatches), "Restore drill targets an isolated throwaway database", "Restore drill leaves no throwaway database behind" | Drill restores a logical snapshot; native `pg_restore` path is only exercised when a `pg_dump` binary exists. |
| 5 | Migration recovery documentation + safe strategy | **Done** | `docs/migration-recovery.md` (forward-only policy, pre-migration backup checklist, failure matrix, verification), migrations parameterised to run on owner/fresh pools, idempotency guards retained. | "Migrations are idempotent and can be re-run safely", restore drill re-applies the same migration set to a fresh database | No automatic pre-migration backup or migration checksum verification yet (documented). |
| 6 | Production env validation, secure cookies, strong passwords, MFA readiness, no shared demo creds | **Done (MFA readiness only)** | `security/envValidation.ts` gate at startup (demo secrets, missing runtime URL, wildcard/missing CORS, DEMO mode, missing AV, trust proxy, >12 h sessions). Cookies always `Secure` in production. `security/crypto.ts` policy: 12+ chars, upper/lower/digit/symbol, common-password and username checks. Demo seed disabled unless `RCMS_ENABLE_DEMO_MODE=true`; production startup aborts if DEMO accounts exist (`assertNoDemoDataInProduction`). MFA: TOTP schema (`004_runtime_hardening`), encrypted secrets, enroll/activate endpoints, login enforcement. | "Production env gate rejects demo defaults, owner DB access, wildcard CORS, demo mode and missing AV", "Password policy blocks short, common and username-derived passwords", "MFA enrollment + activation works", "MFA-enabled account cannot sign in without a code and succeeds with a valid TOTP" | No MFA recovery codes, no SSO/OIDC, no self-service password reset or breach-list check; MFA is not yet enforced for specific roles. |
| 7 | Global API rate limiting + idle session expiry | **Done** | `middleware/rateLimit.ts` fixed-window limiter keyed by user/session/IP, `RateLimit-*` and `Retry-After` headers, mounted on `/api/v1` (health exempt, configurable via `RCMS_RATE_LIMIT_PER_MINUTE`). `requireAuth` enforces `SESSION_IDLE_MINUTES` using new `user_sessions.last_seen_at`, revokes idle sessions and throttles writes. | "Global rate limiter allows the budget then returns 429 with Retry-After", "Idle session expires and is revoked server-side (SESSION_IDLE_EXPIRED)" | Limiter state is per process; multi-instance deployments need a shared store (documented in the module). |
| 8 | Antivirus scanning for uploads | **Done** | `security/antivirus.ts`: built-in EICAR signature check + pluggable external engine (`RCMS_AV_SCANNER`, timeout, private temp file), **fails closed** on scanner error/timeout/non-zero exit; rejection audited as `DOCUMENT_UPLOAD_REJECTED`; production startup requires an engine. | "Built-in antivirus check rejects the EICAR test file (400 VIRUS_DETECTED)", "External antivirus engine is enforced and fails closed on scanner error" | No quarantine store/AV rescan of existing documents; engine choice and signature updates are operational. |
| 9 | Playwright E2E across four court levels | **Authored, not executed** | `e2e/playwright.config.ts`, `e2e/helpers.ts`, `e2e/court-levels.spec.ts`: district clerk scope, regional administrator cross-court denial, appeal judge scope/closure denial, Supreme Court external-only creation denial, Chief Justice regional oversight. Type-checked with `e2e/tsconfig.json`. | `npx tsc -p e2e/tsconfig.json --noEmit` passes; `npm run test:e2e` is the run command | **No browser runtime in this sandbox** — `npx playwright install chromium` fails to download, so the specs have never run here. They are not counted as passing evidence. |
| 10 | Update this document with evidence | **Done** | This section + revised limitation list below. | — | — |

### Additional hardening landed with the follow-up

* `004_runtime_hardening` migration: `user_sessions.last_seen_at`, `users.mfa_*`, `password_changed_at`, index.
* Configurable `RCMS_TRUST_PROXY` replaces the hard-coded hop count; production startup requires it.
* Startup logs the antivirus status so operators can see whether uploads are genuinely scanned.

---

## 6. Remaining limitations (honest scope after the follow-up)

1. **Browser E2E unexecuted.** Playwright specs exist and type-check, but no browser runtime is
   available here; a CI runner with `npx playwright install --with-deps chromium` must execute them.
2. **Rate limiting is per instance.** A shared store (Redis or PostgreSQL advisory counters) is
   required behind the same interface for multi-instance deployments.
3. **Audit WORM export.** The runtime role can no longer tamper with `audit_logs`, but durable
   tamper-evidence still needs external/WORM export of the hash chain (SIEM/object lock).
4. **Backup operations.** Encryption, retention and restore are tested; scheduling and off-host
   replication are documented cron/ops steps, not in-app automation. Existing documents are not
   covered by the database backup — they need the same off-host copy discipline (hash-verified).
5. **MFA is readiness, not a finished programme.** No recovery codes, no role-based enforcement, no
   SSO/OIDC; password reset and breach-list checks are also absent.
6. **Migration controls.** No automatic pre-migration backup, no checksum verification of historical
   migrations; discipline is manual (documented in `docs/migration-recovery.md`).
7. **Read-scope policy specifics.** Oversight roles are hard-coded (Chief Justice, System
   Administrator, Records Officer). A configurable regional-auditor grant is a policy decision for
   the judiciary, not a code gap.
8. **Trusted proxy configuration.** `RCMS_TRUST_PROXY` must match the real ingress; a wrong value
   weakens rate-limit keys and audit IPs (never authorization).

---

## 7. How to reproduce

```bash
npm run build -w shared
PGDATA_DIR=/tmp/rcms-pg-final EMBEDDED_PG_PORT=55490 npm test   # 143/143 checks
npx tsc -p server/tsconfig.json --noEmit
npx tsc -p client/tsconfig.json --noEmit
npx tsc -p e2e/tsconfig.json --noEmit
npm run build
# Browser E2E (requires a host where Playwright can download Chromium):
# npm run start & npx playwright install chromium && npm run test:e2e
```

**Verdict:** the ten requested production-readiness items are implemented and the nine
non-browser items are covered by automated evidence (143/143 integration checks, restore drill,
least-privilege role, encrypted backups, rate limiting, idle sessions, MFA enforcement, antivirus,
read isolation). Browser E2E remains unexecuted in this environment, and the operational
limitations above (multi-instance rate limiting, WORM audit export, off-host backup/documents,
MFA programme completion) still stand. This branch is **not merged and not deployed**.
