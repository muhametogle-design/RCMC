# RCMS — Phase 2 P0 Decision Brief

| Field | Value |
|---|---|
| Purpose | Prioritize all 65 unresolved approval decisions before RCMS implementation |
| Implementation baseline reviewed | `arena/9601a3ea-rcmc` at `93c6c43f1fe4b43f5e3c2051151cee6d6f83695d` (PR #2) |
| Source documents | `docs/phase-2-implementation-roadmap.md`; `docs/phase-2-approval-decisions.md` |
| Status | Planning only; no decision is approved by this brief |
| Planning constraints | No application code, migrations, tests, configuration, branches, deployments, or infrastructure changes |

The source review uses the actual implementation snapshot at the commit above, not the empty `main`
checkout.

> **Authority limitation:** the source documents do not identify a specific Somali statute, court fee,
> jurisdiction threshold, procedural rule, or institutional office. Those values remain **UNKNOWN**.
> “Somali judicial or administrative authority” below means the responsible authority must be identified
> and must approve the relevant matter; this brief does not assert a legal requirement or invent an office.

## 1. Decision rules and priority groups

Each of the 65 register entries has one primary group. A conditional option inside a decision does not
remove the need to approve the base decision. “Latest approval required” is a deadline, not permission
to skip an earlier dependency.

| Group | Meaning | Count |
|---|---|---:|
| **A — Must be approved before any implementation** | Cross-phase scope, architecture, legal-authority, or security decisions that gate P0 design and safe P1/P2 implementation. P0 itself remains planning/design, not runtime authorization. | 18 |
| **B — Must be approved before their respective phase** | Module- or phase-specific decisions. Earlier non-domain planning and safety work may proceed only within approved boundaries; the relevant module cannot be implemented or activated until these are closed. | 28 |
| **C — Can be deferred until deployment** | Host, VPS, production infrastructure, monitoring, CI, and deployment-execution decisions. Related policy decisions in A/B still cannot be delegated to the deployment phase. | 11 |
| **D — Optional or conditional** | Features or expansions that require explicit institutional approval or may be excluded from the initial release. An unresolved optional feature remains excluded; any exclusion that affects completeness needs the applicable waiver/scope approval. | 8 |
| **Total** | Every register ID appears exactly once. | **65** |

**Roadmap phase key:** P0 = requirements/decision closure/design contracts; P1 = release safety/data
classification/transactions; P2 = security/backup/operations; P3 = registries; P4 = notifications/recovery;
P5 = finance; P6 = procedures; P7 = jurisdiction/general transfers; P8 = conditional internal Supreme
workflow; P9 = integrated UAT/deployment.

**Court-level key:** DC = District Court; RC = Regional Court; CA = Court of Appeal; SC-I = future internal
Supreme Court workflow only if nationally approved; SC-E = existing external Supreme Court referral
tracking. SC-I and SC-E are not additional court tiers.

## 2. Ten most critical decisions

These are the highest-impact P0 decisions, not a substitute for the phase-specific gates in §5.

| Rank | Critical decision | Why it is critical | Primary approval route |
|---:|---|---|---|
| 1 | **LJ-01 — Internal Supreme Court scope** | Determines whether a real internal national workflow exists or only external referral tracking; affects the four-tier claim and schema/scope design. | Formal judicial/institutional scope decision, then court administration and technical approval. |
| 2 | **LJ-03 — Jurisdiction rules, thresholds, and manual override** | Incorrect rules can assign cases to the wrong court; no Somali thresholds or criteria are supplied. | Legal/judicial rules plus court-administration override procedure. |
| 3 | **LJ-08 — General inter-court transfer authority and eligibility** | Determines who may move a case between courts and prevents appeal/referral rules from being reused blindly. | Legal/judicial authority plus court administration. |
| 4 | **CA-01 — Role and permission matrix** | The existing six roles do not represent every proposed finance, national Supreme, external, or auditor authority. | Court administration and judicial authority with security review. |
| 5 | **TA-01 — Regional versus national/multi-region topology** | Determines court scope, data isolation, and whether national Supreme workflow can be supported. | Technical architecture with court/judicial administration. |
| 6 | **TA-05 — Backup format and database/document consistency** | Inconsistent backup formats can lose documents, registry records, or audit history when new modules are added. | Technical architecture with operations/security. |
| 7 | **TA-11 — Generic case PATCH compatibility and hardening** | Source inspection shows a risky court/status mutation path; transfer and procedure work must not use it as a shortcut. | Technical architecture with security/court administration; focused tests required later. |
| 8 | **TA-12 — Data classification and historical DEMO flags** | Hard-coded classification can mislabel real records and weaken the production gate. | Technical architecture, data governance, and court administration. |
| 9 | **TA-15 — Numbering and concurrency controls** | Referral numbering and transfer/payment allocation need database-backed consistency under concurrency. | Technical architecture with security; financial authority for payment rules. |
| 10 | **SG-01 — Data access, confidentiality, and oversight enforcement** | Every new registry, financial, procedural, transfer, report, export, and notification path must preserve court and sealed-case restrictions. | Judicial/court administration and data-protection authority. |

Additional high-impact phase gates are **LJ-04/LJ-05** (civil/criminal procedures), **FIN-01** (fees and
financial authority), and **LJ-11/SG-02** (public portal/API policy). They are prioritized in their
respective groups below rather than being treated as optional legal content.

## 3. Somali judicial/administrative authority and coordinator authority

### 3.1 Decisions dependent on judicial or administrative authority

The following decisions require the responsible judicial, legal, financial, administrative, records, or
data-protection owner, or explicit co-approval from such an owner. The exact Somali institution and legal
basis are **UNKNOWN** and must be supplied by the project sponsor/institution.

| Authority route | Decision IDs | Coordinator’s role |
|---|---|---|
| **Formal judicial/legal/administrative decision; not coordinator-approved alone** | **LJ-01–LJ-11**; **CA-01–CA-08**; **FIN-01–FIN-08**; **SG-01–SG-06**; **SG-10**; **SG-12**; **DEP-09**; **DEP-11** | The coordinator may sequence, escalate, record evidence, and prepare options. The coordinator cannot supply legal rules, fees, jurisdiction, procedural authority, institutional roles, real-data accreditation, or residual-risk acceptance without the named owner. |
| **Technical decision with institutional/data co-approval** | **TA-01, TA-02, TA-04, TA-07, TA-08, TA-09, TA-10, TA-11, TA-12, TA-14**; **SG-07, SG-09, SG-11**; **DEP-02, DEP-04, DEP-06, DEP-07, DEP-10** | The coordinator may lead the engineering or operations work, but the named court/judicial/administrative/security/data-protection owners must approve the applicable policy or control. |
| **Coordinator-led technical/operations choice with named owner concurrence** | **TA-03, TA-05, TA-06, TA-13, TA-15**; **SG-08**; **DEP-01, DEP-03, DEP-05, DEP-08** | The coordinator may recommend and, within a delegated engineering/operations remit, approve the technical option. Technical architecture, operations, security, or engineering owners named in the register still need to concur; this is not institutional or legal approval. |

This partition covers all 65 IDs: 37 require formal institutional/joint approval, 18 require technical
selection with institutional/data co-approval, and 10 are coordinator-led technical/operations choices
with the stated owner concurrence. “Coordinator-led” never means unilateral approval of a legal or
institutional matter.

### 3.2 Practical coordinator approval checklist

Before recording a coordinator-level technical approval, the coordinator should confirm:

1. The selected option is technical/project management only and does not set a legal, fee, jurisdiction,
   procedural, institutional-role, public-data, or real-data rule.
2. The named technical, security, operations, court, financial, or data-protection owner has concurred.
3. The decision is consistent with the four court levels and does not activate SC-I without national
   approval.
4. The decision has an owner, date, conditions, and any required acceptance tests or waiver reference.

## 4. Four-tier court and Supreme Court safeguards

- Preserve exactly four court levels: **District Court, Regional Court, Court of Appeal, and Supreme
  Court**. An internal Supreme scope is a distinct scope/record within the Supreme tier, not a fifth tier.
- **SC-NAT-EXT / SC-E remains external referral tracking only.** It must not be converted into an internal
  case workflow or treated as proof of internal Supreme completion.
- The internal Supreme workflow (**SC-I**) remains conditional on appropriate national judicial approval.
  If LJ-01 is not approved, P8 remains blocked, the gap must be recorded, and full internal four-level
  readiness must not be declared.
- If internal Supreme administration is approved, **LJ-02, CA-02, and TA-02** must also be closed before
  P8 implementation/activation. Regional `chief_justice` authority must not silently become national
  authority.
- Existing upward appeal transfers and external Supreme referrals remain separate from a general
  inter-court case-transfer workflow. No general transfer to SC-E is assumed.
- No Somali legal requirement, jurisdiction limit, fee amount/currency, procedural deadline, bail/remand
  rule, retention period, or institutional decision is inferred by this brief.

## 5. All 65 decisions by priority group

### Group A — Must be approved before any implementation

### LJ-01 — Internal Supreme Court scope
- **Decision summary:** Decide whether RCMS includes an internal Supreme Court administration workflow or remains external-referral tracking only.
- **Why it matters:** It determines schema/scope, national authority, and whether four-level readiness can be claimed; the current Supreme record is external-only.
- **Who must approve:** Responsible legal/judicial authority for institutional scope; court administration and technical owners for implementation. Exact authority is **UNKNOWN**.
- **If unresolved:** P8 stays blocked; no internal Supreme workflow or conversion of SC-E is permitted, and architecture may require later rework.
- **Latest approval required:** P0, before any P1/domain implementation; P8 activation remains conditional.
- **Dependencies:** TA-01, TA-02, CA-02, LJ-02; CA-08 and SG-12 if internal scope is excluded.

### LJ-03 — Jurisdiction rules, thresholds, and manual override
- **Decision summary:** Approve case-type, subject-matter, amount/currency, territory, court-level, effective-date, and manual-override rules.
- **Why it matters:** Incorrect jurisdiction rules can assign cases to the wrong court; no thresholds or legal criteria are supplied.
- **Who must approve:** Legal/judicial authority for rules and court administration for override procedure; exact authority is **UNKNOWN**.
- **If unresolved:** Automated assignment and P7 activation remain blocked; unknown inputs must not silently select a court.
- **Latest approval required:** P0 policy/design gate; before P7 rule activation.
- **Dependencies:** TA-09, FIN-01 (currency), CA-01, LJ-06, TA-10.

### LJ-08 — General inter-court transfer authority and eligibility
- **Decision summary:** Define who may request/approve a general transfer and which courts, directions, and case states are eligible.
- **Why it matters:** Transfer authority affects judicial separation, cross-court access, and ongoing proceedings; appeal-transfer rules cannot be reused blindly.
- **Who must approve:** Legal/judicial authority for eligibility and court administration for workflow ownership.
- **If unresolved:** No general transfer workflow is activated; existing appeal transfers remain separate and generic case updates cannot be used as a workaround.
- **Latest approval required:** P0, before the transfer model and P7 activation.
- **Dependencies:** CA-06, LJ-09, TA-10, TA-11, and LJ-01 for any SC-I target.

### LJ-09 — Transfer case-number continuity and effects on existing proceedings
- **Decision summary:** Decide original-number retention or renumbering and the treatment of active hearings, judgments, appeals, documents, and archives after transfer.
- **Why it matters:** Silent renumbering or movement can break references, proceedings, and archive history.
- **Who must approve:** Legal/judicial authority with records administration for identifiers and archives.
- **If unresolved:** Transfers remain blocked or manually controlled; no automatic renumbering, dependent-proceeding movement, or P7 completion can be approved.
- **Latest approval required:** P0 design contract; before P7 activation.
- **Dependencies:** LJ-08, CA-06, TA-10, TA-15, SG-04.

### CA-01 — Role and permission matrix / need for new roles
- **Decision summary:** Approve role/permission mappings and whether dedicated finance, national Supreme, external, or auditor roles are required.
- **Why it matters:** The existing six roles do not explicitly represent every proposed authority; guessing mappings could over-grant access.
- **Who must approve:** Court administration and judicial authority with security review; financial administration for finance roles.
- **If unresolved:** Preserve the existing 36-permission matrix and grant no new privileges; dependent module role mappings remain blocked.
- **Latest approval required:** P0, before role/permission design or any new module.
- **Dependencies:** CA-02, CA-04, CA-05, CA-06, FIN-07, SG-01, TA-02.

### CA-06 — Transfer approval and duty separation
- **Decision summary:** Decide request/approval separation and authorized transfer duties.
- **Why it matters:** Transfer authorization affects cross-court access and the integrity of ongoing proceedings.
- **Who must approve:** Legal/judicial and court administration authority.
- **If unresolved:** General transfer activation remains blocked; dual-control and approval mappings cannot be finalized.
- **Latest approval required:** P0 with LJ-08/TA-10; before P7 activation.
- **Dependencies:** LJ-08, LJ-09, CA-01, TA-10, TA-15.

### CA-07 — Regional oversight and auditor access
- **Decision summary:** Decide existing oversight roles versus time-bound, scoped auditor grants, including sealed-case exclusions.
- **Why it matters:** Oversight or audit access must not bypass court scope or confidential-case restrictions.
- **Who must approve:** Judicial/court administration and data-protection authority.
- **If unresolved:** No new auditor grants are enabled; existing oversight only remains, and new access scenarios cannot be accepted.
- **Latest approval required:** P0 access policy; before any new grant or dependent module.
- **Dependencies:** SG-01, SG-04, CA-01, FIN-08.

### TA-01 — Regional versus national/multi-region topology
- **Decision summary:** Choose Sool-only regional scope, national/multi-region architecture, or a phased national expansion.
- **Why it matters:** Topology determines court scope, data isolation, deployment design, and whether national Supreme workflows can be supported.
- **Who must approve:** Technical architecture and court/judicial administration; operations for later deployment topology.
- **If unresolved:** National scope remains disabled; a regional-only system cannot claim an internal Supreme workflow, and later topology changes may be costly.
- **Latest approval required:** P0 architecture/scope decision; hosting selection remains in Group C.
- **Dependencies:** LJ-01, TA-02, CA-02, SG-03, DEP-01, DEP-03, DEP-05.

### TA-05 — Backup format and database/document consistency
- **Decision summary:** Approve supported backup formats and a consistent database, document-bytes, checksum, registry, and off-site-copy contract.
- **Why it matters:** Current backup paths differ, native `pg_dump` may not include filesystem documents, and new tables could be omitted or restored inconsistently.
- **Who must approve:** Technical architecture and operations/security.
- **If unresolved:** New domain schema should not proceed on an unverified backup contract; data-loss and recovery risks remain.
- **Latest approval required:** P0 design decision; verify in P1/P2 before new modules.
- **Dependencies:** TA-06, TA-13, SG-04, SG-10, DEP-04.

### TA-06 — Restore ordering, migration automation, and release tooling
- **Decision summary:** Approve restore dependency ordering, pre-migration backup/checksum automation, and the release/rollback tooling approach.
- **Why it matters:** New foreign-key relationships and forward-only migrations require repeatable recovery and release controls.
- **Who must approve:** Technical architecture and operations.
- **If unresolved:** New schema/release automation remains blocked; alphabetical restore ordering and manual-operator risk remain open.
- **Latest approval required:** P0 design contract; before P1 schema work and P2 automation.
- **Dependencies:** TA-05, TA-15, DEP-08, DEP-10, SG-10.

### TA-10 — General case-transfer model
- **Decision summary:** Choose a dedicated transfer state/history model, a controlled compatibility approach, or an explicitly manual/external process.
- **Why it matters:** A generic `cases.court_id` update lacks controlled history and target-court authorization; SC-E referrals are not general transfers.
- **Who must approve:** Technical architecture and legal/judicial/court administration.
- **If unresolved:** No general transfer implementation; direct court/status mutation is not an approved substitute and P7 remains blocked.
- **Latest approval required:** P0 model decision with LJ-08/LJ-09; before P1 hardening and P7 activation.
- **Dependencies:** LJ-08, LJ-09, CA-06, TA-11, TA-15.

### TA-11 — Generic case PATCH compatibility and hardening
- **Decision summary:** Decide whether to remove generic court/status fields through a coordinated contract change or route legacy fields through authorized dedicated workflows.
- **Why it matters:** Source inspection shows `court_id`/`status` accepted without explicit target-court or allowed-transition validation; caller impact requires testing, not an assumed exploit claim.
- **Who must approve:** Technical architecture and security/court administration.
- **If unresolved:** The source-inspection risk remains unresolved and transfer/procedure work cannot use generic PATCH as a shortcut.
- **Latest approval required:** P0 approach; before P1 changes.
- **Dependencies:** TA-10, TA-15, CA-01, CA-06; roadmap S2.

### TA-12 — Data classification and historical DEMO flags
- **Decision summary:** Approve environment-derived classification with child inheritance, data-aware reports, and individually reviewed historical DEMO remediation.
- **Why it matters:** Hard-coded write/report labels can misclassify real records and weaken the production data gate.
- **Who must approve:** Technical architecture, data governance, and court administration; data-protection/legal owners for classification policy.
- **If unresolved:** No real-data staging/production use; historical rows must not be bulk-flipped, and the P1/P2 safety gate remains open.
- **Latest approval required:** P0 policy and P1 implementation; before real data.
- **Dependencies:** SG-03, SG-04, SG-01, DEP-09; roadmap S1.

### TA-15 — Numbering and concurrency controls
- **Decision summary:** Approve database-backed serialization, unique constraints, and atomic allocation for referrals, transfers, appeals, and payments.
- **Why it matters:** Supreme referral numbering uses `COUNT(*)`, and appeal transfer history/current-court updates are separate; similar races can affect new financial/transfer records.
- **Who must approve:** Technical architecture and security; financial administration for payment rules.
- **If unresolved:** New numbering-dependent modules remain blocked; concurrent referral/transfer risks remain, and no new runtime failure is claimed without testing.
- **Latest approval required:** P0 approach; before P1 hardening and P5/P7 modules.
- **Dependencies:** TA-05, TA-06, TA-10, TA-11, FIN-02, FIN-05; roadmap S3/S4.

### SG-01 — Data access, confidentiality, and oversight enforcement
- **Decision summary:** Approve court/role/confidentiality/oversight rules for every new registry, financial, procedural, transfer, report, export, and notification path.
- **Why it matters:** New modules must preserve court scope and sealed-case restrictions, including reports and exports.
- **Who must approve:** Judicial/court administration and data-protection authority.
- **If unresolved:** No new data module or expanded export/reporting path; sealed access remains default-deny and broader access is blocked.
- **Latest approval required:** P0, before any domain implementation.
- **Dependencies:** CA-01, CA-07, SG-02, SG-04, SG-11, FIN-08, LJ-11.

### SG-03 — DPIA, data residency, and real-data accreditation
- **Decision summary:** Approve DPIA, residency, access, retention, incident, and real-data accreditation policy.
- **Why it matters:** Real case, party, witness, financial, and audit data cannot be loaded into an unaccredited environment.
- **Who must approve:** Data-protection/legal authority, court administration, security, and operations; exact authority is **UNKNOWN**.
- **If unresolved:** Fictitious UAT only; no real data, and residency/architecture may require redesign.
- **Latest approval required:** P0 policy gate; before any real data and environment-specific DEP-09 accreditation.
- **Dependencies:** SG-04, SG-02, TA-12, DEP-03, DEP-04, DEP-09, LJ-11, SG-12.

### SG-04 — Retention, legal hold, archives, and audit-export retention
- **Decision summary:** Approve a versioned retention, legal-hold, archive, and audit-export schedule by record class and court.
- **Why it matters:** Existing retention values are not legal approval, and new financial, registry, notification, and Supreme records need lifecycle rules.
- **Who must approve:** Legal/judicial, records management, and data-protection authority; no periods are inferred here.
- **If unresolved:** No new retention/lifecycle activation; archive/backup design remains incomplete and periods cannot be guessed.
- **Latest approval required:** P0 before schema/retention implementation; verify in P2/P9.
- **Dependencies:** SG-01, SG-03, SG-09, SG-10, FIN-04, TA-05, CA-07.

### SG-12 — Waiver and incident governance
- **Decision summary:** Approve the framework for named, time-bound waivers, incident ownership, remediation, and explicit incomplete-scope reporting.
- **Why it matters:** Prevents informal acceptance of legal, security, operational, or deployment gaps.
- **Who must approve:** Joint judicial, administrative, security, operations, and data-protection owners as applicable.
- **If unresolved:** No phased release or waiver is authorized; incomplete modules cannot be silently accepted and the full-scope gate remains open.
- **Latest approval required:** P0 framework; individual waivers at P9 through CA-08/DEP-11.
- **Dependencies:** CA-08, SG-03, SG-04, DEP-11, LJ-01, LJ-11, FIN-03.

### Group B — Must be approved before their respective phase

### LJ-04 — Civil procedural workflow content
- **Decision summary:** Approve civil pleadings, evidence, settlement, deadlines, required documents, steps, and role rules.
- **Why it matters:** These rules determine the civil state machine and stored data; no legal content is supplied.
- **Who must approve:** Legal/judicial authority with court administration for clerical steps.
- **If unresolved:** Specialized civil activation is blocked; generic handling requires explicit approval and the P6 gap remains.
- **Latest approval required:** P6, before procedure implementation/activation; design may be prepared in P0.
- **Dependencies:** CA-05, TA-08, LJ-06, LJ-07, P3 registries, SG-01.

### LJ-05 — Criminal procedural workflow content
- **Decision summary:** Approve charge-sheet, bail, remand, related-order, prosecution/defence, and witness-handling rules.
- **Why it matters:** These rules affect criminal-case validity, confidentiality, and judicial authority; no limits or deadlines are supplied.
- **Who must approve:** Legal/judicial authority.
- **If unresolved:** No automated criminal legal transitions; records-only or generic handling requires approval and P6 remains blocked.
- **Latest approval required:** P6, before criminal procedure implementation/activation.
- **Dependencies:** LJ-07, CA-05, TA-08, SG-01, SG-05.

### LJ-06 — Treatment of other supported case types
- **Decision summary:** Decide specialized, explicitly generic, or phased workflows for family, land/property, commercial, administrative, and personal-status cases.
- **Why it matters:** Existing `case_type` support does not by itself establish approved procedural readiness for every type.
- **Who must approve:** Legal/judicial authority and court administration.
- **If unresolved:** Each type remains without an approved specialized path; specialized activation and complete-scope claims are blocked unless waived.
- **Latest approval required:** P6; final scope at P9.
- **Dependencies:** CA-05, TA-08, LJ-03, CA-08.

### LJ-07 — Party roles, lawyer/advocate status, and witness legal handling
- **Decision summary:** Approve party-role catalogs, representation/licensing/verification, witness handling, and whether external people receive access.
- **Why it matters:** These rules determine registry fields, permissions, PII handling, and external-account exposure.
- **Who must approve:** Legal/judicial authority for legal roles/witness handling and court administration for registry operation.
- **If unresolved:** No normalized legal-role or external-account workflow; legacy text remains and affected P3/P6 functions are blocked.
- **Latest approval required:** P3 before registry design/backfill; revalidate for P6.
- **Dependencies:** CA-04, TA-07, SG-11, CA-05, LJ-10.

### LJ-10 — Notification recipients, content, consent, and witness sensitivity
- **Decision summary:** Decide staff-only versus external recipients, consent/contact use, and redacted message content.
- **Why it matters:** Notifications can disclose sealed case, party, witness, or financial information.
- **Who must approve:** Legal/judicial and privacy/data-protection authority; court administration for operational recipients.
- **If unresolved:** No external or detailed messages; staff-only redacted delivery requires explicit approval and external P4 channels remain blocked.
- **Latest approval required:** P4, before recipient/template implementation.
- **Dependencies:** SG-05, TA-04, LJ-07, SG-01, SG-03.

### CA-03 — External Supreme referral administration
- **Decision summary:** Decide who prepares, transmits, acknowledges, remands, closes, and receives updates for external Supreme referrals; choose manual tracking, integration, or read-only feed.
- **Why it matters:** SC-E is external-only and national update authority cannot be inferred from regional authority.
- **Who must approve:** Judicial/court administration; technical/security owners if integration is proposed.
- **If unresolved:** Preserve current manual external tracking only if approved; no national integration/transmission, and affected referral hardening remains open.
- **Latest approval required:** P1 for current referral safety; P8 before any integration.
- **Dependencies:** LJ-01, SG-01, and TA-15 for current tracking; LJ-02, CA-02, and TA-02 only if internal Supreme or integration changes are proposed.

### CA-04 — Registry operation, external accounts, and merge authority
- **Decision summary:** Decide staff-managed registry operation, limited external self-service, and who may approve identity merges.
- **Why it matters:** Identity integrity, representation, witness rules, and court ownership must be separated.
- **Who must approve:** Court administration; legal/judicial authority for representation/witness rules.
- **If unresolved:** No external accounts or automatic merges; staff-managed handling requires approval and P3 registry completion remains open.
- **Latest approval required:** P3, before registry routes/backfill.
- **Dependencies:** LJ-07, TA-07, SG-11, CA-01, SG-01.

### CA-05 — Procedural clerical versus judicial authority
- **Decision summary:** Approve the matrix distinguishing filing/recording from judicial decisions and any external actor submissions.
- **Why it matters:** Prevents administrative/judicial role confusion and prohibits automated judicial decisions.
- **Who must approve:** Legal/judicial authority and court administration.
- **If unresolved:** Procedure permission mappings and external actor actions remain disabled; P6 cannot be activated.
- **Latest approval required:** P6, before procedure endpoints/RBAC.
- **Dependencies:** CA-01, LJ-04, LJ-05, LJ-06, TA-08, SG-01.

### CA-08 — Go-live scope, UAT acceptance, and waivers
- **Decision summary:** Decide full-scope, phased, or limited-pilot go-live and the acceptance/waiver authority.
- **Why it matters:** It determines mandatory modules, four-level UAT, and honest reporting of incomplete functionality.
- **Who must approve:** Joint judicial, court administration, security, operations, and data-protection sign-off as applicable.
- **If unresolved:** No go-live declaration or waiver; full-scope acceptance remains open.
- **Latest approval required:** P9, before UAT sign-off/go-live; scope implications must be recorded earlier.
- **Dependencies:** SG-12, DEP-11, all module decisions, LJ-01, DEP-09.

### FIN-01 — Fee schedule, types, amounts, currency, and due dates
- **Decision summary:** Approve effective-dated tariffs or a controlled manual-entry/deferral approach.
- **Why it matters:** No fee amounts, currency, types, or due dates are supplied; inventing them would create incorrect financial records.
- **Who must approve:** Financial/administrative authority and legal/judicial authority where fees or waivers are legally established; exact authority is **UNKNOWN**.
- **If unresolved:** No fee assessment/tariff activation; the financial module is deferred or manual only with explicit approval.
- **Latest approval required:** P5 before finance implementation; if financial administration is mandatory for go-live, record that scope decision in P0.
- **Dependencies:** LJ-03, FIN-02, FIN-03, FIN-04, FIN-06, FIN-07, FIN-08, CA-01, CA-08.

### FIN-02 — Assessments, partial/multiple payments, and overpayment
- **Decision summary:** Approve assessment allocation, installment/partial-payment, multiple-payment, and overpayment rules.
- **Why it matters:** These rules determine balances, receipts, allocations, and reconciliation behavior.
- **Who must approve:** Financial administration and legal/judicial authority where required.
- **If unresolved:** No payment allocation activation or assumed installment/overpayment rule; P5 remains incomplete.
- **Latest approval required:** P5, before finance implementation.
- **Dependencies:** FIN-01, FIN-06, FIN-07, TA-15, SG-01.

### FIN-04 — Receipts, format, and financial-record retention
- **Decision summary:** Choose immutable system-generated receipts or an approved manual receipt/reference process and approve retention.
- **Why it matters:** Receipt format and retention affect legal evidence, printing, access, and backup requirements.
- **Who must approve:** Financial administration and records/legal authority.
- **If unresolved:** No system receipt/retention activation; a manual process requires approval and P5/P9 remains incomplete.
- **Latest approval required:** P5; retention alignment through SG-04 in P2/P9.
- **Dependencies:** FIN-01, FIN-06, SG-04, SG-01, TA-05.

### FIN-06 — Accounting model and reconciliation
- **Decision summary:** Choose an append-only operational ledger, full double-entry accounting, or an external finance-system reference model.
- **Why it matters:** The choice determines ledger schema, financial controls, reporting, and reconciliation effort.
- **Who must approve:** Financial administration and technical architecture.
- **If unresolved:** No ledger/reconciliation activation or claim of financial completeness; later schema rework is possible.
- **Latest approval required:** P5, before finance schema implementation.
- **Dependencies:** FIN-01, FIN-02, FIN-04, FIN-07, FIN-08, TA-15.

### FIN-07 — Finance roles and duty separation
- **Decision summary:** Choose a dedicated finance role or narrowly scoped existing roles, with independent reconciliation and no implicit system-administrator finance authority.
- **Why it matters:** Assessment, receipt, waiver, refund, and reconciliation duties must not be silently combined.
- **Who must approve:** Court/financial administration and security; judicial authority as applicable.
- **If unresolved:** No finance role/permission activation; P5 is blocked and CA-01 mapping remains incomplete.
- **Latest approval required:** P5 before finance RBAC; coordinate with the P0 CA-01 matrix.
- **Dependencies:** CA-01, FIN-02, FIN-03, FIN-06, SG-01.

### FIN-08 — Financial data access and reporting
- **Decision summary:** Choose court-scoped staff access, explicitly granted oversight, or approved aggregate/public reporting.
- **Why it matters:** Financial records contain payer identities and amounts and must not leak across courts or into public reports.
- **Who must approve:** Financial administration, judicial/court administration, and data protection.
- **If unresolved:** No expanded oversight, financial reports/exports, or public aggregates; P5/P9 access acceptance remains open.
- **Latest approval required:** P5 for access/reporting design; before P9 public/export exposure.
- **Dependencies:** SG-01, SG-02, LJ-11, CA-07, FIN-07, FIN-06.

### TA-03 — Shared rate-limit store
- **Decision summary:** Choose single-instance in-memory limiting, PostgreSQL-backed shared limiting, or Redis/another shared store.
- **Why it matters:** Current limiter state is per process; multi-instance deployment needs shared behavior without weakening authentication controls.
- **Who must approve:** Technical architecture and operations/security.
- **If unresolved:** Remain single-instance only with a documented limitation; no safe horizontal scaling or P2 shared-limiter design.
- **Latest approval required:** P2, before shared-limiter/multi-instance design.
- **Dependencies:** DEP-05, TA-06, SG-08, TA-13.

### TA-04 — Notification architecture and delivery provider
- **Decision summary:** Choose in-app-only, external email/SMS with transactional outbox, hybrid, or an approved deferred notification scope.
- **Why it matters:** The choice affects outbox reliability, provider credentials, templates, residency, retries, and dead-letter handling.
- **Who must approve:** Technical architecture, security/data governance, and court administration.
- **If unresolved:** No notification module or external provider; in-app-only requires explicit approval and P4 remains blocked.
- **Latest approval required:** P4 before outbox/provider implementation; actual provider infrastructure remains Group C.
- **Dependencies:** LJ-10, SG-05, SG-06, SG-07, SG-03, DEP-04, DEP-07.

### TA-07 — Registry data model, legacy backfill, and merge design
- **Decision summary:** Choose a normalized registry with review queue, direct backfill/merge, or a separate registry retaining legacy text.
- **Why it matters:** Legacy text must be preserved and duplicate identities must not be merged incorrectly.
- **Who must approve:** Technical architecture and court/data administration; legal roles through LJ-07.
- **If unresolved:** No automatic backfill/merge or normalized registry activation; P3 remains blocked.
- **Latest approval required:** P3, before registry schema/backfill.
- **Dependencies:** LJ-07, CA-04, SG-11, SG-01, TA-06.

### TA-08 — Procedure persistence model
- **Decision summary:** Choose reuse of judgments/documents plus procedural state tables, a separate procedure model, or generic JSON workflow records.
- **Why it matters:** The model must preserve judicial/document boundaries while supporting querying, constraints, and audit.
- **Who must approve:** Technical architecture and legal/judicial workflow owners.
- **If unresolved:** No procedure persistence activation; legal fields remain unknown and P6 design is blocked.
- **Latest approval required:** P6 after LJ-04/LJ-05/LJ-06; technical design may be prepared in P0.
- **Dependencies:** LJ-04, LJ-05, LJ-06, CA-05, TA-06, SG-01.

### TA-09 — Jurisdiction rule-engine implementation
- **Decision summary:** Choose versioned database rules with dry-run evaluation, static configuration, or manual-only rules.
- **Why it matters:** Approved rules need effective dating, precedence, audit, and fail-closed handling of unknown inputs.
- **Who must approve:** Technical architecture and legal/judicial policy owners.
- **If unresolved:** No automated jurisdiction assignment; manual-only operation requires approval and P7 remains blocked.
- **Latest approval required:** P7 after LJ-03 and FIN-01 currency; technical design may be prepared in P0.
- **Dependencies:** LJ-03, LJ-06, FIN-01, TA-06, SG-01.

### TA-13 — Owner-only backup maintenance architecture
- **Decision summary:** Choose direct owner-pool API backup, an isolated maintenance worker/CLI, or operator-only CLI operation.
- **Why it matters:** Request-path owner credentials should be isolated where possible.
- **Who must approve:** Technical architecture and security/operations.
- **If unresolved:** No new backup maintenance architecture; existing owner-pool exposure risk remains and P2 operations are incomplete.
- **Latest approval required:** P2, before backup maintenance changes.
- **Dependencies:** TA-05, TA-06, SG-07, DEP-03, DEP-04.

### SG-05 — Notification recipient, consent, and content governance
- **Decision summary:** Choose staff-only redacted alerts, approved external recipients with consent/redaction, or detailed external alerts.
- **Why it matters:** Recipient and content rules control disclosure of case, witness, party, and financial data.
- **Who must approve:** Legal/judicial and data-protection authority; court administration for recipients.
- **If unresolved:** No external or detailed notifications; the staff-only policy still requires LJ-10 approval and P4 external delivery remains blocked.
- **Latest approval required:** P4, before notification templates/recipients.
- **Dependencies:** LJ-10, TA-04, LJ-07, SG-01, SG-03.

### SG-06 — MFA, SSO, and password/MFA recovery policy
- **Decision summary:** Choose local passwords with role-based MFA, all-user MFA with SSO/OIDC, or another explicitly approved policy and recovery durations.
- **Why it matters:** Current TOTP is readiness only; recovery and role enforcement affect account takeover and availability.
- **Who must approve:** Security, court administration, and legal/privacy authority as applicable.
- **If unresolved:** No recovery rollout or role mandate; TOTP readiness remains only and P4 identity work is blocked.
- **Latest approval required:** P4 before recovery/MFA implementation; provider deployment remains DEP-06 in Group C.
- **Dependencies:** CA-01, SG-07, DEP-06, SG-01, CA-02.

### SG-07 — Secrets and cryptographic key custody
- **Decision summary:** Choose environment files, a secrets manager/HSM with versioning and escrow, or another approved custody model; shared/demo secrets remain prohibited for production.
- **Why it matters:** Session, audit, backup, MFA, provider, and database secrets require custody and rotation without exposing judicial data.
- **Who must approve:** Security and operations, with data-protection oversight.
- **If unresolved:** No production secrets/key-custody approval; shared/demo secrets remain blocked and P2/P9 controls are incomplete.
- **Latest approval required:** P2 before operational foundations; provider deployment remains Group C.
- **Dependencies:** SG-03, SG-10, TA-13, DEP-01, DEP-03, DEP-04, DEP-06.

### SG-08 — Trusted proxy, client IP attribution, and log governance
- **Decision summary:** Choose trusted ingress with consistent Express proxy handling, ignoring client IP for audit/log purposes, or another explicitly approved policy.
- **Why it matters:** Raw forwarding headers can affect audit/login IP attribution and throttling if ingress is not controlled.
- **Who must approve:** Security and operations.
- **If unresolved:** No public ingress or reliance on client IP for security decisions; spoofed-header verification remains open and raw header trust is not approved.
- **Latest approval required:** P2 before deployment/ingress verification; earlier if P1 audit changes affect IP handling.
- **Dependencies:** DEP-02, TA-03, SG-04, SG-09; roadmap S7.

### SG-09 — Audit WORM/SIEM export and retention
- **Decision summary:** Choose manual signed export/offline verification, scheduled object-lock/WORM delivery, or SIEM ingestion and approve retention handling.
- **Why it matters:** Signed exports exist, but external tamper-evident delivery and retention are not deployed.
- **Who must approve:** Security, data protection, and operations; legal/records schedule through SG-04.
- **If unresolved:** Manual export only if approved; no deployed WORM/SIEM claim and the P2/P9 operational gate remains open.
- **Latest approval required:** P2 for delivery/retention design; verify in P9.
- **Dependencies:** SG-04, SG-07, SG-10, DEP-04, DEP-07.

### SG-10 — RPO/RTO, backup retention, and key escrow
- **Decision summary:** Approve custom recovery objectives, backup retention, and key escrow, or explicitly retain proposed targets pending measurement/managed DR.
- **Why it matters:** Existing runbook values are proposals, not approvals, and recovery acceptability depends on measured evidence.
- **Who must approve:** Administration/operations, security, data protection, and judicial owners as applicable.
- **If unresolved:** No approved recovery objectives/retention; disaster-recovery readiness cannot be claimed and P2/P9 remains incomplete.
- **Latest approval required:** P2 before backup/DR design; measure at P9.
- **Dependencies:** SG-04, SG-07, TA-05, TA-06, DEP-04, DEP-10.

### SG-11 — Registry PII encryption, merge, and redaction
- **Decision summary:** Choose field-level encryption with masked display, whole-registry encryption, or another approved design, together with merge/redaction rules.
- **Why it matters:** Party, lawyer, witness, and contact data require protection and safe duplicate handling; plaintext with UI masking alone is not recommended.
- **Who must approve:** Data protection/security and court administration; legal authority for legal roles.
- **If unresolved:** No sensitive identifier storage/search/merge activation; P3 remains blocked.
- **Latest approval required:** P3 before registry implementation; key custody through SG-07.
- **Dependencies:** LJ-07, CA-04, TA-07, SG-01, SG-07, SG-04.

### Group C — Can be deferred until deployment

### DEP-01 — Host, topology, image, and dependency pinning
- **Decision summary:** Choose a single self-hosted VPS, managed/multi-service deployment, or phased staging then production, with pinned images.
- **Why it matters:** The Compose stack is prepared but not executed; host/image choices affect availability, security, and reproducibility.
- **Who must approve:** Operations and technical architecture, with security review.
- **If unresolved:** No host/provider/image selection; staging remains prepared rather than executed and production is not authorized.
- **Latest approval required:** P9/target deployment, or before executing a chosen staging host; no infrastructure purchase/configuration is authorized here.
- **Dependencies:** TA-01, TA-05, SG-07, DEP-03, DEP-05, CA-08.

### DEP-02 — Network, DNS, and TLS exposure
- **Decision summary:** Choose public HTTPS, VPN/private access, or hybrid public staff/VPN administration.
- **Why it matters:** Network exposure determines DNS, certificates, ports, monitoring, and compatibility with any future public portal.
- **Who must approve:** Operations, security, and court administration; legal/privacy owners for any public data exposure.
- **If unresolved:** No network exposure is approved; the staff application is not publicly deployed and a public portal remains blocked.
- **Latest approval required:** P9/target deployment; before any public network exposure.
- **Dependencies:** SG-08, LJ-11, SG-02, DEP-01, DEP-07.

### DEP-03 — Production PostgreSQL topology
- **Decision summary:** Choose self-hosted PostgreSQL, managed PostgreSQL with TLS, or a hybrid primary/fallback design.
- **Why it matters:** Topology affects TLS, high availability, runtime-role management, backup, recovery, residency, and cost.
- **Who must approve:** Operations and technical architecture/security; data protection for residency.
- **If unresolved:** No production database topology or real-data load; HA and recovery remain unproven.
- **Latest approval required:** P9/target deployment; TA-01/SG-03 constraints must be settled earlier.
- **Dependencies:** TA-01, SG-03, SG-07, TA-05, DEP-01, DEP-04, DEP-10.

### DEP-04 — Remote backup and audit-delivery infrastructure
- **Decision summary:** Choose local separate copies/manual export, S3-compatible immutable backup with object-lock audit export, or managed backup/SIEM services.
- **Why it matters:** A local off-host copy is not proof of geographic off-site replication or WORM/SIEM delivery.
- **Who must approve:** Operations, security, and data protection.
- **If unresolved:** No true remote/WORM deployment claim; backup and audit delivery remain local/manual and P9 is blocked.
- **Latest approval required:** P9/target deployment; TA-05/SG-09/SG-10 design inputs are earlier.
- **Dependencies:** TA-05, SG-07, SG-09, SG-10, DEP-03, DEP-07, DEP-10.

### DEP-05 — Single-instance versus multi-instance deployment
- **Decision summary:** Choose one application instance, multiple instances with a PostgreSQL limiter, or multiple instances with Redis/another shared store.
- **Why it matters:** Topology determines shared rate limiting, session/audit behavior, availability, and failure handling.
- **Who must approve:** Operations and technical architecture/security.
- **If unresolved:** Single-instance operation only if approved; no horizontal scaling and the P9 capacity/availability decision remains open.
- **Latest approval required:** P9/target deployment; TA-03 design is required earlier for scaling.
- **Dependencies:** TA-03, DEP-01, DEP-03, SG-08, TA-15.

### DEP-06 — Identity-provider deployment
- **Decision summary:** Choose local accounts with MFA/recovery, SSO/OIDC with local fallback, or external identity-only operation.
- **Why it matters:** Provider choice affects integration, account mapping, sessions, recovery, and lifecycle operations.
- **Who must approve:** Security, court administration, and operations; policy through SG-06.
- **If unresolved:** No external IdP deployment; local account operation remains subject to SG-06 and P9 identity deployment is open.
- **Latest approval required:** P9/target deployment; SG-06 policy is required before P4.
- **Dependencies:** SG-06, SG-07, CA-01, CA-02, DEP-01, DEP-07.

### DEP-07 — Monitoring and log shipping
- **Decision summary:** Choose external health probes/restricted stdout logs, metrics/logs with backup-age and outbox alerts, or managed observability/SIEM.
- **Why it matters:** Monitoring detects outages, backup age, outbox failures, and security events without exposing case data in logs.
- **Who must approve:** Operations and security/data protection.
- **If unresolved:** No monitoring/log-shipping approval; operational detection remains unproven and P9 is blocked.
- **Latest approval required:** P9/target deployment; SG-08/SG-09 log policy is earlier.
- **Dependencies:** SG-08, SG-09, TA-04, DEP-01, DEP-04, DEP-06.

### DEP-08 — CI and browser validation matrix
- **Decision summary:** Choose manual local Chromium runs, hosted CI with Chromium, or hosted CI with Chromium, Firefox, and WebKit.
- **Why it matters:** Current browser evidence is Chromium-only and hosted CI is not evidenced; wide rollout needs repeatable coverage.
- **Who must approve:** Engineering and operations/security.
- **If unresolved:** No approved repeatable CI/browser matrix; wide-rollout evidence remains incomplete and all-browser testing must not be claimed.
- **Latest approval required:** P9 before wide rollout; may be scheduled during deployment.
- **Dependencies:** TA-06, CA-08, DEP-01, all module UAT decisions.

### DEP-09 — UAT data and accreditation
- **Decision summary:** Choose fictitious UAT only, accredited real-data staging, or direct production real-data UAT.
- **Why it matters:** Real data requires DPIA, residency, access, retention, incident, and operator approvals before loading.
- **Who must approve:** Data protection/legal, judicial/court administration, security, and operations.
- **If unresolved:** Fictitious data only; no real-data UAT/staging/production and accreditation remains open.
- **Latest approval required:** P9 and before any real-data UAT; SG-03 policy is earlier.
- **Dependencies:** SG-03, SG-04, TA-12, CA-08, DEP-03, DEP-04, DEP-11.

### DEP-10 — Disaster-recovery and rollback rehearsal
- **Decision summary:** Choose a tabletop procedure, timed fresh-database restore/live rollback rehearsal, or managed DR/failover.
- **Why it matters:** A tabletop does not measure actual RTO/RPO or prove restore correctness.
- **Who must approve:** Operations, technical architecture, security, and judicial/data owners as applicable.
- **If unresolved:** No measured recovery/rollback evidence; production DR sign-off remains blocked.
- **Latest approval required:** P9 before production; SG-10 targets are earlier.
- **Dependencies:** SG-10, TA-05, TA-06, DEP-03, DEP-04, DEP-08, DEP-11.

### DEP-11 — Final go/no-go and waiver approval
- **Decision summary:** Choose joint full go/no-go, phased approval with named waivers, or another explicitly approved route; administrative-only approval is insufficient where formal authority is required.
- **Why it matters:** Determines who accepts residual legal, security, operational, and functional gaps.
- **Who must approve:** Joint judicial, court/financial administration, security, operations, and data-protection owners as applicable.
- **If unresolved:** No production release or phased waiver; unresolved formal approvals cannot be replaced by administrative-only sign-off.
- **Latest approval required:** P9/final deployment gate.
- **Dependencies:** CA-08, SG-12, all implemented or formally waived A/B decisions, DEP-09, DEP-10.

### Group D — Optional or conditional

### LJ-02 — Supreme Court original intake and appeal path
- **Decision summary:** If internal Supreme administration is approved, choose direct original intake, appellate-only review, or external-referral-only handling.
- **Why it matters:** These are different workflows with different permissions and state transitions; the actual route is **UNKNOWN**.
- **Who must approve:** Legal/judicial authority, with national court administration/technical owners for implementation.
- **If unresolved:** No internal Supreme intake/appeal path is activated; SC-E remains external-only and P8 stays blocked.
- **Latest approval required:** P8 only if LJ-01 approves internal Supreme; otherwise record the exclusion through LJ-01/CA-08/SG-12.
- **Dependencies:** LJ-01, CA-02, TA-02, LJ-03, TA-01, CA-03.

### LJ-11 — Public portal versus staff-only access
- **Decision summary:** Choose staff-only access, a limited public case-status portal, or full public records.
- **Why it matters:** A public portal changes authentication, confidentiality, residency, retention, and exposure for every court.
- **Who must approve:** Legal/judicial, privacy/data-protection, and court administration authority.
- **If unresolved:** Staff-only remains the default; no public portal or public dataset is authorized.
- **Latest approval required:** P0 to confirm the initial staff-only scope; before P9/public launch if a public portal is proposed.
- **Dependencies:** SG-02, SG-03, SG-04, FIN-08, DEP-02, CA-08.

### CA-02 — National Supreme staffing and authority
- **Decision summary:** If internal Supreme administration is approved, choose dedicated national officers, explicit national delegation, or shared scoped roles.
- **Why it matters:** Regional `chief_justice` authority must not silently become national Supreme authority.
- **Who must approve:** Judicial and court administration authority.
- **If unresolved:** No national staff or permissions are activated; internal Supreme P8 remains blocked and regional/national isolation is preserved.
- **Latest approval required:** P8 if LJ-01 approves internal Supreme; otherwise record as not applicable through the LJ-01 scope decision.
- **Dependencies:** LJ-01, LJ-02, CA-01, TA-01, TA-02, SG-01.

### TA-02 — Internal Supreme data model
- **Decision summary:** If internal Supreme administration is approved, choose a distinct internal scope within the existing Supreme tier, or another explicitly approved additive design; do not reuse SC-E or create a parallel database by default.
- **Why it matters:** The current external enum/constraint cannot represent an internal workflow; a fifth tier or duplicate Supreme database would change the architecture.
- **Who must approve:** Technical architecture with judicial/court administration approval.
- **If unresolved:** No internal Supreme schema/scope changes; SC-E remains external-only and P8 stays blocked.
- **Latest approval required:** Before P8 implementation if LJ-01 approves internal Supreme; otherwise record as not applicable through LJ-01.
- **Dependencies:** LJ-01, LJ-02, CA-02, TA-01, CA-01, TA-06.

### SG-02 — Public API and export exposure
- **Decision summary:** Choose authenticated staff-only API/export, a limited read-only public API, or broad public exports.
- **Why it matters:** The choice determines anonymous access, exposed fields, redaction, rate limiting, and disclosure risk.
- **Who must approve:** Legal/judicial, privacy/data protection, and court administration.
- **If unresolved:** Authenticated staff API only; no public API/export is introduced and any public export policy remains unapproved.
- **Latest approval required:** P0 for the staff-only baseline; before P9/public API if a public option is proposed.
- **Dependencies:** LJ-11, SG-01, SG-03, FIN-08, DEP-02, CA-08.

### FIN-03 — Waivers, indigency eligibility, and refunds
- **Decision summary:** Choose an approved waiver/refund workflow, manual exception review, or an explicitly approved no-waivers/refunds scope limitation.
- **Why it matters:** These rules determine who may grant relief, eligibility, and preservation of financial history.
- **Who must approve:** Financial and legal/judicial authority; exclusion also needs the applicable go-live scope/waiver approval.
- **If unresolved:** No automated waiver/refund activation; exclusion requires a formal scope limitation and reduces financial completeness.
- **Latest approval required:** P5 if included or excluded from finance scope; final disposition at P9.
- **Dependencies:** FIN-01, FIN-02, FIN-04, FIN-06, FIN-07, CA-08, SG-12, SG-04.

### FIN-05 — Manual versus electronic payment integration
- **Decision summary:** Choose manual payment recording, an approved electronic provider integration, or a hybrid extensible model.
- **Why it matters:** The choice determines provider callbacks, secrets, reconciliation, and failure handling versus staff-entered payment references.
- **Who must approve:** Financial administration, security, and technical architecture.
- **If unresolved:** No electronic provider integration; manual recording requires explicit financial/security approval and the P5 channel choice remains open.
- **Latest approval required:** P5 if the payment module is included; any selected provider infrastructure is handled in Group C.
- **Dependencies:** FIN-01, FIN-02, FIN-06, FIN-07, SG-07, TA-15, DEP-03, DEP-04.

### TA-14 — Reporting and saved-report definitions
- **Decision summary:** Choose extending existing dashboard/report queries, configurable saved-report definitions, or an external BI/export pipeline.
- **Why it matters:** The choice determines reuse versus new report catalog/schema, authorization, secure export, and external integration.
- **Who must approve:** Technical architecture and court/administrative reporting owners; data protection for external exports.
- **If unresolved:** No saved-report catalog or external BI is delivered; existing report extension requires an approved scoped design and P9 reporting scope remains open.
- **Latest approval required:** P9 for optional reporting extensions; core reporting access still depends on SG-01/FIN-08.
- **Dependencies:** SG-01, FIN-08, CA-08, TA-06, SG-02/LJ-11 for external exports.

## 6. Recommended approval sequence

1. **Confirm owners and the planning boundary.** Name the responsible judicial, administrative, financial, security, data-protection, technical, and operations owners. Keep all work at P0 planning/design until the applicable approvals are recorded.
2. **Close the cross-phase scope and authority gate (part of Group A).** Approve LJ-01, TA-01, CA-01, SG-01, SG-03, SG-04, and SG-12 before using their outputs to design runtime modules. Record explicitly whether SC-I is in scope; do not treat SC-E as internal completion.
3. **Close the court-workflow and release-safety contracts (the remaining Group A items plus CA-03).** Approve LJ-03, LJ-08, LJ-09, CA-03, CA-06, CA-07, TA-05, TA-06, TA-10, TA-11, TA-12, and TA-15. CA-03 is needed for current external-referral safety in P1 and again before any P8 integration. This establishes jurisdiction/transfer policy, role/access rules, safe backup/restore/numbering foundations, and the P1 hardening approach before new domain modules.
4. **Resolve conditional scope without activating it.** If national approval supports internal Supreme administration, then close LJ-02, CA-02, and TA-02 before P8. If not, record the formal gap/waiver and leave P8 blocked. Keep LJ-11 and SG-02 staff-only unless a specific public policy is formally approved.
5. **Approve phase-specific foundations in roadmap order.** Close P2 items TA-03, TA-13, SG-07, SG-08, SG-09, and SG-10; then P3 items LJ-07, CA-04, TA-07, and SG-11; then P4 items LJ-10, TA-04, SG-05, and SG-06.
6. **Approve module content before its activation.** Close FIN-01, FIN-02, FIN-04, FIN-06, FIN-07, and FIN-08 before P5; resolve FIN-03 and FIN-05 if those functions are included or explicitly excluded. Close LJ-04, LJ-05, LJ-06, CA-05, and TA-08 before P6; close TA-09 before P7 activation. Existing appeal-transfer behavior remains distinct from general transfers.
7. **Use Group C for target-environment execution.** Defer DEP-01 through DEP-08 and DEP-10 until the approved deployment/target environment is ready, while preserving the earlier A/B policy constraints. Do not purchase or configure infrastructure under this brief.
8. **Complete P9 acceptance and final authorization.** Close CA-08 and any included TA-14 reporting options, obtain DEP-09 data accreditation before real-data UAT, complete DEP-10 recovery/rollback evidence, and obtain DEP-11 joint go/no-go approval. Any waiver must have a named owner, expiry, remediation, and explicit incomplete-scope reporting.

**Recommended next action:** review and approve or amend this prioritization and approval sequence. No implementation is authorized by this brief; I will wait for your review.
