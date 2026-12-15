#!/bin/bash

# =============================================================================
# Dev-OS Sync Third-Party Skills Script
# Report upstream changes to third-party skills, show them, or merge them in
# =============================================================================
#
# A third-party skill is a skill under skills/ whose SKILL.md frontmatter has
# `metadata.last_synced` (see CONTEXT.md). Its `metadata.source` must be one of:
#
#   https://github.com/OWNER/REPO/tree/REF[/PATH]     the skill directory
#   https://gist.github.com/USER/ID#file-NAME         one file, becomes SKILL.md
#
# Unlike the import scripts, this one always works on the Dev-OS clone itself,
# whatever the current directory.
#
# Merge base: the last upstream commit (or gist revision) touching the skill
# up to 23:59:59 UTC on the `last_synced` day. With only a date this is a
# best guess: if upstream had several commits that day, or got one after the
# copy on the same day, the base may be off. Review the diff before applying.
#
# Default mode: print a status table, pick skills with upstream changes, and
# show the upstream diff (base → upstream now) for each, i.e. what --apply
# would bring in. --all picks every one of them and --only NAMES picks by
# name, both without the picker.
#
# --apply: three-way merge per file (ours = local, base, theirs = upstream now):
#
#   base  local      upstream  action
#   yes   yes        yes       git merge-file (conflict markers on conflict)
#                                  SKILL.md: the `metadata:` entries the base
#                                  lacks stay out of the merge, so they never
#                                  conflict with upstream's
#   no    -          yes       add (new upstream file; merge if also local)
#   yes   no         any       skip (removed locally on purpose)
#   yes   = base     no        delete
#   yes   changed    no        keep, reported as a conflict
#   no    yes        no        keep (local-only file)
#
# Moved upstream: when the source path is gone from the branch (the repo was
# reorganized), the skill is looked up by its folder name, `<name>/SKILL.md`,
# anywhere in the branch. One match is followed: the base still comes from
# the old path, upstream-now from the new one, and --apply rewrites
# `metadata.source` to the new path. No match or several is an error to fix
# by hand in `metadata.source`.
#
# Version: when the upstream SKILL.md has `metadata.version`, the local copy
# takes it; when it has none, the version is Dev-OS's own and --apply reminds
# you to bump it.
#
# Then `metadata.last_synced` is set to today (UTC), even when there are
# conflicts, including one inside the frontmatter. A skill with uncommitted
# changes is refused, so `git checkout -- <skill dir>` always undoes an apply.
# Nothing is committed.
#
# Last, --apply lists the tracked files outside the skill's folder that name
# the skill: check each against what upstream changed.
#
# The functions are tested by scripts/tests/sync-third-party-skills.test.sh,
# which sources this file; main runs only when the file is executed.
#
# Downloaded upstream files go to a fresh temp dir and are never executed.

set -e

# Get the directory where this script is located
SCRIPT_DIR="$( cd "$( dirname "${BASH_SOURCE[0]}" )" && pwd )"
BASE_DIR="$(dirname "$SCRIPT_DIR")"

# Source common functions
source "$SCRIPT_DIR/common-functions.sh"

# -----------------------------------------------------------------------------
# Default Values
# -----------------------------------------------------------------------------

VERBOSE="false"
SELECT_ALL="false"
APPLY="false"

SKILLS_DIR="$BASE_DIR/skills"
TODAY="$(date -u +%Y-%m-%d)"
WORK_DIR=""

GITHUB_SOURCE_RE='^https://github\.com/([^/]+)/([^/]+)/tree/([^/]+)(/(.+))?$'
GIST_SOURCE_RE='^https://gist\.github\.com/([^/]+)/([0-9a-f]+)#file-(.+)$'
DATE_RE='^[0-9]{4}-[0-9]{2}-[0-9]{2}$'

# Parallel arrays (bash 3.2: no associative arrays).
declare -a SKILL_NAMES
declare -a SKILL_DIRS
declare -a SKILL_SYNCED
declare -a SKILL_CHANGES
declare -a UP_KIND      # github | gist
declare -a UP_OWNER     # GitHub owner or gist user
declare -a UP_REPO      # GitHub repo or gist id
declare -a UP_REF       # GitHub branch (empty for gists)
declare -a UP_PATH      # path inside the repo, or the gist #file- anchor
declare -a UP_MOVED     # new path inside the repo when the skill moved upstream
declare -a UP_BASE      # upstream commit/revision at last_synced
declare -a UP_HEAD      # upstream commit/revision now
declare -a UP_PENDING   # number of upstream changes after the base
declare -a UP_LATEST    # date of the newest upstream change
declare -a UP_ERROR     # "true" when the upstream could not be resolved
declare -a STALE_SKILLS
declare -a SELECTED_SKILLS
declare -a CONFLICTS

# -----------------------------------------------------------------------------
# Frontmatter
# -----------------------------------------------------------------------------

# Print the value of `metadata.<key>` from a SKILL.md frontmatter (empty if
# absent). Quotes are stripped; on unquoted values a trailing `# comment` is.
get_metadata_value() {
    local file=$1 key=$2
    awk -v key="$key" '
        NR == 1 { if ($0 != "---") exit; next }
        $0 == "---" { exit }
        /^metadata:[[:space:]]*$/ { inmeta = 1; next }
        inmeta && /^[^[:space:]]/ { inmeta = 0 }
        inmeta {
            line = $0
            sub(/^[[:space:]]+/, "", line)
            if (index(line, key ":") != 1) next
            v = substr(line, length(key) + 2)
            sub(/^[[:space:]]+/, "", v)
            if (v ~ /^"/ && match(v, /^"[^"]*"/)) v = substr(v, 2, RLENGTH - 2)
            else if (v ~ /^'\''/ && match(v, /^'\''[^'\'']*'\''/)) v = substr(v, 2, RLENGTH - 2)
            else { sub(/[[:space:]]+#.*$/, "", v); sub(/[[:space:]]+$/, "", v) }
            print v
            exit
        }
    ' "$file"
}

# Set `metadata.<key>` (an existing key) in a SKILL.md frontmatter to the
# quoted value, keeping indentation. Conflict markers left by a merge do not
# end the metadata block, so the key is set on each side that has it.
# Returns 1, leaving the file as it was, when the key is not there.
set_metadata_value() {
    local file=$1 key=$2 value=$3
    local tmp
    tmp="$(mktemp)"
    if ! awk -v key="$key" -v value="$value" '
        NR == 1 && $0 == "---" { fm = 1; print; next }
        fm && $0 == "---" { fm = 0 }
        fm && /^metadata:[[:space:]]*$/ { inmeta = 1; print; next }
        fm && inmeta && /^(<<<<<<< |=======$|>>>>>>> )/ { print; next }
        fm && inmeta && /^[^[:space:]]/ { inmeta = 0 }
        fm && inmeta && match($0, /^[[:space:]]+/) && index(substr($0, RLENGTH + 1), key ":") == 1 {
            print substr($0, 1, RLENGTH) key ": \"" value "\""
            found = 1
            next
        }
        { print }
        END { exit found ? 0 : 1 }
    ' "$file" > "$tmp"; then
        rm -f "$tmp"
        return 1
    fi
    cat "$tmp" > "$file"
    rm -f "$tmp"
}

# -----------------------------------------------------------------------------
# Skill Discovery
# -----------------------------------------------------------------------------

load_skills() {
    local file dir name synced src
    while IFS= read -r file; do
        # Markers left by a previous --apply hide frontmatter keys.
        if grep -q '^<<<<<<< local' "$file"; then
            print_error "${file#"$BASE_DIR"/}: unresolved merge conflict; resolve it first"
            exit 1
        fi
        synced="$(get_metadata_value "$file" last_synced)"
        [[ -z "$synced" ]] && continue

        dir="$(dirname "$file")"
        name="$(basename "$dir")"
        src="$(get_metadata_value "$file" source)"

        if [[ ! "$synced" =~ $DATE_RE ]]; then
            print_error "$name: metadata.last_synced \"$synced\" is not YYYY-MM-DD"
            exit 1
        fi

        if [[ "$src" =~ $GITHUB_SOURCE_RE ]]; then
            UP_KIND+=("github")
            UP_OWNER+=("${BASH_REMATCH[1]}")
            UP_REPO+=("${BASH_REMATCH[2]}")
            UP_REF+=("${BASH_REMATCH[3]}")
            UP_PATH+=("${BASH_REMATCH[5]%/}")
        elif [[ "$src" =~ $GIST_SOURCE_RE ]]; then
            UP_KIND+=("gist")
            UP_OWNER+=("${BASH_REMATCH[1]}")
            UP_REPO+=("${BASH_REMATCH[2]}")
            UP_REF+=("")
            UP_PATH+=("${BASH_REMATCH[3]}")
        else
            print_error "$name: unsupported metadata.source \"$src\""
            echo "    Expected https://github.com/OWNER/REPO/tree/REF[/PATH]"
            echo "    or https://gist.github.com/USER/ID#file-NAME"
            exit 1
        fi

        SKILL_NAMES+=("$name")
        SKILL_DIRS+=("$dir")
        SKILL_SYNCED+=("$synced")
        SKILL_CHANGES+=("$(get_metadata_value "$file" local_changes)")
    done < <(find "$SKILLS_DIR" -name SKILL.md | sort)

    print_verbose "Found ${#SKILL_NAMES[@]} third-party skills"
    if [[ ${#SKILL_NAMES[@]} -eq 0 ]]; then
        print_error "No third-party skills (metadata.last_synced) found under $SKILLS_DIR"
        exit 1
    fi
}

# -----------------------------------------------------------------------------
# Upstream Status
# -----------------------------------------------------------------------------

# Sets MOVED to the directory of the only `<basename of the source path>/SKILL.md`
# on the branch of skill $1. Returns 1 when there is none or more than one.
find_moved_path() {
    local i=$1
    local name="${SKILL_NAMES[$i]}"
    local old="${UP_PATH[$i]}"
    local paths
    paths="$(gh api "repos/${UP_OWNER[$i]}/${UP_REPO[$i]}/git/trees/${UP_REF[$i]}?recursive=1" \
        --jq '(if .truncated then "TRUNCATED" else empty end),
              (.tree[] | select(.type == "blob") | .path)')" || return 1
    if [[ "$paths" == TRUNCATED* ]]; then
        print_error "$name: upstream path $old is gone and the repo is too large to search; fix metadata.source"
        return 1
    fi

    local hits count
    hits="$(printf '%s\n' "$paths" | awk -v s="/${old##*/}/SKILL.md" '
        { p = "/" $0; n = length(p) - length(s) + 1
          if (n >= 1 && substr(p, n) == s) print substr($0, 1, length($0) - 9) }')"
    count=0
    [[ -n "$hits" ]] && count="$(printf '%s\n' "$hits" | wc -l | tr -d ' ')"
    if [[ "$count" -ne 1 ]]; then
        print_error "$name: upstream path $old is gone from ${UP_REF[$i]} and $count folder(s) named ${old##*/} have a SKILL.md; fix metadata.source"
        [[ -n "$hits" ]] && printf '%s\n' "$hits" | sed 's/^/    - /'
        return 1
    fi
    MOVED="$hits"
}

# Sets BASE, HEAD, PENDING, LATEST and MOVED for skill $1. Returns 1 on API
# errors, or when the skill moved upstream and the new path is not clear.
resolve_github() {
    local i=$1
    local boundary="${SKILL_SYNCED[$i]}T23:59:59Z"
    local args=(-X GET "repos/${UP_OWNER[$i]}/${UP_REPO[$i]}/commits" -f "sha=${UP_REF[$i]}")
    [[ -n "${UP_PATH[$i]}" ]] && args+=(-f "path=${UP_PATH[$i]}")

    HEAD="$(gh api "${args[@]}" -f per_page=1 --jq '.[0].sha // empty')" || return 1
    BASE="$(gh api "${args[@]}" -f per_page=1 -f "until=$boundary" --jq '.[0].sha // empty')" || return 1

    local dates
    dates="$(gh api "${args[@]}" -f per_page=100 -f "since=$boundary" --paginate \
        --jq '.[].commit.committer.date')" || return 1

    # The newest commit on the path can be the one that moved it away.
    local repo="repos/${UP_OWNER[$i]}/${UP_REPO[$i]}"
    if [[ -n "$HEAD" && "$HEAD" != "$BASE" && -n "${UP_PATH[$i]}" ]] \
        && ! gh api "$repo/git/trees/${UP_REF[$i]}:${UP_PATH[$i]}" --silent 2>/dev/null; then
        find_moved_path "$i" || return 1
        args=(-X GET "$repo/commits" -f "sha=${UP_REF[$i]}" -f "path=$MOVED")
        HEAD="$(gh api "${args[@]}" -f per_page=1 --jq '.[0].sha // empty')" || return 1
        local moved_dates
        moved_dates="$(gh api "${args[@]}" -f per_page=100 -f "since=$boundary" --paginate \
            --jq '.[].commit.committer.date')" || return 1
        dates="$(printf '%s\n%s\n' "$dates" "$moved_dates" | sed '/^$/d' | sort -ru)"
    fi
    PENDING=0
    LATEST=""
    if [[ -n "$dates" ]]; then
        PENDING="$(printf '%s\n' "$dates" | wc -l | tr -d ' ')"
        LATEST="$(printf '%s\n' "$dates" | head -n 1)"
    fi
}

resolve_gist() {
    local i=$1
    local boundary="${SKILL_SYNCED[$i]}T23:59:59Z"
    local history
    history="$(gh api "gists/${UP_REPO[$i]}" \
        --jq '.history[] | [.version, .committed_at] | @tsv')" || return 1

    # History is newest first; ISO-8601 UTC timestamps compare as strings.
    HEAD="" BASE="" PENDING=0 LATEST=""
    local version at
    while IFS=$'\t' read -r version at; do
        [[ -z "$version" ]] && continue
        if [[ -z "$HEAD" ]]; then HEAD="$version"; LATEST="$at"; fi
        if [[ "$at" > "$boundary" ]]; then
            PENDING=$((PENDING + 1))
        elif [[ -z "$BASE" ]]; then
            BASE="$version"
        fi
    done <<< "$history"
    [[ "$PENDING" -eq 0 ]] && LATEST=""
    return 0
}

resolve_upstream() {
    local i=$1
    local name="${SKILL_NAMES[$i]}"
    HEAD="" BASE="" PENDING=0 LATEST="" MOVED=""

    print_verbose "$name: resolving ${UP_KIND[$i]} upstream"
    if ! "resolve_${UP_KIND[$i]}" "$i"; then
        print_error "$name: could not query the upstream"
        return 1
    fi
    if [[ -z "$HEAD" ]]; then
        print_error "$name: upstream path not found"
        return 1
    fi
    if [[ -z "$BASE" ]]; then
        print_error "$name: no upstream change on or before last_synced ${SKILL_SYNCED[$i]}"
        return 1
    fi
}

check_upstreams() {
    local n=${#SKILL_NAMES[@]}
    local i
    for ((i=0; i<n; i++)); do
        if resolve_upstream "$i"; then
            UP_ERROR[$i]="false"
        else
            UP_ERROR[$i]="true"
        fi
        UP_BASE[$i]="$BASE"
        UP_HEAD[$i]="$HEAD"
        UP_MOVED[$i]="$MOVED"
        UP_PENDING[$i]="$PENDING"
        UP_LATEST[$i]="${LATEST%%T*}"
        if [[ "${UP_ERROR[$i]}" == "false" && "$BASE" != "$HEAD" ]]; then
            STALE_SKILLS+=("$i")
        fi
    done
}

print_status_table() {
    local n=${#SKILL_NAMES[@]}
    local i status
    printf "  %-24s %-12s %s\n" "Skill" "Last synced" "Upstream"
    for ((i=0; i<n; i++)); do
        if [[ "${UP_ERROR[$i]}" == "true" ]]; then
            status="error"
        elif [[ "${UP_BASE[$i]}" == "${UP_HEAD[$i]}" ]]; then
            status="up to date"
        else
            status="${UP_PENDING[$i]} change(s), latest ${UP_LATEST[$i]}"
            [[ -n "${UP_MOVED[$i]}" ]] && status="$status, moved to ${UP_MOVED[$i]}"
        fi
        printf "  %-24s %-12s %s\n" "${SKILL_NAMES[$i]}" "${SKILL_SYNCED[$i]}" "$status"
    done
}

# -----------------------------------------------------------------------------
# Upstream Snapshots
# -----------------------------------------------------------------------------

# Write the upstream skill files of skill $1 at commit/revision $2 into $3,
# read from path $4 (default: the source path).
fetch_github() {
    local i=$1 sha=$2 dest=$3
    local path="${4:-${UP_PATH[$i]}}"
    local repo="repos/${UP_OWNER[$i]}/${UP_REPO[$i]}"
    local treeish="$sha"
    [[ -n "$path" ]] && treeish="$sha:$path"

    local entries
    entries="$(gh api "$repo/git/trees/$treeish?recursive=1" \
        --jq '(if .truncated then "TRUNCATED\t" else empty end),
              (.tree[] | select(.type == "blob") | [.sha, .mode, .path] | @tsv)')" || return 1

    local blob mode path
    while IFS=$'\t' read -r blob mode path; do
        [[ -z "$blob" ]] && continue
        if [[ "$blob" == "TRUNCATED" ]]; then
            print_error "${SKILL_NAMES[$i]}: upstream tree listing is truncated"
            return 1
        fi
        case "/$path/" in
            */../*) print_error "${SKILL_NAMES[$i]}: unsafe upstream path $path"; return 1 ;;
        esac
        mkdir -p "$dest/$(dirname "$path")"
        gh api "$repo/git/blobs/$blob" -H "Accept: application/vnd.github.raw" \
            > "$dest/$path" || return 1
        if [[ "$mode" == "100755" ]]; then chmod +x "$dest/$path"; fi
    done <<< "$entries"
}

fetch_gist() {
    local i=$1 version=$2 dest=$3
    local files
    files="$(gh api "gists/${UP_REPO[$i]}/$version" \
        --jq '.files | to_entries[] | [.key, (.value.content | @base64)] | @tsv')" || return 1

    # GitHub's #file- anchor: the file name lowercased, non-alphanumerics → "-".
    local fname content anchor
    while IFS=$'\t' read -r fname content; do
        anchor="$(printf '%s' "$fname" | tr '[:upper:]' '[:lower:]' | sed 's/[^a-z0-9]/-/g')"
        if [[ "$anchor" == "${UP_PATH[$i]}" ]]; then
            mkdir -p "$dest"
            printf '%s' "$content" | base64 --decode > "$dest/SKILL.md"
            return 0
        fi
    done <<< "$files"
    print_error "${SKILL_NAMES[$i]}: gist revision ${version:0:7} has no file matching #file-${UP_PATH[$i]}"
    return 1
}

# Fetch base and upstream-now snapshots of skill $1 into $WORK_DIR/<name>/.
fetch_snapshots() {
    local i=$1
    local tmp="$WORK_DIR/${SKILL_NAMES[$i]}"
    mkdir -p "$tmp/base" "$tmp/upstream"
    print_verbose "${SKILL_NAMES[$i]}: fetching ${UP_BASE[$i]:0:7} and ${UP_HEAD[$i]:0:7}"
    "fetch_${UP_KIND[$i]}" "$i" "${UP_BASE[$i]}" "$tmp/base" || return 1
    "fetch_${UP_KIND[$i]}" "$i" "${UP_HEAD[$i]}" "$tmp/upstream" "${UP_MOVED[$i]}" || return 1
}

# -----------------------------------------------------------------------------
# Diff (default mode)
# -----------------------------------------------------------------------------

show_diff() {
    local i=$1
    local name="${SKILL_NAMES[$i]}"
    print_section "$name: upstream ${UP_BASE[$i]:0:7} → ${UP_HEAD[$i]:0:7} (${UP_PENDING[$i]} change(s) since ${SKILL_SYNCED[$i]})"
    fetch_snapshots "$i" || return 1
    (cd "$WORK_DIR/$name" && git diff --no-index --stat --summary -p -- base upstream) || true
}

# -----------------------------------------------------------------------------
# Apply (three-way merge)
# -----------------------------------------------------------------------------

# Merge $3 (upstream) into $1 (local) with base $2; records conflicts.
merge_file() {
    local local_file=$1 base_file=$2 upstream_file=$3 label=$4
    local rc=0
    git merge-file -L local -L base -L upstream "$local_file" "$base_file" "$upstream_file" || rc=$?
    if [[ $rc -eq 0 ]]; then
        echo "    merged    $label"
    elif [[ $rc -gt 0 ]]; then
        echo "    CONFLICT  $label"
        CONFLICTS+=("$label")
    else
        print_error "git merge-file failed on $label"
        return 1
    fi
}

# -----------------------------------------------------------------------------
# SKILL.md merge
# -----------------------------------------------------------------------------
#
# Dev-OS adds keys to the `metadata:` block of a third-party SKILL.md:
# last_synced, local_changes, source, and version when upstream has none. They
# sit next to upstream's own keys, so a plain merge-file conflicts whenever
# upstream changes a neighbouring line, such as its version. The entries the
# base does not have are therefore taken out before the merge and put back
# after it, each after the entry it followed.

# Print $1 (the local SKILL.md) without the entries of its `metadata:` block
# whose key the block of $2 (the base) lacks. Those go to $3, one line each, as
# FLAG<TAB>ANCHOR<TAB>LINE: ANCHOR is the key of the entry the line followed
# (empty at the top of the block); FLAG is L for a local entry, U for the local
# version line and + for a continuation line of the entry above. When the base
# has a `version`, the local version line is replaced by the base's: the local
# copy follows upstream's version, so upstream's change to it must merge clean.
strip_local_metadata() {
    local local_file=$1 base_file=$2 kept=$3
    awk -v kept="$kept" '
        function entry_key(s,    c) { c = index(s, ":"); return c > 1 ? substr(s, 1, c - 1) : "" }
        BEGIN { printf "" > kept }
        FNR == 1 {
            isbase = (FILENAME == ARGV[1])
            fm = ($0 == "---"); inmeta = 0; indent = 0; anchor = ""; mine = 0; swap = 0
            if (fm) { if (!isbase) print; next }
        }
        fm && $0 == "---" { fm = 0; inmeta = 0 }
        fm && /^metadata:[[:space:]]*$/ { inmeta = 1; if (!isbase) print; next }
        fm && inmeta && /^[^[:space:]]/ { inmeta = 0 }
        fm && inmeta && match($0, /^[[:space:]]+/) && RLENGTH < length($0) {
            if (!indent) indent = RLENGTH
            top = (RLENGTH == indent)
            if (top) key = entry_key(substr($0, RLENGTH + 1))
            if (isbase) {
                if (top && key != "") { shared[key] = 1; if (key == "version") version_line = $0 }
                next
            }
            if (top) {
                mine = (key != "" && !(key in shared))
                swap = (key == "version" && version_line != "")
                if (mine) { print "L\t" anchor "\t" $0 > kept; next }
                if (swap) { print "U\t" anchor "\t" $0 > kept; print version_line; anchor = key; next }
                if (key != "") anchor = key
            } else if (mine || swap) {
                print "+\t\t" $0 > kept
                next
            }
        }
        !isbase { print }
    ' "$base_file" "$local_file"
}

# Print $1 (a merged SKILL.md) with the entries of $2 (written by
# strip_local_metadata) back in its `metadata:` block: each after its anchor,
# or at the end of the block when the merge removed the anchor. An L entry
# replaces an entry of the same key that came from upstream; a U entry goes
# back only when the merge left no entry of that key. Without a `metadata:`
# block, one is added at the end of the frontmatter. Returns 1, printing $1 as
# it is, when there are entries to put back and $1 has no frontmatter.
restore_local_metadata() {
    local merged=$1 kept=$2
    awk '
        function entry_key(s,    c) { c = index(s, ":"); return c > 1 ? substr(s, 1, c - 1) : "" }
        function is_marker(s) { return s ~ /^(<<<<<<< |=======$|>>>>>>> )/ }
        function flush(a,    i) {
            for (i = 1; i <= n; i++) {
                if (done[i] || (a != "*" && anc[i] != a)) continue
                if (use[i]) print raw[i]
                done[i] = 1
            }
        }
        FILENAME == ARGV[1] {
            t = index($0, "\t"); flag = substr($0, 1, t - 1); rest = substr($0, t + 1)
            t = index(rest, "\t"); line = substr(rest, t + 1)
            if (flag == "+") { raw[n] = raw[n] "\n" line; next }
            n++; flg[n] = flag; anc[n] = substr(rest, 1, t - 1); raw[n] = line
            match(line, /^[[:space:]]+/); k[n] = entry_key(substr(line, RLENGTH + 1))
            if (flag == "L") lkey[k[n]] = 1
            next
        }
        { L[++N] = $0 }
        END {
            fmend = 0; ms = 0
            if (L[1] == "---") {
                for (j = 2; j <= N; j++) {
                    if (L[j] == "---") { fmend = j; break }
                    if (!ms && L[j] ~ /^metadata:[[:space:]]*$/) ms = j
                }
            }
            if (!fmend) {
                for (j = 1; j <= N; j++) print L[j]
                exit (n ? 1 : 0)
            }
            if (!ms) {
                for (j = 1; j < fmend; j++) print L[j]
                if (n) { print "metadata:"; for (i = 1; i <= n; i++) print raw[i] }
                for (j = fmend; j <= N; j++) print L[j]
                exit 0
            }

            # The block: from the line after `metadata:` to its last entry.
            me = ms; indent = 0
            for (j = ms + 1; j < fmend; j++) {
                if (is_marker(L[j])) { if (L[j] ~ /^>>>>>>> / && me == j - 1) me = j; continue }
                if (L[j] ~ /^[^[:space:]]/) break
                if (match(L[j], /^[[:space:]]+/) && RLENGTH < length(L[j])) {
                    if (!indent) indent = RLENGTH
                    me = j
                    if (RLENGTH == indent) { key = entry_key(substr(L[j], RLENGTH + 1)); if (key != "") present[key] = 1 }
                }
            }
            for (i = 1; i <= n; i++) use[i] = (flg[i] == "L" || !(k[i] in present))

            for (j = 1; j <= ms; j++) print L[j]
            flush("")
            cur = ""; skip = 0
            for (j = ms + 1; j <= me; j++) {
                if (is_marker(L[j])) { print L[j]; continue }
                if (match(L[j], /^[[:space:]]+/) && RLENGTH == indent && RLENGTH < length(L[j])) {
                    key = entry_key(substr(L[j], RLENGTH + 1))
                    if (cur != "") flush(cur)
                    skip = (key in lkey)
                    cur = skip ? "" : key
                }
                if (!skip) print L[j]
            }
            if (cur != "") flush(cur)
            flush("*")
            for (j = me + 1; j <= N; j++) print L[j]
        }
    ' "$kept" "$merged"
}

# merge_file for a SKILL.md: the local `metadata:` entries stay out of the merge.
merge_skill_md() {
    local local_file=$1 base_file=$2 upstream_file=$3 label=$4
    local stripped="$WORK_DIR/skill-md.stripped" kept="$WORK_DIR/skill-md.kept"
    strip_local_metadata "$local_file" "$base_file" "$kept" > "$stripped"
    merge_file "$stripped" "$base_file" "$upstream_file" "$label" || return 1
    if restore_local_metadata "$stripped" "$kept" > "$WORK_DIR/skill-md.merged"; then
        cat "$WORK_DIR/skill-md.merged" > "$local_file"
    else
        cat "$stripped" > "$local_file"
        print_error "$label: the merge left no frontmatter; put the local metadata entries back by hand"
        return 1
    fi
}

# List the tracked files outside the skill's folder that name the skill: the
# workflows, skills and docs that may copy or describe what upstream changed.
# CHANGELOG.md is left out, it only records the past.
show_dependents() {
    local name=$1 rel=$2
    local files
    files="$(git -C "$BASE_DIR" grep -l -F -w -e "$name" -- . \
        ":(exclude,literal)$rel" ':(exclude)CHANGELOG.md' 2>/dev/null || true)"
    [[ -z "$files" ]] && return 0
    print_status "  Files that name $name; check each against what upstream changed:"
    printf '%s\n' "$files" | sed 's/^/    - /'
}

apply_one() {
    local i=$1
    local name="${SKILL_NAMES[$i]}"
    local dir="${SKILL_DIRS[$i]}"
    local rel="${dir#"$BASE_DIR"/}"

    print_section "$name: merging upstream ${UP_BASE[$i]:0:7} → ${UP_HEAD[$i]:0:7}"

    if [[ -n "$(git -C "$BASE_DIR" status --porcelain -- "$rel")" ]]; then
        print_error "$name: $rel has uncommitted changes; commit or stash them first"
        return 1
    fi

    fetch_snapshots "$i" || return 1
    local base="$WORK_DIR/$name/base"
    local upstream="$WORK_DIR/$name/upstream"

    local f in_base in_local in_upstream
    while IFS= read -r f; do
        [[ -z "$f" ]] && continue
        in_base="false"; in_local="false"; in_upstream="false"
        [[ -f "$base/$f" ]] && in_base="true"
        [[ -f "$dir/$f" ]] && in_local="true"
        [[ -f "$upstream/$f" ]] && in_upstream="true"

        if [[ "$in_base" == "true" && "$in_local" == "false" ]]; then
            print_verbose "$f: removed locally, not restored"
        elif [[ "$in_upstream" == "true" && "$in_local" == "false" ]]; then
            mkdir -p "$(dirname "$dir/$f")"
            cp "$upstream/$f" "$dir/$f"
            echo "    added     $rel/$f"
        elif [[ "$in_upstream" == "true" ]]; then
            if cmp -s "$dir/$f" "$upstream/$f"; then
                continue
            elif [[ "$in_base" == "true" ]]; then
                cmp -s "$base/$f" "$upstream/$f" && continue
                if [[ "$f" == "SKILL.md" ]]; then
                    merge_skill_md "$dir/$f" "$base/$f" "$upstream/$f" "$rel/$f" || return 1
                else
                    merge_file "$dir/$f" "$base/$f" "$upstream/$f" "$rel/$f" || return 1
                fi
            else
                merge_file "$dir/$f" /dev/null "$upstream/$f" "$rel/$f" || return 1
            fi
        elif [[ "$in_base" == "true" ]]; then
            # Deleted upstream.
            if cmp -s "$dir/$f" "$base/$f"; then
                rm "$dir/$f"
                echo "    deleted   $rel/$f"
            else
                echo "    CONFLICT  $rel/$f (deleted upstream, changed locally; kept)"
                CONFLICTS+=("$rel/$f")
            fi
        fi
        # Local-only files are kept as they are.
    done < <( { (cd "$base" && find . -type f); (cd "$upstream" && find . -type f);
                (cd "$dir" && find . -type f); } | sed 's|^\./||' | sort -u )

    find "$dir" -mindepth 1 -type d -empty -delete
    local unset_keys=0
    if set_metadata_value "$dir/SKILL.md" last_synced "$TODAY"; then
        print_success "$name: last_synced set to $TODAY"
    else
        print_error "$name: metadata.last_synced not found in $rel/SKILL.md; set it to \"$TODAY\" by hand"
        unset_keys=1
    fi
    if [[ -n "${UP_MOVED[$i]}" ]]; then
        local src="https://github.com/${UP_OWNER[$i]}/${UP_REPO[$i]}/tree/${UP_REF[$i]}/${UP_MOVED[$i]}"
        if set_metadata_value "$dir/SKILL.md" source "$src"; then
            print_success "$name: moved upstream, source set to $src"
        else
            print_error "$name: metadata.source not found in $rel/SKILL.md; set it to \"$src\" by hand"
            unset_keys=1
        fi
    fi

    local up_version
    up_version="$(get_metadata_value "$upstream/SKILL.md" version)"
    if [[ -z "$up_version" ]]; then
        print_status "  Upstream has no version: bump metadata.version of the local copy"
    elif set_metadata_value "$dir/SKILL.md" version "$up_version"; then
        print_success "$name: version set to upstream's $up_version"
    else
        print_error "$name: metadata.version not found in $rel/SKILL.md; set it to upstream's \"$up_version\" by hand"
        unset_keys=1
    fi

    local changes="${SKILL_CHANGES[$i]}"
    if [[ -n "$changes" && "$changes" != "None." ]]; then
        print_status "  Local changes to keep: $changes"
    fi
    show_dependents "$name" "$rel"
    [[ $unset_keys -eq 0 ]]
}

# -----------------------------------------------------------------------------
# Help Function
# -----------------------------------------------------------------------------

show_help() {
    cat << HELP
Usage: $0 [OPTIONS]

Check third-party skills (metadata.last_synced in SKILL.md) against their
upstream (metadata.source). Without --apply, pick skills with upstream
changes and show the upstream diff since last_synced. With --apply, merge
those changes into the local copy (three-way merge) and set last_synced to
today. Always works on the Dev-OS clone, whatever the current directory.

Options:
    --apply            Merge upstream changes into the selected skills
    --all              Select every skill with upstream changes (skip the picker)
    --only NAMES       Select only these names, comma-separated, among the skills
                       with upstream changes (no picker)
    --verbose          Show detailed progress
    -h, --help         Show this help message

Examples:
    $0
    $0 --all
    $0 --apply
    $0 --apply --only tlc-spec-lean,unslop

HELP
    exit 0
}

# -----------------------------------------------------------------------------
# Parse Command Line Arguments
# -----------------------------------------------------------------------------

parse_arguments() {
    while [[ $# -gt 0 ]]; do
        case $1 in
            --apply)
                APPLY="true"
                shift
                ;;
            --all)
                SELECT_ALL="true"
                shift
                ;;
            --only)
                if [[ $# -lt 2 || -z "$2" ]]; then
                    print_error "--only needs a comma-separated list of names."
                    exit 1
                fi
                PICKER_ONLY="$2"
                shift 2
                ;;
            --verbose)
                VERBOSE="true"
                shift
                ;;
            -h|--help)
                show_help
                ;;
            *)
                print_error "Unknown option: $1"
                show_help
                ;;
        esac
    done
}

# -----------------------------------------------------------------------------
# Validation
# -----------------------------------------------------------------------------

validate_environment() {
    if ! command -v gh >/dev/null 2>&1; then
        print_error "'gh' (GitHub CLI) was not found on PATH."
        exit 1
    fi
    if ! gh auth status >/dev/null 2>&1; then
        print_error "'gh' is not authenticated; run: gh auth login"
        exit 1
    fi
}

# -----------------------------------------------------------------------------
# Selection
# -----------------------------------------------------------------------------

select_skills() {
    if [[ "$SELECT_ALL" == "true" ]]; then
        SELECTED_SKILLS=("${STALE_SKILLS[@]}")
        print_verbose "Selected all ${#SELECTED_SKILLS[@]} skills with upstream changes"
        return
    fi

    # Interactive keyboard picker (shared, in common-functions.sh).
    PICKER_NAMES=()
    PICKER_DESCS=()
    local i
    for i in "${STALE_SKILLS[@]}"; do
        PICKER_NAMES+=("${SKILL_NAMES[$i]}")
        PICKER_DESCS+=("${UP_PENDING[$i]} upstream change(s) since ${SKILL_SYNCED[$i]}")
    done
    PICKER_NOUN="skills"
    select_items

    SELECTED_SKILLS=()
    local p
    for p in "${PICKER_SELECTED[@]}"; do
        SELECTED_SKILLS+=("${STALE_SKILLS[$p]}")
    done
    print_verbose "Selected ${#SELECTED_SKILLS[@]} skills"
}

# -----------------------------------------------------------------------------
# Main Execution
# -----------------------------------------------------------------------------

main() {
    print_section "Dev-OS Sync Third-Party Skills"

    parse_arguments "$@"
    validate_environment
    load_skills

    print_status "Checking upstream for ${#SKILL_NAMES[@]} third-party skills..."
    echo ""
    check_upstreams
    echo ""
    print_status_table
    echo ""

    local failed=0
    local i
    for i in "${UP_ERROR[@]}"; do
        [[ "$i" == "true" ]] && failed=$((failed + 1))
    done

    if [[ ${#STALE_SKILLS[@]} -eq 0 ]]; then
        print_success "No upstream changes to sync"
        [[ $failed -gt 0 ]] && exit 1
        exit 0
    fi

    select_skills

    # Set after the picker, which installs and clears its own EXIT trap.
    WORK_DIR="$(mktemp -d)"
    trap 'rm -rf "$WORK_DIR"' EXIT

    for i in "${SELECTED_SKILLS[@]}"; do
        if [[ "$APPLY" == "true" ]]; then
            apply_one "$i" || failed=$((failed + 1))
        else
            show_diff "$i" || failed=$((failed + 1))
        fi
    done

    echo ""
    if [[ "$APPLY" == "true" ]]; then
        if [[ ${#CONFLICTS[@]} -gt 0 ]]; then
            print_warning "${#CONFLICTS[@]} conflict(s) to resolve by hand:"
            local c
            for c in "${CONFLICTS[@]}"; do
                echo "    - $c"
            done
        fi
        print_status "Review with: git -C $BASE_DIR diff; undo a skill with: git -C $BASE_DIR checkout -- <skill dir>"
    fi
    if [[ $failed -gt 0 ]]; then
        print_error "$failed skill(s) failed"
    fi
    if [[ $failed -gt 0 || ${#CONFLICTS[@]} -gt 0 ]]; then
        exit 1
    fi
}

# Run main only when executed: the test sources this file for its functions.
if [[ "${BASH_SOURCE[0]}" == "$0" ]]; then
    main "$@"
fi
