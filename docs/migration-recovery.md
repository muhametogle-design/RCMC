# Migration Strategy and Recovery

RCMS uses **forward-only, idempotent migrations**. There are no `down` migrations: rolling a
database backwards by script is unsafe for judicial records, so recovery always means
"restore the pre-migration backup, fix forward, re-apply".

## 1. How migrations run

| File | Content | Guard |
| --- | --- | --- |
| `server/src/db/migrate.ts` | `001_initial_rcms_sool_schema` | `CREATE TABLE IF NOT EXISTS`, `INSERT ... ON CONFLICT DO NOTHING` |
| `server/src/db/migrate-workflow.ts` | `002_workflow_modules` | additive `ALTER TABLE ... ADD COLUMN IF NOT EXISTS` |
| `server/src/db/migrate-security.ts` | `003_security_hardening` | append-only triggers + scheduler index, runs in a transaction |
| `server/src/db/migrate-hardening.ts` | `004_runtime_hardening` | session idle tracking + MFA columns, runs in a transaction |

* `schema_migrations` records each applied name exactly once; every runner first checks its
  own migration name and is safe to re-run (verified by the integration suite:
  "Migrations are idempotent and can be re-run safely").
* Migrations always execute on the **owner** connection (`getOwnerPool()`), never on the
  least-privilege runtime role. The application swaps to the runtime role only after migrations
  and seeding finish.
* Startup order: `initDatabase` → `runMigrations` → `seedDemoDataIfEmpty` (DEMO only) →
  `activateRuntimeRole` → HTTP listen. A migration failure aborts startup before traffic.

## 2. Pre-migration checklist

1. Take an encrypted backup and confirm its SHA-256 (`docs/disaster-recovery.md`).
2. Copy the artefact off-host; verify the restore drill passes on a staging database.
3. Confirm the release's migration set is additive/idempotent and reviewed.
4. Announce a maintenance window (writes stopped) — RPO becomes the backup age.

## 3. Applying migrations

```bash
# Owner connection only (DDL). Runtime role cannot run DDL by design.
export DATABASE_URL='postgres://rcms_owner:...@db:5432/rcms_sool'
npm run db:migrate
```

The process prints success; verify `SELECT name FROM schema_migrations ORDER BY id` contains
the expected new entries and deployment health checks pass before re-opening traffic.

## 4. Recovery after a failed migration

Migrations run in transactions where data is changed (`003`, `004`), so a failure rolls back
that migration's own changes. The database may still hold earlier migrations from the same
release.

| Symptom | Recovery |
| --- | --- |
| Migration throws, transaction rolled back | Fix the migration code forward (new statement/guard), redeploy. Do **not** delete rows from `schema_migrations` unless the migration recorded success before failing. |
| Migration recorded success but schema is incomplete | Restore the pre-migration backup, correct the migration, re-apply from the backup. Editing a migration that has already run in another environment is forbidden — ship a new forward migration instead. |
| Partially applied state across files | Restore the pre-migration backup. Forward-only recovery cannot reliably reconcile a half-applied release. |
| Need to undo a release in production | Restore the pre-release backup into a clean database and point the previous application version at it. Never run ad-hoc `DROP`/`ALTER` against the live database. |
| `schema_migrations` name missing but objects exist | Use `IF NOT EXISTS` guards and re-run; the runners are idempotent. If objects conflict, compare against the expected DDL and restore if ambiguous. |

**Never** disable the audit triggers, drop `audit_logs`, or edit audit rows during recovery.
The runtime role holds no DDL/trigger privileges, and audit tables are append-only at the
database level even for the owner.

## 5. Verification after any migration or recovery

```bash
npm run build -w shared
npx tsc -p server/tsconfig.json --noEmit
PGDATA_DIR=/tmp/rcms-pg-verify EMBEDDED_PG_PORT=55480 npm test    # includes idempotency + restore drill
curl -s -X POST https://rcms.example/api/v1/audit-logs/verify-chain -H "Cookie: ..."   # valid: true
```

Playwright (`e2e/court-levels.spec.ts`) is the final acceptance gate once a browser runtime is
available on the host.

## 6. Known limitations

* No automatic pre-migration backup is taken by the migration runner; the checklist above is
  mandatory. (A future release should wrap `db:migrate` with an automatic encrypted backup.)
* Long-running `ALTER TABLE` statements lock writes; the current migrations are additive and
  small, but production should still run inside a maintenance window.
* There is no migration checksum verification, so a modified historical migration will not be
  detected automatically. Review discipline + `schema_migrations` audit is the control.
