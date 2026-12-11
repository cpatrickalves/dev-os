# Local changes

Changes Dev-OS made to the body of this copy of `code-review`, one entry each. The upstream is in
`metadata.source` in `SKILL.md`. Only this copy has this file, so a sync never touches it. The
rename to `matt-code-review` is recorded only in `metadata.local_changes`.

## After a sync

`sync-third-party-skills.sh --apply` merges upstream into `SKILL.md`. Then:

1. Run each entry's **Test**.
2. For each entry, read **Drop when**. If it holds, take upstream's text and delete the entry.
3. Update `metadata.local_changes` in `SKILL.md` to match the entries that remain.

## 1. The setup skill it names is `/adlc-setup-agent-skills`

- **What**: the sentence that tells the user which skill records the issue tracker names
  `/adlc-setup-agent-skills` instead of `/setup-matt-pocock-skills`.
- **Why**: Dev-OS copies the setup skill under that name and no longer installs upstream's, so
  the upstream name would send the user to a skill that is not on the machine.
- **Where**: `SKILL.md`, the paragraph after the two axes.
- **Test**: `grep -c setup-matt-pocock-skills SKILL.md` prints 0.
- **Since**: 2026-12-11.
- **Drop when**: Dev-OS goes back to installing upstream's `setup-matt-pocock-skills`.
