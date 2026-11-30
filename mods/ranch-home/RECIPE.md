# Ranch Home

Space dashboard: git, agents, recents, plans snapshot. Spec: `docs/home.md`.

Run `sh scripts/link.sh` from the repo. Needs `ranch-tabs` (opens this mod and supplies `props.tab`), and reads `ranch-plans.folders` / `ranch-tabs.recent` when those mods are linked.

- `main.js` — view, shell script for git/plans data, file open via `ranch-tabs.open-file`.

Check with `herdr-app check mods/ranch-home`. Live: close the last pane in a space or wait for the lone-shell handoff to `ranch-home`.