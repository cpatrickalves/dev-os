#!/bin/bash

# =============================================================================
# Dev-OS Common Functions
# Shared utilities for Dev-OS scripts
# =============================================================================

# Colors for output
RED='\033[38;2;255;32;86m'
GREEN='\033[38;2;0;234;179m'
YELLOW='\033[38;2;255;185;0m'
BLUE='\033[38;2;0;208;255m'
PURPLE='\033[38;2;142;81;255m'
NC='\033[0m' # No Color

# -----------------------------------------------------------------------------
# Output Functions
# -----------------------------------------------------------------------------

# Print colored output
print_color() {
    local color=$1
    shift
    echo -e "${color}$@${NC}"
}

# Print section header
print_section() {
    echo ""
    print_color "$BLUE" "=== $1 ==="
    echo ""
}

# Print status message
print_status() {
    print_color "$BLUE" "$1"
}

# Print success message
print_success() {
    print_color "$GREEN" "✓ $1"
}

# Print warning message
print_warning() {
    print_color "$YELLOW" "⚠️  $1"
}

# Print error message
print_error() {
    print_color "$RED" "✗ $1"
}

# Print verbose message (only in verbose mode)
print_verbose() {
    if [[ "$VERBOSE" == "true" ]]; then
        echo "[VERBOSE] $1" >&2
    fi
}

# -----------------------------------------------------------------------------
# YAML Parsing (Simple)
# -----------------------------------------------------------------------------

# Get a simple value from YAML (key: value format)
get_yaml_value() {
    local file=$1
    local key=$2
    local default=$3

    if [[ ! -f "$file" ]]; then
        echo "$default"
        return
    fi

    local value=$(grep "^${key}:" "$file" | sed "s/^${key}:[[:space:]]*//" | sed 's/[[:space:]]*$//')

    if [[ -n "$value" ]]; then
        echo "$value"
    else
        echo "$default"
    fi
}

# -----------------------------------------------------------------------------
# External Catalog Loading (external-plugins.yaml / external-skills.yaml)
# -----------------------------------------------------------------------------
#
# Reads a restricted YAML subset, so no yq dependency:
#
#   <list_key>:
#     - key: value
#       key: "quoted value"   # comments allowed
#
# One top-level list of flat maps, one `key: value` per line, scalar values
# only (no nesting, flow style or block scalars). Unknown keys, missing
# required keys, duplicate keys and duplicate `name` values are errors,
# reported with file and line number.
#
# Usage : load_catalog <file> <list_key> <keys> <required>
#           keys / required are comma-separated; keys sets the field order.
# Output: one record per line on stdout, fields joined by CATALOG_SEP
#         (\x1f: not whitespace, so empty fields survive `read`).
# Returns non-zero (errors on stderr) when the file is invalid.

CATALOG_SEP=$'\x1f'

load_catalog() {
    local file=$1 list_key=$2 keys=$3 required=$4

    if [[ ! -f "$file" ]]; then
        print_error "Catalog not found: $file" >&2
        return 1
    fi

    awk -v list_key="$list_key" -v keys="$keys" -v required="$required" \
        -v sep="$CATALOG_SEP" -v file="$file" '
        function fail(msg) {
            printf "Error: %s:%d: %s\n", file, NR, msg > "/dev/stderr"
            failed = 1
            exit 1
        }
        function unquote(v) {
            if (v ~ /^".*"$/ || v ~ /^\047.*\047$/) return substr(v, 2, length(v) - 2)
            sub(/[ \t]+#.*$/, "", v)
            return v
        }
        function flush(   i, k, out) {
            if (!in_record) return
            for (i = 1; i <= n_req; i++) {
                if (!(req[i] in rec)) {
                    printf "Error: %s:%d: entry missing required key \"%s\"\n", \
                        file, rec_line, req[i] > "/dev/stderr"
                    failed = 1
                    exit 1
                }
            }
            if (rec["name"] in seen_names) {
                printf "Error: %s:%d: duplicate name \"%s\"\n", \
                    file, rec_line, rec["name"] > "/dev/stderr"
                failed = 1
                exit 1
            }
            seen_names[rec["name"]] = 1
            out = ""
            for (i = 1; i <= n_keys; i++) {
                k = key_list[i]
                out = out (i > 1 ? sep : "") ((k in rec) ? rec[k] : "")
            }
            print out
            delete rec
            in_record = 0
        }
        function set_field(line,   k, v) {
            k = line; sub(/:.*/, "", k)
            v = line; sub(/^[^:]*:[ \t]*/, "", v); sub(/[ \t]+$/, "", v)
            if (k !~ /^[a-z_]+$/ || line !~ /^[a-z_]+:/) fail("expected \"key: value\"")
            if (!(k in allowed)) fail("unknown key \"" k "\"")
            if (k in rec) fail("duplicate key \"" k "\"")
            v = unquote(v)
            if (index(v, sep)) fail("value contains a control character")
            rec[k] = v
        }
        BEGIN {
            n_keys = split(keys, key_list, ",")
            for (i = 1; i <= n_keys; i++) allowed[key_list[i]] = 1
            n_req = split(required, req, ",")
        }
        /^[ \t]*(#.*)?$/ { next }
        /^[^ \t-]/ {
            if ($0 !~ ("^" list_key ":[ \t]*(#.*)?$")) fail("expected top-level \"" list_key ":\"")
            if (in_list) fail("\"" list_key ":\" declared twice")
            in_list = 1
            next
        }
        {
            if (!in_list) fail("expected top-level \"" list_key ":\" first")
            line = $0
            if (line ~ /^[ \t]*-[ \t]+/) {
                flush()
                sub(/^[ \t]*-[ \t]+/, "", line)
                in_record = 1
                rec_line = NR
                set_field(line)
            } else {
                if (!in_record) fail("field outside a \"- \" entry")
                sub(/^[ \t]+/, "", line)
                set_field(line)
            }
        }
        END {
            if (failed) exit 1
            flush()
        }
    ' "$file"
}

# Schema of each catalog, shared by the script that installs it and check.sh.
# Usage : load_<kind>_catalog <file>   (same output and errors as load_catalog)
load_plugins_catalog() {
    load_catalog "$1" plugins \
        name,description,marketplace,marketplace_source,scope \
        name,description,marketplace,scope
}

load_skills_catalog() {
    load_catalog "$1" skills \
        name,description,source,skills,scope \
        name,description,source,skills,scope
}

load_mods_catalog() {
    load_catalog "$1" mods \
        name,description,marketplace,marketplace_source,scope,github \
        name,description,marketplace,scope
}

load_mcps_catalog() {
    load_catalog "$1" mcps \
        name,description,transport,url,scope \
        name,description,transport,url,scope
}

# -----------------------------------------------------------------------------
# Tool Configs (configs/)
# -----------------------------------------------------------------------------

# Validates configs/claude-skins: one made skin per <name>.json plus an
# optional prefs.json, with the rules the skins mod applies when it reads its
# store (buildCustom and parsePrefs in skins 0.5.16), so a file the mod would
# drop or silently reset fails here. Shared by import-skins.sh and check.sh.
#
# Usage : check_skin_configs <dir>
# Returns non-zero (errors on stderr) when a file is invalid. Needs node.
check_skin_configs() {
    node -e '
const fs = require("fs"), path = require("path")
const dir = process.argv[1]
const BUILT_IN = ["noir", "tokyo-night", "dracula", "nord", "gruvbox", "catppuccin", "rose-pine", "everforest",
  "one-dark", "solarized", "github", "kanagawa", "ayu", "night-owl", "mono", "terminal"]
const SLOTS = ["user", "fg", "muted", "surface", "zebra", "ok", "err", "warn", "read", "write", "run", "search",
  "web", "mcp", "other"]
const SKIN_KEYS = ["name", "label", "base", "palette", "spinner", "done"]
const FLAGS = ["rail", "shimmer", "band", "countdown", "clipOutput", "markdown", "quiet", "charts", "math",
  "commands", "shell", "highlight", "hints", "links", "copy", "fold", "expand", "compact"]
const CHOICES = { icons: ["unicode", "ascii"], prompt: ["left", "right", "plain"], words: ["skin", "claude"],
  tables: ["on", "text", "off"] }
const NAME = /^[a-z0-9][a-z0-9-]{0,31}$/, HEX = /^#[0-9a-f]{6}$/i
const isObject = value => typeof value === "object" && value !== null && !Array.isArray(value)
const errors = []
const names = []
let prefs

const checkWords = (file, field, value) => {
  if (value === undefined) return
  const valid = Array.isArray(value) && value.length <= 12 &&
    value.every(word => typeof word === "string" && word.trim() !== "" && word.length <= 24)
  if (!valid) errors.push(`${file}: ${field} must be up to 12 words of 1-24 characters`)
}

const checkSkin = (file, skin) => {
  const name = path.basename(file, ".json")
  for (const key of Object.keys(skin)) {
    if (!SKIN_KEYS.includes(key)) errors.push(`${file}: unknown key "${key}"`)
  }
  if (skin.name !== name) errors.push(`${file}: name must be "${name}", the file name`)
  if (!NAME.test(name)) errors.push(`${file}: name must be 1-32 lowercase letters, digits or hyphens`)
  if (BUILT_IN.includes(name) || name === "off") errors.push(`${file}: "${name}" is taken by a built-in skin`)
  if (!BUILT_IN.includes(skin.base)) errors.push(`${file}: base must be one of ${BUILT_IN.join(", ")}`)
  if (skin.label !== undefined && (typeof skin.label !== "string" || skin.label.trim() === "")) {
    errors.push(`${file}: label must be a non-empty string`)
  }
  if (skin.palette !== undefined) {
    if (!isObject(skin.palette)) {
      errors.push(`${file}: palette must be an object of slot: "#rrggbb"`)
    } else {
      for (const [slot, hex] of Object.entries(skin.palette)) {
        if (!SLOTS.includes(slot)) errors.push(`${file}: unknown palette slot "${slot}"`)
        else if (typeof hex !== "string" || !HEX.test(hex)) errors.push(`${file}: palette.${slot} must be #rrggbb`)
      }
    }
  }
  checkWords(file, "spinner", skin.spinner)
  checkWords(file, "done", skin.done)
  names.push(name)
}

const checkPrefs = file => {
  for (const [key, value] of Object.entries(prefs)) {
    if (key === "skin") {
      if (value !== "off" && !BUILT_IN.includes(value) && !names.includes(value)) {
        errors.push(`${file}: skin "${value}" is not "off", a built-in skin or a skin in this folder`)
      }
    } else if (key in CHOICES) {
      if (!CHOICES[key].includes(value)) errors.push(`${file}: ${key} must be one of ${CHOICES[key].join(", ")}`)
    } else if (FLAGS.includes(key)) {
      if (typeof value !== "boolean") errors.push(`${file}: ${key} must be true or false`)
    } else if (key === "calm") {
      const snapshot = isObject(value) && ["shimmer", "rail", "quiet"].every(part => typeof value[part] === "boolean")
      if (value !== null && !snapshot) errors.push(`${file}: calm must be null or { shimmer, rail, quiet }`)
    } else {
      errors.push(`${file}: unknown key "${key}"`)
    }
  }
}

let files = []
try {
  files = fs.readdirSync(dir).filter(file => file.endsWith(".json")).sort()
} catch (e) {
  errors.push(`${dir}: ${e.message}`)
}
for (const file of files) {
  let data
  try {
    data = JSON.parse(fs.readFileSync(path.join(dir, file), "utf8"))
  } catch (e) {
    errors.push(`${file}: ${e.message}`)
    continue
  }
  if (!isObject(data)) {
    errors.push(`${file}: must be a JSON object`)
  } else if (file === "prefs.json") {
    prefs = data
  } else {
    checkSkin(file, data)
  }
}
if (prefs !== undefined) checkPrefs("prefs.json")

for (const error of errors) console.error(error)
process.exit(errors.length > 0 ? 1 : 0)
' "$1"
}

# -----------------------------------------------------------------------------
# File Operations
# -----------------------------------------------------------------------------

# Create directory if it doesn't exist
ensure_dir() {
    local dir=$1
    if [[ ! -d "$dir" ]]; then
        mkdir -p "$dir"
        print_verbose "Created directory: $dir"
    fi
}

# Copy file with directory creation
copy_file() {
    local source=$1
    local dest=$2

    ensure_dir "$(dirname "$dest")"
    cp "$source" "$dest"
    print_verbose "Copied: $source -> $dest"
}

# -----------------------------------------------------------------------------
# Interactive Multi-Select Picker
# -----------------------------------------------------------------------------
#
# Reusable keyboard-driven picker shared by the import-* scripts. Pure bash,
# constrained to macOS stock bash 3.2.57:
#   - read -rsn1 for single keys; ESC + (read -rsn2 -t 1) for arrow tails.
#     bash 3.2 rejects fractional `read -t`, so the integer 1s timeout is the
#     only viable lone-Esc disambiguation (Esc is the cancel action anyway).
#   - Every picker read uses `|| true` so an expected non-zero (timeout) does
#     not trip a caller's `set -e`.
#   - Cursor hidden via `tput civis`; restored by `_pk_restore` via an
#     INT/EXIT trap, detached on every normal return path so it does not fire
#     during a caller's later prompts.
#
# bash 3.2 lacks namerefs, so the calling convention is global arrays:
#   Caller sets : PICKER_NAMES[]  (display names, parallel to PICKER_DESCS)
#                 PICKER_DESCS[]  (descriptions, "" allowed)
#                 PICKER_NOUN     (e.g. "skills" — used in copy + non-TTY hint)
#                 PICKER_GROUPS[] (optional, parallel to PICKER_NAMES: a header is
#                                  drawn whenever the group changes; items must
#                                  already be sorted by group)
#   Returns     : PICKER_SELECTED[]  (0-based indices the user chose; >=1)
#   Exits       : 0 on q/Esc cancel; 1 when there is no interactive terminal.

_pk_set_all() {
    local v=$1 j
    for ((j=0; j<_PK_total; j++)); do _PK_sel[$j]=$v; done
}

_pk_restore() {
    tput cnorm 2>/dev/null || printf '\033[?25h'
}

_pk_read_key() {
    local k="" tail=""
    IFS= read -rsn1 k 2>/dev/null || true
    if [[ $k == $'\e' ]]; then
        # ESC: grab a 2-byte tail with an integer-second timeout.
        # Empty/timeout => lone Esc (cancel). Accept CSI and SS3 arrows.
        IFS= read -rsn2 -t 1 tail 2>/dev/null || true
        case $tail in
            '[A'|'OA') printf 'UP' ;;
            '[B'|'OB') printf 'DOWN' ;;
            '')        printf 'ESC' ;;
            *)         printf 'OTHER' ;;
        esac
        return
    fi
    case $k in
        ''|$'\n'|$'\r') printf 'ENTER' ;;
        ' ')            printf 'SPACE' ;;
        a|A)            printf 'ALL' ;;
        n|N)            printf 'NONE' ;;
        q|Q)            printf 'QUIT' ;;
        *)              printf 'OTHER' ;;
    esac
}

# True when item $1 gets a group header: grouping is on and it is the first
# visible item or its group differs from the previous item's.
_pk_is_group_start() {
    local idx=$1
    [[ ${#PICKER_GROUPS[@]} -gt 0 ]] || return 1
    [[ $idx -eq $_PK_window_start ]] && return 0
    [[ "${PICKER_GROUPS[$idx]}" != "${PICKER_GROUPS[$((idx - 1))]}" ]]
}

# Echo how many lines the group headers of a window of $1 items from
# _PK_window_start take: one per header, plus a blank line above all but the first.
_pk_count_headers() {
    local height=$1 count=0 idx
    for ((idx=_PK_window_start; idx<_PK_window_start+height && idx<_PK_total; idx++)); do
        if _pk_is_group_start "$idx"; then
            count=$((count + 1))
            [[ $idx -gt $_PK_window_start ]] && count=$((count + 1))
        fi
    done
    echo "$count"
}

# Clamp _PK_window_start so the cursor is visible in a window of $1 items.
_pk_clamp_window() {
    local height=$1
    if [[ $_PK_cursor -lt $_PK_window_start ]]; then
        _PK_window_start=$_PK_cursor
    elif [[ $_PK_cursor -ge $((_PK_window_start + height)) ]]; then
        _PK_window_start=$((_PK_cursor - height + 1))
    fi
    [[ $_PK_window_start -lt 0 ]] && _PK_window_start=0
    local max_start=$((_PK_total - height))
    [[ $max_start -lt 0 ]] && max_start=0
    [[ $_PK_window_start -gt $max_start ]] && _PK_window_start=$max_start
    return 0
}

_pk_render() {
    # Clear exactly what was drawn last frame (window height varies).
    # Cursor up N lines then clear to end of screen: one write, no
    # per-line tput subprocess (same raw-ANSI assumption as civis below).
    if [[ $_PK_prev_lines -gt 0 ]]; then
        printf '\033[%dA\033[J' "$_PK_prev_lines"
    fi

    # Re-read terminal height every frame so a mid-picker resize is absorbed.
    local term_lines
    term_lines=$(tput lines 2>/dev/null)
    [[ "$term_lines" =~ ^[0-9]+$ ]] || term_lines=24
    # Reserve: header + instruction + 2 scroll markers + count + status.
    local reserved=6
    local available=$((term_lines - reserved))
    [[ $available -lt 1 ]] && available=1
    local window_height=$available
    [[ $window_height -gt $_PK_total ]] && window_height=$_PK_total

    # Shrink the window (in items) until items plus group headers fit.
    while true; do
        _pk_clamp_window "$window_height"
        local used=$((window_height + $(_pk_count_headers "$window_height")))
        if [[ $used -le $available || $window_height -le 1 ]]; then break; fi
        window_height=$((window_height - 1))
    done

    local n=0
    print_status "Select ${PICKER_NOUN}:"; ((n++)) || true
    echo "  ↑/↓ navigate   Space toggle   a all   n none   Enter confirm   q quit"; ((n++)) || true

    if [[ $_PK_window_start -gt 0 ]]; then
        echo "  ▲ more above"; ((n++)) || true
    fi

    local end=$((_PK_window_start + window_height))
    [[ $end -gt $_PK_total ]] && end=$_PK_total
    local idx
    for ((idx=_PK_window_start; idx<end; idx++)); do
        if _pk_is_group_start "$idx"; then
            # Blank line between categories, not above the first visible one
            if [[ $idx -gt $_PK_window_start ]]; then
                echo; ((n++)) || true
            fi
            printf '  \033[1m%s\033[0m\n' "${PICKER_GROUPS[$idx]}"
            ((n++)) || true
        fi
        local g=" "; [[ $idx -eq $_PK_cursor ]] && g=">"
        local m=" "; [[ ${_PK_sel[$idx]} -eq 1 ]] && m="x"
        local desc="${PICKER_DESCS[$idx]}"
        if [[ ${#desc} -gt 60 ]]; then desc="${desc:0:57}..."; fi
        if [[ -n "$desc" ]]; then
            printf '%s [%s] %s — %s\n' "$g" "$m" "${PICKER_NAMES[$idx]}" "$desc"
        else
            printf '%s [%s] %s\n' "$g" "$m" "${PICKER_NAMES[$idx]}"
        fi
        ((n++)) || true
    done

    if [[ $end -lt $_PK_total ]]; then
        echo "  ▼ more below"; ((n++)) || true
    fi
    echo "  showing $((_PK_window_start + 1))-$end of $_PK_total"; ((n++)) || true

    if [[ -n "$_PK_status" ]]; then
        print_warning "$_PK_status"; ((n++)) || true
    fi

    _PK_prev_lines=$n
}

# Resolve PICKER_ONLY (comma-separated names, from a script's --only) against
# PICKER_NAMES without a terminal. A name the list does not have is an error,
# so a caller never believes something was installed when it was skipped.
_pk_select_only() {
    local -a wanted
    IFS=',' read -r -a wanted <<< "$PICKER_ONLY"
    local w i found
    for w in "${wanted[@]}"; do
        w="${w#"${w%%[![:space:]]*}"}"
        w="${w%"${w##*[![:space:]]}"}"
        [[ -z "$w" ]] && continue
        found=""
        for i in "${!PICKER_NAMES[@]}"; do
            case "${PICKER_NAMES[$i]}" in
                "$w"|"$w (global)"|"$w (local)")
                    PICKER_SELECTED+=("$i"); found=1; break ;;
            esac
        done
        if [[ -z "$found" ]]; then
            print_error "--only: no ${PICKER_NOUN%s} named '$w'."
            exit 1
        fi
    done
    if [[ ${#PICKER_SELECTED[@]} -eq 0 ]]; then
        print_error "--only needs at least one name."
        exit 1
    fi
}

select_items() {
    PICKER_SELECTED=()

    if [[ -n "${PICKER_ONLY:-}" ]]; then
        _pk_select_only
        return
    fi

    # Non-TTY guard: no interactive terminal is a deterministic error,
    # not a hang in a raw-mode loop that cannot work.
    if [[ ! -t 0 || ! -t 1 ]]; then
        print_error "No interactive terminal; re-run with --all to select all ${PICKER_NOUN}."
        exit 1
    fi

    _PK_total=${#PICKER_NAMES[@]}
    _PK_cursor=0
    _PK_window_start=0
    _PK_prev_lines=0
    _PK_status=""
    _PK_sel=()
    _pk_set_all 0

    # Restore terminal on interrupt/exit; detached on every normal return.
    trap '_pk_restore' INT EXIT
    tput civis 2>/dev/null || printf '\033[?25l'

    # Redraw only when state changed. Stray bytes, mouse/paste data, and no-op
    # navigation (Up at top, Down at bottom) leave dirty=0 and skip the repaint
    # (and its tput-lines subprocess) entirely.
    local dirty=1
    local key i
    while true; do
        if [[ $dirty -eq 1 ]]; then _pk_render; fi
        dirty=0
        _PK_status=""
        key=$(_pk_read_key)
        case $key in
            UP)    if [[ $_PK_cursor -gt 0 ]]; then _PK_cursor=$((_PK_cursor - 1)); dirty=1; fi ;;
            DOWN)  if [[ $_PK_cursor -lt $((_PK_total - 1)) ]]; then _PK_cursor=$((_PK_cursor + 1)); dirty=1; fi ;;
            SPACE) _PK_sel[$_PK_cursor]=$((1 - _PK_sel[$_PK_cursor])); dirty=1 ;;
            ALL)   _pk_set_all 1; dirty=1 ;;
            NONE)  _pk_set_all 0; dirty=1 ;;
            ENTER)
                local any=0
                for ((i=0; i<_PK_total; i++)); do
                    if [[ ${_PK_sel[$i]} -eq 1 ]]; then any=1; break; fi
                done
                if [[ $any -eq 1 ]]; then break; fi
                _PK_status="Select at least one ${PICKER_NOUN%s}, or press q to cancel"
                dirty=1
                ;;
            QUIT|ESC)
                _pk_restore
                trap - INT EXIT
                echo
                print_status "Cancelled."
                exit 0
                ;;
        esac
    done

    _pk_restore
    trap - INT EXIT
    echo

    for ((i=0; i<_PK_total; i++)); do
        if [[ ${_PK_sel[$i]} -eq 1 ]]; then
            PICKER_SELECTED+=("$i")
        fi
    done
}
