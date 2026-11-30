# Ranch Spaces

The sidebar's spaces, in foldable folders, with git, agent badges and container buttons. Behaviour
is in `docs/spaces.md`.

Run `sh scripts/link.sh` from the repo. The `ranch` layout mounts block `spaces` with
`mod: ranch-spaces`.

- `main.js` — the sidebar: git per place, container polling, drag and drop, rows, commands.
- `model.js` — the `space.folders` model (pure).
- `rows.js` — placement, the drawn tree, the real space order, git tail words, colours (pure).
- `stacks.js` — DDEV / Docker Compose / dev container discovery and state (pure).
- `store.js` — shared state: model load/save, menu hand-offs (`ranch-spaces.open`, `ranch-spaces.stack`), hide names.
- `menu.js`, `naming.js` — the right-click popup and the folder-name dialog (this mod, opened with props).
- `alias.js` (shared with ranch-agents/hide/pane/usage) and `external-apps.js` (shared with
  ranch-files/search) — copies; keep byte-identical.

Commands: `ranch-spaces.new-folder`, `ranch-spaces.fold-all`, `ranch-spaces.unfold-all` (palette;
bind in `keys.json` if wanted).

Check: `herdr-app check mods/ranch-spaces` and `node --test mods/ranch-spaces/`.
