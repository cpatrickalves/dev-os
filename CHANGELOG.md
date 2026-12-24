# Changelog

All notable changes to this project are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Added

- `software-factory/claude-project-setup.md`: how to run the ADLC flow in
  claude.ai project threads over Remote Control: machine and server setup,
  naming, project instructions, and what to ask at each step.

- `/adlc-project-instructions` 1.1.0 (`skills/engineering/build/`, global):
  writes the project instructions of a claude.ai project whose repository
  follows the ADLC flow. It fills the template, now in the skill's
  `assets/template.md`, from the repo, the tracker and Notion, and asks only
  what is missing. The template runs refining, planning and implementing in
  one thread each; closing and the retrospective (3b and 3c) stay in the
  implementation thread.

- `/simple-project-instructions` 1.1.0 (`skills/productivity/`, global):
  interviews the user, in 7 questions at most, and writes the project
  instructions, a setup checklist and the first request of a claude.ai project
  that does not follow the ADLC flow, with or without a repository. It covers
  threads in the cloud and on a machine with a Remote Control server, and picks
  the server's `worktree` or `same-dir` mode.

- `hccs <org>-<product>` in `herdr/hccr.zsh`: starts a Remote Control server
  (`claude remote-control --name <org>-<product>-server --spawn=same-dir`) for
  the current folder in a herdr-core terminal, with the Herdr tab named after
  it, and refuses to start a second server with the same name. Machines that
  ran `setup-hccr.sh` get it with a `git pull`. `scripts/tests/hccs.test.sh`
  covers it and `hccr`.

- `/adlc-setup` 2.0.0 prepares a project for the whole flow, once per
  project and again when the skill changes. Before the checks it now installs
  what the flow needs (its `scripts/check-flow.sh` lists the skills,
  workflows, plugins, MCP servers and CLIs, and prints the Dev-OS commands
  for what is missing), creates `AGENTS.md` (from `/init`, or by renaming
  `CLAUDE.md`) with the standing instructions of
  `assets/agents-permanent-instructions.md`, and runs
  `adlc-setup-agent-docs`. It ends by writing `docs/agents/adlc-setup.md`
  with its version and each step's result, which is how a later run knows
  the setup is behind the skill. New arguments: `install` and `agents`.

- `adlc-setup-agent-docs` (`skills/engineering/build/`, global, 1.0.1) and
  `/adlc-retro` (`skills/engineering/code-review/`, global, 1.0.1):
  third-party copies of Matt Pocock's `setup-matt-pocock-skills` and `retro`,
  renamed and without `agents/openai.yaml`. The first also lost `disable-model-invocation`, so `/adlc-setup`
  can invoke it. Both left the `mattpocock-skills` entry of
  `external-skills.yaml`.

- `--only a,b,c` in `import-skills.sh`, `import-workflows.sh`,
  `install-plugins.sh`, `install-external-skills.sh` and `install-mcps.sh`:
  selects the named entries without the interactive picker, and fails on a
  name the list does not have. `/adlc-setup` installs through it.
  `sync-third-party-skills.sh` takes it too, among the skills with upstream
  changes.

- `sync-third-party-skills.sh --apply` ends each skill with the tracked files
  outside its folder that name it (`CHANGELOG.md` left out): the workflows,
  skills and docs to check against what upstream changed.

- `scripts/tests/`: tests of a script's functions, one
  `<script>.test.sh` that sources the script, run by `check.sh`. The first
  covers `sync-third-party-skills.sh`: the frontmatter writer, the `SKILL.md`
  merge and the list of files that name a skill.

- `software-factory/`: my development flow, step by step (setup, project
  planning, task planning, the run of `tlc-spec-lean-workflow`, retro and the
  periodic reviews), with the skill, workflow or plugin behind each step and
  an inventory of where each one lives in Dev-OS. It replaces the Notion
  block the flow was documented in.

- `external-mcps.yaml` and `scripts/install-mcps.sh`: a catalog of MCP
  servers, added with `claude mcp add`. Remote servers only, without headers.
  A server whose URL is already connected under another name (a claude.ai
  connector, a plugin) is skipped. First entry: `context7`.

- `external-skills.yaml`: `tlc-tickets`, `tlc-prd`, `domain-analysis`,
  `codenavi` and `legacy-migration-planner` in `tlc-skills`,
  `improve-codebase-architecture` in `mattpocock-skills`, and the new entry
  `bm-skills` (`bm-prd-creator`). `external-plugins.yaml`: `linear`. All are
  cited by the flow in `software-factory/`.

- `scripts/build-plugin.sh`: builds the claude.ai plugin of
  `knowledge-distiller` from its `SKILL.md`, as
  `dist/knowledge-distiller-<version>.zip`. The copy drops
  `disable-model-invocation`, which the claude.ai upload may refuse. The zip
  is uploaded by hand. Requires `zip`.

- `tlc-spec-lean` (`skills/engineering/build/`, global): third-party copy of
  the Tech Leads Club skill at 3.2.0, unchanged. It is the skill upstream
  keeps working on; `tlc-plan` and `tlc-implement` stay for the features
  already planned with them.

- `tlc-spec-lean-workflow` (`workflows/`, 1.0.0): takes a plan approved in
  `tlc-spec-lean` to a reviewed PR. Build slice by slice, one review by a
  fresh agent with the skill's fixed prompt, one fix pass, PR,
  `code-review-flow`, PR fixes, docs audit, and a gate that runs the
  repository's own test, build and lint commands at the final `HEAD`. It
  has no Verifier rounds, no screens rounds and no `check_proofs.py`: the
  skill dropped `checks.md` and the proofs. Every run that opened a PR ends
  with one comment on it: the gate result, what was fixed, what was not and
  why, and each decision left for the user.

- `/tlc-spec-lean-plan` (`skills/engineering/build/`, global, 1.0.0): plans an
  issue with `tlc-spec-lean`. It reads the issue, its comments and the issues
  linked to it and saves them in `request.md`. With the plan presented it
  asks whether to grill it (`grill-with-docs` or `grill-with-ui`) or approve;
  on approval it hands over the `Workflow({...})` command that starts
  `tlc-spec-lean-workflow`.

- `tlc-plan` and `tlc-implement` (`skills/engineering/build/`, global):
  third-party copies of the Tech Leads Club skills, so Dev-OS can change them
  and still take upstream versions with `sync-third-party-skills.sh`. They
  left the `tlc-skills` entry of `external-skills.yaml`, which would install
  the upstream version over the copy.

- `talk-digest` (`skills/learning/talk-digest/`, user-invoked): turns an
  automatic talk transcript into a short PT-BR record for later reference.
  It labels each argument as fact, opinion or bet, lists the gaps (claims
  without evidence, unfinished reasoning, unintelligible passages) and
  highlights what serves the reader's stated goal. Transcript correction and
  fidelity rules follow `knowledge-distiller`.

- `matt-code-review` (`skills/engineering/code-review/`, global): third-party
  copy of Matt Pocock's `code-review`, renamed so it does not clash with the
  built-in `/code-review`. `code-review-flow` (1.0.1) runs it as the
  `matt-code-review` reviewer.

- `herdr/hccr.zsh` and `herdr/setup-hccr.sh`: the `hccr <name>` zsh
  function (Claude Code with `--remote-control --name <name>` in a herdr-core
  terminal) now also names the Herdr tab `<name>`, through its helper
  `_hc_tab_name`, which writes the tab's name into the core's `herdr-app`
  document since `hc` has no rename command. `setup-hccr.sh` makes `~/.zshrc`
  source the file, replacing a copy pasted there by hand. `check.sh` parses
  `herdr/*.zsh` with `zsh -n` and `herdr/*.sh` with `bash -n`.

- `usage-meter` and `next-steps` mods (`plugins/usage-meter`,
  `plugins/next-steps`, in `external-mods.yaml`), both from
  [hamzafer/claude-code-mods](https://github.com/hamzafer/claude-code-mods)
  at commit `7e60143` (MIT, `LICENSE` kept in each folder). `next-steps` is a
  copy of 0.3.0 (its `bands.ts` was dropped later, see Changed): after each turn, 2 or 3 likely next prompts above
  the prompt, drafted with `1` to `3` and dismissed with `0`. `usage-meter` is
  a restyled fork of 0.1.1: instead of block bars and the session's cost it
  draws a row of pills in the Tokyo Night colors of `nightgrid`, `Model`, `Ctx Used`, `Session` (the 5-hour
  window, amber from 75% and red from 90%) and `Reset` (its countdown); the 7-day
  window joins only once it runs high. The readings, the toasts past 90% and
  the band order (dropped later, see Changed) are upstream's. From 0.3.0 the row sits under the prompt, in
  the footer where a status line would, and `position: above` puts it back in
  the band over the prompt, two empty rows below the transcript. From 0.4.0
  the pills are flat, side by side and tinted, to match herdr's straight
  lines: each pill's text is its color, over that color at 25% on the theme's
  background, and an empty row parts them from the footer's hint line. Its
  `caps: round` option adds powerline pill ends (they need a Nerd Font). From
  0.5.0 the model pill carries the effort, `Model: Opus 5.5 (medium)`: the
  level the main loop's last model request asked for, read from `turn.step`,
  so it shows from the session's first message and follows `/effort` at the
  next one.
- `quiet-edits` mod (`plugins/quiet-edits`, in `external-mods.yaml`): in the
  terminal, the diff under an `Edit`, `MultiEdit` or `Write` row is folded away
  while the row is closed, and the `skins` mod's `▸` on the row opens it. A
  failed edit and the full transcript (ctrl+o) still show everything. It
  depends on `skins@hellosverre-mods` and leaves the diff alone while `skins`
  is missing or off; `marketplace.json` allows that cross-marketplace
  dependency. From 0.2.0 it folds the output under a `Bash` or `PowerShell`
  row the same way: `skins` already hides the output of a command it can tell
  only reads, and shows a card for every other one (`SP=/tmp/x; git diff
  --stat` has an assignment). A command that failed, was interrupted, timed
  out or went to the background keeps its result.
- `configs/claude-skins` and `scripts/import-skins.sh`: the skins made for the
  `skins` Claude Code mod and the mod's settings, versioned and merged into the
  mod's store on each machine (`--overwrite` replaces a skin that differs,
  `--no-prefs` keeps the machine's settings). First skin: `nightgrid`,
  `tokyo-night` with the secondary text and table zebra of the
  `herdr/nightgrid` theme. `check.sh` validates the folder with the rules the
  mod applies to its store. `configs/README.md` explains the folder.
- `herdr/nightgrid`: a Herdr app layout (herdr-van with a Files / Changes /
  Notes side panel, a transparent status bar and Settings + Add machine in the
  sidebar footer), with copy-based install and sync-from-live scripts for
  macOS/Linux and Windows. `herdr/README.md` explains the folder.
- `scripts/check.sh` and a `.githooks/pre-commit` hook that runs it: validates
  the three YAML catalogs with the install scripts' schema, compiles
  `workflows/*.js`, and runs `bash -n` on the scripts. Enable the hook per clone
  with `git config core.hooksPath .githooks`.
- `setup-automated-checks` skill (`engineering/build/`): sets up or audits a
  project's deterministic checks (ruff, mypy, pytest; Biome, tsc, Vitest; hooks,
  Makefile `check`, GitHub Actions) and the files the review layer reads
  (`CODING_STANDARDS.md`, `AGENTS.md` pointers),
  for new and existing Python/TypeScript projects. Based on Matt Pocock's
  "Fixing the PR Bottleneck" talk; ships an `audit-checks.sh` detector.
- `manage-mods.sh` and the `external-mods.yaml` catalog: install/update or
  uninstall Claude Code mods. Entries: `savvy-progress`, `filetree`, `reflect-mod`, `skins` and the
  builtin `cc-plugin-you-should-know` (builtin mods are enabled/disabled, not installed).
- `tlc-skills` entry in `external-skills.yaml`: seven Tech Leads Club skills
  (`tlc-spec-lean`, `tlc-discover`, `technical-design-doc-creator`,
  `security-threat-model`, `the-fool`, `the-judge`, `demo`), installed globally
  for Claude Code only.
- `tlc-playwright` entry in `external-skills.yaml`: the Tech Leads Club
  `playwright-skill`, installed per project.
- `show-me` skill (`learning/`): a third-party copy of the HumanLayer skill,
  installed globally and kept current with `sync-third-party-skills.sh`.
- `grill-with-ui` skill (`productivity/`): a third-party copy of Jason Ku's
  skill that runs a grilling interview on a local browser page (plain Node, no
  dependencies), installed globally. Only the runtime files are copied; kept current with
  `sync-third-party-skills.sh`. Adapted to review documents: it takes one or
  more plans, docs or issues, writes `.grills/<slug>-grill.md`, applies the
  decisions back to the reviewed documents (asking before rewriting an issue or
  PR), and writes the ADRs you pick. Brought closer to Matt Pocock's
  `grill-with-docs`: it asks the whole frontier per round, sends fact lookups
  to background subagents, writes terms to `GLOSSARY.md` as they settle, and
  probes edge cases and claims against the code (through `domain-modeling`).
- `tlc-dev-flow` workflow: implements an approved `tlc-plan` plan end to end.
  `tlc-implement` builds it, the PR is reviewed by `code-review-flow` with the
  plan, `tlc-implement` applies the accepted findings, and the docs are
  audited. `code-review-flow` takes `plan: "auto"` to find the feature plan in
  `.specs/features/*/plan.md` by the issue ID.
- `sync-third-party-skills.sh`: reports which third-party skills have upstream
  changes since `metadata.last_synced`, shows the upstream diff, and with
  `--apply` merges it in (three-way, per file) and bumps `last_synced`.
- `create-update-user-manual` skill (`engineering/documentation/`), installed
  globally: creates or updates a product's user manual, with chapters by user
  journey, screenshots regenerated by one command, an `audit_manual.mjs` checker
  for links and images, a mirrored manual test script and, when it makes sense,
  the manual rendered inside the application.

### Changed

- `/adlc-project-instructions` 1.5.0: the instructions it writes now tell the
  coordinator to post the link of a stage's session in the project conversation
  when it opens the thread, so the user can follow the workflow's phases. A
  project with no restrictions no longer gets a "Restrições: nenhuma" line.

- `/adlc-project-instructions` 1.3.1 and `/simple-project-instructions` 1.2.0:
  the instructions they write now tell the coordinator to suggest the next step
  in one line when a stage or task ends, to wait for the user's request before
  starting it, and to suggest nothing when no next step is clear.

- `/adlc-plan` 3.3.0: always tries the AskUserQuestion menu before the
  approval, falls back to a message with the three options when it fails, and
  takes only option 3, chosen after the three were shown, as the approval.
  The template of `/adlc-project-instructions` 1.2.0 tells every stage to
  follow its skill step by step and to try a step before replacing it.

- `adlc-retro` 1.1.0 loses `disable-model-invocation`, so a claude.ai project
  thread can run it at the end of the implementation. Its description limits
  the use to a request of the user.

- `adlc-plan` 3.2.0 and `post-merge-cleanup` 1.2.0 lose
  `disable-model-invocation`, so a session started by another agent, such as
  a claude.ai project thread, can invoke them. Their descriptions now limit
  the use to a request of the user: the first moves the issue to In Progress
  and the second deletes branches.

- `adlc-implement` 4.1.0 accepts, from the Logbook stage, a link to a Notion
  entry as well as the path of a file: the `logbook` skill installed may be
  another one with the same name that writes to Notion.

- `import-skills.sh` skips a skill whose destination is a symlink, as
  `update-all.sh` already did: it comes from another clone, and copying would
  overwrite it and write into that clone.

- `adlc-implement` 4.0.0 runs in two Workflow calls instead of nesting
  `adlc-code-review` through `workflow()`. The first run stops after the PR
  and returns, in `next`, the `adlc-code-review` call and the call that
  relaunches `adlc-implement` with the review's result in `args.code_review`
  and `resumeFromRunId`; the second run goes on from PR Fixes. Auto mode
  accepts a Workflow call only with every value written out, and Claude Code
  2.1.347 blocked the nested call, which carried the PR link computed by the
  run (setur, DEV-341). `/adlc-plan` 3.1.1 says the command it hands over
  starts the first of the three calls; `/adlc-setup` 2.0.4 and the comments
  of `adlc-code-review` 3.2.1 drop the nested call.

- `/adlc-plan` 3.1.0 writes what only a person can close in a new section of
  the plan, `## Human tasks`, between `## Criteria` and `## Out of scope`,
  one line per task with its owner, the moment and where the result goes. A
  screen behind the login of an outside service, an approval or a result
  that exists only once the PR is open is no longer an EARS criterion: no
  agent of the build or of a review can close one, and each review returned
  a finding nobody could fix. A plan with no such task has no section, and
  `validate_plan.py` accepts the section as it is.
- `adlc-implement` 3.3.0 reads `## Human tasks` in its first step and opens
  one `action` item per task, with the origin "Plano, Human tasks", before
  the build, so the tasks are in the summary however the run ends. When the
  plan has tasks, the build, the fix pass and PR Fixes are told to leave
  them undone and out of the items they return, and the reviewer's prompt
  gains one sentence: a task still undone is neither a finding nor a note.
- `adlc-code-review` 3.2.0: with a `tlc-spec-lean` plan, the reviewers are
  told that a task of `## Human tasks` still undone is not a finding.
- `tlc-plan-view` 1.4.0 shows `## Human tasks` after the criteria, one item
  per task, and `build.mjs` checks each line as a literal.
- `create-update-user-manual` 1.2.0: the update flow compares the project's
  copy of `audit_manual.mjs` with the skill's before running the audit, so a
  fix made in the skill reaches a project that already copied the script.

- `sync-third-party-skills.sh --apply` keeps the `metadata` entries Dev-OS adds
  to a `SKILL.md` (`last_synced`, `local_changes`, `source`, and `version` when
  upstream has none) out of the merge, and puts each back after the entry it
  followed. An upstream version bump no longer conflicts with them, and the
  version is set to upstream's even when the body has a conflict.

- Output style `Escrita Técnica Clara`: commit messages and PR titles and
  descriptions follow the language of the repository's history; the rules
  still apply in that language.

- `tlc-spec-lean` 3.4.0, synced from upstream (`32147a0`), unchanged. The
  reviewer opens `review.md` with `verified_sha`, the commit it reviewed,
  and a fix pass that committed code adds `fix_pass_sha` under it. The skill
  only writes the two lines: a pull request hook may check them, and Dev-OS
  has none.
- `adlc-implement` 3.1.0 follows `tlc-spec-lean` 3.4.0. The reviewer's
  prompt, a copy of the skill's, asks for the `verified_sha` line. In a
  repository that tracks `.specs/`, the fix pass commits `fix_pass_sha` in a
  commit of its own that touches only `review.md`. PR Fixes, Docs Audit and
  the gate repair still commit after `fix_pass_sha`, so the hook the skill
  suggests would refuse every PR of this workflow; the code review and the
  gate cover those commits. `/adlc-plan` did not change: the plan format is
  the same as in 3.3.0.
- `adlc-setup-agent-docs` 1.1.0, synced from upstream (`dc4eb4d`): a legacy
  `CONTEXT.md` is offered the rename to `GLOSSARY.md` only when it is a
  glossary of domain terms, and a chosen `AGENTS.md` or `CLAUDE.md` that is a
  symlink is edited at its target. The wayfinder's resolved tickets go under
  the map's `## Decisions so far` heading.
- `matt-code-review` 1.2.0, synced from upstream (`665a2d0`): the briefs of
  the two sub-agents lost the 400-word limit.
- `adlc-code-review` 3.0.1 no longer tells the two `matt-code-review` parts
  that the 400-word limit does not apply to them: the skill dropped it.
- `adlc-implement` 3.2.0 changes what a user pending item carries and when
  one is opened. Each item an agent returns says what the code does today in
  its scenario (`current`, shown as `**Hoje:**` between the case and the
  recommendation), and the recommendation says what it changes from there.
  Two stages that ask for the same thing become one item: the key is the
  plan criterion (`criterion`) or the finding of the same report, the text of
  the later stage stays, `source` lists both origins, and the earlier `what`
  is kept under it. Two items of one stage are never merged. The fix pass
  classifies each reviewer note and returns the ones that describe something
  the application's user sees or suffers as `judgement` items, with the
  origin "Review, nota"; it still fixes no note.
- `adlc-code-review` 3.1.0: each `user_questions` entry carries `current`
  and `criterion`, and the final report shows what the code does today
  between the case and the recommendation.
- `playwright-expert`, synced from upstream (`8c285cb`), still 1.1.0 as
  upstream: the frontmatter names the official docs and the Playwright
  version the skill was written against, and the reference table points at
  the docs for what the skill does not cover.

- The flow's steps share the `adlc-` prefix (Agentic Development Life Cycle). Renamed:
  `/setup-automated-checks` to `/adlc-setup` (now global),
  `/tlc-spec-lean-plan` to `/adlc-plan` (3.0.0), the workflow
  `tlc-spec-lean-workflow` to `adlc-implement` (3.0.0) and the workflow
  `code-review-flow` to `adlc-code-review` (3.0.0). Nothing else changed in
  the three renamed without new steps. `update-all.sh` only updates what is
  installed under the same name, so on a machine that has the old names, remove them and
  import the new ones by hand. Entries below this one
  keep the names of their time.

- `matt-code-review` 1.1.2 names `/adlc-setup-agent-docs` as the skill
  that records the issue tracker (`local-changes.md`).

- `tlc-spec-lean-workflow` 2.1.1: shorter runs. The command list leaves out
  a command another one already runs (a `check` that calls `lint` and `test`)
  and takes the PR checks the `AGENTS.md` lists. `red_before` comes from the
  CI result on the base commit, and the base only runs what the CI does not
  cover. Build, Fix Pass and PR Fixes run only the test of what changed while
  working, and the full list once at the end of the step. Every step that
  runs the list uses the repository's own shortcut for a tree that already
  passed, when the `AGENTS.md` documents one, and the gate report shows the
  command as it ran. In the DEV-370 run (setur), 174 of 197 minutes went to
  repeating the full suite.
- `code-review-flow` 2.4.0 describes the feature plan as a `tlc-spec-lean`
  plan: the contract names `Must never` and `Answers`, and the
  `**Settled mid-build:**` line is read from the plan itself, where
  `tlc-spec-lean` keeps it, not from a `checks.md`.
- `tlc-spec-lean-workflow` 2.0.1 and `tlc-plan-view` 1.3.1 name only
  `tlc-spec-lean`: a plan from another skill is planned again there.
- `matt-code-review` 1.1.0, synced from upstream (`793bb19`): the review
  covers the changes since the fixed point with `git diff --merge-base`,
  which includes uncommitted work, plus the untracked files. It compared only
  the commits up to `HEAD`.
- `tlc-spec-lean` 3.3.0, synced from upstream (`a716115`), unchanged. The
  plan records what must never happen and the third-party behavior it relies
  on, and quotes the user's replies under `## Answers`. A plan with a
  third-party write or a one-way door is broken by a fresh sub-agent before
  the user sees it. The review compares each capture row by row and reports
  as a finding only what a probe confirmed; the fix pass turns each probe
  into a test. The skill no longer writes `request.md`.
- `tlc-spec-lean-workflow` 2.0.0 follows `tlc-spec-lean` 3.3.0. The reviewer
  gets the skill's new prompt and reads the request from
  `captures/issue.md`, where `/tlc-spec-lean-plan` saves it. The run stops
  before building without that file, or without the plan's
  `**Break the plan:**` line: the break round runs in the planning session,
  because a workflow agent cannot start a sub-agent. The fix pass turns each probe into a
  test, and the reviewer's notes, which it does not fix, are listed in the
  PR comment. A plan approved in 3.2.0 is planned again in 3.3.0.
- `/tlc-spec-lean-plan` 2.0.0 saves the issue, its comments and the linked
  issues in `captures/issue.md`, named in the plan's `## Sources`, and gives
  that file to the skill's break round as the request. It no longer writes
  `request.md`.
- `tlc-plan-view` 1.3.0 shows what `tlc-spec-lean` 3.3.0 added to the plan:
  one item per `Must never` and `External behavior` row, the
  `**Break the plan:**` line and the `## Answers` replies. `build.mjs`
  checks them as literals, and a finding the break round kept without
  changing the plan is a pending decision. A plan without those sections
  builds as before.

- `grill-with-ui` 1.4.0: `serve` listens on the LAN by default and prints
  the LAN URL with its `?t=` token, so the page can be answered from another
  machine on the network without asking for `--lan`. With no LAN interface it
  falls back to loopback. `--local` keeps the server loopback-only. The change
  is recorded in the skill's new `local-changes.md`, and
  `docs/grill-with-ui-remote.md` covers the LAN URL.

- `knowledge-distiller` 2.0.0: the document is always delivered in the chat,
  never saved to a file by the skill, and the skill is invoked only as
  `/knowledge-distiller` in Claude Code (`disable-model-invocation: true`).
  The `description` is shorter and in PT-BR.

- `/tlc-spec-lean-plan` 1.1.0 records in the logbook where the work stands,
  at the two points where a session ends: when the plan is first presented
  (the plan's path and an open item to approve it) and at the hand over (the
  plan approved and an open item to start the workflow, with the command).
- `tlc-plan-view` 1.2.2 names `tlc-spec-lean` beside `tlc-plan` as the
  skill whose `plan.md` it reads; the two write the same sections, and the
  build script is unchanged.
- `import-skills.sh` installs `tlc-spec-lean` globally, like the other tlc
  skills.
- `tlc-dev-flow` 2.3.0 returns `incomplete`, the stages that gave no result.
  When there is one, the first pending item says to resume the run with
  `resumeFromRunId`, and the manual items of those stages stay as the way out
  in another session. The stages with an outside effect say what to do on a
  second run: PR updates the open PR, PR Fixes edits its comment, the gate
  keeps a comment it already left for the same `HEAD`, and the fix stages
  report from the commit range, not from what the agent did this time.
- `tlc-dev-flow` 2.3.0 rewrites the stage prompts. Docs Audit calls
  `docs-generator` in its commit-scoped mode over the feature's commits, with
  no step that waits for a user. Implement ends on a `check_proofs.py` result
  a plan with captures can reach. PR lists its steps in the order they run.
  The screens round 2 defers to the skill's "The second round" section, which
  keeps its regression check. One instruction for `check_proofs.py`, with the
  20-minute wait, serves every stage that runs it.
- `tlc-dev-flow` 2.3.0 records the lessons in an agent of their own after a
  green gate, only when a Verifier returned a finding. They were a last step
  of the gate agent, with no field in its result.

- `tlc-dev-flow` 2.2.0 gives the screens a round 2 only when PR Fixes or the
  Docs Audit changed code. A commit that only changes documentation no check
  cites no longer spends the round, because the Dev-OS copy of `tlc-implement`
  (1.3.0) keeps the screens verdict over it. With the upstream
  `tlc-implement` installed, such a commit turns the final gate red again.
- `tlc-dev-flow` 2.2.0 checks the working tree in a stage of its own before
  Implement. The check used to be the first step of the Implement prompt, so
  an Implement that restarted after a stall stopped on its own leftovers.
  When the tree is dirty and the feature already has a `checks.md`, the
  pending item says to commit the leftovers as WIP on the feature branch.
- `tlc-implement` 1.3.0 (Dev-OS copy): `validate_verification.py` keeps the
  screens verdict of `screens.md` when every path changed since the judged
  `HEAD` is documentation (`*.md` or under `docs/`) that no line of
  `checks.md` cites, with a WARN. The copy also carries the same rule for
  `proofs.md`, made in the installed copy on 2026-11-15 and now versioned.
- A third-party skill whose scripts or references Dev-OS changed keeps a
  `local-changes.md` beside its `SKILL.md`: one entry per change with what,
  why, where, the test that covers it and when to drop it, plus what to check
  after a sync. `tlc-implement` is the first one.

- `tlc-dev-flow` 2.1.0 runs the Docs Audit before the Re-verify, and the
  screens get their round 2 when either PR Fixes or the Docs Audit committed
  outside `.specs/`. `validate_verification.py` counts every such file as
  code, so a docs-only commit after the last screens round left the final gate
  red on every feature with captures. Once round 2 is spent, a later commit
  still goes to the user as a screens review.
- `tlc-dev-flow` 2.1.0 and `code-review-flow` 1.2.0 set `effort` on every
  agent: `high` for the stages that judge (Verifier, screens sub-agent,
  reviewers, Final Review), `medium` for the stages that build or fix
  (Implement, fixes, gate repair, Docs Audit) and for PR, Gate and the
  consolidation, `low` for the report and the logbook. Before, a stage on
  a model other than the session's ran at that model's saved `/effort` level,
  which differs per machine. The `ultrathink` keyword left the Final Review
  prompt.
- `tlc-dev-flow` 2.1.0 passes the absolute `tlc-implement` path the Implement
  stage returned to the later prompts, in place of the `<skill-dir>`
  placeholder each agent resolved again, and requires in the schemas every
  field the script reads (`captures_published`, `gate_output`, the gate's
  `head`, `applied`, `rejected`, `docs_updated`).

- `tlc-dev-flow` 2.0.0 returns a short result that opens with `user_actions`:
  every decision, judgement or manual action only the user can take, each with
  `kind`, `what`, `scenario`, `recommendation` and `source`. The script fills
  the list itself where it already knew the pending item (screens that still
  differ after round 2, checks no Verifier judged, a PR without captures, a red
  gate, a stage that did not finish), and the Final Review, PR Fixes and the
  gate repair return their own items in their schemas. The detail of each
  phase moves to a markdown report in `.claude/runs/<feature>-<head>.md`,
  which opens with "O que depende de você"; the result keeps the PR link, the
  gate state, `report_path`, the report paths of the review and
  `gate_commands`, the exact lines to re-run the gate. An early stop now
  returns the same shape with `status: "stopped"` instead of throwing. Before,
  the result passed the size the task notification delivers, so the pending
  decisions were cut or buried in per-phase summaries.
- `code-review-flow` 1.1.0: the Final Review returns `user_questions`, the
  questions only the user can answer, each with a concrete scenario and a
  recommendation, and the result carries them right after `pr`.

- `tlc-dev-flow` 1.7.0 writes the PR title and body with the `pr-description`
  skill, under the repository's PR conventions where the two differ. A diff
  that creates or changes a screen puts captures in the body, using the
  `<capture>.running.png` files already saved at the verified HEAD; where to
  publish them comes from the repository's conventions, or else from the
  skill's screenshots section. Before, the PR stage added captures only when
  the repository asked for them, so a feature with 21 captures on disk opened
  its PR with none and nobody was told. A PR without captures now says why in
  the body, the log warns when the feature has screens, and the result carries
  `captures` right after `pr_url`. PR Fixes republishes captures the same way.

- `tlc-dev-flow` 1.6.0 sends a fresh Verifier back over a check that a
  Verifier failed and the author then fixed, in Verify Fixes and in Re-verify.
  Before, the fix was accepted on the author's word: the row in `## Checks`
  kept its "no" and the gate passed on the commit in `Closed`. The author
  returns those checks in `checks_refixed`, the Verifier rewrites their rows,
  and the rounds share the limit of 2 extra rounds with `checks_added`; past
  it, the old verdict stays and the log says so. The Gate stage and the gate
  repair now run `check_proofs.py` in the background and allow it 20 minutes,
  since a foreground command dies at 10 and left the gate red with no cause.

- Matt Pocock's skills are installed through `npx skills` instead of the
  `mattpocock-skills` plugin, which always installs every skill: the
  `mattpocock-skills` entry moved from `external-plugins.yaml` to
  `external-skills.yaml` (global) with twelve chosen skills. `grill-with-ui`
  (1.3.3) and `setup-automated-checks` (1.0.1) name `domain-modeling` and
  `/setup-ts-deep-modules` without the plugin prefix.

- `next-steps` and `usage-meter` tests follow Claude Code 2.1.323, where
  `next(e)` in an `AbovePrompt` hook answers an opaque `{ type: 'engine', ref }`
  and the engine stacks each mod's band itself. The band order file
  (`claude-code-mods/bands.json`) no longer moves bands across mods, so both
  mods drop upstream's `hooks/bands.ts`: each returns its band above `rest`
  (what the engine draws there). They no longer match upstream's file layout.
- `knowledge-distiller` 1.2.0 is a rewrite of the skill's text, about a third
  shorter, meant to keep the document it produces. The "Checklist final" is
  gone: its 16 questions repeated the rules, and step 7 of the process now
  rereads the document against each rule section. Steps 4, 6 and 7 gain a
  completion criterion, and step 1 separates the noise. The document template
  keeps only the skeleton; counts and formats live in "Ganchos de encoding".
  The reading order for the human reader and the four-layer list are cut from
  "Papel do documento", which is now one paragraph. Prohibitions are reworded
  as the target behavior, and rationale sentences that did not change the
  output are dropped. The delivery rule moves to the top with the same meaning;
  the `description` is unchanged.

- `knowledge-distiller` 1.1.0 adds encoding hooks to the document: relations
  the author states ("Como os conceitos se ligam"), a "Antes de ler" block with
  priming questions, retrieval questions that point to a section without
  answering, and up to 20 unordered keywords. It also explains how the document
  is meant to be read. A new "Ruído e qualidade da transcrição" section drops
  sponsors, subscribe requests and the channel's own promotions, logging them
  under "Omitido do input"; it keeps speech-recognition mistakes apart from the
  author's own errors, fixing only what the input itself settles and listing
  uncertain names and terms under "Grafia a conferir". It never saves to Notion
  unless asked.

- `tlc-dev-flow` 1.3.0 sends a fresh Verifier over the checks the author adds
  while closing findings, in Verify Fixes and in Re-verify. Before, no Verifier
  judged those checks and the final gate failed on their missing rows in
  `## Checks`. The author returns them in `checks_added`, and up to 2 extra
  rounds run; past that, the checks go to `unverified` and the gate comment
  says why. PR Fixes now fixes a documentation-only finding (CHANGELOG,
  `docs/`, README, docstring or comment) without adding a check, since the
  Docs Audit stage reviews documentation afterwards.
- `tlc-dev-flow` 1.2.0 targets the PR base branch named in the repository's
  `CONTRIBUTING.md`, `AGENTS.md` or `CLAUDE.md` when `base` is not passed, and
  falls back to `origin/HEAD` only when none of them names one: the remote's
  default branch does not always receive PRs (default `prod`, PRs into `dev`).
  Before writing the checks, the Implement stage also compares each plan
  criterion with `CONTRIBUTING.md` and refuses the plan, returning it to
  `tlc-plan`, when a criterion contradicts one of its rules.
- `tlc-dev-flow` 1.1.0 runs the `tlc-implement` Verifier as stages of its own
  (#15). Workflow agents have no `Agent` tool, even with `agentType`, so
  `tlc-implement` used to fall back to `self-verified`. Now the Implement stage
  stops once `check_proofs.py` is green; a fresh Verifier, plus the screens
  sub-agent when a criterion cites a capture, judges the work in the new
  Verify stage; and `tlc-implement` closes each finding with its commit in
  `Closed` (Verify Fixes, then screens round 2 when the code changed). After
  PR Fixes, a Re-verify stage sends a new Verifier over only the checks that
  stage added, so the gate finds their rows in `## Checks`. A Verifier that
  fails twice is reported in the PR and leaves the gate red; there is no
  `self-verified` path left.
- `tlc-skills` in `external-skills.yaml` installs `tlc-plan` and
  `tlc-implement` in place of `tlc-spec-lean`. `code-review-flow` now
  describes the plan as a `tlc-plan` plan, with its
  `Surface` and `Differences from the source` sections. For a plan in
  `.../features/<feature>/plan.md`, the reviewers and the Final Review also
  read the `**Settled mid-build:**` line of the `checks.md` beside it and the
  `AD-NNN` decisions in `.specs/STATE.md`. Before, a change the user settled
  during the build was reported as a divergence from the plan.
- `grill-with-ui` serves from a fixed port range (`GRILL_PORTS`, default
  `4700-4704`) before falling back to a random port, so a remote machine needs
  one SSH forward set up once instead of a new one per grill.
  `GRILL_PORTS=0` restores the random port. Setup guide in
  `docs/grill-with-ui-remote.md`.

- `code-review-flow`: the Setup now hands every reviewer the same detached
  worktree at the PR's head, the repository's coding standards
  (`AGENTS.md`/`CLAUDE.md`, `CODING_STANDARDS.md` and the docs they point to),
  the CI result on that commit and the related issues' title, status and
  description. A broken written rule is a finding for every reviewer and a
  valid verdict in the Final Review; the-judge reuses the CI result and only
  runs the checks CI does not cover, in its own worktree; each reviewer keeps
  its scratch files in `/tmp/pr-<n>/<reviewer>/`. Metadata and CI status are
  read from GitHub, GitLab or Azure DevOps (or the host's equivalent CLI/API),
  and GitLab merge request URLs set the report suffix. On PR #22 of
  setur-observatorio-turismo only one of four reviewers had read the coding
  standards, four reviewers made four copies of the repository, and the-judge
  rebuilt the stack to repeat checks CI had already passed.
- `README.md`: the mods table lists the eight mods of `external-mods.yaml`
  again; it still showed only `savvy-progress`, which the catalog no longer has.
- `herdr/nightgrid`: the status bar shows the focused terminal's folder (its
  last 3 segments) between the machine and the branch, and terminal text sits
  60px from the pane's side borders instead of 5px, and 30px from its top and
  bottom instead of 2px. `herdr/README.md` notes
  how to reach the Windows Herdr home and run the sync script from WSL.
- `grill-with-ui`: page restyled with the cpatrickalves.com visual identity (Gelo
  palette, square plates, Outfit and Martian Mono served locally from
  `fonts/`). Also fixes the sideways scroll at 390px.
- Catalog schemas moved into `load_plugins_catalog`, `load_skills_catalog` and
  `load_mods_catalog` (`common-functions.sh`), shared by the install scripts and
  `check.sh`.
- `dev-flow` and the README no longer state how many
  reviewers `code-review-flow` runs; only its own `meta` does.
- `code-review-flow` workflow (and so `dev-flow`):
  `the-judge` joins as a 4th reviewer, in report-only mode. The Setup already
  resolves the PR (GitHub or Azure DevOps), so the reviewer skips the skill's
  `gh` steps (fetching and posting the review), runs the repo checks in a
  temporary worktree at the PR head, and writes its findings to the report.
- `code-review-flow` workflow: the Setup finds the PR's issue, detects the
  project's tracker (Linear, Plane, GitHub Issues, Jira, Azure Boards), and saves
  the issue with all its comments once; every reviewer and the Final Review read
  it. It now takes `args: {pr, issue, plan, called_by}`, where `issue` pins the
  issue, `plan` is a plan path or `"auto"`, and `called_by` names the calling
  workflow in the reviewer evaluation.
- `dev-flow` workflow: its Code Review runs `code-review-flow` as a sub-workflow
  instead of a copy of it. PR Fixes applies the findings that the Final Review
  marked valid, and the reviewer evaluation comes from `code-review-flow`.
- Third-party skill `metadata.source` values normalized to GitHub `tree/` URLs
  or gist `#file-` URLs. `ai-agent-security-analysis` and `claude-security-review`
  now cite their inspiration in `metadata.reference` and are no longer synced.
- `pr-review-to-subtasks` now installs globally into `~/.claude/skills/`.
- `code-review-flow` workflow: a new Setup step resolves the PR once (branches,
  base/head/merge-base SHAs, saved diff) and every reviewer reviews that exact
  commit. Final Review checks whether the PR moved and judges findings against
  the new head when it did.
- `pr-security-review` renamed to `claude-security-review`, since its rubric
  comes from Claude Code's bundled `/security-review`. In `code-review-flow`
  and `dev-flow` the reviewer keys for the Claude-derived reviewers are now
  `claude-code-review` and `claude-security-review`.

### Removed

- `dev-flow` workflow: no longer used; `tlc-spec-lean-workflow` (2.0.2) no
  longer points to it for plans that did not come from `tlc-spec-lean`.
  `update-all.sh` does not delete an installed asset whose source left the
  clone: remove `~/.claude/workflows/dev-flow.js` by hand.
- `andrej-karpathy-skills` from `external-plugins.yaml`: no longer used. An
  installed copy stays until `claude plugin uninstall
  andrej-karpathy-skills@karpathy-skills`.
- `tlc-plan`, `tlc-implement` and the `tlc-dev-flow` workflow (issue #25):
  `tlc-spec-lean` and `tlc-spec-lean-workflow` replace them, and upstream
  works only on `tlc-spec-lean`. `update-all.sh` does not delete an installed
  asset whose source left the clone: remove `~/.claude/skills/tlc-plan/`,
  `~/.claude/skills/tlc-implement/`, `~/.claude/workflows/tlc-dev-flow.js`
  and the same two skill folders in a project's `.claude/skills/` by hand.
- `claude-security-review` reviewer from `code-review-flow` (and so from
  `dev-flow`), which now run 4 reviewers. Across 22
  reviewed PRs it found no accepted issue that another reviewer had not also
  found.
- `claude-security-review` skill: it was no longer used by any workflow and
  proved ineffective on its own.
- `frontend-code-review` skill and the `frontend-code-reviewer` agent that
  required it: neither was used.
- `/pr-review-workflow` skill: `code-review-flow` already reviews the PR and
  writes the report that `/pr-review-to-subtasks` takes.
- `html-it` skill. `code-review-flow` now renders the final review's HTML
  version with `html-anything`.
- `ce-code-review` skill, and with it the `ce-code-review` reviewer from
  `code-review-flow` (and so from `dev-flow`), which now run 3 reviewers.
- `compound-engineering` plugin from `external-plugins.yaml`, and the
  `ce-code-simplicity-reviewer` agent copied from it.
- `filetree` mod from `external-mods.yaml` (and its row in the README's mods
  table): it is no longer installed by `manage-mods.sh`.

### Fixed

- `scripts/check.sh`: the script tests run without the git variables a hook
  exports. In a commit made from a worktree, a test that builds a repository
  wrote its files over the index of that commit, which removed almost every
  file of Dev-OS, and set `core.bare = true` in the clone.

- `audit_manual.mjs` (`create-update-user-manual` 1.2.0) let an image file
  pass when it sat outside `img/NN/`, in `img/` or in the root of the
  manual: it only listed the chapter folders. It now walks the whole manual
  folder, dot folders and `node_modules` left out, and fails every image no
  chapter cites, with "imagem fora do formato img/NN/slug.<ext>" for one
  outside a chapter folder or in another format. `check.sh` runs the new
  `scripts/tests/audit-manual.test.sh`.
- `sync-third-party-skills.sh --apply` reported `last_synced set` without
  writing it when the merge left a conflict inside the frontmatter, which
  happens whenever upstream bumps `metadata.version`. It now writes the key
  through the conflict markers, and reports an error for a key it could not
  write.
- `code-review-flow` 2.4.2: the counts in the Final Review summary came from
  the report writer, who got them wrong and corrected itself mid-sentence. The
  script now counts them from the verdicts.
- `tlc-spec-lean-workflow` 2.0.3: the Logbook step reported "did not commit"
  for a logbook that git ignores, which read as a pending item. Its summary
  now says only what went into the entry.
- `tlc-dev-flow` 2.3.0: the screens review went missing when PR Fixes also
  added a check, repeated on every extra Verifier round, and left out the
  rows that differ when round 2 ran in Re-verify. It is now one pending item,
  with the rows.
- `tlc-dev-flow` 2.3.0: after a gate repair that ended red, the result kept
  the `HEAD` and the output from before the repair.
- `tlc-dev-flow` 2.3.0: a PR Fixes that died after committing skipped
  Re-verify, and its pending item said to apply every fix again. A read of
  the repository now says which commits landed and which checks they added.
- `tlc-dev-flow` 2.3.0: a code review with no Final Review went on with no
  pending item, a pending item raised after the run report was written stayed
  out of the file, and a green run still showed the output of a gate the
  repair had fixed.
- `tlc-dev-flow` 2.3.0: a gate red for a cause the script already knew spent
  a repair on it and repeated the cause in the pending items. The repair is
  told what is already with the user, and the gate item points to those.
- `tlc-dev-flow` 2.3.0: a refused plan always read "change the plan". The
  pending item now follows the cause, and each open question comes as a
  decision with a concrete case.

- `tlc-dev-flow` 2.1.0: a stage whose agent stalls on every attempt, fails its
  schema five times or runs out of budget no longer ends the run with an
  error. `agent()` throws in those cases when awaited directly, so the run
  skipped the report, the logbook and `user_actions`; every call now goes
  through a wrapper that turns the throw into the `null` each stage already
  handles, and the error text goes into the pending item. `code-review-flow`
  1.2.0 does the same for the Final Review and the Review Eval, so their
  failure keeps the reports already written.
- `tlc-dev-flow` 2.1.0: a feature with captures no longer opens its PR as a
  draft for no reason. The `browser` proof stays "not judged (screens.md)" in
  `proofs.md` until `check_proofs.py` runs after the screens sub-agent, and
  nothing ran it; the PR stage now does, before the validator. When the gate
  repair turns a red gate green it takes the PR out of draft, and a PR left in
  draft with a green gate becomes a pending action.
- `tlc-dev-flow` 2.1.0: a final gate that did not finish is reported as not
  finished. The result used to fall back to the gate read when the PR was
  opened and say green.

- `tlc-dev-flow` 1.6.1: the Gate stage and the gate repair wait for
  `check_proofs.py` in the same turn, with a foreground
  `until grep -q '^EXIT=' <file>` loop, instead of waiting for the
  background job's notice. A subagent that ends its turn kills its
  background job, so a Gate agent that only armed a Monitor returned red with
  an empty log and cost an extra repair agent and a second gate.

## [1.0.0] - 2026-10-06

First versioned release. Dev-OS started as a fork of Agent OS and has since
become a personal library of Claude Code assets; this entry summarizes its
state at that point instead of reconstructing the history.

### Added

- Skill library in `skills/` with 50 skills, grouped by activity into
  `claude-code/`, `engineering/` (agents, architecture, build, code-review,
  documentation, git, integrations), `learning/` and `productivity/`.
- `import-skills.sh` with a keyboard picker that lists skills under
  category headers, flattens the categorized tree into `.claude/skills/<name>/`,
  and always installs the skills in `GLOBAL_SKILLS` into `~/.claude/skills/`.
- Sub-agents in `agents/`, imported per project with `import-agents.sh`.
- Multi-agent workflows `dev-flow` and `code-review-flow`, with five reviewers
  and a reviewer effectiveness report, installed globally with
  `import-workflows.sh`.
- Output styles `ELI5` and `Escrita Técnica Clara`, installed globally with
  `import-output-styles.sh`.
- Skill-usage logging hook (`hooks/log-skill.sh`), registered once per machine
  with `setup-skill-hook.sh`.
- Self-hosted plugin marketplace (`.claude-plugin/marketplace.json`) with the
  `thermos` branch-review plugin.
- External catalogs `external-plugins.yaml` and `external-skills.yaml`, read by
  `install-plugins.sh` and the new `install-external-skills.sh`. Both scripts
  update installed entries and fall back to installing the missing ones.
- `CLAUDE.md` and `CONTEXT.md` (domain glossary).

### Changed

- Slash commands became skills with `disable-model-invocation: true`, invoked
  only as `/<name>`.
- Curated assets moved from `.claude/` to root-level folders (`skills/`,
  `agents/`, `hooks/`, `workflows/`, `output-styles/`).
- The project was renamed from `agent-os` to `dev-os`.

### Removed

- The Agent OS standards framework (profiles, standards, `config.yml`,
  `project-install.sh`, `sync-to-profile.sh`) and its changelog.
- The `commands/` folder and `import-commands.sh`.
- `skills-lock.json`.

### Fixed

- `thermos` was installed with the invalid `--scope global`; it now uses
  `user`.

[Unreleased]: https://github.com/cpatrickalves/dev-os/compare/v1.0.0...HEAD
[1.0.0]: https://github.com/cpatrickalves/dev-os/releases/tag/v1.0.0
