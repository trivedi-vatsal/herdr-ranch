# Ranch Actions

Saved project commands: one click or one key, in a new tab or in the background, optionally written by an agent. Spec: `docs/actions.md`. Rewritten from Quick Actions by Douglas Cunha (MIT, `LICENSE`).

## Built from

`sh scripts/link.sh` links the mod. The `ranch` layout mounts the status block `ranch-actions-status` (`props: { "part": "status" }`); palette **Ranch Actions** and **Alt+Q** (`layout:ranch` in `keys.json`) use `mod.open` with `name: "ranch-actions"`.

- `actions.js`: pure logic (action format, variables and quoting, Only in, shells, the agent's task). Tested by `actions.test.mjs`.
- `run.js`: the list file `data/ranch-actions.json`, target and variables, runs (`herdr-app do tab.new` / `hc run --bg`), background jobs (`ranch-actions.jobs`), the agent writer.
- `main.js`: the status icon (key commands `open`, `run-<id>`, job watcher) and the dialog (list, form, confirm, output).
- `ui.js`: styled parts. SVG icons in this folder.

## Done when

**Alt+Q** opens the list with the terminal's folder in the header; **Add 2 examples** then **Run** opens a tab named after the action; a background action shows a running chip, then its output; `"<key>": "ranch-actions.run-<id>"` in `keys.json` runs it from a terminal.

Check: `herdr-app check mods/ranch-actions` and `node --test mods/ranch-actions/actions.test.mjs`.
