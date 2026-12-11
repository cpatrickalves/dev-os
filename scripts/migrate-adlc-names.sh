#!/bin/bash

# =============================================================================
# Dev-OS Migrate ADLC Names Script
# Remove the skills and workflows that were renamed to adlc-* from this
# machine, and install the new name of each one removed
# =============================================================================
#
# update-all.sh matches by name, so it cannot follow a rename: the old copy
# stays installed and the new one never arrives. Run this once per machine,
# after `git pull`.
#
#   Old name                    New name                Kind
#   setup-automated-checks      adlc-setup              skill (was per project)
#   tlc-spec-lean-plan          adlc-plan               skill
#   setup-matt-pocock-skills    adlc-setup-agent-docs   skill (was an npx package skill)
#   retro                       adlc-retro              skill (was an npx package skill)
#   tlc-spec-lean-workflow      adlc-implement          workflow
#   code-review-flow            adlc-code-review        workflow
#
# Old skills are looked for in ~/.claude/skills and in the .claude/skills of
# every project Claude Code knows about (~/.claude.json and the plugin
# registry), plus any --project given; old workflows in ~/.claude/workflows.
# A skill the `npx skills` CLI installed (a symlink, or a name in its lock
# file) is removed through that CLI, so its lock entry goes too.
#
# The new names are all global: each is installed into ~/.claude, also when
# the old copy lived in a project. Only the new name of something that was
# removed is installed; --no-install skips that.
#
# The scan changes nothing. The report lists what would be removed; the
# removal runs after a confirmation (or --yes). --dry-run stops after the report.
#
# Bash 3.2 compatible (macOS stock bash): no associative arrays or mapfile.

set -e

SCRIPT_DIR="$( cd "$( dirname "${BASH_SOURCE[0]}" )" && pwd )"
BASE_DIR="$(dirname "$SCRIPT_DIR")"

source "$SCRIPT_DIR/common-functions.sh"

# -----------------------------------------------------------------------------
# Default Values
# -----------------------------------------------------------------------------

VERBOSE="false"
DRY_RUN="false"
ASSUME_YES="false"
INSTALL_NEW="true"

GLOBAL_ROOT="$HOME/.claude"
GLOBAL_LOCK="$HOME/.agents/.skill-lock.json"

# "<old>:<new>" pairs.
SKILL_RENAMES=(
    "setup-automated-checks:adlc-setup"
    "tlc-spec-lean-plan:adlc-plan"
    "setup-matt-pocock-skills:adlc-setup-agent-docs"
    "retro:adlc-retro"
)
WORKFLOW_RENAMES=(
    "tlc-spec-lean-workflow:adlc-implement"
    "code-review-flow:adlc-code-review"
)

declare -a EXTRA_PROJECTS
declare -a PROJECTS
# One entry per thing found: "<kind>|<how>|<root>|<old>|<new>".
#   kind: skill | workflow      how: dir | npx | file
#   root: the project directory, or "" for ~/.claude
declare -a FOUND
declare -a NEW_SKILLS
declare -a NEW_WORKFLOWS
declare -a FAILED
REMOVED=0

# -----------------------------------------------------------------------------
# Help Function
# -----------------------------------------------------------------------------

show_help() {
    cat << EOF
Usage: $0 [OPTIONS]

Remove the skills and workflows that were renamed to adlc-* from this
machine (~/.claude and the projects Claude Code knows about) and install
the new name of each one removed. Run it once per machine, after \`git pull\`.

Options:
    --dry-run          Show what would be removed and stop
    -y, --yes          Remove without asking for confirmation
    --project DIR      Also scan DIR's .claude/ (repeatable)
    --no-install       Only remove; do not install the new names
    --verbose          Show command output
    -h, --help         Show this help message

Examples:
    $0 --dry-run
    $0
    $0 --yes --project ~/code/my-app

EOF
    exit "${1:-0}"
}

# -----------------------------------------------------------------------------
# Parse Command Line Arguments
# -----------------------------------------------------------------------------

parse_arguments() {
    while [[ $# -gt 0 ]]; do
        case $1 in
            --dry-run)
                DRY_RUN="true"
                shift
                ;;
            -y|--yes)
                ASSUME_YES="true"
                shift
                ;;
            --project)
                if [[ -z "$2" || ! -d "$2" ]]; then
                    print_error "--project needs an existing directory"
                    show_help 1
                fi
                EXTRA_PROJECTS+=("$(cd "$2" && pwd)")
                shift 2
                ;;
            --no-install)
                INSTALL_NEW="false"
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
                show_help 1
                ;;
        esac
    done
}

# -----------------------------------------------------------------------------
# Helpers
# -----------------------------------------------------------------------------

run_quiet() {
    if [[ "$VERBOSE" == "true" ]]; then
        "$@"
    else
        "$@" >/dev/null 2>&1
    fi
}

# Path for display: $HOME shown as ~.
pretty() {
    local p="$1"
    if [[ "$p" == "$HOME"* ]]; then
        p="~${p#$HOME}"
    fi
    printf '%s' "$p"
}

real_dir() {
    (cd "$1" 2>/dev/null && pwd -P)
}

# True when the lock file $1 names the skill $2.
lock_has() {
    [[ -f "$1" ]] && grep -Eq "^[[:space:]]*\"$2\"[[:space:]]*:" "$1"
}

# Add $1 to the array named $2 unless it is already there.
add_unique() {
    local value="$1" array="$2" existing
    eval "for existing in \"\${${array}[@]}\"; do if [[ \"\$existing\" == \"\$value\" ]]; then return 0; fi; done"
    eval "${array}+=(\"\$value\")"
}

# -----------------------------------------------------------------------------
# Scan
# -----------------------------------------------------------------------------

# Same sources as update-all.sh: ~/.claude.json and the plugin registry.
discover_projects() {
    PROJECTS=()
    local candidates=() p
    if command -v node >/dev/null 2>&1; then
        while IFS= read -r p; do
            [[ -n "$p" ]] && candidates+=("$p")
        done < <(node -e '
const fs = require("fs")
const home = process.env.HOME
const read = file => { try { return JSON.parse(fs.readFileSync(file, "utf8")) } catch { return {} } }
const out = new Set(Object.keys(read(`${home}/.claude.json`).projects || {}))
for (const entries of Object.values(read(`${home}/.claude/plugins/installed_plugins.json`).plugins || {})) {
  for (const entry of entries) if (entry.projectPath) out.add(entry.projectPath)
}
console.log([...out].join("\n"))
')
    else
        print_warning "node not found: only --project directories are scanned"
    fi
    candidates+=("${EXTRA_PROJECTS[@]}")

    local home_real seen=" " real
    home_real="$(real_dir "$HOME")"
    for p in "${candidates[@]}"; do
        [[ -d "$p/.claude" ]] || continue
        real="$(real_dir "$p")" || continue
        [[ "$real" == "$home_real" ]] && continue
        case "$seen" in *" $real "*) continue ;; esac
        seen="$seen$real "
        PROJECTS+=("$p")
    done
    print_verbose "Scanning ${#PROJECTS[@]} project(s)"
}

# Old skills in one root: $1 is the project directory, or "" for ~/.claude.
scan_skills() {
    local root="$1" skills_dir lock pair old new path how
    if [[ -z "$root" ]]; then
        skills_dir="$GLOBAL_ROOT/skills"
        lock="$GLOBAL_LOCK"
    else
        skills_dir="$root/.claude/skills"
        lock="$root/skills-lock.json"
    fi
    for pair in "${SKILL_RENAMES[@]}"; do
        old="${pair%%:*}"
        new="${pair##*:}"
        path="$skills_dir/$old"
        # -L catches a link whose target is gone.
        if [[ -e "$path" || -L "$path" ]]; then
            how="dir"
            if [[ -L "$path" ]] || lock_has "$lock" "$old"; then
                how="npx"
            fi
            FOUND+=("skill|$how|$root|$old|$new")
        elif lock_has "$lock" "$old"; then
            # Installed for another agent only: the CLI still owns it.
            FOUND+=("skill|npx|$root|$old|$new")
        fi
    done
}

scan_workflows() {
    local pair old new
    for pair in "${WORKFLOW_RENAMES[@]}"; do
        old="${pair%%:*}"
        new="${pair##*:}"
        if [[ -e "$GLOBAL_ROOT/workflows/$old.js" ]]; then
            FOUND+=("workflow|file||$old|$new")
        fi
    done
}

# -----------------------------------------------------------------------------
# Report
# -----------------------------------------------------------------------------

entry_path() {
    local kind="$1" root="$2" old="$3"
    if [[ "$kind" == "workflow" ]]; then
        printf '%s' "$GLOBAL_ROOT/workflows/$old.js"
    elif [[ -z "$root" ]]; then
        printf '%s' "$GLOBAL_ROOT/skills/$old"
    else
        printf '%s' "$root/.claude/skills/$old"
    fi
}

print_report() {
    local entry kind how root old new note
    print_status "To remove:"
    for entry in "${FOUND[@]}"; do
        IFS='|' read -r kind how root old new <<< "$entry"
        note=""
        [[ "$how" == "npx" ]] && note=" (through npx skills)"
        echo "  $(pretty "$(entry_path "$kind" "$root" "$old")")$note  ->  $new"
    done
    if [[ "$INSTALL_NEW" == "true" ]]; then
        echo ""
        print_status "Each new name is then installed into $(pretty "$GLOBAL_ROOT")."
    fi
}

confirm() {
    [[ "$ASSUME_YES" == "true" ]] && return 0
    if [[ ! -t 0 ]]; then
        print_error "No interactive terminal; re-run with --yes to remove."
        exit 1
    fi
    local answer
    echo ""
    read -r -p "Remove now? [y/N] " answer
    case "$answer" in
        y|Y|yes|s|S|sim) return 0 ;;
    esac
    print_status "Cancelled."
    exit 0
}

# -----------------------------------------------------------------------------
# Removal
# -----------------------------------------------------------------------------

# Remove a skill the npx CLI owns. The CLI drops the lock entry and the
# agent's link; whatever is left at the path is removed directly.
remove_npx_skill() {
    local root="$1" old="$2" path="$3"
    if command -v npx >/dev/null 2>&1; then
        if [[ -z "$root" ]]; then
            run_quiet npx --yes skills@latest remove --global --yes "$old" || true
        else
            (cd "$root" && run_quiet npx --yes skills@latest remove --yes "$old") || true
        fi
    else
        print_warning "npx not found: $old stays in the skills lock file"
    fi
    if [[ -L "$path" ]]; then
        rm -f "$path"
    elif [[ -e "$path" ]]; then
        rm -rf "$path"
    fi
}

remove_entry() {
    local kind="$1" how="$2" root="$3" old="$4" new="$5" path
    path="$(entry_path "$kind" "$root" "$old")"
    case "$how" in
        npx)  remove_npx_skill "$root" "$old" "$path" ;;
        dir)  rm -rf "$path" ;;
        file) rm -f "$path" ;;
    esac
    if [[ -e "$path" || -L "$path" ]]; then
        print_error "$(pretty "$path"): still there"
        FAILED+=("$(pretty "$path")")
        return
    fi
    print_success "Removed $(pretty "$path")"
    REMOVED=$((REMOVED + 1))
    if [[ "$kind" == "workflow" ]]; then
        add_unique "$new" NEW_WORKFLOWS
    else
        add_unique "$new" NEW_SKILLS
    fi
}

join_names() {
    local IFS=,
    echo "$*"
}

# The new names are global skills, so the directory import-skills.sh runs in
# does not matter; $HOME keeps it away from any project.
install_new() {
    local flags=(--overwrite)
    [[ "$VERBOSE" == "true" ]] && flags+=(--verbose)
    if [[ ${#NEW_SKILLS[@]} -gt 0 ]]; then
        print_status "Installing skills: ${NEW_SKILLS[*]}"
        if ! (cd "$HOME" && run_quiet "$SCRIPT_DIR/import-skills.sh" --only "$(join_names "${NEW_SKILLS[@]}")" "${flags[@]}"); then
            print_error "import-skills.sh failed"
            FAILED+=("install skills: ${NEW_SKILLS[*]}")
        fi
    fi
    if [[ ${#NEW_WORKFLOWS[@]} -gt 0 ]]; then
        print_status "Installing workflows: ${NEW_WORKFLOWS[*]}"
        if ! run_quiet "$SCRIPT_DIR/import-workflows.sh" --only "$(join_names "${NEW_WORKFLOWS[@]}")" "${flags[@]}"; then
            print_error "import-workflows.sh failed"
            FAILED+=("install workflows: ${NEW_WORKFLOWS[*]}")
        fi
    fi
}

# -----------------------------------------------------------------------------
# Main
# -----------------------------------------------------------------------------

main() {
    print_section "Dev-OS Migrate ADLC Names"

    parse_arguments "$@"

    if [[ "$(real_dir "$BASE_DIR")" != "$(real_dir "$HOME/dev-os")" ]]; then
        print_error "This clone is not ~/dev-os; the import scripts read from there."
        exit 1
    fi

    discover_projects
    scan_skills ""
    local p
    for p in "${PROJECTS[@]}"; do
        scan_skills "$p"
    done
    scan_workflows

    echo ""
    if [[ ${#FOUND[@]} -eq 0 ]]; then
        print_success "Nothing to remove: no old name is installed"
        exit 0
    fi
    print_report

    if [[ "$DRY_RUN" == "true" ]]; then
        echo ""
        print_status "Dry run: nothing changed"
        exit 0
    fi
    confirm
    echo ""

    local entry kind how root old new
    for entry in "${FOUND[@]}"; do
        IFS='|' read -r kind how root old new <<< "$entry"
        remove_entry "$kind" "$how" "$root" "$old" "$new"
    done

    if [[ "$INSTALL_NEW" == "true" ]]; then
        echo ""
        install_new
    fi

    echo ""
    if [[ ${#FAILED[@]} -gt 0 ]]; then
        print_error "$REMOVED removed, ${#FAILED[@]} failed:"
        local f
        for f in "${FAILED[@]}"; do
            echo "  $f"
        done
        exit 1
    fi
    print_success "$REMOVED removed. Start a new Claude Code session to load the new names."
}

main "$@"
