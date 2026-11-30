# Ranch Diff

The diff pane beside the terminals: uncommitted work, a commit, a stash or a
branch review, file by file. Spec: `docs/git-diff.md`.

## Built from

Run `sh scripts/link.sh`. Nothing in a layout places it: `ranch-git` sets
shared `ranch-diff.open` and focuses or splits in a `ranch-diff` pane with
props `{ tab }`. Keys: `keys.json` section `mod:ranch-diff`. The pencil opens
files through `ranch-tabs.open` + `ranch-tabs.open-file`.

- `main.js`: the pane (request, lists, patch, viewed, hunk staging, review bar)
  and the switch to its two dialogs.
- `diff.js`: git args, patch parsing, rows, word marks, hunk patches.
- `review.js`: branch ranges, viewed signatures, note anchors, copied feedback.
- `syntax.js`: line-local colours.
- `notes.js`, `picker.js`: the review-notes and changed-files dialogs.
- `git-guard.js`: byte-identical copy of `mods/ranch-git/git-guard.js`; never
  edit here.

## Done when

Clicking a file in the Git panel shows it here; J/K, V, S, W, O and F work;
Stage hunk updates the panel; a branch review keeps ticks and notes across a
restart.

Check: `herdr-app check mods/ranch-diff`. Tests:
`node --test mods/ranch-diff/review.test.mjs`.
