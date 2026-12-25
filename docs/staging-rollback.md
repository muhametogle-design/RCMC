# RCMS — Staging Rollback Guide

Rollback is a first-class operation: every deployment must be preceded by an encrypted backup
and every deploy must record its image tag. The app runs forward-only migrations at startup, so
rolling the application image back without restoring the database is only safe when the release
contains no schema changes.

**Never** drop the current staging database until the rollback target has served a full UAT smoke
and its backup has been archived remotely.

## 1. Decide the rollback type

| Situation | Action |
| --- | --- |
| Bad UI/config change, no migration | App-only rollback (§2) |
| Migration or data corruption, schema incompatible with previous image | Database restore + app rollback (§3) |
| Disk/host loss | Rebuild host, restore from remote (§3.3) |
| Only a document is corrupt | Restore the document from the backup into a fresh directory, verify SHA-256, then repoint `RCMS_ACTIVE_DOCUMENTS_DIR` |
| Secrets compromised | Rotate secrets, revoke sessions, restore only if tampering is suspected; audit export before cleanup |

Record decisions and commands in the incident log; do not paste passwords into it.

## 2. App-only rollback (no schema change)

Previous image tags are recorded during deploy (`RCMS_IMAGE=rcms-staging:<sha>`).

```bash
export PREV_IMAGE="rcms-staging:<previous-sha>"
docker image inspect "$PREV_IMAGE" >/dev/null && echo "image present"

RCMS_IMAGE="$PREV_IMAGE" docker compose --env-file deploy/staging/.env.staging \
  -f deploy/staging/docker-compose.staging.yml up -d --no-deps app

docker compose --env-file deploy/staging/.env.staging \
  -f deploy/staging/docker-compose.staging.yml ps app
docker compose --env-file deploy/staging/.env.staging \
  -f deploy/staging/docker-compose.staging.yml logs --tail=50 app
```

Verify:

```bash
curl -fsS "https://${STAGING_DOMAIN}/api/v1/health"
docker compose --env-file deploy/staging/.env.staging \
  -f deploy/staging/docker-compose.staging.yml run --rm --no-deps \
  app node server/dist/cli-verify-staging.js
```

If the old image cannot read the new schema, or `/health` reports a migration/database error,
proceed to §3.

## 3. Database + application rollback (restore into a NEW database)

The restore CLI never overwrites the live database: it creates `rcms_staging_rollback_<UTC
timestamp>`, applies migrations from the **current** image, restores every row and every document
byte, and verifies hashes. The old database stays intact for forensics.

### 3.1 Choose the artefact

Use the pre-deploy backup printed in the deploy log, or list local/remote artefacts:

```bash
docker compose --env-file deploy/staging/.env.staging \
  -f deploy/staging/docker-compose.staging.yml run --rm --no-deps \
  app sh -c 'ls -lt /var/lib/rcms/storage/backups/*.enc | head'

docker compose --env-file deploy/staging/.env.staging \
  -f deploy/staging/docker-compose.staging.yml --profile backup \
  exec backup-remote rclone lsjson rcms-staging:rcms-staging/backups
```

### 3.2 Stop the app, restore, repoint, restart

```bash
export ARTIFACT="rcms-sool-<UTC>.snapshot.json.enc"      # filename only
export ROLLBACK_DB="rcms_staging_rollback_$(date -u +%Y%m%d%H%M%S)"
export ROLLBACK_DOCS="/var/lib/rcms/storage/rollback-docs-$(date -u +%Y%m%d%H%M%S)"

docker compose --env-file deploy/staging/.env.staging \
  -f deploy/staging/docker-compose.staging.yml stop app

# Restore with the image that CREATED the backup (its migration set matches the artefact)
export PREV_IMAGE="rcms-staging:<previous-sha>"
RCMS_IMAGE="$PREV_IMAGE" docker compose --env-file deploy/staging/.env.staging \
  -f deploy/staging/docker-compose.staging.yml run --rm --no-deps \
  app node server/dist/cli-restore.js "/var/lib/rcms/storage/backups/$ARTIFACT" \
  --database "$ROLLBACK_DB" --documents-dir "$ROLLBACK_DOCS" | tee /tmp/rollback-restore.json

# The restore must report "ok": true, empty mismatches and matching document counts.
```

Set the active database and document directory in `deploy/staging/.env.staging` (the Compose
anchor uses these values for both the app and backup containers):

```dotenv
RCMS_ACTIVE_DB=rcms_staging_rollback_YYYYMMDDHHMMSS
RCMS_ACTIVE_DOCUMENTS_DIR=/var/lib/rcms/storage/rollback-docs-YYYYMMDDHHMMSS
```

Then restart with the previous image as well:

```bash
RCMS_IMAGE="$PREV_IMAGE" docker compose --env-file deploy/staging/.env.staging \
  -f deploy/staging/docker-compose.staging.yml up -d app

RCMS_IMAGE="$PREV_IMAGE" docker compose --env-file deploy/staging/.env.staging \
  -f deploy/staging/docker-compose.staging.yml --profile backup up -d backup backup-remote
```

Wait for the runtime-role log line, then verify:

```bash
curl -fsS "https://${STAGING_DOMAIN}/api/v1/health"
docker compose --env-file deploy/staging/.env.staging \
  -f deploy/staging/docker-compose.staging.yml run --rm --no-deps \
  app node server/dist/cli-verify-staging.js
```

### 3.3 Restore when the host is lost

```bash
mkdir -p restore && chmod 700 restore

# Pull the remote artefact into a host directory (the rclone container only mounts backups ro)
docker compose --env-file deploy/staging/.env.staging \
  -f deploy/staging/docker-compose.staging.yml --profile backup run --rm --no-deps \
  --entrypoint rclone -v "$PWD/restore:/restore" backup-remote \
  copyto rcms-staging:rcms-staging/backups/<artifact>.enc "/restore/<artifact>.enc"

sha256sum "restore/<artifact>.enc"
# Compare with sha256 printed by the backup job. Mismatch ⇒ do not restore; re-download.

# Rebuild/retrieve the release image that created the artefact, without starting the app
export PREV_IMAGE="rcms-staging:<release-that-created-the-artefact>"
RCMS_IMAGE="$PREV_IMAGE" docker compose --env-file deploy/staging/.env.staging \
  -f deploy/staging/docker-compose.staging.yml build app
docker compose --env-file deploy/staging/.env.staging \
  -f deploy/staging/docker-compose.staging.yml up -d postgres clamav

RCMS_IMAGE="$PREV_IMAGE" docker compose --env-file deploy/staging/.env.staging \
  -f deploy/staging/docker-compose.staging.yml run --rm --no-deps \
  -v "$PWD/restore:/restore:ro" app \
  node server/dist/cli-restore.js "/restore/<artifact>.enc" \
  --database rcms_staging_restored_$(date -u +%Y%m%d%H%M%S) \
  --documents-dir /var/lib/rcms/storage/restored-docs-$(date -u +%Y%m%d%H%M%S)
```

Update `RCMS_ACTIVE_DB` / `RCMS_ACTIVE_DOCUMENTS_DIR` as in §3.2, start Caddy + app, verify, and
re-point the backup profile at the restored database.

## 4. After any rollback

1. Run the verifier and the UAT smoke (`docs/uat-checklist.md`, abbreviated).
2. Confirm `/api/v1/health` reports `runtime_role.role=rcms_app_runtime`,
   `least_privilege=true`, `demo_data=false`.
3. Take a fresh encrypted backup of the rolled-back state and confirm the remote copy.
4. Export audit logs for the incident window (`docs/audit-export.md`) and archive the signed file.
5. Keep the failed database and its logs until the post-incident review closes; drop it only with
   written approval:
   ```bash
   docker compose --env-file deploy/staging/.env.staging \
     -f deploy/staging/docker-compose.staging.yml exec postgres \
     psql -U "$POSTGRES_OWNER_USER" -d postgres -c 'DROP DATABASE "rcms...";'
   ```
   (Run from a shell that has sourced the env file, or substitute the owner name explicitly.)
6. Record the restored artefact name, SHA-256, database name, image tag and verification output in
   the release log.

## 5. Important invariants

* **Encryption key**: without `RCMS_BACKUP_ENCRYPTION_KEY` the artefacts are unrecoverable. Keep
  it in the secrets manager, escrow a copy, and never rotate it by overwriting (keep old keys for
  old artefacts).
* **Audit HMAC key**: changing `RCMS_AUDIT_SECRET` makes historical chain verification fail.
  Rotate only with a documented chain cut-over.
* **Runtime role**: a restored database needs the runtime role grants; the app reapplies them at
  startup on the new database.
* **Documents**: the restore writes a new directory; do not point two apps at the same directory
  during a rollback.
