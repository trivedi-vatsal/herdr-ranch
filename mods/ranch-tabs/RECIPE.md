# Ranch Tabs

Tab strip, preview tabs, recents, and hand-off to `ranch-editor` / `ranch-home`. Spec: `docs/tabs.md`.

Run `sh scripts/link.sh` from the repo and use the `ranch` layout. Depends on `ranch-editor` for file panes and `ranch-menu` for the terminal menu id referenced from the layout.

- `main.js` — tab UI, shared keys (`ranch-tabs.open`, `ranch-tabs.open-file`, `ranch-tabs.recent`, …).
- `names.js` / `names.test.mjs` — tab titles for files and plan folders.

Check with `herdr-app check mods/ranch-tabs` and `node --test mods/ranch-tabs/*.test.mjs`.