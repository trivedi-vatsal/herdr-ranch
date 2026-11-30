# Agents (`ranch-agents`)

The sidebar's agents list (block `agents` in `layouts/ranch.json`, under `ranch-spaces`): every agent in every space, sorted by priority or grouped by space, with pins, sub-agents, and **unread** marks. It is Herdr's `agents` mod plus unread marks, a row menu, close, and hide names.

## Wide and rail

The sidebar is a **rail** while block `sidebar` is narrower than 160 px (by width, so dragging its edge counts too).

### Wide

- Header: `Agents` on the left; on the right the sort icon (clock: priority, layers: grouped), tooltip `Sort agents: <mode>`. Click opens the sort popup.
- With no agents: `No agent status yet. Agents show up here when they report their status. Older versions and agents inside tmux may not.`
- Then the groups, each a header and its rows, in a scrolling list with an always-visible scrollbar.

### Rail

- No header, no group headers, no sub-agents: one row per agent in list order, showing its number (1, 2, …) and a compact status.
- At the bottom, `»` widens the sidebar again: back to shared `sidebar.width` (268 if unset). The same control on a wide sidebar would narrow it (76 px on macOS, room for the traffic lights, else 44), saving the width in `sidebar.width`; it also sets `sidebar.collapsed` for mods that still read that flag. On the macOS rail `workspace-chrome` has no toggle of its own, so this is the only way back.

## Order

1. Pinned agents first, in their order below.
2. **Priority** (default): by urgency (Needs you, Done, Working, Idle), then most recently changed, then `seq`.
   **Grouped by space**: Herdr's order (space, tab, pane).

The order is given to Herdr (`setAgentOrder`), so `agent.next`/`agent.prev`/`agent.select:N` (Cmd+Alt+1–9 with Herdr's default keys) follow the list, and the rail's numbers match.

**Urgency** of a row is the most urgent of its own status and its live sub-agents' (a sub-agent's done counts as idle here: it doesn't pull a working parent out of Working).

**Last changed**: each agent's status (done and idle counted as one) and when it last changed, kept in `localStorage` (`changed`) across restarts; entries for agents gone for 30 days are dropped.

## Groups

- `Pinned` group first when any agent is pinned.
- Priority: sections `Needs you` (blocked colour), `Done` (done colour), `Working` (working colour), `Idle` (dim), each with its count.
- Grouped: one group per run of agents from the same space, named after the space (dim).
- Click a group header to fold or unfold it (per copy, not saved). Folded, it shows its count, a chevron, and in grouped mode the most urgent member's compact status (not for idle).

## Rows (wide)

| Part | Shows |
|---|---|
| Icon | The program's icon (16 px). With sub-agents, clicking it folds them |
| Name | Grouped, unpinned: the agent's label (below); a bare tab number becomes the program's name. Priority or pinned: the space's name, then `· label` dim |
| Machine | An agent on another machine (`vps/t7`) shows `vps` small and dim |
| Sub-agent fold | With sub-agents: a chevron; folded, the count coloured by the most urgent one |
| Right side, not hovered | Time since the last change: `<1m`, `5m`, `3h`, `2d` (refreshed every 30 s) |
| Right side, hovered | Pin / Unpin; Close for an idle agent (not one marked unread) |
| Status | Working: spinner. Blocked: `Needs you` pill (a compact `!` under the Needs you section). Done: dot. Idle: ring. Idle and not focused: name muted |

The focused agent's row is highlighted. Click a row: `pane.focus { pane }`. Right-click: the row menu.

**Label**: the tab's name, unless the tab is unnamed or named after the program, or holds more than one listed agent; then the agent's own terminal title when it tells something: with a leading status glyph, spinner or Codex `[ ! ]` mark removed, and not empty, the terminal's address, the program's name or key, a path (`~/…`, `/…`, `C:\…`), or containing `@`. A bare tab number is no label, unless two such rows in the same space would read the same. No tab: the terminal title or program name.

Pin: `terminal.pin { terminal, pinned }` (tooltip `Pin to the top` / `Unpin`). Close: `pane.close { pane }`, which ends the terminal.

## Sub-agents

Terminals started by an agent (`hc run`), live, listed under their parent depth-first with tree lines, 26 px rows, a 14 px icon, their name (name, template, program name or address) and status. A sub-agent with its own pane is also in Herdr's agent list; under a parent it gets no row of its own unless pinned. Its status: its own as an agent, else the terminal's (`error` as blocked, `done` as idle). Click: `pane.focus { terminal }` when it has a pane, else `terminal.peek`. The focused one is highlighted. Not shown on the rail.

## Unread

Mark an idle agent **unread** to keep it as a reminder: the list draws it as done (done dot, Done section, its priority). Herdr's status is unchanged, so the tab bar still shows it idle; `ranch-spaces` reads the marks and counts it as done.

- **Mark**: click the ring of an idle row (a 19 px target, tooltip `Mark as unread`), the row menu, or `ranch-agents.toggle` on the focused agent. Only an idle agent can be marked.
- **Unmark**: click its dot (`Mark as read`), the row menu, or the toggle command.
- **Clears by itself** when the agent stops being idle, or when you come back to it: once another pane has had the focus since the mark (`left`), focusing the agent clears it. Marking the agent you are looking at therefore lasts until you leave and return.
- **Gone agents**: a mark whose agent is not listed is dropped after 10 s of its machine's layout being ready (`machines()`); while the machine loads or is unavailable, it waits.

## Row menu

A popup (right-click on a row, wide or rail), mouse only (Esc closes it, as any popup):

| Item | When |
|---|---|
| Mark as unread (dot icon) | idle, not marked |
| Mark as read (ring icon) | marked |
| Pin to the top / Unpin | always |
| Close | idle, not marked, has a pane |

## Sort popup

Opened from the header icon: caption `Sort agents`, then **Priority** and **Grouped by space**, a check on the current one. A click sets shared `agents.sort` and closes.

## Hide names

While shared `ranch-hide.hidden` is `true`, every name drawn goes through `alias.js`: space names (rows and group headers) through `alias.project`, labels and sub-agent names through `alias.label` (program names and tab numbers stay), machines through `alias.machine`. Order, grouping and comparisons use the real names.

## Commands

| Command | Does |
|---|---|
| `ranch-agents.toggle` | Mark the focused agent unread, or read again |

Palette: **Mark Agent Unread / Read** (group Agents). No key is bound by default.

## Shared keys

| Key | Value | Read by |
|---|---|---|
| `agents.unread` | `{ "<address>": { left: boolean } }` | this mod, `ranch-spaces` |
| `agents.sort` | `"priority"` or `"grouped"` | this mod (same key as Herdr's `agents`) |
| `sidebar.width` | last wide sidebar width (px) | this mod, `workspace-chrome` |
| `sidebar.collapsed` | `true` on the rail | older mods |
| `ranch-hide.hidden` | hide names | read only |

## Dropped in the rewrite

- Pin migration from `localStorage` `pins` (Herdr's agents mod moving its old pins to `terminal.pin`): this mod never stored pins there, so there was nothing to move.
- ↑/↓/Enter in the row menu, and its first-row highlight: a two-to-three-item mouse menu; Esc still closes it.
- The key hint in the row menu: shown only when `ranch-agents.toggle` is bound, and it isn't.
- The label's "lead pane" lookup over `panes()`: for a tab with one agent Herdr's mod used that tab's first agent pane, which is the agent itself, so the label now reads the agent's own title directly.
