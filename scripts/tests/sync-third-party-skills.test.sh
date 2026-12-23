#!/bin/bash

# =============================================================================
# Tests of sync-third-party-skills.sh
# =============================================================================
#
# Covers the functions that need no network: the frontmatter reader and
# writer, the SKILL.md merge that keeps Dev-OS's own `metadata:` entries out of
# the conflict, and the list of files that name a skill. Run by check.sh, or
# alone: scripts/tests/sync-third-party-skills.test.sh
#
# A case builds its SKILL.md files in a temp dir, runs the function and
# compares the whole result, so an entry that moved or doubled fails too.

TEST_DIR="$( cd "$( dirname "${BASH_SOURCE[0]}" )" && pwd )"
source "$TEST_DIR/../sync-third-party-skills.sh"
set +e

WORK_DIR="$(mktemp -d)"
trap 'rm -rf "$WORK_DIR"' EXIT
failures=0

# expect NAME EXPECTED ACTUAL
expect() {
    if [[ "$2" == "$3" ]]; then
        return 0
    fi
    failures=$((failures + 1))
    echo "  FAIL  $1"
    diff <(printf '%s\n' "$2") <(printf '%s\n' "$3") | sed 's/^/        /'
}

# skill_md FILE METADATA_ENTRIES BODY: a SKILL.md with that `metadata:` block.
skill_md() {
    printf -- '---\nname: demo\ndescription: A demo skill.\nmetadata:\n%s\n---\n\n%s\n' "$2" "$3" > "$1"
}

# merge CASE: merge_skill_md on $WORK_DIR/CASE/{local,base,upstream}.md,
# leaving the conflicts of this merge alone in CONFLICTS.
merge() {
    CONFLICTS=()
    merge_skill_md "$WORK_DIR/$1/local.md" "$WORK_DIR/$1/base.md" "$WORK_DIR/$1/upstream.md" "$1" > /dev/null
}

BODY=$'# Demo\n\nFirst paragraph.\n\nSecond paragraph.'
BODY_UPSTREAM=$'# Demo\n\nFirst paragraph.\n\nSecond paragraph, reworded upstream.'

# -----------------------------------------------------------------------------
# merge_skill_md
# -----------------------------------------------------------------------------

# The tlc-spec-lean 3.3.0 → 3.4.0 sync: upstream bumps the version that sits
# right above the local entries, and quotes it differently from the local copy.
c="version-bump"; mkdir "$WORK_DIR/$c"
skill_md "$WORK_DIR/$c/base.md" $'  author: Upstream\n  version: \'3.3.0\'' "$BODY"
skill_md "$WORK_DIR/$c/upstream.md" $'  author: Upstream\n  version: \'3.4.0\'' "$BODY_UPSTREAM"
skill_md "$WORK_DIR/$c/local.md" \
    $'  author: Upstream\n  version: "3.3.0"\n  last_synced: "2026-12-05"\n  local_changes: "None."\n  source: "https://github.com/o/r/tree/main/demo"' "$BODY"
merge "$c"
expect "$c: no conflict" 0 "${#CONFLICTS[@]}"
set_metadata_value "$WORK_DIR/$c/local.md" version "3.4.0"
skill_md "$WORK_DIR/$c/expected.md" \
    $'  author: Upstream\n  version: "3.4.0"\n  last_synced: "2026-12-05"\n  local_changes: "None."\n  source: "https://github.com/o/r/tree/main/demo"' "$BODY_UPSTREAM"
expect "$c: upstream's version and body, local entries in place" "$(cat "$WORK_DIR/$c/expected.md")" "$(cat "$WORK_DIR/$c/local.md")"

# The playwright-expert layout: local entries at the top and in the middle of
# the block, and upstream adds entries of its own.
c="scattered-entries"; mkdir "$WORK_DIR/$c"
skill_md "$WORK_DIR/$c/base.md" $'  author: Upstream\n  company: Acme\n  version: "1.1.0"\n  scope: testing' "$BODY"
skill_md "$WORK_DIR/$c/upstream.md" $'  author: Upstream\n  company: Acme\n  version: "1.1.0"\n  scope: testing\n  baseline: "1.65"' "$BODY"
skill_md "$WORK_DIR/$c/local.md" \
    $'  last_synced: "2026-12-01"\n  local_changes: "Reworded."\n  author: Upstream\n  source: "https://github.com/o/r/tree/main/demo"\n  company: Acme\n  version: "1.1.0"\n  scope: testing' "$BODY"
merge "$c"
expect "$c: no conflict" 0 "${#CONFLICTS[@]}"
skill_md "$WORK_DIR/$c/expected.md" \
    $'  last_synced: "2026-12-01"\n  local_changes: "Reworded."\n  author: Upstream\n  source: "https://github.com/o/r/tree/main/demo"\n  company: Acme\n  version: "1.1.0"\n  scope: testing\n  baseline: "1.65"' "$BODY"
expect "$c: every local entry after the entry it followed" "$(cat "$WORK_DIR/$c/expected.md")" "$(cat "$WORK_DIR/$c/local.md")"

# Upstream has no version: the version is Dev-OS's own and stays.
c="own-version"; mkdir "$WORK_DIR/$c"
skill_md "$WORK_DIR/$c/base.md" '  author: Upstream' "$BODY"
skill_md "$WORK_DIR/$c/upstream.md" '  author: Upstream Inc.' "$BODY_UPSTREAM"
skill_md "$WORK_DIR/$c/local.md" \
    $'  version: "1.0.1"\n  last_synced: "2026-12-01"\n  author: Upstream\n  source: "https://github.com/o/r/tree/main/demo"' "$BODY"
merge "$c"
expect "$c: no conflict" 0 "${#CONFLICTS[@]}"
skill_md "$WORK_DIR/$c/expected.md" \
    $'  version: "1.0.1"\n  last_synced: "2026-12-01"\n  author: Upstream Inc.\n  source: "https://github.com/o/r/tree/main/demo"' "$BODY_UPSTREAM"
expect "$c: local version kept" "$(cat "$WORK_DIR/$c/expected.md")" "$(cat "$WORK_DIR/$c/local.md")"

# Upstream drops its version: the local copy keeps the one it had.
c="version-dropped"; mkdir "$WORK_DIR/$c"
skill_md "$WORK_DIR/$c/base.md" $'  author: Upstream\n  version: "2.0.0"' "$BODY"
skill_md "$WORK_DIR/$c/upstream.md" '  author: Upstream' "$BODY"
skill_md "$WORK_DIR/$c/local.md" $'  author: Upstream\n  version: "2.0.0"\n  last_synced: "2026-12-01"' "$BODY"
merge "$c"
skill_md "$WORK_DIR/$c/expected.md" $'  author: Upstream\n  version: "2.0.0"\n  last_synced: "2026-12-01"' "$BODY"
expect "$c: version put back" "$(cat "$WORK_DIR/$c/expected.md")" "$(cat "$WORK_DIR/$c/local.md")"

# Upstream starts to carry an entry Dev-OS already has: the local one wins.
c="same-key-upstream"; mkdir "$WORK_DIR/$c"
skill_md "$WORK_DIR/$c/base.md" '  author: Upstream' "$BODY"
skill_md "$WORK_DIR/$c/upstream.md" $'  author: Upstream\n  source: upstream-value' "$BODY"
skill_md "$WORK_DIR/$c/local.md" $'  author: Upstream\n  last_synced: "2026-12-01"\n  source: "https://github.com/o/r/tree/main/demo"' "$BODY"
merge "$c"
skill_md "$WORK_DIR/$c/expected.md" $'  author: Upstream\n  last_synced: "2026-12-01"\n  source: "https://github.com/o/r/tree/main/demo"' "$BODY"
expect "$c: one source entry, the local one" "$(cat "$WORK_DIR/$c/expected.md")" "$(cat "$WORK_DIR/$c/local.md")"

# Upstream drops the whole block: the local entries get a block of their own.
c="block-dropped"; mkdir "$WORK_DIR/$c"
skill_md "$WORK_DIR/$c/base.md" '  author: Upstream' "$BODY"
printf -- '---\nname: demo\ndescription: A demo skill.\n---\n\n%s\n' "$BODY" > "$WORK_DIR/$c/upstream.md"
skill_md "$WORK_DIR/$c/local.md" $'  author: Upstream\n  last_synced: "2026-12-01"' "$BODY"
merge "$c"
skill_md "$WORK_DIR/$c/expected.md" '  last_synced: "2026-12-01"' "$BODY"
expect "$c: block rebuilt" "$(cat "$WORK_DIR/$c/expected.md")" "$(cat "$WORK_DIR/$c/local.md")"

# A conflict in the body is still reported, and the frontmatter comes out whole.
c="body-conflict"; mkdir "$WORK_DIR/$c"
skill_md "$WORK_DIR/$c/base.md" $'  author: Upstream\n  version: "1.0.0"' "$BODY"
skill_md "$WORK_DIR/$c/upstream.md" $'  author: Upstream\n  version: "1.1.0"' "$BODY_UPSTREAM"
skill_md "$WORK_DIR/$c/local.md" $'  author: Upstream\n  version: "1.0.0"\n  last_synced: "2026-12-01"' \
    $'# Demo\n\nFirst paragraph.\n\nSecond paragraph, reworded locally.'
merge "$c"
expect "$c: one conflict" 1 "${#CONFLICTS[@]}"
expect "$c: no conflict marker in the frontmatter" 0 "$(sed -n '2,/^---$/p' "$WORK_DIR/$c/local.md" | grep -c '^<<<<<<< ')"
expect "$c: conflict marker in the body" 1 "$(grep -c '^<<<<<<< local' "$WORK_DIR/$c/local.md")"
expect "$c: upstream's version" "1.1.0" "$(get_metadata_value "$WORK_DIR/$c/local.md" version)"
expect "$c: last_synced kept" "2026-12-01" "$(get_metadata_value "$WORK_DIR/$c/local.md" last_synced)"

# -----------------------------------------------------------------------------
# set_metadata_value
# -----------------------------------------------------------------------------

# A conflict inside the block does not end it: the key is set on its side.
f="$WORK_DIR/set-conflict.md"
skill_md "$f" $'  author: Upstream\n<<<<<<< local\n  version: "3.3.0"\n  last_synced: "2026-12-05"\n=======\n  version: \'3.4.0\'\n>>>>>>> upstream' \
    'last_synced: "body text"'
set_metadata_value "$f" last_synced "2026-12-14"
expect "set through a conflict: returns 0" 0 $?
expect "set through a conflict: value written" '  last_synced: "2026-12-14"' "$(grep '^  last_synced' "$f")"
expect "set through a conflict: body untouched" 'last_synced: "body text"' "$(tail -n 1 "$f")"

f="$WORK_DIR/set-missing.md"
skill_md "$f" '  author: Upstream' 'last_synced: "body text"'
before="$(cat "$f")"
set_metadata_value "$f" last_synced "2026-12-14"
expect "set a missing key: returns 1" 1 $?
expect "set a missing key: file as it was" "$before" "$(cat "$f")"

# -----------------------------------------------------------------------------
# show_dependents
# -----------------------------------------------------------------------------

repo="$WORK_DIR/repo"
mkdir -p "$repo/skills/build/demo" "$repo/skills/build/other" "$repo/workflows"
echo "name: demo" > "$repo/skills/build/demo/SKILL.md"
echo "Run the demo skill first." > "$repo/skills/build/other/SKILL.md"
echo "// copies the prompt of demo" > "$repo/workflows/flow.js"
echo "demo 1.0.0 added" > "$repo/CHANGELOG.md"
echo "A demonstration." > "$repo/README.md"
git -C "$repo" init -q && git -C "$repo" add -A
BASE_DIR="$repo"
expect "dependents: outside the skill's folder, CHANGELOG.md and partial words left out" \
    $'    - skills/build/other/SKILL.md\n    - workflows/flow.js' \
    "$(show_dependents demo skills/build/demo | sed 1d)"

if [[ $failures -gt 0 ]]; then
    echo "$failures case(s) failed"
    exit 1
fi
