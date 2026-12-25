# Release-validation and staging-preparation evidence

Generated during final release validation (2026-12-25) and staging preparation. Each file names
the command that produced it; no result is hand-written.

## Final release validation (commit c48895f)

| File | Command | Result |
| --- | --- | --- |
| `integration-154.txt` | `PGDATA_DIR=/tmp/rcms-pg-release EMBEDDED_PG_PORT=55480 npm test` | 154/154 integration checks |
| `browser-e2e.txt` | `E2E_BASE_URL=… E2E_CHROMIUM_PATH=/tmp/chromium npx playwright test --config e2e/playwright.config.ts` | 8/8 Chromium 138 E2E tests |
| `multi-instance.json` | `node scripts/validation/multi-instance.mjs` | 16/16 startup/shutdown/session/chain checks |
| `migration-recovery.json` | `npx tsx scripts/validation/migration-recovery.mts` | 6/6 migration-recovery checks |

See `docs/final-release-validation.md`.

## Staging preparation (on top of c48895f)

| File | Command | Result |
| --- | --- | --- |
| `staging-prep-integration-156.txt` | `PGDATA_DIR=/tmp/rcms-pg-staging-final EMBEDDED_PG_PORT=55482 npm test` | 156/156 checks (adds production demo-credential gate tests) |
| `staging-prep-browser-8.txt` | `E2E_BASE_URL=http://127.0.0.1:3000 E2E_CHROMIUM_PATH=/tmp/chromium npx playwright test --config e2e/playwright.config.ts` | 8/8 E2E regression after staging UI changes |
| `staging-verifier-14.txt` | `DATABASE_URL=… STAGING_BASE_URL=… node server/dist/cli-verify-staging.js` | 14/14 staging-parity checks |
| `staging-uat-logins.txt` | login + `/auth/me` for all 8 UAT accounts | 8/8 accounts authenticate with the expected role |
| `staging-provision-8.txt` | `node server/dist/cli-provision-uat.js` with staging guards | 8 UAT accounts, 0 demo accounts, no passwords printed |
| `staging-ui-no-demo.txt` | Playwright login-page check against `NODE_ENV=production` | demo password/accounts absent from UI |
| `staging-demo-gate.txt` | production start against a DEMO-seeded database | refused with `7 DEMO account(s)` and exit 1 |
| `staging-migration-recovery.json` | `npx tsx scripts/validation/migration-recovery.mts` after staging changes | 6/6 (production-like copy, rollback, restore) |
| `staging-backup-restore.txt` | `cli-backup.js` then `cli-restore.js --database rcms_staging_rollback_docs` | encrypted snapshot (1 document, 1000 bytes) + SHA-256-verified off-host copy; restore `ok:true`, 21 tables, 1/1 document, zero mismatches |
| `staging-preflight.txt` | `git ls-remote`, `merge-base --is-ancestor c48895f`, `gh pr view 2` | remote branch contained c48895f; PR #2 open |

The staging verifier/backup/restore runs used a dedicated PostgreSQL 16.16 cluster and
`NODE_ENV=production` **without Docker** (the sandbox has no Docker daemon). Therefore:

* The application configuration, runtime role, health payload, cookies, CORS, demo gate,
  encrypted backup, off-host copy and restore were executed.
* The Dockerfile, Compose stack, Caddy TLS integration and rclone upload were **not executed**.
  They are configuration to be built and smoked on the staging host (see
  `docs/staging-deployment.md` §3 and `docs/staging-risks.md`).
