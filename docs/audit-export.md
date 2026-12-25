# Audit integrity and external export readiness

RCMS keeps a hash-chained, append-only audit log (`audit_logs`) and can emit a signed,
SIEM-ready export for external retention (WORM/object lock, SIEM ingestion, forensic hand-off).

## 1. Integrity model

* Every entry stores `prev_hash` and `entry_hash`; `entry_hash` is an HMAC-SHA256 over the
  canonical entry fields (secret `RCMS_AUDIT_SECRET`), chained to the previous entry.
* Appends are serialized with a PostgreSQL advisory lock inside a transaction, so concurrent
  application instances cannot fork the chain (validated with two live instances).
* At the database layer `audit_logs` is append-only through triggers, and the runtime role has
  **no** UPDATE/DELETE/TRUNCATE/TRIGGER privilege.
* `POST /api/v1/audit-logs/verify-chain` recomputes the full chain and reports `brokenAtId` on
  any mismatch.

## 2. Signed export

`GET /api/v1/audit-logs/export` (permission `audit:view`) returns:

| Mode | Body | Manifest |
| --- | --- | --- |
| `?format=json` (default) | `{ manifest, entries[] }` | in body |
| `?format=ndjson` | one JSON entry per line | response headers `X-RCMS-Audit-Chain-Head`, `X-RCMS-Audit-Signature`, `X-RCMS-Audit-Payload-SHA256`, `X-RCMS-Audit-Entry-Count` |

Manifest fields: `format: rcms_audit_export_v1`, `exported_at`, id range, `entry_count`,
`chain_head`, `chain_verified`, `payload_sha256` (SHA-256 of the NDJSON payload),
`signature_algorithm: HMAC-SHA256`, `signature_key_id: RCMS_AUDIT_SECRET`, `signature`.

Signature covers `format|exported_at|first_id|last_id|entry_count|chain_head|payload_sha256`.
Tampering with entries breaks `payload_sha256` and the recomputed chain; tampering with the
manifest breaks the signature. Both are covered by regression tests.

Each export appends an `AUDIT_EXPORTED` event with the range, payload hash and signature, so the
act of exporting is itself auditable. The event is written **after** the exported range is
captured (the export does not include its own audit entry).

## 3. Verification (operator workflow)

```bash
# Save the JSON export
curl -sS -b cookies.txt https://rcms.example/api/v1/audit-logs/export?format=json \
  > rcms-audit-$(date -u +%Y%m%dT%H%M%SZ).json

# Verify offline (payload hash + hash chain + HMAC signature)
npx tsx scripts/verify-audit-export.ts rcms-audit-*.json
# exit 0 = valid; prints { valid, chainValid, signatureValid, payloadValid, errors[] }
```

Store the export and verification result together in WORM storage. On ingestion, reject any
batch whose signature does not verify. Keep `RCMS_AUDIT_SECRET` in the same secrets manager as
the other production secrets and rotate it with a planned cut-over (exports are verified with
the key active at export time; annotate `signature_key_id` if you introduce key versions).

## 4. What is still operational, not code

* A real WORM bucket/SIEM destination is infrastructure; RCMS produces and signs the artefact
  but does not push it. Schedule exports (e.g. hourly/daily) and store them off-host.
* Retention/legal hold for exported audit data must follow the judiciary's records policy.
* Multi-instance deployments need a shared rate limiter, but audit appends already coordinate
  through PostgreSQL and were validated cross-instance.

## 5. Evidence

* Integration: signed export verifies, tampered entries/manifest are rejected, NDJSON line count
  matches the manifest, non-audit roles receive 403.
* Browser E2E: Chief Justice verifies the chain and exports a signed package from the UI session.
* Multi-instance: chain remains valid and export verifies after concurrent writes from two
  application instances (`docs/evidence/multi-instance.json`).
