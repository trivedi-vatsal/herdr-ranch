# Git (`ranch-git`)

The repository of the focused pane, in the panel stack's **Changes** slot (`layouts/ranch.json`, block `changes` → `ranch-git`). History as a graph, branches/remotes/tags/stashes, what is not committed, stage and commit, fetch/pull/push. A click on a file shows its diff in the tab's `ranch-diff` pane. It never rebases, merges, cherry-picks, resets, force-pushes or deletes an unmerged branch: those stay in a terminal.

## Which repository

- The focused pane's live folder (`panes()[i].cwd`), else `focused().cwd`, else the active space's folder. Machine: the space's `machine`; for a focused layout terminal block (no pane), the machine prefix of its address.
- While a **mod pane** (diff, editor) has focus, the panel keeps the repository of the last terminal pane focused in that tab.
- The folder's repository is found with `git rev-parse` (`git-guard.js` `probe`): its top folder, git dir, common dir and any operation under way. Not in a repository: "Not a git repository". No folder: "No folder".
- Switching to another folder/machine forgets everything shown (selection, message, details) and reads the new one.

## Reading

- Only while the panel is **on screen**: its layout block and every ancestor not hidden, every stack around it showing its way. A copy not found in the layout counts as shown.
- While Herdr is not the active app (`window().active === false`) nothing is read; the first tick back reads at once.
- A 1.5 s tick reads when something is due: a change under the repository folder (`watchFolder`, this machine only; a worktree's common git dir is watched too), every 15 s here, every 8 s on another machine. A read is never restarted sooner than 4× the last read's duration.
- One read: `status --porcelain=v2`, refs (`for-each-ref` heads/remotes/tags), stash list, remote names, numstat of unstaged and staged changes, all in parallel. The log (`--branches --tags --remotes HEAD --date-order`, not `--all`) is read again only when refs, stashes, HEAD, branch, dirtiness or the page size changed.
- Every read passes `--no-optional-locks -c core.fsmonitor=false -c diff.autoRefreshIndex=false` so it writes nothing under `.git` (which would retrigger the watch).
- Errors from a read are shown in place of the graph.

## Header

- **Row 1:** "Git", the repository's folder name, then (with a repository) **Fetch**, **Pull** and **Push** buttons.
  - Fetch: every remote, `--prune`. Spinner while it runs.
  - Pull: fast-forward only, from the current branch's upstream. Label: commits behind. Disabled without an upstream or with one that is gone.
  - Push: to the upstream; a branch without one goes to `origin` (else the first remote) and starts tracking it. Never forced. Label: commits ahead. Disabled when there is nowhere to push (no remote, or upstream gone).
  - Right-click the row: the **repository menu**.
- **Row 2:** the branch button (icon, branch name or "detached at abc1234" or "no commits yet", chevron, "upstream gone" in red) opens the **branch picker**. Then the view switch: **Changes N** (N = changed files), **Graph**, **Refs**. The view is remembered.
- **Banner** while a rebase, merge, cherry-pick, revert or bisect is under way: "<Op> in progress: finish or abort it in a terminal. Actions wait until then."
- **Note line:** the last error (red, with ✕ to dismiss; stays until dismissed or replaced) or an info note ("Copied", "Kept as a stash", …; gone after 5 s).

## Graph view

- One row per commit, newest first, with lanes drawn per row (`lanes.js`: a lane that ends stays empty so lines to its right never move; the leftmost empty lane is reused). At most 9 lanes; wider histories overlap in the last one. Lines curve into and out of commits.
- **HEAD** is a ring; a merge and the uncommitted row are hollow; others are dots. Lane colours cycle through theme ANSI colours.
- **Uncommitted changes (N)** is a row of its own on top, hanging from HEAD by a dashed line, when anything is uncommitted and HEAD exists.
- A row: up to two **ref pills** (+N for more; the current branch filled in its lane colour and first, other local branches outlined, remote branches and tags muted, a tag with a tag icon; a local branch at the same commit as its upstream shows one pill with a small remote icon instead of two), the subject (muted for merges), a CI dot (GitHub, below), the author's initials in a circle coloured by a hash of the name, and the age ("now", "5m", "3h", "2d", "6w", "4mo", "2y").
- First 1,000 commits; a **"N commits shown · Load more"** row below the list reads 1,000 more (up to 10,000).
- Click a row: select it (detail below). Right-click: **commit menu**, or the **changes menu** on the uncommitted row.

## Refs view

Foldable sections (fold state remembered): **Branches**, one per **remote**, **Tags**, **Stashes**, each with a count.

- Branch: check icon in accent for the current one (bold), else a branch icon; open pull request number with its checks dot (GitHub); "gone"; ↑ahead ↓behind; age of its tip. Click: select its commit (stays in Refs). Double-click a non-current branch: switch to it. Right-click: **branch menu**.
- Remote branch: name without the remote, age. Click selects its commit. Right-click: **remote branch menu**.
- Tag: newest first, first 50 then "Show all N". Click selects its commit. Right-click: **tag menu**.
- Stash: its message, age. Click selects it. Right-click: **stash menu**.
- A ref whose commit is not among those read says "That commit is not among the N read: load more in the graph".

## Detail (lower part of Graph and Refs; all of Changes)

The lower part is 42% of the panel's height, kept between 170 and 460 px (and never squeezing the list under 200 px).

- **Nothing selected:** "Select a commit to see what it changed".
- **Commit:** subject, body (paragraphs re-joined to wrap; lists, quotes, trailers and indented lines kept; cut at 1,200 chars), author · date ("22 Nov 2026, 14:05"), CI status (GitHub: "failed"/"running"/"passed", click opens the run), short ID (click copies the full ID). Then "N files" with total +/−, the list/tree toggle, and the files. Click a file: its diff in `ranch-diff`. Right-click: **file menu**.
- **Stash:** message, `stash@{n}` · date, **Apply** (keep) and **Pop** (apply and drop) buttons, then its files like a commit; files git did not track (the stash's third parent) are marked U and open with group `untracked`.
- **Uncommitted** (the uncommitted row selected, or the Changes view): see below.
- After each read: a selected commit that is gone, a stash that is gone, or the uncommitted row with nothing uncommitted (and no push offer) is unselected. With nothing selected: the uncommitted row if dirty, else HEAD's commit.
- Commit details are read once per commit (kept for the last 60). A first commit is compared with the empty tree.

## Uncommitted changes, stage and commit

- **Staged · N** heading with list/tree toggle and **Unstage all**; **Not staged · N** (or **Changes · N** when nothing is staged) with list/tree toggle (only when there is no staged list), **Stash all** and **Stage all**.
- A file row: mark (M, A, D, U untracked, ! conflict; green for A/U, red for D/!, yellow otherwise), file name, folder (list mode), +/− counts. On hover, + (stage) or − (unstage) replaces the counts; conflicted files have no button. Click: diff in `ranch-diff` (group `staged` / `unstaged`). Right-click: **file menu**.
- **Tree mode** (remembered): files under their folders, folders first, single-child folder chains joined ("src/app"), each folder foldable (remembered per list and path) with its file count.
- At most 300 files drawn per list, then "and N more". Nothing at all: "Committed. Nothing else to commit."
- **Message box** at the bottom: grows 1–9 lines; Enter is a new line; **Cmd+Enter** commits; Esc leaves the box. Accent border while typing.
- **Commit button:** "Commit N file(s)" with something staged; "Commit all (N)" with nothing staged (stages everything first); enabled with a message, changes, nothing running and no operation under way. "Committing…" while it runs.
- **Push offer:** after a commit, while the message is empty, the branch hasn't changed and HEAD is that commit with something to push, the commit button becomes **Push ↑N** (or **Push** for a first push that starts tracking). Selecting anything else or pushing ends the offer.
- **Write the message:** the sparkle in the message box (or `ranch-git.write`) asks `claude -p --model haiku` for a Conventional Commit message in the repository's style. Spinner while writing; the answer replaces the message, fences/quotes stripped, one blank line after the heading, body wrapped at 72. It runs on this Mac in the home folder with no tools, no MCP, no slash commands and no session kept. It is sent the diff about to be committed (staged, else everything; cut at 60,000 chars), up to 12,000 chars of new files (3,000 each; binary ones named only), the branch name and the last 12 commit messages, all fenced as data. A result for a repository no longer shown is dropped. Errors go to the note line.

## Menus (right-click; ↑/↓ move, Enter runs, Esc closes)

- **Commit:** Copy Commit ID, Copy Subject · New Branch Here… (switches to it when the commit is HEAD), New Tag Here… · Open Commit on GitHub, Open Workflow Run (GitHub).
- **Branch:** Go to Open Checkout (not current, checked out in a worktree), Switch to Branch (not current), Pull from upstream (current) or Fast-forward to upstream (not current, behind and not ahead), Push to upstream or Push to origin and Track · Show in Graph, Review branch…, New Branch from Here…, Copy Name · Open Pull Request #N (GitHub) · Delete Branch… (not current; confirm).
- **Remote branch:** Switch to "x" (a local branch of that name exists) or Switch to It as "x" (creates a tracking branch) · Show in Graph, Review branch…, Copy Name · Open Branch on GitHub (origin only).
- **Tag:** Show in Graph, Copy Name, New Branch Here…, Push Tag to origin · Delete Tag… (confirm).
- **Stash:** Apply, Apply and Drop · Drop Stash… (confirm).
- **File:** Stage / Unstage (uncommitted), Open in Editor (not deleted), Copy Path · Discard Changes… / Remove… (unstaged, not conflicted; confirm).
- **Uncommitted row:** Stage All, Unstage All, · Stash All.
- **Repository (header):** Fetch, Review branch… (on a branch), New Branch… (switches to it) · Open on GitHub.
- **Checkouts:** when several spaces have the branch open, one entry per space ("2 · name").

## Dialogs

- **Confirm** (delete branch, delete tag, drop stash, discard): title, what happens, Cancel / the action. Enter confirms (not a held Enter), Esc cancels.
  - Delete branch: only `git branch -d`; not fully merged → "“x” has commits that are in no other branch. To delete it anyway: git branch -D x". Remote untouched.
  - Delete tag: local only.
  - Discard: the file's changes, staged ones too, become a stash "Discarded: path" ("Kept as a stash"); untracked files are removed the same way ("Remove").
- **New branch / tag:** name field; live validation (no spaces, `~ ^ : ? * [ \`, leading dash, bad slashes, `..`, trailing `.`/`.lock`, `@{`; git has the last word). Enter or Create; Esc cancels. A new branch from HEAD's commit is switched to (`switch -c`), guarded on HEAD still being that commit. The new branch or tag's commit is selected and scrolled to.
- **Branch picker** (header branch button, `ranch-git.branches`): search box, local branches (current first, then newest) then remote branches. Row: name, tip subject, "Upstream gone", ↑/↓, "Current"/"In a worktree"/"Remote". ↑/↓ move, Enter or click picks.
  - Current: nothing. Local branch in another worktree: go to its open checkout. Local: switch. Remote: switch to the local branch tracking exactly that remote ref, else create one (`switch --track`); a local branch of that name tracking something else → error, nothing done.
- **Review base picker** (Review branch…): the same list without the branch itself, `origin/main`, `main`, `origin/master`, `master` first. Enter opens `ranch-diff` with `{ kind: "branch", branch, base }` (full refs) in the tab the menu was opened from, only if that tab is still focused.

## Go to Open Checkout

Finds terminal panes, in spaces on the repository's machine, whose live folder is a checkout (same git common dir) with that branch checked out (one shell call on that machine). Prefers the selected tab, then the focused pane, then an agent. One space: select that tab and focus the pane. Several: the checkouts menu. None: "No open terminal is in this branch’s checkout." Dropped if the folder or tab changed meanwhile.

## Safety

- Every write goes through `ops.perform`, which first runs `guard()` (`git-guard.js`, shared byte-for-byte with `ranch-diff`): the folder must still be the same checkout top, and no rebase/merge/cherry-pick/revert/bisect under way (fetch skips this check). Then `expect`, what the panel showed: the branch HEAD is on (`branch`), and refs still at the same commits (`refs: [[name, sha]]`), e.g. the branch tip clicked, the stash ref, the tag. Mismatch: "The branch changed (now x): nothing was done" / "x is not what it was a moment ago: nothing was done".
- Stage all and commit all refuse while files are unmerged.
- Writes use `--literal-pathspecs` and `--` before names; network commands run with `GIT_TERMINAL_PROMPT=0`; writes time out after 2 minutes.
- One write at a time: another → "Something is still running: try again in a moment". Fetch/pull/push/commit buttons go dim while one runs.
- git's error is reported without hints; "would be overwritten" → "Uncommitted changes would be overwritten: commit or stash them first".

## GitHub marks

When `gh repo view` works in the repository (installed, logged in, on GitHub), read on its machine every minute while shown (every 15 s while a workflow runs, every 10 min when it is not on GitHub; again right after a push): open pull requests (up to 60) and workflow runs (up to 60). A branch shows its PR (a fork's PR counts only at the same commit as the branch or its upstream) with the worst state of its checks (red fail, yellow running, green pass); clicking a failing one opens the failing check's page. A commit shows the dot of its worst run. Nothing on GitHub is changed. Without `gh`: no marks, nothing said.

## Opening diffs and files

- Diff: `setShared("ranch-diff.open", { tab, on, at, root, source, path, group })`, then focus the tab's `ranch-diff` pane or split one right of the focused pane (`pane.split { mod: "ranch-diff", props: { tab } }`). Sources: `{ kind: "work" }`, `{ kind: "commit", sha, parent, title, sub }`, `{ kind: "stash", sha, title, sub }`, `{ kind: "branch", branch, base }`.
- File: `setShared("ranch-tabs.open", { tab, path, on, at, select: null })` then `run("ranch-tabs.open-file")`.

## Commands (palette in `mod.json`; work while the panel is shown)

| Command | Does |
|---|---|
| `ranch-git.branches` | branch picker |
| `ranch-git.fetch` | fetch all remotes |
| `ranch-git.pull` | pull, fast-forward only |
| `ranch-git.push` | push the current branch |
| `ranch-git.refresh` | read again now |
| `ranch-git.write` | write the commit message |

`ranch-git.picker-prev` / `picker-next` are bound by the picker itself to ↑/↓ inside its search field. No `keys.json` entries.

## Shared keys

| Key | Direction | Payload |
|---|---|---|
| `ranch-git.request` | menu/dialog → panel | `{ op, root, on, expect?, at, … }`; taken by the copy showing that repository; older than 10 s is dropped |
| `ranch-git.index-changed` | read (written by `ranch-diff` after hunk staging) | `{ root, on, at }` → read again |
| `ranch-diff.open` | write | see above |
| `ranch-tabs.open` | write | see above |

## Remembered (mod `localStorage`)

`view` (changes/graph/refs), `tree` ("1"), `folded` (Refs sections and tree folders).

## Left out

Dropped in the rewrite; none had a recorded use (the old panel's stored state had `view`, `tree` and `folded` only):

- **Several repositories** (choosing a nested/parent repository, the repo strip, status peeks): no choice was ever stored.
- **Draggable split** between list and detail: never dragged.
- **Choosing who writes** (Claude Sonnet, Codex): never changed from the default, Claude Haiku.
- **CI failure window** (failed jobs, step log, copy log): the failing run or check opens on GitHub instead.
- **Release labels** on tags and "Open Release on GitHub".
- **Auto-load on scroll** near the end of the graph: the "Load more" row stays.
- Mouse back button in Refs, pinned-folder test props (`root`/`on`/`view`).

Check: `herdr-app check mods/ranch-git`. Tests: `node --test mods/ranch-git/*.test.mjs`.
