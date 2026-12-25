# RCMS — Staging Deployment Guide

Status: **prepared, not deployed.** All files in this guide are committed on
`arena/9601a3ea-rcmc` (PR #2). The validation sandbox has no Docker daemon, so the image and
Compose stack have not been executed; the application paths they configure (production env gate,
runtime role, HTTPS cookie flags, CORS, demo-credential refusal, encrypted backup, restore) were
executed directly against PostgreSQL and are recorded in `docs/evidence/`.

Do **not** merge PR #2 or deploy to production as part of staging preparation.

## 1. What this stack contains

```
Internet ──▶ Caddy :443 (automatic TLS, HSTS, reverse proxy)
              │ edge network
              ▼
            app (Node 22, NODE_ENV=production, runtime role rcms_app_runtime)
              │ internal network          │ volumes
              ▼                           ▼
        PostgreSQL 16.4             rcms-storage (documents/backups)
        postgres:5432               rcms-offhost (verified backup copy)
              ▲
        ClamAV daemon (INSTREAM scanning, fail-closed uploads)

backup profile:  app image + backup-loop.sh  → encrypted snapshot every 6h
backup-remote:   rclone → S3-compatible bucket (encrypted artefacts only)
```

The app never publishes a host port. PostgreSQL has no published port and no route from the
edge network. Caddy is the only internet-facing service.

## 2. Evidence reviewed before staging work

`docs/final-release-validation.md` and `docs/evidence/` were reviewed at commit `c48895f`:

* 154/154 integration checks (`integration-154.txt`).
* 8/8 Chromium E2E tests across all four court levels plus Chief Justice oversight
  (`browser-e2e.txt`).
* 16/16 two-instance startup/shutdown/session/audit checks (`multi-instance.json`).
* 6/6 migration-recovery checks (`migration-recovery.json`).

`git ls-remote origin refs/heads/arena/9601a3ea-rcmc` confirmed the remote branch contained
`c48895f` before this staging work began. New staging commits are ordinary descendants; the PR
head is the source of truth.

## 3. Infrastructure requirements

| Requirement | Minimum / specification |
| --- | --- |
| Host | Linux x86_64, 4 vCPU, 8 GB RAM, 100 GB SSD, Docker Engine 26+ with Compose v2 |
| DNS | `STAGING_DOMAIN` A/AAAA record pointing at the host (public or VPN-restricted) |
| Network | Inbound TCP 80/443; outbound TCP 443 (ACME, ClamAV signatures, object storage); no inbound 5432 |
| TLS | Automatic Let's Encrypt certificates through Caddy; port 80 reachable for HTTP-01 |
| Object storage | S3-compatible bucket (AWS S3, MinIO, R2, B2) with versioning; remote backups only |
| Secrets | A secrets manager or 1Password/Vault to hold `.env.staging`; file mode 0600 |
| Mail | Not required; account provisioning is an operator CLI |
| Monitoring | External HTTPS check on `/api/v1/health`; log shipping is recommended (stdout JSON/text) |
| PostgreSQL | Containerised 16.4 for staging. Production should use a managed PostgreSQL 16 with TLS (`sslmode=require`) and automated storage snapshots. The owner role must be able to `CREATE ROLE`/`ALTER ROLE` so the app can create/refresh `rcms_app_runtime` (otherwise pre-create it with the privileges in `server/src/db/runtimeRole.ts`) |
| ClamAV | `clamav/clamav:stable`; first signature download needs egress and can take 5–15 minutes |
| Backup | Remote bucket lifecycle (e.g. 90 days) plus the app's 30-day local retention |
| Access | SSH restricted to operators; no shared root login; host firewall allows 80/443 only |

For a **production** deployment, replace the `postgres` service with a managed database and set
`DATABASE_URL`/`RCMS_RUNTIME_DATABASE_URL` to TLS-protected URLs; keep the runtime role setup
and all application secrets unchanged. Staging uses container networking, so PostgreSQL traffic
is not TLS inside the private Docker network.

## 4. Preflight

```bash
git clone https://github.com/muhametogle-design/RCMC.git
cd RCMC
git fetch origin
git checkout arena/9601a3ea-rcmc
git merge --ff-only origin/arena/9601a3ea-rcmc
git log --oneline -1
git merge-base --is-ancestor c48895f HEAD && echo "validated commit present"

docker --version && docker compose version
```

Confirm the PR is still unmerged and record the deploy SHA:

```bash
gh pr view 2 --json number,state,headRefOid
export RCMS_DEPLOY_SHA="$(git rev-parse HEAD)"
echo "$RCMS_DEPLOY_SHA"
```

## 5. Configure secrets

```bash
cp deploy/staging/.env.staging.example deploy/staging/.env.staging
chmod 600 deploy/staging/.env.staging

# Generate each value separately; 64 hex chars are URL-safe.
for k in POSTGRES_OWNER_PASSWORD RCMS_APP_DB_PASSWORD RCMS_SESSION_SECRET \
         RCMS_AUDIT_SECRET RCMS_BACKUP_ENCRYPTION_KEY; do
  echo "$k=$(openssl rand -hex 32)"
done

# UAT passwords must satisfy the password policy (upper/lower/digit/symbol); base64 does.
for k in UAT_SYSTEM_ADMIN_PASSWORD UAT_CHIEF_JUSTICE_PASSWORD UAT_REGIONAL_ADMIN_PASSWORD \
         UAT_DISTRICT_CLERK_PASSWORD UAT_DISTRICT_JUDGE_PASSWORD UAT_REGIONAL_JUDGE_PASSWORD \
         UAT_APPEAL_JUDGE_PASSWORD UAT_RECORDS_OFFICER_PASSWORD; do
  echo "$k=$(openssl rand -base64 36 | tr -d '\n')Aa1-"
done

# Used by the commands below (non-secret values only)
export STAGING_DOMAIN="$(grep -E '^STAGING_DOMAIN=' deploy/staging/.env.staging | cut -d= -f2-)"
echo "$STAGING_DOMAIN"
```

Edit `deploy/staging/.env.staging` and replace every `REPLACE_*` value, including the eight
`UAT_*_PASSWORD` values (unique per account, 12+ chars with upper/lower/digit/symbol, never
`Demo@RCMS2026!`). Set `STAGING_DOMAIN` and `CORS_ALLOWED_ORIGINS` to the same HTTPS origin.
Do not commit this file; `.gitignore` excludes it.

Verify placeholders are gone without printing secrets:

```bash
grep -n 'REPLACE_WITH' deploy/staging/.env.staging && echo 'STOP: placeholders remain' || echo OK
```

Remote backup credentials:

```bash
cp deploy/staging/secrets/rclone.conf.example deploy/staging/secrets/rclone.conf
chmod 600 deploy/staging/secrets/rclone.conf
# Fill access_key_id / secret_access_key, or use env_auth with an instance role.
# Set RCMS_BACKUP_REMOTE=rcms-staging:rcms-staging/backups in .env.staging.
```

## 6. Build and start

```bash
# Validate interpolation and YAML first (does not print secret values)
docker compose --env-file deploy/staging/.env.staging \
  -f deploy/staging/docker-compose.staging.yml config --quiet

export RCMS_IMAGE="rcms-staging:$(git rev-parse --short HEAD)"
RCMS_IMAGE="$RCMS_IMAGE" docker compose --env-file deploy/staging/.env.staging \
  -f deploy/staging/docker-compose.staging.yml build app

RCMS_IMAGE="$RCMS_IMAGE" docker compose --env-file deploy/staging/.env.staging \
  -f deploy/staging/docker-compose.staging.yml up -d postgres clamav app caddy

docker compose --env-file deploy/staging/.env.staging \
  -f deploy/staging/docker-compose.staging.yml ps
docker compose --env-file deploy/staging/.env.staging \
  -f deploy/staging/docker-compose.staging.yml logs -f --tail=100 app
```

Wait until the app log shows:

```
Runtime least-privilege role active: rcms_app_runtime (superuser=false, ownsTables=false)
Regional Court Management System listening on http://0.0.0.0:3000 (env: production)
DEMO DATA disabled — only provisioned staging/production records are served.
```

Caddy should obtain a certificate within ~60 seconds; test from the host:

```bash
curl -fsS "https://${STAGING_DOMAIN}/api/v1/health" | tee /tmp/health.json
python3 -m json.tool /tmp/health.json | grep -E 'status|demo_data|runtime_role'
```

Expected: `"status": "ok"`, `"demo_data": false`, role `rcms_app_runtime`.

## 7. Provision UAT accounts (no DEMO credentials)

```bash
docker compose --env-file deploy/staging/.env.staging \
  -f deploy/staging/docker-compose.staging.yml run --rm --no-deps \
  -e RCMS_ALLOW_UAT_PROVISION=true \
  app node server/dist/cli-provision-uat.js
```

This creates the eight UAT accounts and the reference courts with `is_demo_data = FALSE`,
refuses to run outside `RCMS_DEPLOYMENT_ENV=staging`, refuses DEMO mode and the shared DEMO
password, and never prints passwords. Accounts:

| Username | Role | Court |
| --- | --- | --- |
| `uat.system.admin` | System Administrator | — |
| `uat.chief.justice` | Chief Justice | Court of Appeal (regional oversight) |
| `uat.regional.admin` | Court Administrator | Regional Court |
| `uat.district.clerk` | Court Clerk | Las Anod District Court |
| `uat.district.judge` | Judge | Las Anod District Court |
| `uat.regional.judge` | Judge | Regional Court |
| `uat.appeal.judge` | Judge | Court of Appeal |
| `uat.records.officer` | Records Officer | Regional Court |

Passwords rotate after UAT. The accounts are **not** demo accounts: they cannot be created by
the demo seed, carry no `.demo` suffix and are rejected by the production start guard only if
misconfigured; see §9.

## 8. Take the first backup and start remote replication

```bash
# One immediate encrypted snapshot (DB + documents + audit), copied to the off-host volume
docker compose --env-file deploy/staging/.env.staging \
  -f deploy/staging/docker-compose.staging.yml run --rm --no-deps \
  app node server/dist/cli-backup.js

# Start the 6-hourly generator and the rclone mirror
docker compose --env-file deploy/staging/.env.staging \
  -f deploy/staging/docker-compose.staging.yml --profile backup up -d backup backup-remote
docker compose --env-file deploy/staging/.env.staging \
  -f deploy/staging/docker-compose.staging.yml logs --tail=50 backup backup-remote
```

The snapshot is AES-encrypted with `RCMS_BACKUP_ENCRYPTION_KEY`, includes every document's
bytes, and is written mode 0600. `RCMS_BACKUP_OFFHOST_DIR` receives a SHA-256-verified copy before
the CLI reports success. `backup-remote` copies the artefact to the S3 bucket and runs
`rclone check --checksum` after each copy.

Verify the remote object once:

```bash
# Compare the newest local artefact with the remote copy (SHA-256 must match)
docker compose --env-file deploy/staging/.env.staging \
  -f deploy/staging/docker-compose.staging.yml --profile backup \
  exec backup-remote sh /scripts/verify-remote-backup.sh

# Optionally list the remote archive
docker compose --env-file deploy/staging/.env.staging \
  -f deploy/staging/docker-compose.staging.yml --profile backup \
  exec backup-remote rclone lsjson rcms-staging:rcms-staging/backups
```

## 9. Deployment verification

Run the automated verifier. It checks the database role, DEMO accounts, health payload, DEMO
credential refusal, session cookie flags and CORS. It prints JSON and exits non-zero on failure.

```bash
docker compose --env-file deploy/staging/.env.staging \
  -f deploy/staging/docker-compose.staging.yml run --rm --no-deps \
  -e STAGING_BASE_URL="https://${STAGING_DOMAIN}" \
  app node server/dist/cli-verify-staging.js
```

Expected: 14/14 PASS. Manual checks:

```bash
# DEMO credentials must be rejected
curl -sS -o /dev/null -w '%{http_code}\n' -X POST "https://${STAGING_DOMAIN}/api/v1/auth/login" \
  -H 'Content-Type: application/json' \
  -d '{"username":"admin.demo","password":"Demo@RCMS2026!"}'   # expect 401

# HSTS and no server banner
curl -fsSI "https://${STAGING_DOMAIN}/" | grep -Ei 'strict-transport-security|server:'

# Unknown origin must not be reflected
curl -sSI "https://${STAGING_DOMAIN}/api/v1/health" -H 'Origin: https://evil.example' \
  | grep -i 'access-control-allow-origin' || echo "not reflected"
```

The app log must not contain `DEMO seed: seeded` or any DEMO account. If it does, stop and
follow `docs/staging-rollback.md`.

## 10. Demo-account production gate (task 11)

Three independent controls prevent demo accounts or the shared demo password from entering
production:

1. **Demo mode off** — `RCMS_ENABLE_DEMO_MODE=false` is mandatory; a production start with
   `RCMS_ENABLE_DEMO_MODE=true` is a fatal environment error.
2. **Startup database guard** — in production the app refuses to start if any user has
   `is_demo_data = TRUE`, a `*.demo` username, or if `security.policy.allow_demo_quick_login`
   is enabled (`server/src/db/seed.ts::assertNoDemoDataInProduction`).
3. **Credential controls** — the UAT provisioner rejects `Demo@RCMS2026!`; the password policy
   blocks it as a common password; the login page hides the demo panel when
   `/api/v1/health` reports `demo_data: false`.

The staging verifier asserts checks 1–3 against the running deployment and integration tests
cover the guard (`156/156` suite). A database copied from the DEMO environment **must not** be
promoted: purge demo accounts or restore a clean backup before deploying.

## 11. Upgrades

```bash
git fetch origin && git checkout <new-sha>
RCMS_IMAGE="rcms-staging:$(git rev-parse --short HEAD)" \
  docker compose --env-file deploy/staging/.env.staging \
  -f deploy/staging/docker-compose.staging.yml build app

# Pre-upgrade backup is mandatory because migrations run at app start
docker compose --env-file deploy/staging/.env.staging \
  -f deploy/staging/docker-compose.staging.yml run --rm --no-deps \
  app node server/dist/cli-backup.js | tee "/tmp/predeploy-$(date -u +%Y%m%dT%H%M%SZ).json"

RCMS_IMAGE="$RCMS_IMAGE" docker compose --env-file deploy/staging/.env.staging \
  -f deploy/staging/docker-compose.staging.yml up -d app
```

If health or UAT smoke fails, follow `docs/staging-rollback.md`.

## 12. Operations

```bash
# Status / logs
docker compose --env-file deploy/staging/.env.staging -f deploy/staging/docker-compose.staging.yml ps
docker compose --env-file deploy/staging/.env.staging -f deploy/staging/docker-compose.staging.yml logs -f app

# Restart without changing data
docker compose --env-file deploy/staging/.env.staging -f deploy/staging/docker-compose.staging.yml restart app

# List local backups (newest last) and remote objects
docker compose --env-file deploy/staging/.env.staging -f deploy/staging/docker-compose.staging.yml run --rm --no-deps \
  app sh -c 'ls -lh /var/lib/rcms/storage/backups && ls -lh /var/lib/rcms/offhost'

# Restore drill into a throwaway database (safe; does not touch the live DB)
docker compose --env-file deploy/staging/.env.staging -f deploy/staging/docker-compose.staging.yml run --rm --no-deps \
  app sh -c 'node server/dist/cli-restore.js "$(ls -t /var/lib/rcms/storage/backups/*.enc | head -1)" --database rcms_restore_drill --documents-dir /tmp/restore-drill-docs'
```

## 13. Troubleshooting

| Symptom | Cause / action |
| --- | --- |
| App exits with `Refusing to start ... fatal environment issue` | A `REPLACE_*`/demo default is still set. The failing key is in the log; fix `.env.staging`; never override the gate. |
| `Refusing to start in production with N DEMO account(s)` | A DEMO database was promoted. Stop, restore a clean backup or delete demo users deliberately, then restart. |
| Caddy cannot issue a certificate | DNS not pointing at the host, or port 80 blocked. Check `docker compose logs caddy`; use staging DNS and open 80/443. |
| Uploads rejected with `VIRUS_DETECTED` / scanner error | ClamAV is still starting or unreachable. `docker compose logs clamav`; check `CLAMD_HOST=clamav` and `CLAMD_PORT=3310`. Fail-closed is intentional. |
| `RCMS_RUNTIME_DATABASE_URL` errors | Runtime role/password mismatch. The owner connection recreates/alters it at startup; verify `RCMS_APP_DB_PASSWORD` matches both URLs. |
| `rclone` authentication error | `deploy/staging/secrets/rclone.conf` missing or wrong; test with `rclone lsd rcms-staging:`. |
| Health reports `least_privilege: false` | The app is not using `rcms_app_runtime`. Check `RCMS_RUNTIME_DATABASE_URL` and startup logs; do not accept this state. |

Exact rollback commands: [`staging-rollback.md`](staging-rollback.md). UAT: [`uat-checklist.md`](uat-checklist.md).
Residual risks: [`staging-risks.md`](staging-risks.md).
