# Ranch Git

The focused pane's repository in the panel stack's **Changes** slot: a commit graph, branches/remotes/tags/stashes, and the uncommitted files with stage, commit, fetch, pull and push. Full behaviour: `docs/git-panel.md`.

Run `sh scripts/link.sh` from the repo; `layouts/ranch.json` block `changes` uses `mod: "ranch-git"`.

## What you see

- **Header:** "Git", repo folder name, Fetch / Pull (behind count) / Push (ahead count) icon buttons; below, the branch button (opens the picker) and a Changes N · Graph · Refs switch. A banner while a rebase/merge/… is under way; a note line for errors (✕) and short info.
- **Graph:** 26 px rows, lanes 12 px apart (at most 9), HEAD ring, hollow merges, dashed uncommitted row on top, up to two ref pills, subject, CI dot, author initials, age. "Load more" row per 1,000 commits.
- **Refs:** foldable Branches / per-remote / Tags (50, then "Show all") / Stashes.
- **Detail** (lower 42%, 170–460 px): commit or stash message and files, or the uncommitted lists with the message box (sparkle writes it with Claude Haiku) and the Commit / Push button.

## Built from

- `main.js`: the panel (`GitPanel`); also routes overlay props `picker` / `menu` / `naming` / `confirm` to their classes.
- `git.js`: git read flags and argument lists, porcelain parsers, text helpers, the commit-message prompt and cleanup (no `herdr` import).
- `lanes.js`: graph lane layout. `tree.js`: file tree rows.
- `ops.js`: `ranch-git.request` hand-off and every git write (`perform`), each run through `git-guard.js`.
- `git-guard.js`: shared with `ranch-diff`, **byte-identical**: never edit one copy alone.
- `menu.js` (right-click menus), `dialogs.js` (Confirm, Naming), `picker.js` (branch / review-base picker).
- `checkout.js`: finds terminal panes in a checkout of a branch (Go to Open Checkout).
- `hub.js`: `gh` PR and workflow-run marks. `write.js`: `claude -p` commit message.
- Herdr: `exec`, `watchFolder`, `openOverlay`, `setShared`/`shared`, `nextCommand`, `run` (`pane.split`, `pane.focus`, `tab.select`, `ranch-tabs.open-file`). Icons here plus `mods/workspace-chrome/{git-branch,chevron-*,check,plus,minus,folder,spinner}.svg`.
- Diffs: `setShared("ranch-diff.open", { tab, on, at, root, source, path, group })`, then focus or split a `ranch-diff` pane. Files: `setShared("ranch-tabs.open", { tab, path, on, at, select: null })` + `run("ranch-tabs.open-file")`. Reads `ranch-git.index-changed` from `ranch-diff`.
- Palette (`mod.json`): `ranch-git.branches`, `.fetch`, `.pull`, `.push`, `.refresh`, `.write`.

## Watch out

- Every write carries `expect` (branch, ref SHAs as shown) and is refused when stale; keep that when adding an op.
- Reads use `git.READ` so they never touch `.git` (else the folder watch loops).
- Overlays are separate copies: they can't run git themselves, only `ops.request`.
- `localStorage` is written in `render` (`remember`), not after an `await`.
- Graph line shapes are cached (`this.paths`): rebuilding them per draw grows shared memory.

## Done when

- `herdr-app check mods/ranch-git` passes; `node --test mods/ranch-git/*.test.mjs` passes (the real-git test uses a temp repo).
- In the ranch layout: the panel follows the focused terminal's repo; Graph, Refs and Changes show; clicking a file opens its diff in `ranch-diff`; stage, commit and push work; a stale action (switch branch in a terminal, then act) is refused with a message.
