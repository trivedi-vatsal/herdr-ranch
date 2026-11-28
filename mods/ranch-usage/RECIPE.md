# Ranch Usage

How much of each provider's limits is used, whether they will last, and where the tokens went: Claude Code and Codex with token history (on this Mac and every connected machine), Cursor and Antigravity limits only. A dialog on **Cmd+Shift+U** with an Overview tab and one tab per provider, and a small widget above Spaces. Spec: `docs/usage.md`.

## What you see

- **Widget** (sidebar block `usage-side`, 100px): the single limit most in danger across providers: icon, name (`Codex week`, `Cursor month`, `Gemini 5h`), percentage in the mono font, a 4px track in the level color (green `ansi2`, amber `ansi3`, red `ansi1`) with a white even-pace tick; a line of the other providers' icons with their worst percentage; a foot with the worst limit's words (`on pace for 86%`, `dry Fri ~11:30`), working-agent count with a pulsing dot, the last hour's `%/h`, a refresh icon. Under 160px sidebar width: the worst percentage over a 28px track and up to four provider icons.
- **Dialog** (1280px × 93%, `popover` background): a 44px header (title, working agents, Hide names, `updated N min ago`, refresh, close); a 34px tab row `Overview · Claude · Codex · Cursor · Antigravity` (providers with something to show). **Overview:** one bordered card per provider (two columns from 900px): name, plan, read time, its worst limit as a 6px track with percentage and reset, a sentence, 24-hour and 7-day tokens. **A provider's tab:** the verdict in 28px semibold with a 3px level bar (Claude, Codex); one ruler per window (26px bar of project segments on a history week, hatched projection, even-pace tick, day or hour ticks; `not started` lines); limits-only providers then show their read time and note; history providers a 160px weekly chart with Burning now, the range toolbar, Projects (56×14 sparklines), bars and biggest sessions, Models and Machines, and the year's calendar (11–13px cells, five accent steps), records and earlier weeks.

## How it behaves

- Keys in the dialog: `[` / `]` previous / next tab, `0` Overview (shared `ranch-usage.tab`), `1`–`4` range, `r` read everything again, `h` hide names (shared `ranch-hide.hidden`), Escape clears the project filter, then closes.
- Clicks: a tab or an Overview card opens that tab; a project row filters every figure below; a project's name selects its open space; a Burning now row with a working Herdr agent focuses it and closes the dialog.
- Hovers: a ruler segment or project row highlights that project page-wide; a bar or project shows its figures in the toolbar; the chart shows the hour's reading; a calendar day and an earlier week name themselves.
- Agent status: `working` agents pulse a dot in the header, the widget, the chart of their source and their Burning now row. Other statuses are not shown.
- Refresh: the dialog shows the last snapshot at once, collects on open, then every 5 minutes (2 while an agent works) while Herdr is active. Every minute the widget polls the providers whose interval is due (Claude 1 min, Codex 5, Cursor and Antigravity 10) into shared `ranch-usage.limits`, which the dialog also writes and reads for Cursor and Antigravity.

## Built from

- `main.js`: the dialog view (and the panel block `usage` in `layouts/ranch.json`, no props); `props.role: "side"` hands rendering to `glance.js`.
- `collect.mjs`: the collector, run with `node --input-type=module -e <bundle>` here and on each `machines()` entry through `exec({ on })` (other machines get this Mac's `TZ`). History in `~/.local/state/herdr-usage/` (`history.json`, `limits.json` with `<id>Weeks`); dialog snapshot `view.json` there.
- `sources.js` + `sources/claude.js`, `sources/codex.js` (history), `sources/cursor.js`, `sources/antigravity.js` (limits only): one file per source, no imports, one default export `{ id, label, icon, matches, collect?, price?, glance?, glanceEvery? }`; `HISTORY` are those with `collect`, which `bundle()` wraps for `node -e`. Limits carry `week`, `short` and a `windows` list (`windowsOf()` in `limits.js`). See "Adding a source" in `docs/usage.md`.
- `reduce.js` (documents → per-provider weeks, ranges, year via `forAgent()`), `limits.js` (verdict, words, windows, widget view), `pace.js` (port of the Claude statusline's pace).
- `alias.js`: fake names for Hide names; byte-identical to the copies in ranch-agents, ranch-hide, ranch-pane, ranch-spaces.
- Herdr: `exec`, `readTextFile`, `writeTextFile`, `machines`, `spaces`, `panes`, `agents`, `shared`/`setShared` (`ranch-usage.limits`, `ranch-usage.tab`, `ranch-hide.hidden`, reads `space.colors`), `run` (`mod.open`, `space.select`, `agent.focus`), `nextCommand` (`refresh`, `day`, `week`, `month`, `all`, `names`, `overview`, a source id), `closeOverlay`.
- Programs: `node` (18+), `rg` when present, `stat`, `sh` (Codex glance), `curl` (Cursor, cookie from `~/.config/herdr-app/data/cursor-session` via `printf | curl -K -`), `agy -p /usage --output-format json` (Antigravity).
- Art: `usage.svg` (also `ranch-tabs`' panel icon), `refresh.svg`; shared `icons/claude.svg`, `icons/codex.svg`, `icons/cursor.svg`, `icons/antigravity.svg`, `mods/workspace-chrome/spinner.svg`, `mods/pane/close.svg`.

## Watch out

- A source file must stay import-free with a single `export default`: it is both imported by the mod and pasted into the `node -e` bundle.
- Codex costs are priced when printed (never stored), so editing `PRICES` in `sources/codex.js` re-prices history.
- `herdr-app check` only renders the empty state; the drawn dialog needs a live try.
- Cursor's usage summary is an undocumented endpoint and its shape was never recorded here (only the pre-rewrite parser's); a changed shape shows as the tab's note. Only the saved cookie file is read: no Keychain, no `state.vscdb`.
- An Antigravity reset of 1970 means the window has not started: no block, a `not started` line.
- Not built: dev containers; Cursor and Antigravity token history.

## Done when

- `herdr-app check mods/ranch-usage` passes and `node --test mods/ranch-usage/*.test.mjs` is green (statusline comparisons skip without `~/.claude/statusline/statusline.mjs`).
- The widget and the dialog show the same Claude weekly percentage after a collection.
- Each provider with a reading has a tab and an Overview card; `[` / `]` move between them and the tab is still selected after closing and reopening.
- Clicking a project row changes the bars, sessions, models and machines; Escape clears it.
- A connected machine without Node shows `unreachable` under Machines and `without <name>` in the toolbar while this Mac's figures still show.
