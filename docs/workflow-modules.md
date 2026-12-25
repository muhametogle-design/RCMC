# Workflow modules — implementation reference

Frontend workspaces built on top of the existing RCMS backend (Express + PostgreSQL). Nothing here
replaces the existing auth, RBAC, tables or cases API: the workflow layer is **additive**.

- Migration `002_workflow_modules` (`server/src/db/migrate-workflow.ts`) adds six tables and four
  nullable hearing columns. Existing rows and statuses are untouched.
- `registered` keeps its original meaning: the registration has been submitted and is **awaiting
  registrar review**.
- Every state change writes an append-only `case_workflow_events` row *and* the existing audit log.

## Pages and routes

| Route | Page | Who can open it |
|---|---|---|
| `/review` | Registrar review queue | Court Clerk, Court Administrator, Chief Justice |
| `/assignments` | Judicial assignment | Court Administrator, Chief Justice |
| `/cases/:id` | Case detail workspace (8 tabs) + closure | any role with `cases:view` (confidentiality applied) |
| `/` | Dashboard with role-specific task tiles | any role with `dashboard:view` |
| `/hearings`, `/judgments`, `/appeals`, `/archives` | upgraded existing modules | existing permissions |

Routes are gated by permission **and** role in `client/src/App.tsx`; the navigation in
`client/src/components/Layout.tsx` uses the same rules, so a role never sees a link the API would reject.

## Endpoints

| Method & path | Permission / rule | Behaviour |
|---|---|---|
| `GET /cases/review-queue` | `cases:update` + registrar roles | submitted (`registered`) cases, latest review, document count, submitter |
| `POST /cases/:id/review` | registrar roles | `accepted` → `active`; `returned_for_correction` keeps `registered` and requires a ≥10-char reason; a second decision on an accepted case is `409` |
| `GET /cases/:id/reviews` | `cases:view` | review history |
| `GET /cases/assignment-queue?scope=all\|pending` | `cases:update` + court admin / chief | assignable accepted cases + eligible judges |
| `POST /cases/:id/assign` | court admin / chief | judge must be active judicial officer **in the case's court**; reassignment requires a ≥10-char reason; same-judge reassignment is `409` |
| `GET /cases/:id/assignments` | `cases:view` | assignment history |
| `POST /cases/:id/closure` | `cases:close_judicial` + judicial role | bilingual reasons ≥10 chars each; case becomes `closed`; second closure `409` |
| `GET /cases/:id/closure` | `cases:view` | closure history |
| `GET /cases/:id/timeline` | `cases:view` | chronological workflow events |
| `GET /cases/:id/workspace` | `cases:view` | case + documents + reviews + assignments + closures + hearings + judgments + appeals + timeline in one call |
| `GET /hearings/conflicts` | `hearings:view` | courtroom and judge collisions for a proposed slot |
| `POST /hearings/:id/outcome` | `hearings:record_minutes` | attendance, outcome notes, minutes, mandatory adjournment reason, optional next hearing (conflict-checked, `409` with `conflicts`) |
| `PATCH /judgments/:id/revise` | `judgments:record` + judicial role | append-only revision with notes ≥10 chars; issued judgments only by author or Chief Justice |
| `GET /judgments/:id/revisions` | `judgments:view` | revision history with author names |
| `POST /appeals/:id/transfer` | `appeals:adjudicate` + judicial role | receiving court must rank **above** the current appellate court; same/lower tier `400`; reason ≥10 chars |
| `GET /appeals/:id/transfers` | `appeals:view` | transfer history |
| `GET /archives?q=&court_id=&year=&case_type=&confidentiality=` | `archives:view` | server-side search over case number, party, title, court, year and type; confidential archives still excluded per user |

Judgment approval is unchanged in spirit but now enforces court policy explicitly: appellate-tier
judgments require the Chief Justice, and a Judge may only approve a judgment they authored or
presided over. Court Administrators, Clerks and Records Officers never hold `judgments:approve`, and
their attempts are denied **and audited**.

## Frontend behaviours

- All labels, buttons, validation and error messages are bilingual (Somali default, English toggle).
- Sensitive actions are confirmed: case closure, judgment approval, case acceptance.
- Mandatory-reason fields block submission until the minimum length is met, and the server re-checks.
- Loading spinners, retryable error alerts and toast confirmations on every mutation.
- Hearing scheduling performs a debounced conflict preview before saving and shows both courtroom and
  judge collisions returned in the `409` payload.
- Closed/archived cases render a lock notice; the API rejects clerical edits (`409 CASE_CLOSED_LOCKED`).
- The document tab shows each file's SHA-256 and on-demand integrity verification.

## Verification

`npm test` boots real PostgreSQL + the API and runs **154 checks**, adding the security-audit regressions described in `docs/security-audit.md` (cross-court read/write isolation, least-privilege runtime role, encrypted backup + real restore drill, privilege escalation, audit immutability, numbering/booking races, production env gate, password policy, MFA, rate limiting, idle sessions and antivirus scanning) on top of the 78 workflow checks, including every transition above
plus the negative permissions (records officer review queue 403, clerk assignment 403, court admin
closure 403, non-author judge approval 403, records officer transfer 403, closed-case edit 409).

Type/build gates: `npm run build -w shared`, `npx tsc -p client/tsconfig.json --noEmit`,
`npm run build -w client`, `npx tsc -p server/tsconfig.json --noEmit`.

Browser automation is not available in this environment, so UI verification is the type-check/build
plus the API contract; no page contains a button without a live endpoint behind it.
