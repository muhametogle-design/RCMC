# RCMS — Final Release Validation

Date: 2026-12-25 · Branch: `arena/9601a3ea-rcmc` · Pull request: #2 (open, **not merged**)

> Historical note: this report records the release-validation run at commit `c48895f`
> (154 checks). Staging preparation later raised the suite to 156 checks; the newer evidence is
> `docs/evidence/staging-prep-integration-156.txt`. The results below are unchanged.
Scope: final validation of the production-hardening work that follows the security audit
(`docs/security-audit.md`). No deployment was performed.

This report distinguishes **executed** evidence from **not executed** work. Nothing in the
"executed" column is inferred from code review alone; raw outputs live in `docs/evidence/`.

## 1. Environment

| Component | Value |
| --- | --- |
| Application | RCMS server build from this branch, embedded PostgreSQL 16.16, DEMO seed |
| Database runtime role | `rcms_app_runtime` (verified via `/api/v1/health`) |
| Node.js | v22.22.3 |
| Chromium | 138.0.7204.0 (locally provisioned binary; Playwright 1.66.1 driver) |
| Browser host | Dedicated release-validation server on `127.0.0.1:3010`, fresh cluster `/tmp/rcms-e2e-final` |
| Isolation | Every validation used throwaway `PGDATA_DIR`/ports; no project data was modified |

The sandbox could not download Playwright's browser bundle (CDN blocked), so a Chromium 138
binary was provisioned locally (serverless Chromium build + locally compiled NSPR/NSS) and
Playwright was pointed at it with `E2E_CHROMIUM_PATH`. This is a real Chromium execution, not a
simulation; it is **not** GitHub-hosted CI execution (see §4).

## 2. Evidence index

| File | Produced by | Result |
| --- | --- | --- |
| `docs/evidence/integration-154.txt` | `PGDATA_DIR=/tmp/rcms-pg-release EMBEDDED_PG_PORT=55480 npm test` | **154/154** integration checks |
| `docs/evidence/browser-e2e.txt` | `E2E_BASE_URL=http://127.0.0.1:3010 E2E_CHROMIUM_PATH=/tmp/chromium npx playwright test --config e2e/playwright.config.ts` | **8/8** Chromium E2E tests |
| `docs/evidence/multi-instance.json` | `node scripts/validation/multi-instance.mjs` | **16/16** startup/shutdown/session/chain checks |
| `docs/evidence/migration-recovery.json` | `npx tsx scripts/validation/migration-recovery.mts` | **6/6** migration-recovery checks |

## 3. Item-by-item results

### 3.1 Execute the complete Playwright E2E suite using Chromium — **EXECUTED (8/8)**

Command and raw output: `docs/evidence/browser-e2e.txt`.

```
Running 8 tests using 1 worker
✓ district court clerk is scoped to the district court
✓ regional court administrator cannot read or review a district case
✓ court of appeal judge sees appellate work and cannot close a district case
✓ supreme court is external tracking only (cannot create supreme cases)
✓ chief justice has explicit regional read oversight across courts
✓ Chief Justice reads sealed cases and verifies the audit chain
✓ System Administrator has regional read but no access to sealed cases
✓ Records Officer has regional read and archive access but no judicial powers
8 passed (7.7s)
```

Screenshots/traces are produced on failure by the config; the successful run left no failures.
Not executed: Firefox/WebKit projects, GitHub-hosted CI (see §4).

### 3.2 Four court levels + Chief Justice oversight — **EXECUTED**

Covered by the five `court levels` tests plus the oversight test above, against the four DEMO
court levels (`district_court`, `regional_court`, `court_of_appeal`, `supreme_court_external`).
API-level equivalents are in the integration suite (section 18a2/18a3). The Supreme Court is
confirmed to be external-tracking-only: creating a case there is rejected (400/403).

### 3.3 System Administrator and Records Officer regional read policy — **EXECUTED**

Integration checks (in `integration-154.txt`):

```
PASS  System Administrator has region-wide case read access (policy)
PASS  Records Officer has region-wide case read access (policy)
PASS  Regional read oversight does NOT unlock sealed judicial cases (separation of duties)
PASS  Records Officer still cannot record judicial decisions (403)
```

Browser checks confirm the same behaviour for both roles, plus records-officer archive access
across courts and refusal of judgment recording. Approved policy implemented: region-wide read =
Chief Justice, System Administrator, Records Officer; sealed cases still require judicial
privilege; only judges/Chief Justice may mutate judicial records.

### 3.4 Encrypted backup with actual off-host copy and restoration — **EXECUTED**

Integration checks (`integration-154.txt`):

```
PASS  Backup is copied off-host with a matching SHA-256 and the local artefact can be removed
PASS  Restore from the off-host backup reproduces database rows AND document files
PASS  Encrypted backup restores into a fresh database (row counts match)
```

Procedure executed: create encrypted backup → copy to a separate backup directory with mode
0600 → compare SHA-256 of both copies → delete the local artefact → restore **from the off-host
artefact** into a throwaway database → verify all table row counts and document hashes → drop.
Limitation: "off-host" is a separate filesystem directory on the same host; a real remote/object
storage target is infrastructure outside this sandbox.

### 3.5 Document files included in disaster recovery — **EXECUTED**

The backup format is `rcms_full_snapshot_v3`: it embeds every document's stored name, size,
SHA-256 and **base64 bytes** inside the encrypted payload, in addition to database rows.
Restore writes the files to a fresh directory and verifies each hash.

Evidence from the migration-recovery drill (production-like copy):

```
PASS  Production-like encrypted backup captured — cases=12 docs=247
PASS  Recovery restores schema, rows and documents from the pre-change backup — cases=12 columns=19 docs=247
```

Integration checks also assert each embedded blob's SHA-256 matches its bytes and that the
off-host restore reproduces `restored_count == source_count` with zero document mismatches.

### 3.6 Startup, shutdown and recovery with the restricted runtime role — **EXECUTED (16/16)**

`multi-instance.json` (excerpt):

```
PASS  Instance A starts with the restricted runtime role — role=rcms_app_runtime, least_privilege=true, superuser=false, owns_tables=false
PASS  Instance B joins the same cluster with the same least-privilege role
PASS  Instance B shuts down gracefully (SIGTERM) — {"code":0,"signal":null}
PASS  Instance A remains healthy after B shuts down
PASS  Instance B restarts with the runtime role, the session survives and data is intact
PASS  Instance A recovers after a full stop (cluster restart, same data and runtime role)
```

Health endpoint exposes the runtime-role profile; integration also asserts the role cannot
`UPDATE audit_logs`, cannot disable triggers and is not the owner/superuser.

### 3.7 Concurrent sessions and multiple application instances — **EXECUTED**

Same evidence file:

```
PASS  Session created on A authenticates on B (shared session store)
PASS  Concurrent case registrations from two instances both succeed
PASS  Audit hash chain stays valid across concurrent instances — verified=8/8
PASS  Case created on A is readable on B
PASS  Signed audit export from instance B verifies
```

The two instances shared one PostgreSQL cluster and the same restricted role. Sessions are
database-backed, audit appends serialized with an advisory lock. Per-instance rate limiting is a
known limitation (documented below).

### 3.8 Audit integrity and external audit-export readiness — **EXECUTED (integrity/export), PARTIAL (WORM)**

Integration checks:

```
PASS  Audit export carries a valid HMAC signature and complete hash chain
PASS  Tampering with exported entries or the manifest is detected (payload, chain, signature)
PASS  NDJSON export streams one signed entry per line and is restricted to audit readers
PASS  Audit hash chain still verifies after blocked tampering
```

The export is SIEM-ready (NDJSON/JSON + manifest with chain head, payload SHA-256, HMAC
signature) and can be verified offline with `npx tsx scripts/verify-audit-export.ts`. An
`AUDIT_EXPORTED` audit event records each export. **Not implemented:** pushing the artefact to a
WORM/S3 destination or SIEM — that remains infrastructure work (`docs/audit-export.md`).

### 3.9 Migration recovery against a production-like database copy — **EXECUTED (6/6)**

`migration-recovery.json`:

```
PASS  Production-like encrypted backup captured — cases=12 docs=247
PASS  Current migrations apply cleanly to a fresh production-like copy — cases=12/12
PASS  Failed forward migration rolls back (no partial column, rows unchanged)
PASS  Destructive committed DDL is detected as broken state
PASS  Recovery restores schema, rows and documents from the pre-change backup
PASS  Recovered database still verifies the audit hash chain and retains credential hashes
```

Flow: encrypted backup of the live DEMO database → fresh database + current migrations + restore
(production-like copy) → failing migration inside a transaction (verified full rollback) →
destructive committed DDL (verified broken) → discard and restore the pre-change backup
(schema/rows/documents/hashes restored).

### 3.10 Final release report — this document

Reproduction commands are in §5. The evidence files are committed unchanged from the runs.

## 4. Not executed / limitations (explicit)

1. **GitHub-hosted CI did not run.** A ready workflow is provided at
   `docs/ci/browser-e2e.yml`, but the GitHub App token used in this session lacks the `workflows`
   permission, so adding `.github/workflows/*` is rejected by GitHub. The Playwright suite was
   executed on a dedicated Linux host against a freshly built release server with real Chromium
   138; it was **not** executed on GitHub Actions. To enable CI, a maintainer must add the file
   (or grant the app workflows permission) and push.
2. **"Off-host" is a separate local directory**, not a remote object store. Encryption, copy,
   checksum verification and restore-from-copy are all exercised; geographic/off-site replication
   remains an operations control.
3. **Audit export is not pushed to WORM/SIEM.** Signing, verification and tamper detection are
   implemented and tested; the external retention sink is not.
4. **Rate limiting is per process.** Sessions, audit and data are shared across instances and
   validated; a shared limiter store is still required for multi-instance deployments.
5. **Only Chromium was exercised** in the browser suite (Playwright projects for WebKit/Firefox
   were not installed/run).
6. **MFA remains readiness**, not a full programme (no recovery codes/SSO), unchanged from the
   previous phase.
7. **True production data** was not used anywhere: all validation used fictitious DEMO data with
   isolated clusters/databases.

## 5. Reproduction

```bash
# Build + static checks
npm run build
npx tsc -p server/tsconfig.json --noEmit
npx tsc -p client/tsconfig.json --noEmit
npx tsc -p e2e/tsconfig.json --noEmit

# Integration (154 checks, includes off-host restore + document DR + policy + audit export)
PGDATA_DIR=/tmp/rcms-pg-release EMBEDDED_PG_PORT=55480 npm test

# Multi-instance, concurrent sessions, startup/shutdown with runtime role
npm run build -w server
node scripts/validation/multi-instance.mjs

# Migration recovery against a restored production-like copy
PGDATA_DIR=/tmp/rcms-migration EMBEDDED_PG_PORT=55512 npx tsx scripts/validation/migration-recovery.mts

# Browser E2E (Chromium; install Playwright browsers or set E2E_CHROMIUM_PATH)
npm run start            # or node server/dist/index.js on :3000
E2E_BASE_URL=http://127.0.0.1:3000 npm run test:e2e

# Signed audit export verification
npx tsx scripts/verify-audit-export.ts <export.json>
```

**Conclusion:** all ten requested validation areas were exercised with reproducible evidence,
except GitHub-hosted CI execution (workflow provided but blocked by repository permission) and
the genuinely external infrastructure items (off-site storage destination, WORM/SIEM sink,
shared rate-limit store). No unexecuted test is reported as passed. The branch remains
unmerged and undeployed.
