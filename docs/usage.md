# Ranch Usage (`ranch-usage`)

How much of each provider's limits is used, whether they will last, and where the tokens went. Providers: **Claude Code**, **Codex**, **Cursor** and **Antigravity**. Claude Code and Codex have token history (from their transcripts, on this Mac and every connected machine); Cursor and Antigravity are limits only.

**Cmd+Shift+U** (`layout:ranch`) or **Ranch Usage** in the palette opens the dialog (again: closes it). A widget above Spaces shows the limit closest to running out.

Tokens are the unit everywhere: input (uncached), output, cache write, cache read. Dollars are Claude Code's own cost records; Codex's are estimates from a price table (shown with `≈` when 5% or more of a figure is estimated). History is never combined across providers.

## Dialog

A 1280px × 93% dialog (`mod.json` overlay); the same view in the panel block `usage`. A fixed header, a tab row, then the tab's body, which scrolls.

### Header

`Ranch Usage`; when Herdr agents are working, a pulsing dot and `N agents working`; **Hide names / Show names** toggles the shared `ranch-hide.hidden`; `updated 5 min ago` (or `reading…` before the first figures); the refresh button (spinner while busy, `R` beside it); a close button (dialog only).

A failed collection shows a red line under the tab row with **Try again**.

### Tabs

**Overview · Claude · Codex · Cursor · Antigravity**, each with its icon. A provider's tab shows only when it has something to show: history, a limit reading, or a note (Cursor without a saved cookie). The selected tab is kept in shared `ranch-usage.tab` and comes back on the next open (Overview when that tab is gone). Click a tab, press `[` / `]` for the previous / next, `0` for Overview.

### Overview

The whole picture on one page, laid out like a provider's tab (below):

- **Headline:** one verdict over the history providers' weeks, e.g. `Claude is on pace to end the week at 59%, Codex at 28%.` and its second line.
- **Rulers:** for each provider, its limit most in danger as a full ruler (`Claude week`, `Codex week`, `Cursor month`, `Gemini week`); a provider with only a note gets one line: icon, name, the note (Cursor's expired-cookie or save hint).
- **Week chart and Burning now** of one history provider. Each provider's week starts on its own day, so they are never drawn on one chart: the title is a switch `Claude week · Codex week` (Claude first) when both have history.
- **Where it went:** the range tabs with the range's tokens and dollars summed over the history providers (no `up 12%`: each has its own record), then **By agent**: one row per history provider (icon, name, `week 49%`, a share track, tokens, dollars, share); a click picks whose chart and history show, the same switch as the chart's title (the row of the one shown is highlighted).
- **Projects, bars, sessions, models, machines, the year:** the picked provider's, as on its tab; `Projects` names it on the right. Projects and sessions are never mixed across providers.

### A provider's tab

- **Verdict** (Claude, Codex: providers with a weekly window and history): two sentences for its week. Dry (`Claude's week is dry. Resets Sunday 06:00, in 3d 19h.`), runs dry before the reset (`… runs dry Friday around 11:30, 1d 18h before the reset.`), tight (projected 85% or more) or on pace (`… is on pace to end the week at 62%.`). Second line: `Using X% a day. Y% would last.`, or the last hour's burst (`Last hour: 4% an hour, dry by 15:30 at that rate.`) when that rate empties the limit within 8 hours. A 3px bar at its left in the level color (green ok, amber tight, red over/dry), dim when the reading is over 6 hours old.
- **Rulers:** one per window of that provider: Claude `week`, `5h`; Codex `week`, `5h`; Cursor `month` (its billing cycle); Antigravity `Gemini week`, `Gemini 5h`, `Claude & GPT week`, `Claude & GPT 5h`. Name, plan, `N points over pace` / `N under pace` / `on pace`, the percentage, `dry Fri 11:30` or `ends at 92%`, `resets Sun 06:00` (`until …` when dry). The bar: a weekly window of a history provider is split into colored project segments (named when wide enough), the rest grey; a hatch from the reading to the projected end; a tick at even pace. Under it the window's days (today bright) or, for windows under a day, its hours. A week paces in usable hours (08:00–24:00); other windows by the clock. A window not started yet (Antigravity's reset of 1970) is one line: its name, `not started`. A reading older than 30 min shows `at 11:32`; older than 6 h it is drawn dim. Hovering a segment highlights that project.
- **Limits-only providers** (Cursor, Antigravity) show `read 3 min ago` and their note under the rulers, nothing more.
- **Weekly chart** (history providers): the used curve stacked by project through every recorded reading; even pace (a staircase, nights 00:00–08:00 shaded and not counted); the projection (dashed) to the reset or to 100%; a burst line; a dot at now, pulsing while a Herdr agent of that provider works. `at this pace: 86%`, or a ring and `dry for 1d 4h` with the dry stretch hatched. Hovering: `Fri 14:00: 42% used, pace 51%`, snapped to the hour.
- **Burning now:** the provider's projects with a reply in the last hour (3 rows, then `N more, X tokens`); a pulsing dot and `N agents` where its Herdr agents work there (click: focus the first, close the dialog); tokens; `%/h` of the week at its own cost (or token) rate. Quiet for 15 min: muted. `1% ≈ $X` once the week is at 5% or more.
- **Where it went:** range tabs `24 hours`, `7 days`, `30 days`, `All` (keys `1`–`4`); a filter chip with `×`; tokens and `, up 12%` / `, down 8%` / `, flat` against as many full days before (only when that period is on record); the split (input, output, cache write, cache read; from 1060px); dollars `at API prices`; `without server` for machines that did not answer. Hovering a bar or project shows its figures. **Projects** (sparkline, tokens, dollars, share; first 10 then `N more`; click to filter every figure below, click the name of an open space to go there; `/tmp`, `/private/var`, the home folder and folders holding two or more projects are **Other folders**); **bars** (hour, day, or week past 90 days; the open one lighter; `All` adds Claude Code's own counts from before the first transcript); **biggest sessions** (at or over the average, 3 to 6, as many as fit); **models** (each model's share, `no price`, under 1% folded into `N more`); **machines** (tokens and share; `idle` / `unreachable`), `Subagents: X% of the tokens`. Columns: three from 1000px (projects, bars and sessions, models and machines), two from 900px, else one under another so project names have room (the docked panel).
- **The year:** calendar of the last 53 weeks in five accent steps (Claude Code's message counts fill days before its first transcript, with a caption and a wider gap); hover a day for its tokens and dollars; busiest day, active days, longest streak; **earlier weeks** of that provider (green under 85, amber to 99, red with a cap at 100; hover names the week).

Project colors (six) go first to the week's projects that ate a point or more, then the range's biggest. An open space's avatar color (shared `space.colors`) wins when not green and not taken.

### Keys

`[` / `]` previous / next tab, `0` Overview; `1`–`4` range (history tabs); `r` read everything again; `h` hide names; **Escape** clears the project filter, then closes. Shell commands (`<mod>.<command>`, not bound): `ranch-usage.refresh`, `.day`, `.week`, `.month`, `.all`, `.names`, `.overview`, and a provider id (`.claude`, `.codex`, `.cursor`, `.antigravity`) to show its tab.

### Refresh

On open: the last snapshot (`~/.local/state/herdr-usage/view.json`) at once, then a collection of the history providers and a poll of the limits providers. While open and Herdr is active: again every 5 minutes (2 while an agent works). `r` forces every poll too.

## Sidebar widget

Layout block `usage-side`, `props: { "role": "side" }`. The single limit most in danger across all providers: its icon, name (`Claude week`, `Codex 5h`, `Cursor month`, `Gemini 5h`), percentage, a track with the even-pace tick. Under it, the other providers with a reading: icon and their own worst percentage. Foot: the worst limit's words (`on pace for 86%`, `tight: on pace for 97%`, `dry Fri ~11:30`, `dry until Sun 06:00`; `as of Tue 11:32`, dim, when over 6 hours old), working agents, the last hour's `%/h` (Claude), a refresh button. Narrower than 160px: the worst percentage, a track, and up to four provider icons. Click: opens the dialog. `No reading yet` without any.

Every minute while Herdr is active the widget polls each provider whose interval is due (Claude every minute, Codex every 5, Cursor and Antigravity every 10). Readings live in shared `ranch-usage.limits` (`{ at, agents: { id: limits }, polled: { id: ms } }`), which the dialog also writes after a collection or poll; for the same weekly window the higher reading wins, else the newer. The refresh button polls all now.

## Where the figures come from

Read-only, except history in `~/.local/state/herdr-usage/` on each machine.

- **Claude Code:** transcripts and `cost-state` records in `~/.claude/projects` (a resumed session's messages counted once, its cost what it added; cost spread over messages by token weight, priced from the model's rate where a session has no record). Limits from `~/.claude/statusline/.usage-cache.json` (no file: no limits). Days before the first transcript from `~/.claude/stats-cache.json`.
- **Codex:** `~/.codex/sessions` and `archived_sessions` (repeat and forked-thread replays dropped; cached input split out). Limits from the newest `rate_limits` event (the widget: the tail of the newest session file); cost from the price table in `sources/codex.js`, applied when printed so a new table re-prices history.
- **Cursor:** `GET https://cursor.com/api/usage-summary` with the cookie saved in `~/.config/herdr-app/data/cursor-session` (the `WorkosCursorSessionToken` cookie of cursor.com, from DevTools → Application → Cookies; mode `600`). The cookie goes through `printf` into `curl -K -`, so it never shows in a process list. `individualUsage.plan.totalPercentUsed` (or `used / limit`) over `billingCycleStart`–`billingCycleEnd` is the `month` window. No cookie file and Cursor installed (`/Applications/Cursor.app` or `cursor-agent`): the note `Save your cursor.com WorkosCursorSessionToken cookie to ~/.config/herdr-app/data/cursor-session (chmod 600).` Nothing else (no Keychain, no `state.vscdb`) is read. When the summary doesn't parse, the note says why without echoing the answer: HTTP 401/403 → `Cursor refused the saved cookie (HTTP 401): it has expired.` and how to save a new one; another status → `Cursor answered HTTP 500.`; not JSON → `Cursor's usage summary was not JSON.`; else the top-level keys it had (`… had an unexpected shape (a, b).`).
- **Antigravity:** `agy -p /usage --output-format json` (`agy` on PATH, else `~/.gemini/bin/agy`; not found: no tab). `command.data.groups[]` (`Gemini Models` → `Gemini`, `Claude and GPT models` → `Claude & GPT`), each bucket a window: `weekly` or `5h`, used `100 × (1 − remaining_fraction)`, `reset_time`; a reset in 1970 means not started. A failed run is the note.
- **Projects:** a session's first folder; Claude worktrees (`.claude/worktrees/x`) and Herdr worktrees (`settings.json` `worktrees.directory`, default `~/.herdr/worktrees`) count as their repo.
- **Other machines:** the collector runs there through Herdr (`node`, Node 18+, ripgrep when present) with this Mac's time zone. Limits-only providers are read on this Mac only.
- **History:** settled days (2 days old) merged into `history.json` (the fuller row wins, so deleted transcripts still count); weekly readings per provider in `limits.json` under `<id>Weeks` (12 weeks).

Not collected (no user): dev containers; Cursor's and Antigravity's token history (no individual-plan API; protobuf conversation store).

## Adding a source

A source is one file, `mods/ranch-usage/sources/<id>.js`, listed in `sources.js`. It has **no imports** and one `export default` object: a history source is also pasted into the collector that runs on other machines (`bundle()` in `sources.js` wraps each file in a function).

```js
export default {
  id: "codex", label: "Codex", icon: "icons/codex.svg",
  // Herdr agents of this source (Burning now, chart pulse).
  matches: (agent) => agent.program?.key === "codex" || /codex/i.test(agent.app ?? ""),
  // History sources only. Under node, on every machine.
  // io: { home, now, fs, path, scan(roots, needles, onLine(file, line)) }.
  async collect(io) { return { messages, limits, older }; },
  // Optional: USD for tokens when messages carry no cost; applied when printed.
  price(model, tok) { return number | null; },
  // In Herdr, on this Mac: a quick limit reading (the widget; the only reading of a limits-only
  // source). io: { home, readTextFile, exec, platform }.
  async glance(io) { return limits | null; },
  glanceEvery: 5 * 60_000, // optional: ms between polls (default: every minute)
};
```

The normalized records:

```js
// One reply.
message = { ts, session, project /* cwd */, model, sub /* subagent */, n /* replies, default 1 */,
            in, out, cr /* cache read */, cw /* cache write */, cost /* USD or null */, title? };
// A limit reading; every part optional.
limits = { at /* ms of the reading */, plan, note /* shown when there is no window */,
           week: { pct, resets, samples: [[ms, pct]] },   // the weekly window: chart, verdict, trail
           short: { pct, resets, windowMs },              // e.g. five hours
           windows: [{ id, name, group, windowMs, pct, resets /* null: not started */ }], // any others
           readings: [[ms, pct, resets]] };               // every weekly reading seen (trail, earlier weeks)
older = [{ date: "2026-10-01", messageCount, sessionCount }]; // optional, days before any transcript
```

`week`, `short` and `windows` are all rulers; `windowsOf()` in `limits.js` lists them. The collector turns messages into rows, sessions, biggest sessions and the last hour and keeps weekly trails per source; the dialog draws any source's tab and card the same way.

## Layout

- Sidebar: `usage-side`, `mod: "ranch-usage"`, `props: { "role": "side" }`.
- Panel stack: `usage` block with `mod: "ranch-usage"` (no `role`). `ranch-tabs` uses `mods/ranch-usage/usage.svg` as its tab icon.

## Check

`herdr-app check mods/ranch-usage` and `node --test mods/ranch-usage/*.test.mjs` (the statusline comparisons in `pace.test.mjs` skip without `~/.claude/statusline/statusline.mjs`).
