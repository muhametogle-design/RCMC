# RCMS — Staging UAT Checklist

Scope: all four court levels and Chief Justice oversight, plus the cross-cutting security,
audit and recovery controls required for staging sign-off. Run against the HTTPS staging URL
with the UAT accounts below. **Do not use DEMO accounts or `Demo@RCMS2026!`** — they must be
rejected (UAT-01).

Record for every test: date/time (EAT), tester, account, case/reference number, expected vs
actual, screenshot or exported JSON, and pass/fail. Do not paste passwords into evidence.

## 0. Accounts and data setup

Passwords live in the staging secrets manager (`UAT_*_PASSWORD`). Usernames:

| Account | Role | Court | Primary use |
| --- | --- | --- | --- |
| `uat.district.clerk` | Court Clerk | Las Anod District Court (DC-LC) | Filing, district scoping |
| `uat.district.judge` | Judge | DC-LC | Hearings, judgments, closures |
| `uat.regional.judge` | Judge | RC-SOOL | Regional hearings/judgments |
| `uat.regional.admin` | Court Administrator | Sool Regional Court (RC-SOOL) | Regional administration |
| `uat.appeal.judge` | Judge | Court of Appeal (CA-SOOL) | Appeals, appellate limits |
| `uat.chief.justice` | Chief Justice | CA-SOOL | Regional oversight, sealed access, audit |
| `uat.system.admin` | System Administrator | — | User administration, non-judicial limits |
| `uat.records.officer` | Records Officer | RC-SOOL | Archives, regional read, no judgments |

Setup (operator, once):

1. Confirm `/api/v1/health` → `demo_data=false`, `runtime_role.least_privilege=true`.
2. Run `cli-verify-staging` → 14/14 PASS.
3. Create one **public** district case and one **confidential** district case via
   `uat.district.clerk` (or reuse seeded UAT cases if provided).
4. Create one regional case and one appeal case through the appropriate court accounts so the
   appeal judge has work.
5. Have `uat.chief.justice` add a sealed/confidential case, or mark an existing case confidential
   through the approved judicial workflow.
6. Take a pre-UAT encrypted backup and confirm the remote copy (operator).

## 1. Cross-cutting security baseline

| ID | Test | Steps | Expected | Evidence | Result |
| --- | --- | --- | --- | --- | --- |
| UAT-01 | DEMO credentials blocked | Open the login page; inspect for demo panel/password. Attempt `admin.demo` / `Demo@RCMS2026!` via the UI or API. | No demo credentials shown; login returns 401/423; no session cookie. | Screenshot + HTTP status | ☐ |
| UAT-02 | HTTPS + HSTS | Open `https://<staging-domain>`; inspect response headers. | Valid certificate; `Strict-Transport-Security`; no `Server` banner; HTTP redirects to HTTPS. | Browser/`curl -I` output | ☐ |
| UAT-03 | Secure session cookie | Sign in; inspect `rcms_session` in DevTools. | `HttpOnly`, `Secure`, `SameSite=Lax`; no token in localStorage/URL. | Screenshot of cookie attributes | ☐ |
| UAT-04 | Session expiry/logout | Sign in, sign out, press Back; then leave idle beyond the configured idle window (or ask operator to set a short window in a test slot). | Back/reload does not restore access; idle session rejected. | Screenshots | ☐ |
| UAT-05 | CORS allowlist | From DevTools or `curl`, send `Origin: https://evil.example` to `/api/v1/health`. | No `Access-Control-Allow-Origin` for unknown origin; staging origin allowed. | Response headers | ☐ |
| UAT-06 | No demo data banner in production mode | Open dashboard/login. | DEMO banner and demo quick-login are absent; data is UAT data only. | Screenshot | ☐ |

## 2. District court level (DC-LC)

| ID | Test | Steps | Expected | Evidence | Result |
| --- | --- | --- | --- | --- | --- |
| UAT-10 | Clerk files a district case | Sign in as `uat.district.clerk`; create a case at DC-LC. | Case created with a DC-LC number; visible to the clerk; audit `CASE_CREATED` recorded. | Case number + audit row screenshot | ☐ |
| UAT-11 | Clerk scope isolation | As the same clerk, try to open a regional/appeal case ID/URL and list cases outside DC-LC. | Outside-court case not readable (403/404); list contains only permitted court scope. | HTTP status + list screenshot | ☐ |
| UAT-12 | Clerk cannot decide a case | As clerk, attempt to record a judgment or close the case. | Blocked (403); no state change; denial audited. | Screenshot + audit event | ☐ |
| UAT-13 | Judge hearings and judgment | As `uat.district.judge`, open the filed case, schedule a hearing, record a judgment, close it. | Actions succeed within judicial authority; workflow events recorded; case status updates. | Hearing/judgment screenshots | ☐ |
| UAT-14 | Regional admin cannot reach into district | As `uat.regional.admin`, open the district case URL and attempt a review action. | Read/mutation denied (403) by court-scope policy; denial audited. | HTTP status | ☐ |
| UAT-15 | Confidential case default-deny | As the clerk, open the confidential district case. | Denied; no metadata/title leakage beyond the permitted stub. | Screenshot | ☐ |

## 3. Regional court level (RC-SOOL)

| ID | Test | Steps | Expected | Evidence | Result |
| --- | --- | --- | --- | --- | --- |
| UAT-20 | Regional admin case administration | As `uat.regional.admin`, create a regional case and assign a judge. | Created/assigned; audit events for both actions. | Case number + assignment | ☐ |
| UAT-21 | Regional admin cannot approve judgments | Attempt to record/approve a judgment as regional admin. | Blocked (403); separation of duties preserved. | Screenshot | ☐ |
| UAT-22 | Regional judge workflow | As `uat.regional.judge`, schedule and decide a regional case. | Permitted judicial actions succeed. | Hearing/judgment | ☐ |
| UAT-23 | Records Officer regional read | As `uat.records.officer`, open regional and district case **metadata** according to policy. | Region-wide read works; sealed/confidential content denied. | Screenshots | ☐ |
| UAT-24 | Records Officer archives, no judicial powers | Create/open an archive entry; attempt to record a judgment or alter a decision. | Archive allowed; judicial mutation blocked (403). | Screenshots | ☐ |
| UAT-25 | User administration scope | As regional admin, list users and attempt to create a system administrator. | Only permitted roles/courts manageable; system-admin creation denied. | Screenshot | ☐ |

## 4. Court of Appeal level (CA-SOOL)

| ID | Test | Steps | Expected | Evidence | Result |
| --- | --- | --- | --- | --- | --- |
| UAT-30 | Appeal judge sees appellate work | As `uat.appeal.judge`, open the appeal case and the appeals list. | Appeal case visible; district-origin details shown read-only. | Screenshot | ☐ |
| UAT-31 | Appeal judge cannot close a district case | Attempt to close/decide the underlying district case. | Denied (403); no district state change. | HTTP status | ☐ |
| UAT-32 | Appeal workflow | Record an appellate hearing/judgment on the appeal case. | Appellate actions succeed and are audited. | Screenshot + audit | ☐ |
| UAT-33 | Cross-court reading limits | Try to open a district case outside the appeal scope (e.g. unrelated confidential district file). | Denied unless policy explicitly grants oversight. | HTTP status | ☐ |

## 5. Supreme Court (external tracking only)

| ID | Test | Steps | Expected | Evidence | Result |
| --- | --- | --- | --- | --- | --- |
| UAT-40 | No Supreme Court case creation | As regional admin/chief justice, attempt to create a case at `SC-NAT-EXT`. | Rejected (400/403); Supreme Court is external tracking only. | Screenshot | ☐ |
| UAT-41 | Referral tracking | Create/advance an appeal/referral to the external Supreme Court reference. | Only the referral/tracking record is created; no national-court data is editable locally. | Screenshot | ☐ |
| UAT-42 | Status visibility | Open the Supreme Court reference record. | Status/ref are read-only; no judicial mutations offered. | Screenshot | ☐ |

## 6. Chief Justice oversight

| ID | Test | Steps | Expected | Evidence | Result |
| --- | --- | --- | --- | --- | --- |
| UAT-50 | Regional read oversight | As `uat.chief.justice`, open cases from district, regional and appeal levels. | Read access across the region per approved policy. | Screenshots | ☐ |
| UAT-51 | Sealed case access | Open the sealed/confidential case. | Permitted for Chief Justice; access audited. | Screenshot + audit | ☐ |
| UAT-52 | Audit chain verification | Trigger **Verify audit chain** (UI or `POST /api/v1/audit-logs/verify-chain`). | `valid: true`, entries > 0, no broken link. | JSON screenshot | ☐ |
| UAT-53 | Signed audit export | Export JSON and NDJSON; verify offline with `npx tsx scripts/verify-audit-export.ts <file>`. | Signature, payload hash and chain verify; entry count matches. | Export + verifier output | ☐ |
| UAT-54 | Oversight is not a super-admin | As Chief Justice, attempt user/system settings changes outside judicial authority. | Denied per role matrix (no silent superuser). | Screenshot | ☐ |
| UAT-55 | Chief Justice decisions | Record a judicial decision where policy allows. | Allowed and audited; no separation-of-duties conflict. | Screenshot | ☐ |

## 7. System Administrator separation

| ID | Test | Steps | Expected | Evidence | Result |
| --- | --- | --- | --- | --- | --- |
| UAT-60 | Regional read but no sealed access | As `uat.system.admin`, open a regional case and the sealed case. | Regional read works; sealed case denied (403). | Screenshots | ☐ |
| UAT-61 | User administration | Create/disable a UAT test user (non-judicial), then sign in as it. | Account lifecycle works; disabling blocks login; no system-admin escalation by non-admin. | Screenshots + audit | ☐ |
| UAT-62 | No judicial powers | Attempt to record a judgment or alter a decision. | Blocked (403). | Screenshot | ☐ |
| UAT-63 | Audit visibility without mutation | Open audit logs; attempt to edit/delete an entry. | Read/export allowed per role; mutation impossible (no UI/API, DB denies). | Screenshot + verifier | ☐ |

## 8. Documents, audit and recovery

| ID | Test | Steps | Expected | Evidence | Result |
| --- | --- | --- | --- | --- | --- |
| UAT-70 | Upload/download + hash | Upload a PDF/Png under the size limit on a permitted case; download it. | Upload succeeds (ClamAV clean); SHA-256 shown matches download; wrong-court access denied. | File + hash | ☐ |
| UAT-71 | Malware fail-closed | Upload the EICAR test string as `.txt` (approved security test only). | Rejected as malware; file not stored; audit event. | Screenshot | ☐ |
| UAT-72 | Audit completeness | Perform UAT-10, UAT-13, UAT-51 and UAT-61; search audit logs. | Every action has actor, role, entity, outcome and timestamp. | Audit screenshots | ☐ |
| UAT-73 | Backup/restore readiness | Operator lists the latest local + remote backup, runs `cli-restore` into a throwaway DB, and verifies counts/documents. | Restore `ok:true`, zero mismatches, expected row/document counts. | Restore JSON | ☐ |
| UAT-74 | Health/runtime role | `GET /api/v1/health` | `status=ok`, `demo_data=false`, `runtime_role.role=rcms_app_runtime`, `least_privilege=true`. | JSON | ☐ |

## 9. Exit criteria

All must be true before staging sign-off:

* All UAT-01…UAT-74 P0 items pass; any waiver is documented, approved and linked to a risk.
* No open Critical/High security finding introduced or observed during UAT.
* DEMO credentials are rejected and no DEMO accounts exist in the database.
* At least one full backup/restore drill passed during the UAT window.
* Audit chain verifies and at least one signed export was verified offline.
* Rollback procedure (`docs/staging-rollback.md`) was walked through at least in tabletop form;
  a live rollback rehearsal is recommended before production.

## 10. Evidence template

```
Test ID:            UAT-__
Date/time (EAT):    YYYY-MM-DD HH:MM
Tester:
Account/role:
Case/reference:
Expected:
Actual:
Result:             PASS / FAIL / BLOCKED
Evidence:           <file/screenshot/JSON path, SHA-256 for exports>
Defect/notes:
```
