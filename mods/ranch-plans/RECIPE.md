# Ranch Plans

Plans side panel for the Ranch layout. Behaviour is in `docs/plans.md`.

Run `sh scripts/link.sh` from the repo, use the `ranch` layout (panel block `ranch-plans`).

- `main.js`: scan plan folders via shell, cards, TASKS unfold/tick, open files through ranch-tabs, agent Continue, progress for the tab bar.
- `mod.json`: `place: none`, title Plans.
- `plans.svg`: panel icon (also referenced from `ranch-tabs` PANELS).

Opens a file: `setShared("ranch-tabs.open", { tab, path, on, at, select: null })` then `run("ranch-tabs.open-file")`.

Check: `herdr-app check mods/ranch-plans`.