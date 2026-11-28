# Project Search (`ranch-search`)

Search and replace across the project, in the side panel stack next to Files.
Needs [ripgrep](https://github.com/BurntSushi/ripgrep) on the machine searched (`brew install ripgrep`).

## Opening

- **Cmd+Shift+F** (`ranch-search.open`), the search icon in the Files header, or the palette entry **Search in Project**.
- The panel is shown (stack `panel-body` → `search`, panel `panel` revealed) and the query field takes the keyboard with its text selected, so typing replaces it.
- Header **Files** icon returns to the file tree (`back` prop).
- Files' **Find in Folder…** opens the panel with the filters row open and *files to include* set to that folder (`./<folder>`, glob characters escaped), then searches if there is a query.

## Project

- The focused pane decides. A terminal pane: its folder. The editor (`ranch-editor`): the folder of the file it shows (from `ranch-editor.shown`), on that file's machine. A layout terminal block: its own folder and machine. Otherwise the space's folder.
- The project is the git repository that folder is in, else the folder itself. Its root is spelled the way the pane spells it (git resolves symlinks; the panel doesn't), so paths match what Files and the editor use.
- The machine is the space's machine (or the terminal block's): search and replace run there.
- Inside a repository the search runs as you type (150 ms after the last key). Outside one, and in the local home folder even if it is a repo, it runs on **Enter** only.
- When focus moves to another project, the old results are cleared and the new project is searched (if typing-search applies and there is a query).
- The header shows the project name, prefixed with `<machine>:` when remote.

## Fields and options

- **Query** field. Toggles: **Aa** match case, **ab** whole words, **.\*** regex (ripgrep syntax: no lookaround, no backreferences). Toggling re-runs the search and keeps the keyboard in the query.
- Chevron left of the query opens/closes the **replace row** (replace field + Replace All).
- **…** (status line, right) opens/closes the **filters row**: *files to include*, *files to exclude* (comma-separated; `src` and `*.ts` match at any depth, a folder means everything in it, `./src` means the top-level folder), and **Search ignored files too**. Filters and ignored only count while the row is open; the replacement only counts while the replace row is open.
- Always: dotfiles searched, `.git/` never, git-ignored files skipped unless *ignored* is on.
- Fields, toggles, open rows and the query history survive reloads (`localStorage`, written when a search starts and when the panel closes).
- An invalid regex turns the query border red and the status shows `Not a pattern: <ripgrep's reason>`.

## Status line

One line under the fields: `In <project>` with no query, `Press ↩ to search` outside a repo, `Searching…`, `N results in M files`, `No results`, `· there are more` when capped, `· searching…` while a newer search runs, `· ↩ to search again` when the list no longer matches the fields, an error in red, `Replacing… n of m` / `Undoing…` while writing, `No folder to search` when there is none. **Undo replace** button appears after a replace.

## Results

- Grouped by file (sorted by path): file row = fold chevron, name, folder, match count. Match rows show the line around the match (28 chars before, 200 after, tabs/newlines as spaces) with the match highlighted, and the line number.
- With the replace row open, each match shows the old text struck through in red and the replacement in green.
- Caps: 2,000 matches total, 500 matching lines per file; output past 3 MB is cut. Any cap shows `· there are more`. Searches time out after 20 s (`The search took too long: narrow it with a filter`).
- 100 rows are drawn; a **Show more (N rows not shown)** row adds 100 more. Keyboard and F4 movement past the drawn rows extends them.
- Click a match: opens it in the editor with the match selected (`ranch-tabs.open` `{ tab, path, on, select: { line, start, end }, at }` + `run("ranch-tabs.open-file")`); the query goes into history.
- Click a file row: fold/unfold.
- Hover a row: the count / line number is replaced by **Replace** (only if replaceable) and **Dismiss** buttons.
- Drag a row onto a terminal: pastes the file's path.
- Right-click a row: menu with the file (and line) as heading, then the desktop apps from `external-apps.js` (local projects only), **Copy Path**, **Copy Relative Path**, **Copy Line** (match rows), **Replace** / **Replace in File** (when replaceable), **Dismiss**. ↑/↓/Enter/Esc work in the menu.
- **Dismiss** removes a match (or a whole file) from the list until the next search, so Replace All skips it.
- Header: **Search again** (re-runs), **Collapse all / Expand all**, **Clear** (empties the query), **Files** (back).

## Keys

| Key | Where | Action |
|---|---|---|
| Cmd+Shift+F | `layout:ranch` | `ranch-search.open` |
| F4 / Shift+F4 | `layout:ranch` | `ranch-search.next` / `.prev`: next/previous match (wrapping), opened in the editor, from anywhere |
| Alt+Up / Alt+Down | `mod:ranch-search` | `.older` / `.newer`: earlier / later query from history (30 kept; Down past the newest restores what you typed) |
| Down | `mod:ranch-search > Input` | `.list`: keyboard to the results list (cursor on the last row used, else the first) |
| Tab / Shift+Tab | `mod:ranch-search > Input` | `.tab` / `.back-tab`: cycle query → replace → include → exclude (visible fields only) |
| Enter | field | search now, add the query to history |
| Esc | panel | keyboard back to the pane (editor text, or the terminal) |

In the list: Up/Down move (Up from the first row returns to the query), Enter opens a match or folds a file, Left goes to the file row / folds it, Right unfolds, Cmd+Backspace dismisses.

The `Input` keys are installed by `fieldkeys.js` (a field binds Up/Down/Tab itself, so the binding must sit at its depth).

## Replace

- Replacement is computed by ripgrep (`--replace`, so `$1` and `${name}` work in regex mode; in literal mode `$` is literal). ripgrep older than 14 doesn't report replacements: then a literal replacement (or a regex one without `$`) is used as-is and anything else can't be replaced.
- **Replace** on a match, **Replace in File** on a file, **Replace All** (replace row) for every listed match. Replace All asks first through Herdr's `confirm` dialog: `Replace N matches in M files?` with what becomes what. It runs `ranch-search.replace-all`, which only acts if the list is still the one the dialog was about.
- Only allowed while the list is the result of the fields as they are now and nothing is writing.
- Safety: each file is read, every edit is checked against what was searched (same whole line, same match text at the same place) and the file is written only if it is still the text read (local: `writeTextFile` with `expected`; remote: `remote.js`, compare-then-write with `cmp`). A file that changed, vanished, isn't UTF-8 text, or can't be written is left alone and reported in one warning toast. Matches with unmeasurable positions are never replaced.
- A toast says `Replaced N matches in <file | M files>`. The search then re-runs.
- **Undo replace** puts every changed file back to its old text, only where the file is still exactly what the replace wrote. One level; dropped when the next replace starts; not offered if the texts total over 24 MB; lost on reload.

## Remote

Everything runs on the project's machine through `exec(..., { on })`: git, ripgrep, stop, reads (`readTextFile` with `on`), writes (`remote.js`). Desktop-app menu items are local only.

## Stopping a search

One search runs at a time. A newer one stops the running ripgrep (its shell's PID is kept in `$TMPDIR/herdr-ranch-search.<token>` and its children are `pkill`ed), and starts when it ends. A timed-out search is stopped the same way. The panel closing stops it too.

## Layout

`layouts/ranch.json` has two blocks:

1. **search** in stack `panel-body`: the panel, props `{ back: { stack: "panel-body", child: "files" } }`.
2. **search-keys**: zero-height block, props `{ keys: true, show: { stack, child, panel } }`. Draws nothing; always shown, so it receives `ranch-search.open` while the panel is hidden, shows the panel, and leaves an ask so the panel focuses its query. It also adds `search` to Herdr's `workspace.panels` so the tab bar remembers it per space.

## Shared state

| Key | Who | Value |
|---|---|---|
| `ranch-search.ask` | ranch-files, keys copy | `{ query?, folder?, on?, at }`, then `run("ranch-search.open")`. Taken once, ignored after 10 s. `folder` (absolute, on machine `on`) must be inside the project. |
| `ranch-search.request` | menu → panel | `{ op: "app" \| "replace" \| "dismiss", path, id?, app?, at }` |
| `ranch-tabs.open` | panel | file to open, see above |

## Commands

`ranch-search.open`, `.next`, `.prev`, `.older`, `.newer`, `.list`, `.tab`, `.back-tab` (keys.json), `.replace-all` (confirm dialog). Palette: **Search in Project** → `ranch-search.open`.

## Dropped in the rewrite

- `ranch-search.undo` command: nothing bound it; the Undo button stays.
- `to` and `focus` in the ask: nothing sent them.
- `{ root, on }` test props: unused.
- Scroll-to-end auto paging: **Show more** does the same with one click.
- Own confirm dialog (`confirm.js`): Herdr's shipped `confirm` runs `ranch-search.replace-all` instead.
- **Open in Editor** menu item: clicking the row does it.
- Repository cache (60 s): git is asked once per focus change instead.
- Long-line limits: positions are measured for every non-ASCII line (output is capped at 3 MB anyway), and every match keeps its whole line for the replace check.
- "From the editor, a one-line selection becomes the query": `ranch-editor` doesn't send it. The ask's `query` is kept so the editor can (`setShared("ranch-search.ask", { query, at })` + `run("ranch-search.open")`).

## Files

- `main.js`: panel, keys-only copy, menu popup dispatch
- `search.js`: ripgrep args, JSON parse, previews, replace apply (`search.test.mjs`)
- `ops.js`: run/stop ripgrep, replace and undo on disk, menu requests
- `menu.js`: right-click menu
- `remote.js`: remote compare-and-write (copy of `ranch-editor/remote.js`)
- `external-apps.js`, `fieldkeys.js`: shared copies, keep identical
