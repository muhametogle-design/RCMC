# Release-validation evidence

Generated during final release validation on 2026-12-25. Each file names the command that
produced it; none of the results are hand-written.

| File | Command | Result |
| --- | --- | --- |
| `integration-154.txt` | `PGDATA_DIR=/tmp/rcms-pg-release EMBEDDED_PG_PORT=55480 npm test` | 154/154 integration checks |
| `browser-e2e.txt` | `E2E_BASE_URL=… E2E_CHROMIUM_PATH=/tmp/chromium npx playwright test --config e2e/playwright.config.ts` | 8/8 Chromium 138 E2E tests |
| `multi-instance.json` | `node scripts/validation/multi-instance.mjs` | 16/16 startup/shutdown/session/chain checks |
| `migration-recovery.json` | `npx tsx scripts/validation/migration-recovery.mts` | 6/6 migration-recovery checks |

Reproduce with the commands in `docs/final-release-validation.md`. The integration and browser
logs are raw stdout; JSON evidence includes timestamps and the host/Node versions.
