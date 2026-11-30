# Ranch Pane

Header on every framed pane: icon, name, folder, status; split, zoom and close on hover. Spec: `docs/pane.md`.

`sh scripts/link.sh` links it; `layouts/ranch.json` mounts it on block `main` as `pane.header.content.mod`.

- `main.js`: the header (props `{ pane }`); close goes through `ranch-tabs.close-pane:<pane>`; folder and terminal names are made up while `ranch-hide.hidden` is on
- `alias.js`: hide-names aliases, byte-identical across five mods; never edit one copy
- `split-right.svg`, `split-down.svg`, `zoom.svg`, `unzoom.svg`, `close.svg`: the buttons

Check: `herdr-app check mods/ranch-pane`.
