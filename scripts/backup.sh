#!/usr/bin/env bash
set -euo pipefail

# Usage: ./scripts/backup.sh
# Env: DATABASE_URL, BACKUP_DIR (default ./backups), RCLONE_REMOTE (optional, e.g. remote:pip-backups)

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
BACKUP_DIR="${BACKUP_DIR:-$ROOT/backups}"
STORAGE_DIR="${STORAGE_DIR:-$ROOT/storage}"
RETENTION_DAYS=14
UPLOAD_DAYS=30
STAMP="$(date -u +%Y%m%dT%H%M%SZ)"

mkdir -p "$BACKUP_DIR"

if [[ -z "${DATABASE_URL:-}" ]]; then
  echo "DATABASE_URL is required" >&2
  exit 1
fi

DUMP="$BACKUP_DIR/pip-$STAMP.dump"
pg_dump "$DATABASE_URL" -Fc -f "$DUMP"
echo "Wrote $DUMP"

find "$BACKUP_DIR" -name 'pip-*.dump' -mtime +$RETENTION_DAYS -delete

if [[ -d "$STORAGE_DIR" ]]; then
  UPLOAD_ARCHIVE="$BACKUP_DIR/storage-recent-$STAMP.tar.gz"
  find "$STORAGE_DIR" -type f -mtime -$UPLOAD_DAYS -print0 \
    | tar -czf "$UPLOAD_ARCHIVE" --null -T - 2>/dev/null || true
  echo "Wrote $UPLOAD_ARCHIVE"
  find "$BACKUP_DIR" -name 'storage-recent-*.tar.gz' -mtime +$RETENTION_DAYS -delete
fi

if [[ -n "${RCLONE_REMOTE:-}" ]]; then
  rclone copy "$BACKUP_DIR" "$RCLONE_REMOTE" --include 'pip-*.dump' --include 'storage-recent-*.tar.gz'
  echo "Synced to $RCLONE_REMOTE"
fi