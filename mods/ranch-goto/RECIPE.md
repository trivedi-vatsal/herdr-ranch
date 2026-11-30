# Ranch Go to File

Cmd+O popup that fuzzy-finds a project file and opens it in `ranch-editor`. Spec: `docs/go.md`.

Run `sh scripts/link.sh` from the repo and use the `ranch` layout; keys.json binds `cmd-o` to `mod.open:ranch-goto` and Up/Down in `mod:ranch-goto > Input`. Needs `rg` on the project's machine.

- `main.js` — popup, `rg --files` listing script (narrowed on the machine for projects over 20,000 files), recents in `ranch-goto.recent`.
- `match.js` / `match.test.mjs` — query parse, listing parse, ranking, highlight pieces, ripgrep narrowing pattern.
- `fieldkeys.js` — shared copy with `ranch-search`; keep identical.

Opens a file: `setShared("ranch-tabs.open", { tab, path, on, select, at })` then `run("ranch-tabs.open-file")`.

Check: `herdr-app check mods/ranch-goto` and `node --test mods/ranch-goto/*.test.mjs`.
