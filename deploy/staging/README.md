# Staging deployment assets

Do not run these files against production.

| File | Purpose |
| --- | --- |
| `docker-compose.staging.yml` | PostgreSQL 16, app (least-privilege role), ClamAV, Caddy HTTPS, backup profiles |
| `docker-compose.local.yml` + `Caddyfile.local` | Self-signed HTTPS smoke test on `https://localhost` |
| `Caddyfile` | Public staging TLS/HSTS reverse proxy |
| `.env.staging.example` | Placeholder environment template; copy to `.env.staging` (0600, gitignored) |
| `postgres/init/10-runtime-role.sh` | Creates `rcms_app_runtime` (NOSUPERUSER/NOCREATEDB/NOCREATEROLE/NOINHERIT) |
| `backup/backup-loop.sh` | 6-hourly encrypted snapshots via `cli-backup` |
| `backup/verify-remote-backup.sh` | SHA-256 comparison of newest local vs remote artefact |
| `bin/clamd-scan.mjs` | Dependency-free ClamAV INSTREAM client used by the upload gate |
| `secrets/rclone.conf.example` | S3-compatible remote template; real config is gitignored |

Full instructions: [`../../docs/staging-deployment.md`](../../docs/staging-deployment.md).
Rollback: [`../../docs/staging-rollback.md`](../../docs/staging-rollback.md).
