#!/usr/bin/env bash
# Create the least-privilege runtime role before the first application start.
# The application (owner connection) later re-applies grants and keeps the password in sync.
set -euo pipefail

if [[ -z "${RCMS_APP_DB_PASSWORD:-}" ]]; then
  echo "RCMS_APP_DB_PASSWORD is required" >&2
  exit 1
fi

psql -v ON_ERROR_STOP=1 --username "${POSTGRES_USER}" --dbname "${POSTGRES_DB}" \
  --set=runtime_password="${RCMS_APP_DB_PASSWORD}" <<'SQL'
SELECT format('CREATE ROLE rcms_app_runtime LOGIN PASSWORD %L NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT', :'runtime_password')
WHERE NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'rcms_app_runtime')
\gexec
SELECT format('ALTER ROLE rcms_app_runtime WITH LOGIN PASSWORD %L NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT', :'runtime_password')
\gexec
GRANT CONNECT ON DATABASE :"POSTGRES_DB" TO rcms_app_runtime;
GRANT USAGE ON SCHEMA public TO rcms_app_runtime;
SQL

echo "[init] rcms_app_runtime role ensured (no superuser, no createdb, no createrole, no inherit)."
