#!/bin/bash

# =============================================================================
# Tests of audit_manual.mjs (skill create-update-user-manual)
# =============================================================================
#
# Covers the image sweep: an image file the manual does not cite fails the
# audit wherever it sits in the manual folder, not only under img/NN/. Run by
# check.sh, or alone: scripts/tests/audit-manual.test.sh
#
# A case copies a manual that passes, adds one file and compares the exit
# status and the line the audit prints for that file.

TEST_DIR="$( cd "$( dirname "${BASH_SOURCE[0]}" )" && pwd )"
AUDIT="$TEST_DIR/../../skills/engineering/documentation/create-update-user-manual/scripts/audit_manual.mjs"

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

# manual CASE: a manual with one chapter and its one image, in webp.
manual() {
    local dir="$WORK_DIR/$1/manual"
    mkdir -p "$dir/img/01"
    printf '# Manual\n\n- [1. Entrar](01-entrar.md)\n' > "$dir/README.md"
    printf '%s\n' '# 1. Entrar' '' '**Para quem:** quem usa a tela.' '' '**O que você faz aqui:** entra.' '' \
        '![A tela de entrada](img/01/entrar.webp)' '' '## Quando pedir ajuda' '' 'Fale com o suporte.' > "$dir/01-entrar.md"
    : > "$dir/img/01/entrar.webp"
}

# audit CASE: the exit status, then the lines the audit prints about images.
audit() {
    local out status
    out="$(cd "$WORK_DIR/$1" && node "$AUDIT" --manual manual --image-format webp 2>&1)"
    status=$?
    printf 'exit %s\n' "$status"
    printf '%s\n' "$out" | grep 'imagem' | sed 's/^[[:space:]-]*//'
}

manual clean
expect "a manual whose only image is cited passes" \
    "exit 0" \
    "$(audit clean)"

manual chapter
: > "$WORK_DIR/chapter/manual/img/01/velho.png"
expect "an uncited image of another format in img/NN/ fails" \
    $'exit 1\nmanual/img/01/velho.png: imagem fora do formato img/NN/slug.webp' \
    "$(audit chapter)"

manual img-root
: > "$WORK_DIR/img-root/manual/img/velho.png"
expect "an image left in img/, outside a chapter folder, fails" \
    $'exit 1\nmanual/img/velho.png: imagem fora do formato img/NN/slug.webp' \
    "$(audit img-root)"

manual manual-root
: > "$WORK_DIR/manual-root/manual/velho.png"
expect "an image left in the root of the manual fails" \
    $'exit 1\nmanual/velho.png: imagem fora do formato img/NN/slug.webp' \
    "$(audit manual-root)"

manual uncited
: > "$WORK_DIR/uncited/manual/img/01/sobra.webp"
expect "an uncited image of the right format in img/NN/ fails as uncited" \
    $'exit 1\nmanual/img/01/sobra.webp: imagem que nenhum capítulo cita' \
    "$(audit uncited)"

manual nested
mkdir -p "$WORK_DIR/nested/manual/img/01/antigas" "$WORK_DIR/nested/manual/.cache"
: > "$WORK_DIR/nested/manual/img/01/antigas/tela.webp"
: > "$WORK_DIR/nested/manual/.cache/tela.png"
expect "an image in a subfolder fails, one in a dot folder is left alone" \
    $'exit 1\nmanual/img/01/antigas/tela.webp: imagem fora do formato img/NN/slug.webp' \
    "$(audit nested)"

if [[ $failures -gt 0 ]]; then
    echo "$failures case(s) failed"
    exit 1
fi
