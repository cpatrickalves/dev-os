#!/bin/bash

# =============================================================================
# Dev-OS Install MCPs Script
# Pick MCP servers from external-mcps.yaml and add them to Claude Code
# =============================================================================
#
# Selection uses the same shared keyboard picker as import-skills.sh
# (select_items in common-functions.sh): ↑/↓ navigate, Space toggle,
# a all, n none, Enter confirm, q quit.
#
# Catalog: external-mcps.yaml at the Dev-OS root (see its header for the
# fields). Commands are built from those fields, never read from the file,
# and run as argv arrays — no eval.
#
# Execution policy, per selected entry, against `claude mcp list`:
#   - its URL is already connected, under any name (a claude.ai connector, a
#     plugin, an earlier run): skipped, so the tools do not load twice;
#   - its name exists with another URL: skipped with a warning, or removed and
#     added again with --overwrite;
#   - otherwise: `claude mcp add --transport <t> --scope <s> <name> <url>`.
#
# A project- or local-scoped server is added to the project in $(pwd).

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
INSTALL_ALL="false"
OVERWRITE="false"
DRY_RUN="false"

CATALOG_FILE="$BASE_DIR/external-mcps.yaml"

# Parallel catalog arrays (bash 3.2: no associative arrays).
declare -a MCP_NAMES
declare -a MCP_DESCS
declare -a MCP_TRANSPORTS
declare -a MCP_URLS
declare -a MCP_SCOPES
declare -a SELECTED_MCPS

# Output of `claude mcp list`, read once.
CONFIGURED=""

# -----------------------------------------------------------------------------
# MCP Catalog
# -----------------------------------------------------------------------------

load_mcps() {
    MCP_NAMES=(); MCP_DESCS=(); MCP_TRANSPORTS=(); MCP_URLS=(); MCP_SCOPES=()

    local records
    records="$(load_mcps_catalog "$CATALOG_FILE")" || exit 1

    local name desc transport url scope
    while IFS="$CATALOG_SEP" read -r name desc transport url scope; do
        [[ -z "$name" ]] && continue
        if [[ ! "$name" =~ ^[A-Za-z0-9_-]+$ ]]; then
            print_error "$CATALOG_FILE: invalid name \"$name\" (letters, digits, - and _)"
            exit 1
        fi
        case "$transport" in
            http|sse) ;;
            *)
                print_error "$CATALOG_FILE: $name: invalid transport \"$transport\" (http or sse)"
                exit 1
                ;;
        esac
        if [[ ! "$url" =~ ^https?://[^[:space:]]+$ ]]; then
            print_error "$CATALOG_FILE: $name: invalid url \"$url\" (http:// or https://)"
            exit 1
        fi
        case "$scope" in
            user|project|local) ;;
            *)
                print_error "$CATALOG_FILE: $name: invalid scope \"$scope\" (user, project or local)"
                exit 1
                ;;
        esac
        MCP_NAMES+=("$name")
        MCP_DESCS+=("$desc ($scope)")
        MCP_TRANSPORTS+=("$transport")
        MCP_URLS+=("$url")
        MCP_SCOPES+=("$scope")
    done <<< "$records"

    print_verbose "Catalog contains ${#MCP_NAMES[@]} MCP servers"
    if [[ ${#MCP_NAMES[@]} -eq 0 ]]; then
        print_error "No MCP servers found in $CATALOG_FILE"
        exit 1
    fi
}

# -----------------------------------------------------------------------------
# Help Function
# -----------------------------------------------------------------------------

show_help() {
    cat << EOF
Usage: $0 [OPTIONS]

Pick MCP servers from external-mcps.yaml and add them to Claude Code.
A server whose URL is already connected, under any name, is skipped.

Options:
    --all              Select every server (skip the interactive picker)
    --only NAMES       Select only these names, comma-separated (no picker)
    --overwrite        Replace a server whose name exists with another URL
    --dry-run          Show what would be done and change nothing
    --verbose          Show command output (default: only on failure)
    -h, --help         Show this help message

Examples:
    $0
    $0 --all --dry-run
    $0 --all --overwrite

EOF
    exit 0
}

# -----------------------------------------------------------------------------
# Parse Command Line Arguments
# -----------------------------------------------------------------------------

parse_arguments() {
    while [[ $# -gt 0 ]]; do
        case $1 in
            --all)
                INSTALL_ALL="true"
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
            --overwrite)
                OVERWRITE="true"
                shift
                ;;
            --dry-run)
                DRY_RUN="true"
                shift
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
    if ! command -v claude >/dev/null 2>&1; then
        print_error "The 'claude' CLI was not found on PATH."
        exit 1
    fi
}

# -----------------------------------------------------------------------------
# Selection
# -----------------------------------------------------------------------------

select_mcps() {
    if [[ "$INSTALL_ALL" == "true" ]]; then
        SELECTED_MCPS=()
        local n=${#MCP_NAMES[@]}
        local i
        for ((i=0; i<n; i++)); do
            SELECTED_MCPS+=("$i")
        done
        print_verbose "Selected all ${#SELECTED_MCPS[@]} MCP servers"
        return
    fi

    # Interactive keyboard picker (shared, in common-functions.sh).
    PICKER_NAMES=("${MCP_NAMES[@]}")
    PICKER_DESCS=("${MCP_DESCS[@]}")
    PICKER_NOUN="MCP servers"
    select_items

    SELECTED_MCPS=("${PICKER_SELECTED[@]}")
    print_verbose "Selected ${#SELECTED_MCPS[@]} MCP servers"
}

# -----------------------------------------------------------------------------
# Configured servers
# -----------------------------------------------------------------------------

# `claude mcp list` prints one server per line: `<name>: <url> ... - <status>`.
read_configured() {
    print_status "Reading the configured MCP servers..."
    if ! CONFIGURED="$(claude mcp list 2>/dev/null)"; then
        print_error "'claude mcp list' failed: cannot tell what is already configured."
        exit 1
    fi
}

# Prints the name of the configured server that serves <url>, if any.
server_with_url() {
    awk -v u="$1" '
        {
            i = index($0, ": " u)
            if (!i) next
            rest = substr($0, i + 2 + length(u))
            if (rest == "" || rest ~ /^ /) { print substr($0, 1, i - 1); exit }
        }' <<< "$CONFIGURED"
}

# True when a configured server is named exactly <name>.
name_configured() {
    awk -v n="$1" 'index($0, n ": ") == 1 { found = 1 } END { exit !found }' <<< "$CONFIGURED"
}

# -----------------------------------------------------------------------------
# Install Execution
# -----------------------------------------------------------------------------

# Run a command, hiding its output unless --verbose.
run_quiet() {
    if [[ "$VERBOSE" == "true" ]]; then
        "$@"
    else
        "$@" >/dev/null 2>&1
    fi
}

# Returns 0 when the server was added, 2 when it was skipped, 1 on failure.
# Every command sits in an `if` condition so a non-zero exit never trips
# the script-level `set -e`.
install_one() {
    local idx=$1
    local name="${MCP_NAMES[$idx]}"
    local transport="${MCP_TRANSPORTS[$idx]}"
    local url="${MCP_URLS[$idx]}"
    local scope="${MCP_SCOPES[$idx]}"

    local owner
    owner="$(server_with_url "$url")"
    if [[ -n "$owner" ]]; then
        print_success "${name}: already connected as \"${owner}\" — skipped"
        return 2
    fi

    if name_configured "$name"; then
        if [[ "$OVERWRITE" != "true" ]]; then
            print_warning "${name}: configured with another URL — skipped (use --overwrite to replace it)"
            return 2
        fi
        if [[ "$DRY_RUN" == "true" ]]; then
            print_status "${name}: would be removed and added again ($url, $scope)"
            return 0
        fi
        if ! run_quiet claude mcp remove "$name" --scope "$scope"; then
            print_error "${name}: could not remove the server from scope $scope"
            return 1
        fi
    elif [[ "$DRY_RUN" == "true" ]]; then
        print_status "${name}: would be added ($url, $scope)"
        return 0
    fi

    if claude mcp add --transport "$transport" --scope "$scope" "$name" "$url"; then
        print_success "${name}: added"
        return 0
    fi

    print_error "${name}: add failed"
    return 1
}

execute_install() {
    local failed=()
    local ok=0 skipped=0
    local idx rc
    for idx in "${SELECTED_MCPS[@]}"; do
        rc=0
        install_one "$idx" || rc=$?
        case $rc in
            0) ok=$((ok + 1)) ;;
            2) skipped=$((skipped + 1)) ;;
            *) failed+=("${MCP_NAMES[$idx]}") ;;
        esac
    done

    echo ""
    if [[ "$DRY_RUN" == "true" ]]; then
        print_success "$ok MCP server(s) would be added, $skipped skipped (dry run: nothing changed)"
    else
        print_success "$ok MCP server(s) added, $skipped skipped"
        if [[ $ok -gt 0 ]]; then
            print_status "A server that needs a sign-in: claude mcp login <name>"
        fi
    fi
    if [[ ${#failed[@]} -gt 0 ]]; then
        print_error "${#failed[@]} failed:"
        local f
        for f in "${failed[@]}"; do
            echo "    - $f"
        done
        exit 1
    fi
}

# -----------------------------------------------------------------------------
# Main Execution
# -----------------------------------------------------------------------------

main() {
    print_section "Dev-OS Install MCPs"

    parse_arguments "$@"
    validate_environment
    load_mcps

    echo ""
    print_status "Available MCP servers: ${#MCP_NAMES[@]}"
    echo ""

    select_mcps
    read_configured

    echo ""
    print_status "Install summary:"
    echo "  MCP servers to add: ${#SELECTED_MCPS[@]}"
    echo ""

    execute_install

    echo ""
}

# Run main function
main "$@"
