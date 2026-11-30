# Ranch Files

Files panel for the Ranch layout. Behaviour is in `docs/files.md`.

Run `sh scripts/link.sh` from the repo and use the `ranch` layout (panel block id `files`, mod `ranch-files`).

- `main.js` — tree UI, drag-move, git marks, folder watch, overlays.
- `path.js` / `path.test.mjs` — relative path helpers.
- `list.js` — directory listing.
- `repo.js` — shared git status scans.
- `ops.js` — file operations and `ranch-files.request` handshake.
- `menu.js`, `naming.js`, `confirm.js` — overlays.
- `icons/` — Material Icon Theme assets.

Opens a file: `setShared("ranch-tabs.open", { tab, path, on, at, select: null })` then `run("ranch-tabs.open-file")`.

Move/rename notifies the editor: `setShared("ranch-editor.moved", { from, to, on, at })`.

Check: `herdr-app check mods/ranch-files`.