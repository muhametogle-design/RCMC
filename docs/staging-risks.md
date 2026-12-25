# RCMS — Remaining Operational Risks (Staging)

Reviewed 2026-12-25 for the staging deployment prepared in this branch. “Open” means the risk
still requires an operational control or a future engineering change; it is not silently
accepted by this document.

## 1. Deployment and verification status

| Risk | Impact | Current control | Status / owner |
| --- | --- | --- | --- |
| Docker image and Compose stack were **not executed** in this environment (no Docker daemon) | First `docker build`/`up` may reveal packaging or networking issues | Dockerfile/compose reviewed, YAML parsed, app started in production mode outside Docker against PostgreSQL 16; production env gate, runtime role, cookies, CORS, backups and restore were executed natively (`docs/evidence/`) | **Open** — platform owner must build and smoke-test before UAT |
| Staging runs PostgreSQL in the same Docker host | Host loss takes DB, app and local backups together | Off-host volume + rclone remote bucket; nightly storage snapshots recommended | **Open** (staging only); production must use managed PostgreSQL with automated snapshots |
| PostgreSQL traffic inside the Compose network is unencrypted | Container-network eavesdropping | Private Docker network, no published DB port | Accept for staging; **production requires managed DB with TLS (`sslmode=require`)** |
| Single application instance | Downtime during deploys; per-process rate limiting | Health check, graceful SIGTERM, restart policy | **Open** — add shared limiter store/load balancer before multi-instance production |

## 2. Security and identity

| Risk | Impact | Current control | Status |
| --- | --- | --- | --- |
| UAT passwords stored in `.env.staging` | Credential disclosure if host/secrets file leaks | File mode 0600, excluded from git, secrets-manager custody recommended, rotate after UAT | **Open** during UAT; close by rotation and deletion at exit |
| No end-user MFA enforced for UAT accounts | Account takeover in staging | MFA readiness exists but UAT uses passwords only; production policy decision required | **Open** — security owner |
| Session secret rotation logs out all users | UAT interruption | Documented operational step; rotate outside UAT windows | Accepted |
| Audit HMAC key rotation breaks historical verification | Loss of verifiability for old exports | Keep old keys, document cut-over; do not rotate ad hoc | **Open** — audit owner |
| Backup encryption key loss | Backups unrecoverable | Secrets manager + escrow copy; key never in git | **Open** — operational control |
| Rate limiting is per process | Brute-force/abuse across instances | Single staging instance; low UAT traffic | **Open** for multi-instance |
| Demo data promotion | Shared demo credentials in production | Demo mode fatal in production, DB startup guard for demo users/quick-login, provisioner and password policy reject the demo password, login UI hides demo panel when disabled | **Controlled**; staging verifier tests it. Importing a DEMO database remains forbidden |
| System Administrator/Records Officer read powers misunderstood | Unauthorized access to sealed cases | E2E + integration enforce regional read without sealed access; UAT-15/24/60 re-test | Controlled; monitor after role changes |
| Uploaded documents are sensitive | Data leakage at rest/backups | 0600 storage, encrypted backups, hashed access; volumes need host-level encryption | **Open** — enable disk encryption at rest |

## 3. Availability and operations

| Risk | Impact | Current control | Status |
| --- | --- | --- | --- |
| ClamAV startup or signature update failure | Uploads fail closed (intended) → UAT blocked | Health check, retry; monitor `clamav` logs; egress 443 required | **Open** — operations |
| ClamAV is a single daemon | Upload outage if it crashes | Restart policy; uploads fail closed, never unscanned | **Open** — acceptable staging |
| Caddy certificate issuance depends on DNS/ports 80/443 | No HTTPS → no secure login | Preflight DNS/firewall checks, Caddy logs | **Open** before first deploy |
| No centralised monitoring/alerting defined | Slow detection of outages | External `/api/v1/health` probe; logs on stdout | **Open** — add uptime + log shipping |
| Logs may contain personal/case data | Privacy and retention exposure | Do not enable verbose body logging; restrict Docker log access; retention policy | **Open** — privacy owner |
| Backup job can silently stop | RPO drift | `backup` container restart policy; check backup logs and remote object age daily | **Open** — add alert on last-artifact age |
| Restore into a new DB leaves old DBs behind | Disk growth; confusion | Rollback guide requires explicit drop after review | Controlled by procedure |

## 4. Backup and disaster recovery

| Risk | Impact | Current control | Status |
| --- | --- | --- | --- |
| Remote rclone target depends on bucket credentials/network | No off-site copy | Credentials in 0600 rclone config, checksum verification after copy, manual `lsjson` check | **Open** until first real remote upload is observed |
| Backups include document bytes and credential hashes | High sensitivity | AES-256-GCM envelope with `RCMS_BACKUP_ENCRYPTION_KEY`; mode 0600; remote bucket private | Controlled; verify bucket policy/object lock |
| RPO/RTO not yet measured on staging | Unclear recovery commitment | Snapshot every 6 h + off-host + remote; measure and record restore duration during UAT-73 | **Open** — record measured RTO |
| Restore requires the image version that created the artefact | Rollback complexity | Rollback guide pins `PREV_IMAGE`; images retained by tag | Controlled by procedure |
| Staging artifacts may contain UAT data | Privacy on disposal | Bucket lifecycle + secure deletion at staging retirement | **Open** |

## 5. Product/functional gaps affecting staging

| Risk | Impact | Status |
| --- | --- | --- |
| No self-service password reset or email delivery | Accounts created/reset by operator CLI | Accepted for UAT; production needs an identity process |
| Court reference data includes only Sool region | Multi-region expansion needs data model work | Accepted scope |
| Supreme Court is external tracking only | Cannot test national-court workflows locally | Accepted product boundary; UAT-40…42 verify it |
| Migration recovery verified by drill, not by a real PostgreSQL streaming replica | Failover time unknown | **Open** — production DB should use managed HA/failover |
| Browser coverage limited to Chromium | Safari/Firefox rendering or cookie issues unobserved | **Open** — add Playwright WebKit/Firefox before wide rollout |

## 6. Compliance/process

| Risk | Impact | Status |
| --- | --- | --- |
| Staging is not accredited for real case data | Legal/privacy breach | **Do not enter real case data**; UAT uses fictitious data only |
| Audit exports are not yet pushed to WORM/SIEM | Retention/tamper evidence depends on operator exports | **Open** — schedule signed exports to WORM storage |
| No signed UAT acceptance/waiver yet | Unclear go/no-go | Use `docs/uat-checklist.md` exit criteria; record approvals |
| Production secrets will differ from staging | Configuration drift | Use the same env template and verifier; never copy staging secrets to production |

## 7. Pre-UAT risk closure checklist

- [ ] Docker image built from the PR head and scanned for Critical/High CVEs (pin digests).
- [ ] Compose stack starts; Caddy obtains a valid certificate; only 80/443 exposed.
- [ ] `cli-verify-staging` returns 14/14 PASS.
- [ ] First encrypted backup exists locally and in the remote bucket; checksum verified.
- [ ] Restore drill into a throwaway database reports `ok:true` with zero mismatches.
- [ ] DEMO login rejected and no `*.demo` users exist.
- [ ] UAT passwords rotated into the secrets manager; `.env.staging` mode 0600.
- [ ] Incident contacts, rollback owner and maintenance window agreed.
