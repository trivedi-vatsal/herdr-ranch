# Ranch Links

Opens workspace file paths from terminal and editor links. Spec: `docs/links-and-menu.md`.

Run `sh scripts/link.sh` from the repo. The `ranch` layout lists `ranch-links` in `link_handlers` (after any upstream handlers). Uses `ranch-tabs.open-file` to open targets.

- `link.js` — link handling and open requests.
- `place.js` / `place.test.mjs` — path resolution helpers.

Check with `herdr-app check mods/ranch-links` and `node --test mods/ranch-links/*.test.mjs`.

Terminal Cmd-click file links are not automated in CI; verify manually with `ranch-editor` when both are linked.