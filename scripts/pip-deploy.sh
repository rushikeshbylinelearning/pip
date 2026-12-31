#!/usr/bin/env bash
# PIP production deploy — version-controlled source for /usr/local/sbin/pip-deploy.
#
# GitHub Actions (as pipdeploy) must invoke ONLY:
#   sudo /usr/local/sbin/pip-deploy <40-char-sha>
#
# sudoers (do not broaden):
#   pipdeploy ALL=(root) NOPASSWD: /usr/local/sbin/pip-deploy
#
# Syncing this file onto the VPS is a separate root operation:
#   sudo bash scripts/install-pip-deploy.sh /path/to/reviewed/scripts/pip-deploy.sh <sha256>
#
# Paths:
#   /var/www/pip/app/.env     production secrets (never in git)
#   /var/www/pip/repo         git checkout
#   /var/www/pip/releases     immutable SHA directories
#   /var/www/pip/storage      bind-mounted to /storage
#   /var/www/pip/backups      pg_dump files
#
# This script verifies that the requested commit comes from the trusted PIP
# GitHub repository. It does not itself prove that an arbitrary manually
# supplied SHA passed GitHub Actions CI. The normal GitHub Actions path must
# deploy only its validated github.sha.
#
# This script NEVER runs docker compose down, docker compose down -v,
# prisma migrate reset, or docker volume rm.
#
# Usage: sudo /usr/local/sbin/pip-deploy <40-char-commit-sha>
set -euo pipefail

umask 077

PATH="/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin"
export PATH
hash -r

# Drop inherited Docker/Compose settings that could redirect the daemon or
# change which Compose files are loaded. Do not use an inherited context.
unset DOCKER_HOST DOCKER_CONTEXT DOCKER_TLS_VERIFY DOCKER_CERT_PATH DOCKER_API_VERSION
unset DOCKER_CONFIG DOCKER_TLS BUILDKIT_HOST
unset COMPOSE_FILE COMPOSE_PROFILES COMPOSE_PATH_SEPARATOR COMPOSE_ENV_FILES
unset COMPOSE_PROJECT_NAME COMPOSE_PROJECT_DIRECTORY PIP_IMAGE_TAG
DOCKER_HOST="unix:///var/run/docker.sock"
export DOCKER_HOST

APP_ROOT="/var/www/pip"
APP_DIR="/var/www/pip/app"
ENV_FILE="/var/www/pip/app/.env"
REPO_DIR="/var/www/pip/repo"
RELEASES_DIR="/var/www/pip/releases"
BACKUP_DIR="/var/www/pip/backups"
STORAGE_DIR="/var/www/pip/storage"
LOCK_FILE="/var/lock/pip-deploy.lock"
PUBLIC_HEALTH_URL="https://pip.bylinelms.com/api/health"
DOCKER_NGINX_HEALTH_URL="http://127.0.0.1:3102/api/health"
COMPOSE_PROJECT="pip"
HEALTH_WAIT_SECONDS=180
BACKUP_KEEP_MIN=5
BACKUP_KEEP_DAYS=14
MIN_FREE_KB=1048576

RELEASE_DIR=""
SHA=""
HEALTH_TMP=""
STAGING_DIR=""
VERIFY_DIR=""
ARCHIVE_TMP=""
POSTGRES_CID=""
CONTAINER_DUMP=""
DUMP_HOST=""
BACKUP_VALIDATED=0

log() { printf '%s %s\n' "$(date -u +%Y-%m-%dT%H:%M:%SZ)" "$*"; }

die() {
  echo "$*" >&2
  exit 1
}

cleanup() {
  local rc=$?
  if [[ -n "$HEALTH_TMP" ]]; then
    rm -f "$HEALTH_TMP" || true
    HEALTH_TMP=""
  fi
  if [[ -n "$POSTGRES_CID" && -n "$CONTAINER_DUMP" ]]; then
    docker exec "$POSTGRES_CID" rm -f "$CONTAINER_DUMP" >/dev/null 2>&1 || true
    CONTAINER_DUMP=""
  fi
  if [[ -n "$STAGING_DIR" && -d "$STAGING_DIR" && ! -L "$STAGING_DIR" ]]; then
    rm -rf "$STAGING_DIR" || true
    STAGING_DIR=""
  fi
  if [[ -n "$VERIFY_DIR" && -d "$VERIFY_DIR" && ! -L "$VERIFY_DIR" ]]; then
    rm -rf "$VERIFY_DIR" || true
    VERIFY_DIR=""
  fi
  if [[ -n "$ARCHIVE_TMP" && -f "$ARCHIVE_TMP" && ! -L "$ARCHIVE_TMP" ]]; then
    rm -f "$ARCHIVE_TMP" || true
    ARCHIVE_TMP=""
  fi
  if [[ "$BACKUP_VALIDATED" -ne 1 && -n "$DUMP_HOST" && -e "$DUMP_HOST" && ! -L "$DUMP_HOST" ]]; then
    rm -f -- "$DUMP_HOST" || true
    DUMP_HOST=""
  fi
  if [[ "$rc" -ne 0 && "$BACKUP_VALIDATED" -eq 1 ]]; then
    echo "Deploy failed. The pre-deployment database backup is retained." >&2
    echo "Application rollback may require manual intervention." >&2
    echo "Database rollback must be separately reviewed and approved." >&2
  fi
}
trap cleanup EXIT

if [[ "$(id -u)" -ne 0 ]]; then
  die "Must run as root: sudo /usr/local/sbin/pip-deploy <sha>"
fi

path_mode() {
  stat -c '%a' -- "$1"
}

path_owner() {
  stat -c '%U' -- "$1"
}

require_not_symlink() {
  local path="$1"
  if [[ -L "$path" ]]; then
    die "Rejected: $path is a symlink"
  fi
}

require_resolves_to_self() {
  local path="$1"
  local resolved
  require_not_symlink "$path"
  resolved="$(realpath -e -- "$path")"
  if [[ "$resolved" != "$path" ]]; then
    die "Rejected: $path does not resolve to itself"
  fi
}

require_real_dir() {
  local path="$1"
  require_not_symlink "$path"
  if [[ ! -d "$path" ]]; then
    die "Rejected: $path is not a directory"
  fi
  require_resolves_to_self "$path"
}

require_root_owned() {
  local path="$1"
  if [[ "$(path_owner "$path")" != "root" ]]; then
    die "Rejected: $path is not owned by root"
  fi
}

require_not_untrusted_writable() {
  local path="$1"
  local mode
  mode="$(path_mode "$path")"
  if (( (8#$mode & 8#022) != 0 )); then
    die "Rejected: $path is group-writable or world-writable"
  fi
}

require_privileged_dir() {
  local path="$1"
  require_real_dir "$path"
  require_root_owned "$path"
  require_not_untrusted_writable "$path"
}

ensure_privileged_dir() {
  local path="$1"
  require_not_symlink "$path"
  if [[ ! -e "$path" ]]; then
    mkdir -m 750 -- "$path"
    chown root:root -- "$path"
  fi
  require_privileged_dir "$path"
}

require_regular_file() {
  local path="$1"
  require_not_symlink "$path"
  if [[ ! -f "$path" ]]; then
    die "Rejected: $path is not a regular file"
  fi
  if [[ "$(stat -c '%F' -- "$path")" != "regular file" && "$(stat -c '%F' -- "$path")" != "regular empty file" ]]; then
    die "Rejected: $path is not a regular file"
  fi
}

require_production_env_file() {
  local owner group mode resolved
  require_regular_file "$ENV_FILE"
  require_resolves_to_self "$ENV_FILE"
  resolved="$(realpath -e -- "$ENV_FILE")"
  if [[ "$resolved" != "/var/www/pip/app/.env" ]]; then
    die "Rejected: env file resolved path is not /var/www/pip/app/.env"
  fi
  owner="$(stat -c '%U' -- "$ENV_FILE")"
  group="$(stat -c '%G' -- "$ENV_FILE")"
  mode="$(stat -c '%a' -- "$ENV_FILE")"
  if [[ "$owner" != "root" || "$group" != "root" ]]; then
    die "Rejected: $ENV_FILE must be owned by root:root"
  fi
  if [[ "$mode" != "600" ]]; then
    die "Rejected: $ENV_FILE permission mode must be exactly 600"
  fi
}

resolve_lock_dir() {
  local lock_dir="/var/lock"
  local target=""
  if [[ -L "$lock_dir" ]]; then
    target="$(readlink -n -- "$lock_dir")"
    if [[ "$target" != "/run/lock" && "$target" != "../run/lock" ]]; then
      die "Rejected: /var/lock is an unexpected symlink"
    fi
    lock_dir="/run/lock"
  fi
  require_real_dir "$lock_dir"
  require_root_owned "$lock_dir"
  require_not_untrusted_writable "$lock_dir"
}

validate_privileged_paths() {
  require_privileged_dir "$APP_ROOT"
  require_privileged_dir "$APP_DIR"
  require_real_dir "$REPO_DIR"
  require_not_untrusted_writable "$REPO_DIR"
  if [[ -L "$REPO_DIR/.git" ]]; then
    die "Rejected: $REPO_DIR/.git is a symlink"
  fi
  if [[ ! -d "$REPO_DIR/.git" ]]; then
    die "Missing git checkout: $REPO_DIR"
  fi
  ensure_privileged_dir "$RELEASES_DIR"
  ensure_privileged_dir "$BACKUP_DIR"
  require_real_dir "$STORAGE_DIR"
  require_not_untrusted_writable "$STORAGE_DIR"
  require_production_env_file
  resolve_lock_dir
  if [[ -e "$LOCK_FILE" || -L "$LOCK_FILE" ]]; then
    require_regular_file "$LOCK_FILE"
  fi
}

open_deploy_lock() {
  python3 - "$LOCK_FILE" <<'PY'
import os, stat, sys
path = sys.argv[1]
try:
    fd = os.open(path, os.O_RDWR | os.O_CREAT | os.O_NOFOLLOW, 0o600)
except OSError:
    sys.stderr.write("Rejected: cannot open lock file safely\n")
    sys.exit(1)
st = os.fstat(fd)
if not stat.S_ISREG(st.st_mode):
    sys.stderr.write("Rejected: lock file is not a regular file\n")
    sys.exit(1)
os.fchown(fd, 0, 0)
os.fchmod(fd, 0o600)
os.close(fd)
PY
  require_regular_file "$LOCK_FILE"
  require_root_owned "$LOCK_FILE"
  exec 9>>"$LOCK_FILE"
  if ! flock -n 9; then
    die "Another PIP deploy already holds the lock"
  fi
}

require_free_space() {
  local path="$1"
  local avail
  avail="$(df -Pk -- "$path" | awk 'NR==2 {print $4}')"
  if [[ -z "$avail" || ! "$avail" =~ ^[0-9]+$ || "$avail" -lt "$MIN_FREE_KB" ]]; then
    die "Insufficient disk space on $path"
  fi
}

git_as_repo_owner() {
  local owner
  owner="$(stat -c '%U' "$REPO_DIR")"
  if [[ "$owner" == "root" ]]; then
    git -C "$REPO_DIR" "$@"
  else
    runuser -u "$owner" -- git -C "$REPO_DIR" "$@"
  fi
}

require_image_tag_sha() {
  if [[ ! "${SHA:-}" =~ ^[0-9a-f]{40}$ ]]; then
    die "Refusing Compose: commit SHA is missing or malformed"
  fi
}

compose() {
  require_image_tag_sha
  PIP_IMAGE_TAG="$SHA" docker compose \
    --project-name "$COMPOSE_PROJECT" \
    --env-file "$ENV_FILE" \
    --project-directory "$RELEASE_DIR" \
    -f "$RELEASE_DIR/docker-compose.prod.yml" \
    "$@"
}

origin_is_trusted() {
  case "$1" in
    https://github.com/rushikeshbylinelearning/pip.git|\
    https://github.com/rushikeshbylinelearning/pip|\
    git@github.com:rushikeshbylinelearning/pip.git|\
    git@github.com:rushikeshbylinelearning/pip|\
    ssh://git@github.com/rushikeshbylinelearning/pip.git|\
    ssh://git@github.com/rushikeshbylinelearning/pip)
      return 0
      ;;
    *)
      return 1
      ;;
  esac
}

verify_sha_in_repo() {
  log "Verifying origin and commit $SHA"
  local origin
  origin="$(git_as_repo_owner remote get-url origin)"
  if ! origin_is_trusted "$origin"; then
    die "Refusing deploy: origin is not the trusted PIP GitHub repository"
  fi
  git_as_repo_owner fetch --prune origin
  if ! git_as_repo_owner cat-file -e "${SHA}^{commit}" 2>/dev/null; then
    git_as_repo_owner fetch origin "$SHA"
  fi
  local resolved
  resolved="$(git_as_repo_owner rev-parse --verify "${SHA}^{commit}")"
  if [[ "$resolved" != "$SHA" ]]; then
    die "SHA mismatch: requested $SHA resolved $resolved"
  fi
}

validate_tar_archive() {
  local archive="$1"
  python3 - "$archive" <<'PY'
import sys
import tarfile

archive = sys.argv[1]

def unsafe_name(name):
    if not name or name.startswith("/") or name.startswith("\\"):
        return True
    for part in name.split("/"):
        if part == "..":
            return True
    return False

try:
    tf = tarfile.open(archive, "r:")
except tarfile.TarError:
    sys.stderr.write("Rejected: git archive is not a valid tar file\n")
    sys.exit(1)

with tf:
    for member in tf.getmembers():
        if unsafe_name(member.name):
            sys.stderr.write("Rejected: archive entry has an unsafe path\n")
            sys.exit(1)
        if member.issym() or member.islnk():
            sys.stderr.write("Rejected: archive contains a link\n")
            sys.exit(1)
        if not (member.isreg() or member.isdir()):
            sys.stderr.write("Rejected: archive contains a special file\n")
            sys.exit(1)
        if member.islnk() or member.issym():
            link = member.linkname or ""
            if unsafe_name(link) or link.startswith("/"):
                sys.stderr.write("Rejected: archive link target is unsafe\n")
                sys.exit(1)
PY
}

assert_safe_release_tree() {
  local root="$1"
  local path type nlink
  require_real_dir "$root"
  while IFS= read -r -d '' path; do
    if [[ -L "$path" ]]; then
      die "Rejected: release tree contains a symlink"
    fi
    type="$(stat -c '%F' -- "$path")"
    case "$type" in
      directory)
        ;;
      "regular file"|"regular empty file")
        nlink="$(stat -c '%h' -- "$path")"
        if [[ "$nlink" != "1" ]]; then
          die "Rejected: release tree contains a hardlink"
        fi
        ;;
      *)
        die "Rejected: release tree contains a special file"
        ;;
    esac
  done < <(find -P "$root" -print0)
}

normalize_release_tree() {
  local root="$1"
  assert_safe_release_tree "$root"
  chown -R root:root -- "$root"
  chmod -R go-w -- "$root"
  assert_safe_release_tree "$root"
}

write_tree_manifest() {
  local root="$1"
  local out="$2"
  local path rel type mode hash
  : > "$out"
  while IFS= read -r -d '' path; do
    rel="${path#"$root"/}"
    if [[ "$path" == "$root" ]]; then
      rel="."
    fi
    type="$(stat -c '%F' -- "$path")"
    mode="$(stat -c '%a' -- "$path")"
    case "$type" in
      directory)
        printf 'dir %s %s\n' "$mode" "$rel" >> "$out"
        ;;
      "regular file"|"regular empty file")
        hash="$(sha256sum -- "$path" | awk '{print $1}')"
        printf 'file %s %s %s\n' "$mode" "$hash" "$rel" >> "$out"
        ;;
      *)
        die "Rejected: cannot manifest unexpected file type"
        ;;
    esac
  done < <(find -P "$root" -print0 | sort -z)
}

release_trees_match() {
  local left="$1"
  local right="$2"
  local left_manifest right_manifest
  assert_safe_release_tree "$left"
  assert_safe_release_tree "$right"
  left_manifest="$(mktemp -p "$RELEASES_DIR" ".manifest.XXXXXX")"
  right_manifest="$(mktemp -p "$RELEASES_DIR" ".manifest.XXXXXX")"
  chmod 600 "$left_manifest" "$right_manifest"
  write_tree_manifest "$left" "$left_manifest"
  write_tree_manifest "$right" "$right_manifest"
  if ! cmp -s "$left_manifest" "$right_manifest"; then
    rm -f "$left_manifest" "$right_manifest"
    return 1
  fi
  rm -f "$left_manifest" "$right_manifest"
  return 0
}

extract_sha_archive() {
  local dest="$1"
  ARCHIVE_TMP="$(mktemp -p "$RELEASES_DIR" ".archive.XXXXXX")"
  chmod 600 "$ARCHIVE_TMP"
  if ! git_as_repo_owner archive --format=tar "$SHA" > "$ARCHIVE_TMP"; then
    die "Failed to create git archive for $SHA"
  fi
  if [[ ! -s "$ARCHIVE_TMP" ]]; then
    die "Git archive for $SHA is empty"
  fi
  validate_tar_archive "$ARCHIVE_TMP"
  if ! tar --no-same-owner -x -f "$ARCHIVE_TMP" -C "$dest"; then
    die "Failed to extract git archive for $SHA"
  fi
  rm -f "$ARCHIVE_TMP"
  ARCHIVE_TMP=""
  normalize_release_tree "$dest"
}

release_tree_matches_sha() {
  local dest="$1"
  VERIFY_DIR="$(mktemp -d -p "$RELEASES_DIR" ".verify.XXXXXX")"
  chmod 700 "$VERIFY_DIR"
  extract_sha_archive "$VERIFY_DIR"
  if ! release_trees_match "$VERIFY_DIR" "$dest"; then
    rm -rf "$VERIFY_DIR"
    VERIFY_DIR=""
    return 1
  fi
  rm -rf "$VERIFY_DIR"
  VERIFY_DIR=""
  return 0
}

create_release() {
  RELEASE_DIR="$RELEASES_DIR/$SHA"

  if [[ -L "$RELEASE_DIR" ]]; then
    die "Refusing: release path is a symlink"
  fi

  if [[ -d "$RELEASE_DIR" ]]; then
    require_privileged_dir "$RELEASE_DIR"
    log "Verifying existing release $RELEASE_DIR matches $SHA"
    if ! release_tree_matches_sha "$RELEASE_DIR"; then
      die "Existing release does not match $SHA; refusing to reuse"
    fi
    log "Reusing existing release directory $RELEASE_DIR"
  else
    if [[ -e "$RELEASE_DIR" ]]; then
      die "Refusing: $RELEASE_DIR exists and is not a directory"
    fi
    require_free_space "$RELEASES_DIR"
    log "Creating immutable release $RELEASE_DIR"
    STAGING_DIR="$(mktemp -d -p "$RELEASES_DIR" ".staging.XXXXXX")"
    chmod 700 "$STAGING_DIR"
    extract_sha_archive "$STAGING_DIR"
    if ! release_tree_matches_sha "$STAGING_DIR"; then
      die "Extracted release does not match $SHA"
    fi
    if ! mv -T "$STAGING_DIR" "$RELEASE_DIR"; then
      die "Failed to publish release directory"
    fi
    STAGING_DIR=""
    require_privileged_dir "$RELEASE_DIR"
  fi

  if [[ ! -f "$RELEASE_DIR/docker-compose.prod.yml" ]]; then
    die "Release is missing docker-compose.prod.yml"
  fi
}

require_container_id() {
  local cid="$1"
  if [[ ! "$cid" =~ ^[0-9a-f]+$ ]] || (( ${#cid} < 12 )); then
    die "Postgres container ID is invalid"
  fi
  if ! docker inspect -f '{{.Id}}' "$cid" >/dev/null 2>&1; then
    die "Postgres container ID is not valid"
  fi
}

wait_for_postgres() {
  local cid="$1"
  local deadline=$((SECONDS + HEALTH_WAIT_SECONDS))
  require_container_id "$cid"
  log "Waiting up to ${HEALTH_WAIT_SECONDS}s for postgres readiness"
  while (( SECONDS < deadline )); do
    if docker exec "$cid" sh -c 'pg_isready -U "$POSTGRES_USER"' >/dev/null 2>&1; then
      log "Postgres is ready"
      return 0
    fi
    sleep 2
  done
  die "Timed out waiting for postgres readiness"
}

postgres_is_running() {
  local cid="$1"
  docker inspect -f '{{.State.Running}}' "$cid" 2>/dev/null | grep -q true
}

ensure_postgres_running() {
  local cid
  cid="$(compose ps -q postgres || true)"
  if [[ -n "$cid" ]]; then
    require_container_id "$cid"
    if postgres_is_running "$cid"; then
      log "Leaving postgres running (no recreate)"
      wait_for_postgres "$cid"
      POSTGRES_CID="$cid"
      return
    fi
  fi
  log "Postgres not running; starting existing service without volume changes"
  compose up -d --no-deps --no-recreate postgres
  cid="$(compose ps -q postgres || true)"
  if [[ -z "$cid" ]]; then
    die "Failed to start postgres"
  fi
  require_container_id "$cid"
  POSTGRES_CID="$cid"
  wait_for_postgres "$cid"
}

backup_postgres() {
  local stamp cid dump_host dump_name
  stamp="$(date -u +%Y%m%dT%H%M%SZ)"
  dump_name="pip-pre-deploy-${SHA}-${stamp}-$$.dump"
  dump_host="$BACKUP_DIR/$dump_name"
  cid="$(compose ps -q postgres || true)"
  if [[ -z "$cid" ]]; then
    die "Postgres container is not running; cannot backup. Aborting deploy."
  fi
  require_container_id "$cid"
  if ! postgres_is_running "$cid"; then
    die "Postgres container is not running; cannot backup. Aborting deploy."
  fi
  wait_for_postgres "$cid"
  POSTGRES_CID="$cid"
  require_free_space "$BACKUP_DIR"
  if [[ -e "$dump_host" || -L "$dump_host" ]]; then
    die "Backup path already exists; refusing to overwrite"
  fi
  DUMP_HOST="$dump_host"
  CONTAINER_DUMP="$(docker exec "$cid" mktemp /tmp/pip-pre-deploy.XXXXXX | tr -d '\r\n')"
  if [[ -z "$CONTAINER_DUMP" || "$CONTAINER_DUMP" != /tmp/pip-pre-deploy.* ]]; then
    CONTAINER_DUMP=""
    die "Failed to allocate in-container backup path"
  fi
  log "Backing up postgres (details omitted)"
  docker exec "$cid" sh -c 'pg_dump -U "$POSTGRES_USER" -d "$POSTGRES_DB" -Fc -f "$1"' sh "$CONTAINER_DUMP"
  if ! docker exec "$cid" pg_restore -l "$CONTAINER_DUMP" >/dev/null 2>&1; then
    die "Backup archive failed in-container validation"
  fi
  docker cp "$cid:$CONTAINER_DUMP" "$dump_host"
  docker exec "$cid" rm -f "$CONTAINER_DUMP"
  CONTAINER_DUMP=""
  if [[ ! -f "$dump_host" || -L "$dump_host" || ! -s "$dump_host" ]]; then
    die "Backup file missing or empty"
  fi
  chown root:root -- "$dump_host"
  chmod 600 -- "$dump_host"
  if ! docker run --rm --network none \
    --user 0:0 \
    -v "$dump_host:/dump.dump:ro" \
    postgres:16 \
    pg_restore -l /dump.dump >/dev/null 2>&1; then
    die "Backup archive failed host-side validation; aborting before migrations"
  fi
  BACKUP_VALIDATED=1
  log "Wrote and validated pre-deploy backup for $SHA"
}

cleanup_old_backups() {
  # Retention runs only after a fully successful deploy. Failures keep the new dump.
  local dumps=()
  shopt -s nullglob
  dumps=("$BACKUP_DIR"/pip-pre-deploy-*.dump)
  shopt -u nullglob
  if ((${#dumps[@]} <= BACKUP_KEEP_MIN)); then
    return
  fi
  local newest
  mapfile -t newest < <(ls -1t "$BACKUP_DIR"/pip-pre-deploy-*.dump)
  local i
  for ((i = BACKUP_KEEP_MIN; i < ${#newest[@]}; i++)); do
    if [[ -L "${newest[$i]}" || ! -f "${newest[$i]}" ]]; then
      continue
    fi
    if [[ -n "$(find "${newest[$i]}" -mtime +"$BACKUP_KEEP_DAYS" -print -quit)" ]]; then
      rm -f -- "${newest[$i]}"
    fi
  done
}

validate_compose() {
  log "Validating production Compose config"
  compose config --quiet
}

build_images() {
  log "Building pip-app:$SHA from release"
  docker build -t "pip-app:${SHA}" -t "pip-app:latest" "$RELEASE_DIR"
}

run_migrations() {
  if [[ "$BACKUP_VALIDATED" -ne 1 ]]; then
    die "Refusing migrations: validated pre-deployment backup is missing"
  fi
  log "Applying Prisma migrations (prisma migrate deploy only)"
  compose run --rm --no-deps \
    -e PIP_RUN_MIGRATIONS=1 \
    --entrypoint /entrypoint-app.sh \
    app \
    true
}

deploy_app_worker_nginx() {
  log "Recreating app and worker from pip-app:$SHA (postgres untouched)"
  compose up -d --no-deps --force-recreate --no-build app
  compose up -d --no-deps --force-recreate --no-build worker
  log "Recreating nginx to refresh config and resolver state"
  compose up -d --no-deps --force-recreate --no-build nginx
  compose exec -T nginx nginx -s reload || true
}

health_json_ok() {
  python3 - "$1" <<'PY'
import json, sys
path = sys.argv[1]
with open(path, encoding="utf-8") as f:
    data = json.load(f)
ok = bool(data.get("ok") and data.get("db") and data.get("worker"))
print("health:", json.dumps({k: data.get(k) for k in ("ok", "db", "worker", "workerAgeMs")}, sort_keys=True))
sys.exit(0 if ok else 1)
PY
}

wait_for_health() {
  local url="$1"
  local label="$2"
  HEALTH_TMP="$(mktemp)"
  log "Waiting up to ${HEALTH_WAIT_SECONDS}s for $label"
  local deadline=$((SECONDS + HEALTH_WAIT_SECONDS))
  while (( SECONDS < deadline )); do
    if curl -fsS --max-time 10 "$url" >"$HEALTH_TMP" 2>/dev/null; then
      if health_json_ok "$HEALTH_TMP"; then
        rm -f "$HEALTH_TMP"
        HEALTH_TMP=""
        log "$label healthy"
        return 0
      fi
    fi
    sleep 5
  done
  echo "Timed out waiting for $label" >&2
  if [[ -s "$HEALTH_TMP" ]]; then
    echo "Last health body:" >&2
    cat "$HEALTH_TMP" >&2 || true
  fi
  rm -f "$HEALTH_TMP"
  HEALTH_TMP=""
  return 1
}

verify_direct_app() {
  log "Checking app container /api/health"
  require_image_tag_sha
  local deadline=$((SECONDS + HEALTH_WAIT_SECONDS))
  local out=""
  while (( SECONDS < deadline )); do
    if out="$(PIP_IMAGE_TAG="$SHA" timeout 15 docker compose \
      --project-name "$COMPOSE_PROJECT" \
      --env-file "$ENV_FILE" \
      --project-directory "$RELEASE_DIR" \
      -f "$RELEASE_DIR/docker-compose.prod.yml" \
      exec -T app node -e "fetch('http://127.0.0.1:3000/api/health').then(async(r)=>{const t=await r.text(); console.log(t); const d=JSON.parse(t); process.exit(d.ok&&d.db&&d.worker?0:1)}).catch(e=>{console.error(e); process.exit(1)})" 2>&1)"; then
      printf '%s\n' "$out"
      log "app container healthy"
      return 0
    fi
    sleep 5
  done
  echo "App container health check failed" >&2
  printf '%s\n' "$out" >&2 || true
  return 1
}

main() {
  SHA="${1:-}"
  if [[ ! "$SHA" =~ ^[0-9a-f]{40}$ ]]; then
    die "Usage: $0 <40-char-lowercase-git-sha>"
  fi
  export PIP_IMAGE_TAG="$SHA"

  validate_privileged_paths
  open_deploy_lock

  local missing_keys=0
  local key
  for key in POSTGRES_USER POSTGRES_PASSWORD POSTGRES_DB SESSION_SECRET; do
    if ! grep -q "^${key}=" "$ENV_FILE"; then
      echo "Missing ${key} in env file" >&2
      missing_keys=1
    fi
  done
  if [[ "$missing_keys" -ne 0 ]]; then
    exit 1
  fi

  export COMPOSE_PROJECT_NAME="$COMPOSE_PROJECT"

  verify_sha_in_repo
  create_release
  validate_compose
  ensure_postgres_running
  backup_postgres
  build_images
  run_migrations
  deploy_app_worker_nginx
  if ! verify_direct_app; then
    die "Direct application health check failed"
  fi
  if ! wait_for_health "$DOCKER_NGINX_HEALTH_URL" "docker-nginx"; then
    die "Docker Nginx health check failed"
  fi
  if ! wait_for_health "$PUBLIC_HEALTH_URL" "public-https"; then
    die "Public HTTPS health check failed"
  fi
  cleanup_old_backups
  log "Deploy $SHA succeeded"
}

main "$@"
