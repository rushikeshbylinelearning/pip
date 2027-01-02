#!/usr/bin/env bash
# Static checks that production files match VPS constraints.
# Does not contact the live VPS.
#
# These checks catch documented misconfigurations (Compose binds, workflow
# SHA handling, exact origin URL list, backup ordering, hostname rules).
# They do not prove shell-script security: grep and bash -n cannot demonstrate
# absence of races, injection, or logic bugs.
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
fail=0

check() {
  local desc="$1"
  shift
  if "$@"; then
    echo "OK  $desc"
  else
    echo "FAIL $desc"
    fail=1
  fi
}

reject_database_url() {
  local desc="$1"
  local url="$2"
  local err
  err="$(mktemp)"
  if DATABASE_URL="$url" node "$ROOT/scripts/ensure-database-url.js" >/dev/null 2>"$err"; then
    echo "FAIL $desc (URL was accepted)"
    fail=1
  else
    echo "OK  $desc"
  fi
  if grep -Eiq 'password|postgres://|postgresql://' "$err"; then
    echo "FAIL DATABASE_URL error output must not include credentials or URLs"
    fail=1
  fi
  rm -f "$err"
}

cd "$ROOT"

echo "== Secret tracking =="
tracked_env="$(git ls-files | grep -E '(^|/)\.env' | grep -vE '\.example$' || true)"
if [[ -n "$tracked_env" ]]; then
  echo "FAIL tracked env files"
  printf '%s\n' "$tracked_env"
  fail=1
else
  echo "OK  no tracked secret env files"
fi

echo "== Workflow constraints =="
WORKFLOWS="$ROOT/.github/workflows"
if [[ -f "$WORKFLOWS/ci.yml" ]]; then
  echo "OK  ci.yml present"
else
  echo "FAIL ci.yml missing"
  fail=1
fi
extra_wf="$(find "$WORKFLOWS" -maxdepth 1 -type f \( -name '*.yml' -o -name '*.yaml' \) ! -name 'ci.yml' 2>/dev/null || true)"
if [[ -n "$extra_wf" ]]; then
  echo "FAIL extra workflow files (only ci.yml is allowed):"
  printf '%s\n' "$extra_wf"
  fail=1
else
  echo "OK  only ci.yml exists"
fi

CI="$WORKFLOWS/ci.yml"
if [[ -f "$CI" ]]; then
  check "PIP_SSH_PRIVATE_KEY" grep -q 'secrets.PIP_SSH_PRIVATE_KEY' "$CI"
  check "PIP_SSH_HOST" grep -q 'secrets.PIP_SSH_HOST' "$CI"
  check "PIP_SSH_USER" grep -q 'secrets.PIP_SSH_USER' "$CI"
  check "PIP_SSH_PORT" grep -q 'secrets.PIP_SSH_PORT' "$CI"
  check "PIP_SSH_KNOWN_HOSTS" grep -q 'secrets.PIP_SSH_KNOWN_HOSTS' "$CI"
  if grep -qE 'secrets\.(DEPLOY_SSH_KEY|DEPLOY_HOST|DEPLOY_USER|DEPLOY_SSH_PORT|DEPLOY_KNOWN_HOSTS)' "$CI"; then
    echo "FAIL workflow references obsolete DEPLOY_* secrets"
    fail=1
  else
    echo "OK  no DEPLOY_* secrets"
  fi
  if grep -Eq '^[[:space:]]*ssh-keyscan|[[:space:]]ssh-keyscan[[:space:]]' "$CI"; then
    echo "FAIL workflow uses ssh-keyscan"
    fail=1
  else
    echo "OK  no host-key scanning"
  fi
  check "strict host key checking" grep -q 'StrictHostKeyChecking=yes' "$CI"
  if grep -q 'bash -s' "$CI"; then
    echo "FAIL workflow pipes or invokes repo pip-deploy.sh over SSH"
    fail=1
  elif grep 'pip-deploy.sh' "$CI" | grep -Ev '^[[:space:]]*bash -n scripts/pip-deploy\.sh[[:space:]]*$' | grep -q .; then
    echo "FAIL workflow pipes or invokes repo pip-deploy.sh over SSH"
    fail=1
  else
    echo "OK  workflow does not pipe pip-deploy.sh"
  fi
  if grep -q 'github.event.inputs.sha' "$CI" || grep -q 'INPUT_SHA' "$CI"; then
    echo "FAIL workflow accepts a manually supplied deploy SHA"
    fail=1
  else
    echo "OK  no manually supplied deploy SHA"
  fi
  if grep -A20 '^  workflow_dispatch:' "$CI" | grep -q 'sha:'; then
    echo "FAIL workflow_dispatch still declares a sha input"
    fail=1
  else
    echo "OK  workflow_dispatch has no sha input"
  fi
  check "deploy SHA is github.sha" grep -q 'PIP_DEPLOY_SHA: ${{ github.sha }}' "$CI"
  check "restricted sudo deploy" grep -q 'sudo /usr/local/sbin/pip-deploy' "$CI"
  check "deploy only on master" grep -q "github.ref == 'refs/heads/master'" "$CI"
  check "PRs do not deploy" grep -q 'github.event_name == '\''push'\'' || github.event_name == '\''workflow_dispatch'\''' "$CI"
  check "production deploy concurrency" grep -q 'pip-production-deploy' "$CI"
  check "cancel-in-progress false for deploy" grep -q 'cancel-in-progress: false' "$CI"
  check "push trigger limited to master" grep -q 'branches: \[master\]' "$CI"
fi

echo "== Compose constraints =="
COMPOSE="$ROOT/docker-compose.prod.yml"
check "project name pip" grep -q '^name: pip$' "$COMPOSE"
check "loopback 3102 bind" grep -q '127.0.0.1:3102:80' "$COMPOSE"
check "storage bind mount" grep -q '/var/www/pip/storage:/storage' "$COMPOSE"
check "external pip_pgdata" grep -q 'name: pip_pgdata' "$COMPOSE"
if grep -q 'DATABASE_URL:?set DATABASE_URL' "$COMPOSE"; then
  echo "FAIL DATABASE_URL is mandatory in Compose"
  fail=1
else
  echo "OK  DATABASE_URL is optional in Compose"
fi

if grep -Eq '"80:80"|"443:443"|0\.0\.0\.0:80|0\.0\.0\.0:443' "$COMPOSE"; then
  echo "FAIL public 80/443 publish present"
  fail=1
else
  echo "OK  no public 80/443 publish"
fi

if grep -q 'pip_storage' "$COMPOSE"; then
  echo "FAIL pip_storage named volume present"
  fail=1
else
  echo "OK  no pip_storage volume"
fi

if grep -qi 'certbot' "$COMPOSE"; then
  echo "FAIL certbot service/volume present"
  fail=1
else
  echo "OK  no certbot"
fi

echo "== Deploy script constraints =="
DEPLOY="$ROOT/scripts/pip-deploy.sh"
INSTALL="$ROOT/scripts/install-pip-deploy.sh"
if grep -Ei '^[[:space:]]*(docker[[:space:]]+compose[[:space:]]+down|npx[[:space:]]+prisma[[:space:]]+migrate[[:space:]]+reset|docker[[:space:]]+volume[[:space:]]+rm)' "$DEPLOY" "$INSTALL"; then
  echo "FAIL deploy/install script contains forbidden destructive commands"
  fail=1
else
  echo "OK  no compose down / migrate reset / volume rm"
fi
check "deploy requires root" grep -q 'id -u' "$DEPLOY"
check "install requires root" grep -q 'id -u' "$INSTALL"
check "root flock lock" grep -q 'flock -n 9' "$DEPLOY"
check "lock file /var/lock/pip-deploy.lock" grep -q '/var/lock/pip-deploy.lock' "$DEPLOY"
check "fixed APP_ROOT" grep -q '^APP_ROOT="/var/www/pip"$' "$DEPLOY"
check "fixed PATH" grep -q '^PATH="/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin"$' "$DEPLOY"
check "unset inherited DOCKER_HOST" grep -q 'unset DOCKER_HOST' "$DEPLOY"
check "unset inherited DOCKER_CONTEXT" grep -q 'DOCKER_CONTEXT' "$DEPLOY"
check "unset inherited COMPOSE_FILE" grep -q 'COMPOSE_FILE' "$DEPLOY"
check "unset inherited COMPOSE_PROJECT_NAME" grep -q 'unset .*COMPOSE_PROJECT_NAME' "$DEPLOY"
check "unset inherited PIP_IMAGE_TAG" grep -q 'PIP_IMAGE_TAG' "$DEPLOY"
check "explicit unix docker socket" grep -q 'DOCKER_HOST="unix:///var/run/docker.sock"' "$DEPLOY"
check "export intentional COMPOSE_PROJECT_NAME" grep -q 'export COMPOSE_PROJECT_NAME="$COMPOSE_PROJECT"' "$DEPLOY"
check "export intentional PIP_IMAGE_TAG" grep -q 'export PIP_IMAGE_TAG="$SHA"' "$DEPLOY"
check "compose helper binds validated PIP_IMAGE_TAG" grep -q 'PIP_IMAGE_TAG="$SHA" docker compose' "$DEPLOY"
check "health-check Compose binds validated PIP_IMAGE_TAG" grep -q 'PIP_IMAGE_TAG="$SHA" timeout 15 docker compose' "$DEPLOY"
if awk '/^main\(\) \{/,/^}/' "$DEPLOY" | awk '
  /\[\[ ! "\$SHA" =~ \^\[0-9a-f\]\{40\}\$ \]\]/ { sha=NR }
  /export PIP_IMAGE_TAG="\$SHA"/ { tag=NR }
  /validate_compose/ { compose=NR }
  END { exit !(sha && tag && compose && sha < tag && tag < compose) }
'; then
  echo "OK  SHA is validated and exported as PIP_IMAGE_TAG before Compose"
else
  echo "FAIL SHA must be validated and exported as PIP_IMAGE_TAG before Compose"
  fail=1
fi
compose_invocations="$(grep -n 'docker compose' "$DEPLOY" | grep -v 'NEVER runs docker compose' || true)"
if printf '%s\n' "$compose_invocations" | grep -vq 'PIP_IMAGE_TAG="$SHA"'; then
  echo "FAIL every docker compose invocation must bind PIP_IMAGE_TAG to the validated SHA"
  printf '%s\n' "$compose_invocations"
  fail=1
else
  echo "OK  every docker compose invocation binds PIP_IMAGE_TAG to the validated SHA"
fi
check "env file root:root check" grep -q 'must be owned by root:root' "$DEPLOY"
check "env file mode 600 check" grep -q 'permission mode must be exactly 600' "$DEPLOY"
check "env file resolved path check" grep -q '/var/www/pip/app/.env' "$DEPLOY"
if grep -q 'chown.*ENV_FILE\|chmod.*ENV_FILE\|chown.*\.env\|chmod 600.*\.env' "$DEPLOY"; then
  echo "FAIL deploy script must not chmod or chown the production secrets file"
  fail=1
else
  echo "OK  deploy script does not chmod or chown the production secrets file"
fi
check "reject group-write and world-write" grep -q '8#022' "$DEPLOY"
if awk '/^require_not_untrusted_writable\(\)/,/^}/' "$DEPLOY" | grep -Eq '8#020|path_group|%G'; then
  echo "FAIL group-write is still allowed when the group is root"
  fail=1
else
  echo "OK  group-write rejected even when the group is root"
fi
check "track host-side backup path" grep -q 'DUMP_HOST=' "$DEPLOY"
check "remove incomplete host-side dump" grep -q 'BACKUP_VALIDATED" -ne 1 && -n "$DUMP_HOST"' "$DEPLOY"
if grep -Eq 'PIP_APP_ROOT|PIP_ENV_FILE|PIP_REPO_DIR|PIP_RELEASES_DIR|PIP_BACKUP_DIR|PIP_DEPLOY_LOCK|PIP_PUBLIC_HEALTH_URL|PIP_HEALTH_WAIT_SECONDS|PIP_BACKUP_KEEP_MIN|PIP_BACKUP_KEEP_DAYS' "$DEPLOY"; then
  echo "FAIL deploy script still accepts environment configuration overrides"
  fail=1
else
  echo "OK  no environment configuration overrides"
fi
if grep -Eq '(^|[[:space:]])eval[[:space:]]' "$DEPLOY" "$INSTALL"; then
  echo "FAIL deploy/install script uses eval"
  fail=1
else
  echo "OK  no eval"
fi
check "release permission-mode compare" grep -q "stat -c '%a'" "$DEPLOY"
check "release content hash compare" grep -q 'sha256sum' "$DEPLOY"
check "safe tar archive validation" grep -q 'validate_tar_archive' "$DEPLOY"

if grep -Eq 'EXPECTED_ORIGIN_RE|PIP_GIT_ORIGIN_RE|github\.com\[:/\]' "$DEPLOY"; then
  echo "FAIL deploy uses permissive or unanchored origin regex"
  fail=1
else
  echo "OK  no permissive origin regex"
fi
check "HTTPS origin with .git" grep -Fq 'https://github.com/rushikeshbylinelearning/pip.git' "$DEPLOY"
check "HTTPS origin without .git" grep -Fq 'https://github.com/rushikeshbylinelearning/pip' "$DEPLOY"
check "SSH origin git@ with .git" grep -Fq 'git@github.com:rushikeshbylinelearning/pip.git' "$DEPLOY"
check "SSH origin git@ without .git" grep -Fq 'git@github.com:rushikeshbylinelearning/pip' "$DEPLOY"
check "ssh:// origin with .git" grep -Fq 'ssh://git@github.com/rushikeshbylinelearning/pip.git' "$DEPLOY"
check "origin_is_trusted helper" grep -q 'origin_is_trusted()' "$DEPLOY"

check "secure release staging mktemp" grep -q 'mktemp -d -p "$RELEASES_DIR"' "$DEPLOY"
check "atomic release publish" grep -q 'mv -T "$STAGING_DIR" "$RELEASE_DIR"' "$DEPLOY"
check "existing release SHA verify" grep -q 'release_tree_matches_sha' "$DEPLOY"
check "release extract without owner restore" grep -q 'tar --no-same-owner' "$DEPLOY"
check "postgres readiness wait" grep -q 'pg_isready' "$DEPLOY"
check "postgres start without recreate" grep -q 'up -d --no-deps --no-recreate postgres' "$DEPLOY"
check "backup archive validation" grep -q 'pg_restore -l' "$DEPLOY"
host_backup_validate="$(awk '/^backup_postgres\(\)/,/^}/' "$DEPLOY" | awk '/docker run --rm --network none/,/pg_restore -l \/dump.dump/')"
if printf '%s\n' "$host_backup_validate" | grep -q -- '--user 0:0' \
  && printf '%s\n' "$host_backup_validate" | grep -q -- '--network none' \
  && printf '%s\n' "$host_backup_validate" | grep -q -- '-v "$dump_host:/dump.dump:ro"'; then
  echo "OK  host-side backup validation runs as --user 0:0"
else
  echo "FAIL host-side backup validation must include --user 0:0 in the docker run --rm --network none command"
  fail=1
fi
check "retention function" grep -q 'cleanup_old_backups()' "$DEPLOY"

main_order="$(awk '/^main\(\) \{/,/^}/ {print}' "$DEPLOY")"
if printf '%s\n' "$main_order" | grep -q 'backup_postgres' \
  && printf '%s\n' "$main_order" | grep -q 'wait_for_health "$PUBLIC_HEALTH_URL"' \
  && printf '%s\n' "$main_order" | grep -q 'cleanup_old_backups'; then
  backup_line="$(printf '%s\n' "$main_order" | grep -n 'backup_postgres' | head -n1 | cut -d: -f1)"
  health_line="$(printf '%s\n' "$main_order" | grep -n 'wait_for_health "\$PUBLIC_HEALTH_URL"' | head -n1 | cut -d: -f1)"
  cleanup_line="$(printf '%s\n' "$main_order" | grep -n 'cleanup_old_backups' | head -n1 | cut -d: -f1)"
  if [[ "$backup_line" -lt "$health_line" && "$health_line" -lt "$cleanup_line" ]]; then
    echo "OK  backup retention runs after health checks"
  else
    echo "FAIL backup/health/retention order is incorrect"
    fail=1
  fi
else
  echo "FAIL main() missing backup, health, or retention steps"
  fail=1
fi

if awk '/^backup_postgres\(\)/,/^}$/' "$DEPLOY" | grep -Eq 'cleanup_old_backups|ls -1t .*pip-pre-deploy'; then
  echo "FAIL backup_postgres deletes dumps before deploy success"
  fail=1
else
  echo "OK  pre-deploy backup is not pruned on failure path"
fi

if grep -q 'compose up -d --no-deps --force-recreate --no-build app' "$DEPLOY" \
  && grep -q 'compose up -d --no-deps --force-recreate --no-build worker' "$DEPLOY" \
  && grep -q 'compose up -d --no-deps --force-recreate --no-build nginx' "$DEPLOY" \
  && ! grep -q 'force-recreate --no-build postgres' "$DEPLOY"; then
  echo "OK  only app, worker, and nginx are force-recreated"
else
  echo "FAIL postgres must not be force-recreated with app/worker/nginx"
  fail=1
fi

echo "== Installer constraints =="
check "installer dest hardcoded" grep -q 'DEST="/usr/local/sbin/pip-deploy"' "$INSTALL"
check "installer dest dir root-owned check" grep -q 'DEST_DIR is not owned by root' "$INSTALL"
check "installer expected SHA-256 argument" grep -q 'EXPECTED_HASH' "$INSTALL"
check "installer source-change rehash" grep -q 'source changed during copy' "$INSTALL"
if grep -q 'PIP_DEPLOY_DEST\|DEST.staged' "$INSTALL"; then
  echo "FAIL installer uses overridable dest or predictable staging name"
  fail=1
else
  echo "OK  no PIP_DEPLOY_DEST or DEST.staged.\$\$"
fi
check "secure installer staging" grep -q 'mktemp -d -p "$DEST_DIR"' "$INSTALL"
check "installer rejects source symlink" grep -q 'source must be a regular file, not a symlink' "$INSTALL"
check "installer source/stage/dest hashes" grep -q 'sha256sum' "$INSTALL"
check "atomic installer mv" grep -q 'mv -T "$staged" "$DEST"' "$INSTALL"
check "installer mode 750" grep -q 'chmod 750 "$DEST"' "$INSTALL"
check "installer root:root" grep -q 'chown root:root "$DEST"' "$INSTALL"

echo "== Nginx DNS =="
NGINX_SITE="$ROOT/deploy/nginx/conf.d/pip.conf"
check "docker resolver" grep -q 'resolver 127.0.0.11' "$NGINX_SITE"
check "variable proxy_pass" grep -q 'proxy_pass \$pip_upstream' "$NGINX_SITE"
check "websocket upgrade" grep -q 'Upgrade \$http_upgrade' "$NGINX_SITE"
if grep -Eq 'listen 443|ssl_certificate' "$NGINX_SITE"; then
  echo "FAIL docker nginx still terminates TLS"
  fail=1
else
  echo "OK  docker nginx is HTTP-only on 80"
fi

echo "== DATABASE_URL encoding and hostname =="
got="$(
  DATABASE_URL= \
  POSTGRES_USER='user name' \
  POSTGRES_PASSWORD='p@ss:w/rd#' \
  POSTGRES_DB='pip' \
  node "$ROOT/scripts/ensure-database-url.js"
)"
expected='postgresql://user%20name:p%40ss%3Aw%2Frd%23@postgres:5432/pip?schema=public'
if [[ "$got" == "$expected" ]]; then
  echo "OK  password/user URL-encoding"
else
  echo "FAIL password/user URL-encoding"
  fail=1
fi
explicit="$(DATABASE_URL='postgresql://pip:x@postgres:5432/pip' node "$ROOT/scripts/ensure-database-url.js")"
if [[ "$explicit" == 'postgresql://pip:x@postgres:5432/pip' ]]; then
  echo "OK  explicit DATABASE_URL passthrough"
else
  echo "FAIL explicit DATABASE_URL passthrough"
  fail=1
fi
explicit_pg="$(DATABASE_URL='postgres://pip:x@postgres:5432/pip' node "$ROOT/scripts/ensure-database-url.js")"
if [[ "$explicit_pg" == 'postgres://pip:x@postgres:5432/pip' ]]; then
  echo "OK  postgres: protocol allowed"
else
  echo "FAIL postgres: protocol should be allowed"
  fail=1
fi

reject_database_url "localhost DATABASE_URL rejected" 'postgresql://pip:x@localhost:5432/pip'
reject_database_url "127.0.0.1 DATABASE_URL rejected" 'postgresql://pip:x@127.0.0.1:5432/pip'
reject_database_url "IPv4 DATABASE_URL rejected" 'postgresql://pip:x@8.8.8.8:5432/pip'
reject_database_url "external host DATABASE_URL rejected" 'postgresql://pip:x@db.example.com:5432/pip'
reject_database_url "suffix host DATABASE_URL rejected" 'postgresql://pip:x@postgres.internal:5432/pip'
reject_database_url "malformed DATABASE_URL rejected" 'not a url'
reject_database_url "http protocol DATABASE_URL rejected" 'http://postgres:5432/pip'
reject_database_url "IPv6 DATABASE_URL rejected" 'postgresql://pip:x@[::1]:5432/pip'

leak_err="$(mktemp)"
if DATABASE_URL='postgresql://pip:super-secret-pass@localhost:5432/pip' \
  node "$ROOT/scripts/ensure-database-url.js" >/dev/null 2>"$leak_err"; then
  echo "FAIL localhost URL with secret should be rejected"
  fail=1
elif grep -Fq 'super-secret-pass' "$leak_err"; then
  echo "FAIL DATABASE_URL rejection leaked the password"
  fail=1
else
  echo "OK  DATABASE_URL rejection does not print credentials"
fi
rm -f "$leak_err"

echo "== Shell syntax =="
if command -v bash >/dev/null; then
  bash -n "$DEPLOY"
  bash -n "$INSTALL"
  bash -n "$ROOT/scripts/validate-prod-config.sh"
  sh -n "$ROOT/scripts/docker-entrypoint-app.sh"
  echo "OK  bash/sh -n scripts"
else
  echo "FAIL bash not available"
  fail=1
fi

echo "== Compose config interpolation =="
if command -v docker >/dev/null; then
  TMP_ENV="$(mktemp)"
  cat >"$TMP_ENV" <<'EOF'
POSTGRES_USER=pip
POSTGRES_DB=pip
POSTGRES_PASSWORD=validate-only
SESSION_SECRET=validate-only-session
SETTINGS_ENCRYPTION_KEY=validate-only-key
EOF
  if PIP_IMAGE_TAG=deadbeefdeadbeefdeadbeefdeadbeefdeadbeef \
    docker compose --project-name pip --env-file "$TMP_ENV" -f "$COMPOSE" config --quiet; then
    echo "OK  docker compose config without DATABASE_URL"
  else
    echo "FAIL docker compose config without DATABASE_URL"
    fail=1
  fi
  rm -f "$TMP_ENV"
else
  echo "SKIP docker compose config (docker CLI not installed)"
fi

echo "== Nginx config test =="
if command -v docker >/dev/null && docker info >/dev/null 2>&1; then
  if docker run --rm \
    -v "$ROOT/deploy/nginx/nginx.conf:/etc/nginx/nginx.conf:ro" \
    -v "$ROOT/deploy/nginx/conf.d:/etc/nginx/conf.d:ro" \
    nginx:1.27-alpine nginx -t; then
    echo "OK  nginx -t"
  else
    echo "FAIL nginx -t"
    fail=1
  fi
else
  echo "SKIP nginx -t (Docker daemon not available)"
fi

echo "== Unsafe path search =="
if grep -RIn --exclude-dir=node_modules --exclude-dir=.git --exclude=validate-prod-config.sh \
  -E '/opt/pip|0\.0\.0\.0:80|0\.0\.0\.0:443' \
  docker-compose.prod.yml deploy .github/workflows scripts README.md .env.production.example; then
  echo "FAIL outdated paths or public binds still present"
  fail=1
else
  echo "OK  no /opt/pip or public 80/443 binds in deploy files"
fi

if [[ "$fail" -ne 0 ]]; then
  echo "Production config validation failed"
  exit 1
fi
echo "Production config validation passed"
