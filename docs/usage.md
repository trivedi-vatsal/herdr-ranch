# Ranch Usage (`ranch-usage`)

How much of each agent's limits is used, whether the week will last, and where the tokens went, on this Mac and every connected machine. Sources today: **Claude Code** and **Codex**. Cursor and Antigravity are planned (see *Adding a source*); nothing reads a Keychain, a cookie or any credential.

**Cmd+Shift+U** (`layout:ranch`) or **Ranch Usage** in the palette opens the dialog (again: closes it). A widget above Spaces shows the same readings at a glance.

Tokens are the unit everywhere: input (uncached), output, cache write, cache read. Dollars are Claude Code's own cost records; Codex's are estimates from a price table (shown with `≈` when 5% or more of a figure is estimated).

## Dialog

A 1280px × 93% dialog (`mod.json` overlay). Three zones in one scrolling body under a fixed header.

### Header

`Ranch Usage`; when Herdr agents are working, a pulsing dot and `N agents working` (plus `, X% an hour` when the verdict has a burst); **Hide names / Show names** toggles the shared `ranch-hide.hidden`; `updated 5 min ago` (or `reading…` before the first figures); the refresh button (spinner while collecting, `R` beside it); a close button.

A failed collection shows a red line under the header with **Try again**.

### Will it last

- **Verdict:** two sentences for the weekly limit most in danger. Dry (`Claude's week is dry. Resets Sunday 06:00, in 3d 19h.`), runs dry before the reset (`… runs dry Friday around 11:30, 1d 18h before the reset.`), tight (projected 85% or more) or on pace (`… is on pace to end the week at 62%.`). Second line: `Using X% a day. Y% would last.`, or the last hour's burst (`Last hour: 4% an hour, dry by 15:30 at that rate.`) when that rate empties the limit within 8 hours. With two limits both on pace, the first line names both. The colored bar at its left is the level (green ok, amber tight, red over/dry); dim when that source's reading is over 6 hours old.
- **Rulers:** one per limit with a reading: each source's week, then short windows (`Claude 5 hours`, `Codex 5 hours`). Name, plan (Codex), `N points over pace` / `N under pace` / `on pace`, the percentage, `dry Fri 11:30` or `ends at 92%`, `resets Sun 06:00` (`until …` when dry). The bar: weekly bars are split into colored project segments (named when wide enough), the rest grey; a hatch from the reading to the projected end; a white tick at even pace. Under it, the window's days (today bright) or, for short windows, its hours. Hovering a segment highlights the project page-wide. Clicking a ruler shows its source's chart. A reading older than 30 min shows `at 11:32`; older than 6 h it is drawn dim.
- **Weekly charts:** one column per source with a weekly reading, side by side (one at a time with a switch under 900px). The used curve stacked by project, passing through every recorded reading; even pace (a staircase: nights 00:00–08:00 are shaded and not counted); the projection (dashed) to the reset or to 100%; a burst line; a dot at now (pulsing while a Herdr agent of that source works). `at this pace: 86%` or, when it runs dry, a ring and `dry for 1d 4h` with the dry stretch hatched. Hovering shows `Fri 14:00: 42% used, pace 51%` snapped to the hour.
- **Burning now:** under each chart: projects of that source with a reply in the last hour (3 rows, then `N more, X tokens`); a pulsing dot and `N agents` where Herdr agents of that source work there (click focuses the first and closes the dialog); tokens; `%/h` of the limit at the week's own cost (or token) rate. Quiet for 15 min: muted. Heading shows `1% ≈ $X` once the week is at 5% or more.

### Where it went

- **Toolbar:** range tabs `24 hours`, `7 days`, `30 days`, `All` (keys `1`–`4`); a filter chip with `×` when a project is chosen; tokens, `, up 12%` / `, down 8%` / `, flat` against the same number of full days before (only when that period is fully on record); the split (input, output, cache write, cache read; at 1060px and wider); dollars `at API prices`; `without server` for machines that did not answer. Hovering a bar or a project shows its figures instead.
- **Projects:** name (dot in its color; parent folder or machine beside names two projects share), sparkline, tokens, dollars, share. First 10, then `N more, X tokens` / `fewer`. Click a row: filter every figure below by that project (again: clear). Click the name of a project open as a space: go to that space. Folders in `/tmp`, `/private/var`, the home folder and folders holding two or more projects are summed as **Other folders**.
- **Bars:** one per hour, day or week (`All` past 90 days), stacked by project color; the open bar (now/today/this week) lighter; grid lines at round amounts. `All` adds `Before 3 Oct: N messages, M sessions since …` from Claude Code's own stats.
- **Biggest sessions:** those at or over the range's average (3 at least, 6 at most) as many as fit: title (or `Untitled session`), tokens, dollars, source icon, project, day, `mostly subagents`. `All` says `last 31 days`.
- **Models:** grouped by source (click the header to fold; kept per viewer), each model's share of every token in the range, `no price` for unpriced ones; models under 1% fold into `N more`.
- **Machines:** this Mac and each connected machine with tokens and share; machines without rows as `idle` / `unreachable`. `Subagents: X% of the tokens`.

Projects colors: six, claimed first by the limit most in danger's top projects, then the range's biggest. An open space's avatar color (shared `space.colors`) wins when not green and not taken.

### The year

Calendar of the last 53 weeks in five steps of accent; Claude Code's message counts fill days before the first transcript (a caption says so; a wider gap marks the change). Hover a day: `Tuesday 24 Nov: 41M tokens, $12`. Records: busiest day, active days, longest streak. **Earlier weeks:** per source, the last weeks' peaks (green under 85, amber to 99, red with a cap at 100); hover names the week (`9–15 Nov: 71%`).

### Keys

`1`–`4` range, `r` collect again, `h` hide names, **Escape** clears the filter, then closes. Shell commands (`<mod>.<command>`, not bound): `ranch-usage.refresh`, `.day`, `.week`, `.month`, `.all`, `.names`, and a source id (`.claude`, `.codex`) to show that chart.

### Refresh

On open: the last snapshot (`~/.local/state/herdr-usage/view.json`) at once, then a collection. While open and Herdr is the active app: again every 5 minutes, every 2 while an agent works. After each collection the limits are published as shared `ranch-usage.limits` for the widget.

## Sidebar widget

Layout block `usage-side`, `props: { "role": "side" }`. One row per source with a reading: its worst window (`Claude`, `Claude 5h`, `Codex`), a track with an even-pace tick and the percentage, most in danger first; a single reading gets a bigger layout (`Claude week`, percentage, track). Foot: the worst limit's words (`on pace for 86%`, `tight: on pace for 97%`, `dry Fri ~11:30`, `dry until Sun 06:00`; `both on pace` when nothing is in danger; `as of Tue 11:32` when the worst reading is over 6 hours old, drawn dim), working agents, last hour's `%/h`, a refresh button. Narrower than 160px: the worst percentage and a track. Click: opens the dialog. `No reading yet` without any.

Every minute while Herdr is active it runs each source's quick reading (`glance`; Codex at most every 5 minutes) and merges it with the dialog's published limits: for the same window (resets within 3 hours) the higher reading, else the newer.

## Where the figures come from

Read-only, except history in `~/.local/state/herdr-usage/` on each machine.

- **Claude Code:** transcripts and `cost-state` records in `~/.claude/projects` (a resumed session's messages counted once, its cost what it added; cost spread over messages by token weight, priced from the model's rate where a session has no record). Limits from `~/.claude/statusline/.usage-cache.json` (no file: usage still shows, limits absent). Days before the first transcript from `~/.claude/stats-cache.json`.
- **Codex:** `~/.codex/sessions` and `archived_sessions` (repeat and forked-thread replays dropped; cached input split out). Limits from the newest `rate_limits` event; cost from the price table in `sources/codex.js`, applied when printed so a new table re-prices history.
- **Projects:** a session's first folder; Claude worktrees (`.claude/worktrees/x`) and Herdr worktrees (`settings.json` `worktrees.directory`, default `~/.herdr/worktrees`) count as their repo.
- **Other machines:** the collector runs there through Herdr (`node`, Node 18+, ripgrep when present) with this Mac's time zone.
- **History:** settled days (2 days old) merged into `history.json` (the fuller row wins, so deleted transcripts still count); weekly readings per source in `limits.json` (12 weeks).

Not collected (no user): dev containers, Cursor, Antigravity.

## Adding a source

A source is one file, `mods/ranch-usage/sources/<id>.js`, listed in `sources.js`. It has **no imports** and one `export default` object, because the collector is sent to other machines as one script (`bundle()` in `sources.js` wraps each file in a function):

```js
export default {
  id: "codex", label: "Codex", icon: "icons/codex.svg",
  // Herdr agents of this source (Burning now, chart pulse).
  matches: (agent) => agent.program?.key === "codex" || /codex/i.test(agent.app ?? ""),
  // Under node, on every machine. io: { home, now, fs, path, scan(roots, needles, onLine(file, line)) }.
  async collect(io) { return { messages, limits, older }; },
  // Optional: USD for tokens when messages carry no cost; applied when printed.
  price(model, tok) { return number | null; },
  // Optional, in Herdr, on this Mac: a quick limit reading for the widget.
  // io: { home, readTextFile, exec, platform }.
  async glance(io) { return limits | null; },
  glanceEvery: 5 * 60_000, // optional: ms between glances (default: every minute)
};
```

The normalized records:

```js
// One reply.
message = { ts, session, project /* cwd */, model, sub /* subagent */, n /* replies, default 1 */,
            in, out, cr /* cache read */, cw /* cache write */, cost /* USD or null */, title? };
// A limit reading; any part may be null.
limits = { at /* ms of the reading */, plan,
           week: { pct, resets, samples: [[ms, pct]] },   // samples: recent readings (burst)
           short: { pct, resets, windowMs },              // e.g. five hours
           readings: [[ms, pct, resets]] };               // every weekly reading seen (trail, earlier weeks)
older = [{ date: "2026-10-01", messageCount, sessionCount }]; // optional, days before any transcript
```

The collector turns messages into day/hour rows, sessions, biggest sessions and the last hour; keeps limit trails and earlier weeks per source; the dialog and widget draw any source the same way. A source with only limits (an API reading) returns `messages: []`.

## Layout

- Sidebar: `usage-side`, `mod: "ranch-usage"`, `props: { "role": "side" }`.
- Panel stack: `usage` block with `mod: "ranch-usage"` (no `role`): the dialog view in a panel. `ranch-tabs` uses `mods/ranch-usage/usage.svg` as its tab icon.

## Check

`herdr-app check mods/ranch-usage` and `node --test mods/ranch-usage/*.test.mjs` (the statusline comparisons in `pace.test.mjs` skip without `~/.claude/statusline/statusline.mjs`).
