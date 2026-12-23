# herdr

Layouts for the [Herdr app](https://herdr.dev), a desktop app for terminals and
coding agents, plus [`hccr` and `hccs`](#hccr-and-hccs), zsh functions for the
herdr-core server.
The layouts have nothing to do with Claude Code: `external-mods.yaml`
and the rest of Dev-OS are about Claude Code, while the layouts install into
the Herdr home (`~/.config/herdr-app`, or `%USERPROFILE%\.config\herdr-app` on
Windows). The `HERDR_APP_HOME` env var overrides the default in the install
scripts. From WSL, the Windows Herdr home is reachable at
`/mnt/c/Users/<user>/.config/herdr-app` — editing it from there works, since
Herdr only cares about the files. To run the scripts from WSL against that
home, call the `.ps1` ones through Windows PowerShell
(`powershell.exe -NoProfile -File 'C:\...\tools\sync-from-live.ps1'`): the `.sh`
ones default to the WSL home and, in a checkout made by Git for Windows, fail
on their CRLF line endings (`set: pipefail: invalid option name`).

Each layout is a folder in Herdr's shared-layout format
([herdr.dev/gallery](https://herdr.dev/gallery/)). It mirrors the Herdr home
(`layouts/`, `mods/`, `themes/`, `backgrounds/`, ...) and has a `RECIPE.md` that
another agent can rebuild it from.

| Layout | What it is |
|---|---|
| [`nightgrid/`](nightgrid/) | Tokyo Night over a paper grid ([herdr-van](https://github.com/VanKurnia/herdr-van) based), with a Files / Changes / Notes panel, a status bar and Settings + Add machine in the sidebar |

## Usage

Each layout comes with its own scripts in `tools/`:

```sh
<layout>/tools/install.sh           # repo -> Herdr home (macOS / Linux)
<layout>/tools/sync-from-live.sh    # Herdr home -> repo, after editing live
```

On Windows, use `install.ps1` and `sync-from-live.ps1` (`pwsh -File ...`).

- **Install by copying, never symlinking.** Herdr's asset loader doesn't follow
  symlinks, so icons and backgrounds go missing.
- **Edit in the Herdr home, version here.** Herdr applies edits live. Once it looks
  right, run `sync-from-live` and commit.
- **Don't commit screenshots from real sessions.** This repo is public, and
  `herdr-app shot` captures space names and terminal contents.

## Suggested: match Claude Code to nightgrid

Optional, and separate from the layout: nothing below goes into the Herdr home.
A layout only styles Herdr itself, so a Claude Code session in one of its
terminals keeps its own colours. Three Dev-OS pieces make that session look
like the rest of the window:

- the [`skins`](https://github.com/hellosverre/claude-skins) mod, which restyles
  the Claude Code transcript;
- the `nightgrid` skin in [`configs/claude-skins`](../configs/README.md):
  `tokyo-night` with the secondary text and the table zebra set to the colours
  of the nightgrid theme;
- the [`quiet-edits`](../plugins/quiet-edits/) mod, which folds the diff under
  `Edit`, `MultiEdit` and `Write` rows and the output under `Bash` and
  `PowerShell` rows until the row is opened. It needs `skins`.

Run the steps where Claude Code runs (inside WSL if that is where you start
it), with Dev-OS cloned at `~/dev-os`. They write to `~/.claude`:

1. Install the two mods. Pick `skins` and `quiet-edits` in the picker:

   ```sh
   ~/dev-os/scripts/manage-mods.sh install
   ```

2. Open Claude Code once, so `skins` writes its store file, then close every
   Claude Code session.
3. Import the skin and the settings:

   ```sh
   ~/dev-os/scripts/import-skins.sh
   ```

   This adds the `nightgrid` skin and applies `prefs.json`, which selects it
   and replaces this machine's `skins` settings. To keep your settings, run it
   with `--no-prefs` and pick the skin in `/skin` afterwards. If a `nightgrid`
   skin already exists and differs, `--overwrite` replaces it.
4. Start a new Claude Code session: `skins` reads its store when a session
   starts.

[`configs/README.md`](../configs/README.md) has the details of the import, and
`~/dev-os/scripts/manage-mods.sh uninstall` removes the mods.

## hccr and hccs

`hccr.zsh` defines two zsh commands, and their helpers, for machines that run
herdr-core (`hc`), the server the Herdr app connects to:

- `hccr <name> [claude args...]` opens Claude Code with
  `--remote-control --name <name>` in a herdr-core terminal and names the
  Herdr tab `<name>`. Inside a Herdr tab (`HC_TERMINAL_ID` set) it runs there;
  over plain SSH it creates a terminal with the labels the app uses
  (`herdr.space`, `herdr.tab`) and attaches to it. If a terminal with that name
  is already live (after a core restart, `--keep` leaves a shell there), it says
  so: attach to it and run the command inside.
- `hccs <org>-<product> [claude remote-control args...]` starts a Remote
  Control server for the current folder, `claude remote-control --name
  <org>-<product>-server --spawn=same-dir`, in the same kind of terminal and
  tab as `hccr`. `hccr` opens one session; the server takes many, started from
  claude.ai or the app. The `-server` suffix (not doubled when given) tells
  servers from sessions in Claude's list. If a server with that name is
  already running for this user, in any terminal, it prints its PID, and on
  Linux its folder and the `hc attach` command, and starts nothing.
  `--spawn=same-dir` is left out when the arguments bring their own `--spawn`,
  `--continue` or `--session-id`. The first run in a folder asks to trust it
  and to enable Remote Control; answer in that terminal. To detach and leave
  the server running, press `Ctrl+\`.
- `_hc_tab_name <terminal> <name> [wait]` is their helper. `hc` has no command
  to rename a tab: the app keeps tab names in the core's `herdr-app` document
  (`spaces[].tabs[].name`), so it reads and writes that document over
  `hc connect` (`doc.get`, `doc.set`, retrying on a version conflict). A tab
  the app has not registered yet is waited for up to `wait` seconds. An OSC
  title escape does not rename the tab: the app ignores the terminal's title.

`setup-hccr.sh` makes `~/.zshrc` source the file from `~/dev-os`, so a
`git pull` updates the functions. Run it once per machine:

```sh
~/dev-os/herdr/setup-hccr.sh            # back up ~/.zshrc, then change it
~/dev-os/herdr/setup-hccr.sh --dry-run  # show the change only
```

- It removes any `hccr` or `_hc_tab_name` defined in `~/.zshrc` itself (with
  the comment lines right above it), so the versioned copy is the only one,
  and writes a marked `source` block at the end, replacing an older one.
  Running it again changes nothing.
- Requires `zsh`, `python3` and `hc` on the PATH.
- `_hc_tab_name` writes a document the app treats as its own. Written against
  herdr-core 0.1.17; if a later version changes that document's shape, the
  function needs to follow.

`scripts/check.sh` parses `hccr.zsh` with `zsh -n` and `setup-hccr.sh` with
`bash -n`, and `scripts/tests/hccs.test.sh` runs both commands against fake
`hc` and `claude`.
