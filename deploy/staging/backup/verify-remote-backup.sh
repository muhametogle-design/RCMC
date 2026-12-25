#!/bin/sh
# Run inside the backup-remote container: verifies that the newest local encrypted artefact
# exists remotely with an identical SHA-256.
set -eu

remote="${RCMS_BACKUP_REMOTE:?RCMS_BACKUP_REMOTE is required}"
backup_dir="${RCMS_BACKUP_LOCAL_DIR:-/storage/backups}"
latest="$(ls -t "$backup_dir"/*.enc 2>/dev/null | head -1 || true)"
if [ -z "$latest" ]; then
  echo '{"ok":false,"error":"no local backup artefacts found"}' >&2
  exit 1
fi
name="$(basename "$latest")"
local_sha="$(sha256sum "$latest" | awk '{print $1}')"
tmp="$(mktemp /tmp/rcms-remote-verify.XXXXXX.enc)"
trap 'rm -f "$tmp"' EXIT

rclone copyto "${remote}/${name}" "$tmp" --log-level ERROR
remote_sha="$(sha256sum "$tmp" | awk '{print $1}')"

if [ "$local_sha" = "$remote_sha" ]; then
  echo "{\"ok\":true,\"artifact\":\"${name}\",\"sha256\":\"${local_sha}\",\"remote\":\"${remote}\"}"
else
  echo "{\"ok\":false,\"artifact\":\"${name}\",\"local_sha256\":\"${local_sha}\",\"remote_sha256\":\"${remote_sha}\"}" >&2
  exit 1
fi
