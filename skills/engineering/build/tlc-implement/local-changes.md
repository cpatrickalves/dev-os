# Local changes

What Dev-OS changed in this copy of `tlc-implement`, one entry per change. Upstream:
`metadata.source` in `SKILL.md`. This file exists only here, so a sync never touches it.

The exact diff is `git diff 7fb1e5e -- skills/engineering/build/tlc-implement` until the first
sync; `7fb1e5e` is the unchanged upstream copy.

## After a sync

`sync-third-party-skills.sh --apply` merges upstream into these files. Then:

1. Run `python3 scripts/selftest.py`. Every change below names its line in the output; a `BROKEN`
   or a missing line means the merge lost the change.
2. For each entry, read **Drop when**. If upstream now does the same, take upstream's version and
   delete the entry.
3. Update `metadata.local_changes` in `SKILL.md` to match what is left.

## 1. `proofs.md` stands over documentation commits

- **What**: `validate_verification.py` accepts a `proofs.md` written at an ancestor of `HEAD`,
  with a WARN, when every path changed since is documentation (`*.md` or under `docs/`) that no
  line of `checks.md` cites. Upstream fails on any `HEAD` other than the one in `proofs.md`.
- **Why**: a documentation commit after `check_proofs.py` made the gate fail until the proofs ran
  again, which takes up to 20 minutes on a feature with browser proofs.
- **Where**: `scripts/validate_verification.py`: `_is_doc`, `_cited`, `_docs_only_since`, the
  `**HEAD**` branch of `_check_with_proofs`, and the header comment.
- **Test**: `selftest.py`, line `proofs.md stands over uncited docs, not over a cited doc or code`.
- **Since**: 2026-11-15, made in the installed copy; recorded here on 2026-11-30.
- **Drop when**: upstream lets `proofs.md` stand over documentation commits.

## 2. `screens.md` stands over documentation commits

- **What**: the screens verdict in `screens.md` stands, with a WARN, under the same rule as
  change 1. Upstream counts every path outside `.specs/` as code changed after the judged `HEAD`.
- **Why**: the Docs Audit stage of the `tlc-dev-flow` workflow commits documentation after the
  last screens round. Upstream's rule left the final gate red on every feature with captures, or
  spent round 2, the last one, on a commit that draws no screen.
- **Where**: `scripts/validate_verification.py`: `_screens_verdicts` takes `warnings` and calls
  `_docs_only_since`; its call in `_check_feature`; the header comment. Depends on change 1.
- **Test**: `selftest.py`, line `a screens verdict stands over uncited docs, not over a cited doc`.
- **Since**: 2026-11-30.
- **Drop when**: upstream exempts documentation in the screens check.
