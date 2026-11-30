# Ranch Agents

The sidebar's agents list: priority or grouped, pins, sub-agents, the rail, unread marks, a row menu, hide names. Spec: `docs/agents.md`.

`sh scripts/link.sh` links it; the ranch layout's `agents` block uses `mod: ranch-agents`.

- `main.js`: the list, the rail, and its two popups (row menu `{ menu: { address } }`, sort `{ sortMenu: true }`); command `ranch-agents.toggle`
- `list.js`: pure logic: ranks, labels, sub-agent trees, unread `settle()` (tested by `list.test.mjs`)
- `alias.js`: hide-names aliases, byte-identical across five mods; never edit one copy
- `read.svg`, `unread.svg`: row menu icons

Shared keys: `agents.unread` (also read by `ranch-spaces`), `agents.sort`, `sidebar.width`, `sidebar.collapsed`; reads `ranch-hide.hidden`.

Check: `herdr-app check mods/ranch-agents` and `node --test mods/ranch-agents/list.test.mjs`.
