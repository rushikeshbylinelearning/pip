#!/bin/sh
set -e
cd /app

# Construct or validate DATABASE_URL. Never echo it.
DATABASE_URL="$(node /ensure-database-url.js)"
export DATABASE_URL

# Production migrations run from /usr/local/sbin/pip-deploy after a DB backup.
# Set PIP_RUN_MIGRATIONS=1 only for that one-off step.
if [ "${PIP_RUN_MIGRATIONS:-}" = "1" ]; then
  npx prisma migrate deploy
fi

exec "$@"
