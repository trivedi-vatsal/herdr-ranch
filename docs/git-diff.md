# Ranch Diff (`ranch-diff`)

A pane beside the terminals for reading one change file by file: what is not
committed, a commit, a stash, or a branch against its base. Opened by the
[Git panel](git-panel.md); one pane per tab, reused by the next file clicked.

## Opening

`ranch-git` leaves a request in shared `ranch-diff.open`, then focuses the tab's
`ranch-diff` pane or splits one in to the right with props `{ tab }`:

```
{ tab, on, at, root, source, path?, group? }
source: { kind: "work" }
      | { kind: "commit", sha, parent, title, sub }
      | { kind: "stash", sha, title, sub }
      | { kind: "branch", branch, base }      // full refs: refs/heads/… or refs/remotes/…
group:  "staged" | "unstaged" | "untracked" (stash) | null
```

- The pane whose `tab` matches takes the request once (by `at`) and clears the
  key. A request older than 10 s is ignored (left by a window that closed).
- `path` is shown first; else the file shown before (same path and group);
  else the first file.
- The last request (with the file shown) is kept in the pane's
  `localStorage` (`last`) and shown again after a restart.
- `on` is the checkout's machine. Every read runs there with
  `git --no-optional-locks --literal-pathspecs -c core.fsmonitor=false
  -c diff.autoRefreshIndex=false`, so a read never writes under `.git`, and a
  path is always literal.

## Files

| Source | Lists | Compared |
|---|---|---|
| work | **Staged** (`--cached`), **Not staged** (+ untracked, mark `U`). With nothing staged the second is titled **Changes**. | index vs HEAD, worktree vs index |
| commit | **Files** | first parent (or the empty tree) vs the commit |
| stash | **Files**, plus **Untracked** when the stash has a third parent | `sha^1` vs stash; untracked from `sha^3` |
| branch | **Files** | fork (merge-base) or checkpoint vs branch tip |

- A file appears only when `--numstat` counts it (a touched-but-unchanged file
  is not listed) or it is unmerged (shown as `!`). Renames are off; type
  changes show as `M`.
- Each row: viewed tick, mark (A/U green, D/! red, else orange), name, folder,
  `+added −removed`. Clicking a row shows it. At most 500 rows are drawn,
  then "and N more" (the picker and J/K still reach them).
- Under 700 px wide the list is hidden and the file name in the file bar opens
  the picker.
- **Uncommitted changes refresh**: a local checkout is watched
  (`watchFolder`); a remote one is re-read every 8 s. Reads happen on a 2 s
  tick, only while this pane's tab is on screen and Herdr is the active app
  (coming back re-reads once). A read that took *t* ms is not repeated within
  4 *t*. Only one read runs at a time; a request meanwhile re-reads after it.
  The shown file is re-read each time; its rows are rebuilt only if the patch
  text changed, so scroll and styling stay put.
- Commit, stash and branch lists are read once per request.

## The diff

- Header: title (work: "Uncommitted changes" + folder; commit/stash: subject +
  `sub`; branch: branch name + "against base"), `seen / total viewed`, the
  **Unified | Split** switch (+ **Auto** when a layout was chosen), and
  **Whole file**.
- File bar: mark, name and folder, counts, `n / total`, ← →, the pencil
  (not for a deleted file) and **Viewed**.
- **Layout**: Auto (default) is Split when the pane (minus the list) is at
  least 900 px and the widest line fits in half, and the file is not added,
  deleted or untracked. `S` / `mode` flips to whichever is not shown. The
  header buttons choose Unified, Split or Auto. Kept in `localStorage`
  (`mode`).
- **Rows**: each hunk opens with `@@ old → new` and git's function name. Added
  lines tinted green, removed red. In Unified both line numbers show and the
  pane scrolls sideways; in Split each side clips its long lines.
  Removed/added runs are paired line by line; a pair's changed words get a
  stronger tint (skipped when the lines share under 30 % or are over 300
  tokens). Keywords, strings, numbers and comments are coloured for common
  code files (line-local, lines ≤ 400 chars, first ~18 000 chars of a file).
  Word and colour work stop past a budget, so huge files stay fast.
- Text uses the terminal font and size (`settings().font_size`, default 12);
  row height and gutter scale with it. Tabs expand to 4-column stops; a line
  over 2 000 chars is cut with `…`; CR line ends are hidden.
- At most 6 000 patch lines are kept; a badge says so.
- **Whole file** (`W`) re-reads the patch with all context; again returns to
  3 lines. A new file starts with changes only.
- Messages instead of rows: binary file; conflict ("open it in the editor");
  unreadable untracked file; only mode changed / empty; git error text.

## Stage and unstage a hunk

Working-tree diffs only, not in Whole file, not for untracked or conflicted
files. The hunk header shows **Stage hunk** (Not staged) or **Unstage hunk**
(Staged). Clicking it:

1. refuses while another hunk of this pane is being applied;
2. `git-guard.js`: same checkout, no rebase/merge/cherry-pick/revert/bisect
   under way, branch and HEAD as last read;
3. re-reads the file's patch; if it differs from the one shown: "The file
   changed. Review the refreshed diff and try again.";
4. pipes that hunk's own patch (exact bytes: tabs, CRLF, "No newline"; mode
   changes left out) to `git apply --cached [--reverse]` on the checkout's
   machine;
5. sets shared `ranch-git.index-changed` `{ root, on, at }` and re-reads.

A patch is not offered for binary, cut, conflicted, symlink/submodule
(non-644/755) or over-20 000-char hunks, nor for a new or deleted file with
more than one hunk. Failures show in a dismissable red line.

## Viewed

`V` or **Viewed** toggles the tick; ticking moves on to the next file not
viewed (wrapping). The header counts ticks.

- work/commit/stash: `localStorage.viewed`, keyed
  `on|root|work-or-sha|group|path`, newest 800 kept. A commit's tick is `1`.
  An uncommitted file's tick is `{ a, d, h }` (counts and a hash of the
  changed lines); it goes as soon as the counts or the changed lines differ.
- branch: see below.

## Branch review

Opened by the Git panel's **Review branch…**. Shared state, persisted, keyed
`ranch-diff.review.` + `JSON.stringify([on, root, branch, base])`:

```
{ checkpoint?: { tip, fork },
  viewed?: { '["full"|"since", path]': "oldMode:oldBlob newMode:newBlob" },
  notes?: [{ id, body, path, signature, revision, fork, from,
             anchor: { side: "old"|"new", line, text, before, after } }] }
```

- Both refs must be `refs/heads/…` or `refs/remotes/…` and resolve to commits;
  they must have a merge-base.
- With a checkpoint on the same fork whose tip is an ancestor of the current
  tip, the default range is **since my last review** (checkpoint tip → tip).
  Otherwise the whole branch (fork → tip), with a notice when the checkpoint
  is the shown tip, the fork moved, or the old tip left the history.
- Review bar: **Refresh** (re-resolve both refs), **Show whole branch** /
  **Since my last review** (when a since range exists), **Mark this revision
  reviewed** (stores `{ tip, fork }`, then re-reads), **Notes (n)**, and the
  range `from → tip` with any notice.
- Viewed keys are the range kind and path; the value is the file's raw blob
  pair, so a tick survives anything that leaves that file's diff identical.
  Ticking a file in the since range also ticks its whole-branch entry when the
  file was unchanged at the checkpoint, or its whole-branch diff up to the
  checkpoint was already ticked. Unticking it there also unticks that
  whole-branch entry when it matches the current whole-branch diff.
- **Notes**: click an added or removed line (Split: a row with both sides
  offers both) to open "Add review note" (side choice, excerpt, text;
  Cmd/Ctrl+Enter or **Save note**). A note keeps its exact original line text
  and the neighbouring line on that side as context.
- **Notes** dialog lists all notes for the comparison. Each is verified
  against the shown tip: same revision → its line; fork moved or revision not
  an ancestor → Outdated; file's blob pair unchanged → its line; else it is
  relocated only if exactly one changed line has the same side, text and
  context. Tick notes to include, **Copy review notes** copies
  "Review of B against A at TIP" and each `"path":line (side, originally
  rev)`, the quoted line, and the body. **Remove** deletes one.

## Moving and keys

While the pane has the keyboard (it takes it when focused):
`J`/`↓` next file, `K`/`↑` previous (both wrap), `V` viewed, `S` layout,
`W` whole file, `O` editor, `F` file picker. Mouse back/forward buttons:
previous/next file.

- **Editor** (`O`, pencil): sets `ranch-tabs.open`
  `{ tab, path: root/path, on, at, select? }` and runs `ranch-tabs.open-file`.
  For an uncommitted file it selects the first added line (else the first
  hunk's start). A deleted file has no pencil and `O` does nothing.
- **File picker** (`F`): a dialog searching all changed files by words in
  their path; ↑/↓ move, Enter or click picks. Picks come back through shared
  `ranch-diff.file-pick`.

Commands (`ranch-diff.<name>` in `keys.json` section `mod:ranch-diff`):
`next`, `prev`, `viewed`, `mode`, `whole`, `edit`, `files`. The header and
review bar use `unified`, `split`, `auto`, `review-refresh`, `review-scope`,
`review-checkpoint` and `review-notes` (not meant for binding). The file
picker binds ↑/↓ itself (`picker-prev`, `picker-next`).

## Dropped in the rewrite

- **Expanding a context gap** (click "Show N unchanged lines", 80 at a time,
  640 cap, Hide). `W` Whole file shows the same lines; the gap rows went with
  it, hunk headers already mark the jumps.
- **Renaming the pane** to "Git Diff Viewer" on first show; the pane keeps its
  mod title.
- **A lock across panes** for hunk staging; git's own `index.lock` refuses
  a second concurrent writer, and each pane still runs one at a time.
- **`checkpoint` command** renamed `review-checkpoint` (only the review bar
  sent it).
- **Compact header** variant under 490 px; the title and folder truncate
  instead.
- **Checkpoint race check** (another pane changing the checkpoint between
  read and click): the last click wins.

Check: `herdr-app check mods/ranch-diff`. Tests: `node --test mods/ranch-diff/review.test.mjs`
(git only in temp repos).
