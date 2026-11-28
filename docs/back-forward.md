# Back and forward (`ranch-back`)

Status-bar **Back** / **Forward** arrows step through recent space and tab visits (like Slack). A step is a tab; switching panes inside a tab only updates which pane that step restores.

## UI

- Two chevrons in the `back-forward` status block (76px). Dimmed when there is no step in that direction.
- **Option** (Alt) + mouse **Back** / **Forward** buttons use workspace history. Plain side clicks stay local to the focused pane (editor diff navigation, etc.). Handlers on the status block and `mouse_down_out` on the row capture Alt+side buttons before panes see them.

## Commands

| Command | Palette | `nextCommand()` |
|---|---|---|
| `ranch-back.back` | Go Back | `back` |
| `ranch-back.forward` | Go Forward | `forward` |

Assign shortcuts in `keys.json` under `mod:ranch-back` or globally.

## History rules

- Up to **100** steps per window; reloading the mod or Herdr clears history.
- **Back** then opening a different tab starts a new branch (forward tail is dropped).
- Closed tabs are skipped when stepping. If the saved pane is gone, the tab still opens and Herdr picks a pane.
- While navigating, `goingTo` waits up to **1s** for focus to match the target tab before recording new steps.

## Implementation

- `nav.js` — step list helpers (`nextIndex`, `appendStep`, …)
- `main.js` — view, `run("space.select")` / `tab.select` / `pane.focus`