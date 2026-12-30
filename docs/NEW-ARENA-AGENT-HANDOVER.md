# RCMS — New Arena Agent Handover

> **Purpose:** give the next Arena agent the complete project state without requiring access to this
> conversation's history. This is a planning/documentation handover, not authorization to implement,
> merge, deploy, purchase infrastructure, or approve legal/institutional policy.

## 1. Evidence notation and current status

Use these labels literally when continuing work:

- **VERIFIED NOW:** a read-only check performed during this handover pass against the actual commit,
  GitHub PR metadata, source files, or raw committed evidence. It does not imply a new test run.
- **REPORTED / COMMITTED EVIDENCE:** a test result recorded in an earlier live run or in a file committed
  at the implementation commit. It was not rerun during this handover pass.
- **RECOMMENDATION:** a proposed roadmap phase, technical option, priority group, or approval sequence.
  It is not an approved decision.
- **UNKNOWN / APPROVAL REQUIRED:** a legal, judicial, administrative, financial, privacy, institutional,
  or deployment matter for which the sources provide no authoritative answer.

At the start of this pass, the current session branch was `arena/b5af92b2-rcmc`, based on
`de9a0a59b814f1d65ea7f56ca62518642b3f531a`. The planning documents were present as untracked workspace
files. No application code, migration, test, or configuration was changed.

## 2. Repository, implementation branch, commit, and PR

| Item | Exact state |
|---|---|
| Repository | `muhametogle-design/RCMC` — https://github.com/muhametogle-design/RCMC |
| Actual implementation branch | `arena/9601a3ea-rcmc` |
| Actual implementation head | `93c6c43f1fe4b43f5e3c2051151cee6d6f83695d` |
| Implementation commit subject | `Prepare RCMS staging deployment: Docker stack, HTTPS/CORS, runtime role, remote backups and UAT` |
| Implementation commit parent | `c48895f2a2c14c12aab2eec40e9685d9c5886c90` |
| Implementation snapshot size | 139 files, verified from the commit tree |
| Pull request | **#2 — OPEN, not draft, not merged** — https://github.com/muhametogle-design/RCMC/pull/2 |
| PR base / head | `main` / `arena/9601a3ea-rcmc`; head OID matches the commit above |
| PR merge state at review | `CLEAN`; `mergedAt=null`, `closedAt=null`; no status check rollup was returned |
| `main` | `de9a0a59b814f1d65ea7f56ca62518642b3f531a`; only one tracked file in the current local tree |
| Current session branch | `arena/b5af92b2-rcmc` — this is **not** the implementation branch |
| Handover file | `docs/NEW-ARENA-AGENT-HANDOVER.md` |

**Delivery/branch limitation:** the requested destination, `arena/9601a3ea-rcmc`, is a different branch
from the fixed current session branch. This session cannot switch to or push that branch. The handover
is therefore prepared on `arena/b5af92b2-rcmc` only; **PR #2 and `arena/9601a3ea-rcmc` have not been
modified by this handover**. Do not assume that this file exists on the implementation branch. Verify
the branch and remote state before handing it to another agent.

Implementation snapshot links use the exact commit, for example:

- [Implementation tree at `93c6c43`](https://github.com/muhametogle-design/RCMC/tree/93c6c43f1fe4b43f5e3c2051151cee6d6f83695d)
- [Implementation README](https://github.com/muhametogle-design/RCMC/blob/93c6c43f1fe4b43f5e3c2051151cee6d6f83695d/README.md)
- [PR #2](https://github.com/muhametogle-design/RCMC/pull/2)

## 3. Project objectives and requirements

RCMS is a Somali-default/English judicial case-management application for the Sool region, with a
future conditional national Supreme Court workflow. The project must:

1. Preserve the substantial existing Express/PostgreSQL/React implementation and its tested core;
   proposed work is additive, not a replacement application.
2. Preserve exactly four court levels: District Court, Regional Court, Court of Appeal, and Supreme
   Court. An internal Supreme scope is not a fifth tier.
3. Keep the existing Supreme Court external referral tracker distinct from any future internal Supreme
   Court workflow. External tracking is not internal Supreme completion.
4. Support authorized case intake/review, judicial assignment, hearings, judgments and revisions,
   appeals, documents/archives, reports, audit, settings, and backup without weakening court or
   confidentiality controls.
5. Add missing registries, notifications/recovery, finance, civil/criminal procedures, jurisdiction,
   and general transfers only after the relevant approvals.
6. Keep Somali and English labels and obtain native-speaker/legal terminology review before production.
7. Never invent Somali statutes, jurisdiction limits, court fees/currency, procedural deadlines, bail or
   remand rules, retention periods, institutional roles, or deployment decisions.
8. Treat real case data as prohibited until the required DPIA, residency, access, retention, incident,
   and accreditation approvals are complete. All current validation data is fictitious DEMO data.
9. Distinguish source implementation, executed tests, committed evidence, recommendations, and unknowns.
10. Follow the current Arena branch restrictions and the planning-only constraints below.

## 4. Verified implementation baseline

The following is source-verified at `93c6c43f1fe4b43f5e3c2051151cee6d6f83695d`, not inferred from the
empty `main` checkout:

| Area | Verified baseline |
|---|---|
| Application | Node.js 22, TypeScript, Express 4, `pg`, React 18, Vite, Tailwind; npm workspaces `shared`, `server`, `client` |
| Database | PostgreSQL; integration evidence uses embedded PostgreSQL 16.16; staging Compose names PostgreSQL 16.4; production target is a managed PostgreSQL 16 with TLS **as a recommendation, not an approved deployment** |
| Schema | 21 physical tables across migrations `001_initial_rcms_sool_schema`, `002_workflow_modules`, `003_security_hardening`, and `004_runtime_hardening`; do not confuse this with the shared TypeScript entity inventory or older prose counts |
| Identity | Six roles and a 36-permission matrix in `shared/src/rbac.ts`: `system_admin`, `chief_justice`, `court_admin`, `judge`, `court_clerk`, `records_officer` |
| Authorization | Server-side `requirePermission`, court scope in `security/courtScope.ts`, confidentiality in `security/guards.ts`, default-deny sealed-case handling and explicit grants |
| Core tables | `courts`, `users`, `user_sessions`, `cases`, `case_confidential_access`, `case_documents`, `hearings`, `judgments`, `appeals`, `supreme_court_referrals`, `digital_archives`, `audit_logs`, `system_settings`, `backup_records`, plus workflow tables |
| Frontend | Protected React routes, typed API client, Somali-default/English i18n, role/court-aware workspaces |
| Security baseline | scrypt passwords, DB-backed sessions, CSRF/CORS/Helmet controls, rate limiting, idle expiry, TOTP enrollment/activation/enforcement readiness, antivirus fail-closed upload checks, SHA-256 document integrity, append-only HMAC audit chain, encrypted backup and restore support |

### Implemented workflows to preserve

- Registration with per-court case-number allocation and registrar review (`registered` → `active` or
  returned for correction).
- Judicial assignment/reassignment history and eligible-judge checks.
- Hearing scheduling, courtroom/judge conflict checks, outcomes, attendance, adjournment, and next
  hearing.
- Judicial judgment recording, approval, revision history, and judicial-only separation.
- Appeal filing, appellate adjudication, upward appeal-transfer history, and external Supreme Court
  referral tracking.
- Judicial case closure, closed-case restrictions, documents with antivirus/SHA-256 controls, archives,
  reports, dashboards, settings, backups, audit hash chain, and signed audit export.
- TOTP readiness is present, but it is not a complete MFA programme.

## 5. Test and validation evidence — read this before claiming success

No tests were rerun during this handover pass. The following table distinguishes historical live runs
from committed evidence and from unexecuted infrastructure.

| Evidence | Result and provenance | Important limitation |
|---|---|---|
| Earlier gap-analysis live run | `npm install` succeeded with 276 packages; shared build succeeded; `npm test` reported **156/156 checks passed** using embedded PostgreSQL 16.16 | Historical run recorded in `docs/evidence-based-gap-analysis.md`; not a fresh handover run |
| Implementation-head integration evidence | `docs/evidence/staging-prep-integration-156.txt` ends with **156/156 checks passed** | Committed raw output at `93c6c43`; do not substitute the older 154-check file |
| Browser E2E | `docs/evidence/browser-e2e.txt` and `staging-prep-browser-8.txt` each report **8/8 passed**, Chromium 138.0.7204.0 / Playwright 1.66.1 | Committed evidence, not rerun here; Chromium only; not GitHub-hosted CI; Firefox/WebKit not exercised |
| Two-instance validation | `docs/evidence/multi-instance.json` reports **16/16 passed** for startup/shutdown/session/audit/data checks | Committed evidence; per-process rate limiting was not solved by this drill |
| Migration recovery | `docs/evidence/migration-recovery.json` and `staging-migration-recovery.json` report **6/6 passed** | Committed drills; not a fresh handover run and not a production streaming-replica test |
| Staging-parity verifier | `docs/evidence/staging-verifier-14.txt` reports **14/14 passed** against a dedicated PostgreSQL 16.16 cluster in production mode | Local HTTP/native application parity, **not Docker, Compose, Caddy TLS, or a deployed host** |
| UAT provisioning/login | `staging-provision-8.txt` reports 8 UAT accounts and 0 demo accounts; `staging-uat-logins.txt` reports **8/8** expected-role logins | Committed local parity evidence; no real data or production accreditation |
| Demo gate/UI | `staging-demo-gate.txt` records production refusal with `7 DEMO account(s)` and exit 1; `staging-ui-no-demo.txt` records no demo credentials in the UI | Does not prove every record type is correctly classified; see S1 below |
| Encrypted backup/restore | `staging-backup-restore.txt` reports encrypted snapshot, SHA-256-verified separate-directory copy, 21 tables, 1 document/1000 bytes, restore `ok:true`, zero mismatches | “Off-host” is a separate directory on the same host; geographic remote replication and rclone upload were not executed |
| Source inspection | S1–S7 below were directly observed in the implementation source | These are release-safety findings, not newly asserted runtime exploits; focused regression tests remain required |

**Evidence corrections:** `docs/final-release-validation.md` explicitly describes an earlier `c48895f`
154-check run. Use `staging-prep-integration-156.txt` for the PR head. A grep count of 163 `check(`
occurrences is not the assertion count; the suite reports 156. `docs/evidence/integration-154.txt` is
stale for the head. The raw evidence index is `docs/evidence/README.md` in the implementation snapshot.

## 6. Four-tier court structure and Supreme Court limitations

| Tier | Current reference records | Verified behavior | Future constraint |
|---|---|---|---|
| 1 — District Court | `DC-LC`, `DC-TL`, `DC-XD`, `DC-CY` | Court-specific intake/review/assignment/hearings/judgments/closure/archives; regional administrator cross-court access denied | Preserve local scope and approved first-instance workflows |
| 2 — Regional Court | `RC-SOOL` | Regional administration and original/appellate workflows; explicit regional oversight rules | Do not silently expand to national scope |
| 3 — Court of Appeal | `CA-SOOL` | Appeal filing/adjudication and upward appeal transfers with history | Keep upward appeal rules distinct from general transfers |
| 4 — Supreme Court | `SC-NAT-EXT`, `supreme_court_external`, `jurisdiction_scope=national_external`, `controlled_by_regional_admin=false`, `status=external_tracking_only` | External referral tracking only; case creation and appeal transfer to this record are rejected | A future internal Supreme workflow, **SC-I**, requires appropriate national approval and an additive design |

Additional invariants:

- `SC-NAT-EXT`/SC-E must not be converted into an internal case workflow or counted as internal
  Supreme completion.
- The database courts CHECK constraint currently permits only the four existing level values and
  requires the external Supreme row to remain national/external/uncontrolled by the regional administrator.
- Regional `chief_justice` authority must not implicitly become national Supreme authority.
- Existing upward appeal transfers and external referrals are not a general inter-court case-transfer
  route. No general transfer to SC-E is assumed.
- If internal Supreme administration is not approved, P8 remains blocked and full internal four-level
  readiness must not be declared. If approved, LJ-02, CA-02, and TA-02 must also be closed before P8.

## 7. Known gaps and outstanding work

| Gap | Current verified state | Required next work / gate |
|---|---|---|
| Internal Supreme workflow | External referral tracking only; no internal case/hearing/judgment/staff workflow | P0 national scope decision; conditional P8 additive design and UAT |
| Fees and financial records | No fee/payment/invoice routes or financial tables | P0/P5 approved fee, currency, payment, ledger, waiver, receipt, reconciliation, and duty-separation decisions |
| Notifications and recovery | No notification subsystem; email fields/SMTP references are not an alert module; no password reset/SSO/recovery-code programme | P4 approved outbox/templates/recipients/provider and identity recovery policy |
| Party/lawyer/witness registries | Party names are denormalized text; no normalized registry or approved legal-role model | P3 approved registries, legacy review/backfill, PII controls, representation/witness rules |
| Civil/criminal procedures | `case_type` exists, but no approved pleading/charge/bail/remand/settlement state machines | P6 legal/judicial content and clerical/judicial authority matrix; no invented legal values |
| General inter-court transfers | Appeal transfers exist; no controlled general case-transfer entity/history | P1 hardening and P7 dedicated request/approval/completion model after LJ-08/LJ-09/CA-06 |
| Jurisdiction rules | `courtLevelRank` supports appeal ordering; assignment is mostly manual | P0/P7 approved rules, thresholds, effective dates, overrides, and fail-closed unknown handling |
| Security/operations | Strong tested baseline but S1–S7 and operational limitations remain | P1/P2 data classification, transaction/numbering safety, backup contract, proxy/IP, shared limiter if scaled, WORM/SIEM, monitoring, keys, RPO/RTO |
| Deployment readiness | Docker/Caddy/ClamAV/backup configuration is prepared, not executed on a host | P2/P9 exact image/host/network/TLS/secrets/DB/CI/browser/UAT/DR/rollback/go-no-go verification |
| Documentation quality | Some architecture/workflow prose contains stale table counts, test counts, or browser claims | Use source code and raw evidence; do not repeat stale prose |

## 8. Source-inspection release-safety findings (S1–S7)

These findings were directly observed at the implementation commit. They were not re-tested during the
roadmap/handover planning passes; no runtime exploit is claimed without a focused test.

| ID | Source observation | Required treatment |
|---|---|---|
| S1 | Several API write paths hard-code `is_demo_data=TRUE`; dashboard/report paths hard-code `is_demo_data: true`; CSV output always carries DEMO labels. `assertNoDemoDataInProduction` checks demo users, not every record type. | Derive server-side classification from environment, inherit it for child records, make reports data-aware, and review historical rows individually. Never bulk-flip flags without review. |
| S2 | `PATCH /cases/:id` accepts `court_id` and `status` after a mutation check based on the old case, without explicit target-court or allowed-transition validation. | Do not use generic PATCH for court moves/procedure transitions. Inventory callers, harden/remove direct mutation, and add focused security tests. |
| S3 | Supreme referral numbering in `server/src/routes/appeals.ts` uses `COUNT(*)` without the advisory-lock pattern used elsewhere. | Test concurrency and use database-backed serialization/unique constraints before internal Supreme or financial numbering work. |
| S4 | Appeal transfer history insertion and the appeal court update are separate queries without an enclosing transaction. | Make the operation atomic with row locking and concurrent-transfer/rollback tests. |
| S5 | API backup creation can choose native `pg_dump`, while scheduled CLI writes a JSON snapshot; scheduled CLI does not insert `backup_records`; bundled restore expects the JSON envelope and includes document bytes only in that envelope. | Create one format-aware backup/restore contract covering DB rows, document bytes, checksums, registry records, and off-site copy. |
| S6 | Restore ordering has an explicit base list and appends remaining tables alphabetically; snapshot reads need a consistency strategy under concurrent writes. | Use dependency-aware ordering/topological sorting and a consistent export/transaction strategy; test concurrent backup/restore. |
| S7 | `getRequestIp` reads raw `x-forwarded-for`; the application also has configurable `RCMS_TRUST_PROXY`. | Verify the real proxy chain, use consistent trusted Express proxy handling, and test spoofed headers. |

## 9. Phase 2 roadmap — exact phase sequence

The authoritative, proofed roadmap is `docs/phase-2-implementation-roadmap.md`; its full text is also
included in Appendix A of this handover. All schema names/endpoints in it are proposed designs unless
explicitly marked verified.

| Phase | Purpose and gate |
|---|---|
| **P0 — Requirements, decision closure, and design contracts** | Produce approved requirements, decision log, role/permission matrix, workflow/state diagrams, data-classification policy, and acceptance catalogue. No production schema or runtime change. Gates P1 and P3–P8 legal-content work; synthetic-data technical discovery only where permitted. |
| **P1 — Release safety, data classification, and transaction foundations** | Close S1–S4, establish safe status/transfer/numbering behavior, and prepare for new domain migrations. Preserve the tested core and existing regression baseline. |
| **P2 — Security, backup, and operational foundations** | After P1, establish production-shaped staging, consistent backup/restore, audit delivery, secrets, proxy/IP controls, and optional shared limiter. Use fictitious data only until accredited. |
| **P3 — Party, lawyer/advocate, and witness registries** | Add normalized, reviewable registries and legacy-text preservation/backfill after P0 identity/privacy decisions and P1 safety. |
| **P4 — Notifications, internal alerts, and account recovery** | Add reusable event/outbox, bilingual templates, authorized alerts, and secure password/MFA recovery after P1/P2/P3. |
| **P5 — Court fees, payments, and financial records** | Add approved versioned fees, assessments, payments, receipts, waivers/refunds, append-only ledger, reconciliation, and scoped reports after P0 finance decisions, P3, and P4. |
| **P6 — Civil and criminal procedural workflows** | Add only approved, versioned procedures after P0 legal decisions, P3/P4, and P5 where fees apply. Judicial decisions remain judicial-only. |
| **P7 — Configurable jurisdiction and general inter-court transfers** | Add versioned jurisdiction rules and dedicated transfer request/approval/history after P1/P5/P6 and approved P0 rules. Keep SC-E separate. |
| **P8 — Internal Supreme Court workflow (conditional on national approval)** | Only after P6/P7 and explicit national approval, add an additive internal national Supreme scope; preserve SC-E as external tracking. Otherwise leave an explicit unfinished gap. |
| **P9 — Integrated reporting, UAT, and controlled deployment** | After all implemented phases, complete scoped reports, four-level UAT, CI/browser/security/concurrency/DR evidence, and signed go/no-go. Use fictitious data until accreditation. |

The roadmap's Definition of Done requires approved scope or formal waivers, all four court workflows,
database integrity, authorization/confidentiality, financial correctness, atomic workflows, security and
operations, verification, and signed acceptance. It does not authorize implementation by itself.

## 10. Approval decisions: completed work versus pending approval

### Work already completed in this session

- Verified the actual implementation commit, PR #2, source snapshot, migrations, security modules,
  routes, backup/restore paths, and raw evidence.
- Created and proofed `docs/phase-2-implementation-roadmap.md` covering the requested planning areas.
- Created `docs/phase-2-approval-decisions.md` with **65 decisions** and a roadmap coverage map.
- Created `docs/phase-2-p0-decision-brief.md` with four priority groups, ten critical decisions,
  authority routing, and a recommended approval sequence.
- Corrected roadmap section references, the `numeric/minor-unit` typo, the UAT CLI path, Supreme scope
  wording, and T10 portal/API wording. The P0 brief was validated for 65 unique IDs and required fields.
- These are planning artifacts and editorial corrections, **not implementation or institutional approvals**.

### Decisions still awaiting approval

**All 65 register decisions remain UNKNOWN / approval required.** The P0 grouping and sequence are
recommendations awaiting user review, not approvals. In particular, no Somali legal rule, fee amount or
currency, jurisdiction threshold, procedural step, institutional role, public dataset, provider,
infrastructure choice, real-data accreditation, waiver, or go-live decision has been selected.

Decision families and counts:

- **LJ-01–LJ-11:** 11 legal/judicial decisions.
- **CA-01–CA-08:** 8 court-administration decisions.
- **FIN-01–FIN-08:** 8 financial decisions.
- **TA-01–TA-15:** 15 technical architecture decisions.
- **SG-01–SG-12:** 12 security/data-governance decisions.
- **DEP-01–DEP-11:** 11 deployment decisions.

**Total: 65.** The P0 recommendation assigns them as **A=18, B=28, C=11, D=8**. The complete priority
index is below; Appendix B contains the full register with options, technical consequences, court levels,
recommendations, and approval authorities.

### Priority index — all 65 decisions

This index is a navigation aid generated from the proofed P0 brief. “Group” is the recommended
prioritization, not an approved decision. Appendix B contains the full options, technical
consequences, court levels, recommendations, and approval authorities for every entry.

| ID | Group | Decision | Approval route | Latest approval required | Dependencies |
|---|---|---|---|---|---|
| LJ-01 | A | Internal Supreme Court scope — Decide whether RCMS includes an internal Supreme Court administration workflow or remains external-referral tracking only. | Responsible legal/judicial authority for institutional scope; court administration and technical owners for implementation. Exact authority is **UNKNOWN**. | P0, before any P1/domain implementation; P8 activation remains conditional. | TA-01, TA-02, CA-02, LJ-02; CA-08 and SG-12 if internal scope is excluded. |
| LJ-03 | A | Jurisdiction rules, thresholds, and manual override — Approve case-type, subject-matter, amount/currency, territory, court-level, effective-date, and manual-override rules. | Legal/judicial authority for rules and court administration for override procedure; exact authority is **UNKNOWN**. | P0 policy/design gate; before P7 rule activation. | TA-09, FIN-01 (currency), CA-01, LJ-06, TA-10. |
| LJ-08 | A | General inter-court transfer authority and eligibility — Define who may request/approve a general transfer and which courts, directions, and case states are eligible. | Legal/judicial authority for eligibility and court administration for workflow ownership. | P0, before the transfer model and P7 activation. | CA-06, LJ-09, TA-10, TA-11, and LJ-01 for any SC-I target. |
| LJ-09 | A | Transfer case-number continuity and effects on existing proceedings — Decide original-number retention or renumbering and the treatment of active hearings, judgments, appeals, documents, and archives after transfer. | Legal/judicial authority with records administration for identifiers and archives. | P0 design contract; before P7 activation. | LJ-08, CA-06, TA-10, TA-15, SG-04. |
| CA-01 | A | Role and permission matrix / need for new roles — Approve role/permission mappings and whether dedicated finance, national Supreme, external, or auditor roles are required. | Court administration and judicial authority with security review; financial administration for finance roles. | P0, before role/permission design or any new module. | CA-02, CA-04, CA-05, CA-06, FIN-07, SG-01, TA-02. |
| CA-06 | A | Transfer approval and duty separation — Decide request/approval separation and authorized transfer duties. | Legal/judicial and court administration authority. | P0 with LJ-08/TA-10; before P7 activation. | LJ-08, LJ-09, CA-01, TA-10, TA-15. |
| CA-07 | A | Regional oversight and auditor access — Decide existing oversight roles versus time-bound, scoped auditor grants, including sealed-case exclusions. | Judicial/court administration and data-protection authority. | P0 access policy; before any new grant or dependent module. | SG-01, SG-04, CA-01, FIN-08. |
| TA-01 | A | Regional versus national/multi-region topology — Choose Sool-only regional scope, national/multi-region architecture, or a phased national expansion. | Technical architecture and court/judicial administration; operations for later deployment topology. | P0 architecture/scope decision; hosting selection remains in Group C. | LJ-01, TA-02, CA-02, SG-03, DEP-01, DEP-03, DEP-05. |
| TA-05 | A | Backup format and database/document consistency — Approve supported backup formats and a consistent database, document-bytes, checksum, registry, and off-site-copy contract. | Technical architecture and operations/security. | P0 design decision; verify in P1/P2 before new modules. | TA-06, TA-13, SG-04, SG-10, DEP-04. |
| TA-06 | A | Restore ordering, migration automation, and release tooling — Approve restore dependency ordering, pre-migration backup/checksum automation, and the release/rollback tooling approach. | Technical architecture and operations. | P0 design contract; before P1 schema work and P2 automation. | TA-05, TA-15, DEP-08, DEP-10, SG-10. |
| TA-10 | A | General case-transfer model — Choose a dedicated transfer state/history model, a controlled compatibility approach, or an explicitly manual/external process. | Technical architecture and legal/judicial/court administration. | P0 model decision with LJ-08/LJ-09; before P1 hardening and P7 activation. | LJ-08, LJ-09, CA-06, TA-11, TA-15. |
| TA-11 | A | Generic case PATCH compatibility and hardening — Decide whether to remove generic court/status fields through a coordinated contract change or route legacy fields through authorized dedicated workflows. | Technical architecture and security/court administration. | P0 approach; before P1 changes. | TA-10, TA-15, CA-01, CA-06; roadmap S2. |
| TA-12 | A | Data classification and historical DEMO flags — Approve environment-derived classification with child inheritance, data-aware reports, and individually reviewed historical DEMO remediation. | Technical architecture, data governance, and court administration; data-protection/legal owners for classification policy. | P0 policy and P1 implementation; before real data. | SG-03, SG-04, SG-01, DEP-09; roadmap S1. |
| TA-15 | A | Numbering and concurrency controls — Approve database-backed serialization, unique constraints, and atomic allocation for referrals, transfers, appeals, and payments. | Technical architecture and security; financial administration for payment rules. | P0 approach; before P1 hardening and P5/P7 modules. | TA-05, TA-06, TA-10, TA-11, FIN-02, FIN-05; roadmap S3/S4. |
| SG-01 | A | Data access, confidentiality, and oversight enforcement — Approve court/role/confidentiality/oversight rules for every new registry, financial, procedural, transfer, report, export, and notification path. | Judicial/court administration and data-protection authority. | P0, before any domain implementation. | CA-01, CA-07, SG-02, SG-04, SG-11, FIN-08, LJ-11. |
| SG-03 | A | DPIA, data residency, and real-data accreditation — Approve DPIA, residency, access, retention, incident, and real-data accreditation policy. | Data-protection/legal authority, court administration, security, and operations; exact authority is **UNKNOWN**. | P0 policy gate; before any real data and environment-specific DEP-09 accreditation. | SG-04, SG-02, TA-12, DEP-03, DEP-04, DEP-09, LJ-11, SG-12. |
| SG-04 | A | Retention, legal hold, archives, and audit-export retention — Approve a versioned retention, legal-hold, archive, and audit-export schedule by record class and court. | Legal/judicial, records management, and data-protection authority; no periods are inferred here. | P0 before schema/retention implementation; verify in P2/P9. | SG-01, SG-03, SG-09, SG-10, FIN-04, TA-05, CA-07. |
| SG-12 | A | Waiver and incident governance — Approve the framework for named, time-bound waivers, incident ownership, remediation, and explicit incomplete-scope reporting. | Joint judicial, administrative, security, operations, and data-protection owners as applicable. | P0 framework; individual waivers at P9 through CA-08/DEP-11. | CA-08, SG-03, SG-04, DEP-11, LJ-01, LJ-11, FIN-03. |
| LJ-04 | B | Civil procedural workflow content — Approve civil pleadings, evidence, settlement, deadlines, required documents, steps, and role rules. | Legal/judicial authority with court administration for clerical steps. | P6, before procedure implementation/activation; design may be prepared in P0. | CA-05, TA-08, LJ-06, LJ-07, P3 registries, SG-01. |
| LJ-05 | B | Criminal procedural workflow content — Approve charge-sheet, bail, remand, related-order, prosecution/defence, and witness-handling rules. | Legal/judicial authority. | P6, before criminal procedure implementation/activation. | LJ-07, CA-05, TA-08, SG-01, SG-05. |
| LJ-06 | B | Treatment of other supported case types — Decide specialized, explicitly generic, or phased workflows for family, land/property, commercial, administrative, and personal-status cases. | Legal/judicial authority and court administration. | P6; final scope at P9. | CA-05, TA-08, LJ-03, CA-08. |
| LJ-07 | B | Party roles, lawyer/advocate status, and witness legal handling — Approve party-role catalogs, representation/licensing/verification, witness handling, and whether external people receive access. | Legal/judicial authority for legal roles/witness handling and court administration for registry operation. | P3 before registry design/backfill; revalidate for P6. | CA-04, TA-07, SG-11, CA-05, LJ-10. |
| LJ-10 | B | Notification recipients, content, consent, and witness sensitivity — Decide staff-only versus external recipients, consent/contact use, and redacted message content. | Legal/judicial and privacy/data-protection authority; court administration for operational recipients. | P4, before recipient/template implementation. | SG-05, TA-04, LJ-07, SG-01, SG-03. |
| CA-03 | B | External Supreme referral administration — Decide who prepares, transmits, acknowledges, remands, closes, and receives updates for external Supreme referrals; choose manual tracking, integration, or read-only feed. | Judicial/court administration; technical/security owners if integration is proposed. | P1 for current referral safety; P8 before any integration. | LJ-01, SG-01, and TA-15 for current tracking; LJ-02, CA-02, and TA-02 only if internal Supreme or integration changes are proposed. |
| CA-04 | B | Registry operation, external accounts, and merge authority — Decide staff-managed registry operation, limited external self-service, and who may approve identity merges. | Court administration; legal/judicial authority for representation/witness rules. | P3, before registry routes/backfill. | LJ-07, TA-07, SG-11, CA-01, SG-01. |
| CA-05 | B | Procedural clerical versus judicial authority — Approve the matrix distinguishing filing/recording from judicial decisions and any external actor submissions. | Legal/judicial authority and court administration. | P6, before procedure endpoints/RBAC. | CA-01, LJ-04, LJ-05, LJ-06, TA-08, SG-01. |
| CA-08 | B | Go-live scope, UAT acceptance, and waivers — Decide full-scope, phased, or limited-pilot go-live and the acceptance/waiver authority. | Joint judicial, court administration, security, operations, and data-protection sign-off as applicable. | P9, before UAT sign-off/go-live; scope implications must be recorded earlier. | SG-12, DEP-11, all module decisions, LJ-01, DEP-09. |
| FIN-01 | B | Fee schedule, types, amounts, currency, and due dates — Approve effective-dated tariffs or a controlled manual-entry/deferral approach. | Financial/administrative authority and legal/judicial authority where fees or waivers are legally established; exact authority is **UNKNOWN**. | P5 before finance implementation; if financial administration is mandatory for go-live, record that scope decision in P0. | LJ-03, FIN-02, FIN-03, FIN-04, FIN-06, FIN-07, FIN-08, CA-01, CA-08. |
| FIN-02 | B | Assessments, partial/multiple payments, and overpayment — Approve assessment allocation, installment/partial-payment, multiple-payment, and overpayment rules. | Financial administration and legal/judicial authority where required. | P5, before finance implementation. | FIN-01, FIN-06, FIN-07, TA-15, SG-01. |
| FIN-04 | B | Receipts, format, and financial-record retention — Choose immutable system-generated receipts or an approved manual receipt/reference process and approve retention. | Financial administration and records/legal authority. | P5; retention alignment through SG-04 in P2/P9. | FIN-01, FIN-06, SG-04, SG-01, TA-05. |
| FIN-06 | B | Accounting model and reconciliation — Choose an append-only operational ledger, full double-entry accounting, or an external finance-system reference model. | Financial administration and technical architecture. | P5, before finance schema implementation. | FIN-01, FIN-02, FIN-04, FIN-07, FIN-08, TA-15. |
| FIN-07 | B | Finance roles and duty separation — Choose a dedicated finance role or narrowly scoped existing roles, with independent reconciliation and no implicit system-administrator finance authority. | Court/financial administration and security; judicial authority as applicable. | P5 before finance RBAC; coordinate with the P0 CA-01 matrix. | CA-01, FIN-02, FIN-03, FIN-06, SG-01. |
| FIN-08 | B | Financial data access and reporting — Choose court-scoped staff access, explicitly granted oversight, or approved aggregate/public reporting. | Financial administration, judicial/court administration, and data protection. | P5 for access/reporting design; before P9 public/export exposure. | SG-01, SG-02, LJ-11, CA-07, FIN-07, FIN-06. |
| TA-03 | B | Shared rate-limit store — Choose single-instance in-memory limiting, PostgreSQL-backed shared limiting, or Redis/another shared store. | Technical architecture and operations/security. | P2, before shared-limiter/multi-instance design. | DEP-05, TA-06, SG-08, TA-13. |
| TA-04 | B | Notification architecture and delivery provider — Choose in-app-only, external email/SMS with transactional outbox, hybrid, or an approved deferred notification scope. | Technical architecture, security/data governance, and court administration. | P4 before outbox/provider implementation; actual provider infrastructure remains Group C. | LJ-10, SG-05, SG-06, SG-07, SG-03, DEP-04, DEP-07. |
| TA-07 | B | Registry data model, legacy backfill, and merge design — Choose a normalized registry with review queue, direct backfill/merge, or a separate registry retaining legacy text. | Technical architecture and court/data administration; legal roles through LJ-07. | P3, before registry schema/backfill. | LJ-07, CA-04, SG-11, SG-01, TA-06. |
| TA-08 | B | Procedure persistence model — Choose reuse of judgments/documents plus procedural state tables, a separate procedure model, or generic JSON workflow records. | Technical architecture and legal/judicial workflow owners. | P6 after LJ-04/LJ-05/LJ-06; technical design may be prepared in P0. | LJ-04, LJ-05, LJ-06, CA-05, TA-06, SG-01. |
| TA-09 | B | Jurisdiction rule-engine implementation — Choose versioned database rules with dry-run evaluation, static configuration, or manual-only rules. | Technical architecture and legal/judicial policy owners. | P7 after LJ-03 and FIN-01 currency; technical design may be prepared in P0. | LJ-03, LJ-06, FIN-01, TA-06, SG-01. |
| TA-13 | B | Owner-only backup maintenance architecture — Choose direct owner-pool API backup, an isolated maintenance worker/CLI, or operator-only CLI operation. | Technical architecture and security/operations. | P2, before backup maintenance changes. | TA-05, TA-06, SG-07, DEP-03, DEP-04. |
| SG-05 | B | Notification recipient, consent, and content governance — Choose staff-only redacted alerts, approved external recipients with consent/redaction, or detailed external alerts. | Legal/judicial and data-protection authority; court administration for recipients. | P4, before notification templates/recipients. | LJ-10, TA-04, LJ-07, SG-01, SG-03. |
| SG-06 | B | MFA, SSO, and password/MFA recovery policy — Choose local passwords with role-based MFA, all-user MFA with SSO/OIDC, or another explicitly approved policy and recovery durations. | Security, court administration, and legal/privacy authority as applicable. | P4 before recovery/MFA implementation; provider deployment remains DEP-06 in Group C. | CA-01, SG-07, DEP-06, SG-01, CA-02. |
| SG-07 | B | Secrets and cryptographic key custody — Choose environment files, a secrets manager/HSM with versioning and escrow, or another approved custody model; shared/demo secrets remain prohibited for production. | Security and operations, with data-protection oversight. | P2 before operational foundations; provider deployment remains Group C. | SG-03, SG-10, TA-13, DEP-01, DEP-03, DEP-04, DEP-06. |
| SG-08 | B | Trusted proxy, client IP attribution, and log governance — Choose trusted ingress with consistent Express proxy handling, ignoring client IP for audit/log purposes, or another explicitly approved policy. | Security and operations. | P2 before deployment/ingress verification; earlier if P1 audit changes affect IP handling. | DEP-02, TA-03, SG-04, SG-09; roadmap S7. |
| SG-09 | B | Audit WORM/SIEM export and retention — Choose manual signed export/offline verification, scheduled object-lock/WORM delivery, or SIEM ingestion and approve retention handling. | Security, data protection, and operations; legal/records schedule through SG-04. | P2 for delivery/retention design; verify in P9. | SG-04, SG-07, SG-10, DEP-04, DEP-07. |
| SG-10 | B | RPO/RTO, backup retention, and key escrow — Approve custom recovery objectives, backup retention, and key escrow, or explicitly retain proposed targets pending measurement/managed DR. | Administration/operations, security, data protection, and judicial owners as applicable. | P2 before backup/DR design; measure at P9. | SG-04, SG-07, TA-05, TA-06, DEP-04, DEP-10. |
| SG-11 | B | Registry PII encryption, merge, and redaction — Choose field-level encryption with masked display, whole-registry encryption, or another approved design, together with merge/redaction rules. | Data protection/security and court administration; legal authority for legal roles. | P3 before registry implementation; key custody through SG-07. | LJ-07, CA-04, TA-07, SG-01, SG-07, SG-04. |
| DEP-01 | C | Host, topology, image, and dependency pinning — Choose a single self-hosted VPS, managed/multi-service deployment, or phased staging then production, with pinned images. | Operations and technical architecture, with security review. | P9/target deployment, or before executing a chosen staging host; no infrastructure purchase/configuration is authorized here. | TA-01, TA-05, SG-07, DEP-03, DEP-05, CA-08. |
| DEP-02 | C | Network, DNS, and TLS exposure — Choose public HTTPS, VPN/private access, or hybrid public staff/VPN administration. | Operations, security, and court administration; legal/privacy owners for any public data exposure. | P9/target deployment; before any public network exposure. | SG-08, LJ-11, SG-02, DEP-01, DEP-07. |
| DEP-03 | C | Production PostgreSQL topology — Choose self-hosted PostgreSQL, managed PostgreSQL with TLS, or a hybrid primary/fallback design. | Operations and technical architecture/security; data protection for residency. | P9/target deployment; TA-01/SG-03 constraints must be settled earlier. | TA-01, SG-03, SG-07, TA-05, DEP-01, DEP-04, DEP-10. |
| DEP-04 | C | Remote backup and audit-delivery infrastructure — Choose local separate copies/manual export, S3-compatible immutable backup with object-lock audit export, or managed backup/SIEM services. | Operations, security, and data protection. | P9/target deployment; TA-05/SG-09/SG-10 design inputs are earlier. | TA-05, SG-07, SG-09, SG-10, DEP-03, DEP-07, DEP-10. |
| DEP-05 | C | Single-instance versus multi-instance deployment — Choose one application instance, multiple instances with a PostgreSQL limiter, or multiple instances with Redis/another shared store. | Operations and technical architecture/security. | P9/target deployment; TA-03 design is required earlier for scaling. | TA-03, DEP-01, DEP-03, SG-08, TA-15. |
| DEP-06 | C | Identity-provider deployment — Choose local accounts with MFA/recovery, SSO/OIDC with local fallback, or external identity-only operation. | Security, court administration, and operations; policy through SG-06. | P9/target deployment; SG-06 policy is required before P4. | SG-06, SG-07, CA-01, CA-02, DEP-01, DEP-07. |
| DEP-07 | C | Monitoring and log shipping — Choose external health probes/restricted stdout logs, metrics/logs with backup-age and outbox alerts, or managed observability/SIEM. | Operations and security/data protection. | P9/target deployment; SG-08/SG-09 log policy is earlier. | SG-08, SG-09, TA-04, DEP-01, DEP-04, DEP-06. |
| DEP-08 | C | CI and browser validation matrix — Choose manual local Chromium runs, hosted CI with Chromium, or hosted CI with Chromium, Firefox, and WebKit. | Engineering and operations/security. | P9 before wide rollout; may be scheduled during deployment. | TA-06, CA-08, DEP-01, all module UAT decisions. |
| DEP-09 | C | UAT data and accreditation — Choose fictitious UAT only, accredited real-data staging, or direct production real-data UAT. | Data protection/legal, judicial/court administration, security, and operations. | P9 and before any real-data UAT; SG-03 policy is earlier. | SG-03, SG-04, TA-12, CA-08, DEP-03, DEP-04, DEP-11. |
| DEP-10 | C | Disaster-recovery and rollback rehearsal — Choose a tabletop procedure, timed fresh-database restore/live rollback rehearsal, or managed DR/failover. | Operations, technical architecture, security, and judicial/data owners as applicable. | P9 before production; SG-10 targets are earlier. | SG-10, TA-05, TA-06, DEP-03, DEP-04, DEP-08, DEP-11. |
| DEP-11 | C | Final go/no-go and waiver approval — Choose joint full go/no-go, phased approval with named waivers, or another explicitly approved route; administrative-only approval is insufficient where formal authority is required. | Joint judicial, court/financial administration, security, operations, and data-protection owners as applicable. | P9/final deployment gate. | CA-08, SG-12, all implemented or formally waived A/B decisions, DEP-09, DEP-10. |
| LJ-02 | D | Supreme Court original intake and appeal path — If internal Supreme administration is approved, choose direct original intake, appellate-only review, or external-referral-only handling. | Legal/judicial authority, with national court administration/technical owners for implementation. | P8 only if LJ-01 approves internal Supreme; otherwise record the exclusion through LJ-01/CA-08/SG-12. | LJ-01, CA-02, TA-02, LJ-03, TA-01, CA-03. |
| LJ-11 | D | Public portal versus staff-only access — Choose staff-only access, a limited public case-status portal, or full public records. | Legal/judicial, privacy/data-protection, and court administration authority. | P0 to confirm the initial staff-only scope; before P9/public launch if a public portal is proposed. | SG-02, SG-03, SG-04, FIN-08, DEP-02, CA-08. |
| CA-02 | D | National Supreme staffing and authority — If internal Supreme administration is approved, choose dedicated national officers, explicit national delegation, or shared scoped roles. | Judicial and court administration authority. | P8 if LJ-01 approves internal Supreme; otherwise record as not applicable through the LJ-01 scope decision. | LJ-01, LJ-02, CA-01, TA-01, TA-02, SG-01. |
| TA-02 | D | Internal Supreme data model — If internal Supreme administration is approved, choose a distinct internal scope within the existing Supreme tier, or another explicitly approved additive design; do not reuse SC-E or create a parallel database by default. | Technical architecture with judicial/court administration approval. | Before P8 implementation if LJ-01 approves internal Supreme; otherwise record as not applicable through LJ-01. | LJ-01, LJ-02, CA-02, TA-01, CA-01, TA-06. |
| SG-02 | D | Public API and export exposure — Choose authenticated staff-only API/export, a limited read-only public API, or broad public exports. | Legal/judicial, privacy/data protection, and court administration. | P0 for the staff-only baseline; before P9/public API if a public option is proposed. | LJ-11, SG-01, SG-03, FIN-08, DEP-02, CA-08. |
| FIN-03 | D | Waivers, indigency eligibility, and refunds — Choose an approved waiver/refund workflow, manual exception review, or an explicitly approved no-waivers/refunds scope limitation. | Financial and legal/judicial authority; exclusion also needs the applicable go-live scope/waiver approval. | P5 if included or excluded from finance scope; final disposition at P9. | FIN-01, FIN-02, FIN-04, FIN-06, FIN-07, CA-08, SG-12, SG-04. |
| FIN-05 | D | Manual versus electronic payment integration — Choose manual payment recording, an approved electronic provider integration, or a hybrid extensible model. | Financial administration, security, and technical architecture. | P5 if the payment module is included; any selected provider infrastructure is handled in Group C. | FIN-01, FIN-02, FIN-06, FIN-07, SG-07, TA-15, DEP-03, DEP-04. |
| TA-14 | D | Reporting and saved-report definitions — Choose extending existing dashboard/report queries, configurable saved-report definitions, or an external BI/export pipeline. | Technical architecture and court/administrative reporting owners; data protection for external exports. | P9 for optional reporting extensions; core reporting access still depends on SG-01/FIN-08. | SG-01, FIN-08, CA-08, TA-06, SG-02/LJ-11 for external exports. |

## 11. Security, legal, administrative, and deployment constraints

### Security and data governance

- Enforce authentication, permission, court/national scope, and confidentiality on the server for every
  read, write, list, detail, export, and notification path; UI hiding is not authorization.
- Preserve default-deny sealed-case restrictions and explicit, audited grants. Regional oversight and
  system administration must not silently unlock sealed judicial content.
- Keep raw PII, password/reset tokens, MFA secrets, full message bodies, and unnecessary case details out
  of audit details and logs. Use trusted proxy handling and test spoofed headers.
- Use parameterized SQL, Zod validation, exact numeric/minor-unit money handling, transactions/row locks,
  and an outbox for notifications. Preserve append-only audit and least-privilege database roles.
- Do not load real records into unaccredited staging/production. Complete DPIA, residency, retention,
  legal-hold, incident, key-custody, and accreditation decisions before real data.
- Staff-only API/portal is the safe default. Any public API, export, or portal requires explicit legal,
  privacy, and court-administration approval and negative tests.

### Legal and administrative

- The responsible Somali judicial, administrative, financial, records, and data-protection owners and
  legal instruments are **UNKNOWN**. The project coordinator may sequence and prepare technical options,
  but cannot supply legal rules or institutional approval.
- Preserve judicial versus clerical separation, transfer dual control where approved, finance duty
  separation, national Supreme staffing isolation, and joint UAT/go-live/waiver sign-off.
- Do not infer fees, jurisdiction limits, procedural deadlines, bail/remand limits, retention periods,
  or institutional decisions. Record an authoritative source and approver for every activated rule.

### Deployment

- PR #2 is open and unmerged; the staging stack is prepared, not deployed. Docker/Compose, Caddy TLS,
  rclone remote upload, GitHub-hosted CI, Firefox/WebKit, true geographic replication, and production
  real-data use remain unverified.
- Do not purchase/configure VPS infrastructure, merge PRs, deploy, or change branches under the current
  planning constraint. Managed PostgreSQL with TLS is a recommendation, not an approved choice.
- Any phased release/waiver requires named owner, expiry, remediation, and explicit incomplete-scope
  reporting. Administrative-only approval is insufficient where judicial/legal/security/data authority
  is required.

## 12. Important documents and exact paths

### Session planning documents (workspace paths; verify delivery branch before sharing)

| Document | Exact path | Status / use |
|---|---|---|
| Evidence-based gap analysis | `docs/evidence-based-gap-analysis.md` | Valid baseline for the specified implementation commit; supersedes the invalid earlier analysis |
| Invalid earlier gap analysis | `docs/complete-system-gap-analysis.md` | **INVALID:** based on the empty `main` scaffold. Retain for audit until the user decides; do not use for requirements |
| Phase 2 roadmap | `docs/phase-2-implementation-roadmap.md` | Proofed planning roadmap; full text in Appendix A |
| Approval register | `docs/phase-2-approval-decisions.md` | All 65 decisions and options; full text in Appendix B |
| P0 decision brief | `docs/phase-2-p0-decision-brief.md` | Four-group prioritization, critical decisions, authority routing, and sequence |
| This handover | `docs/NEW-ARENA-AGENT-HANDOVER.md` | Self-contained continuation package |

### Implementation snapshot documents (in commit `93c6c43`)

Use the exact commit URL prefix
`https://github.com/muhametogle-design/RCMC/blob/93c6c43f1fe4b43f5e3c2051151cee6d6f83695d/`:

| Exact path in implementation snapshot | Purpose |
|---|---|
| `README.md` | Stack, features, demo accounts, testing, and prepared-not-deployed staging overview |
| `docs/architecture.md` | Court hierarchy, schema, RBAC, confidentiality, security architecture, hardening checklist |
| `docs/workflow-modules.md` | Registrar review, judicial assignment, case workspace, endpoints, and verification; its browser-automation prose is stale relative to the committed Chromium evidence |
| `docs/frontend-integration-plan.md` | Historical frontend workflow plan; its 32/32 test statement is stale and must not be used as the current suite count |
| `deploy/staging/README.md` | Prepared staging assets and warnings; do not run against production |
| `docs/ci/browser-e2e.yml` | Inactive workflow template; not evidence of GitHub-hosted CI execution |
| `docs/security-audit.md` | Fixed findings, production-readiness evidence, and remaining limitations |
| `docs/final-release-validation.md` | Earlier 154-check validation report and explicit non-executed items; read with the 156-check caveat |
| `docs/staging-deployment.md` | Prepared Docker/Compose infrastructure and commands; explicitly not deployed |
| `docs/staging-risks.md` | Open operational, security, backup, product, and compliance risks |
| `docs/staging-rollback.md` | Restore-into-new-database and host-loss rollback procedure |
| `docs/uat-checklist.md` | Four-level UAT scenarios and exit criteria; Supreme external-negative coverage |
| `docs/disaster-recovery.md` | Backup, restore, key management, and DR runbook |
| `docs/migration-recovery.md` | Forward-only migration and recovery strategy/limitations |
| `docs/audit-export.md` | Signed audit export, verification, and unimplemented WORM/SIEM delivery |
| `docs/ci/README.md` | Maintainer installation and status of GitHub Actions browser E2E |
| `docs/evidence/README.md` | Raw evidence index and provenance |
| `docs/evidence/staging-prep-integration-156.txt` | Head integration result: 156/156 |
| `docs/evidence/browser-e2e.txt` and `staging-prep-browser-8.txt` | Chromium 8/8 evidence; not GitHub CI or other browsers |
| `docs/evidence/multi-instance.json` | 16/16 two-instance committed evidence |
| `docs/evidence/migration-recovery.json` and `staging-migration-recovery.json` | 6/6 committed migration-recovery evidence |
| `docs/evidence/staging-verifier-14.txt` | 14/14 local production-mode parity checks; not Docker/TLS proof |
| `docs/evidence/staging-uat-logins.txt` and `staging-provision-8.txt` | 8/8 UAT logins and 8 accounts/0 demo accounts |
| `docs/evidence/staging-backup-restore.txt` | Local encrypted backup/document restore evidence; not remote replication |
| `docs/evidence/staging-demo-gate.txt` and `staging-ui-no-demo.txt` | Production demo-gate and UI evidence |

## 13. Previous mistakes and important corrections — do not repeat

1. **Do not analyze the empty `main` checkout as the application.** The actual implementation is
   `arena/9601a3ea-rcmc` at `93c6c43`; `main` is only the base scaffold.
2. **Do not use `docs/complete-system-gap-analysis.md` for requirements.** It was based on the false
   one-file/empty-repository premise and is invalid. `docs/evidence-based-gap-analysis.md` supersedes it.
   Retain the invalid file for audit until the user decides; do not delete or overwrite it implicitly.
3. **Do not rely on the old `/tmp/rcmc` snapshot.** It was absent. The exact commit can be fetched and
   archived read-only; `/tmp/rcmc-handover-inspect` was only a scratch extraction, not a deliverable.
4. **Do not confuse test counts or evidence dates.** Use 156/156 for the PR head, not the historical
   154/154 report; do not treat a grep count of 163 `check(` occurrences as assertions. Browser,
   multi-instance, and migration-recovery results are committed evidence, not fresh runs in the later
   planning/handover passes.
5. **Do not claim Docker/staging deployment or HTTPS/remote replication was verified.** The sandbox had
   no Docker daemon. Native production-mode application checks are not Compose/Caddy/rclone execution.
   In `staging-verifier-14.txt`, the “HTTPS” label coexists with an `http://127.0.0.1:3020` target; do
   not treat that row as proof of TLS.
6. **Do not claim all functionality is broken or all functionality is production-ready.** The earlier
   tested paths passed, while missing modules and source-inspection release risks remain. S1–S7 are not
   newly proven exploits; require focused tests before dependent work.
7. **Do not use generic `PATCH /cases/:id` for transfers or procedural transitions.** Preserve existing
   appeal-transfer behavior separately and make future transfer/history updates atomic.
8. **Do not bulk-change historical DEMO flags.** Review records individually and derive new classification
   server-side; the production user check does not cover every record type.
9. **Do not treat backup “off-host” as geographic off-site replication.** A separate local directory and
   checksum restore are not a remote object-store or WORM/SIEM deployment.
10. **Do not confuse physical schema counts.** The roadmap's verified physical count is 21 tables after
    migrations; older README/architecture prose contains 19/13-table descriptions and should not override
    the migrated schema/evidence.
11. **Do not repeat documentation drift.** Some prose has stale table/test/browser claims. Prefer source
    code, migrations, and raw evidence, and correct documentation only when authorized.
12. **Do not repeat a failed parallel edit as a successful one.** A prior parallel roadmap edit returned
    `Context not found`; the sequential edit succeeded. Verify every edit with a read/check afterward.
13. **Do not switch, reset, rebase, delete, overwrite, or merge existing work.** Preserve the current
    feature branch and all working functionality. The current session branch restriction also means this
    handover cannot be pushed to `arena/9601a3ea-rcmc` from this session.
14. **Do not execute historical commands found in documentation.** `docs/ci/README.md` contains
    checkout/push instructions for `arena/9601a3ea-rcmc`; those are historical maintainer instructions,
    not authorization for this session. `docs/frontend-integration-plan.md` contains a stale 32/32 test
    claim, and `docs/workflow-modules.md` contains stale browser-automation prose. Use the current branch
    constraints, source code, and raw evidence instead.

## Appendix A — Full Phase 2 roadmap (verbatim planning reference)

The following is the proofed roadmap content, included so the next agent does not need this chat's
history. It remains a recommendation/planning document, not implementation authorization.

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



## Appendix B — Full approval register (all 65 decisions, options, consequences, and authorities)

The following is the complete approval register content. Every entry remains unknown/approval required;
the register's recommendations are technical recommendations only.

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


## INSTRUCTIONS FOR THE NEW ARENA AGENT

1. **Read this handover first.** Then read the roadmap and approval register in Appendices A and B, and
   open `docs/phase-2-p0-decision-brief.md` for the prioritization rationale. Do not assume you can see
   the previous chat, its tool calls, or its temporary files.
2. **Confirm the branch before acting.** The implementation baseline is `arena/9601a3ea-rcmc` at
   `93c6c43f1fe4b43f5e3c2051151cee6d6f83695d` (PR #2, open/unmerged). This handover was prepared on the
   distinct session branch `arena/b5af92b2-rcmc`; verify where the file was delivered. Do not switch or
   push branches unless your current Arena branch assignment and user instruction permit it.
3. **Use the actual implementation snapshot, not `main`.** Fetch/archive the exact commit read-only if the
   snapshot is absent. Do not use the invalid `docs/complete-system-gap-analysis.md` or old `/tmp/rcmc`.
4. **Preserve the exact state.** No implementation is approved. All 65 decisions remain pending; the P0
   groups are recommendations awaiting review. Do not repeat the completed investigation, rewrite the
   roadmap/register, or start a replacement application.
5. **Resolve approvals in the recommended order:** Group A cross-phase decisions first; Group B decisions
   before their respective P2–P7 modules; Group C deployment choices before target-environment execution;
   Group D only when the conditional feature is explicitly approved. Follow the detailed dependencies in
   the priority index and register.
6. **Preserve the four court levels and Supreme limitation.** SC-E remains external referral tracking;
   SC-I remains conditional on national approval. Do not invent Somali law, fees, jurisdiction, procedure,
   retention, roles, or institutional authority.
7. **Keep evidence honest.** Distinguish verified source facts, historical/committed test results,
   recommendations, and unknowns. Do not claim fresh tests, Docker deployment, GitHub CI, Firefox/WebKit,
   remote replication, or real-data accreditation without new evidence.
8. **Before any implementation, obtain explicit user approval and the required legal/administrative,
   financial, security, privacy, and technical sign-offs.** Until then, limit work to planning, review,
   documentation, and read-only verification. Do not modify application code, migrations, tests,
   configuration, infrastructure, or PRs.
9. **When authorized to continue implementation, follow the roadmap phases:** P0 decision closure → P1
   release safety → P2 security/backup/operations → P3 registries → P4 notifications/recovery → P5 finance
   → P6 procedures → P7 jurisdiction/general transfers → P8 conditional internal Supreme → P9 integrated
   UAT/deployment. Add focused regression tests for S1–S7 before dependent work and retain raw evidence.
10. **If the handover file is not available on your assigned branch, stop and ask the user to deliver it or
    confirm the intended branch.** Do not silently substitute another branch or assume the previous chat is
    accessible.

### Recommended approval sequence from the P0 brief

1. Confirm owners and the planning boundary.
2. Close the cross-phase scope/authority Group A items: LJ-01, TA-01, CA-01, SG-01, SG-03, SG-04, SG-12.
3. Close the remaining Group A court-workflow/release-safety items plus CA-03: LJ-03, LJ-08, LJ-09,
   CA-03, CA-06, CA-07, TA-05, TA-06, TA-10, TA-11, TA-12, TA-15.
4. Resolve conditional scope without activating it: LJ-02, CA-02, TA-02 only if national approval supports
   internal Supreme; keep LJ-11 and SG-02 staff-only unless public policy is formally approved.
5. Close P2 items TA-03, TA-13, SG-07, SG-08, SG-09, SG-10; P3 items LJ-07, CA-04, TA-07, SG-11; and P4
   items LJ-10, TA-04, SG-05, SG-06.
6. Close P5 finance items FIN-01, FIN-02, FIN-04, FIN-06, FIN-07, FIN-08 and resolve FIN-03/FIN-05 if
   included or explicitly excluded; close P6 items LJ-04, LJ-05, LJ-06, CA-05, TA-08; close TA-09 before
   P7 activation.
7. Use Group C for target-environment execution and preserve earlier policy constraints.
8. Complete CA-08, any included TA-14 options, DEP-09 accreditation, DEP-10 recovery/rollback evidence,
   and DEP-11 joint go/no-go approval. Any waiver needs an owner, expiry, remediation, and incomplete-scope
   reporting.

## Copy message for the first message in the new Arena chat

Please read `docs/NEW-ARENA-AGENT-HANDOVER.md` first, then review the roadmap and all 65 decisions in its
Appendices A and B. The actual implementation baseline is `arena/9601a3ea-rcmc` at
`93c6c43f1fe4b43f5e3c2051151cee6d6f83695d` (PR #2, open/unmerged), not `main`. The handover was prepared
on the distinct session branch `arena/b5af92b2-rcmc`; confirm its delivery before acting. Continue in
planning/approval only: all 65 decisions remain pending, the four-tier and conditional internal Supreme
rules apply, and no code, migrations, tests, configuration, merge, or deployment should be started without
new explicit approval.
