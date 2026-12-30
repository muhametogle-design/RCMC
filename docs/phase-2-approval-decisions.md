# RCMS — Phase 2 Approval Decisions Register

**Companion to:** `docs/phase-2-implementation-roadmap.md`

| Field | Value |
|---|---|
| Repository | `muhametogle-design/RCMC` |
| Baseline branch / commit | `arena/9601a3ea-rcmc` / `93c6c43f1fe4b43f5e3c2051151cee6d6f83695d` |
| Purpose | Extract every unresolved decision requiring approval before RCMS implementation |
| Date | 2026-12-25 |
| Status of this document | Planning only; no decision is approved by this register |

> **Planning constraints:** no application code, database migration, test, or configuration was modified.
> No Somali law, jurisdiction limit, court fee, procedural rule, institutional role, or deployment
> decision is invented here. **UNKNOWN** means the roadmap does not supply an authoritative answer.

## How to read this register

Each entry contains the decision topic, why it matters, available options and their technical
consequences, affected court levels, a technical recommendation where appropriate, and the authority
required to approve it. Recommendations are engineering recommendations only; they do not select a
legal rule or institutional policy.

Court-level abbreviations used below:

- **DC:** District Court
- **RC:** Regional Court
- **CA:** Court of Appeal
- **SC-I:** future internal Supreme Court workflow, only if approved
- **SC-E:** existing external Supreme Court referral tracking; this is not an internal workflow

All entries are **UNKNOWN / approval required** unless a current control is expressly described as
verified. An option labelled “recommended” is a technical recommendation, not an institutional
decision.

---

## 1. Legal and judicial policy decisions

### LJ-01 — Internal Supreme Court scope

- **Why it matters:** Determines whether RCMS must administer real Supreme Court cases or only track
  external referrals. The current `SC-NAT-EXT` record is external-only; treating it as complete would
  misrepresent the four-level requirement.
- **Options and technical consequences:**
  - **A — Internal Supreme administration:** Add a distinct internal Supreme scope/record and reuse
    cases, hearings, judgments, appeals, and archives behind national authorization. Requires schema,
    scope, staff, workflow, reporting, backup, and E2E changes; SC-E remains separate.
  - **B — External referral tracking only:** Preserve current behavior and explicitly declare the
    internal Supreme workflow out of scope. Lower initial change, but full internal four-level
    readiness cannot be claimed.
  - **C — Defer with a formal gap:** Keep the current external tracker while leaving P8 blocked. This
    preserves safety but leaves the requested functionality unfinished.
- **Court levels affected:** SC-I and SC-E; source records at DC, RC, and CA may be read only by
  explicitly authorized national users.
- **Recommended option:** Technically, prefer **A** only after institutional approval, using an
  additive internal scope rather than converting SC-E. No legal scope is recommended here.
- **Approval authority:** Legal/judicial authority must decide institutional scope; court
  administration and technical owners must approve implementation. **UNKNOWN.**

### LJ-02 — Supreme Court original intake and appeal path

- **Why it matters:** Direct original intake, appellate-only review, and external referral are different
  workflows with different permissions and state transitions.
- **Options and technical consequences:**
  - **A — Permit approved direct original intake:** Add a national intake state and court-scoped case
    creation; requires legal rules and national staff permissions.
  - **B — Appellate-only internal path:** Allow only the approved route from CA; reuse the existing
    appeal model with a new internal target and hierarchy checks.
  - **C — External referral only:** Keep direct internal intake disabled and use SC-E tracking; no
    internal case workflow is delivered.
- **Court levels affected:** SC-I, CA, and originating DC/RC records; SC-E remains referral-only.
- **Recommended option:** Technically support a versioned, approval-gated path selector so the approved
  route can be enabled without rewriting the case model. The actual route is **UNKNOWN**.
- **Approval authority:** Legal/judicial authority. **UNKNOWN.**

### LJ-03 — Jurisdiction rules, thresholds, and manual override

- **Why it matters:** Court assignment affects every case workflow. The roadmap has no approved case
  type, subject-matter, amount/currency, territory, court-level, effective-date, or override rules.
- **Options and technical consequences:**
  - **A — Versioned rule engine with manual review:** Store approved rules and evaluate them with a
    dry-run; unknown or incomplete rules route to manual review rather than a silent court choice.
  - **B — Manual assignment only:** Keep court selection manual with an audited reason; simpler, but
    no automated threshold validation is delivered.
  - **C — Fully automated assignment:** Activate rules without manual review; higher risk and not
    appropriate until every rule and boundary is approved.
- **Court levels affected:** DC, RC, CA, and SC-I if internal scope is approved; SC-E must not become
  an automatic target without a separate decision.
- **Recommended option:** Technically prefer **A**, with versioned rules and fail-closed handling of
  unknown inputs. All thresholds and legal criteria remain **UNKNOWN**.
- **Approval authority:** Legal/judicial authority for rules; court administration for override
  procedure. **UNKNOWN.**

### LJ-04 — Civil procedural workflow content

- **Why it matters:** Pleadings, evidence, settlement, deadlines, and required documents determine the
  civil state machine and the data that must be stored.
- **Options and technical consequences:**
  - **A — Approved specialized workflows:** Create versioned civil steps, pleadings, documents, and
    judicial-order links; requires legal content and role rules before activation.
  - **B — Existing generic workflow:** Use current cases/hearings/judgments/documents without new
    civil steps; avoids schema work but does not deliver specialized civil procedure.
  - **C — Phased civil module:** Implement only approved steps first and leave other steps blocked or
    manual; requires explicit scope waivers.
- **Court levels affected:** DC and RC first-instance workflows; CA appellate record/remand handling;
  SC-I only if approved.
- **Recommended option:** Technically prefer **A** or a phased **C**, using versioned workflow
  definitions. No pleading, evidence, settlement, deadline, or document rule is supplied; all are
  **UNKNOWN**.
- **Approval authority:** Legal/judicial authority, with court administration for clerical steps.
  **UNKNOWN.**

### LJ-05 — Criminal procedural workflow content

- **Why it matters:** Charge sheets, bail, remand, related orders, and their transitions affect criminal
  case validity, confidentiality, and judicial authority.
- **Options and technical consequences:**
  - **A — Approved specialized criminal workflows:** Add charge-sheet, bail, remand, and order state
    records with judicial-only decisions and legal-reference versions.
  - **B — Records-only criminal module:** Store charge/bail/remand metadata without automated legal
    transitions; useful for records but not a complete procedural workflow.
  - **C — Generic case workflow:** Reuse existing hearings/judgments/documents and defer specialized
    criminal steps; leaves the requested gap open.
- **Court levels affected:** DC/RC criminal cases, CA appellate/remand handling, and SC-I if approved.
- **Recommended option:** Technically prefer **A** only after legal approval, with no hard-coded legal
  elements or limits. Charge-sheet content, bail conditions, remand limits, deadlines, and related
  orders are **UNKNOWN**.
- **Approval authority:** Legal/judicial authority. **UNKNOWN.**

### LJ-06 — Treatment of other supported case types

- **Why it matters:** Family, land/property, commercial, administrative, and personal-status cases are
  already supported by `case_type`; leaving them generic may not constitute full functional readiness.
- **Options and technical consequences:**
  - **A — Specialized workflows for each type:** Add approved versioned steps and role rules; greatest
    scope and legal-review effort.
  - **B — Explicitly approved generic workflow:** Use the common case lifecycle with a documented
    generic-path approval; lower effort but requires institutional acceptance.
  - **C — Phased specialization:** Deliver common workflow now and add specialized steps later with a
    recorded incomplete scope.
- **Court levels affected:** DC, RC, CA, and SC-I according to each case type’s approved jurisdiction.
- **Recommended option:** Technically prefer a common versioned workflow core with optional specialized
  steps. Whether each type needs specialization is **UNKNOWN**.
- **Approval authority:** Legal/judicial authority and court administration. **UNKNOWN.**

### LJ-07 — Party roles, lawyer/advocate status, and witness legal handling

- **Why it matters:** Party roles, representation, licensing/verification, and witness handling determine
  registry fields, permissions, and whether external people can receive access.
- **Options and technical consequences:**
  - **A — Approved registry catalog and verification:** Use approved party roles, representative
    status, verification metadata, and witness-handling rules; requires legal/administrative content
    and PII controls.
  - **B — Staff-only records:** Keep parties/representatives/witnesses as staff-managed records without
    external accounts or licensing workflow; simpler but limited external participation.
  - **C — Free-text legacy continuation:** Retain current denormalized text; avoids registry work but
    leaves the identified gap unresolved.
- **Court levels affected:** DC, RC, CA, and SC-I for case-linked people; SC-E only for authorized
  referral metadata.
- **Recommended option:** Technically prefer **A** with approved catalogs and no automatic identity
  merge. Party roles, licensing rules, and witness protections are **UNKNOWN**.
- **Approval authority:** Legal/judicial authority for legal roles and witness handling; court
  administration for registry operation. **UNKNOWN.**

### LJ-08 — General inter-court transfer authority and eligibility

- **Why it matters:** Determines who may request/approve a transfer, which courts/directions are
  allowed, and whether existing appeal-transfer rules can be reused. They cannot be reused blindly.
- **Options and technical consequences:**
  - **A — Judicial authorization with administrative request:** Clerical staff request; an authorized
    judicial officer approves; adds dual-control checks and transfer history.
  - **B — Single judicial transfer:** Only a judge/Chief Justice can initiate and complete; simpler but
    may not match administrative practice.
  - **C — Centralized administrative transfer:** A designated administrator approves; requires a new
    authority model and may conflict with judicial separation.
- **Court levels affected:** DC, RC, CA, and SC-I if approved; SC-E is not a general transfer target.
- **Recommended option:** Technically prefer a dedicated request/approval state machine with explicit
  authority rules. Eligible directions and courts are **UNKNOWN**.
- **Approval authority:** Legal/judicial authority for transfer eligibility; court administration for
  workflow ownership. **UNKNOWN.**

### LJ-09 — Transfer case-number continuity and effects on existing proceedings

- **Why it matters:** Transfer can affect case numbers, documents, hearings, judgments, appeals, and
  archives. Silent renumbering or automatic movement could break references.
- **Options and technical consequences:**
  - **A — Retain original case number and link history:** Preserve identifiers and add from/to court
    history; requires careful scope and report handling but minimizes reference breakage.
  - **B — Issue a new receiving-court number:** Create a new number and cross-reference the old one;
    requires numbering, document, appeal, and archive migration rules.
  - **C — Block transfer while proceedings are active:** Allow only approved inactive states; simpler
    safety rule but may restrict legitimate transfers.
  - **D — Move/recreate dependent proceedings:** Explicitly transfer or recreate hearings/judgments/
    appeals under approved rules; highest complexity and legal risk.
- **Court levels affected:** DC, RC, CA, and SC-I; SC-E referral history must remain intact.
- **Recommended option:** Technically prefer **A** plus an explicit approved rule for active
  proceedings. Case-number policy and effects on existing proceedings are **UNKNOWN**.
- **Approval authority:** Legal/judicial authority, with records administration for identifier and
  archive handling. **UNKNOWN.**

### LJ-10 — Notification recipients, content, consent, and witness sensitivity

- **Why it matters:** Notifications can disclose case, party, witness, financial, or sealed information
  and may be sent to people outside the authorized court scope.
- **Options and technical consequences:**
  - **A — Staff-only, role-scoped notifications:** Send only to authorized court users with redacted
    content and authenticated links; lower disclosure risk but no external party alerts.
  - **B — Role-based external notifications:** Add approved party/representative recipients with
    consent and redacted templates; requires identity/contact verification and legal review.
  - **C — Detailed case notifications:** Include case details in messages; highest disclosure risk and
    not recommended without explicit approval.
- **Court levels affected:** DC, RC, CA, and SC-I; SC-E alerts only to authorized regional referral
  handlers unless a separate national rule is approved.
- **Recommended option:** Technically prefer **A** as the default, with **B** only after recipient,
  consent, and content approval. Recipients, consent, and message content are **UNKNOWN**.
- **Approval authority:** Legal/judicial and privacy/data-protection authority; court administration
  for operational recipients. **UNKNOWN.**

### LJ-11 — Public portal versus staff-only access

- **Why it matters:** A public portal changes authentication, confidentiality, data residency,
  retention, and exposure of every court’s records.
- **Options and technical consequences:**
  - **A — Staff-only portal:** Keep all case, party, financial, and audit data behind authenticated
    role/court checks; simplest and safest default.
  - **B — Limited public case-status portal:** Expose only an approved minimal status set through a
    separate public API with no sealed/party/financial/audit data; requires a new exposure policy and
    extensive negative tests.
  - **C — Full public records portal:** Expose broader records; requires legal/privacy approval and a
    substantially larger security and retention design.
- **Court levels affected:** DC, RC, CA, SC-I, and SC-E metadata/referrals.
- **Recommended option:** Technically prefer **A** until a specific public dataset and legal basis are
  approved. Portal policy is **UNKNOWN**.
- **Approval authority:** Legal/judicial, privacy/data-protection, and court administration authority.
  **UNKNOWN.**

---

## 2. Court administration decisions

### CA-01 — Role and permission matrix / need for new roles

- **Why it matters:** Existing six roles do not explicitly cover finance, national Supreme authority,
  external representatives, or configurable regional auditors.
- **Options and technical consequences:**
  - **A — Extend the six roles with scoped permissions:** Reuse roles and add narrowly scoped
    permissions/court scope; preserves the current model but can become complex.
  - **B — Add dedicated finance/national/external roles:** Clearer separation of duties but requires
    user administration, provisioning, migrations, and more tests.
  - **C — Keep current roles only:** Lowest change but cannot represent all proposed authorities without
    unsafe over-granting.
- **Court levels affected:** All; especially SC-I national authority and finance across DC/RC/CA/SC-I.
- **Recommended option:** Technically prefer **A** for narrow capabilities and **B** only where a
  distinct institution/role is required. Final role names and mappings are **UNKNOWN**.
- **Approval authority:** Court administration and judicial authority, with security review.
  **UNKNOWN.**

### CA-02 — National Supreme staffing and authority

- **Why it matters:** Regional `chief_justice` authority must not silently become national Supreme
  authority.
- **Options and technical consequences:**
  - **A — Dedicated national officers:** Add national judicial/registrar assignments and permissions;
    strongest isolation but requires provisioning and role design.
  - **B — Regional Chief Justice with explicit national delegation:** Reuse the role with a separate
    national authority grant; less provisioning but requires careful revocation and audit.
  - **C — Shared scoped roles:** Assign existing roles different court scopes; flexible but risks
    ambiguous authority if not explicitly modeled.
- **Court levels affected:** SC-I; DC/RC/CA users must not inherit national access; SC-E remains
  external.
- **Recommended option:** Technically prefer **A** or an explicit **B** delegation, never implicit
  inheritance. Staffing and delegation are **UNKNOWN**.
- **Approval authority:** Judicial and court administration authority. **UNKNOWN.**

### CA-03 — External Supreme referral administration

- **Why it matters:** Determines who may prepare, transmit, acknowledge, remand, and close an external
  referral and how external updates are received.
- **Options and technical consequences:**
  - **A — Regional manual tracking:** Authorized regional users update approved external fields;
    preserves current model with audit and immutable origin fields.
  - **B — National registry integration:** Exchange approved referral status through an authenticated
    integration; requires provider, mapping, security, and failure handling.
  - **C — Read-only external feed:** Receive external status without local transmission; reduces local
    authority but requires a reliable external source.
- **Court levels affected:** SC-E and referring DC/RC/CA/SC-I courts.
- **Recommended option:** Technically prefer **A** until an approved integration exists; do not infer
  national update authority. External update ownership is **UNKNOWN**.
- **Approval authority:** Judicial/court administration and, if integrated, technical/security owners.
  **UNKNOWN.**

### CA-04 — Registry operation, external accounts, and merge authority

- **Why it matters:** Determines who can create/edit parties, verify representatives, manage witnesses,
  and merge duplicate identities.
- **Options and technical consequences:**
  - **A — Staff-managed registry:** Clerks/administrators manage approved records; judges review legal
    links; no external accounts, with merge approval separated.
  - **B — Limited external self-service:** Approved representatives/parties can update limited profile
    data; requires identity verification, scoped permissions, and abuse controls.
  - **C — Central registry administration:** A designated registry administrator controls all changes;
    requires a new role and may reduce court-level ownership.
- **Court levels affected:** DC, RC, CA, and SC-I; SC-E referral people only under approved referral
  policy.
- **Recommended option:** Technically prefer **A** initially, with explicit merge approval and no auto
  merge. External accounts and merge authority are **UNKNOWN**.
- **Approval authority:** Court administration; legal/judicial authority for representation/witness
  rules. **UNKNOWN.**

### CA-05 — Procedural clerical versus judicial authority

- **Why it matters:** Civil/criminal steps must distinguish filing/recording from judicial decisions.
- **Options and technical consequences:**
  - **A — Approved clerical/judicial matrix:** Clerks/administrators perform listed clerical actions;
    judges/Chief Justice/national officers perform orders; requires explicit permission mapping.
  - **B — Judicial-only procedure actions:** All procedure changes require judicial officers; simplest
    separation but increases judicial workload and may not match approved practice.
  - **C — External actor actions:** Allow prosecutor/defence/representative submissions; requires
    external identity and legal rules not currently supplied.
- **Court levels affected:** DC, RC, CA, and SC-I according to approved procedure.
- **Recommended option:** Technically prefer **A**, with judicial exclusivity for decisions and no
  external actor enabled by default. The role matrix is **UNKNOWN**.
- **Approval authority:** Legal/judicial authority and court administration. **UNKNOWN.**

### CA-06 — Transfer approval and duty separation

- **Why it matters:** Transfer authorization affects cross-court access and the integrity of ongoing
  proceedings.
- **Options and technical consequences:**
  - **A — Request plus independent approval:** Requester and approver differ; adds dual-control checks
    and audit but needs enough authorized staff.
  - **B — Single authorized judicial approver:** One officer requests and approves; simpler but weaker
    separation.
  - **C — Administrative approval only:** Court administrator approves; requires explicit legal
    authority and may conflict with judicial control.
- **Court levels affected:** DC, RC, CA, and SC-I; SC-E referrals remain a separate workflow.
- **Recommended option:** Technically prefer **A** where staffing permits, with server-enforced
  separation. Approval rules are **UNKNOWN**.
- **Approval authority:** Legal/judicial and court administration. **UNKNOWN.**

### CA-07 — Regional oversight and auditor access

- **Why it matters:** Current oversight is role-based; a configurable auditor may be needed but must
  not bypass sealed-case restrictions.
- **Options and technical consequences:**
  - **A — Keep existing oversight roles:** Chief Justice/system administrator/records officer rules
    remain; no new provisioning but limited flexibility.
  - **B — Configurable regional auditor grant:** Add time-bound, scoped auditor assignments with
    confidential-case exclusions and audit; more administration and testing.
  - **C — Per-case grants only:** Use existing case grants for additional users; granular but requires
    grant administration and does not provide broad oversight.
- **Court levels affected:** DC, RC, CA, and SC-I; SC-E referral visibility according to policy.
- **Recommended option:** Technically prefer **B** only if approved, with default-deny confidential
  access and expiry. Oversight policy is **UNKNOWN**.
- **Approval authority:** Judicial/court administration and data-protection authority. **UNKNOWN.**

### CA-08 — Go-live scope, UAT acceptance, and waivers

- **Why it matters:** Determines whether every module is mandatory and whether incomplete functionality
  can be waived without falsely claiming full readiness.
- **Options and technical consequences:**
  - **A — Full-scope go-live:** Require all approved modules and all four-level UAT; highest completion
    gate and no hidden gaps.
  - **B — Phased go-live with approved waivers:** Defer named modules with owner, expiry, and risk
    acceptance; requires explicit incomplete-scope reporting.
  - **C — Limited pilot:** Restrict courts/users/data and defer national/public scope; requires strict
    isolation and no claim of complete RCMS.
- **Court levels affected:** All, including SC-I/SC-E scope and external negative tests.
- **Recommended option:** Technically prefer **A** for a declaration of complete RCMS; use **B/C** only
  through a signed, time-bounded waiver. Acceptance authority and waivers are **UNKNOWN**.
- **Approval authority:** Joint judicial, court administration, security, operations, and data-protection
  sign-off as applicable. **UNKNOWN.**

---

## 3. Financial decisions

### FIN-01 — Fee schedule, types, amounts, currency, and due dates

- **Why it matters:** No fee amounts, currency, fee types, or due dates are supplied; inventing them
  would create incorrect financial records.
- **Options and technical consequences:**
  - **A — Approved versioned tariffs:** Store effective-dated fee types, amounts, currency, and due-date
    rules supplied by the financial authority; supports correct historical assessments.
  - **B — Manual fee entry:** Clerks enter case-specific amounts with approval; avoids a tariff catalog
    but requires strong review and audit.
  - **C — Defer fees with approved scope waiver:** Do not implement financial records now; leaves the
    financial gap and must be reflected in go-live scope.
- **Court levels affected:** DC, RC, CA, and SC-I if financial workflows are approved; SC-E has no
  assumed fee workflow.
- **Recommended option:** Technically prefer **A**, with **B** only as a controlled fallback. All fee
  content is **UNKNOWN**.
- **Approval authority:** Financial/administrative authority and legal/judicial authority where fees or
  waivers are legally established. **UNKNOWN.**

### FIN-02 — Assessments, partial/multiple payments, and overpayment

- **Why it matters:** Determines allocation constraints, balances, receipts, and reconciliation behavior.
- **Options and technical consequences:**
  - **A — Allow partial and multiple payments with allocation:** Supports installments and allocations;
    requires transaction/row-lock tests and balance rules.
  - **B — Single full payment per assessment:** Simpler balances but may not meet payment needs and
    requires a clear overpayment/refund rule.
  - **C — Manual review for exceptions:** Standard payments are automatic; over/underpayments require
    approved adjustment; adds reconciliation work.
- **Court levels affected:** DC, RC, CA, and SC-I financial records.
- **Recommended option:** Technically prefer **A** with explicit approved overpayment handling. Payment
  and overpayment rules are **UNKNOWN**.
- **Approval authority:** Financial administration and legal/judicial authority where required.
  **UNKNOWN.**

### FIN-03 — Waivers, indigency eligibility, and refunds

- **Why it matters:** Determines who may grant relief and how refunds preserve financial history.
- **Options and technical consequences:**
  - **A — Approved waiver/refund workflow:** Versioned eligibility, authorized approver, reason,
    linked refund entries, and audit; supports compliant relief.
  - **B — Manual exception review:** No automated eligibility; authorized staff review each case;
    simpler but more manual reconciliation.
  - **C — No waivers/refunds in scope:** Defer these functions with an approved scope limitation;
    financial completeness is reduced.
- **Court levels affected:** DC, RC, CA, and SC-I; no SC-E fee/refund assumption.
- **Recommended option:** Technically prefer **A** only after eligibility and authority are supplied;
  otherwise **B**. All eligibility and refund rules are **UNKNOWN**.
- **Approval authority:** Financial and legal/judicial authority. **UNKNOWN.**

### FIN-04 — Receipts, format, and financial-record retention

- **Why it matters:** Receipt format and retention affect legal evidence, printing, access, and backup
  requirements.
- **Options and technical consequences:**
  - **A — System-generated receipts:** Store immutable receipt numbers/content and support authorized
    reprint/download; requires receipt confidentiality and retention controls.
  - **B — Manual receipt process:** Record a reference to an external receipt; less application work
    but requires external custody and reconciliation.
  - **C — No receipt module:** Defer with an approved scope limitation; financial records remain
    incomplete.
- **Court levels affected:** DC, RC, CA, and SC-I.
- **Recommended option:** Technically prefer **A** with immutable receipts and approved retention.
  Receipt format and retention are **UNKNOWN**.
- **Approval authority:** Financial administration and records/legal authority. **UNKNOWN.**

### FIN-05 — Manual versus electronic payment integration

- **Why it matters:** Determines whether RCMS only records payments or integrates with an external
  payment provider.
- **Options and technical consequences:**
  - **A — Manual recording:** Staff enter approved payment references and amounts; no provider
    dependency but requires reconciliation controls.
  - **B — Electronic provider integration:** Add provider callbacks/reconciliation and secure secrets;
    requires provider selection, webhooks/signature verification, and failure handling.
  - **C — Hybrid:** Manual recording initially with a provider interface for later approved integration;
    preserves flexibility but requires an extensible payment model.
- **Court levels affected:** DC, RC, CA, and SC-I.
- **Recommended option:** Technically prefer **C** or **A** initially; do not select a provider without
  approval. Payment channel is **UNKNOWN**.
- **Approval authority:** Financial administration, security, and technical architecture. **UNKNOWN.**

### FIN-06 — Accounting model and reconciliation

- **Why it matters:** Determines whether a simple payment ledger is sufficient or a full double-entry
  accounting model is required.
- **Options and technical consequences:**
  - **A — Append-only operational ledger:** Record assessments, payments, allocations, waivers, and
    refunds with derived balances and reconciliation; sufficient for court operations if approved.
  - **B — Full double-entry accounting:** Add account mappings and balanced entries; more financial
    controls and reporting but substantially larger design.
  - **C — External finance system:** RCMS stores references only; requires integration and authority
    boundaries.
- **Court levels affected:** DC, RC, CA, and SC-I.
- **Recommended option:** Technically prefer **A** unless the financial authority requires **B**.
  Accounting requirements are **UNKNOWN**.
- **Approval authority:** Financial administration and technical architecture. **UNKNOWN.**

### FIN-07 — Finance roles and duty separation

- **Why it matters:** Receipt, assessment, waiver, refund, and reconciliation duties should not be
  silently combined with system administration or judicial roles.
- **Options and technical consequences:**
  - **A — Dedicated finance role:** Clear separation but new provisioning and role administration.
  - **B — Scoped existing roles:** Assign court admin/clerk/chief justice narrowly defined finance
    permissions with independent reconciliation; avoids new roles but needs careful matrix design.
  - **C — System administrator finance access:** Centralizes operations but weakens separation and is
    not recommended without explicit approval.
- **Court levels affected:** DC, RC, CA, and SC-I.
- **Recommended option:** Technically prefer **B** with independent reconciliation, or **A** if the
  institution requires a separate finance function. Role mapping is **UNKNOWN**.
- **Approval authority:** Court/financial administration and security. **UNKNOWN.**

### FIN-08 — Financial data access and reporting

- **Why it matters:** Financial records may contain payer identities and amounts and must not leak
  across courts or into public reports.
- **Options and technical consequences:**
  - **A — Court-scoped staff access:** Limit detail to authorized court/finance roles and apply case
    confidentiality; supports operations with strict negative tests.
  - **B — Regional/national oversight:** Add explicit oversight scopes with sealed/financial exclusions;
    requires delegation and audit.
  - **C — Aggregate/public reporting:** Expose only approved aggregates; requires a separate public
    dataset decision and formula-injection/redaction controls.
- **Court levels affected:** DC, RC, CA, and SC-I; SC-E has no assumed financial reporting.
- **Recommended option:** Technically prefer **A**, with **B** only by explicit grant and **C** only
  after public-policy approval. Access policy is **UNKNOWN**.
- **Approval authority:** Financial administration, judicial/court administration, and data protection.
  **UNKNOWN.**

---

## 4. Technical architecture decisions

### TA-01 — Regional versus national/multi-region topology

- **Why it matters:** Determines court scope, data isolation, deployment topology, and whether national
  Supreme workflows can be supported.
- **Options and technical consequences:**
  - **A — Sool-only regional deployment:** Retain current regional scope; simplest but cannot claim a
    national internal Supreme workflow.
  - **B — National multi-region architecture:** Add region/court scopes and national authorization;
    larger data model, deployment, and testing effort.
  - **C — Phased national expansion:** Start regional and add national scope behind a feature gate;
    preserves flexibility but requires explicit migration and scope rules.
- **Court levels affected:** DC, RC, CA, SC-I, and SC-E.
- **Recommended option:** Technically prefer **C** if national scope is approved; otherwise **A** with
  the internal Supreme gap explicitly accepted. Topology is **UNKNOWN**.
- **Approval authority:** Technical architecture and court/judicial administration. **UNKNOWN.**

### TA-02 — Internal Supreme data model

- **Why it matters:** The current courts constraint and `supreme_court_external` enum cannot represent
  an internal Supreme workflow without a compatible design.
- **Options and technical consequences:**
  - **A — Distinct internal Supreme scope within the existing tier:** Add an internal scope/record and
    update constraints/shared types/routes; preserves SC-E and avoids a fifth court tier.
  - **B — Reuse SC-E for internal cases:** Would weaken external-only semantics and existing negative
    tests; not recommended.
  - **C — Separate parallel Supreme database:** Isolates national data but duplicates case/hearing/
    judgment models and integration complexity.
- **Court levels affected:** SC-I and SC-E, with source DC/RC/CA records.
- **Recommended option:** Technically prefer **A**. Exact enum/scope representation is **UNKNOWN** and
  depends on LJ-01/CA-02.
- **Approval authority:** Technical architecture with judicial/court administration approval.
  **UNKNOWN.**

### TA-03 — Shared rate-limit store

- **Why it matters:** Current limiter state is per process; multi-instance deployment needs shared
  behavior without weakening authentication controls.
- **Options and technical consequences:**
  - **A — Single instance with in-memory limiter:** Simplest deployment but does not support safe
    horizontal scaling.
  - **B — PostgreSQL-backed shared limiter:** Reuse existing database infrastructure; adds counter
    contention and failure-mode design.
  - **C — Redis or another shared store:** Scales well but adds infrastructure, secrets, availability,
    and operational dependencies.
- **Court levels affected:** All court levels and all API roles.
- **Recommended option:** Technically prefer **B** for a small deployment and **C** only if operational
  requirements justify it; single-instance **A** is a documented limitation. Store choice is **UNKNOWN**.
- **Approval authority:** Technical architecture and operations/security. **UNKNOWN.**

### TA-04 — Notification architecture and delivery provider

- **Why it matters:** Determines outbox reliability, provider dependencies, template handling, and
  failure behavior.
- **Options and technical consequences:**
  - **A — In-app notifications only:** No external provider; simplest and lowest disclosure risk but
    no email/SMS delivery.
  - **B — External email/SMS provider with transactional outbox:** Adds provider credentials, retries,
    dead-letter handling, templates, and data-residency controls.
  - **C — Hybrid in-app plus optional external channels:** Reuses one outbox and enables channels only
    after approval; more flexible but requires channel-specific configuration.
  - **D — Defer notifications with an approved scope waiver:** No notification module is delivered;
    requires a manual operational process and explicit incomplete-scope reporting, so full readiness
    cannot be claimed.
- **Court levels affected:** DC, RC, CA, and SC-I; SC-E alerts only to authorized referral handlers.
- **Recommended option:** Technically prefer **C** with in-app as the default and external channels
  disabled until approved. Provider/sender/failure policy is **UNKNOWN**.
- **Approval authority:** Technical architecture, security/data governance, and court administration.
  **UNKNOWN.**

### TA-05 — Backup format and database/document consistency

- **Why it matters:** API and scheduled backup paths currently differ; native `pg_dump` may not include
  filesystem documents, and restore ordering must support new FK tables.
- **Options and technical consequences:**
  - **A — JSON snapshot only:** Includes DB rows and document bytes in one envelope; simple restore but
    may be large and needs consistent reads.
  - **B — Native `pg_dump` plus separate document archive:** Efficient DB backup but requires a second
    document artifact, checksums, and coordinated restore.
  - **C — Unified format-aware backup contract:** Support approved formats with a manifest covering DB,
    documents, checksums, registry records, and off-site copy; recommended for all new modules.
- **Court levels affected:** All court levels; includes SC-I and SC-E referral/audit data.
- **Recommended option:** Technically prefer **C**, with a consistent database export/transaction
  strategy and FK-safe restore ordering. Format choice is **UNKNOWN**.
- **Approval authority:** Technical architecture and operations/security. **UNKNOWN.**

### TA-06 — Restore ordering, migration automation, and release tooling

- **Why it matters:** New tables and forward-only migrations need repeatable recovery and release
  controls.
- **Options and technical consequences:**
  - **A — Manual runbook:** Use documented backup/restore steps; low automation but higher operator
    error risk.
  - **B — Automated pre-migration backup and checksum verification:** Adds safety checks and release
    evidence; requires owner-only automation and failure handling.
  - **C — Full release pipeline:** Integrate build, migration, backup, restore drill, and rollback
    gates; greatest automation but more CI/operations design.
- **Court levels affected:** All court levels and every new schema module.
- **Recommended option:** Technically prefer **B**, progressing to **C** when CI is approved. Tooling
  choices are **UNKNOWN**.
- **Approval authority:** Technical architecture and operations. **UNKNOWN.**

### TA-07 — Registry data model, legacy backfill, and merge design

- **Why it matters:** Determines whether legacy text is preserved, how duplicates are handled, and how
  new normalized records relate to cases and hearings.
- **Options and technical consequences:**
  - **A — Normalized registry with review queue:** Create parties/representations/witnesses and link
    legacy text as unverified; preserves source data and avoids auto-merge.
  - **B — Direct backfill/merge:** Faster migration but risks incorrect identity merging and loss of
    source context.
  - **C — Separate registry with legacy text retained:** isolates new registries but may duplicate
    party data and require reconciliation.
- **Court levels affected:** DC, RC, CA, and SC-I; SC-E referral metadata as applicable.
- **Recommended option:** Technically prefer **A** with idempotent backfill and approved merge rules.
  Merge design is **UNKNOWN**.
- **Approval authority:** Technical architecture and court/data administration. **UNKNOWN.**

### TA-08 — Procedure persistence model

- **Why it matters:** Determines whether procedural state is stored alongside existing judgments and
  documents or in a separate model.
- **Options and technical consequences:**
  - **A — Reuse judgments/documents plus procedural state tables:** Preserves judicial/document
    boundaries and minimizes duplication; requires careful state/role rules.
  - **B — Separate procedure database/model:** Greater isolation but duplicates case/document/judgment
    relationships and integration complexity.
  - **C — Generic JSON workflow records:** Flexible but weaker querying, constraints, and reporting.
- **Court levels affected:** DC, RC, CA, and SC-I.
- **Recommended option:** Technically prefer **A**. Final persistence design is **UNKNOWN** pending
  LJ-04/LJ-05/LJ-06.
- **Approval authority:** Technical architecture and legal/judicial workflow owners. **UNKNOWN.**

### TA-09 — Jurisdiction rule-engine implementation

- **Why it matters:** Determines how approved rules are versioned, evaluated, and overridden.
- **Options and technical consequences:**
  - **A — Versioned database rules with dry-run evaluation:** Supports effective dates, precedence,
    and audit; more schema and test work.
  - **B — Static configuration:** Simpler deployment but weaker history and institutional change
    control.
  - **C — Manual rules only:** No automated evaluation; avoids rule-engine complexity but leaves the
    jurisdiction gap open.
- **Court levels affected:** DC, RC, CA, and SC-I if approved; SC-E excluded unless separately approved.
- **Recommended option:** Technically prefer **A** with fail-closed unknown handling. Rule content and
  implementation remain **UNKNOWN**.
- **Approval authority:** Technical architecture and legal/judicial policy owners. **UNKNOWN.**

### TA-10 — General case-transfer model

- **Why it matters:** Determines whether transfers use a dedicated state/history model or the generic
  case update path.
- **Options and technical consequences:**
  - **A — Dedicated transfer state and history:** Supports request/approval/completion, from/to court,
    reasons, and dependent-proceeding rules; requires new tables and atomic transactions.
  - **B — Generic `cases.court_id` update:** Smaller initial change but lacks controlled history and
    authorization; not recommended.
  - **C — External/manual transfer process:** RCMS records only a reference; reduces application scope
    but leaves operational reconciliation outside the system.
- **Court levels affected:** DC, RC, CA, and SC-I; SC-E referrals remain separate.
- **Recommended option:** Technically prefer **A**. Transfer policy remains **UNKNOWN**.
- **Approval authority:** Technical architecture and legal/judicial/court administration. **UNKNOWN.**

### TA-11 — Generic case PATCH compatibility and hardening

- **Why it matters:** Removing direct court/status mutation may affect existing UI callers; leaving it
  unchanged preserves a risky path.
- **Options and technical consequences:**
  - **A — Harden with a breaking contract change:** Remove court/status fields and update all callers;
    safest long-term but requires coordinated frontend/API migration.
  - **B — Compatibility adapter:** Accept legacy fields but route them through authorized dedicated
    workflows; preserves compatibility with additional validation complexity.
  - **C — Leave current behavior:** Avoids immediate change but leaves the source-inspection risk
    unresolved.
- **Court levels affected:** DC, RC, CA, and SC-I.
- **Recommended option:** Technically prefer **A** after a caller inventory, or **B** if compatibility
  is mandatory. Exploitability and caller impact require P1 tests; no runtime failure is asserted.
- **Approval authority:** Technical architecture and security/court administration. **UNKNOWN.**

### TA-12 — Data classification and historical DEMO flags

- **Why it matters:** Current write/report paths hard-code demo classification, which can mislabel real
  records and weaken the production gate.
- **Options and technical consequences:**
  - **A — Environment-derived classification with child inheritance:** New records are classified by
    server environment and child records inherit it; reports become data-aware, with historical review.
  - **B — Manual historical review/backfill:** Correct existing rows individually; safer for evidence
    but operationally heavy.
  - **C — Retain hard-coded labels:** Avoids code change but leaves real-data misclassification and
    gate gaps unresolved.
- **Court levels affected:** All court levels and all record types.
- **Recommended option:** Technically prefer **A** plus **B** for historical rows; never bulk-flip
  flags without review. Classification policy is **UNKNOWN**.
- **Approval authority:** Technical architecture, data governance, and court administration.
  **UNKNOWN.**

### TA-13 — Owner-only backup maintenance architecture

- **Why it matters:** Current backup API uses an owner pool; request-path owner credentials should be
  isolated where possible.
- **Options and technical consequences:**
  - **A — Direct owner-pool API backup:** Smallest change but broadens owner credential exposure in the
    request path.
  - **B — Isolated maintenance worker/CLI:** API enqueues an audited request; owner credentials remain
    in a separate maintenance context, with more infrastructure design.
  - **C — Operator-only CLI:** Removes browser backup creation but changes existing settings workflow
    and requires an operator process.
- **Court levels affected:** All court levels and all backup contents.
- **Recommended option:** Technically prefer **B**, with **C** if the existing API must be retired.
  Architecture choice is **UNKNOWN**.
- **Approval authority:** Technical architecture and security/operations. **UNKNOWN.**

### TA-14 — Reporting and saved-report definitions

- **Why it matters:** Determines whether new module reports extend existing reports or require saved
  report definitions/external BI.
- **Options and technical consequences:**
  - **A — Extend existing dashboard/report queries:** Reuses current UI/API and scoped filtering; may
    become complex as modules grow.
  - **B — Saved report definitions:** Adds configurable report catalog/versioning and authorization;
    more schema and UI work.
  - **C — External BI/export pipeline:** Offloads reporting but requires secure export, identity, and
    data-governance integration.
- **Court levels affected:** DC, RC, CA, and SC-I; SC-E referral metrics only if approved.
- **Recommended option:** Technically prefer **A** initially, with **B** when configurable reporting is
  approved. Reporting design is **UNKNOWN**.
- **Approval authority:** Technical architecture and court/administrative reporting owners. **UNKNOWN.**

### TA-15 — Numbering and concurrency controls

- **Why it matters:** Supreme referral numbering currently uses `COUNT(*)`, and appeal transfer history
  and court updates are separate; financial and transfer numbering will add similar concurrency risks.
- **Options and technical consequences:**
  - **A — Database-backed serialization and unique constraints:** Use advisory locks/sequences plus
    unique constraints and atomic transactions; strongest consistency for the existing PostgreSQL model.
  - **B — Application-level MAX/count allocation:** Smaller change but race-prone and not recommended.
  - **C — External numbering service:** Centralizes allocation but adds availability and integration
    dependencies.
- **Court levels affected:** DC, RC, CA, SC-I, and SC-E referrals; financial numbering in all levels.
- **Recommended option:** Technically prefer **A** and add concurrent referral/transfer/payment tests.
  Exact allocation mechanism is **UNKNOWN**.
- **Approval authority:** Technical architecture and security. **UNKNOWN.**

---

## 5. Security and data governance decisions

### SG-01 — Data access, confidentiality, and oversight enforcement

- **Why it matters:** New registries, financial records, procedures, transfers, reports, and
  notifications must preserve court scope and sealed-case restrictions.
- **Options and technical consequences:**
  - **A — Existing role/court/confidentiality model:** Reuse current guards and grants; least change
    but no configurable auditor.
  - **B — Configurable scoped grants:** Add time-bound auditor/grant records with default-deny sealed
    access; more administration and testing.
  - **C — Broader regional/national read access:** Simpler queries but unacceptable without explicit
    legal authorization and may expose sealed content.
- **Court levels affected:** DC, RC, CA, and SC-I; SC-E referral metadata according to approved policy.
- **Recommended option:** Technically prefer **A** as the baseline and **B** only after approval, with
  default-deny confidential access. Access policy is **UNKNOWN**.
- **Approval authority:** Judicial/court administration and data-protection authority. **UNKNOWN.**

### SG-02 — Public API and export exposure

- **Why it matters:** Determines whether any API/export can be accessed without a staff session and
  which fields may be exposed.
- **Options and technical consequences:**
  - **A — Authenticated staff API only:** Preserves current access model and simplest confidentiality.
  - **B — Limited read-only public API:** Requires a minimal approved dataset, authentication or
    anonymous policy, rate limiting, redaction, and public negative tests.
  - **C — Broad public exports:** Highest disclosure and retention risk; not recommended without
    explicit legal/privacy approval.
- **Court levels affected:** DC, RC, CA, SC-I, and SC-E metadata.
- **Recommended option:** Technically prefer **A** until **B** is specifically approved. Public API
  scope is **UNKNOWN**.
- **Approval authority:** Legal/judicial, privacy/data protection, and court administration.
  **UNKNOWN.**

### SG-03 — DPIA, data residency, and real-data accreditation

- **Why it matters:** Real case, party, witness, financial, and audit data cannot be loaded into an
  unaccredited environment.
- **Options and technical consequences:**
  - **A — Fictitious UAT only:** Use synthetic data until accreditation; safest and aligns with current
    staging guidance but does not authorize real-data use.
  - **B — Accredited staging with real data:** Requires DPIA, residency, access, retention, incident,
    and operator approvals plus deployment controls.
  - **C — Direct production real-data use:** Highest risk and not recommended without full accreditation
    and go/no-go approval.
- **Court levels affected:** All court levels and all data classes, including SC-I/SC-E.
- **Recommended option:** Technically prefer **A** until **B** is explicitly approved. Accreditation and
  residency are **UNKNOWN**.
- **Approval authority:** Data-protection/legal authority, court administration, security, and
  operations. **UNKNOWN.**

### SG-04 — Retention, legal hold, archives, and audit-export retention

- **Why it matters:** Existing retention values and audit/archive rules are not legal approval and may
  need to change for new financial, registry, notification, and Supreme records.
- **Options and technical consequences:**
  - **A — Approved retention schedule:** Version retention/legal-hold rules by record class and court;
    requires lifecycle jobs, legal holds, and restore handling.
  - **B — Retain current values with legal review:** Lower change but may not satisfy approved rules or
    new record types.
  - **C — Custom retention by institution:** Supports different policies but increases configuration and
    audit complexity.
- **Court levels affected:** DC, RC, CA, SC-I, and SC-E referral/archive records.
- **Recommended option:** Technically prefer **A** after legal approval; do not infer retention periods.
  Schedule and legal holds are **UNKNOWN**.
- **Approval authority:** Legal/judicial, records management, and data-protection authority. **UNKNOWN.**

### SG-05 — Notification recipient, consent, and content governance

- **Why it matters:** Controls whether notifications disclose case, witness, party, or financial data.
- **Options and technical consequences:**
  - **A — Staff-only redacted alerts:** Default safe option with authenticated links and no sensitive
    message body.
  - **B — Approved external recipients:** Adds verified contacts, consent, recipient scoping, and
    redacted templates; requires legal/privacy approval.
  - **C — Detailed external alerts:** Highest disclosure risk and not recommended without explicit
    authorization.
- **Court levels affected:** DC, RC, CA, SC-I, and SC-E referral handlers.
- **Recommended option:** Technically prefer **A**, with **B** only after recipient/content approval.
  Consent and content rules are **UNKNOWN**.
- **Approval authority:** Legal/judicial and data-protection authority; court administration for
  recipients. **UNKNOWN.**

### SG-06 — MFA, SSO, and password/MFA recovery policy

- **Why it matters:** Current TOTP is readiness only; recovery and role enforcement affect account
  takeover and availability.
- **Options and technical consequences:**
  - **A — Local passwords with role-based MFA:** Require MFA for approved privileged roles and add
    recovery/reset flows; limits identity-provider dependency.
  - **B — MFA for all users plus SSO/OIDC:** Stronger identity control but requires provider integration,
    secrets, user lifecycle, and recovery design.
  - **C — Password-only:** Simplest but leaves privileged accounts exposed; not recommended for
    production without an approved risk acceptance.
- **Court levels affected:** All court levels and all roles, including SC-I national officers.
- **Recommended option:** Technically prefer **A** as a phased baseline and **B** if institutional
  identity requirements justify it. MFA/SSO scope and recovery durations are **UNKNOWN**.
- **Approval authority:** Security, court administration, and legal/privacy authority as applicable.
  **UNKNOWN.**

### SG-07 — Secrets and cryptographic key custody

- **Why it matters:** Session, audit, backup, MFA, provider, and database secrets need custody and
  rotation without exposing judicial data.
- **Options and technical consequences:**
  - **A — Environment files:** Simple but weaker custody, rotation, and access control.
  - **B — Secrets manager/HSM with key versioning and escrow:** Stronger custody and rotation; requires
    provider integration and recovery procedures.
  - **C — Shared/demo secrets:** Not acceptable for production and must remain blocked.
- **Court levels affected:** All court levels and every stored data class.
- **Recommended option:** Technically prefer **B** for production; **A** only for isolated non-production
  test environments. Custody provider is **UNKNOWN**.
- **Approval authority:** Security and operations, with data-protection oversight. **UNKNOWN.**

### SG-08 — Trusted proxy, client IP attribution, and log governance

- **Why it matters:** Raw forwarding headers can affect audit/login IP attribution and throttling if
  ingress is not controlled.
- **Options and technical consequences:**
  - **A — Trusted ingress with consistent Express proxy handling:** Uses the configured proxy chain and
    tests spoofed headers; preserves useful audit IPs.
  - **B — Ignore client IP in audit/logging:** Reduces spoofing impact but loses forensic context and
    may weaken throttling.
  - **C — Trust raw headers directly:** Not recommended because it permits spoofing.
- **Court levels affected:** All court levels and all API traffic.
- **Recommended option:** Technically prefer **A**, with **B** only if IP attribution is not required.
  Ingress design is **UNKNOWN**.
- **Approval authority:** Security and operations. **UNKNOWN.**

### SG-09 — Audit WORM/SIEM export and retention

- **Why it matters:** Signed exports exist, but external tamper-evident delivery and retention are not
  deployed.
- **Options and technical consequences:**
  - **A — Manual signed export and offline verification:** Uses current capability; requires operator
    process and storage custody.
  - **B — Scheduled object-lock/WORM delivery:** Adds scheduled export, immutable retention, and
    verification; requires object-storage approval.
  - **C — SIEM ingestion:** Provides centralized monitoring but requires provider, signature validation,
    network, and data-governance controls.
- **Court levels affected:** All court levels and all audit data, including SC-I/SC-E.
- **Recommended option:** Technically prefer **B** or **C** after provider approval; **A** is a temporary
  control. Delivery and retention choices are **UNKNOWN**.
- **Approval authority:** Security, data protection, and operations. **UNKNOWN.**

### SG-10 — RPO/RTO, backup retention, and key escrow

- **Why it matters:** Recovery objectives and backup/key retention determine whether disaster recovery
  is acceptable; existing runbook values are proposals, not approvals.
- **Options and technical consequences:**
  - **A — Approve custom RPO/RTO and retention:** Requires timed restore tests, remote copies, key
    escrow, and operational ownership.
  - **B — Retain existing proposed targets pending measurement:** Lower immediate decision effort but
    does not prove they are met.
  - **C — Managed disaster-recovery service:** May reduce operational burden but adds provider,
    residency, cost, and integration decisions.
- **Court levels affected:** All court levels and all backup/audit/document data.
- **Recommended option:** Technically prefer **A** with measured restore evidence; do not treat existing
  values as approved. Targets and retention are **UNKNOWN**.
- **Approval authority:** Administration/operations, security, data protection, and judicial owners as
  applicable. **UNKNOWN.**

### SG-11 — Registry PII encryption, merge, and redaction

- **Why it matters:** Party, lawyer, witness, and contact data require field-level protection and safe
  duplicate handling.
- **Options and technical consequences:**
  - **A — Field-level encryption plus masked display:** Protects sensitive identifiers while allowing
    authorized search; requires key management and query design.
  - **B — Encrypt the whole registry:** Simpler confidentiality boundary but reduces flexible search and
    may increase backup/restore complexity.
  - **C — Plaintext with UI masking only:** Not sufficient for sensitive identifiers and is not
    recommended.
- **Court levels affected:** DC, RC, CA, and SC-I; SC-E referral people only under approved policy.
- **Recommended option:** Technically prefer **A** with approved merge/redaction rules. Identifier and
  encryption requirements are **UNKNOWN**.
- **Approval authority:** Data protection/security and court administration; legal authority for legal
  roles. **UNKNOWN.**

### SG-12 — Waiver and incident governance

- **Why it matters:** Deployment and UAT may require waivers; they must not silently become accepted
  security or legal gaps.
- **Options and technical consequences:**
  - **A — No waivers for complete RCMS:** Requires all decisions/tests closed; strongest completion
    standard.
  - **B — Time-bound, named-owner waivers:** Allows phased delivery with expiry, risk owner, remediation,
    and explicit incomplete-scope reporting.
  - **C — Informal acceptance:** Not recommended because it hides unresolved legal/security/deployment
    risk.
- **Court levels affected:** All court levels, including SC-I/SC-E and public/data-access scope.
- **Recommended option:** Technically prefer **A** for a complete-RCMS declaration; use **B** only for a
  formally approved phased release. Waiver policy is **UNKNOWN**.
- **Approval authority:** Joint judicial, administrative, security, operations, and data-protection
  owners as applicable. **UNKNOWN.**

---

## 6. Deployment decisions

### DEP-01 — Host, topology, image, and dependency pinning

- **Why it matters:** The Docker/Compose stack is prepared but not executed; host and image choices affect
  availability, security, and reproducibility.
- **Options and technical consequences:**
  - **A — Single self-hosted VPS with pinned images:** Simpler operations but host loss and mutable
    dependency risk; use digest pinning and backups.
  - **B — Managed/multi-service deployment:** Better isolation/availability but adds providers, network,
    secrets, and cost decisions.
  - **C — Phased staging then production:** Allows verification before production but requires separate
    environments and configuration control.
- **Court levels affected:** All court levels and SC-I/SC-E data.
- **Recommended option:** Technically prefer **C** with digest-pinned images; host/provider choice is
  **UNKNOWN**.
- **Approval authority:** Operations and technical architecture, with security review. **UNKNOWN.**

### DEP-02 — Network, DNS, and TLS exposure

- **Why it matters:** Determines whether the application is public, VPN-only, or hybrid and how HTTPS,
  HSTS, and port exposure are verified.
- **Options and technical consequences:**
  - **A — Public HTTPS:** Requires DNS, ports 80/443, certificate issuance, and external monitoring;
    broad access but standard web exposure.
  - **B — VPN/private access:** Reduces internet exposure but requires network/client configuration and
    may affect public portal options.
  - **C — Hybrid public staff/VPN administration:** Separates exposure but adds routing and access
    complexity.
- **Court levels affected:** All court levels and any future public portal.
- **Recommended option:** Technically prefer **A** for a staff web application with strict access controls,
  or **B** if policy requires it. Network choice is **UNKNOWN**.
- **Approval authority:** Operations, security, and court administration. **UNKNOWN.**

### DEP-03 — Production PostgreSQL topology

- **Why it matters:** Determines TLS, high availability, runtime-role management, backup, and recovery.
- **Options and technical consequences:**
  - **A — Self-hosted PostgreSQL:** Reuses current deployment model but requires backup, HA, TLS, and
    recovery operations.
  - **B — Managed PostgreSQL with TLS:** Reduces some operational burden but adds provider, residency,
    cost, and runtime-role configuration decisions.
  - **C — Hybrid managed primary with self-hosted fallback:** Adds failover complexity and requires
    tested replication/restore procedures.
- **Court levels affected:** All court levels and all data classes.
- **Recommended option:** Technically prefer **B** for production if approved, with **A** only after
  operational controls are proven. Database topology is **UNKNOWN**.
- **Approval authority:** Operations and technical architecture/security. **UNKNOWN.**

### DEP-04 — Remote backup and audit-delivery infrastructure

- **Why it matters:** Local off-host copies are not proof of geographic off-site replication or WORM/SIEM
  delivery.
- **Options and technical consequences:**
  - **A — Local separate backup directory plus manual export:** Lowest infrastructure change but does
    not meet true off-site/WORM requirements.
  - **B — S3-compatible immutable backup plus object-lock audit export:** Adds provider, credentials,
    lifecycle, checksum, and restore verification.
  - **C — SIEM/managed backup services:** Centralizes operations but adds provider, residency, cost, and
    integration dependencies.
- **Court levels affected:** All court levels, including SC-I/SC-E and all documents/audit records.
- **Recommended option:** Technically prefer **B** after provider approval; use **A** only as a temporary
  control. Infrastructure choice is **UNKNOWN**.
- **Approval authority:** Operations, security, and data protection. **UNKNOWN.**

### DEP-05 — Single-instance versus multi-instance deployment

- **Why it matters:** Determines shared rate limiting, session/audit behavior, availability, and failure
  handling.
- **Options and technical consequences:**
  - **A — Single application instance:** Simplest and matches current limiter limitation; downtime and
    scaling constraints remain.
  - **B — Multiple instances with shared PostgreSQL limiter:** Adds shared counter design and failover
    testing while reusing DB infrastructure.
  - **C — Multiple instances with Redis/other shared limiter:** Adds infrastructure but supports
    independent scaling and availability design.
- **Court levels affected:** All court levels and all API users.
- **Recommended option:** Technically prefer **A** for initial staging and **B/C** only when scaling is
  approved. Topology is **UNKNOWN**.
- **Approval authority:** Operations and technical architecture/security. **UNKNOWN.**

### DEP-06 — Identity-provider deployment

- **Why it matters:** Determines whether accounts remain local or use SSO/OIDC and how recovery and
  lifecycle are operated.
- **Options and technical consequences:**
  - **A — Local accounts with MFA/recovery:** Reuses current user model and adds recovery flows; no
    external identity dependency.
  - **B — SSO/OIDC with local fallback:** Adds provider integration, mapping, session, and recovery
    design; may simplify institutional identity management.
  - **C — External identity-only:** Removes local password recovery but creates provider dependency and
    access-recovery risks.
- **Court levels affected:** All court levels and roles, including SC-I officers.
- **Recommended option:** Technically prefer **A** initially and **B** if approved; identity choice and
  recovery policy are **UNKNOWN**.
- **Approval authority:** Security, court administration, and operations. **UNKNOWN.**

### DEP-07 — Monitoring and log shipping

- **Why it matters:** Determines how outages, backup age, outbox failures, and security events are
  detected without exposing case data in logs.
- **Options and technical consequences:**
  - **A — External health probe and restricted stdout logs:** Minimal infrastructure but limited
    detection and retention controls.
  - **B — Metrics/logs with backup-age and outbox alerts:** Adds monitoring and alert tests while keeping
    sensitive payloads out of logs.
  - **C — Managed observability/SIEM:** Centralizes operations but adds provider, cost, residency, and
    data-governance decisions.
- **Court levels affected:** All court levels and all operational data.
- **Recommended option:** Technically prefer **B**, with **C** if centralized monitoring is approved.
  Monitoring choice is **UNKNOWN**.
- **Approval authority:** Operations and security/data protection. **UNKNOWN.**

### DEP-08 — CI and browser validation matrix

- **Why it matters:** Current browser evidence is Chromium-only and not GitHub-hosted CI; deployment
  confidence depends on the approved matrix.
- **Options and technical consequences:**
  - **A — Manual local Chromium runs:** Lowest CI change but does not provide repeatable hosted evidence
    or other browser coverage.
  - **B — Hosted CI with Chromium:** Adds repeatable integration/E2E evidence but leaves Firefox/WebKit
    unverified.
  - **C — Hosted CI with Chromium, Firefox, and WebKit:** Broadest browser coverage but requires browser
    provisioning, runtime cost, and flaky-test handling.
- **Court levels affected:** All court levels and every new UI workflow.
- **Recommended option:** Technically prefer **C** before wide rollout; **B** is an intermediate gate.
  CI/browser choice is **UNKNOWN**.
- **Approval authority:** Engineering and operations/security. **UNKNOWN.**

### DEP-09 — UAT data and accreditation

- **Why it matters:** Determines whether UAT uses fictitious records or real case data and what
  accreditation is required.
- **Options and technical consequences:**
  - **A — Fictitious UAT only:** Safest and consistent with current staging guidance; real-data use remains
    unauthorized.
  - **B — Accredited real-data staging:** Requires DPIA, residency, access, retention, incident, and
    operator approvals before loading data.
  - **C — Direct production real-data UAT:** Highest risk and not recommended without full go/no-go
    approval.
- **Court levels affected:** All court levels, including SC-I/SC-E.
- **Recommended option:** Technically prefer **A** until **B** is approved. Accreditation is **UNKNOWN**.
- **Approval authority:** Data protection/legal, judicial/court administration, security, and operations.
  **UNKNOWN.**

### DEP-10 — Disaster-recovery and rollback rehearsal

- **Why it matters:** Determines whether recovery and rollback are proven by a tabletop, timed restore,
  or managed DR capability.
- **Options and technical consequences:**
  - **A — Tabletop procedure:** Lowest disruption but does not measure actual RTO/RPO or restore
    correctness.
  - **B — Timed fresh-database restore and live rollback rehearsal:** Produces measured evidence but
    requires maintenance windows and isolated infrastructure.
  - **C — Managed DR/failover:** May reduce operational burden but adds provider and integration
    decisions.
- **Court levels affected:** All court levels and all stored data.
- **Recommended option:** Technically prefer **B** before production; **C** if approved. Recovery and
  rollback approach is **UNKNOWN**.
- **Approval authority:** Operations, technical architecture, security, and judicial/data owners as
  applicable. **UNKNOWN.**

### DEP-11 — Final go/no-go and waiver approval

- **Why it matters:** Determines who accepts residual legal, security, operational, and functional gaps
  and whether a phased release may proceed.
- **Options and technical consequences:**
  - **A — Joint full go/no-go:** Requires all technical, legal, administrative, security, operations, and
    data-protection approvals; strongest completion gate.
  - **B — Phased approval with named waivers:** Allows limited release with owner, expiry, remediation,
    and explicit incomplete scope.
  - **C — Administrative-only approval:** Faster but insufficient where judicial/legal/security/data
    authority is required.
- **Court levels affected:** All court levels and SC-I/SC-E scope.
- **Recommended option:** Technically prefer **A** for complete RCMS and **B** only for an explicitly
  approved phased release. Approval authority and waivers are **UNKNOWN**.
- **Approval authority:** Joint judicial, court/financial administration, security, operations, and
  data-protection owners as applicable. **UNKNOWN.**

---

## 7. Roadmap source coverage map

This map shows that the bundled roadmap items and deployment checklist items are represented above.
It is a traceability aid, not an additional approval.

| Roadmap reference | Approval register entries |
|---|---|
| T1 — regional/national topology | TA-01, DEP-01, DEP-03, DEP-05 |
| T2 — shared rate-limit store | TA-03, DEP-05 |
| T3 — notification providers/sender/residency/failure policy | TA-04, SG-05, SG-07, DEP-04, DEP-07 |
| T4 — object storage, WORM/SIEM, secrets, monitoring, key custody | SG-07, SG-09, DEP-04, DEP-07 |
| T5 — backup formats and DB/document consistency | TA-05, TA-06, DEP-04, DEP-10 |
| T6 — internal Supreme data model/national authority | TA-02, CA-02, LJ-01, LJ-02 |
| T7 — registry identifiers/merge/redaction | TA-07, SG-11, CA-04 |
| T8 — permission names/role mappings/new roles | CA-01, CA-02, CA-04, CA-05, CA-06, FIN-07 |
| T9 — manual versus electronic payments | FIN-05, FIN-06 |
| T10 — API/export/public exposure | SG-02, LJ-11, FIN-08 |
| T11 — restore ordering/migration automation/release tooling | TA-06, TA-05, DEP-10 |
| L1 — internal Supreme scope/intake/appeal/staff | LJ-01, LJ-02, CA-02, CA-03, TA-02 |
| L2 — jurisdiction rules/thresholds/override | LJ-03, TA-09 |
| L3 — civil procedures | LJ-04, CA-05, TA-08 |
| L4 — criminal procedures/bail/remand/roles/witnesses | LJ-05, LJ-07, CA-05, TA-08, SG-05 |
| L5 — other case types | LJ-06, CA-05, TA-08 |
| L6 — party/lawyer/witness roles and accounts | LJ-07, CA-04, SG-11 |
| L7 — fees/payments/waivers/receipts/authority | FIN-01 through FIN-08 |
| L8 — transfer authority/case number/proceedings | LJ-08, LJ-09, CA-06, TA-10 |
| L9 — notification recipients/content/consent/witnesses | LJ-10, SG-05 |
| L10 — confidentiality/retention/legal hold/archives/audit | SG-01, SG-04, CA-07, SG-09 |
| L11 — DPIA/residency/real data/public portal/incidents | SG-02, SG-03, LJ-11, DEP-09, SG-12 |
| L12 — MFA/SSO mandate and identity ownership | SG-06, DEP-06 |
| L13 — RPO/RTO/backup retention/recovery | SG-10, DEP-10 |
| S1 — hard-coded DEMO classification | TA-12 |
| S2 — generic case court/status mutation | TA-11, TA-10 |
| S3/S4 — referral numbering and appeal-transfer atomicity | TA-15, TA-10 |
| S5/S6 — backup formats, documents, restore ordering/consistency | TA-05, TA-06, DEP-04, DEP-10 |
| S7 — trusted proxy/IP attribution | SG-08, DEP-02 |
| D-01/D-02 — image/build/dependency review | DEP-01 |
| D-03 — DNS/TLS/network | DEP-02 |
| D-04 — secrets management | SG-07, DEP-01 |
| D-05 — production database/runtime role | DEP-03, TA-13 |
| D-06/D-07 — backup format/remote copy | TA-05, DEP-04, DEP-10 |
| D-08 — restore/migration recovery | TA-06, DEP-10 |
| D-09 — WORM/SIEM delivery | SG-09, DEP-04 |
| D-10 — shared rate limiting | TA-03, DEP-05 |
| D-11 — MFA/recovery/password reset | SG-06, DEP-06 |
| D-12 — monitoring/log shipping | DEP-07, SG-08 |
| D-13 — CI/browser matrix | DEP-08 |
| D-14/D-16 — data accreditation and four-level UAT | SG-03, DEP-09, CA-08 |
| D-15 — RPO/RTO measurement | SG-10, DEP-10 |
| D-17 — rollback/incident procedures | DEP-10, SG-12 |
| D-18 — final go/no-go and waivers | CA-08, SG-12, DEP-11 |

## 8. Approval status and next action

Every item in this register remains **UNKNOWN / approval required**. No legal rule, institutional
authority, fee, jurisdiction threshold, procedural step, public-data set, provider, infrastructure
choice, or deployment waiver has been selected by this document.

Before implementation, the responsible owners should record for each entry:

1. Selected option or an explicit decision to defer/out of scope.
2. Authoritative legal/administrative source where applicable.
3. Approval owner, date, and any conditions or expiry.
4. Resulting technical acceptance criteria and affected court levels.
5. Any approved waiver, including remediation owner and deadline.

**Planning-only document. No implementation is authorized. Stop and wait for approval.**
