#!/usr/bin/env bash
# Install scripts/pip-deploy.sh onto the VPS as the root-owned sudoers target.
#
# THIS IS NOT A DEPLOYMENT. It only updates /usr/local/sbin/pip-deploy.
# Run as root on the VPS after reviewing the source file. GitHub Actions
# must never execute this script.
#
# Compare the reviewed source hash immediately before installation:
#   sha256sum /path/to/reviewed/scripts/pip-deploy.sh
#
# Usage:
#   sudo bash scripts/install-pip-deploy.sh /path/to/reviewed/scripts/pip-deploy.sh
#   sudo bash scripts/install-pip-deploy.sh /path/to/reviewed/scripts/pip-deploy.sh <expected-sha256>
set -euo pipefail

umask 077

PATH="/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin"
export PATH
hash -r

DEST="/usr/local/sbin/pip-deploy"
DEST_DIR="/usr/local/sbin"
SOURCE="${1:-}"
EXPECTED_HASH="${2:-}"
stage_dir=""

log() { printf '%s %s\n' "$(date -u +%Y-%m-%dT%H:%M:%SZ)" "$*"; }

cleanup() {
  if [[ -n "$stage_dir" && -d "$stage_dir" && ! -L "$stage_dir" ]]; then
    rm -rf "$stage_dir"
  fi
}
trap cleanup EXIT

if [[ "$(id -u)" -ne 0 ]]; then
  echo "install-pip-deploy.sh must run as root" >&2
  exit 1
fi

if [[ -z "$SOURCE" ]]; then
  echo "Usage: $0 /path/to/reviewed/scripts/pip-deploy.sh [expected-sha256]" >&2
  exit 1
fi

if [[ -n "$EXPECTED_HASH" && ! "$EXPECTED_HASH" =~ ^[0-9a-f]{64}$ ]]; then
  echo "Rejected: expected SHA-256 must be 64 lowercase hexadecimal characters" >&2
  exit 1
fi

if [[ -L "$SOURCE" ]]; then
  echo "Rejected: source must be a regular file, not a symlink" >&2
  exit 1
fi

if [[ ! -e "$SOURCE" ]]; then
  echo "Usage: $0 /path/to/reviewed/scripts/pip-deploy.sh [expected-sha256]" >&2
  exit 1
fi

if [[ ! -f "$SOURCE" ]]; then
  echo "Rejected: source is not a regular file" >&2
  exit 1
fi

source_type="$(stat -c '%F' -- "$SOURCE")"
if [[ "$source_type" != "regular file" && "$source_type" != "regular empty file" ]]; then
  echo "Rejected: source has an unexpected file type" >&2
  exit 1
fi

SOURCE_REAL="$(realpath -e -- "$SOURCE")"
if [[ -L "$SOURCE_REAL" || ! -f "$SOURCE_REAL" ]]; then
  echo "Rejected: resolved source is not a regular file" >&2
  exit 1
fi
if [[ "$(stat -c '%F' -- "$SOURCE_REAL")" != "regular file" && "$(stat -c '%F' -- "$SOURCE_REAL")" != "regular empty file" ]]; then
  echo "Rejected: resolved source has an unexpected file type" >&2
  exit 1
fi

if [[ -L "$DEST_DIR" ]]; then
  echo "Rejected: $DEST_DIR is a symlink" >&2
  exit 1
fi

if [[ ! -d "$DEST_DIR" ]]; then
  echo "Rejected: $DEST_DIR is not a directory" >&2
  exit 1
fi

if [[ "$(realpath -e -- "$DEST_DIR")" != "$DEST_DIR" ]]; then
  echo "Rejected: $DEST_DIR does not resolve to itself" >&2
  exit 1
fi

if [[ "$(stat -c '%U' -- "$DEST_DIR")" != "root" ]]; then
  echo "Rejected: $DEST_DIR is not owned by root" >&2
  exit 1
fi

dest_dir_mode="$(stat -c '%a' -- "$DEST_DIR")"
if (( (8#$dest_dir_mode & 8#022) != 0 )); then
  echo "Rejected: $DEST_DIR is group-writable or world-writable" >&2
  exit 1
fi

if [[ -e "$DEST" && -L "$DEST" ]]; then
  echo "Rejected: $DEST is a symlink" >&2
  exit 1
fi

if [[ -e "$DEST" && ! -f "$DEST" ]]; then
  echo "Rejected: $DEST exists and is not a regular file" >&2
  exit 1
fi

src_hash="$(sha256sum -- "$SOURCE_REAL" | awk '{print $1}')"
log "Source SHA-256: $src_hash"
if [[ -n "$EXPECTED_HASH" && "$src_hash" != "$EXPECTED_HASH" ]]; then
  echo "Rejected: source SHA-256 does not match the independently supplied expected hash" >&2
  exit 1
fi

stage_dir="$(mktemp -d -p "$DEST_DIR" .pip-deploy-install.XXXXXX)"
chmod 700 "$stage_dir"
chown root:root "$stage_dir"
staged="$stage_dir/pip-deploy"

install -o root -g root -m 750 "$SOURCE_REAL" "$staged"

if [[ -L "$staged" || ! -f "$staged" ]]; then
  echo "Rejected: staged copy is not a regular file" >&2
  exit 1
fi

if ! bash -n "$staged"; then
  echo "Rejected: staged copy failed bash -n" >&2
  exit 1
fi

staged_hash="$(sha256sum -- "$staged" | awk '{print $1}')"
if [[ "$src_hash" != "$staged_hash" ]]; then
  echo "Rejected: staged copy does not match source" >&2
  exit 1
fi

src_hash_after="$(sha256sum -- "$SOURCE_REAL" | awk '{print $1}')"
if [[ "$src_hash_after" != "$src_hash" ]]; then
  echo "Rejected: source changed during copy" >&2
  exit 1
fi

if [[ -n "$EXPECTED_HASH" && "$staged_hash" != "$EXPECTED_HASH" ]]; then
  echo "Rejected: staged copy does not match the independently supplied expected hash" >&2
  exit 1
fi

if [[ -L "$DEST" ]]; then
  echo "Rejected: $DEST is a symlink" >&2
  exit 1
fi

# Same-filesystem rename is atomic. -T refuses to merge into a directory.
mv -T "$staged" "$DEST"
chown root:root "$DEST"
chmod 750 "$DEST"

if [[ -L "$DEST" || ! -f "$DEST" ]]; then
  echo "Rejected: installed path is not a regular file" >&2
  exit 1
fi

if ! bash -n "$DEST"; then
  echo "Rejected: installed file failed bash -n" >&2
  exit 1
fi

dest_hash="$(sha256sum -- "$DEST" | awk '{print $1}')"
if [[ "$src_hash" != "$dest_hash" ]]; then
  echo "Rejected: installed file does not match source" >&2
  exit 1
fi
if [[ -n "$EXPECTED_HASH" && "$dest_hash" != "$EXPECTED_HASH" ]]; then
  echo "Rejected: installed file does not match the independently supplied expected hash" >&2
  exit 1
fi

owner_mode="$(stat -c '%U:%G %a' "$DEST")"
if [[ "$owner_mode" != "root:root 750" ]]; then
  echo "Rejected: unexpected ownership or mode on $DEST" >&2
  exit 1
fi

log "Installed $DEST (root:root 750). This did not deploy the application."
log "Installed SHA-256: $dest_hash"
log "Verify with: ls -l $DEST && sha256sum $DEST"
log "Deploy separately: sudo $DEST <40-char-sha>"
