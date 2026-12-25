# RCMS Disaster Recovery Runbook

Applies to the RCMS PostgreSQL 16 database (`rcms_sool`) and the document store
(`data/storage/documents`).

## 1. Backup model

| Property | Value |
| --- | --- |
| Mechanism | `rcms_full_snapshot_v3`: every `public` table (including credential hashes) **plus every document's bytes, size and SHA-256**; native `pg_dump` custom archive when a `pg_dump` binary is available |
| Encryption | AES-256-GCM, key derived with scrypt from `RCMS_BACKUP_ENCRYPTION_KEY`; file header `RCMSBK01` |
| Integrity | SHA-256 of the **ciphertext** is stored in `backup_records.sha256_hash` and returned by the API |
| Location | `RCMS_BACKUPS_DIR` (default `data/storage/backups`), files `rcms-sool-<timestamp>.snapshot.json.enc`, mode `0600` |
| Off-host copy | When `RCMS_BACKUP_OFFHOST_DIR` is set, each encrypted artefact is copied there, chmod 0600, and the copy's SHA-256 verified before the API reports success |
| Retention | `RCMS_BACKUP_RETENTION_DAYS` (default 30 days) and `RCMS_BACKUP_MAX_FILES` (default 30); applied after every successful backup |
| Trigger | `POST /api/v1/settings/backups` (permission `backup:create`, Chief Justice / System Administrator) |
| Audit | Each backup emits a `BACKUP_CREATED` audit event with filename, SHA-256, size and retention deletions |

The backup payload is encrypted **before** it touches disk; plaintext snapshots are never
written. A tampered ciphertext fails GCM authentication (covered by an integration check).

### Scheduled backups (host cron)

```bash
# 02:15 every day — authenticate, create an encrypted backup, prune per retention policy
15 2 * * * curl -sS -X POST https://rcms.example/api/v1/settings/backups \
  -H "Cookie: rcms_session=$RCMS_BACKUP_SESSION" \
  --fail-with-body >> /var/log/rcms-backup.log 2>&1
```

Use a dedicated service account holding only `settings:view` + `backup:create`, rotate its
session regularly, and store a copy of the encrypted artefact off-host (S3-compatible bucket
with object lock is recommended). **Never** copy the encryption key next to the backups.

### Key management

* `RCMS_BACKUP_ENCRYPTION_KEY` is mandatory in production (startup fails on the DEMO default).
* Keep the key in a secrets manager / HSM-backed store; escrow a sealed copy with a second
  custodian. Losing the key makes every backup unrecoverable.
* Rotation: deploy the new key, create a fresh backup, verify a restore drill with the new key,
  then retire the old key after the retention window.

## 2. Restore drill (rehearsed, non-destructive)

The integration suite performs a **real restore** on every run:

1. Create a throwaway database `rcms_restore_drill_<timestamp>`.
2. Apply migrations to it (same code version).
3. Decrypt the latest backup and rehydrate every table in dependency order.
4. Rehydrate every document byte into a temporary directory and verify each SHA-256.
5. Compare source/target row counts and document counts; any shortfall is a failure.
6. Drop the throwaway database and delete the temporary document directory.

The integration suite additionally deletes the local backup artefact and restores **from the
off-host copy**, proving the DR path does not depend on the primary backup directory.

```bash
npm test          # section 16b: "Encrypted backup restores into a fresh database (row counts match)"
```

Production rehearsal (never against the live database):

```bash
# 1. Take a fresh encrypted backup via the API and note the filename
# 2. On an isolated host with the same code version + key:
createdb rcms_restore_check
RCMS_RESTORE_DB=rcms_restore_check npx tsx scripts/restore-drill.ts <backup-file>
```

`scripts/restore-drill.ts` prints per-table source/target counts, schema version and any
mismatch, then leaves the restored database in place for spot checks.

## 3. Full disaster recovery procedure

**Targets:** RPO ≤ 24 h (daily backups), RTO ≤ 4 h. Take an ad-hoc backup before any
migration or infrastructure change to reduce RPO to minutes.

1. **Declare** the incident and freeze writes (stop the application instances).
2. **Provision** a clean PostgreSQL 16 instance and database `rcms_sool`.
3. **Restore the schema** by running the current release's migrations as the owner:
   `DATABASE_URL=... npm run db:migrate` (forward-only; see `docs/migration-recovery.md`).
4. **Decrypt and restore the newest verified backup** with `scripts/restore-drill.ts`
   (it targets an explicitly named database and verifies row counts).
5. **Provision the least-privilege runtime role** (done automatically at startup):
   `RCMS_APP_DB_PASSWORD`, `RCMS_DB_RUNTIME_ROLE`, `RCMS_RUNTIME_DATABASE_URL`.
6. **Documents are inside the encrypted backup** (`rcms_full_snapshot_v3`). The restore service
   writes them to the document directory and verifies each SHA-256. If an older database-only
   artefact is used, restore documents from the off-host copy and verify each
   `case_documents.sha256_hash` before opening the system.
7. **Verify the audit hash chain**: `POST /api/v1/audit-logs/verify-chain` must report
   `valid: true`. Do not open the system to users if the chain is broken — preserve the
   restored copy for forensics.
8. **Smoke test** the four court levels (Playwright `e2e/court-levels.spec.ts`), then re-enable
   traffic and record the incident, backup filename and restore report.

## 4. Failure scenarios

| Scenario | Action |
| --- | --- |
| Backup file missing/corrupt | Try the previous artefact; verify SHA-256 against `backup_records`. If no valid artefact exists, restore from the off-host replica. |
| Encryption key unavailable | Stop. Recover the escrowed key. Do not attempt to rebuild a key — GCM ciphertext is unrecoverable without it. |
| Restore row-count mismatch | Keep the throwaway database, inspect the failing table, re-run from the last known-good backup. Never point the app at a partially restored database. |
| Audit chain invalid after restore | Treat as tampering/data loss: preserve evidence, do not run the app, escalate to the Chief Justice and System Administrator. |
| Storage/documents lost | Recover document bytes from the latest encrypted backup (they are embedded) or the off-host document copy; every hash is verified during restore. |
