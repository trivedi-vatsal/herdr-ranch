# Spaces (`ranch-spaces`)

The ranch sidebar's list of spaces. Spaces can be grouped into named, foldable folders, one level
deep. Each row shows the space's avatar, its agents, its git state and its containers. The real
space order follows the sidebar, so `space.next`, `space.prev` and `space.select:N` follow it too.

Layout block: `spaces` in `layouts/ranch.json`, `mod: ranch-spaces`. `mod.json` has `place: none`.

## Header

- "Spaces" label, then two buttons: **folder+** (tooltip "New folder") opens the naming dialog for
  a new folder at the top of the list; **+** runs `space.new`.
- Right-click the header: the root menu.
- In the rail (see below) only the **+** shows, centred.

## Rows, top to bottom

The list is the folder model's root, in order: loose spaces and folders. Under a folder header come
its spaces, indented 14 px. A space that isn't in the model yet (waiting for its git) goes last.

### Space row (30 px)

- **Avatar**: an 18 px rounded square in the space's colour (`space.colors`), with the first letter
  of the shown name upper-cased, or its whole leading emoji.
- **Agent badge** on the avatar's top-right corner, when the space has agent sessions: how many.
  Filled in the colour of the most urgent agent (blocked > done > working); a plain ring when all
  are idle. An idle agent marked unread in `ranch-agents` (`agents.unread[address]`) counts as done.
- **Name**: the space's name, never shrinking below 48 px.
- **Git tail**, right-aligned, dim, only what's unusual: the repo name (left out when the name
  already says it, or on a worktree row), the branch (left out on `main`/`master` or when the name
  says it), joined by ` · `; then `↑ahead` in green and `↓behind` in pink when non-zero. Comparisons
  ignore case and a leading emoji.
- **Container buttons** at the end (see Containers).
- Active space: selected background. Others: hover background.
- **Click** selects the space. **Right-click**: the space menu. **Drag**: see Dragging.

### Worktree rows (28 px)

A space whose checkout is a linked worktree of a repo that another space has as its main checkout is
drawn under that space (`├─`/`└─` order), with a branch icon instead of an avatar and its agent
badge inline. It moves with its main space (into folders, out of them, by drag) and can't be dragged
itself; clicking selects it. Its menu has no "Move to" part. When the main space closes, the
worktree space becomes an ordinary row.

### Folder header (28 px)

- Folder icon, name (medium weight), chevron (down open, right folded).
- Folded: the number of spaces inside (worktree rows count), and a coloured `●` when one of them is
  blocked or done (blocked wins). Folded with the active space inside: header text is bright and the
  list scrolls to the header.
- Hover (nothing dragged): a **+** before the chevron, tooltip "New space in <name>": the same as
  the folder menu's "New space here".
- **Click** folds/unfolds. **Right-click**: the folder menu. **Drag** reorders it.

### Empty folder

An open folder with no spaces shows a "No spaces" row (24 px) as a drop target. Right-click: the
folder menu.

### Below the list

The empty area under the rows: a drop there moves a space (with its worktrees) to the end of the
root, out of any folder; a folder dropped there goes last. Right-click: the root menu.

### Loading

When nothing can be shown yet (a layout is loading, or new spaces wait for their git), one
"Loading…" row ("…" in the rail).

## Rail (narrow sidebar)

When the `sidebar` layout node is narrower than 160 px (`ranch-agents` collapses it), rows become
32 px cells: a space is its position number (1-based, the real order) plus a status mark (`●` in
the status colour for blocked/done, `·` otherwise); click selects. A folder is a folder icon with
its urgent `●`, tooltip "name" or "name · count" when folded; click folds; right-click its menu; it
is highlighted when folded over the active space. Folded folders hide their cells; empty folders
show nothing more. No dragging, no menus on space cells.

## Dragging

Press a row or folder header and move: the pressed row dims and a 2 px accent line or highlight
shows where it would land. Release over a target drops; release without one is a click. Leaving the
list or releasing elsewhere cancels.

| Dragged | Over | Lands |
|---|---|---|
| space | top half of its node's first row | before that space, in its folder (or root) |
| space | anywhere else on a space's rows | after that space, in its folder (or root) |
| space | folder header, top 8 px | before the folder, at the root |
| space | folder header, below that | first in the folder (highlight) |
| space | "No spaces" row | into that folder |
| folder | folder header | before/after it (by half) |
| folder | loose space row | before/after that space |
| folder | a space inside another folder | after that folder |
| folder | "No spaces" row of another folder | after that folder |
| either | the area below the list | last, at the root |

A space never drops on itself; a worktree row never drags. A space only goes into a folder of its
own machine. A space's worktree rows travel with it, right after it.

## Menus

Popups (236 px wide, as tall as their items). ↑/↓ move, Enter runs, Esc closes; click runs.

**Space menu**
1. Rename (hint: the `space.rename` key) → `space.rename {id}`.
2. In a git repo: New worktree, Open worktree (Herdr's `worktree` dialog). A linked worktree also
   gets Remove worktree.
3. Local spaces: open the project (repo top, else the space's folder) in each desktop app
   `external-apps.js` finds.
4. Per container: Start/Stop `<kind> <name>` (hint: "starting"/"stopping" while it runs, then
   inert). A running stack with a site URL on a local space: Open site (hint: the URL without
   scheme; hidden with hide names) → default browser.
5. Not a worktree row: "Move to" heading, then each folder of the space's machine except its own
   (more than 7 scroll in a fixed box), Out of folder (when in one: to the root right after the
   folder), New folder… (naming dialog; the new folder takes the space's place and the space goes
   in).
6. Close → `space.close {id}`.

**Folder menu**: New space here (the folder unfolds and waits: the next new space on its machine
within 30 s goes in; then `space.new` on that machine, which starts at the machine's home); Rename (naming
dialog, current name selected); Remove folder (hint "spaces stay" when not empty: its spaces take
its place at the root, nothing closes).

**Root menu**: New folder (on the shown space's machine); New space (hint: the `space.new` key).

## Naming dialog

440×196 dialog: title ("New folder" / "Rename folder"), "Name" field focused (rename: text
selected), Cancel / Save. Enter or Save saves a non-blank name (whitespace collapsed, trimmed, at
most 60 characters); Save is dimmed while blank. Esc or Cancel closes. A new folder without a space
goes first in the root.

## Where spaces go by themselves

- **New space**: once its git is known (or after 1.5 s), it's placed: a worktree of a shown main
  space right after it (in its folder); else into the folder waiting from "New space here" (same
  machine, within 30 s); else into the folder its project was last filed in; else last at the root.
- **Project memory** (`projects`): a space's project is its repo (`repo:` + JSON `[machine,
  git-common-dir]`), else its folder (`dir:` + JSON `[machine, folder]`), and nothing for an
  unnamed `~` space or one at home. Filing a space into a folder remembers its project there;
  moving it out forgets it unless another space of that project is still in that folder. Every
  filed space with known git keeps its project remembered (first folder wins).
- **cd into a filed project**: a loose space whose project changes (seen while the sidebar runs,
  not across restarts) to one filed in a folder moves into that folder.
- **Closed spaces** leave the model once their machine's layout has been ready for 5 s (so a
  loading layout doesn't empty the folders). Folders stay, even empty.
- **Real order**: after each change the sidebar issues `space.move` so Herdr's space order matches
  the drawn order (root order, folders expanded, worktrees after their main), per machine. If the
  order still differs a second later, it tries again.

## Space colours (`space.colors`)

`{ spaceId: "ansi1".."ansi6" | "#rrggbb" }`. While every layout is ready and spaces are listed:
closed spaces' entries are removed, and each space without one (except one named `~`) gets the least-used of
ansi6, ansi3, ansi4, ansi5, ansi2, ansi1. Drawn as fixed hex per name (ansi6 #22a99a, ansi3
#e3814f, ansi4 #5b8def, ansi5 #8b7cf6, ansi2 #3fae6a, ansi1 #d9649a). `ranch-usage` reads it.

## Git

For each place (machine + the space's first terminal's live folder, else its folder):
`git rev-parse --show-toplevel` and `--git-common-dir`, then the branch (`symbolic-ref`, else
"(detached)") and ahead/behind of upstream. "not a git repository" is remembered; any other failure
keeps the last answer and is asked again later. Places are looked at when first seen, when a space
moves to another place, when a terminal in the space goes from busy (an agent working, or a
program over its shell) to idle (in every place of that repo), when a local repo's git folder
changes (folder watch), and every 60 s while the window is in front. At most 6 places at once.

## Containers

A space's project folder (repo top, else its place) is searched for DDEV projects and Docker
Compose stacks: in it or up to 3 folders down, and a DDEV project it sits inside. Not for `/`,
one-level folders, home or anything holding home. More than 4 found: none shown (it holds projects).

- Running state: `ddev list --json-output` and `docker compose ls --all --format json`, per
  machine, every 15 s while the window is in front. Never-started stacks: one `find` per project
  folder, every 5 min. Both also at start and after every start/stop.
- Compose stacks whose files live in `.devcontainer/` are dev containers, named after their project.
- Button (20 px) per kind: project stacks (site glyph if all DDEV, else the Docker whale), then dev
  containers (devcontainer glyph). Dot: green all running, amber partly, none stopped; a spinner
  while starting/stopping. Hover: play/stop glyph. Click: stop all running ones, or start all.
  Tooltip: each stack's state, and "Click to start/stop".
- Start: `ddev start`; `docker compose -p <project> start` for an existing stack;
  `docker compose up -d` for one never brought up. Stop: `ddev stop` / `docker compose -p … stop`.
  Up to 10 min. Failure: an error toast "Couldn't start <stack>" with the last 6 lines.

## Hide names

While `ranch-hide.hidden` is `true`, what's drawn uses `alias.js`: space names (and so avatars),
folder names (distinct among folders, assigned in folder-id order, same in sidebar and menus),
repo and branch in the git tail, stack names (tooltips, menu, toasts), the folder + tooltip, and
the site URL hint is blanked. Ids, ordering, comparisons and the model use the real names.

## Commands (palette and `keys.json`)

| Command | Meaning |
|---|---|
| `ranch-spaces.new-folder` | Naming dialog for a new folder on the shown space's machine |
| `ranch-spaces.fold-all` | Fold every folder |
| `ranch-spaces.unfold-all` | Unfold every folder |

## Shared keys

| Key | R/W | Use |
|---|---|---|
| `space.folders` | RW | `{ root: [spaceId \| { id, name, folded, on, spaces }], projects: { key: folderId }, next: { folder, at } \| null }`. Written only on a real change. Malformed entries dropped; a space listed twice stays where it's first; a folder missing `on` takes its first space's machine. |
| `space.colors` | RW | Avatar colours (above). |
| `agents.unread` | R | From `ranch-agents`. |
| `ranch-hide.hidden` | R | From `ranch-hide`. |
| `ranch-spaces.open` | RW | Menu → sidebar hand-off: open a project in an app `{ app, path, dir, on, at }`. |
| `ranch-spaces.stack` | RW | Menu → sidebar hand-off: `{ op: start \| stop \| site, on, stacks, url, at }`. |

Hand-offs exist because the menu popup is gone before its work would finish; the sidebar takes
each request once and ignores ones older than 10 s.

`sidebar.width` / `sidebar.collapsed` belong to `ranch-agents`; this mod only reads the `sidebar`
node's width from the layout.

## Dropped in the rewrite

- **Machine sections** (per-machine headers, machine fold, login/“Copy” guidance, reconnect a rebuilt
  machine, logout warning, "New space there", per-machine loading rows): no remote machines are
  configured (`hc machine ls` is empty). Remote spaces, if any appear, are listed in the same list;
  folders still keep their `on` and only take their machine's spaces.
- **Splitting legacy folders** that held several machines' spaces: no such data exists. A folder
  now just drops spaces of another machine (they go back to the root).
- **Folder + via `herdr-app do space.new`**: the + and "New space here" now share one path (the
  waiting-folder `next`, then `space.new`). Both start the space at the machine's home as before,
  and both unfold the folder (the menu item used not to). A space made elsewhere in those 30 s
  could take the folder's slot instead; rare, and it's one drag to fix.
- The `glyph`/`tone` exports (no other mod can import them).
- Colours are no longer pruned while a layout is loading (the old code could wipe and reassign
  them at start-up when no spaces were listed yet).
- `herdr-app check` no longer writes `space.folders` or reorders spaces, and starts no polling.
