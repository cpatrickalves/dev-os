#!/usr/bin/env bash
# Report what the ADLC flow (/adlc-plan, adlc-implement, adlc-code-review,
# /adlc-retro) needs on this machine and what is missing. Read-only.
# Usage: check-flow.sh [project-dir]   (default: current directory)
# Prints a Markdown report and, last, the commands that install what is missing.
# The lists below are the flow's requirements: change them when the flow starts
# or stops using a skill, workflow, plugin, MCP server or CLI.
set -uo pipefail

ROOT="${1:-$(pwd)}"
DEV_OS="${DEV_OS:-$HOME/dev-os}"
CLAUDE_HOME="${CLAUDE_HOME:-$HOME/.claude}"

# Skills copied from Dev-OS (import-skills.sh).
DEVOS_SKILLS=(adlc-setup adlc-setup-agent-docs adlc-plan adlc-retro tlc-spec-lean tlc-plan-view
  grill-with-ui docs-generator matt-code-review pr-description show-me)
# Skills installed from a package of external-skills.yaml: "<skill>:<catalog entry>".
EXTERNAL_SKILLS=(grilling:mattpocock-skills domain-modeling:mattpocock-skills
  grill-with-docs:mattpocock-skills writing-for-agents:mattpocock-skills
  the-fool:tlc-skills the-judge:tlc-skills)
# Skills kept in another repository, installed by its own script: "<skill>:<repository>".
# This script only reports them.
OTHER_SKILLS=(logbook:second-brain)
WORKFLOWS=(adlc-implement adlc-code-review)
# Plugins of external-plugins.yaml: "<name>:<marketplace>".
PLUGINS=(thermos:dev-os claude-md-management:claude-plugins-official)
# MCP servers of external-mcps.yaml: "<name>|<url>".
MCPS=("context7|https://mcp.context7.com/mcp")
# CLIs: "<command>|<what uses it>". This script only reports them.
CLIS=("git|everything" "gh|PRs and issues on GitHub" "node|npx, grill-with-ui"
  "npx|install-external-skills.sh" "python3|validate_plan.py of tlc-spec-lean"
  "make|make check, the gate" "claude|plugins and MCP servers")

missing_devos=() ; missing_packages=() ; missing_workflows=() ; missing_plugins=() ; missing_mcps=() ; missing_clis=() ; missing_other=()

row() { printf '| %s | %s | %s |\n' "$1" "$2" "$3"; }

# Version in a SKILL.md's metadata.version, or in a workflow's meta.version.
skill_version() { sed -n 's/^[[:space:]]*version:[[:space:]]*"\([^"]*\)".*/\1/p' "$1" 2>/dev/null | head -1; }
workflow_version() { sed -n "s/^[[:space:]]*version:[[:space:]]*'\([^']*\)'.*/\1/p" "$1" 2>/dev/null | head -1; }

# Path of an installed skill's SKILL.md: the project's copy wins over the global one.
installed_skill() {
  local f
  for f in "$ROOT/.claude/skills/$1/SKILL.md" "$CLAUDE_HOME/skills/$1/SKILL.md"; do
    [ -e "$f" ] && { echo "$f"; return 0; }
  done
  return 1
}

echo "# ADLC flow requirements"
echo
echo "Project: \`$ROOT\`. Dev-OS clone: \`$DEV_OS\`$([ -d "$DEV_OS/skills" ] || echo ' (**not found**: clone it there first)')."
echo
echo "## Skills from Dev-OS"
echo
echo "| Skill | State | Installed / Dev-OS |"
echo "|---|---|---|"
for s in "${DEVOS_SKILLS[@]}"; do
  src=$(find "$DEV_OS/skills" -type d -name "$s" 2>/dev/null | head -1)
  want=$([ -n "$src" ] && skill_version "$src/SKILL.md")
  if f=$(installed_skill "$s"); then
    have=$(skill_version "$f")
    if [ -n "$want" ] && [ "$have" != "$want" ]; then
      row "$s" "outdated" "${have:-none} / $want"; missing_devos+=("$s")
    else
      row "$s" "ok" "${have:-none} / ${want:-unknown}"
    fi
  else
    row "$s" "missing" "- / ${want:-unknown}"; missing_devos+=("$s")
  fi
done
echo
echo "## External skills"
echo
echo "| Skill | State | Catalog entry |"
echo "|---|---|---|"
for e in "${EXTERNAL_SKILLS[@]}"; do
  s="${e%%:*}"; pkg="${e##*:}"
  if installed_skill "$s" >/dev/null; then
    row "$s" "ok" "$pkg"
  else
    row "$s" "missing" "$pkg"
    case " ${missing_packages[*]:-} " in *" $pkg "*) ;; *) missing_packages+=("$pkg") ;; esac
  fi
done
echo
echo "## Skills from other repositories"
echo
echo "| Skill | State | Repository |"
echo "|---|---|---|"
for e in "${OTHER_SKILLS[@]}"; do
  s="${e%%:*}"; repo="${e##*:}"
  if installed_skill "$s" >/dev/null; then
    row "$s" "ok" "$repo"
  else
    row "$s" "missing" "$repo"; missing_other+=("$s (from $repo)")
  fi
done
echo
echo "## Workflows"
echo
echo "| Workflow | State | Installed / Dev-OS |"
echo "|---|---|---|"
for w in "${WORKFLOWS[@]}"; do
  want=$(workflow_version "$DEV_OS/workflows/$w.js")
  f="$CLAUDE_HOME/workflows/$w.js"
  if [ -e "$f" ]; then
    have=$(workflow_version "$f")
    if [ -n "$want" ] && [ "$have" != "$want" ]; then
      row "$w" "outdated" "${have:-none} / $want"; missing_workflows+=("$w")
    else
      row "$w" "ok" "${have:-none} / ${want:-unknown}"
    fi
  else
    row "$w" "missing" "- / ${want:-unknown}"; missing_workflows+=("$w")
  fi
done
echo
echo "## CLIs"
echo
echo "| Command | State | Used by |"
echo "|---|---|---|"
for c in "${CLIS[@]}"; do
  cmd="${c%%|*}"; use="${c##*|}"
  if command -v "$cmd" >/dev/null 2>&1; then
    row "$cmd" "ok" "$use"
  else
    row "$cmd" "missing" "$use"; missing_clis+=("$cmd")
  fi
done
echo
echo "## Plugins and MCP servers"
echo
echo "| Item | State | Source |"
echo "|---|---|---|"
if command -v claude >/dev/null 2>&1; then
  plugin_list=$(claude plugin list 2>/dev/null || true)
  mcp_list=$(claude mcp list 2>/dev/null || true)
  for p in "${PLUGINS[@]}"; do
    name="${p%%:*}"; market="${p##*:}"
    if printf '%s\n' "$plugin_list" | grep -Fq "$name@$market"; then
      row "plugin $name" "ok" "$market"
    else
      row "plugin $name" "missing" "$market"; missing_plugins+=("$name")
    fi
  done
  for m in "${MCPS[@]}"; do
    name="${m%%|*}"; url="${m##*|}"
    if printf '%s\n' "$mcp_list" | grep -Fq "$url"; then
      row "MCP $name" "ok" "$url"
    else
      row "MCP $name" "missing" "$url"; missing_mcps+=("$name")
    fi
  done
else
  row "plugins and MCP servers" "not checked" "\`claude\` is not on PATH"
fi
echo
echo "## To install"
echo
join() { local IFS=,; echo "$*"; }
any=0
echo '```bash'
if [ ${#missing_devos[@]} -gt 0 ]; then any=1
  echo "(cd \"$ROOT\" && $DEV_OS/scripts/import-skills.sh --only $(join "${missing_devos[@]}") --overwrite)"; fi
if [ ${#missing_packages[@]} -gt 0 ]; then any=1
  echo "$DEV_OS/scripts/install-external-skills.sh --only $(join "${missing_packages[@]}")"; fi
if [ ${#missing_workflows[@]} -gt 0 ]; then any=1
  echo "$DEV_OS/scripts/import-workflows.sh --only $(join "${missing_workflows[@]}") --overwrite"; fi
if [ ${#missing_plugins[@]} -gt 0 ]; then any=1
  echo "$DEV_OS/scripts/install-plugins.sh --only $(join "${missing_plugins[@]}")"; fi
if [ ${#missing_mcps[@]} -gt 0 ]; then any=1
  echo "$DEV_OS/scripts/install-mcps.sh --only $(join "${missing_mcps[@]}")"; fi
[ "$any" -eq 0 ] && echo "# nothing to install"
echo '```'
if [ ${#missing_other[@]} -gt 0 ]; then
  echo
  echo "Skills to install from their own repository: ${missing_other[*]}."
fi
if [ ${#missing_clis[@]} -gt 0 ]; then
  echo
  echo "CLIs to install by hand: ${missing_clis[*]}."
fi
