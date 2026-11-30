# Ranch Editor

Native Herdr editor, one file per Ranch workspace tab. Current behavior and
remaining work are in `docs/editor.md`.

Run `sh scripts/link.sh` from the repo to install the symlink and merge the
Ranch key sections. Switch to the `ranch` layout. Other Ranch mods open a file
by setting `ranch-tabs.open` to `{ tab, path, on, select, at }` and running
`ranch-tabs.open-file`; `ranch-tabs` creates the editor pane with `{ tab }`.
Do not infer a tab ID from keyboard focus during initialization: the app may
still report the previously selected tab.

- `main.js`: native view, request handling, persistent draft, toolbar and keys.
- `document.js`: disk snapshots, conflict decisions, search/replacement, next occurrence (Cmd+D), indentation and coordinates.
- `document.test.mjs`: snapshot safety, regex/case search, capture replacements, next occurrence and text helpers.
- `lines.js` / `lines.test.mjs`: line moves, duplication and syntax-aware comments.
- `markdown.js` / `markdown.test.mjs`: Markdown formatting, lists and submit continuation.
- `diff.js` / `diff.test.mjs`: bounded line comparison and change navigation.
- `git.js` / `git.test.mjs`: read-only HEAD snapshots, object caching and real Git tests.
- `remote.js`: chunked remote save protocol, run through Herdr's `exec`.
- `remote.test.mjs`: real local-shell protocol tests, including stale and failed writes.
- `prettier.js` / `prettier.test.mjs`: Prettier kinds, shared text size and shell formatting.
- `mod.json`: focus support and command-palette actions.

Check with `herdr-app check mods/ranch-editor` and
`node --test mods/ranch-editor/*.test.mjs`.

Local and remote saving are supported. Remote saves preserve permissions and
symlinks, compare disk text before writing, and retain recovery snapshots when
the final write fails or its outcome is unknown. That final comparison and write
are separate operations; simultaneous external writers can race them. A failed
write can leave partial text. Real remote-machine validation is still pending
because Herdr has no configured remote machines on this setup.
Find supports case and regex toggles. Regex mode uses JavaScript captures in
replacements; literal mode preserves dollar signs. Invalid patterns show inline
errors. Regex runs synchronously and has no timeout for expensive patterns.
Git marks compare unsaved text with HEAD. Alt+F3 / Alt+Shift+F3, the change-count
button and strip clicks select changes. The strip maps the whole file; wrapped
lines can shift their displayed positions. Large diffs use one coarse mark
(`~` in the count). Git runs on the file's machine; real remote validation remains pending.
Escape closes Find (or cancels the close prompt) and returns the keyboard to the
source. Cmd+Shift+F sends a one-line selection to `ranch-search.ask` and runs
`ranch-search.open`. Cmd+D selects the next copy of the selection, or the word at
the caret, wrapping around.
Unlink with `sh scripts/link.sh --off`; merged key bindings remain in Herdr's
keys file, so switching to another layout is recommended before unlinking.
