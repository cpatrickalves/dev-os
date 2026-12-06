#!/usr/bin/env bash
# Install the pinned gitleaks release binary, checksum-verified. No Docker, no sudo.
# Usage: scripts/install-gitleaks.sh
#   GITLEAKS_VERSION      version to install (default: the pin below)
#   GITLEAKS_INSTALL_DIR  where the binary goes (default: ~/.local/bin)
# Does nothing when that version is already on PATH. Used by `make setup` and CI.
set -euo pipefail

VERSION="${GITLEAKS_VERSION:-8.30.1}" # pinned: bump on purpose, in its own commit
DEST="${GITLEAKS_INSTALL_DIR:-$HOME/.local/bin}"

current=$(gitleaks version 2>/dev/null || true)
if [ "${current#v}" = "$VERSION" ]; then
  echo "gitleaks $VERSION already installed: $(command -v gitleaks)"
  exit 0
fi

case "$(uname -s)" in
  Linux) os=linux ;;
  Darwin) os=darwin ;;
  *) echo "Unsupported OS $(uname -s): download gitleaks $VERSION from https://github.com/gitleaks/gitleaks/releases" >&2; exit 1 ;;
esac
case "$(uname -m)" in
  x86_64 | amd64) arch=x64 ;;
  aarch64 | arm64) arch=arm64 ;;
  *) echo "Unsupported architecture $(uname -m): download gitleaks $VERSION from https://github.com/gitleaks/gitleaks/releases" >&2; exit 1 ;;
esac

asset="gitleaks_${VERSION}_${os}_${arch}.tar.gz"
base="https://github.com/gitleaks/gitleaks/releases/download/v${VERSION}"
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT

curl -sSfL -o "$tmp/$asset" "$base/$asset" \
  && curl -sSfL -o "$tmp/checksums.txt" "$base/gitleaks_${VERSION}_checksums.txt" \
  || { echo "Could not download gitleaks $VERSION ($base/$asset): check the version and the network." >&2; exit 1; }
expected=$(awk -v f="$asset" '$2 == f {print $1}' "$tmp/checksums.txt")
if command -v sha256sum >/dev/null 2>&1; then
  actual=$(sha256sum "$tmp/$asset" | awk '{print $1}')
else
  actual=$(shasum -a 256 "$tmp/$asset" | awk '{print $1}')
fi
if [ -z "$expected" ] || [ "$expected" != "$actual" ]; then
  echo "Checksum mismatch for $asset (expected '${expected}', got '${actual}'); nothing installed." >&2
  exit 1
fi

tar -xzf "$tmp/$asset" -C "$tmp" gitleaks
mkdir -p "$DEST"
install -m 0755 "$tmp/gitleaks" "$DEST/gitleaks"
echo "gitleaks $VERSION installed: $DEST/gitleaks"

case ":$PATH:" in
  *":$DEST:"*) ;;
  *) echo "Add $DEST to PATH (e.g. in ~/.zshrc or ~/.bashrc), or the git hooks will not find gitleaks." >&2 ;;
esac
