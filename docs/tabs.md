# Tabs (`ranch-tabs`)

The tab bar along the top, and the one place that opens and closes tabs for the other ranch mods.

## What you see

- One chip per tab of the active space: the program's icon, the name, then any of: plan progress (`3/7`), a dot for unsaved changes, a spinner while an agent works, a coloured dot when it's blocked or done. The active tab has a border and a close ×. A zoomed tab ends in `Z`.
- **Names.** A name you gave stays. Otherwise the tab is named after its program (`Terminal` when there is none). An agent's tab shows the agent's live title once the title says something useful. Paths, `user@host`, the program's own name and the terminal's address don't count as useful.
- **File tabs** are named after the file. A plan file (`AUDIT.md`, `PLAN.md`, `TASKS.md`) is named after its folder: `rewrite-all · PLAN`.
- **Preview tab** (italic): a file opened with one click shows in the space's preview tab and takes the place of the last one. It stops being a preview once it's edited, double-clicked, or opened twice within 600 ms.
- On the right: `+` (Herdr's new menu), one button per installed agent, then the side-panel buttons (Files, Changes, Usage, History, Plans, each only when the layout has that panel). On Windows and Linux the window buttons come last.

## How it behaves

- Click selects. Double-click renames, or makes a preview tab permanent. Drag a tab onto another to move it. Right-click opens the tab menu (`ranch-menu`).
- The wheel or a touchpad swipe moves one tab per notch. A long swipe keeps going one tab per 60 px, at most one every 100 ms.
- The active tab is kept scrolled into view.
- The side panel is remembered per space: switching spaces restores that space's panel, or closes it if the space never had one.
- A space created while the app runs, whose only pane is still a plain login shell 5 s later, gets its home page (`ranch-home`) instead. Spaces restored at start and agent or task shells are left alone.

## Commands (`ranch-tabs.<verb>`)

| Verb | Does |
|---|---|
| `close-tab[:tab]` | Closes the tab (default: the active one). A file tab first asks its editor, which asks about unsaved changes. An editor that doesn't answer within 1 s is closed as it is. Closing a space's last tab opens its home page first, so the space stays. |
| `drop-tab:tab` | Same, without asking the editor (the editor sends this once its file is closed). |
| `close-pane[:pane]` | Closes the pane (default: the focused one). The tab's last pane closes the tab, as above. |
| `open-file` | Opens the request in shared `ranch-tabs.open` (`{ tab?, path, on?, select?, keep? }`): reuses a tab already showing that file, otherwise the preview tab, otherwise a new tab. Records it in `ranch-tabs.recent` and hands it to the editor through `ranch-editor.open`. |
| `close-files:tab` | Closes every file tab in that tab's space, except those with unsaved changes. |
| `close-others:tab` | Same, but keeps the given tab. |

## Shared keys

| Key | Owner | Shape |
|---|---|---|
| `ranch-tabs.open` | any mod | `{ tab?, path, on?, select?, keep?, at }`, then `run("ranch-tabs.open-file")` |
| `ranch-tabs.recent` | ranch-tabs | `{ [space folder or id]: path[] }`, newest first, 8 per space |
| `ranch-editor.open` | ranch-tabs | the request plus `{ tab, replace, at }` |
| `ranch-editor.shown` | ranch-editor | `{ [tab]: { path, on, dirty } }` |
| `ranch-editor.close` | ranch-tabs, cleared by ranch-editor | `{ tab, at }` |
| `ranch-plans.progress` | ranch-plans | `{ [folder]: { [plan]: { done, all } } }` |

## Left out

- Hidden names (screen-share disguise) come with `ranch-hide`.
