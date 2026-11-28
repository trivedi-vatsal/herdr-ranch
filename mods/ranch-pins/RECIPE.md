# Ranch Pins

Pinned spaces popup and sidebar. Spec: `docs/pins.md`.

Run `sh scripts/link.sh`. The ranch layout mounts the sidebar with `props: { "role": "side" }` on block `pins-side`. Palette and keys should use `mod.open` with `name: "ranch-pins"` (add `cmd-shift-o` under `layout:ranch` in `keys.json` when you want it in the ranch binding set).

- `main.js` — popup
- `side.js` — sidebar block
- `pins.js` — shared `space.pins` persistence and open logic

Check with `herdr-app check mods/ranch-pins`. Live: pin a space, ⌘⇧O, sidebar row.