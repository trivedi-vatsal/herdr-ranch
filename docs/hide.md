# Hide names (`ranch-hide`)

The ranch layout's status bar, and the switch for **hide names**: made-up but stable names in place of real ones, for screenshots and screen sharing.

## Status bar

Mounted as block `status` (`mod: ranch-hide`) in the `status-row` of `layouts/ranch.json`. Left to right:

| Item | Shows |
|---|---|
| Machine | The active space's machine with a server icon, or **This computer** with a monitor icon for a local space |
| Branch | The active space's branch with a branch icon; left out when the space has none |
| Agents | A small dot, then `N agent` / `N agents` (every agent in every space) |
| Needs you | `· N needs you` / `· N need you` in the blocked colour, only when some agent is blocked |
| Palette hint | Right-aligned, e.g. `⌘⇧P  commands`. Click opens the command palette (`app.palette`) |

The palette hint reads the real binding of `app.palette` in the `global` section of `keys()`: modifiers as `⌘ ⌃ ⇧ ⌥` on macOS (`Ctrl+ Shift+ Alt+` elsewhere), a trailing `-` key kept (`cmd--`). With no binding it says just `commands`.

Icons are Herdr's own (`mods/workspace-chrome/{server,monitor,branch}.svg`).

## Toggle

`ranch-hide.toggle` flips shared `ranch-hide.hidden` (anything but `true` counts as off). Every mod that draws names re-renders at once.

- Key: `cmd-shift-h` under `layout:ranch` in `keys.json`.
- Palette: **Hide Names / Show Names** (group View).
- `ranch-usage` flips the same key with its hide button and `h`.

The command reaches the status bar copy, so it works only while the ranch layout shows (always, in practice).

## What changes while hidden

Every alias comes from `alias.js`: a pure function of the kind and the real string, so the same real name gives the same fake one in every mod.

| Where | What is made up |
|---|---|
| This status bar | machine (`alias.machine`), branch (`alias.branch`) |
| `ranch-spaces` | spaces, folders, branches, machines |
| `ranch-agents` | agent names, space names, group headers, machines |
| `ranch-pane` | folder path and terminal labels in pane headers |
| `ranch-usage` | names it draws |

Rename dialogs and copied SSH commands keep real values. The tab bar (`ranch-tabs`) does not hide names yet.

## What stays real

Pane content (terminals, editor, diff, right panel), `~`, tab numbers, program names (Claude Code, zsh), the usual branch names (`main`, `develop`, …) and conventional prefixes (`feat/`, `fix/`, …), `This computer`, and Herdr's own UI.

## Reset on app start

Hide mode is for a screenshot, so a new start of the app shows real names again. On start the status bar runs `ps` on its parent process: when that is the Herdr app, its pid and start time are the boot id. If `ranch-hide.boot` holds a different id, `ranch-hide.hidden` is turned off and the new id stored. A layout switch or hot reload keeps the same boot id, so the mode stays. Without `ps`, or when the parent is not Herdr, nothing changes. Skipped during `herdr-app check`.

## Shared keys

| Key | Value |
|---|---|
| `ranch-hide.hidden` | `true` while names are hidden |
| `ranch-hide.boot` | `"<pid> <start time>"` of the Herdr process that last saw the mode |

## alias.js

One file, byte-identical in `ranch-agents`, `ranch-hide`, `ranch-pane`, `ranch-spaces` and `ranch-usage` (a mod imports only from its own folder). Never edit one copy alone. `node --test mods/ranch-hide/alias.test.mjs` tests the functions and that every copy is the same.

## Dropped in the rewrite

Nothing the user sees. The bar's other `workspace-status` behaviour is all kept.
