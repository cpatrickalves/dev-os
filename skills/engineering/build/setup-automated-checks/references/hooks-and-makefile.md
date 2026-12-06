# Hooks and the Makefile entry point

## Which hook runner

| Project | Runner | Why |
|---|---|---|
| Python, or Python + TypeScript | **pre-commit framework** | One config at the root covers both components plus actionlint and shellcheck; runs through `uvx`, no global install |
| TypeScript only | **Husky + lint-staged** | No Python on the machine; the ecosystem's default, which the team already knows |

Both follow the same split: **pre-commit** runs only on staged files and finishes in seconds (lint + format, whitespace, secrets); **pre-push** runs the whole gate (`make check`). A pre-commit that takes a minute gets bypassed with `--no-verify`, and a bypassed hook protects nothing.

Project tools (ruff, mypy, Biome, pytest, Vitest) run through the project's own package manager (`uv run`, `pnpm exec`), never through a mirror repo with its own `rev`: the hook then runs the exact version in the lockfile, the same one CI runs. Mirror repos are only for tools the project does not depend on (pre-commit-hooks, actionlint, shellcheck).

## pre-commit framework (`.pre-commit-config.yaml` at the repo root)

```yaml
default_install_hook_types: [pre-commit, pre-push]
default_stages: [pre-commit]

repos:
  - repo: https://github.com/pre-commit/pre-commit-hooks
    rev: ""   # filled by: uvx pre-commit autoupdate
    hooks:
      - id: trailing-whitespace
      - id: end-of-file-fixer
      - id: check-yaml
      - id: check-toml
      - id: check-json
      - id: check-merge-conflict
      - id: check-added-large-files
      - id: detect-private-key

  - repo: https://github.com/rhysd/actionlint
    rev: ""
    hooks:
      - id: actionlint

  - repo: https://github.com/shellcheck-py/shellcheck-py
    rev: ""
    hooks:
      - id: shellcheck

  - repo: local
    hooks:
      # ---- secrets: the binary scripts/install-gitleaks.sh installed, same version as make secrets and CI ----
      - id: gitleaks
        name: gitleaks (staged diff)
        entry: gitleaks git --pre-commit --redact --staged --verbose
        language: system
        pass_filenames: false
      # ---- Python (adapt the directory; drop --directory at the root) ----
      - id: ruff-check
        name: ruff check (fix)
        entry: uv run --directory api ruff check --fix --exit-non-zero-on-fix
        language: system
        types_or: [python, pyi]
        pass_filenames: false
      - id: ruff-format
        name: ruff format
        entry: uv run --directory api ruff format
        language: system
        types_or: [python, pyi]
        pass_filenames: false
      # ---- TypeScript (mixed repos) ----
      - id: biome
        name: biome check (fix)
        entry: pnpm --dir web exec biome check --write --no-errors-on-unmatched --files-ignore-unknown=true
        language: system
        files: ^web/
        types_or: [ts, tsx, javascript, jsx, json, css]
        pass_filenames: false
      # ---- full gate before push ----
      - id: make-check
        name: make check
        entry: make check
        language: system
        pass_filenames: false
        always_run: true
        stages: [pre-push]
```

`pass_filenames: false` with `--directory` / `--dir` is simpler than translating staged paths into component-relative paths, and ruff and Biome are fast enough to scan the component. `--exit-non-zero-on-fix` makes the commit fail after ruff rewrote files, so the author re-stages and sees what changed.

Then:

```bash
uvx pre-commit autoupdate          # fills every rev with the latest tag
uvx pre-commit install             # installs both hook types (default_install_hook_types)
uvx pre-commit run --all-files     # first run: proves the config, applies fixes everywhere
```

## Husky + lint-staged (TypeScript-only repos)

```bash
pnpm add -D husky lint-staged
pnpm exec husky init               # creates .husky/pre-commit and the "prepare": "husky" script
```

`.husky/pre-commit`:

```sh
pnpm exec lint-staged
command -v gitleaks >/dev/null 2>&1 || { echo "gitleaks not found: run make setup"; exit 1; }
gitleaks git --pre-commit --redact --staged --verbose
```

`pnpm install` installs the Husky hooks but not gitleaks, so the guard turns a bare "command not found" into the fix. (Translate the message to the documentation language.)

`.husky/pre-push`:

```sh
make check
```

`package.json`:

```json
{
  "lint-staged": {
    "*.{ts,tsx,js,jsx,json,jsonc,css}": "biome check --write --no-errors-on-unmatched --files-ignore-unknown=true"
  }
}
```

Husky v9 hook files need no shebang. `prepare` runs on `pnpm install`, so every clone gets the hooks; CI sets `HUSKY=0` or runs `pnpm install --frozen-lockfile --ignore-scripts` to skip them.

## Makefile targets

Follow the `/create-update-makefile` format (`.PHONY` first, `help` default target with the awk block, `##@` sections, `## ` comment on every target, tab indentation). Add this section to an existing Makefile; create the file with `help` plus this section when there is none.

```makefile
##@ Qualidade de Código
# lint, typecheck e test não alteram arquivos; format ALTERA.
# Fluxo: make format && make check && git commit

check: lockfile lint typecheck test build lint-infra secrets ## Roda todas as checagens (o mesmo que a CI)

lockfile: ## Confere que os lockfiles batem com os manifestos
	cd api && uv lock --check
	cd web && pnpm install --frozen-lockfile

lint: ## Lint e formatação — não altera arquivos
	cd api && uv run ruff check . && uv run ruff format --check .
	cd web && pnpm lint

format: ## Formata e aplica correções automáticas — ALTERA arquivos
	cd api && uv run ruff check --fix . && uv run ruff format .
	cd web && pnpm format

typecheck: ## Verifica tipos (mypy strict, tsc)
	cd api && uv run mypy .
	cd web && pnpm typecheck

test: ## Testes unitários e de integração, com cobertura (fora a quarentena)
	cd api && uv run pytest -m "not quarantine" --cov --cov-report=term-missing
	cd web && pnpm test

test-unit: ## Só os testes unitários, sem rede: o ciclo rápido durante a implementação
	cd api && uv run pytest -m "not integration and not quarantine" --disable-socket --allow-unix-socket -q
	cd web && pnpm test:unit

test-quarantine: ## Testes em quarentena (instáveis); só relatório, não bloqueia
	cd api && uv run pytest -m quarantine || [ $$? -eq 5 ]
	cd web && pnpm test:quarantine

build: ## Build de produção, o mesmo artefato que o deploy usa
	cd web && pnpm build

lint-infra: ## actionlint nos workflows e shellcheck nos .sh
	docker run --rm -v "$(CURDIR):/repo" -w /repo rhysd/actionlint:<exact version> -color
	docker run --rm -v "$(CURDIR):/mnt" koalaman/shellcheck:<exact version> $$(git ls-files '*.sh')

secrets: ## gitleaks em todo o histórico do git (segredos já commitados)
	gitleaks git --redact --verbose .

##@ Setup
setup: ## Instala dependências e os git hooks
	cd api && uv sync --locked
	cd web && pnpm install --frozen-lockfile
	./scripts/install-gitleaks.sh
	uvx pre-commit install
```

Keep only the lines for components that exist. `build` holds only components with a build step: a published Python package adds `cd api && uv build`; an app deployed as an image adds nothing here, because CI builds the image (`ci-github-actions.md`) and a Docker build is too slow for the pre-push gate. `setup` uses `--locked` / `--frozen-lockfile` so a fresh clone installs exactly the lockfile or fails, never a silently re-resolved set; whoever changes a dependency runs `uv lock` / `pnpm install` on purpose and commits the lockfile. Comment language follows the project's documentation language (the example is Portuguese because the reference format is). `lint-infra` runs the tools through their official Docker images with exact versions, so nothing needs a global install; when the project forbids Docker in hooks, install `actionlint` and `shellcheck` locally and call them directly.

Resolve `<exact version>` with `gh api repos/rhysd/actionlint/releases/latest --jq .tag_name` and `gh api repos/koalaman/shellcheck/releases/latest --jq .tag_name`.

### gitleaks: installed as a binary

gitleaks runs as a native binary, never through Docker, at one pinned version everywhere: the hook, `make secrets` and CI. `scripts/install-gitleaks.sh` (copied from the skill's `assets/install-gitleaks.sh`) downloads that version from the GitHub release, verifies its SHA-256 against the release's checksums file, and installs it in `~/.local/bin` (no sudo); it does nothing when the version is already on `PATH`. `make setup` runs it, so every clone gets the binary with the hooks. To upgrade, change `VERSION` in the script, in its own commit.

The hook scans only the staged diff (seconds); `make secrets` scans the whole history, which catches a secret committed with `--no-verify` or before the hook existed.

### Secrets: what gitleaks catches and what it does not

gitleaks matches known token formats (cloud keys, GitHub / Stripe / Slack tokens, private keys, JWTs) plus a generic high-entropy rule. A `.env` holding real API keys is blocked; one holding a short, low-entropy password (`DB_PASSWORD=app123`, a password inside `DATABASE_URL`) usually passes. Keep `.env` and `.env.*` in `.gitignore` with `!.env.example`, and say in the report that the hook is a net, not a guarantee.

A secret it finds in history is already leaked: rotate it first, then add the finding's fingerprint (printed in the report) to `.gitleaksignore` so the scan goes green. Never ignore a fingerprint whose secret was not rotated.
