#!/usr/bin/env bash
# Regression tests for production Compose image-tag binding.
# Does not contact the VPS, install pip-deploy, or recreate containers.
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
DEPLOY="$ROOT/scripts/pip-deploy.sh"
COMPOSE_FILE="$ROOT/docker-compose.prod.yml"
SHA='5189710c88695f96585a59496159576d54157de3'
HOSTILE='ffffffffffffffffffffffffffffffffffffffff'
fail=0

pass() { echo "OK  $*"; }
fail_msg() { echo "FAIL $*"; fail=1; }

need_cmd() {
  if ! command -v "$1" >/dev/null 2>&1; then
    echo "FAIL required command not found: $1"
    exit 1
  fi
}

need_cmd bash
need_cmd docker
need_cmd node

WORKDIR="$(mktemp -d)"
cleanup() { rm -rf "$WORKDIR"; }
trap cleanup EXIT

ENV_FILE="$WORKDIR/compose.env"
cat >"$ENV_FILE" <<'EOF'
POSTGRES_USER=pip
POSTGRES_DB=pip
POSTGRES_PASSWORD=validate-only
SESSION_SECRET=validate-only-session
SETTINGS_ENCRYPTION_KEY=validate-only-key
EOF

HOSTILE_ENV="$WORKDIR/compose-hostile.env"
cat >"$HOSTILE_ENV" <<EOF
POSTGRES_USER=pip
POSTGRES_DB=pip
POSTGRES_PASSWORD=validate-only
SESSION_SECRET=validate-only-session
SETTINGS_ENCRYPTION_KEY=validate-only-key
PIP_IMAGE_TAG=$HOSTILE
EOF

print_images() {
  node -e 'let s=""; process.stdin.on("data",d=>s+=d); process.stdin.on("end",()=>{const d=JSON.parse(s); console.log(d.services.app.image); console.log(d.services.worker.image);});'
}

resolved_images() {
  docker compose \
    --project-name pip \
    --env-file "$1" \
    --project-directory "$ROOT" \
    -f "$COMPOSE_FILE" \
    config --format json | print_images
}

echo "== SHA validation precedes Compose =="
if awk '/^main\(\) \{/,/^}/' "$DEPLOY" | awk '
  /\[\[ ! "\$SHA" =~ \^\[0-9a-f\]\{40\}\$ \]\]/ { sha=NR }
  /export PIP_IMAGE_TAG="\$SHA"/ { tag=NR }
  /validate_compose/ { compose=NR }
  END { exit !(sha && tag && compose && sha < tag && tag < compose) }
'; then
  pass "main validates the 40-character SHA and exports PIP_IMAGE_TAG before Compose"
else
  fail_msg "main must validate SHA and export PIP_IMAGE_TAG before Compose"
fi

echo "== Missing or malformed SHA is rejected before Compose =="
FUNCS="$WORKDIR/image-tag-funcs.sh"
{
  echo 'die() { echo "$*" >&2; exit 1; }'
  awk '/^require_image_tag_sha\(\)/,/^}/' "$DEPLOY"
  awk '/^compose\(\)/,/^}/' "$DEPLOY"
} >"$FUNCS"

assert_sha_rejected() {
  local label="$1"
  local value="$2"
  local out rc
  set +e
  out="$(
    SHA="$value" \
    COMPOSE_PROJECT=pip \
    ENV_FILE="$ENV_FILE" \
    RELEASE_DIR="$ROOT" \
    PATH="$WORKDIR/bin:$PATH" \
    bash -c 'source "$1"; compose config --quiet' bash "$FUNCS" 2>&1
  )"
  rc=$?
  set -e
  if [[ "$rc" -eq 0 ]]; then
    fail_msg "$label SHA was accepted"
  elif printf '%s\n' "$out" | grep -q 'DOCKER_STUB_INVOKED'; then
    fail_msg "$label SHA reached Docker Compose"
  elif printf '%s\n' "$out" | grep -q 'Refusing Compose: commit SHA is missing or malformed'; then
    pass "$label SHA rejected before Compose"
  else
    fail_msg "$label SHA rejection message was unexpected: $out"
  fi
}

mkdir -p "$WORKDIR/bin"
cat >"$WORKDIR/bin/docker" <<'EOF'
#!/usr/bin/env bash
echo "DOCKER_STUB_INVOKED PIP_IMAGE_TAG=${PIP_IMAGE_TAG-}" >&2
exit 99
EOF
chmod 755 "$WORKDIR/bin/docker"

assert_sha_rejected "missing" ""
assert_sha_rejected "short" "5189710"
assert_sha_rejected "uppercase" "5189710C88695F96585A59496159576D54157DE3"
assert_sha_rejected "non-hex" "zzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzz"

echo "== Compose helper records the validated SHA =="
cat >"$WORKDIR/bin/docker" <<'EOF'
#!/usr/bin/env bash
printf 'RECORDED_PIP_IMAGE_TAG=%s\n' "${PIP_IMAGE_TAG-}"
printf 'RECORDED_ARGS=%s\n' "$*"
exit 0
EOF
chmod 755 "$WORKDIR/bin/docker"

helper_out="$(
  SHA="$SHA" \
  PIP_IMAGE_TAG="$HOSTILE" \
  COMPOSE_PROJECT=pip \
  ENV_FILE="$ENV_FILE" \
  RELEASE_DIR="$ROOT" \
  PATH="$WORKDIR/bin:$PATH" \
  bash -c 'source "$1"; compose config --quiet' bash "$FUNCS"
)"
if printf '%s\n' "$helper_out" | grep -qx "RECORDED_PIP_IMAGE_TAG=$SHA"; then
  pass "compose() supplies the validated SHA as PIP_IMAGE_TAG"
else
  fail_msg "compose() did not supply the validated SHA: $helper_out"
fi
if printf '%s\n' "$helper_out" | grep -q "RECORDED_PIP_IMAGE_TAG=$HOSTILE"; then
  fail_msg "hostile inherited PIP_IMAGE_TAG reached compose()"
else
  pass "hostile inherited PIP_IMAGE_TAG cannot override compose()"
fi

echo "== Direct Compose invocations bind the validated SHA =="
if grep -n 'docker compose' "$DEPLOY" | grep -v 'NEVER runs docker compose' | grep -vq 'PIP_IMAGE_TAG="$SHA"'; then
  fail_msg "a docker compose invocation does not bind PIP_IMAGE_TAG to the validated SHA"
  grep -n 'docker compose' "$DEPLOY" | grep -v 'NEVER runs docker compose' || true
else
  pass "every docker compose invocation binds PIP_IMAGE_TAG to the validated SHA"
fi
if grep -q 'PIP_IMAGE_TAG="$SHA" timeout 15 docker compose' "$DEPLOY"; then
  pass "health-check Compose invocation binds the validated SHA"
else
  fail_msg "health-check Compose invocation does not bind the validated SHA"
fi

echo "== Live Compose interpolation receives the requested SHA =="
if ! docker info >/dev/null 2>&1; then
  echo "FAIL Docker daemon is required to prove Compose interpolation"
  fail=1
else
  unset PIP_IMAGE_TAG || true
  missing_out=""
  set +e
  missing_out="$(docker compose --project-name pip --env-file "$ENV_FILE" --project-directory "$ROOT" -f "$COMPOSE_FILE" config --quiet 2>&1)"
  missing_rc=$?
  set -e
  if [[ "$missing_rc" -eq 0 ]]; then
    fail_msg "Compose config succeeded without PIP_IMAGE_TAG"
  elif printf '%s\n' "$missing_out" | grep -q 'required variable PIP_IMAGE_TAG is missing a value'; then
    pass "Compose config rejects a missing PIP_IMAGE_TAG"
  else
    fail_msg "unexpected missing-tag Compose error: $missing_out"
  fi

  images="$(
    PIP_IMAGE_TAG="$HOSTILE" \
    SHA="$SHA" \
    COMPOSE_PROJECT=pip \
    ENV_FILE="$ENV_FILE" \
    RELEASE_DIR="$ROOT" \
    bash -c 'source "$1"; compose config --format json' bash "$FUNCS" | print_images
  )"
  expected="pip-app:$SHA"
  app_image="$(printf '%s\n' "$images" | sed -n '1p')"
  worker_image="$(printf '%s\n' "$images" | sed -n '2p')"
  if [[ "$app_image" == "$expected" && "$worker_image" == "$expected" ]]; then
    pass "app and worker resolve to $expected"
  else
    fail_msg "resolved images were app=$app_image worker=$worker_image"
  fi

  hostile_images="$(
    PIP_IMAGE_TAG="$SHA" resolved_images "$HOSTILE_ENV"
  )"
  hostile_app="$(printf '%s\n' "$hostile_images" | sed -n '1p')"
  hostile_worker="$(printf '%s\n' "$hostile_images" | sed -n '2p')"
  if [[ "$hostile_app" == "$expected" && "$hostile_worker" == "$expected" ]]; then
    pass "command-prefix SHA overrides a hostile env-file PIP_IMAGE_TAG"
  else
    fail_msg "hostile env-file tag leaked into images app=$hostile_app worker=$hostile_worker"
  fi

  prefix_images="$(
    export PIP_IMAGE_TAG="$HOSTILE"
    PIP_IMAGE_TAG="$SHA" docker compose \
      --project-name pip \
      --env-file "$ENV_FILE" \
      --project-directory "$ROOT" \
      -f "$COMPOSE_FILE" \
      config --format json | print_images
  )"
  prefix_app="$(printf '%s\n' "$prefix_images" | sed -n '1p')"
  prefix_worker="$(printf '%s\n' "$prefix_images" | sed -n '2p')"
  if [[ "$prefix_app" == "$expected" && "$prefix_worker" == "$expected" ]]; then
    pass "validated SHA overrides a hostile inherited PIP_IMAGE_TAG"
  else
    fail_msg "hostile inherited tag leaked into images app=$prefix_app worker=$prefix_worker"
  fi
fi

echo "== Production Compose safeguards remain in place =="
if grep -q 'image: pip-app:${PIP_IMAGE_TAG:?set PIP_IMAGE_TAG to the git commit SHA}' "$COMPOSE_FILE"; then
  pass "Compose still requires PIP_IMAGE_TAG"
else
  fail_msg "Compose PIP_IMAGE_TAG safeguard was weakened"
fi
if grep -q 'unset COMPOSE_PROJECT_NAME COMPOSE_PROJECT_DIRECTORY PIP_IMAGE_TAG' "$DEPLOY"; then
  pass "deploy script still unsets inherited PIP_IMAGE_TAG"
else
  fail_msg "deploy script no longer unsets inherited PIP_IMAGE_TAG"
fi

if [[ "$fail" -ne 0 ]]; then
  echo "PIP image-tag regression tests failed"
  exit 1
fi
echo "PIP image-tag regression tests passed"
