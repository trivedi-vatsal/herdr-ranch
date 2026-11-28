# Ranch Usage

How much of each coding agent's limits is used, whether the week will last, and where the tokens went (Claude Code and Codex, on this Mac and every connected machine): a dialog on **Cmd+Shift+U** and a small widget above Spaces. Spec: `docs/usage.md`.

## What you see

- **Widget** (sidebar block `usage-side`, 100px): one row per source, its worst window (`Claude`, `Claude 5h`, `Codex`): icon, a 4px track in the level color (green `ansi2`, amber `ansi3`, red `ansi1`) with a white even-pace tick, the percentage in the mono font. A foot line: the worst limit's words (`on pace for 86%`, `dry Fri ~11:30`, `both on pace`), working-agent count with a pulsing dot, the last hour's `%/h`, a refresh icon. Under 160px sidebar width: the worst percentage over a 28px track.
- **Dialog** (1280px × 93%, `popover` background): a 44px header (title, working agents, Hide names, `updated N min ago`, refresh, close); the verdict in 28px semibold with a 3px level bar; one ruler per limit (26px bar of project segments, hatched projection, even-pace tick, day or hour ticks); one weekly chart per source (160px, used curve stacked by project, staircase even pace, nights shaded, dashed projection) with Burning now under it; then the range toolbar, Projects (with 56×14 sparklines), bars and biggest sessions, Models by source and Machines; then the year's calendar (11–13px cells, five accent steps), records and earlier weeks.

## How it behaves

- Keys in the dialog: `1`–`4` range, `r` collect, `h` hide names (shared `ranch-hide.hidden`), Escape clears the project filter, then closes.
- Clicks: a ruler or chart title picks the chart shown when narrow; a project row filters every figure below; a project's name selects its open space; a Burning now row with a working Herdr agent focuses it and closes the dialog; a Models header folds its group.
- Hovers: a ruler segment or project row highlights that project page-wide; a bar or project shows its figures in the toolbar; the chart shows the hour's reading; a calendar day and an earlier week name themselves.
- Agent status: `working` agents pulse a dot in the header, the widget, the chart of their source and their Burning now row. Other statuses are not shown.
- Refresh: the dialog shows the last snapshot at once, collects on open, then every 5 minutes (2 while an agent works) while Herdr is active. The widget polls each source's quick reading every minute (Codex every 5) and merges it with the dialog's published limits.

## Built from

- `main.js`: the dialog view (and the panel block `usage` in `layouts/ranch.json`, no props); `props.role: "side"` hands rendering to `glance.js`.
- `collect.mjs`: the collector, run with `node --input-type=module -e <bundle>` here and on each `machines()` entry through `exec({ on })` (other machines get this Mac's `TZ`). History in `~/.local/state/herdr-usage/` (`history.json`, `limits.json` with `<id>Weeks`); dialog snapshot `view.json` there.
- `sources.js` + `sources/claude.js`, `sources/codex.js`: one file per source, no imports, one default export `{ id, label, icon, matches, collect, price?, glance?, glanceEvery? }`; `bundle()` wraps them for `node -e`. See "Adding a source" in `docs/usage.md`.
- `reduce.js` (documents → weeks, ranges, year), `limits.js` (verdict, words, widget view), `pace.js` (port of the Claude statusline's pace).
- `alias.js`: fake names for Hide names; byte-identical to the copies in ranch-agents, ranch-hide, ranch-pane, ranch-spaces.
- Herdr: `exec`, `readTextFile`, `writeTextFile`, `machines`, `spaces`, `panes`, `agents`, `shared`/`setShared` (`ranch-usage.limits`, `ranch-hide.hidden`, reads `space.colors`), `run` (`mod.open`, `space.select`, `agent.focus`), `nextCommand` (`refresh`, `day`, `week`, `month`, `all`, `names`, a source id), `closeOverlay`.
- Programs: `node` (18+), `rg` when present, `stat`, `sh` (Codex glance).
- Art: `usage.svg` (also `ranch-tabs`' panel icon), `refresh.svg`; shared `icons/claude.svg`, `icons/codex.svg`, `mods/workspace-chrome/spinner.svg`, chevrons, `mods/pane/close.svg`.

## Watch out

- A source file must stay import-free with a single `export default`: it is both imported by the mod and pasted into the `node -e` bundle.
- Codex costs are priced when printed (never stored), so editing `PRICES` in `sources/codex.js` re-prices history.
- `herdr-app check` only renders the empty state; the drawn dialog needs a live try.
- Not built: dev containers, Cursor, Antigravity (no Keychain or credentials are read).

## Done when

- `herdr-app check mods/ranch-usage` passes and `node --test mods/ranch-usage/*.test.mjs` is green (statusline comparisons skip without `~/.claude/statusline/statusline.mjs`).
- The widget and the dialog show the same Claude weekly percentage after a collection.
- Clicking a project row changes the bars, sessions, models and machines; Escape clears it.
- A connected machine without Node shows `unreachable` under Machines and `without <name>` in the toolbar while this Mac's figures still show.
