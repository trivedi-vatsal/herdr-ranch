# Home (`ranch-home`)

The home page for a space: git summary, running terminals, recent files, plans, and quick starts for shells and agents.

## When it shows

- `ranch-tabs` opens it when a space's last pane closes, so the space stays open.
- It replaces a lone login shell on a brand-new space after five seconds.
- A new tab can split to home with `{ tab }` in props (set by `ranch-tabs`).

## Props

| Key | Meaning |
|---|---|
| `tab` | The tab this home pane belongs to. Required for opening files and splitting beside this pane. |

## What you see

- **Header:** space name, folder path, refresh. When the folder is a git repo: branch, ahead/behind counts, uncommitted count.
- **Start:** Terminal beside this pane; one button per installed agent.
- **Pick up where you left off:** last Claude Code session in this folder (when a log exists) and up to five paths from `ranch-tabs.recent`.
- **Running here:** other tabs in this space that have terminals (agents first). Click focuses that tab and pane.
- **Plans:** up to five newest plan folders under the space's plans directory (same rules as `ranch-plans`; reads `ranch-plans.folders` when set). Task progress bars when `TASKS.md` has boxes.
- **Changes / Recent commits:** from git in the space folder (remote runs on the space's machine).

Refreshes every 10 s and on ↻.

## Opening files

Sets `ranch-tabs.open` to `{ tab, path, on, at, select: null }` and runs `ranch-tabs.open-file`.

## Shared keys (read)

| Key | Use |
|---|---|
| `ranch-plans.folders` | `{ [space folder]: plans subpath }` — same as the Plans panel will use |
| `ranch-tabs.recent` | Recent file paths per space folder or id |

## Left out

- Does not write plan folder overrides (that is `ranch-plans`).