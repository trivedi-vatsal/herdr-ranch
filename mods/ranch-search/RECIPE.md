# Ranch Search

Project search and replace panel, backed by ripgrep. Spec: `docs/search.md`.

Run `sh scripts/link.sh` from the repo and use the `ranch` layout: block `search` (panel, props `{ back }`) in stack `panel-body`, and block `search-keys` (props `{ keys: true, show }`, zero height) that takes Cmd+Shift+F while the panel is hidden. Needs `rg` on the project's machine.

- `main.js` — panel, keys-only copy, menu popup dispatch, replace and undo flow.
- `search.js` / `search.test.mjs` — ripgrep args, JSON parse, previews, `apply()` (replace with stale checks).
- `ops.js` — run and stop ripgrep, write replaced files (local `writeTextFile`, remote `remote.js`), menu requests.
- `menu.js` — right-click menu (icons from `ranch-files`).
- `remote.js` — copy of `ranch-editor/remote.js`; `external-apps.js`, `fieldkeys.js` — shared copies. Keep all three identical to their siblings.

Ask for a search: `setShared("ranch-search.ask", { query?, folder?, on?, at })` then `run("ranch-search.open")`. Opens results via `ranch-tabs.open` + `ranch-tabs.open-file`. Replace All confirms through Herdr's `confirm` mod, which runs `ranch-search.replace-all`.

Check: `herdr-app check mods/ranch-search` and `node --test mods/ranch-search/*.test.mjs` (temp files only).
