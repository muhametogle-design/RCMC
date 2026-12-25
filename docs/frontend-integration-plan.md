# RCMS — Frontend Integration Plan (Workflow Modules)

Status: implementation plan derived from a full audit of the existing RCMS Sool Region codebase
(branch `arena/9601a3ea-rcmc`, inherited from the existing implementation commit `0ae856d`).

## 0. Audit findings (what already exists)

| Area | Existing implementation | Reuse decision |
|---|---|---|
| Auth | scrypt, DB sessions (`user_sessions`), HttpOnly cookie, lockout, audit | **Untouched.** Frontend keeps `AuthProvider` + `/auth/me`. |
| RBAC | `shared/src/rbac.ts`, 36 permissions, 6 roles, server `requirePermission` | **Untouched.** All new actions are gated by *existing* permissions + explicit role allow-lists. No permission added, no matrix replaced. |
| Cases | `GET/POST /cases`, `GET/PATCH /cases/:id`, confidential-access grants | Extended additively (review, assignment, closure, timeline endpoints; list responses unchanged). |
| Confidentiality | `security/guards.ts` default-deny; redaction for restricted; hidden for confidential | Reused in every new endpoint (timeline, queues, dashboard tasks, archive search). |
| Hearings | `GET/POST /hearings`, `PATCH /hearings/:id`, courtroom 409 conflict | Extended: conflict preview endpoint, judge conflict check, outcome/attendance endpoint, next-hearing scheduling. |
| Judgments | `POST /judgments` (judicial only + declaration), `POST /judgments/:id/approve` | Extended: revision endpoint + revision history + court-tier approval policy. Approval remains judicial-only. |
| Appeals | `GET/POST /appeals`, adjudicate, hierarchy validation, Supreme Court referral tracking | Extended: appeal transfer + transfer history (hierarchy re-validated, Supreme Court still forbidden). |
| Archives | `GET /archives`, detail, create, transfer, document SHA-256 verify | Extended: server-side search (case number, party, court, year, case type) preserving confidentiality filtering. |
| Dashboard | `GET /reports/dashboard` (stats, charts, panels, hidden-count) | Extended with role-specific `tasks[]` computed from *visible* case ids only. |
| Audit | Append-only HMAC/SHA-256 chain, verify endpoint | Reused for every new action (all mutations audited). |
| Storage | `server/src/storage/documents.ts` was **missing from git** (a `storage/` ignore pattern) → app could not boot | Restored module + fixed `.gitignore` (repair, not rebuild). |

Gaps found against the requested modules: **no** registrar review state, **no** assignment history,
**no** hearing end-time/attendance/adjournment reason, **no** judgment revision trail,
**no** appeal transfer history, **no** closure reason/history, **no** case timeline,
**no** archive search, **no** dashboard task queues, **no** tabbed case detail.

## 1. Guiding constraints

- No backend rewrite, no table duplication, no reseed, no deleted data.
- Schema changes are **additive only** (`CREATE TABLE IF NOT EXISTS` for new workflow domains and
  `ALTER TABLE ... ADD COLUMN IF NOT EXISTS` for hearing outcome fields). Existing tables/rows are
  never dropped, altered or truncated.
- Every new write is authorised by an **existing** RBAC permission plus a role allow-list, and is
  written to the immutable audit chain.
- Confidentiality is enforced server-side in every new read path; counts only, never names, in
  dashboards/queues.
- Somali remains default; every new label goes through `shared/src/i18n.ts` (SO + EN).

## 2. Data model additions (migration `002_workflow_modules`, additive)

| Table | Purpose |
|---|---|
| `case_reviews` | Registrar decisions: `accepted` / `returned_for_correction`, mandatory reason for returns, reviewer, timestamp, resulting status. |
| `case_assignments` | Judicial assignment + reassignment history (judge, assigning officer, type, reason, assigned_at, ended_at). |
| `case_closures` | Authorised closure: type, bilingual reason, closing officer, timestamp. |
| `appeal_transfers` | Appeal court transfers: from/to court, officer, reason, timestamp. |
| `judgment_revisions` | Revision trail: revision number, officer, previous/new status, notes, content snapshot. |
| `case_workflow_events` | Unified workflow event log used by the case timeline/history tabs. |
| `hearings` (ADD COLUMN) | `attendance_json`, `outcome_notes`, `adjournment_reason`, `next_hearing_id`. |

Status transitions reuse the existing `cases.status` CHECK values (`registered → active → closed …`)
— no enum changes, no data migration.

## 3. API additions (all additive, inside existing routers)

| Method & path | Permission + role gate | Behaviour |
|---|---|---|
| `GET /cases/review-queue` | `cases:update` | Cases in `registered` with latest review; excludes confidential-hidden. |
| `POST /cases/:id/review` | `cases:update` + {court_clerk, court_admin, chief_justice} | Accept → status `active`; Return → reason ≥ 10 chars required, stays `registered`, latest review `returned_for_correction`. Judge/admin attempts → 403 audited. |
| `GET /cases/assignment-queue` | `cases:update` | Accepted-but-unassigned cases + eligible judges per court. |
| `POST /cases/:id/assign` | `cases:update` + {court_admin, chief_justice} | Validates judge role/court/active status, writes `case_assignments`, updates `cases.assigned_judge_id`. Reassignment requires reason. |
| `GET /cases/:id/assignments` | `cases:view` | Assignment history. |
| `POST /cases/:id/closure` | `cases:close_judicial` | Bilingual closure reason + type, sets `closed`, writes `case_closures` + workflow event. |
| `GET /cases/:id/closure` | `cases:view` | Closure history. |
| `GET /cases/:id/timeline` | `cases:view` | Chronological aggregate (registration, reviews, assignments, hearings, judgments, appeals, transfers, documents, closure, archive) built from existing tables + `case_workflow_events`, confidentiality aware. |
| `PATCH /cases/:id` (hardened) | `cases:update` | Closed/archived cases become immutable for non-judicial users (409 `CASE_CLOSED_LOCKED`, audited). |
| `GET /hearings/conflicts` | `hearings:view` | Preview courtroom + judge conflicts for a date/time window. |
| `POST /hearings` (hardened) | `hearings:schedule` | Adds judge double-booking 409 (`JUDGE_CONFLICT`), still courtroom 409. |
| `POST /hearings/:id/outcome` | `hearings:record_minutes` | Attendance, outcome (completed/adjourned/cancelled), adjournment reason mandatory, optional next hearing (reuses conflict checks). |
| `PATCH /judgments/:id/revise` | `judgments:record` (author or Chief Justice) | Draft/amended revisable; approved+ issued requires Chief Justice; writes revision trail. |
| `GET /judgments/:id/revisions` | `judgments:view` | Author/approval/revision history. |
| `POST /judgments/:id/approve` (hardened) | `judgments:approve` | Adds court-tier policy (Court of Appeal/Supreme-linked judgments need Chief Justice) — judicial officers only, unchanged for existing flows. |
| `GET /appeals/:id/transfers`, `POST /appeals/:id/transfer` | `appeals:adjudicate` | Receiving court must outrank the current appellate court; Supreme Court external still 403/400. |
| `GET /archives` (extended) | `archives:view` | `q`, `court_id`, `year`, `case_type`, `confidentiality` filters; confidential records stay hidden/redacted. |
| `GET /reports/dashboard` (extended) | `dashboard:view` | `tasks[]` role-specific queue with counts + module links (visible cases only). |

## 4. Frontend modules

| Route | Component | Notes |
|---|---|---|
| `/review` | `RegistrarReview.tsx` (new) | Queue + full case snapshot + documents + Accept / Return (reason) + review history. |
| `/assignments` | `JudicialAssignment.tsx` (new) | Awaiting-assignment queue, eligible same-court judges, assign/reassign (reason), history. |
| `/hearings` | `Hearings.tsx` (upgraded) | Upcoming/Past tabs, schedule form (date, start/end time, courtroom, judge), live conflict preview, outcome modal with attendance, adjournment reason, next-hearing scheduling. |
| `/judgments` | `Judgments.tsx` (upgraded) | Judge drafting workspace, status pipeline, revision editor, author/approval/revision history, policy notice. |
| `/appeals` | `Appeals.tsx` (upgraded) | Registration form w/ original case + linked judgment, hierarchy validation feedback, transfer dialog + history, Supreme Court restriction notice. |
| `/cases/:id` | `CaseDetail.tsx` (new) | Tabs: Overview, Parties, Documents, Hearings, Judgments, Appeals, Timeline, History + current status header + closure action. |
| `/archives` | `Archives.tsx` (upgraded) | Search panel (case no., party, court, year, type), integrity column + verify, authorised archive viewer. |
| `/` | `Dashboard.tsx` (upgraded) | Role-specific task queues with links, existing KPIs/charts preserved. |
| sidebar | `Layout.tsx` | New role-gated entries for Registrar Review and Judicial Assignment. |

Cross-cutting UX: `useToasts`, `Field` validation with inline errors, `Modal` confirmation for
sensitive actions (return case, close case, approve judgment, transfer appeal), loading spinners,
error `AlertBox`, navy/white/gold theme, responsive desktop/tablet grids.

## 5. Verification

1. `npm run build` (shared → client → server) must pass with zero TS errors.
2. Existing suite `npm test` must stay 32/32.
3. New workflow checks appended to the integration suite: review accept/return (+reason validation,
   judge denial), assignment eligibility/reassignment, hearing end-time/judge conflict/outcome/
   adjournment reason/next hearing, judgment revision + approval policy + clerk/admin denial,
   appeal transfer + hierarchy + Supreme Court restriction, closure + immutability, archive search
   + confidential filtering, timeline, dashboard tasks per role, audit-chain still valid.
4. Per-role HTTP walkthrough mirroring each UI action (clerk, court admin, judge, chief justice,
   records officer, system admin) against the running server, both success and rejection paths.
5. Static check that no page renders a button without a wired handler.
