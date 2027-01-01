#!/usr/bin/env bash
# Regression tests for release-tree manifest comparison.
# Does not contact the VPS, install pip-deploy, or recreate containers.
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
DEPLOY="$ROOT/scripts/pip-deploy.sh"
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
need_cmd find
need_cmd stat
need_cmd sha256sum
need_cmd cmp
need_cmd mktemp
need_cmd realpath

WORKDIR="$(mktemp -d)"
cleanup() { rm -rf "$WORKDIR"; }
trap cleanup EXIT

RELEASES_DIR="$WORKDIR/releases"
mkdir -p "$RELEASES_DIR"

FUNCS="$WORKDIR/release-tree-funcs.sh"
{
  echo 'die() { echo "$*" >&2; exit 1; }'
  awk '/^require_not_symlink\(\)/,/^}/' "$DEPLOY"
  awk '/^require_resolves_to_self\(\)/,/^}/' "$DEPLOY"
  awk '/^require_real_dir\(\)/,/^}/' "$DEPLOY"
  awk '/^assert_safe_release_tree\(\)/,/^}/' "$DEPLOY"
  awk '/^write_tree_manifest\(\)/,/^}/' "$DEPLOY"
  awk '/^release_trees_match\(\)/,/^}/' "$DEPLOY"
} >"$FUNCS"

# shellcheck disable=SC1090
source "$FUNCS"

populate_release_tree() {
  local root="$1"
  mkdir -p "$root/nested"
  printf 'release-app\n' >"$root/nested/app.txt"
  printf 'services: {}\n' >"$root/docker-compose.prod.yml"
  chmod 755 "$root"
  chmod 755 "$root/nested"
  chmod 644 "$root/nested/app.txt"
  chmod 644 "$root/docker-compose.prod.yml"
}

clone_release_tree() {
  local src="$1"
  local dest="$2"
  mkdir -p "$dest"
  cp -a "$src"/. "$dest"/
}

assert_match() {
  local label="$1"
  local left="$2"
  local right="$3"
  if release_trees_match "$left" "$right"; then
    pass "$label"
  else
    fail_msg "$label"
  fi
}

assert_mismatch() {
  local label="$1"
  local left="$2"
  local right="$3"
  if release_trees_match "$left" "$right"; then
    fail_msg "$label"
  else
    pass "$label"
  fi
}

assert_rejected() {
  local label="$1"
  local tree="$2"
  local expected="$3"
  local out rc
  set +e
  out="$(assert_safe_release_tree "$tree" 2>&1)"
  rc=$?
  set -e
  if [[ "$rc" -eq 0 ]]; then
    fail_msg "$label was accepted"
  elif printf '%s\n' "$out" | grep -q "$expected"; then
    pass "$label"
  else
    fail_msg "$label rejection was unexpected: $out"
  fi
}

echo "== Manifest excludes only the supplied root directory =="
LEFT="$WORKDIR/root-mode-left"
RIGHT="$WORKDIR/root-mode-right"
populate_release_tree "$LEFT"
clone_release_tree "$LEFT" "$RIGHT"
chmod 700 "$LEFT"
chmod 755 "$RIGHT"
MANIFEST="$WORKDIR/root-mode.manifest"
write_tree_manifest "$LEFT" "$MANIFEST"
if grep -qE '^dir [0-7]+ \.$' "$MANIFEST"; then
  fail_msg "manifest still records the root directory"
  cat "$MANIFEST"
else
  pass "manifest excludes the root directory"
fi
if grep -qE '^dir 755 nested$' "$MANIFEST" \
  && grep -qE '^file 644 [0-9a-f]{64} nested/app\.txt$' "$MANIFEST" \
  && grep -qE '^file 644 [0-9a-f]{64} docker-compose\.prod\.yml$' "$MANIFEST"; then
  pass "manifest still records nested directory modes and file mode plus SHA-256"
else
  fail_msg "manifest omitted nested directory or file records"
  cat "$MANIFEST"
fi

echo "== Identical contents match when root modes differ =="
assert_match "identical release contents match with root modes 700 versus 755" "$LEFT" "$RIGHT"

echo "== Nested directory permission differences mismatch =="
NESTED_LEFT="$WORKDIR/nested-left"
NESTED_RIGHT="$WORKDIR/nested-right"
populate_release_tree "$NESTED_LEFT"
clone_release_tree "$NESTED_LEFT" "$NESTED_RIGHT"
chmod 700 "$NESTED_RIGHT/nested"
assert_mismatch "different nested directory permissions cause a mismatch" "$NESTED_LEFT" "$NESTED_RIGHT"

echo "== File permission differences mismatch =="
FILEMODE_LEFT="$WORKDIR/filemode-left"
FILEMODE_RIGHT="$WORKDIR/filemode-right"
populate_release_tree "$FILEMODE_LEFT"
clone_release_tree "$FILEMODE_LEFT" "$FILEMODE_RIGHT"
chmod 600 "$FILEMODE_RIGHT/nested/app.txt"
assert_mismatch "different file permissions cause a mismatch" "$FILEMODE_LEFT" "$FILEMODE_RIGHT"

echo "== File content differences mismatch =="
CONTENT_LEFT="$WORKDIR/content-left"
CONTENT_RIGHT="$WORKDIR/content-right"
populate_release_tree "$CONTENT_LEFT"
clone_release_tree "$CONTENT_LEFT" "$CONTENT_RIGHT"
printf 'tampered\n' >"$CONTENT_RIGHT/nested/app.txt"
chmod 644 "$CONTENT_RIGHT/nested/app.txt"
assert_mismatch "different file contents cause a mismatch" "$CONTENT_LEFT" "$CONTENT_RIGHT"

echo "== Missing or additional files mismatch =="
MISSING_LEFT="$WORKDIR/missing-left"
MISSING_RIGHT="$WORKDIR/missing-right"
populate_release_tree "$MISSING_LEFT"
clone_release_tree "$MISSING_LEFT" "$MISSING_RIGHT"
rm -f "$MISSING_RIGHT/nested/app.txt"
assert_mismatch "missing files cause a mismatch" "$MISSING_LEFT" "$MISSING_RIGHT"

EXTRA_LEFT="$WORKDIR/extra-left"
EXTRA_RIGHT="$WORKDIR/extra-right"
populate_release_tree "$EXTRA_LEFT"
clone_release_tree "$EXTRA_LEFT" "$EXTRA_RIGHT"
printf 'extra\n' >"$EXTRA_RIGHT/nested/extra.txt"
chmod 644 "$EXTRA_RIGHT/nested/extra.txt"
assert_mismatch "additional files cause a mismatch" "$EXTRA_LEFT" "$EXTRA_RIGHT"

echo "== Existing release-tree safeguards continue to reject unsafe trees =="
SAFE="$WORKDIR/safe-tree"
populate_release_tree "$SAFE"
set +e
safe_out="$(assert_safe_release_tree "$SAFE" 2>&1)"
safe_rc=$?
set -e
if [[ "$safe_rc" -eq 0 ]]; then
  pass "safe release tree is accepted"
else
  fail_msg "safe release tree was rejected: $safe_out"
fi

SYMLINK_TREE="$WORKDIR/symlink-tree"
populate_release_tree "$SYMLINK_TREE"
ln -s app.txt "$SYMLINK_TREE/nested/link.txt"
assert_rejected "symlink rejection remains in place" "$SYMLINK_TREE" "release tree contains a symlink"

HARDLINK_TREE="$WORKDIR/hardlink-tree"
populate_release_tree "$HARDLINK_TREE"
ln "$HARDLINK_TREE/nested/app.txt" "$HARDLINK_TREE/nested/app-hard.txt"
assert_rejected "hardlink rejection remains in place" "$HARDLINK_TREE" "release tree contains a hardlink"

SPECIAL_TREE="$WORKDIR/special-tree"
populate_release_tree "$SPECIAL_TREE"
mkfifo "$SPECIAL_TREE/nested/pipe"
assert_rejected "special-file rejection remains in place" "$SPECIAL_TREE" "release tree contains a special file"

echo "== Integrity helpers remain present =="
if grep -q '^assert_safe_release_tree()' "$DEPLOY" \
  && grep -q 'release tree contains a symlink' "$DEPLOY" \
  && grep -q 'release tree contains a hardlink' "$DEPLOY" \
  && grep -q 'release tree contains a special file' "$DEPLOY"; then
  pass "assert_safe_release_tree still rejects links and special files"
else
  fail_msg "assert_safe_release_tree safeguards were weakened"
fi
if grep -q '^normalize_release_tree()' "$DEPLOY" \
  && grep -q 'chown -R root:root -- "$root"' "$DEPLOY" \
  && grep -q 'chmod -R go-w -- "$root"' "$DEPLOY"; then
  pass "normalize_release_tree remains unchanged in ownership and write-bit handling"
else
  fail_msg "normalize_release_tree was changed"
fi
if grep -q 'must be owned by root:root\|is not owned by root' "$DEPLOY" \
  && grep -q '8#022' "$DEPLOY" \
  && grep -q '^validate_tar_archive()' "$DEPLOY"; then
  pass "root ownership, group/world write, and archive validation remain in place"
else
  fail_msg "ownership, write-bit, or archive validation safeguards were weakened"
fi

if [[ "$fail" -ne 0 ]]; then
  echo "PIP release-integrity regression tests failed"
  exit 1
fi
echo "PIP release-integrity regression tests passed"
