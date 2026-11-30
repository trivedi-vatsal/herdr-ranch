# Go to File (`ranch-goto`)

Open a project file by typing part of its name (VS Code's Cmd+P). Needs ripgrep on the project's machine.

## Opening and closing

- **Cmd+O** (`mod.open:ranch-goto`) opens a popup at the top of the window (640 wide, up to 80% tall); Cmd+O again or **Esc** closes it. Palette: **Go to File…**.
- The field takes the keyboard (asked again after 600 ms in case it wasn't drawn yet).

## Project

Same as [search](search.md): the focused pane's folder (the editor's: the folder of the file it shows; a terminal block's: its own), on its machine, else the space folder. The project is the git repository around it, else that folder. Header: `Go to File`, then the project name (`<name> on <machine>` when remote).

Files are listed once, when the popup opens, by `rg --files --hidden --glob '!.git'` from the repo top (dotfiles in, git-ignored out). New files show up after reopening. While listing: `Reading the files…`. Errors (no folder, no ripgrep, timeout after 10 s, rg failure) show in red under the list.

## Query

- Words in any order; every word must match the path (case-insensitive).
- A word scores best as the whole file name, then the name without extension, then the start of the name, a word-start in it, anywhere in it; then in one piece anywhere in the path (folders); then as letters in order in the name; then letters in order anywhere (`gp main` → `git-panel/main.js`).
- A word containing `/` is matched against the whole path only.
- Ties: recently opened files, then the shorter path, then alphabetical.
- The matched letters of the file name are highlighted.
- `:12` or `:12:5` at the end goes to that line (and column); the field shows `line 12`. A lone `:12` lists the file the editor shows first, to jump within it.
- Up to 50 rows shown, 10 visible before the list scrolls.

## Empty query

Recently opened files (from this popup, this project) first, newest first, tagged `recent`; the file the editor currently shows is left out (Enter goes to the previous file). Then the rest by name.

## Big projects

At most 20,000 paths are kept. A project with more says `More than 20,000 files: type to have <machine> look for one`; each time typing pauses (180 ms), ripgrep on that machine lists only the paths that contain every word's letters in order, and those are ranked here. One such query at a time; a newer one waits for it.

## Picking

Up/Down (`ranch-goto.up` / `.down`, wrapping) or hover + click; **Enter** opens the selected row. The popup closes, the path goes to the front of the project's recents, and the file opens via `ranch-tabs.open` `{ tab, path, on, select, at }` + `run("ranch-tabs.open-file")` (`select` = `{ line, start: column, end: column }` when a line was given).

Status line: `N files`, `N matches`, `The best 50 of N matches`, `No file matches`, `Looking…`, `More than 20,000 match: type more`; right side hint `name:12 goes to a line`.

## Keys

| Key | Section | Action |
|---|---|---|
| Cmd+O | `layout:ranch` | `mod.open:ranch-goto` (toggle) |
| Up / Down | `mod:ranch-goto > Input` | `ranch-goto.up` / `ranch-goto.down`, installed by `fieldkeys.js` |
| Enter | field | open the selected file |
| Esc | popup | close |

## Shared state

`ranch-goto.recent`: `{ "<machine>\n<root>": [path, …] }`, newest first, 12 per project, 40 projects.

## Dropped in the rewrite

- `{ root, on, query }` test props: unused.
- The clickable `Esc` chip (it's now a plain hint) and the popup-level Up/Down/Enter handler: the field owns the keyboard, and those keys arrive as commands or `submit`.
- `ops.js`: folded into `main.js` (one listing function and two recents helpers).
- Finding the project through the tab's terminals when the editor is focused: file tabs have no terminals, so the shown file's folder is used directly (git then finds the repo).

## Files

- `main.js`: popup, the `rg --files` listing script, recents
- `match.js`: query parse, listing parse, ranking, highlight, rg narrowing pattern (`match.test.mjs`)
- `fieldkeys.js`: shared copy, keep identical
