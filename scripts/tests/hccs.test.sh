#!/bin/bash

# =============================================================================
# Tests of herdr/hccr.zsh (hccr and hccs)
# =============================================================================
#
# Runs both commands in zsh against fake `hc`, `claude` and `ps`: what claude
# is called with, inside a Herdr tab and over plain SSH, and that hccs refuses
# a second server with the same name. The tab rename needs a real herdr-core
# and is not covered. Run by check.sh, or alone: scripts/tests/hccs.test.sh

TEST_DIR="$( cd "$( dirname "${BASH_SOURCE[0]}" )" && pwd )"
SOURCE_FILE="$TEST_DIR/../../herdr/hccr.zsh"

if ! command -v zsh > /dev/null; then
    echo "  FAIL  zsh not found"
    exit 1
fi

WORK_DIR="$(cd "$(mktemp -d)" && pwd -P)"
server_pid=""
trap '[[ -n "$server_pid" ]] && kill "$server_pid" 2>/dev/null; rm -rf "$WORK_DIR"' EXIT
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

mkdir "$WORK_DIR/bin" "$WORK_DIR/project"
cat > "$WORK_DIR/bin/claude" << 'FAKE'
#!/bin/bash
echo "claude $*"
FAKE
# `hc run` prints what comes after `--` to stderr, since hccr drops its stdout.
cat > "$WORK_DIR/bin/hc" << 'FAKE'
#!/bin/bash
case "$1" in
    ls) echo '{"terminals": []}' ;;
    get) [[ -n "$HC_TAKEN" ]] && echo '{}' || exit 1 ;;
    attach) echo "attach $2" ;;
    run)
        [[ -n "$HC_TAKEN" ]] && exit 1
        while [[ "$1" != "--" ]]; do
            [[ "$1" == "--name" || "$1" == "--cwd" ]] && echo "run $1 $2" >&2
            shift
        done
        shift 4
        echo "run $*" >&2
        ;;
    *) exit 1 ;;
esac
FAKE
cat > "$WORK_DIR/bin/ps" << 'FAKE'
#!/bin/bash
cat "$PS_FILE"
FAKE
chmod +x "$WORK_DIR/bin/"*
export PS_FILE="$WORK_DIR/ps.txt"
: > "$PS_FILE"

# run TERMINAL COMMAND...: its output, both streams, and `exit N` when not 0.
# TERMINAL is HC_TERMINAL_ID; empty is plain SSH.
run() {
    local terminal="$1"; shift
    ( cd "$WORK_DIR/project" &&
        PATH="$WORK_DIR/bin:$PATH" HC_TERMINAL_ID="$terminal" \
            zsh -fc 'source "$1"; shift; "$@"' zsh "$SOURCE_FILE" "$@" 2>&1 ||
        echo "exit $?" )
}

# In a Herdr tab
expect "hccr in a tab" "claude --remote-control --name fix-login --model opus" \
    "$(run t1 hccr fix-login --model opus)"
expect "hccs adds -server" "claude remote-control --name cog-obs-server --spawn=same-dir" \
    "$(run t1 hccs cog-obs)"
expect "hccs does not double -server" "claude remote-control --name cog-obs-server --spawn=same-dir" \
    "$(run t1 hccs cog-obs-server)"
expect "hccs passes arguments on" \
    "claude remote-control --name cog-obs-server --spawn=same-dir --permission-mode plan" \
    "$(run t1 hccs cog-obs --permission-mode plan)"
expect "hccs keeps the caller's --spawn" "claude remote-control --name cog-obs-server --spawn worktree" \
    "$(run t1 hccs cog-obs --spawn worktree)"
expect "hccs --continue goes without --spawn" "claude remote-control --name cog-obs-server --continue" \
    "$(run t1 hccs cog-obs --continue)"

usage="uso: hccs <organização>-<produto> [args do claude remote-control...]
exit 1"
expect "hccs without a name" "$usage" "$(run t1 hccs)"
expect "hccs with an option for a name" "$usage" "$(run t1 hccs --continue)"

# Over plain SSH
expect "hccs over SSH" "run --name cog-obs-server
run --cwd $WORK_DIR/project
run claude remote-control --name Cog-Obs-server --spawn=same-dir
attach cog-obs-server" "$(run "" hccs Cog-Obs)"
expect "hccr over SSH" "run --name fix-login
run --cwd $WORK_DIR/project
run claude --remote-control --name fix-login
attach fix-login" "$(run "" hccr fix-login)"
expect "terminal name taken" "O terminal cog-obs-server já existe: entre com \`hc attach cog-obs-server\` e rode o comando lá.
exit 1" "$(HC_TAKEN=1 run "" hccs cog-obs)"

# A server already running: a real process, for /proc, that the fake ps lists.
( cd "$WORK_DIR/project" && HC_TERMINAL_ID=t7 exec sleep 60 ) &
server_pid=$!
sleep 0.2
running="hccs: o servidor cog-obs-server já está rodando (PID $server_pid)."
if [[ -r "/proc/$server_pid/environ" ]]; then
    running+="
  pasta: $WORK_DIR/project
  para ver: hc attach t7"
fi
for args in "claude remote-control --name cog-obs-server --spawn=same-dir" \
    "/home/u/.local/bin/claude rc --spawn=same-dir --name=cog-obs-server" \
    "node /usr/bin/claude remote-control --name cog-obs-server"; do
    printf '    1 init\n %s %s\n' "$server_pid" "$args" > "$PS_FILE"
    expect "refuses with: $args" "$running
exit 1" "$(run t1 hccs cog-obs)"
done

# Not that server
for args in "claude remote-control --name cog-obs-server-2" \
    "claude --remote-control --name cog-obs-server" \
    "grep claude remote-control --name cog-obs-server"; do
    printf ' %s %s\n' "$server_pid" "$args" > "$PS_FILE"
    expect "starts with: $args" "claude remote-control --name cog-obs-server --spawn=same-dir" \
        "$(run t1 hccs cog-obs)"
done

if [[ "$failures" -gt 0 ]]; then
    echo "  $failures failed"
    exit 1
fi
