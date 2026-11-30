# Pane header (`ranch-pane`)

The header on every framed pane of the ranch layout: block `main` in `layouts/ranch.json` mounts it as `pane.header.content.mod` (height 30, position top, `reveal: "always"`, `lone: true`, so even a tab's only pane has one). Herdr makes one copy per pane, with `props().pane`; the header reads that pane from `panes()`. A pane no longer listed draws nothing.

## Shows

Left to right, on the theme background with a bottom border, text 12:

| Item | Content |
|---|---|
| Icon | The program's icon from Herdr's program table (tinted glyph or full-colour image); none when the program has no icon |
| Name | First of: the pane's given name (`pane.rename`); the program's name for an agent or a shell; the pane's title (a mod pane's title, a program's own title); the program's name; `shell`. Medium weight, up to 260 px, truncated |
| Folder | The pane's live folder, dim, truncated: `~` at home, `~/…` under home, else the full path. Empty for a mod pane |
| Status | Working: spinning ring. Blocked: **Needs you** pill. Done: a dot in the done colour. Idle or none: nothing |

## Actions

- Click anywhere on the header: `pane.focus { pane }`.
- While the pointer is on the header, four buttons appear at the right (each stops the click from also focusing):

| Button | Runs |
|---|---|
| Split right | `pane.split { direction: "right", pane }` |
| Split down | `pane.split { direction: "down", pane }` |
| Zoom / unzoom (icon follows `zoomed`) | `pane.zoom { pane }` |
| Close | `ranch-tabs.close-pane:<pane>`: ranch-tabs closes the pane, or its whole tab when it is the tab's last pane (a file tab's editor asks about unsaved changes first; the space's last tab is replaced by the home tab) |

## Hide names

While shared `ranch-hide.hidden` is `true` (see `docs/hide.md`):

- Folder: `alias.path(cwd, home, space name)`: `~` at home, else `~/<made-up project>` named after the segment equal to the space's real name (plus `/…` if deeper), else after the last segment.
- Terminal pane name: a given name becomes `alias.label(name, program name)` (kept when it is a number, a shell or the program's own name); otherwise the program's name, or `shell`. The terminal's own title is never shown.
- Mod pane name (e.g. the editor's file) stays real: it is content.

## Dropped in the rewrite

- Bottom-position headers. Herdr's `pane` mod moves its border to the top edge when the frame's header sits at the bottom; the ranch layout puts it at the top, so the header always borders its bottom edge.
