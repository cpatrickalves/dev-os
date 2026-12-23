---
name: adlc-setup
description: Prepare a project for the ADLC (Agentic Development Life Cycle) flow (adlc-plan, adlc-implement, adlc-code-review, adlc-retro), once per project and again when this skill changes. Installs the skills, workflows, plugins and MCP servers the flow needs, creates AGENTS.md, records the issue tracker and domain docs, and sets up or audits the deterministic checks (lint, format, types, tests, lockfile, build, hooks, CI) and CODING_STANDARDS.md, for Python and TypeScript, new or existing.
argument-hint: "[optional: audit | install | agents | python | typescript | hooks | ci | standards]"
disable-model-invocation: true
metadata:
  version: "2.1.0"
  reference: "Matt Pocock, 'Fixing the PR Bottleneck' (AI Engineer Paris 2025): https://ai.engineer/talks/LlgiOCmFG_w-youtube-40c0a903db79223717ca"
---

# ADLC Setup

ADLC is the Agentic Development Life Cycle, the flow that takes an issue to a reviewed PR: `/adlc-plan` writes the plan with a person, the `adlc-implement` workflow builds it without questions, with an `adlc-code-review` run between its two runs, and `/adlc-retro` turns a hard session into new checks. This skill gives a project what those steps assume: the tools installed, an `AGENTS.md`, the issue tracker and domain docs on record, and a gate.

Agents write code faster than people review it. Three layers absorb the difference: deterministic **checks** (lint, format, types, tests), **review agents** that apply the team's standards, and a human who reviews only what cannot be undone. Checks cost CPU, not tokens or reviewer attention, so stack many of them; some exist only as **lie detectors** that catch a suite going green for the wrong reason (tautological tests, tests that read source text, mocks that cannot fail).

Every rule this skill meets lands in one place:

- **Mechanical** (a banned API, an import shape, a file location, formatting): a check in the **gate**, `make check`. Building the check beats writing the rule.
- **Judgement** (cross-file consistency, naming in context, module depth): `CODING_STANDARDS.md` at the repo root, the name the reviewers of `adlc-code-review` and the `adlc-retro` skill look for. It holds only what no tool can check.
- `AGENTS.md` / `CLAUDE.md`: **navigation pointers** and the user's standing instructions only. Standards placed there crowd out the implementer, who may or may not read them.

## Scope

Run it once per project, and again when this skill's version is newer than the one in `docs/agents/adlc-setup.md`, the record Step 10 writes. Every step checks what is already there before it writes, so a second run only does what the first one left out or what the new version added. On a re-run, start by telling the user the recorded version, this version (`metadata.version` above) and which steps the record lists as skipped.

`$ARGUMENTS` picks the steps. No argument runs every step.

| Argument | Steps |
|---|---|
| (none) | 1 to 10 |
| `audit` | 1 without installing, then 4; stops there |
| `install` | 1 |
| `agents` | 2, 3, 10 |
| `python` / `typescript` | 4, 5, 6 for that component, 10 |
| `hooks` | 4, 5, 7, 10 |
| `ci` | 4, 5, 8, 10 |
| `standards` | 4, 5, 9, 10 |

## Step 1: Install what the flow needs

Run the bundled detector (read-only) and read its report:

```bash
bash <skill base directory>/scripts/check-flow.sh <project root>
```

It lists the skills, workflows, plugins, MCP servers and CLIs the flow uses, each as *ok*, *outdated* or *missing*, and ends with the commands that install the rest from the Dev-OS clone in `~/dev-os`. Run those commands as printed; each is idempotent. A missing CLI, or a missing skill that comes from another repository (`logbook`, from `second-brain`), is the user's to install: name it and what stops working without it. With `audit`, show the report and install nothing.

Two things the detector cannot see:

- **The tracker's tools.** When the project's issues live in Linear, the `linear` plugin must be installed (`~/dev-os/scripts/install-plugins.sh --only linear`); GitHub Issues needs only `gh`. For another tracker, check that its MCP server or CLI answers, and tell the user when it does not.
- **This session's skill list.** A skill installed now is loaded by the next session. When Step 3 needs `adlc-setup-agent-docs` and it was just installed, read its `SKILL.md` from `~/.claude/skills/adlc-setup-agent-docs/` and follow it.

Done when a second run of the detector prints `# nothing to install`, or each item still missing is named to the user with the reason.

## Step 2: AGENTS.md

`AGENTS.md` is the file every agent in the flow reads first, and `adlc-implement` takes the gate's commands from it. Look at the repo root:

- **Neither `AGENTS.md` nor `CLAUDE.md`**: invoke the built-in `init` skill, which explores the repo and writes `CLAUDE.md`, then `git mv CLAUDE.md AGENTS.md` (plain `mv` when the file is untracked). When `init` cannot be invoked, write `AGENTS.md` yourself with what it would hold: what the project is, the commands to install, run, test and build, and the architecture that takes reading several files to see.
- **Only `CLAUDE.md`**: ask with `AskUserQuestion` whether to rename it to `AGENTS.md` (recommended) or keep it. Step 3 edits `CLAUDE.md` when it exists, so the rename comes first.
- **`AGENTS.md` exists**: keep it. With both files present, change neither name and say so in the report.

Then, in the file that remains:

1. **Standing instructions.** Show `assets/agents-permanent-instructions.md` and ask which of its lines enter the file; skip the question when its first heading is already there. Write the chosen lines in the documentation language (Step 4 says how to find it).
2. **Improve.** When the `claude-md-management` plugin is installed, invoke its `claude-md-improver` skill on the file and apply what the user accepts.
3. **Path-scoped rules.** An instruction that holds for only part of the code goes to `.claude/rules/<name>.md` with `paths:` in its frontmatter, not to `AGENTS.md`: it enters the context only when the agent touches those files.

Done when the root has an `AGENTS.md` (or the `CLAUDE.md` the user chose to keep) that names the project's commands, and the standing instructions are in it or were declined.

## Step 3: Issue tracker and domain docs

Invoke the `adlc-setup-agent-docs` skill and follow it to the end. It asks where issues live and how the domain docs are laid out, writes `docs/agents/issue-tracker.md` and `docs/agents/domain.md`, and adds the `## Agent skills` block to the file from Step 2. `/adlc-plan` and the workflows find the tracker through that block. Skip this step when the block and both files exist and the user does not want to change tracker.

Done when the `## Agent skills` block points at files that exist.

## Step 4: Audit the checks

Run the bundled detector (read-only) and read its report:

```bash
bash <skill base directory>/scripts/audit-checks.sh <project root>
```

Then read `README.md` and `AGENTS.md` / `CLAUDE.md` for two facts the script cannot see: the **documentation language** (every prose file this skill writes uses it, Makefile comments and `AGENTS.md` pointers included) and the **run model** (tools run natively through `uv` / `pnpm`, or everything runs inside Docker Compose).

The catalog:

| Layer | Python | TypeScript | Both |
|---|---|---|---|
| Lint + format | ruff | Biome | `.editorconfig` |
| Types | mypy `strict` | `tsc` strict flags | |
| Tests | pytest + coverage | Vitest + coverage | coverage as a report only |
| Test groups | markers `integration`, `quarantine`; pytest-socket in `test-unit` | projects `unit` / `integration` / `quarantine`; `no-network.ts` | `make test-unit` without network; quarantine out of the gate, reported in CI |
| Lie detectors | `xfail_strict`, `--strict-markers`, `filterwarnings`, PT rules | `noFocusedTests`, `noSkippedTests`, `passWithNoTests: false` | |
| Secrets | | | gitleaks binary (`scripts/install-gitleaks.sh`): staged diff on commit, whole history in `make secrets` and CI; `.env*` in `.gitignore` |
| Lockfile + build | `uv lock --check`; `uv build` for packages | `pnpm install --frozen-lockfile`; `pnpm build` | in `make check`; image build in CI |
| Hooks | pre-commit framework | Husky + lint-staged (TS-only) or pre-commit (mixed) | fast on commit, the gate on push |
| Entry point | | | `make check` (Makefile) |
| CI | | | GitHub Actions, same targets as `make check` |
| Review files | | | `CODING_STANDARDS.md`, `AGENTS.md` pointers |
| Extras | `references/extra-checks.md` | | actionlint, shellcheck |

Done when every catalog row is classified, per component, as *present*, *missing*, or *present with a different tool*. With `audit`, present that gap table with a recommendation per row and stop.

## Step 5: Agree on the plan

Show the gap table, then ask one question at a time with `AskUserQuestion`, only where the audit leaves a real choice:

- **Tool conflicts** (ESLint + Prettier vs Biome, black / flake8 / isort vs ruff, Jest vs Vitest, pyright vs mypy): the conflicts table in `references/existing-projects.md` gives the default for each pair and the migration recipe. Offer that default as the recommended option.
- **Extras**: the tier-1 list from `references/extra-checks.md` as a multi-select. A tier-2 entry only when the audit shows its shape (migrations, generated API types, a bundle budget).
- **Standards in `AGENTS.md` / `CLAUDE.md`**: when the audit counts many standard/convention/always/never/must lines there, list the sections you would move to `CODING_STANDARDS.md` and ask which may move. A rule the user keeps on purpose (a guardrail the implementer must see) stays.
- **Commits** (existing projects): commit as you go, with the automatic fixes in their own commit before any manual change so the review of the real work is not buried under reformatting, or leave everything uncommitted for the user.

New projects have no conflicts and nothing to move: offer the extras and install the full default set.

## Step 6: Install the checks per language

Read and apply the reference for each component in scope: `references/python.md`, `references/typescript.md`. Install dev dependencies with the project's own package manager, so the lockfile stays the source of truth for versions.

Run every check once right after configuring it and record the findings count per tool. In a new project every count is zero. In an existing project:

1. Apply the automatic fixes (`ruff check --fix`, `ruff format`, `biome check --write`), committed on their own when the user chose commits in Step 5.
2. Show the remaining counts and ask: fix now, or baseline and ratchet. `references/existing-projects.md` holds the baseline mechanism and the ratchet for each tool.
3. Run the unit tests without network once: each test that fails for reaching the network gets the `integration` marker (or suffix), and each test the user names as flaky goes to quarantine with an issue. Record both counts.

Done when every canonical command in the language reference exits 0, with each remaining finding fixed or baselined and the before/after counts recorded for the report.

## Step 7: Hooks and the gate

Read `references/hooks-and-makefile.md` and write the hook config and the Makefile targets it lists. The Makefile is the single entry point: hooks and CI call its targets, so what passes locally passes in CI. When a Makefile exists, add the missing targets and keep the working ones.

Install gitleaks before the hooks, as a binary, never through Docker:

1. Copy `assets/install-gitleaks.sh` to `scripts/install-gitleaks.sh` in the project (executable), and set its `VERSION` to the latest release: `gh api repos/gitleaks/gitleaks/releases/latest --jq .tag_name`, without the `v`.
2. Run it on this machine. It downloads the release binary, checks its SHA-256 and installs it in `~/.local/bin`, without sudo. When it warns that `~/.local/bin` is not on `PATH`, tell the user which line to add to their shell profile; do not edit the profile yourself.
3. Confirm with `gitleaks version`. `make setup` runs the same script, so every other clone and CI get the same version.

Done when `make check` runs `lockfile`, `lint`, `typecheck`, `test`, `build`, `lint-infra` and `secrets` for every component, `make test-unit` passes with sockets blocked, and `make setup` installs the locked dependencies (`--locked` / `--frozen-lockfile`) plus both the pre-commit and the pre-push hook, and `gitleaks version` prints the pinned version.

## Step 8: CI

Read `references/ci-github-actions.md` and write `.github/workflows/ci.yml`. When the remote is not GitHub, write the equivalent pipeline for that host and record what you could not verify.

Done when actionlint passes on the workflow.

## Step 9: Repository files

- `.editorconfig` from `assets/editorconfig`, when none exists.
- `.gitignore`: `.env` and `.env.*` ignored, `!.env.example` kept, when the project reads env files.
- `CODING_STANDARDS.md` from `assets/CODING_STANDARDS.md`, in the documentation language. Resolve every `<!-- adapt -->` comment against the audit, delete the sections that do not apply (no API, no frontend), and delete every rule a check now enforces. When the repo already holds standards nobody reads (`CONTRIBUTING.md`, wiki exports, docs), fold their judgement rules into this file.
- `AGENTS.md` / `CLAUDE.md`: edit the file Step 2 left (create `AGENTS.md` when a scoped run finds neither), add these pointers in the documentation language, and move the sections the user approved in Step 5 to `CODING_STANDARDS.md`:

  ```markdown
  ## Checks
  - `make setup` installs the locked dependencies and the git hooks, once per clone.
  - `make test-unit` runs the unit tests without network in seconds; use it while implementing.
  - `make check` runs every automated check (lockfile, lint, format, types, tests, build). Run it before opening a PR; CI runs the same targets.
  - A test that fails without a code change goes to quarantine (`quarantine` marker / `*.quarantine.test.ts`) with an issue, never retried until green.
  - `CODING_STANDARDS.md` holds the coding standards. A review agent applies them; implementation does not need to read it.
  ```

  `adlc-implement` reads this list as the gate's commands. When the repo has a shortcut that skips a check the same tree already passed (a `make check-pre-push`, say), name it in the list beside the command it covers: the workflow runs it in that command's place.

- `README.md`: the setup section tells each contributor to run `make setup`, since hooks live per clone.

Done when `CODING_STANDARDS.md` keeps no HTML comment from the seed and every rule left in it needs judgement.

## Step 10: Verify, record and report

In a run that touched the checks (Steps 6 to 9), run, and paste the relevant output of:

- `make check` (each canonical command when there is no Makefile). It covers actionlint and shellcheck through `lint-infra`.
- `git hook run pre-commit`, which runs the hook the way `git commit` does (it honours `core.hooksPath`, so it proves Husky and pre-commit wiring alike); in pre-commit projects also `uvx pre-commit run --hook-stage pre-push --all-files`.

Write `docs/agents/adlc-setup.md`, replacing the one a previous run left. It is how the next run, on any clone, knows what this one did:

```markdown
# ADLC setup

- Skill version: <metadata.version of this skill>
- Last run: <date>

| Step | Result |
|---|---|
| 1. Flow requirements | installed / already there / missing: <items> |
| 2. AGENTS.md | created / renamed from CLAUDE.md / kept |
...one row per step; a step outside this run keeps the row of the previous record...
```

Commit only what the user approved in Step 5. Finish with the report:

```markdown
## Flow requirements
What Step 1 installed, and what is still missing and why.
## Agent files
What happened to `AGENTS.md`, which standing instructions entered it, and the tracker and domain layout on record.
## Checks installed
| Check | Tool | Runs on commit | Runs on push | Runs in CI | Findings now |
...
## Baselined (existing projects only)
What was suppressed, where, and the ratchet that stops it from growing.
## Tests by group
Unit, integration and quarantined counts; each quarantined test with its issue.
## Moved from AGENTS.md (only when sections moved)
Which sections went to `CODING_STANDARDS.md`, and which the user kept in place.
## Next steps
- Enable branch protection on `main` requiring the CI jobs, after the first run (checks only appear for selection after that).
- Enable GitHub secret scanning with push protection, the layer `--no-verify` cannot skip (whether it is on, or why not).
- Plan the first issue with `/adlc-plan <issue>`.
- Run `/adlc-retro` after a session that was harder than it should have been: it proposes new checks and standards so no review comment is written twice.
- `/create-update-makefile` for the remaining project targets, `/docs-generator` to document the commands.
```
