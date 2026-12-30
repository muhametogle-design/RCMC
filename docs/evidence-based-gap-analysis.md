# RCMC — Evidence-Based System Gap Analysis

**Repository:** `muhametogle-design/RCMC`
**Application name in source/evidence:** RCMS
**Branch analysed:** `arena/9601a3ea-rcmc`
**Commit analysed:** `93c6c43f1fe4b43f5e3c2051151cee6d6f83695d` (PR #2, *unmerged*, OPEN)
**Analysis date:** 2026-12-25
**Method:** source inspection of the 139-file snapshot of the specified commit + a live automated test run + review of committed evidence.
**Scope:** all four court levels, complete workflows, and the 16 required subsystems.

> **This document supersedes** `docs/complete-system-gap-analysis.md` (that earlier file was produced
> against the empty `main` scaffold and is INVALID — discard it). This analysis is based on the real,
> validated implementation on PR #2.

---

## 0. Headline verdict

The implementation is **substantial, well-architected, and security-hardened** — far beyond a scaffold.
A **live run of the integration suite passed 156/156 checks**. Committed evidence separately records
**8/8 browser E2E** (Chromium 138), **16/16 two-instance checks**, and **6/6 migration-recovery checks**.

The verified core covers case management, RBAC, court isolation, appeals, archives, audit, and reporting.
The remaining gaps are concentrated in these areas:

- **Missing domain modules:** Court fees/financials, notifications, parties/lawyers/witnesses registries.
- **Civil/criminal specifics:** only a `case_type` tag exists; no charge sheets, bail/remand, pleadings, or settlement workflows.
- **Supreme Court:** external referral tracking only; no internal Supreme Court case workflow is present.
- **Production ops:** MFA not enforced, no password reset, Docker staging stack not yet executed on a host.
- **Policy-gated:** jurisdiction thresholds, fee tariffs, Supreme Court scope, multi-region.

---

## 1. Verification evidence (implemented vs. actually tested)

| Evidence | Result | Source / provenance |
|---|---|---|
| Live integration suite (`npm test`) | **156/156 PASS** — run during this inspection on 2026-12-25 with embedded PostgreSQL 16.16 | `server/src/tests/integration.test.ts`; live run |
| Browser E2E (4 court levels + Chief Justice oversight) | **8/8 PASS** in committed evidence (Chromium 138.0.7204.0 / Playwright 1.66.1); not rerun in this inspection | `e2e/court-levels.spec.ts`; `docs/evidence/browser-e2e.txt` |
| Two-instance concurrency / session / audit / shutdown drill | **16/16 PASS** in committed evidence | `docs/evidence/multi-instance.json` |
| Migration-recovery drill | **6/6 PASS** in committed evidence (fresh-copy migrations, rollback, recovery, audit-chain verification) | `docs/evidence/migration-recovery.json` |
| Encrypted backup + restore drill (including document bytes) | PASS in committed **local parity** evidence; not a Docker/VPS test | `docs/evidence/staging-backup-restore.txt`; related integration coverage |
| Production-readiness security audit | 10/10 readiness items documented as done; operational items remain distinguished from code gaps | `docs/security-audit.md` §5 and §6 |
| Shared package build/type-check | PASS (built successfully) | `npm run build -w shared`; live run |

**Terminology:** *implemented* means the capability is present in source. *Tested* means an automated
test or recorded test run actually passed. Committed evidence is not represented as a new live run.

**Test coverage by area** (from `integration.test.ts` sections 1–19): auth/login/lockout, session
revocation, sealed-case denial (403 + list exclusion) *and* judge access, judicial exclusivity
(admin/clerk cannot judge), hearing conflict (409) + conflict lookup, appeal hierarchy (400) +
Supreme-Court-creation denial (403), Chief-Justice referrals, document upload/SHA-256/download +
confidential-download denial, registrar review accept/return, judicial assignment (court-scope 400,
duplicate 409), case closure (judicial-only 403, bilingual reason 400, duplicate 409, closed-case
immutability 409), case workspace timeline, judgment revision + approval scoping, appeal transfer
hierarchy + history, archive search filters + confidential filtering, dashboard task queues, reports,
settings/backup authorization, **audit-chain verification**, cross-court mutation + read isolation,
**privilege-escalation prevention**, **DB-level audit immutability**, least-privilege runtime role,
**signed audit export tamper detection**, concurrent case numbering, concurrent hearing
double-booking, malformed-JSON→400, CSRF `Sec-Fetch-Site`, CORS non-reflection, upload content
spoofing, executable rejection, migration idempotency, env gate, password policy, rate limiting,
idle-session expiry, **MFA enroll/activate/enforce**, **antivirus EICAR + fail-closed**, logout
revocation.

**No broken functionality was identified in the inspected and tested paths** — every executed test passed.
The gaps below are *missing*, *incomplete*, or *unverified* features, not observed regressions.

---

## 2. Classification of the 16 required areas

Legend: ✅ COMPLETE · 🟡 PARTIAL · ❌ NOT IMPLEMENTED · ⚖️ REQUIRES LEGAL/POLICY DECISION
"(T)" = verified by an automated test; "(C)" = verified by code inspection only.

| # | Requirement | Status | Implemented? | Tested? | Evidence |
|---|---|---|---|---|---|
| 1 | Four court-level workflows | 🟡 | District/Regional/Appeal complete; Supreme external-only | ✅ (T) for implemented scope | see §3 |
| 2 | Case lifecycle & jurisdiction rules | 🟡 | Lifecycle ✅; jurisdiction rules ❌ | ✅ (T) life; ❌ rules | `types.ts` `CaseStatus`; `courtScope.ts`; no jurisdiction engine |
| 3 | Civil & criminal case management | 🟡 | Typed record ✅; specifics ❌ | ✅ (T) generic | `types.ts` `CaseType`; no bail/charge/pleading modules |
| 4 | Parties, lawyers & witnesses | ❌ | Denormalized text only | ❌ | `plaintiff_or_claimant_demo` etc.; `lawyer`/`advocate`=0 refs |
| 5 | Hearings & courtroom scheduling | ✅ | Yes | ✅ (T) | `routes/hearings.ts`; concurrency test 200/409 |
| 6 | Judgments & judicial approvals | ✅ | Yes | ✅ (T) | `routes/judgments.ts`; revision/approval tests |
| 7 | Appeals & transfers | 🟡 | Appeals ✅; general transfer ❌ | ✅ (T) appeals | `routes/appeals.ts`; no `cases.ts` transfer route |
| 8 | Documents & digital archives | ✅ | Yes | ✅ (T) | `storage/documents.ts`, `routes/archives.ts`; AV/SHA tests |
| 9 | Court fees & financial records | ❌ | No | ❌ | `fee`/`payment`/`invoice` = 0 routes |
| 10 | Reports & statistics | ✅ | Yes | ✅ (T) | `routes/reports.ts`; dashboard tests |
| 11 | User admin & permissions | ✅ | Yes | ✅ (T) | `rbac.ts` (36 perms/6 roles), `courtScope.ts`; escalation tests |
| 12 | Notifications & internal communication | ❌ | No | ❌ | `notification`/`sms` = 0 refs |
| 13 | Somali & English translations | ✅ | Yes | ✅ (T/C) | `shared/src/i18n.ts`; Somali default; RTL N/A (Latin script) |
| 14 | Audit logs & security | ✅ | Yes | ✅ (T) | append-only + HMAC chain + triggers; immutability tests |
| 15 | System admin & configuration | ✅ | Yes | ✅ (T) | `routes/settings.ts`; env gate; court config |
| 16 | Deployment readiness / staging | 🟡 | Config present | 🟡 partial | `deploy/staging/*`; stack NOT executed on a host |

---

## 3. Four court levels — detailed assessment

Seeded hierarchy (`server/src/db/seed.ts`):
- **District Courts (×4):** DC-LC (Laas Caanood), DC-TL (Taleex), DC-XD (Xudun), DC-CY (Caynaba) — `district_court`, `controlled_by_regional_admin=true`.
- **Regional Court:** RC-SOOL — `regional_court`.
- **Court of Appeal:** CA-SOOL — `court_of_appeal`.
- **Supreme Court:** SC-NAT-EXT — `supreme_court_external`, `jurisdiction_scope=national_external`, **`controlled_by_regional_admin=false`** (read-only, referral tracking only).

| Level | Workflow status | Notes |
|---|---|---|
| District Court | ✅ COMPLETE (T) | Clerk-scoped intake, review, hearings, judgments, archives. e2e test 1. |
| Regional Court | ✅ COMPLETE (T) | Original + appellate intake; regional admin cross-court denial tested (e2e 2). |
| Court of Appeal | ✅ COMPLETE (T) | Appeal adjudication, upward transfer w/ retained history (e2e 3, integration §17g). |
| Supreme Court | 🟡 PARTIAL | **External referral tracking only** (`appeals/supreme-referrals`); cannot create SC cases or transfer appeals to SC (`appeals.ts` rejects with guidance to use referral workflow). e2e 4 confirms. Full internal Supreme Court workflow is **out of scope by design** → ⚖️ policy decision. |
| Chief Justice oversight | ✅ COMPLETE (T) | Region-wide read, judgment approval (incl. appellate tier), confidential grants, referrals, audit-chain verify. e2e 5–8. |

**Court isolation (verified):** `security/courtScope.ts` scopes judges/clerks/admins to their own court (plus assigned cases), while Chief Justice / System Administrator / Records Officer have explicit regional oversight read rules. Cross-court mutation and read attempts return 403 in the integration coverage (integration §18a). Sealed-case access is role-restricted: the tests allow Chief Justice oversight and deny System Administrator sealed access. ✅ strong for the tested policy.

---

## 4. Detailed gaps (missing / incomplete / unverified)

### 4.1 NOT IMPLEMENTED — core domain modules

| Gap | Impact | Evidence | Priority |
|---|---|---|---|
| **Court fees & financial records** | No fee schedule, payments, ledger, waivers, reconciliation. A functioning court normally requires this. | `grep -i fee\|payment\|invoice` → only prose in seed/test. No `fees`/`finance` route or table. | **P0** (if required for go-live) |
| **Notifications & internal communication** | No email/SMS/in-app alerts; users must poll. Workflows (hearing notices, judgment issued) have no push. | No notification subsystem or `/notifications` route was found; `email` matches are SMTP configuration/code references, not a notification feature. | **P0/P1** |
| **Party registry** | Parties are free-text demo strings (`plaintiff_or_claimant_demo`). No party entity, national-ID linkage, or conflict-of-interest checks. | `types.ts` `CourtCase` fields; no `parties` table. | **P0** |
| **Lawyer / advocate registry** | No bar-status, licence, firm, or representation-linkage model. | `lawyer`/`advocate` = 0 references. | **P1** |
| **Witness management** | Witnesses only appear as a hearing-attendance role string; no registry, subpoena, or statement linkage. | `witness` appears twice (attendance role only). | **P1** |

### 4.2 PARTIALLY IMPLEMENTED — present but shallow

| Area | What exists | What's missing | Priority |
|---|---|---|---|
| **Civil / criminal management** | `case_type` enum includes `civil`, `criminal`, `family`, `land_property`, `commercial`, `administrative`, `personal_status`. | No civil pleadings flow, no charge sheet / indictment, no bail or remand tracking, no prosecution-vs-defence role model, settlement only as a `closure_type`. `bail`/`charge_sheet`/`pleading`/`indictment` = 0. | **P1** |
| **Appeals vs. transfers** | Full appeal lifecycle + upward transfer with history. | **General inter-court case transfer (change of venue)** not implemented — only `appeals/:id/transfer` exists; no `cases/:id/transfer`. | **P1** |
| **Jurisdiction rules** | `courtLevelRank()` enforces appeal *tier ordering*. | No rule engine to *assign* a case to the correct court by monetary/subject-matter threshold; jurisdiction is manual. → ⚖️ policy. | **P1** (⚖️) |
| **Archives** | Volumes, search, integrity, scans, confidential filtering — all tested. | Object storage, re-scan of existing docs, quarantine store not present (operational). | **P2** |
| **Audit export** | Signed, verifiable JSON/NDJSON export (tamper-detected in tests). | No automated push to WORM/SIEM sink. | **P1** (ops) |
| **Supreme Court** | External referral tracking only. | Internal Supreme Court workflow absent by design. → ⚖️ policy. | **P1** (⚖️) |

### 4.3 UNVERIFIED (code present, not executed in validation)

| Item | Why unverified | Risk |
|---|---|---|
| **Docker staging stack on a host** | No Docker daemon in validation sandbox; only the app (not the container) was exercised (security-audit §5.9). | **High before VPS** — the actual deployed artifact is unverified end-to-end. **P0.** |
| **GitHub-hosted CI** | App token could not push `.github/workflows`; `docs/ci/browser-e2e.yml` awaits a maintainer. | Medium — relies on manual local runs. |
| **Multi-instance rate limiting** | Limiter is per-process (security-audit §6.2); two-instance drill covered sessions/audit/data but not shared rate-limit state. | Medium at scale. |
| **Firefox / WebKit E2E** | Only Chromium 138 executed. | Low. |
| **Native `pg_dump` restore path** | Only exercised when a `pg_dump` binary exists; embedded path uses JSON snapshot. | Low (snapshot restore tested). |

### 4.4 Broken functionality
No broken behavior was identified in the inspected and executed paths. This is not a proof that every
unexecuted deployment or browser scenario is correct; those remain listed as unverified above.

---

## 5. Database relationships & integrity (verified)

- **Physical schema:** the committed backup/restore output enumerates **21 tables**, including
  operational tables such as `user_sessions`, `schema_migrations`, and backup records. The shared
  TypeScript domain model is a separate entity inventory; do not confuse its count with physical tables.
- **Additive migrations:** `server/src/db/migrate.ts`, `migrate-security.ts`, `migrate-workflow.ts`,
  and `migrate-hardening.ts` contain FK `REFERENCES` throughout (cases↔courts, judgments↔cases,
  appeals↔cases/judgments/courts, hearings↔cases, documents↔cases/archives, audit_logs, etc.).
- **Numbering races fixed:** per-scope advisory locks + `MAX(suffix)` in transaction; verified by
  6 concurrent registrations → 6 unique numbers, plus unique-constraint backstop.
- **Audit immutability at DB layer:** `BEFORE UPDATE/DELETE/TRUNCATE` triggers raise `append-only`;
  runtime role `rcms_app_runtime` lacks audit DML/trigger privileges; owner path also blocked by trigger.
- **Least-privilege runtime role:** app never connects as owner; `RCMS_RUNTIME_DATABASE_URL` required in prod.

---

## 6. Cross-cutting observations

- **Duplicate functionality:** NONE detected — clean module boundaries (cases/documents/hearings/judgments/appeals/archives/reports/audit/settings).
- **Technical debt:** Low. Known items (documented, not defects): per-process rate limiting; no CI workflow pushed; MFA readiness not enforced; no password reset/breach-check; no automatic pre-migration backup.
- **Architectural strengths:** court hierarchy as data (`courtLevelRank`), RBAC + court-scoping as a first-class concern, audit-by-default with hash chain, i18n-first (Somali default), security hardening (CSRF/CORS/AV/content-sniffing/env-gate) with regression tests.

---

## 7. Legal / policy decisions required (⚖️)

1. **Supreme Court scope** — external referral tracking only, or build a real internal Supreme Court workflow?
2. **Jurisdictional thresholds** — monetary/subject-matter limits per tier (drives auto-assignment).
3. **Fee tariffs & waiver/indigency eligibility** — statutory amounts.
4. **Criminal procedure specifics** — bail, remand limits, charge-sheet format (align with Somali law).
5. **Data residency / VPS location** — where case data may be hosted.
6. **MFA enforcement mandate** — which roles must use MFA; SSO/OIDC needs.
7. **Public portal vs. staff-only** — currently staff-only by design; is a public case-tracking portal required?
8. **Single-region (Sool) vs. national multi-region** model.

---

## 8. Recommended completion sequence (before VPS / staging)

**Phase A — Verify the deployed artifact (P0, do first):**
1. Build & run the `deploy/staging` Docker stack on the target VPS; confirm Caddy HTTPS, ClamAV, runtime role.
2. Execute the 156-check suite + 8 E2E there; install `docs/ci/browser-e2e.yml` as GitHub Actions.
3. Run a real `pg_dump` → restore drill on the host.

**Phase B — Core legal-domain gaps (P0/P1):**
4. Party / Lawyer / Witness registries (+ conflict-of-interest check).
5. Civil & criminal specifics: charge sheets, bail/remand, pleadings, prosecution/defence roles, settlement workflow.
6. General inter-court case transfer (change of venue).
7. Court fees & financial ledger (+ waivers), if required for go-live.

**Phase C — Operations & security (P1):**
8. Notifications (email/SMS/in-app) for hearing & judgment events.
9. Enforce MFA for privileged roles; add password reset + breach-list check.
10. Automated scheduled + off-host backups; WORM/SIEM audit export; shared rate-limit store for multi-instance.

**Phase D — Policy-dependent (P1/P2, gated on §7):**
11. Supreme Court internal workflow decision.
12. Jurisdiction rule engine + configurable thresholds.
13. Multi-region support; statutory/annual returns; signed judgment PDFs; object storage.

---

## 9. Priority summary

| Priority | Items |
|---|---|
| **P0 (gate go-live)** | Execute Docker staging stack on VPS; Party/Lawyer/Witness registries; Court fees & financials (if mandated); Notifications (if mandated); MFA enforcement + password reset. |
| **P1** | Civil/criminal specifics; general case transfer; jurisdiction engine; Supreme Court scope decision; WORM/SIEM export; CI install; off-host backup automation; multi-instance rate limiter. |
| **P2** | Object storage & re-scan; signed judgment PDFs; statutory returns; multi-region; formal legal terminology review; Firefox/WebKit E2E. |

---

## 10. Conclusion

RCMS on `arena/9601a3ea-rcmc` / PR #2 is a **production-shaped, security-hardened, multi-court
judicial case-management system** with **156/156 tested integration checks and 8/8 browser E2E**.
Most requested subsystems (case lifecycle, hearings, judgments, appeals, archives, documents,
RBAC/court-isolation, audit, reporting, i18n, system admin) are **COMPLETE and VERIFIED**.

The remaining work is well-bounded and mostly in **four deferred domains** — (a) fees/financials,
(b) notifications, (c) parties/lawyers/witnesses registries, (d) civil/criminal procedural
specifics — plus **production-operations verification** (actually running the Docker stack on the
VPS) and a set of **policy decisions** (Supreme Court scope, jurisdiction thresholds, fee tariffs).
None of the identified gaps is an observed regression. The core application is suitable for further
validation, but production readiness remains conditional on completing Phase A and resolving the
policy decisions above.

*End of report. No code was modified; this analysis references the read-only extracted snapshot of commit `93c6c43`.*
