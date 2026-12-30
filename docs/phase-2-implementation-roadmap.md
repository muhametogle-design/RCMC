# RCMS — Phase 2 Implementation Roadmap

**Planning document only — no implementation authorized by this document**

| Field | Value |
|---|---|
| Repository | `muhametogle-design/RCMC` |
| Application name used in source/evidence | RCMS |
| Baseline branch | `arena/9601a3ea-rcmc` |
| Baseline commit | `93c6c43f1fe4b43f5e3c2051151cee6d6f83695d` |
| Pull request | #2 |
| Roadmap date | 2026-12-25 |
| Related gap analysis | `docs/evidence-based-gap-analysis.md` |
| Scope | Roadmap and design planning across District, Regional, Court of Appeal, and Supreme Court workflows |

> **Strict planning constraints:** this document does not modify application code, create migrations,
> change tests or configuration, merge PRs, change branches, deploy anything, or purchase/configure
> infrastructure. All proposed tables, endpoints, permissions, and file touchpoints below are future
> recommendations, not changes already made.

## Evidence notation

- **V — Verified:** directly inspected in the specified commit, or supported by the cited committed
  test evidence. Runtime exploitability is not implied unless a test actually passed.
- **R — Recommendation:** a proposed design or sequence for approval; it is not implemented.
- **A — Assumption / unresolved input:** must not be treated as a requirement until approved.
- **D — Decision required:** a technical, legal, judicial, financial, privacy, or administrative
  decision. Unknown legal values are deliberately left **UNKNOWN**.

The source snapshot was inspected read-only at the exact commit above. The integration result cited
below was run during the preceding gap analysis; the browser, multi-instance, and migration-recovery
results are committed evidence reviewed for this roadmap and were **not rerun** for this planning pass.

---

## 1. Executive summary

RCMS already contains a substantial Express/PostgreSQL/React implementation with six roles, 36
permissions, court-scoped authorization, confidentiality controls, case review and assignment,
hearings, judgments, appeals, archives, reports, audit logging, MFA readiness, and encrypted backup
support. The verified core must be preserved.

It is **not yet a complete internal four-court-level system**:

1. The Supreme Court record is explicitly `supreme_court_external` / `external_tracking_only`.
   Case creation and appeal transfer to that external record are rejected. There is no internal
   Supreme Court case, hearing, judgment, or staff workflow. **[V]**
2. Fees, payments, financial ledgers, notifications, and normalized party/lawyer/witness registries
   are absent. **[V]**
3. Civil and criminal records have a `case_type` value, but not approved procedural state machines
   for pleadings, charge sheets, bail, remand, or related roles. **[V]**
4. Appeal transfers exist, but there is no controlled general case-transfer workflow or history.
   Jurisdiction is mostly manual; only appellate tier ordering is rule-based. **[V]**
5. The staging stack is prepared but has not been executed as a Docker deployment. Several backup,
   data-classification, and transaction boundaries need closure before new modules are added. **[V/R]**

**Recommended sequence:** P0 decision closure → P1 release safety → P2 security/operations
foundations → P3 registries → P4 notifications → P5 finance → P6 procedures → P7 jurisdiction and
general transfers → P8 internal Supreme Court (if approved) → P9 integrated UAT/deployment.

No Somali statute, jurisdiction limit, fee amount, currency, procedural deadline, bail rule, remand
limit, or Supreme Court jurisdiction is assumed. Those items remain approval gates.

---

## 2. Current implementation baseline

### 2.1 Verified architecture and schema

| Area | Verified baseline at commit `93c6c43` |
|---|---|
| Application | Node.js 22, TypeScript, Express 4, `pg`, React 18, Vite, Tailwind; npm workspaces `shared`, `server`, `client` |
| Database | PostgreSQL; integration evidence uses embedded PostgreSQL 16.16; staging Compose names PostgreSQL 16.4; production target is a managed PostgreSQL 16 with TLS **[V/R]** |
| Roles | `system_admin`, `chief_justice`, `court_admin`, `judge`, `court_clerk`, `records_officer` |
| Authorization | 36 permissions in `shared/src/rbac.ts`; server-side `requirePermission`, court scope in `security/courtScope.ts`, confidentiality in `security/guards.ts` |
| Physical schema | 21 tables across migrations `001_initial_rcms_sool_schema`, `002_workflow_modules`, `003_security_hardening`, and `004_runtime_hardening` |
| Core tables | `courts`, `users`, `user_sessions`, `cases`, `case_confidential_access`, `case_documents`, `hearings`, `judgments`, `appeals`, `supreme_court_referrals`, `digital_archives`, `audit_logs`, `system_settings`, `backup_records` |
| Workflow tables | `case_reviews`, `case_assignments`, `case_closures`, `appeal_transfers`, `judgment_revisions`, `case_workflow_events` |
| Operational tables | `schema_migrations`, `user_sessions`, `backup_records`; the physical count must not be confused with the shared TypeScript entity inventory |
| Frontend | React protected routes in `client/src/App.tsx`; typed API client in `client/src/lib/api.ts`; Somali-default/English i18n |

### 2.2 Verified court model

| Court level | Current seeded/reference behavior | Important constraint |
|---|---|---|
| District Court | Four demo/reference district courts: DC-LC, DC-TL, DC-XD, DC-CY | Clerk/administrator/judge scope is court-specific; existing review, hearing, judgment, closure, and archive flows are present |
| Regional Court | RC-SOOL | Regional administration and judicial workflows exist; regional administrator cross-court access is denied by policy |
| Court of Appeal | CA-SOOL | Appeal filing/adjudication and upward appeal transfers exist; appellate judgments have additional approval policy |
| Supreme Court | SC-NAT-EXT, `supreme_court_external`, `jurisdiction_scope=national_external`, `controlled_by_regional_admin=false`, `status=external_tracking_only` | External referral tracking only. It is **not** an internal Supreme Court workflow and must remain distinct from any future internal court |

The database `courts` CHECK constraint currently permits only the four existing level values and
requires the external Supreme row to remain national/external/uncontrolled by the regional
administrator. Any internal Supreme Court therefore requires an explicit, additive design rather
than silently repurposing SC-NAT-EXT. **[V/R/D]**

### 2.3 Verified existing workflows to preserve

- Registration with per-court case-number allocation and registrar review (`registered → active` or
  returned for correction).
- Judicial assignment/reassignment history and eligible-judge checks.
- Hearing scheduling, courtroom/judge conflict checks, outcomes, attendance, adjournment, and next
  hearing.
- Judicial judgment recording, approval, revision history, and judicial-only separation.
- Appeal filing, appellate adjudication, upward appeal-transfer history, and external Supreme Court
  referral tracking.
- Judicial case closure, closed-case restrictions, documents with antivirus/SHA-256 controls,
  archives, reports, dashboards, settings, backups, audit hash chain, and signed audit export.
- TOTP enrollment/activation and enforcement for accounts that have MFA enabled; this is readiness,
  not a complete MFA programme.

### 2.4 Test and validation evidence

| Evidence | Status and provenance |
|---|---|
| Integration suite | **156/156 passed** in the live run recorded in the gap analysis, using real embedded PostgreSQL 16.16 |
| Browser E2E | **8/8 passed** in `docs/evidence/browser-e2e.txt` (Chromium 138 / Playwright 1.66.1); committed evidence, not rerun here |
| Two-instance validation | **16/16 passed** in `docs/evidence/multi-instance.json`; committed evidence |
| Migration recovery | **6/6 passed** in `docs/evidence/migration-recovery.json`; committed evidence |
| Backup/restore | Encrypted backup, separate off-host directory copy, document bytes, and restore are covered by integration/committed evidence; true remote object storage and every backup format still require deployment verification |
| Staging deployment | **Prepared, not executed** as a Docker/Compose deployment; see `docs/staging-deployment.md` and `docs/staging-risks.md` |

### 2.5 Additional source-inspection release-safety findings

These are **source-verified implementation constraints**, not newly claimed runtime failures. They
were not re-tested during this roadmap pass and must be confirmed with focused regression tests in
P1/P2 before dependent work.

| ID | Verified source observation | Why it matters / recommended response |
|---|---|---|
| S1 | Several API write paths hard-code `is_demo_data=TRUE` (including users, cases, documents, hearings, judgments, appeals, archives, and workflow-event writes). Dashboard/report paths also hard-code `is_demo_data: true`, and CSV output always carries DEMO labels. `assertNoDemoDataInProduction` checks demo **users**, not every record type. | Real staging/production records could be mislabeled and the production gate would not detect all demo records. **R:** derive server-side data classification from environment and inherit it for child records; make reports/banners data-aware; audit existing rows separately—never bulk-flip historical flags without review. |
| S2 | `PATCH /cases/:id` in `server/src/routes/cases.ts` accepts `court_id` and `status` after a mutation check based on the old case. The inspected block has no explicit target-court or allowed-transition validation. | This must not remain the mechanism for court moves or procedural transitions. **R:** add focused security tests, remove direct court/status mutation from the generic patch, and use dedicated authorized workflows. Exploitability is not asserted without a test. |
| S3 | Supreme referral numbering in `server/src/routes/appeals.ts` uses `COUNT(*)` without the advisory-lock pattern used for cases, judgments, and appeals. | Concurrent referral creation could produce duplicate numbers. **R:** test concurrency and serialize allocation with a database-backed constraint/lock before adding internal Supreme workflows. |
| S4 | Appeal transfer history insertion and the appeal court update are separate queries without an enclosing transaction in the inspected route. | A failure or concurrent transfer could leave history and current court inconsistent. **R:** make the operation atomic with row locking and a concurrent-transfer test. |
| S5 | Backup paths are not uniform: API backup creation can choose native `pg_dump`, while the scheduled CLI always writes a JSON snapshot; the scheduled CLI does not insert `backup_records`; the bundled restore service expects the JSON envelope and includes document bytes only in that envelope. | Native `pg_dump` may omit filesystem documents, scheduled artifacts may be absent from the registry, and restore support may differ by format. **R:** create one format-aware backup/restore contract covering DB rows, document bytes, checksums, registry records, and off-site copy before adding more tables. |
| S6 | Backup restore ordering has an explicit base list and appends remaining tables alphabetically; new FK-heavy modules would need dependency-aware ordering. Snapshot table reads also need a consistency strategy under concurrent writes. | New modules could restore incorrectly or produce an inconsistent backup. **R:** use explicit dependency ordering/topological sorting and a consistent database export/transaction strategy, with concurrent backup tests. |
| S7 | `getRequestIp` reads raw `x-forwarded-for`; the application also has configurable `RCMS_TRUST_PROXY`. | Audit/login IP attribution and throttling can be affected by ingress configuration. **R:** verify the real proxy chain and derive IPs consistently through the trusted Express/proxy path; test spoofed headers. |

---

## 3. Gap-by-gap analysis and target outcome

| Gap | Current verified state | Target outcome (recommendation, subject to decisions) | Primary phases |
|---|---|---|---|
| **1. Internal Supreme Court workflow** | External referral tracking only; external case/transfer creation is blocked; no internal court level or national authority model | If approved, add a separate internal national Supreme Court scope with intake/appeal, staff authorization, hearings, judgments, closure, archives, and reporting. Keep external referral tracking as a separate read-only workflow | P0, P7, P8, P9 |
| **2. Court fees, payments, financial records** | No fee/payment/invoice routes or financial tables | Versioned fee schedules, assessments, partial/multiple payments, receipts, waivers, refunds, append-only ledger, reconciliation, and scoped reports. Amounts/currency/authority are UNKNOWN | P0, P3, P4, P5, P9 |
| **3. Notifications and internal alerts** | No notification subsystem; email fields/SMTP references are not an alert module | Transactional outbox, bilingual templates, in-app notifications, optional email/SMS delivery, retries/dead-letter handling, and account recovery. Provider/recipient/content rules are decisions | P0, P2, P4, all event phases |
| **4. Party, lawyer/advocate, witness registries** | Party names are denormalized text; hearing attendance is JSON; no normalized registry | Parties, case-party links, legal representatives, representations, witnesses, hearing links, legacy backfill/review, duplicate handling, and PII/confidentiality controls | P0, P3, P6, P9 |
| **5. Civil and criminal procedural workflows** | `case_type` exists; generic hearings/judgments/documents exist; no approved pleading/charge/bail/remand model | Versioned approved workflows, procedural state/events, linked documents/parties, judicial-only orders, and appellate/remand handling. Legal content is UNKNOWN | P0, P3, P4, P6, P8 |
| **6. General inter-court transfers** | Appeal transfers exist; no controlled general case-transfer entity/history; generic case PATCH is not a substitute | Transfer request/approval/completion state machine, from/to history, reason/authorization, document and case-number continuity, and explicit effects on hearings/judgments/appeals | P1, P6, P7, P8 |
| **7. Configurable jurisdiction rules and thresholds** | `courtLevelRank` supports appeal ordering; no threshold/rule registry | Versioned rules by approved case type, subject matter, amount/currency, territory, and court level; dry-run evaluation, manual override, and no silent default when rules are unknown | P0, P5, P6, P7, P8 |
| **8. Remaining security, backup, operational requirements** | Strong tested baseline plus documented limitations and S1–S7 above | Close data-mode/transaction/backup inconsistencies; complete identity recovery/MFA policy; shared rate limiting if scaled; WORM/SIEM export; monitoring, remote immutable backups, restore drills, and key management | P1, P2, P4, P9 |
| **9. Deployment readiness** | Docker/Caddy/ClamAV/backup configuration prepared; not executed on a host; Chromium only in committed E2E | Build and verify exact images, TLS/network isolation, secrets, managed production DB, CI, all-browser E2E, UAT, rollback, measured recovery, and signed go/no-go | P2, P9 |

---

## 4. Prioritized implementation phases

All schema names and endpoints in this section are **proposed designs (R/D)** unless explicitly
marked verified. They are not DDL or API changes made by this roadmap.

### Phase 0 — Requirements, decision closure, and design contracts

**Priority/gate:** Mandatory before legal-content implementation; infrastructure discovery may proceed
only with fictitious data.

- **Objectives and expected outcome:** Produce an approved requirement catalogue, decision log,
  role/permission matrix, workflow/state diagrams, data-classification policy, and test acceptance
  catalogue. Every legal value is either supplied by an authorized owner or remains explicitly
  blocked—never guessed.
- **Modules and database changes:** No production schema change. Design catalogs for registries,
  notifications, finance, procedures, jurisdiction, transfers, and national Supreme scope. Define
  which existing tables are reused and which new tables are needed.
- **Backend and frontend changes:** No runtime change in this phase. Produce API contract drafts,
  Somali/English UX wireframes, and role-by-court action matrices for later implementation.
- **API endpoints and permissions:** No new runtime endpoints. Draft proposed permission names and
  role mappings for review; preserve the existing 36-permission matrix until a reviewed change is
  approved.
- **Dependencies:** Gates P1 and all P3–P8 legal-content work. Technical discovery in P2 may use
  synthetic data only.
- **Security and audit requirements:** Complete a threat model and data-protection impact assessment;
  define confidentiality, retention, legal hold, audit-detail redaction, and real-data accreditation
  requirements before real records are introduced.
- **Automated tests and acceptance criteria:** Every requirement has an owner, an approved source or
  `UNKNOWN` status, positive/negative API scenarios, four-court coverage, and a test evidence owner.
  Acceptance requires no unresolved placeholder in an activated production rule.
- **Risks and unresolved decisions:** All D-items in §10. In particular, internal Supreme scope,
  jurisdiction thresholds, fees, civil/criminal procedure, transfer authority, and real-data use.

### Phase 1 — Release safety, data classification, and transaction foundations

**Priority:** P0; complete before new domain migrations.

- **Objectives and expected outcome:** Preserve the tested core while closing S1–S4 and establishing
  safe status/transfer/numbering behavior. New modules will sit on a predictable authorization and
  transaction foundation.
- **Modules and database changes:** Reuse `case_workflow_events`; do not duplicate history. Add only
  reviewed constraints/indexes needed for safe transitions or numbering. Correct server-side
  `is_demo_data` creation and reporting behavior. No legal-domain tables are introduced here.
- **Backend and frontend changes:** Future touchpoints include `server/src/routes/cases.ts`,
  `server/src/routes/appeals.ts`, `server/src/services/caseWorkflow.ts`, `server/src/routes/reports.ts`,
  `server/src/db/seed.ts`, and the case UI/API client. Remove direct generic court/status editing in
  favor of dedicated workflows; make DEMO labels data-aware.
- **API endpoints and permissions:** Harden existing `PATCH /cases/:id`, referral creation, and appeal
  transfer behavior. Reuse existing permissions; no privilege expansion. Any new transition endpoint
  must be separately specified and approved.
- **Dependencies:** P0 technical design and a recorded baseline of the existing 156 integration checks
  and 8 browser scenarios.
- **Security and audit requirements:** Target-court authorization, allowed state transitions,
  confidentiality on every response, atomic domain/history updates, unique numbering, no demo records
  in production, and valid audit chain after every operation.
- **Automated tests and acceptance criteria:** Existing regression suite remains green; add tests for
  generic court/status patch denial, invalid transitions, production data flags, concurrent referral
  numbering, concurrent appeal transfers, rollback on failure, and sealed/cross-court cases. Migration
  idempotency and restore drills must pass.
- **Risks:** Existing UI call sites may rely on generic fields; inventory them before changing the
  contract. Historical DEMO flags require individual review, not a blanket update. S1–S4 still need
  runtime confirmation.

### Phase 2 — Security, backup, and operational foundations

**Priority:** P0; can proceed in parallel with early design work after P1.

- **Objectives and expected outcome:** Establish a production-shaped, verifiable staging baseline and
  consistent operational controls before sensitive domain modules are added.
- **Modules and database changes:** Proposed additive operational fields/tables include scheduled or
  system backup actor/source metadata in `backup_records`, audit-export delivery records, and any
  required shared-limiter storage. Final design depends on T2/T4. Update backup restore ordering for
  future FK dependencies.
- **Backend and frontend changes:** Future touchpoints include `server/src/services/backupService.ts`,
  `server/src/cli-backup.ts`, `server/src/cli-restore.ts`, `server/src/routes/settings.ts`,
  `server/src/security/audit.ts`, `server/src/middleware/rateLimit.ts`, and `deploy/staging/*`.
  Settings UI may show operational/backup status; no judicial functionality is changed.
- **API endpoints and permissions:** Preserve `POST /settings/backups` under `backup:create` and
  `GET /settings/backups` under `settings:view` while moving owner-only maintenance work behind an
  isolated maintenance worker/CLI. Proposed read-only operations/health detail is limited to
  authorized system administrators. A shared rate limiter is transparent to API clients.
- **Dependencies:** P0 decisions on host/data residency, object storage, SIEM/WORM, secrets manager,
  backup format, and shared-limiter technology; P1 safe data and transaction behavior.
- **Security and audit requirements:** Least-privilege runtime role, owner credentials isolated from
  request paths, trusted-proxy/IP verification, fail-closed antivirus, secure key custody/rotation,
  append-only audit, remote backup encryption/immutability, and no secrets or case content in logs.
- **Automated tests and acceptance criteria:** Build/start the exact Compose stack; verify Caddy
  HTTPS/HSTS, only intended ports, runtime role, DEMO refusal, CORS/cookies, ClamAV, staging verifier,
  scheduled backup registration, remote checksum, every supported backup/restore format including
  documents, audit-chain verification, shared limiting across two instances if used, and spoofed
  forwarding-header tests.
- **Risks:** Infrastructure is not purchased or configured by this roadmap. RPO/RTO, provider choices,
  and real-data accreditation remain decisions. Existing “off-host” evidence is a separate local
  directory, not proof of geographic off-site replication.

### Phase 3 — Party, lawyer/advocate, and witness registries

**Priority:** P0/P1; foundational for procedures, finance, notifications, and transfers.

- **Objectives and expected outcome:** Replace reliance on free-text party names with normalized,
  reviewable registries while preserving legacy text and all existing case/appeal/archive records.
- **Modules and database changes (R/D):** Candidate tables: `parties`, `case_parties`,
  `legal_representatives`, `case_representations`, `witnesses`, and hearing/witness links. Use
  approved party-role catalogs rather than hard-coded legal roles. Backfill legacy text as
  `legacy_unverified` with source references and a review queue; never auto-merge identities.
- **Backend and frontend changes:** Add registry services/routes within the existing monorepo, extend
  shared types/RBAC/i18n, and add `/parties`, `/lawyers`, `/witnesses` plus the existing case-workspace
  Parties tab and hearing links. Keep Somali default and English labels.
- **API endpoints and permissions (R/D):** Proposed `GET/POST /parties`, `GET/PATCH /parties/:id`,
  case-party link operations, lawyer/representation management, and witness/hearing-link operations.
  Proposed permissions include `parties:view/create/update`, `representations:manage`, and
  `witnesses:view/manage`; final role mapping requires approval. External lawyer/prosecution/defence
  accounts are not created implicitly.
- **Dependencies:** P0 identity/privacy/party-role decisions; P1 data-mode and authorization safety;
  P6/P7 consume these registries.
- **Security and audit requirements:** Court scope and case confidentiality must apply to registry
  search, detail, links, reports, exports, and notifications. Protect identifiers/contact data,
  encrypt sensitive fields/backups, keep raw PII out of audit details, and audit merges/status changes.
- **Automated tests and acceptance criteria:** CRUD/link tests, idempotent legacy backfill, duplicate
  detection, representation dates/status, witness hearing links, wrong-court/sealed denial, RBAC
  negatives, PII log inspection, and backup/restore. Legacy text remains available and reviewable.
- **Risks and decisions:** Identifier requirements, lawyer licensing/verification, witness protection,
  party roles, external accounts, retention, and merge authority are UNKNOWN until approved.

### Phase 4 — Notifications, internal alerts, and account recovery

**Priority:** P1; build the reusable event/outbox foundation before finance/procedure hooks.

- **Objectives and expected outcome:** Deliver authorized, bilingual alerts without leaking sealed
  case data, with reliable retry behavior and secure password/MFA recovery.
- **Modules and database changes (R/D):** Candidate tables: `notification_templates`,
  `notification_outbox`, `notification_deliveries`, optional per-user preferences,
  `password_reset_tokens`, and `mfa_recovery_codes`. Store token/code hashes, not raw secrets; use a
  unique deduplication key and provider delivery status without sensitive message bodies.
- **Backend and frontend changes:** Add notification event catalog/worker/routes and a notification
  center; extend login/settings UI for enrollment, recovery, and reset. Future event hooks cover case
  review/assignment, hearings, judgments, appeals/transfers, finance, procedures, and Supreme events.
- **API endpoints and permissions (R/D):** Proposed `GET /notifications`, read/read-all operations,
  template/delivery administration, `POST /auth/password-reset/request`,
  `POST /auth/password-reset/confirm`, and MFA recovery operations. Proposed permissions:
  `notifications:view`, `notifications:manage_templates`, `notifications:manage_deliveries`; final
  mapping is a technical/security decision.
- **Dependencies:** P1 outbox/transaction contract, P2 provider/infrastructure decisions, P3 contact
  data. P5–P8 add event hooks later; no provider is selected or purchased by this roadmap.
- **Security and audit requirements:** Generic reset responses to prevent enumeration, single-use
  expiring tokens/codes, session revocation after reset, CSRF/rate limits, no sensitive case details
  in email/SMS/audit payloads, authenticated deep links, and audited template/recipient changes.
- **Automated tests and acceptance criteria:** Atomic event/outbox rollback, deduplication, retry and
  dead-letter behavior, Somali/English templates, sealed/cross-court non-delivery, reset expiry and
  single use, MFA recovery, and two-instance worker behavior.
- **Risks and decisions:** Email/SMS/provider choice, sender identity, costs, data residency, recipient
  consent, message-content approval, recovery durations, and MFA enforcement roles are UNKNOWN.

### Phase 5 — Court fees, payments, and financial records

**Priority:** P1; P0 if financial administration is mandatory for go-live.

- **Objectives and expected outcome:** Support approved fee schedules, assessments, payments,
  receipts, waivers, refunds, ledger reconciliation, and financial reporting without inventing tariffs.
- **Modules and database changes (R/D):** Candidate tables: `fee_schedule_versions`,
  `fee_assessments`, `payments`, `payment_allocations`, `fee_waivers`, `payment_receipts`,
  `financial_ledger_entries`, and `reconciliation_runs`. Use exact numeric/minor-unit handling,
  effective-dated versions, unique references, and append-only financial history. Whether a full
  double-entry accounting model is required is an administrative decision.
- **Backend and frontend changes:** Add finance services/routes, a `/finance` workspace, case Finance
  tab, receipt view/print, and scoped financial reports. Integrate party payer data from P3 and
  receipt alerts from P4.
- **API endpoints and permissions (R/D):** Proposed schedule/assessment/payment/receipt/waiver/refund/
  reconciliation endpoints. Proposed permissions: `finance:view`, `finance:assess`,
  `finance:receive`, `finance:waive`, `finance:refund`, `finance:reconcile`, `finance:export`.
  Role mapping and whether a finance-officer role is needed require approval; system administration
  access must not silently become financial approval authority.
- **Dependencies:** P0 fee/currency/waiver/authority decisions; P3 parties; P4 receipts/notifications;
  P6 procedure-specific fee types can be added without redesigning the ledger.
- **Security and audit requirements:** Transactions and row locks for allocation, no deletion of issued
  assessments/payments, linked refunds rather than erasure, segregation of receipt/waiver/reconciliation
  duties, scoped receipt downloads, and audited reasons/authorizers.
- **Automated tests and acceptance criteria:** Synthetic test-only fixtures for partial/multiple
  payments, overpayment policy, refunds, waivers, concurrent allocation, receipt uniqueness, ledger
  balance, court/sealed isolation, role separation, export, and restore. Reconciliation must have no
  unexplained difference.
- **Risks and decisions:** Fee types, amounts, currency, due dates, payment channels, waiver/indigency
  eligibility, refund authority, receipt format, retention, and finance roles are all UNKNOWN.

### Phase 6 — Civil and criminal procedural workflows

**Priority:** P1; content is blocked until legal workflow approval.

- **Objectives and expected outcome:** Add approved, versioned procedural workflows for civil and
  criminal cases while reusing existing cases, documents, hearings, judgments, appeals, and audit.
- **Modules and database changes (R/D):** Candidate tables: `workflow_definitions`,
  `workflow_steps`, `pleadings`, `charge_sheets`, `bail_applications`, `bail_decisions`,
  `remand_periods`, and procedural event/state records. Reuse `judgments` for judicial orders and
  `case_documents` for filings; do not duplicate them unnecessarily. Legal fields and transitions
  come only from approved requirements.
- **Backend and frontend changes:** Add procedure services/routes and conditional case-workspace
  tabs for pleadings, charges, bail/remand, and workflow status. Existing hearing and judgment screens
  remain the judicial decision surfaces.
- **API endpoints and permissions (R/D):** Proposed pleading submission/review, charge-sheet
  issue/review, bail application/decision, remand-period management, and procedure-history endpoints.
  Proposed permissions include civil/criminal procedure management, review, bail decision, and remand
  management. Clerks/administrators may perform only approved clerical actions; judicial decisions
  remain judge/Chief Justice/national-authority actions as approved.
- **Dependencies:** P0 legal workflow decisions; P3 parties/representatives/witnesses; P4 alerts; P5
  if fees are procedure-linked; P7 for court assignment; P8 for Supreme-specific steps.
- **Security and audit requirements:** Judicial exclusivity, court scope, sealed witness/victim/party
  data, linked-document antivirus, valid legal-reference/version checks, atomic transitions, and full
  audit history. No automated judicial decision is permitted.
- **Automated tests and acceptance criteria:** Approved synthetic workflows, invalid transitions,
  missing legal reference/version, unauthorized administrative/judicial actions, cross-court access,
  concurrent bail/remand changes, closed-case locks, and appellate/remand linkage.
- **Risks and decisions:** Pleading types, charge-sheet content, bail conditions, remand limits,
  deadlines, prosecutor/defence roles, settlement approval, and treatment of family/land/commercial/
  administrative/personal-status cases are UNKNOWN. Each other supported case type needs either an
  approved specialized workflow or an explicitly approved generic path.

### Phase 7 — Configurable jurisdiction and general inter-court transfers

**Priority:** P1; depends on approved rules and procedure/finance context.

- **Objectives and expected outcome:** Evaluate jurisdiction using versioned approved rules and manage
  general case transfers through an audited request/approval/completion workflow.
- **Modules and database changes (R/D):** Candidate tables: `jurisdiction_rules` with versions/effective
  dates, `jurisdiction_overrides`, `case_transfers`, and transfer event/history records. Reuse
  `cases.court_id` as current ownership and `case_workflow_events` for history. Preserve the original
  case number unless an approved rule requires otherwise; this is a recommendation, not a legal rule.
- **Backend and frontend changes:** Add jurisdiction rule administration/evaluation and transfer
  request/approval/history UI. Future touchpoints include `server/src/security/courtScope.ts`, case
  routes/services, shared types/RBAC/i18n, and Settings/CaseDetail pages.
- **API endpoints and permissions (R/D):** Proposed jurisdiction rule CRUD/version activation and
  dry-run evaluation; proposed `POST /cases/:id/transfers` and transfer approve/reject/complete/history
  operations. Proposed permissions: `jurisdiction:manage`, `cases:transfer`, and
  `cases:transfer_approve`. Request and approval should be separated where policy requires.
- **Dependencies:** P0 thresholds/territory/transfer authority; P1 transition hardening; P5 currency;
  P6 procedural state; P8 before any internal Supreme target is enabled.
- **Security and audit requirements:** No direct generic `court_id` update, target-court authorization,
  dual approval where required, row locking/atomic completion, before/after audit, sealed-data
  protection, and explicit handling of active hearings/judgments/appeals/documents.
- **Automated tests and acceptance criteria:** Rule precedence/effective dates, unknown amounts or
  missing rules, synthetic boundary values, manual override, concurrent transfers, invalid target
  courts, active-appeal/hearing behavior, case-number/document continuity, and national-scope denial
  until P8. Existing upward-only appeal-transfer rules remain separate and unchanged.
- **Risks and decisions:** Jurisdiction limits, subject-matter/territory rules, transfer direction and
  eligibility, approval authority, case-number policy, and effects on existing proceedings are UNKNOWN.

### Phase 8 — Internal Supreme Court workflow (conditional on national approval)

**Priority:** P1/policy-gated; if internal administration is not approved, this remains an explicit
unfinished gap and “full four-level readiness” cannot be claimed.

- **Objectives and expected outcome:** If approved, provide a real internal national Supreme Court
  workflow for authorized staff while preserving SC-NAT-EXT as external referral tracking only.
- **Modules and database changes (R/D):** Recommended additive design is a distinct internal Supreme
  scope within the existing Supreme tier (or a separate internal court record), rather than converting
  `SC-NAT-EXT`; the exact enum/scope design is decision T6 and does not create a fifth court tier.
  The existing courts CHECK constraint, shared `CourtLevel`, `courtLevelRank`, seed/UAT reference data,
  and route guards must be updated together. Reuse `cases`, `hearings`, `judgments`, `appeals`, and
  `digital_archives`; do not create a parallel Supreme case database. External referrals remain in
  `supreme_court_referrals`.
- **Backend and frontend changes:** Future touchpoints include `shared/src/types.ts`, `shared/src/rbac.ts`,
  `shared/src/i18n.ts`, `server/src/db/migrate.ts` plus a new forward migration, `server/src/db/seed.ts`,
  `server/src/cli-provision-uat.ts`, `security/courtScope.ts`, `security/guards.ts`, cases/courts/users/appeals/
  judgments/archives/reports routes, and all client court filters/pages. Add a national-authority scope
  and dedicated Supreme permissions; regional `chief_justice` must not implicitly gain national power.
- **API endpoints and permissions (R/D):** Reuse existing case/hearing/judgment/appeal/archive APIs
  behind explicit internal-national scope checks, with proposed `supreme:case_manage`,
  `supreme:judgment_approve`, `supreme:referral_manage`, and oversight permissions. Whether new roles
  are required is an administrative decision. Direct original Supreme intake is allowed only if law
  and policy approve it; otherwise only the approved appellate/referral path is enabled.
- **Dependencies:** P0 national scope/staffing/jurisdiction decisions; P6 procedures; P7 jurisdiction
  and transfers; P2 national deployment/privacy requirements.
- **Security and audit requirements:** Strict regional/national isolation, no inherited regional
  authority, external-court immutability, sealed-case controls, judicial approval matrix, national user
  assignment restrictions, and complete audit/backup coverage.
- **Automated tests and acceptance criteria:** External case/transfer creation remains denied; internal
  case/appeal/hearing/judgment/closure/archive flows pass only for authorized national accounts;
  regional Chief Justice denial without explicit national authority; invalid hierarchy and direct-intake
  policy tests; referral reconciliation; four-level browser E2E and backup/restore.
- **Risks and decisions:** Internal vs external administration, original jurisdiction, appeal path,
  national roles, data residency, and multi-region model are UNKNOWN. If no internal workflow is
  approved, external tracking must remain clearly labelled and incomplete internal functionality must
  not be represented as done.

### Phase 9 — Integrated reporting, UAT, and controlled deployment

**Priority:** Final P0 gate; follows all implemented phases.

- **Objectives and expected outcome:** Prove the complete system across all four court levels, close
  operational gaps, and obtain signed staging/production go/no-go approval.
- **Modules and database changes:** Extend existing dashboard/report queries and indexes for registries,
  procedures, finance, notifications, transfers, jurisdiction versions, and internal Supreme scope.
  No new reporting table is required unless saved-report definitions are approved. Update backup
  restore ordering and runtime grants for every new table.
- **Backend and frontend changes:** Future touchpoints include `server/src/routes/reports.ts`,
  dashboard/settings/audit routes, client Dashboard/Reports/Layout/notification pages, CI configuration
  when separately authorized, and deployment/runbook documentation.
- **API endpoints and permissions:** Preserve `/reports`, `/reports/dashboard`, and
  `/reports/export.csv` under `reports:view`/`reports:export`; add scoped module reports under their
  respective permissions. No public report endpoint is assumed.
- **Dependencies:** All prior phases and their approved decisions; fictitious UAT data until the
  deployment is accredited for real records.
- **Security and testing strategy:** See §8. Include all existing tests plus new module tests,
  Chromium/Firefox/WebKit, CI, concurrency, security negative paths, migration recovery, remote backup
  restore, audit WORM/SIEM verification, load/accessibility checks, and signed UAT.
- **Acceptance criteria:** All phase acceptance criteria pass; no open Critical/High security finding;
  no unapproved legal values; no real demo records mislabeled; all four court workflows and external
  Supreme negative paths pass; backup/restore and rollback drills pass; RPO/RTO are measured against
  approved targets; UAT and operational owners sign off.
- **Risks:** Deployment remains unverified until actually executed. Real data must not be loaded into
  an unaccredited staging environment. Any waiver must be explicit, approved, and time-bounded.

---

## 5. Dependency map

| Phase | Depends on | Unblocks / notes |
|---|---|---|
| P0 | Approved requirement/decision owners | Gates legal content; technical discovery may continue with synthetic data |
| P1 | P0 technical design + baseline | Safe foundation for P2–P8 |
| P2 | P1; infrastructure/security decisions | Reliable staging, backup, monitoring, and provider foundations |
| P3 | P0 identity/privacy decisions + P1 | Parties/representations/witnesses for P5–P7 |
| P4 | P1 + P2 + P3 contact model | Reliable alerts and account recovery for all later event phases |
| P5 | P0 finance decisions + P3 + P4 | Financial context for P6/P7 and reports |
| P6 | P0 legal workflows + P3 + P4; P5 where fees apply | Approved civil/criminal procedures; Supreme steps deferred to P8 |
| P7 | P1 + P5 + P6 + P0 jurisdiction/transfer decisions | Controlled jurisdiction and general transfers; internal Supreme target remains disabled |
| P8 | P6 + P7 + explicit national approval | Internal Supreme workflow; external tracking remains separate |
| P9 | All implemented phases | Integrated UAT, CI, DR, and deployment sign-off |

P2 and P3 may proceed in parallel after P1. P4 and P5/P6 should share the same event and permission
contracts so later hooks do not require a redesign.

---

## 6. Four-court-level coverage matrix

“Supreme” below always distinguishes a **future internal workflow** from the existing **external
referral tracker**. External tracking is not counted as internal completion.

| Phase | District Court | Regional Court | Court of Appeal | Supreme Court |
|---|---|---|---|---|
| P0 | Approve first-instance workflows and local roles | Approve original/appellate/administrative scope | Approve appellate/remand scope | Decide internal national scope and staffing; external tracker remains reference only |
| P1 | Regression/data-mode/transition safety | Same controls for regional records | Same controls for appellate records | Preserve external denial; no internal workflow yet |
| P2 | Court-scoped operational/security controls | Regional administration and backup controls | Appellate access controls | Decide national deployment/isolation; external tracking stays read-only |
| P3 | Local party/representation/witness registries | Regional original-case registries | Appellate party/representation links | Internal registry only with P8; external people/referrals remain separately governed |
| P4 | Hearing/judgment/closure alerts | Regional alerts | Appellate/remand alerts | Internal alerts if approved; external referral alerts only to authorized regional users |
| P5 | Local assessments/receipts/waivers | Regional financial records/reconciliation | Appellate fees only if approved | Internal fees only if approved; no external fee is assumed |
| P6 | Approved first-instance civil/criminal procedures | Original procedures only where approved; otherwise review handling | Appellate procedure/remand using existing appeal/judgment flow | Internal procedure only in P8; no external procedural workflow |
| P7 | Transfer request and local eligibility | Regional transfer review/approval | Appeal-transfer rules remain distinct and upward-only | Internal transfer target only after P8; external referral is not a case transfer |
| P8 | Source records available only to explicitly authorized national users | Source records available only to explicitly authorized national users | Appellate record can enter the approved internal appeal path | Full internal intake/appeal/hearing/judgment/closure/archive if approved; SC-NAT-EXT remains external tracking |
| P9 | Full UAT and isolation evidence | Full UAT and regional administration evidence | Full UAT and appellate evidence | Internal E2E plus external negative tests; no false claim of completion if internal scope is rejected |

---

## 7. Consolidated database change plan

These are candidate entities for design review, **not migrations**. Final names, constraints, indexes,
and backfills require P0/P1 approval.

| Phase | Proposed schema work | Migration/backfill safeguards |
|---|---|---|
| P1 | No legal-domain tables; possible transition/numbering constraints and data-classification correction | Reuse workflow history; no bulk DEMO-flag flip; preserve existing rows and audit history |
| P2 | Add scheduled/system backup actor metadata, audit-export delivery records, optional shared-limiter storage | Additive/nullable fields; no fake user for scheduled jobs; update restore dependency ordering |
| P3 | `parties`, `case_parties`, `legal_representatives`, `case_representations`, `witnesses`, hearing/witness links | Idempotent legacy-text backfill with `legacy_unverified`; preserve source text; no automatic identity merge |
| P4 | Notification templates/outbox/deliveries/preferences; hashed password-reset and MFA-recovery records | Deduplication keys, token/code hashes, no sensitive payload bodies, worker recovery compatible with existing tables |
| P5 | Fee schedule versions, assessments, payments, allocations, waivers, receipts, ledger entries, reconciliation runs | Exact numeric values, effective dating, append-only history, no deletion of issued financial records |
| P6 | Workflow definitions/steps, pleadings, charge sheets, bail decisions/applications, remand periods, procedure events | Legal content/version approval required before activation; reuse judgments/documents where possible |
| P7 | Jurisdiction rules/versions/overrides and case transfers/history | No hard-coded thresholds; transfer state machine and from/to history; preserve case-number policy decision |
| P8 | Distinct internal Supreme court level/scope and national authority metadata; possible dedicated Supreme permissions | Modify courts constraints only in a reviewed forward migration; retain SC-NAT-EXT and existing referrals; reuse core case tables |
| P9 | Additional indexes and optional saved report definitions | Verify every new table is included in backup and restored in FK-safe order; runtime grants reviewed |

**Cross-cutting migration rules (R):**

1. Forward-only, idempotent migrations; never edit an already-applied migration to fix a released
   environment.
2. Owner-only DDL; runtime role receives only required DML grants after migration.
3. Take and verify an encrypted pre-migration backup; rehearse restore into a throwaway database.
4. Add explicit restore ordering for new FK dependencies; do not rely on alphabetical append order.
5. Include database rows, document bytes, new financial/procedural records, and audit history in every
   supported backup format; verify checksums and audit chain after restore.
6. Keep existing working rows/statuses intact. Any enum/CHECK change, especially for internal Supreme
   Court, needs a tested compatibility and rollback plan.

---

## 8. Cross-cutting security and testing strategy

### 8.1 Security requirements for every new module

- Enforce authentication, permission, court/national scope, and confidentiality **on the server** for
  every new read, write, list, detail, export, and notification path. UI hiding is only a convenience.
- Compose court scope and case/document/party/financial confidentiality; do not let regional oversight,
  system administration, or records access silently unlock sealed judicial content.
- Record successful mutations and denials in the append-only audit chain. Do not place raw PII,
  password/reset tokens, MFA secrets, full message bodies, or unnecessary case details in audit
  `details_json` or application logs.
- Use parameterized SQL, Zod validation, exact numeric handling for money, transaction boundaries for
  multi-table changes, row locks where needed, and an outbox for notification delivery.
- Preserve existing CSRF/CORS/Helmet/session/idle-expiry/rate-limit/antivirus controls. Verify trusted
  proxy headers and prevent spreadsheet-formula injection in new exports.
- Keep Somali and English labels and validation messages; perform native-speaker and legal terminology
  review before production.

### 8.2 Test layers and evidence

| Layer | Required coverage |
|---|---|
| Static/build | Shared/server/client/e2e TypeScript checks, production build, dependency scanning, and pinned image review |
| Unit/policy | Court scope, confidentiality, status transitions, jurisdiction evaluation, fee calculations using synthetic fixtures, notification template rendering |
| Integration/PostgreSQL | All existing 156 checks plus new CRUD/negative tests, FK/constraint tests, migration idempotency, runtime-role grants, and restore |
| Concurrency | Case transfers, referral numbering, appeal transfers, payment allocation, hearing conflicts, notification deduplication, and two-instance audit-chain validity |
| Browser E2E | Every role and all four court levels, including internal Supreme if approved and external negative paths; Chromium plus Firefox/WebKit before wide rollout |
| Security | Cross-court and sealed access in lists/workspaces/reports/exports/notifications, CSRF/CORS, spoofed headers, upload/AV, session/MFA/reset, PII logs, and privilege escalation |
| DR/operations | Every backup format with documents, remote copy, restore into a fresh DB, audit-chain verification, migration recovery, monitoring alerts, and measured RPO/RTO |
| UAT | Fictitious data only until accredited; signed role-by-court scenarios, evidence references, defects, waivers, and go/no-go approval |

A test is marked passed only when its raw output is retained. Code inspection alone is labelled
“implemented by inspection,” never “tested.”

---

## 9. Deployment-readiness checklist

### 9.1 Baseline controls already evidenced (not deployment sign-off)

- [x] Integration suite passed 156/156 in the gap-analysis live run.
- [x] Committed browser E2E evidence: 8/8 Chromium scenarios.
- [x] Committed multi-instance evidence: 16/16 checks.
- [x] Committed migration-recovery evidence: 6/6 checks.
- [x] Application-level runtime-role, production environment gate, secure cookie, audit immutability,
  antivirus fail-closed, MFA readiness, encrypted backup, and local restore tests are documented.

### 9.2 Open checklist for a future approved deployment

| ID | Required item | Evidence required | Owner / status |
|---|---|---|---|
| D-01 | Exact Docker image and Compose stack built and started from the approved commit | Image digest, build log, Compose status, health result | Engineering / **OPEN** |
| D-02 | Dependency/image vulnerability review | Scan report; no unaccepted Critical/High findings | Security / **OPEN** |
| D-03 | DNS, Caddy TLS, HSTS, HTTP redirect, and network exposure | Header/network tests; only intended ports exposed | Operations / **OPEN** |
| D-04 | Secrets manager and unique secrets; no demo defaults | Secret inventory, rotation procedure, no secret values in evidence | Security / **OPEN** |
| D-05 | Production PostgreSQL managed/TLS and runtime role | Connection test, least-privilege profile, owner credential isolation | Operations / **OPEN** |
| D-06 | Backup format consistency and document inclusion | API/CLI/scheduled artifacts, registry records, checksums, restore tests | Engineering + Operations / **OPEN** |
| D-07 | True remote/off-site immutable backup and key escrow | Remote object verification, object-lock/versioning, key custody test | Operations / **OPEN** |
| D-08 | Restore and migration recovery on the target environment | Fresh-DB restore with zero mismatches, documents verified, audit chain valid | Operations / **OPEN** |
| D-09 | WORM/SIEM audit export delivery | Signed export received, signature/chain verified, retention configured | Security / **OPEN** |
| D-10 | Shared rate limiting if multi-instance | Two-instance limiter test and failure behavior | Engineering / **OPEN / CONDITIONAL** |
| D-11 | MFA enforcement, recovery, password reset, and session revocation | Role policy approval and negative/positive tests | Security + Administration / **OPEN** |
| D-12 | Monitoring, log shipping, backup-age and outbox/dead-letter alerts | External health probe, alert test, restricted log retention | Operations / **OPEN** |
| D-13 | CI and browser matrix | GitHub-hosted or approved CI run; Chromium/Firefox/WebKit evidence | Engineering / **OPEN** |
| D-14 | Data classification and real-data accreditation | No mislabeled demo records; DPIA/privacy approval before real data | Data Protection / **OPEN** |
| D-15 | Approved RPO/RTO and measured recovery | Approved targets and timed restore exercise; existing runbook values are not assumed approved | Administration / **OPEN** |
| D-16 | UAT across all four court levels | Signed role-by-court results, external Supreme negative tests, defect closure | Judiciary + Engineering / **OPEN** |
| D-17 | Rollback and incident procedures | Tabletop plus live rollback rehearsal, incident contacts, maintenance window | Operations / **OPEN** |
| D-18 | Final go/no-go approval | Signed technical, legal, administrative, security, and operations approvals | All owners / **OPEN** |

No item in §9.2 is marked complete by this roadmap.

---

## 10. Decisions requiring approval

### 10.1 Technical decisions (engineering with relevant operational/security owners)

| ID | Decision | Needed by | Current state |
|---|---|---|---|
| T1 | Sool-only vs national/multi-region architecture and deployment topology | P0/P2/P8 | **UNKNOWN / D** |
| T2 | Shared rate-limit store: PostgreSQL-backed vs Redis or another approved store | P2 | **UNKNOWN / D** |
| T3 | Email/SMS/in-app providers, sender identity, data residency, and delivery failure policy | P4 | **UNKNOWN / D** |
| T4 | Object storage, WORM/SIEM, secrets manager, monitoring, and key-custody services | P2 | **UNKNOWN / D** |
| T5 | Supported backup formats and consistent DB/document export strategy | P1/P2 | **UNKNOWN / D; recommendation: unify before new modules** |
| T6 | Internal Supreme data model and national authority/role representation | P0/P8 | **UNKNOWN / D** |
| T7 | Registry identifier encryption, duplicate/merge design, and sensitive-field redaction | P3 | **UNKNOWN / D** |
| T8 | Final permission names, role mappings, and whether finance/national roles are required | P0 and each module | **UNKNOWN / D** |
| T9 | Manual receipt/payment recording vs approved electronic payment integration | P5 | **UNKNOWN / D** |
| T10 | API/export exposure and whether any read-only public API is required | P0/P9 | **UNKNOWN / D** |
| T11 | Restore ordering, migration checksum/backup automation, and release/rollback tooling | P1/P2 | **UNKNOWN / D; additive engineering recommendation** |

### 10.2 Legal, judicial, financial, privacy, and administrative decisions

| ID | Decision requiring an authorized owner | Needed by | Current state |
|---|---|---|---|
| L1 | Does RCMS administer an internal Supreme Court, or remain regional with external referral tracking? If internal: original jurisdiction, appeal path, and national staff authority | P0/P8 | **UNKNOWN / D** |
| L2 | Jurisdiction by approved case type, subject matter, amount/currency, territory, court level, effective dates, and manual override | P0/P7 | **UNKNOWN / D; no limits supplied** |
| L3 | Civil procedures by case type: pleadings, evidence, settlement, deadlines, and required documents | P0/P6 | **UNKNOWN / D** |
| L4 | Criminal procedures: charge sheets, bail, remand, prosecution/defence roles, witness protection, and related orders | P0/P6 | **UNKNOWN / D** |
| L5 | Treatment of family, land/property, commercial, administrative, and personal-status cases | P0/P6/P9 | **UNKNOWN / D; specialized or explicitly approved generic workflow required** |
| L6 | Party roles, lawyer/advocate licensing/verification, external representation accounts, and witness handling | P0/P3/P6 | **UNKNOWN / D** |
| L7 | Fee types, amounts, currency, due dates, waivers/indigency, refunds, receipts, and financial approval authority | P0/P5 | **UNKNOWN / D; no fees supplied** |
| L8 | General case-transfer authority, eligible directions/courts, approval, case-number continuity, and effects on hearings/judgments/appeals | P0/P7 | **UNKNOWN / D** |
| L9 | Notification recipients, message content, consent/contact use, and witness-sensitive communications | P0/P4 | **UNKNOWN / D** |
| L10 | Confidentiality classes, retention periods, legal hold, archive rules, and audit-export retention | P0/P2/P9 | **UNKNOWN / D; existing enum values are not legal approval** |
| L11 | DPIA, data residency, real-data accreditation, public portal vs staff-only, and breach/incident responsibilities | P0/P2/P9 | **UNKNOWN / D** |
| L12 | MFA/SSO mandate by role and identity-provider ownership | P0/P4 | **UNKNOWN / D** |
| L13 | Approved RPO/RTO, backup retention, and operational recovery objectives | P0/P2/P9 | **UNKNOWN / D; existing runbook values are proposals, not approvals** |

---

## 11. Definition of Done for complete RCMS

Complete RCMS is achieved only when all of the following are true:

1. **Approved scope:** Every L/T decision is closed or explicitly marked out of scope with an approved
   waiver; no legal or financial value is invented.
2. **District Court:** Approved intake, review, assignment, registries, hearings, procedure, judgments,
   fees, closure, transfer, notification, archive, and reporting workflows pass UAT.
3. **Regional Court:** Approved original and appellate/administrative workflows, court isolation,
   regional oversight, financial/procedural handling, and reporting pass UAT.
4. **Court of Appeal:** Appeal filing/adjudication, upward appeal-transfer rules, appellate hearings,
   judgments/remand, archives, and reporting pass UAT without mutating lower-court records improperly.
5. **Supreme Court:** If internal administration is approved, the internal national intake/appeal,
   staff authorization, hearings, judgments, closure, archives, and reporting pass UAT. SC-NAT-EXT
   remains external referral tracking with negative tests. If internal administration is not approved,
   the internal workflow remains an explicit unfinished gap and full four-level readiness is **not**
   declared.
6. **Database integrity:** All new relationships/constraints/indexes are reviewed, migrations are
   forward-only/idempotent, runtime grants are least-privilege, and every table restores in FK-safe
   order with documents and audit history.
7. **Authorization and confidentiality:** Server-side RBAC, court/national scope, sealed-case
   restrictions, and field-level redaction pass negative tests across APIs, UI, reports, exports, and
   notifications.
8. **Financial correctness:** Assessments, allocations, payments, receipts, waivers, refunds, and ledger
   reconciliation balance with no unexplained differences and with approved duty separation.
9. **Workflow reliability:** Status/transfer/procedure transitions are atomic and audited; referral and
   financial numbering/allocation is concurrency-safe; notification outbox has no unexplained stuck
   events.
10. **Security and operations:** No open Critical/High findings; MFA/recovery policy is implemented as
    approved; remote backups, WORM/SIEM export, monitoring, shared limiting where needed, and key
    management are operational.
11. **Verification:** All existing and new integration tests, CI, Chromium/Firefox/WebKit E2E,
    concurrency, migration recovery, backup/restore, and rollback drills pass with retained evidence.
12. **Acceptance and documentation:** Signed four-court UAT, approved RPO/RTO measurement, updated
    architecture/RBAC/API/runbooks, no real demo misclassification, and formal go/no-go approval are
    complete.

---

## 12. Planning-only confirmation

This roadmap is based on the actual `arena/9601a3ea-rcmc` commit `93c6c43` snapshot, not the empty
`main` checkout. It proposes additive modules within the existing application; it does not create a
replacement application, alter existing work, or authorize implementation. The next action requires
separate user approval and, where applicable, the decisions in §10.

