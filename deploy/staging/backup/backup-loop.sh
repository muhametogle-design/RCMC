#!/bin/sh
# Periodic encrypted snapshot generator (database rows + documents + audit log).
# Intended for the `backup` compose profile. Remote replication is handled by the
# `backup-remote` service (rclone), so this container never needs cloud credentials.
set -eu

interval="${RCMS_BACKUP_INTERVAL_SECONDS:-21600}"
echo "[backup] starting; interval=${interval}s; offhost=${RCMS_BACKUP_OFFHOST_DIR:-disabled}"

while true; do
  echo "[backup] $(date -u +%Y-%m-%dT%H:%M:%SZ) creating encrypted snapshot"
  if output=$(node server/dist/cli-backup.js); then
    printf '%s\n' "$output"
  else
    echo "[backup] FAILED — snapshot not created" >&2
  fi
  sleep "$interval"
done
