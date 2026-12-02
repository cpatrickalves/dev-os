#!/bin/bash

# =============================================================================
# Dev-OS Build Plugin
# Builds the claude.ai plugin of the knowledge-distiller skill from its SKILL.md
# =============================================================================
# Usage: ~/dev-os/scripts/build-plugin.sh
# Writes dist/knowledge-distiller/ and dist/knowledge-distiller-<version>.zip in
# the Dev-OS clone. The zip is uploaded to claude.ai by hand. Requires zip.

set -e

SCRIPT_DIR="$( cd "$( dirname "${BASH_SOURCE[0]}" )" && pwd )"
BASE_DIR="$(dirname "$SCRIPT_DIR")"

source "$SCRIPT_DIR/common-functions.sh"

NAME="knowledge-distiller"
SOURCE="$BASE_DIR/skills/learning/$NAME/SKILL.md"
DIST="$BASE_DIR/dist"
PLUGIN_DIR="$DIST/$NAME"

if ! command -v zip > /dev/null; then
    print_error "zip not found"
    exit 1
fi
if [[ ! -f "$SOURCE" ]]; then
    print_error "Skill not found: $SOURCE"
    exit 1
fi

# `metadata.version` in the frontmatter, without quotes.
VERSION=$(awk '
    NR == 1 && /^---[[:space:]]*$/ { fm = 1; next }
    !fm || /^---[[:space:]]*$/ { exit }
    /^metadata:[[:space:]]*$/ { inmeta = 1; next }
    inmeta && /^[^[:space:]]/ { inmeta = 0 }
    inmeta && /^[[:space:]]+version:/ { gsub(/"/, "", $2); print $2; exit }
' "$SOURCE")
if [[ ! "$VERSION" =~ ^[0-9]+\.[0-9]+\.[0-9]+$ ]]; then
    print_error "metadata.version must be X.Y.Z in $SOURCE (got ${VERSION:-nothing})"
    exit 1
fi

ZIP="$DIST/$NAME-$VERSION.zip"

rm -rf "$PLUGIN_DIR" "$ZIP"
mkdir -p "$PLUGIN_DIR/skills/$NAME" "$PLUGIN_DIR/.claude-plugin"

# The claude.ai upload may refuse `disable-model-invocation`, so the copy drops
# it. Only from the frontmatter: the body is copied as it is.
awk '
    NR == 1 && /^---[[:space:]]*$/ { fm = 1; print; next }
    fm && /^---[[:space:]]*$/ { fm = 0 }
    fm && /^disable-model-invocation:/ { next }
    { print }
' "$SOURCE" > "$PLUGIN_DIR/skills/$NAME/SKILL.md"

cat > "$PLUGIN_DIR/.claude-plugin/plugin.json" << EOF
{
  "name": "$NAME",
  "version": "$VERSION"
}
EOF

# Run from inside the plugin folder so its files sit at the root of the zip.
(cd "$PLUGIN_DIR" && zip -qrX "$ZIP" .claude-plugin skills)

print_success "Built ${ZIP#"$BASE_DIR"/}"
