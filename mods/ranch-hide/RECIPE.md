# Ranch Hide

The ranch status bar (machine, branch, agent count, palette hint) and the hide-names switch. Spec: `docs/hide.md`.

`sh scripts/link.sh` links it; the ranch layout's `status` block uses `mod: ranch-hide`. `keys.json` binds `cmd-shift-h` → `ranch-hide.toggle` under `layout:ranch`; the palette has **Hide Names / Show Names**.

- `main.js`: the bar, the `toggle` command (flips shared `ranch-hide.hidden`), and the reset on a new app start (`ranch-hide.boot`)
- `alias.js`: the fake-name functions; the same file is in ranch-agents, ranch-pane, ranch-spaces and ranch-usage
- `alias.test.mjs`: tests the aliases and that every mod's copy is identical

Check: `herdr-app check mods/ranch-hide` and `node --test mods/ranch-hide/alias.test.mjs`.
