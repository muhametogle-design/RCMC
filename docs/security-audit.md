# RCMS production-readiness & security audit

Date: 2026-12-25 · Scope: whole repository at `5300b71` (PR #2 branch `arena/9601a3ea-rcmc`)
Method: full source review of auth/RBAC, routes, guards, migrations, storage, audit and client routing;
automated black-box + database-level tests against a real PostgreSQL 16.16 instance (`npm test`,
now **112 checks**). Browser automation is **not available** in this environment, so UI behaviour was
verified by type-check/build and by exercising every endpoint the UI calls — this is stated as a
limitation, not as browser E2E evidence.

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

## 5. Remaining production blockers (not fixed here)

1. **Read-scope policy for public/restricted records.** Court staff can *read* public/restricted case
   metadata across courts (sealed records are still denied). This is the current regional-oversight
   model; if court-level read isolation is the legal requirement, add a read-scope filter to lists,
   detail, documents, hearings, judgments and reports (high effort, policy decision needed).
2. **Database least privilege / true WORM audit.** The application connects as the schema owner, which
   could `ALTER TABLE … DISABLE TRIGGER`; the append-only trigger therefore stops application bugs and
   casual tampering but not a compromised owner. Production needs a least-privilege runtime role plus
   external/WORM export of audit entries.
3. **Backup & recovery.** On-demand snapshot/`pg_dump` works and is SHA-256 checksummed, but there is no
   automated schedule, no tested restore command in this environment, and the JSON fallback excludes
   password hashes. Restore runbook + offsite storage are required before production.
4. **Rollback strategy.** Migrations are forward-only (idempotent); there are no down-migrations. Safe
   rollback currently = restore from snapshot — which depends on blocker 3.
5. **MFA/SSO and credential lifecycle.** No MFA/OIDC, no password reset flow, no breach-list check;
   password policy is only 10 chars with letters+digits. Shared demo password must never exist in prod.
6. **Default secrets.** Session/audit secrets fall back to code defaults when env vars are unset; the
   cookie `Secure` flag requires `NODE_ENV=production` **and** `FORCE_SECURE_COOKIES=true`.
7. **Antivirus/content disarm.** Uploads are type-sniffed but not malware-scanned.
8. **Rate limiting.** Only login has an in-memory throttle (per instance); no global API rate limit.
   Multi-instance deployments need a shared limiter.
9. **Session lifetime.** Fixed 8-hour TTL, no idle timeout or re-authentication for sensitive actions.
10. **Browser E2E.** No automated browser suite (no browser runtime in this sandbox); add Playwright
    against a disposable database before release.
11. **Aggregate visibility.** Dashboard/report totals are region-wide for every role holding
    `reports:view`; confidential cases are excluded, but per-court totals are visible to all staff.
12. **Deployment trust proxy.** `trust proxy = 1` assumes a trusted reverse proxy; `X-Forwarded-For` is
    used for audit IPs (not for authorization).

---

## 6. How to reproduce

```bash
npm run build -w shared
PGDATA_DIR=/tmp/rcms-pg-audit EMBEDDED_PG_PORT=55460 npm test   # 112/112 checks
npx tsc -p server/tsconfig.json --noEmit
npx tsc -p client/tsconfig.json --noEmit
```

**Verdict:** the critical escalation and the high-risk isolation/race/audit-mutability defects found in
this audit are fixed and covered by regression tests. The application is **not** production-ready yet:
blockers 1–5 above (read-scope policy, DB least privilege/WORM audit, backup+restore, rollback strategy,
MFA/credential lifecycle) require product/operations decisions and infrastructure work outside this
branch.
