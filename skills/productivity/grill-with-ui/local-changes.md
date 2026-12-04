# Local changes

Changes Dev-OS made to the scripts of this copy of `grill-with-ui`, one entry each. The upstream
is in `metadata.source` in `SKILL.md`. Only this copy has this file, so a sync never touches it.
Changes made before this file existed (the port range, the restyled page, the `/fonts/` route) are
summarized only in `metadata.local_changes`.

## After a sync

`sync-third-party-skills.sh --apply` merges upstream into these files. Then:

1. Run each entry's **Test**. Upstream's `test/` folder is not copied, so the tests are manual.
2. For each entry, read **Drop when**. If upstream now does the same thing, take its version and
   delete the entry.
3. Update `metadata.local_changes` in `SKILL.md` to match the entries that remain.

## 1. `serve` listens on the LAN by default

- **What**: without `--host`, `serve` listens on all interfaces and prints the LAN URL with its
  `?t=` token, just as `--lan` does upstream. With no LAN IPv4 interface it falls back to
  loopback and says so on stderr. A new flag, `--local`, keeps the server loopback-only.
  `--lan` still exists and fails when there is no LAN interface. Passing more than one of
  `--lan`, `--local` and `--host` is an error. `SKILL.md` Start steps 3–5 run `url --all` and
  print both URLs; Resume step 4 warns that the LAN token changes on every `serve`.
- **Why**: on the remote development machine the page is answered from another machine on the
  office network (for example `http://mldev.tce.pa:4700/?t=…`). Upstream needed `--lan` on
  every grill, which the agent left out unless asked.
- **Where**: `server.mjs`: the usage header, the comment above `lanIPv4All`, and the host choice
  at the start of `cmdServe`. `SKILL.md`: Start steps 3–5, Resume step 4, and Wait mode.
- **Test**: in a scratch `GRILL_HOME`, `new` a session, then check each case:
  - `serve --detach` followed by `url --all` prints two URLs. The LAN URL answers 200, the same
    URL without `?t=` answers 403, and loopback answers 200.
  - `serve --detach --local`: `ss -ltn` shows `127.0.0.1:<port>` only.
  - `serve --lan --local` and `serve --local --host 127.0.0.1` both exit 2.
  - In `unshare -rn`, plain `serve` warns and serves on loopback, and `serve --lan` exits 2.
- **Since**: 2026-12-04.
- **Drop when**: upstream makes the LAN the default, or offers a setting for it.
