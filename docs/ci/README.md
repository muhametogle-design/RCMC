# GitHub Actions browser E2E — maintainer installation

The workflow at `docs/ci/browser-e2e.yml` is ready but **not active**. This repository's GitHub
App token cannot create or modify `.github/workflows/*` (GitHub returns a `workflows` permission
error), so the file is stored outside that path until a maintainer with `workflow` scope installs
it.

Once installed it runs the full Playwright Chromium suite on every push to
`arena/9601a3ea-rcmc` and on PRs targeting `main`, using a real embedded PostgreSQL 16 cluster and
the DEMO seed. It uploads `test-results/`, `playwright-report/` and the server log/health JSON.

## Install (maintainer, with workflow scope)

```bash
git checkout arena/9601a3ea-rcmc
git pull --ff-only
mkdir -p .github/workflows
cp docs/ci/browser-e2e.yml .github/workflows/browser-e2e.yml
git add .github/workflows/browser-e2e.yml
git commit -m "ci: run Chromium browser E2E suite"
git push origin arena/9601a3ea-rcmc
```

Or via the GitHub UI: **Actions → New workflow → set up a workflow yourself**, paste the file
contents, and commit to `arena/9601a3ea-rcmc`.

Verify:

```bash
gh workflow list
gh run list --workflow browser-e2e.yml --limit 5
gh run watch <run-id>
```

Manual trigger:

```bash
gh workflow run browser-e2e.yml --ref arena/9601a3ea-rcmc
```

## What the job does

1. `npm ci`, builds shared/client/server.
2. `npx playwright install --with-deps chromium`.
3. Starts `node server/dist/index.js` on port 3000 with a throwaway `PGDATA_DIR` and waits for
   `/api/v1/health`.
4. Runs the 8 specs: four court levels, Chief Justice oversight, System Administrator and
   Records Officer policy.
5. Uploads artifacts even on failure and stops the server.

This is CI/test-only and uses the DEMO seed. It must never be used to deploy staging or
production and does not receive production secrets. Staging deployment is documented in
[`../staging-deployment.md`](../staging-deployment.md).

## Requirements

* Repository Actions enabled and GitHub-hosted `ubuntu-latest` runners allowed.
* No repository secrets required.
* Node 22 (workflow uses `actions/setup-node` with npm cache).
* If branch protection requires checks, add the `Playwright — four court levels` job as a
  required status after the first successful run.

## Why it is not already running

Pushes of `.github/workflows/browser-e2e.yml` from this session were rejected by GitHub because
the App lacks the `workflows` permission. The suite was executed manually on a dedicated Linux
host with Chromium 138 (8/8) and the evidence is in `docs/evidence/browser-e2e.txt`. This is
recorded in `docs/final-release-validation.md` §4 and must not be reported as CI execution until
the workflow actually runs.
