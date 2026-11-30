# Files (`ranch-files`)

Browse and manage project files in the Files panel (layout block id `files`). The tree shows file-type icons and Git change indicators. Click a file to open it in `ranch-editor` through `ranch-tabs`.

## What you see

- **Icons:** Material Icon Theme assets under `mods/ranch-files/icons/`; folder icons change when opened; git-ignored paths are faded.
- **Editor highlight:** reads `ranch-editor.shown` for the active tab; highlights the open file or the closed folder that contains it.
- **Folder dots:** ancestors of changed paths show a dot (green all-added, red delete/conflict, else modified colour).
- **Header:** title, folder name, search control (opens `ranch-search`).
- **Limits:** 500 entries per folder, 5000 total in the tree.

## Opening files

`setShared("ranch-tabs.open", { tab, path, on, at, select: null })` then `run("ranch-tabs.open-file")`.

## Move / rename and the editor

After a move or rename in this folder, `setShared("ranch-editor.moved", { from, to, on, at })` so `ranch-editor` retargets an open file.

## Context menu

Right-click an entry, the header, or the empty area below the tree (project / current folder actions):

- Open in configured external apps (local macOS; see Herdr `external-apps.json`)
- New file / folder, rename, duplicate, Trash (macOS)
- Copy relative/absolute path; Copy / Paste / Add Files… (macOS clipboard workflow)
- Find in Folder → `ranch-search.ask` + `ranch-search.open`

Remote folders (space machine set): create, rename, duplicate; drag-move and undo for move/rename still work. Trash and Finder clipboard require the Mac hosting the files.

## Drag and drop

- **Inside Herdr:** drag onto a folder, onto a file (same folder), or below the list (project root). Toast shows destination; global undo key in the toast when bound.
- **To a terminal:** Herdr file drag — path is pasted quoted, no Enter; nothing moves.
- **From Finder:** drop copies into the target folder (originals unchanged).

Never overwrites an existing name (create, rename, move, duplicate, paste).

## Undo

Command `ranch-files.undo`, merged from `keys.json` `layout:ranch` as **Cmd+Z** (works while the keyboard is in a terminal). Reverses the last move, rename, or Trash within **5 minutes** while the same folder context is shown. Duplicate / new file / paste cannot be undone.

## Shared keys

| Key | Direction | Payload |
|---|---|---|
| `ranch-files.request` | overlay → panel | File operation to run (`ops.js`) |
| `ranch-editor.shown` | read | `{ [tab]: { path, on, dirty } }` |
| `ranch-editor.moved` | write | `{ from, to, on, at }` absolute paths |
| `ranch-tabs.open` | write | File open hand-off |
| `ranch-search.ask` | write | `{ folder?, on?, at }` from Find in Folder |

## Refresh

Folder watch via `watchFolder` on the tree root; git status scans are shared across panel instances (`ranch-files.repoStatus.v1`). Poll backs off after slow git. Catches up when the window returns from background.

## Keys (`keys.json`)

| Binding | Command |
|---|---|
| `layout:ranch` **Cmd+Z** | `ranch-files.undo` |

## Left out (for now)

- `ranch-search` replaces `project-search` in this mod; other layout blocks may still reference stock Herdr mods until rewritten.