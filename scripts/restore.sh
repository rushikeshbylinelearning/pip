#!/usr/bin/env bash
set -euo pipefail

# Restore Postgres from a custom-format dump created by backup.sh
#
# Usage:
#   export DATABASE_URL=postgresql://pip:pip@localhost:5433/pip
#   ./scripts/restore.sh ./backups/pip-20260101T120000Z.dump
#
# This DROPS and recreates the public schema — use only on empty/disaster recovery DBs.

if [[ $# -lt 1 ]]; then
  echo "Usage: $0 <path-to.dump>" >&2
  exit 1
fi

DUMP="$1"
if [[ ! -f "$DUMP" ]]; then
  echo "File not found: $DUMP" >&2
  exit 1
fi

if [[ -z "${DATABASE_URL:-}" ]]; then
  echo "DATABASE_URL is required" >&2
  exit 1
fi

echo "Restoring $DUMP to $DATABASE_URL"
read -r -p "This will erase public schema data. Type yes to continue: " CONFIRM
if [[ "$CONFIRM" != "yes" ]]; then
  echo "Aborted."
  exit 1
fi

psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -c 'DROP SCHEMA public CASCADE; CREATE SCHEMA public;'
pg_restore -d "$DATABASE_URL" --no-owner --no-privileges "$DUMP"
echo "Restore complete. Run: npx prisma migrate deploy (if needed) and restart app + worker."