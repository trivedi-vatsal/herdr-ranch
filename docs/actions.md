# Ranch Actions (`ranch-actions`)

Saved project commands, run with one click or one key. Each action is a script, inline or a file, that runs in a new terminal tab of the checkout you opened the picker from, or in the background. Rewritten from Quick Actions by Douglas Cunha (MIT, `mods/ranch-actions/LICENSE`).

## Where it shows

- **Dialog**: `mod.open` with `name: "ranch-actions"`. Palette **Ranch Actions** (group Ranch), **Alt+Q** (`layout:ranch` in `keys.json`), or a click on the status icon. 820×640 (`mod.json` `overlay`).
- **Status block**: `ranch-actions-status` in `layouts/ranch.json`, `props: { "part": "status" }`. One icon button: dim normally, the `working` colour while a background job runs. A click opens the dialog. This copy also receives the mod's key commands and watches background jobs.

## Commands (`nextCommand`)

| Command | Who handles it | What it does |
|---|---|---|
| `ranch-actions.open` | status copy | `mod.open ranch-actions` |
| `ranch-actions.run-<id>` | status copy | Runs action `<id>` in the terminal focused now. Bind it in `keys.json`, e.g. `"ctrl-shift-1": "ranch-actions.run-q1abc"`. Commands are handled one at a time, in order. |
| `ranch-actions.up` / `.down` | dialog | Move the selection. Bound by the mod itself (`cx.bind_keys`, context `RanchActionsSearch > Input`) because the search field swallows the arrow keys; bound again whenever `keys()` changes. |

`run-<id>` with an unknown id shows an error toast. An action that needs a question (Ask before run, or any `{ask:…}` in its script) opens a small confirm dialog (640 wide, 340 + 58 per question tall, `props: { confirm: <id>, target }`) instead of running.

## The target

The dialog captures its target when it opens; the status copy captures it when it gets `run-<id>`:

1. the focused terminal (and its folder), else
2. the focused terminal pane of the current tab, else the tab's first terminal pane with a folder.

No terminal → no target: the header says "Open Ranch Actions from a tab with a terminal." and Run shows that error. A tab opened from the dialog always uses the folder the header shows, even if the terminal has `cd`'d since.

Only this computer: a space on another machine gives "This space is on <machine>: Ranch Actions runs on this computer only."

## Storage

- `~/.config/herdr-app/data/ranch-actions.json`: `{ "actions": [ <action> ] }`, pretty-printed, hand-editable. Missing file = empty list. Broken JSON shows the parse error in a red notice above the list, and edits are refused ("Cannot save: …") so the file is never overwritten.
- Writes re-read the file and write with `writeTextFile(path, text, expected)` (up to 3 tries on a concurrent change), then bump shared `ranch-actions.rev`. Every open dialog reloads when `rev` changes.
- `data/ranch-actions/runs/<time>-<slug>.<ext>`: the expanded script of each run. The newest 20 are kept.
- `data/ranch-actions/output/<id>.txt`: the output of an action's last finished background run.
- `data/ranch-actions/scripts/`: where an agent writes a new script file when the action has no file path yet.

### Action

| Field | Values (anything else loads as the default) |
|---|---|
| `id` | `[a-z0-9-]{1,24}`, else a new `q…` id |
| `name` | string |
| `icon` | one of zap, play, terminal, refresh, download, package, git-branch, sparkles, code, gear, globe, server, file-terminal, folder, trash (default zap) |
| `source` | `inline` (default) or `file` |
| `script` | inline text |
| `file` | script path, `~` = home |
| `where` | `tab` (default) or `background` |
| `confirm` | `true` = ask before run |
| `filter` | "Only in" text |
| `pinned` | `true` = favourite, listed first |
| `shell` | `auto` (default), `bash`, `python`, `node` |
| `updatedAt` | ms timestamp of the last save |

Unknown fields are kept on save.

## Shared keys

| Key | Value |
|---|---|
| `ranch-actions.rev` | time of the last save of the list |
| `ranch-actions.jobs` | `{ <action id>: job }`: the last background run of each action. Job: `{ status: "running" \| "ok" \| "failed" \| "stopped" \| "timed out" \| "lost", name, address, started, ended, code, reason, stopping?, timedOut?, ending? }` |

## The list (dialog)

- Header: actions icon, **Ranch Actions**, and the target ("~/path · branch", "Reading the terminal…", or the error). **New** button and × (closes).
- Search field (focused on open) filters by name, case-insensitive. Favourites first, then saved order. ↑/↓ move the selection (wraps, scrolls into view), Enter runs the selected row. A click on a row selects it and gives the keyboard back to the search.
- No match: "No action has this name." Footer: "↑ ↓ select · Enter run · Esc close".
- Empty list: "No actions yet", **Add 2 examples** (saves *Show Git status* `git status --short --branch`, icon git-branch, and *DDEV project details* `ddev describe`, icon server, both New tab) and **New action**.
- Row: icon tile, name, and chips: script (file name, or "N lines"; plus the shell when not Auto), where (new tab / background), "asks first" (Ask before run or an inline `{ask:…}`), the Only-in parts, every key bound to `ranch-actions.run-<id>` in `keys()`, and the last background run (status, click → output).
- Row buttons: **Run** (or **Output** while it runs in the background), favourite pin (accent when on), edit, delete (first click turns it red with "Click again to delete", second click deletes the action and its job record).
- An action whose Only-in does not match the target is dimmed and its Run is disabled, tooltip "Runs only in: …".
- Esc closes the dialog.

## Running

1. If the action asks first (Ask before run, or `{ask:…}` in the script text, file scripts included), the dialog switches to the confirm view; otherwise it runs at once.
2. Prepare: read the script (a missing file: "The file … does not exist yet."), refuse an empty one, collect the variables the script uses, check Only in, expand.
3. Write the expanded script to `runs/` and run `<program> <file>`: sh (Auto), bash, zsh (a `.zsh` file on Auto), `python3`, `node`. Auto on a file uses its extension: `.sh .bash → bash`, `.zsh → zsh`, `.py → python`, `.js .mjs .cjs → node`, anything else `sh`.
4. **New tab**: `herdr-app do tab.new {space, folder, name: <action name>, argv}`. Its reply is checked, so a failure shows a toast. The dialog closes. Output stays in the tab.
5. **Background**: `hc run --bg --json --no-parent --no-notify --label ranch-actions=<id> --cwd <folder> -- <argv>`, recorded in `ranch-actions.jobs`, toast "Running in the background.", the dialog goes back to the list. A second background run of the same action while one runs is refused.

Any failure is an error toast titled "Ranch Actions: <name>". Only one run starts at a time from a dialog ("… is still starting").

### Variables

`{folder}`, `{repo}` (git root, empty outside a repo), `{repo_name}`, `{branch}`, `{space}`, `{tab}`, `{terminal}`, `{home}`, `{date}` (YYYY-MM-DD), `{time}` (HH:MM). Each becomes one quoted literal for the script's language: `'…'` for sh/bash/zsh, a JSON string for Python and Node.js. Write `cd {repo}`, not `cd "{repo}"`. Git is only asked for when the script (or a repo-name filter) needs it. Unknown `{…}` text stays as it is. Values are substituted in one pass, so a value containing `{…}` is never expanded again.

`{ask:Label}` / `{ask:Label=default}`: a field in the confirm view, prefilled with the default; each label asked once. In previews without answers, the default (or `<Label>`) shows.

### Only in

Comma, semicolon or newline separated parts, case-insensitive; empty = everywhere. A part with `/` or starting with `~` is a folder: it matches that folder and everything inside it (`*` = one level, `**` = any depth, `?` = one character; a pattern matches the folder or any parent). Anything else is matched (with `*`) against the repository folder name.

### Confirm view

Header "Run <name>?" with where/how it runs. One field per question (first one focused; Enter in a field runs). Then the expanded script. **Cancel** (back to the list, or closes a confirm dialog opened by a key) and **Run** (disabled until the preview is ready and has no error). Without questions, Enter runs. Esc = Cancel.

## Background jobs

- The status copy checks running jobs every 2 s (`hc get <address> --json`). A job whose terminal is gone or carries another `ranch-actions` label is **lost**.
- After 30 minutes a running job is killed and ends **timed out** ("A background job cannot answer a question").
- At the end: the screen text (`hc read --lines 2000`) is saved to `output/<id>.txt`, the terminal is removed (`hc rm`), and a toast says "Done in 12 s", "Stopped after …", or the reason with "Open Ranch Actions to see the output." Failed reasons end with the exit code and the last output line.
- **Output view** (job chip or Output button): status, the live screen while running (re-read every second), the saved file after; the last 600 lines. **Stop** (`hc kill`) while running; **Back** / Esc return to the list.

## The form (New / edit)

Header with back arrow, the icon and the name. Fields:

- **Name** (focused; required).
- **Icon**: the 15 icons.
- **Script**: Inline | Script file. Inline: a code textarea and clickable variable tokens that insert at the cursor (plus `{ask:Name}`). File: a path field (`~` ok) and **Choose…** (system file picker; stored with `~`). Required either way.
- **Write with an agent…**: a panel with "What must the script do, or what must change?", the installed agents (`knownAgents()`, most picked first) and **Start** / Cancel. Start needs a name, a description and an agent. It saves the action as a file action (its file, or `data/ranch-actions/scripts/<name-slug>.<ext>`, with `-<id>` added when another action already uses that path), creates the folder, opens a tab named "Script: <name>" in the target's space (`tab.new` with the agent's `argv` and a task that says to write the file, or to change it when it exists, and explains the language, the variables and the quoting rules), and closes the dialog.
- **Shell**: Auto | bash | Python | Node.js.
- **Preview**: where/how it runs and the expanded script, live as you type; errors (missing file, Only in) in grey or red.
- **Where it runs**: New tab | Background.
- **Ask before run**, **Favorite**: switches.
- **Only in**: text.
- **Key**: the `keys.json` line to bind it (`"ctrl-shift-1": "ranch-actions.run-<id>"`) and the keys bound now.

Footer: the first error (after the first Save), **Cancel**, **Create**/**Save**. Esc = Cancel (back to the list, nothing saved).

## Dropped in the rewrite

- **Demo data and test commands** (`demo.js`; `ranch-actions.new`, `edit-<id>`, `list`, `save`, `demo`, `pin-<id>`, `enter`): only for upstream's screenshots and scripted tests.
- **Windows**: PowerShell shell and `.ps1` runs, Git Bash / Python discovery, BOM files, Temp work folders, backslash paths. This setup is macOS. A saved `shell: "ps"` loads as Auto.
- **Other machines**: copying scripts with `hc put`, probing a remote home, the `{machine}` variable, the agent opening a new local space for a remote space. `hc machine ls` is empty here.
- **Background agent writer**: headless agent flags, work folder, file signature check, copy-back, "Script:" job chips. The agent in a tab does the same job where you can see it.
- **Keybinds mod, Kanban dock, mods-hub off switch, Tools settings** (`keybinds.showMac`, `kanban.panelDialog`, `herdr-mods.disabled`, `ranch-actions.timeoutMin`, `ranch-actions.scriptDir`): none of those mods are installed and nothing sets the settings. Timeout is 30 min, scripts go in `data/ranch-actions/scripts`.
- **Remembered writer agent and placement** (`ranch-actions.agent`, `.writerWhere`): `knownAgents()` already lists the most picked first.
- **Runner heartbeat and last-terminal tracking** (`ranch-actions.runner`, `.target`, the "status item is missing" notice): the ranch layout always has the status block, and the target is read from focus when needed.
- **Job lease** (`ranch-actions.lease`) and the dialog's own job polling: only the status copy watches jobs.
- **Run log** (`data/ranch-actions/run-log.json`): every failure already shows a toast.
- **"The project terminal changed" check** before a run: the run uses the folder shown in the header.
- **Mouse back button** to leave a sub-view: Esc and the back arrow do it.

## Check

`herdr-app check mods/ranch-actions`; `node --test mods/ranch-actions/actions.test.mjs`. Live: **Alt+Q** in a terminal tab, **Add 2 examples**, run *Show Git status*.
