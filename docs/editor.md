# Editor (`ranch-editor`)

One file per workspace tab, opened by `ranch-tabs`. There is no second tab strip.

## First implementation

- Accept `{ tab, path, on?, select?, replace?, at }` from `ranch-editor.open`.
  Selection lines are 1-based; columns (`start`, `end`) are 0-based UTF-16 offsets.
  Reopening the current file selects it without resetting its text or undo history.
- Show syntax-highlighted text at the terminal font size, with line numbers,
  folding, native undo/redo and multiple cursors. Wrap defaults to on and is kept
  with the draft. Detect tabs or a 2/4/8-space indent from the file.
- Save only on request (Cmd+S or Save). Local saves use Herdr's atomic
  compare-and-write API with the last disk snapshot. A failed save leaves the
  draft intact. Typing during a save stays dirty after the snapshot is saved.
- Keep the path, text, disk snapshot and wrap choice in the tab's localStorage as
  text changes. Restore drafts after a reload/restart, including when their file
  has changed. A preview replacement never drops unsaved text.
- Refresh every 3 seconds while this tab and window are active. Clean text
  follows disk changes. Dirty text shows a conflict with explicit Reload disk
  (discard this draft) and Keep my text (accept the displayed disk version as
  the next save's base). Neither choice writes a file. Missing files are shown
  explicitly; their text can be recreated by saving.
- Take and clear `ranch-editor.close` immediately for the matching tab. Clean
  files close through `ranch-tabs.drop-tab`; dirty files offer Save and close,
  Discard, Cancel. Failed saves and new typing keep the tab open. Closing a pane
  directly retains its draft. Publish `{ path, on, dirty }` under the tab in
  `ranch-editor.shown`, only when it changes; remove it on close.
- Find/replace defaults to literal, case-sensitive text. Case and Regex toggles
  apply to both navigation and replacement. Regex uses JavaScript Unicode and
  multiline semantics (anchors match line boundaries); invalid expressions show
  an error and disable replacement. Zero-width matches advance by code point.
  Regex replacements support `$1`, `$<name>`, `$&`, and other JavaScript dollar
  substitutions; literal mode keeps dollar signs literal. Navigation stops at
  10,000 results (shown as `10000+`), while Replace all processes the whole file.
  Cmd+F opens Find; Cmd+Alt+F opens Replace. Enter/Shift+Enter cycle matches.
  Go to line moves the keyboard to the selection. Replace all is one native
  undo step. The Find field and navigation occupy separate rows for narrow panes.
  Regex execution is synchronous: pathological backtracking patterns can stall
  the view; result caps do not impose an execution timeout.
- Escape (`ranch-editor.escape`, `mod:ranch-editor`) cancels a pending "Close this
  file?" prompt; otherwise it closes Find/Replace and returns the keyboard to the
  source (or the preview). With neither showing it does nothing. The Find bar's ×
  does the same. It is not in the source-field section, so the native editor
  keeps its own Escape (for example collapsing extra cursors) when it uses it.
- Cmd+Shift+F (`ranch-editor.search-project`, both editor sections, overriding
  `layout:ranch`'s plain `ranch-search.open` while this pane has the keyboard)
  sends a nonempty one-line source selection as the project search query:
  `setShared("ranch-search.ask", { query, at })`, then `run("ranch-search.open")`.
  Without such a selection (or in the preview) it just opens the panel. No
  `folder` is sent: the search already scopes itself to this file's repository
  because the editor pane is focused, and a `folder` would only set the panel's
  include filter.
- Cmd+D (`ranch-editor.select-next-occurrence`, source-field section only, so not
  while Find/Replace has the keyboard) selects the word at the caret when nothing
  is selected; otherwise it selects the next literal, case-sensitive copy of the
  selected text after it, wrapping to the top. It replaces the selection (no
  extra cursor), works on read-only text, and does nothing in the preview or
  when the selection is the only copy. The logic is `nextOccurrence` in `document.js`.
- Markdown Preview (Cmd+Shift+V) renders current text, including unsaved edits,
  with embedded HTML shown literally. Switching back preserves a preview
  selection. Wrap, Preview, Find and Save are also toolbar actions.
- Source editing commands operate on the native editor's exposed selection.
  Alt+Up/Down moves selected lines; Cmd+Shift+D duplicates them; Cmd+/ toggles
  comments using the file's syntax. Unknown comment syntaxes leave text alone.
  These commands are also in the command palette and each makes one native
  replacement, preserving undo history and the file's line endings.
  A caret on a final empty row targets that row. A nonempty selection reaching
  EOF includes the final empty row; other selections ending at column zero
  exclude the following line.
- Git-tracked text has a change strip at the right: added lines are green,
  changed lines blue, deleted lines red. It compares the current text, including
  unsaved edits, with HEAD; staged changes remain marked. Click a mark, use the
  `±` change-count button, or Alt+F3 / Alt+Shift+F3 to navigate forward/backward
  with wraparound. A deletion selects the nearest surviving line. Preview
  navigation returns to source. This does not change files, the index or HEAD.
- Read HEAD on open and during the active-tab refresh, caching file contents by
  Git object ID. Run Git on the document's machine. Untracked files, unborn
  repositories, files outside a repository, symlinks, and binary/large HEAD
  blobs have no marks. Git failures hide marks and show an unavailable message;
  opening another document or finishing an old request cannot attach stale marks.
- The strip maps the entire file, with short files using the native line height;
  it does not scroll with the viewport. Wrapped lines and folded sections can
  make marks differ from their displayed line positions. Diff calculation runs
  outside render, debounced while typing, with bounded edit/work budgets. Large
  or repetitive changes fall back to one broad blue mark; `~` beside the change
  count indicates that approximation.
  Limits are 80 edit steps, 20,000 search-work units and 50,000 rows; files over
  the row limit use a whole-file mark. These bounds were checked in Herdr's
  native runtime, including a near-size-limit newline-dense file.
- Markdown source has formatting buttons and shortcuts: Cmd+B bold, Cmd+I
  italic, Cmd+E inline code, Cmd+Shift+X strikethrough, Cmd+K link,
  Cmd+Shift+8 bullets, Cmd+Shift+7 numbers and Cmd+Shift+9 tasks. Enter continues
  list items; an empty item ends the list. Continuation runs only on native
  submit, so undo or pasted line breaks cannot create new list markers.
  The newline and automatic marker are separate undo steps. Numbered items
  below an insertion are renumbered; a list using `1.` for each item retains
  that style. Tasks continue unchecked, and fenced code is left alone.
  These helpers cover basic Markdown syntax; blockquote lists are unsupported.
  Formatting commands leave read-only text and preview alone.
- Prettier formats the current buffer through the file's machine: a project-local
  `node_modules/.bin/prettier`, else `prettier` on PATH, else `npx prettier@3`.
  Alt+Shift+F, the Format toolbar button and the palette action run it; one
  native undo step applies. Format on save (`ranch-editor.format-on-save`,
  on unless set to false) applies only to the built-in Prettier kinds without
  plugins. A Prettier failure on save shows a warning and saves unformatted text.
- Editor text size is shared in `ranch-editor.size` (default 13, range 8–32).
  Cmd+=/+, Cmd− and A+/A− grow or shrink it for every Ranch editor; Cmd+0 resets.
  The change strip's row height follows the chosen size, not the terminal font.
- Remote UTF-8 files are editable. Save runs a shell protocol on the file's
  machine; it needs `sh`, `mktemp`, `cmp`, `cat`, `rm`, and `rmdir`, with nothing installed.
  Upload the expected snapshot and replacement in chunks of at most 24,000
  UTF-16 units (never splitting a surrogate pair), into a private temporary
  directory beside the file. Compare the full expected bytes immediately before
  writing. A stale file, deleted file, or newly created file refuses the save.
  Missing files are created without clobbering a file created meanwhile.
- Remote writes preserve an existing file's permissions and symlink by writing
  through it. The final comparison and write are separate shell operations:
  another writer can race that interval, and interruption during a write can
  leave a partial file. Retain the original snapshot and replacement beside the
  target if the final write fails or its outcome is unknown; the error names
  that recovery directory. Staging failures and stale saves clean up their
  temporary files when reachable. Closing during a save may leave a private
  `.ranch-save.*` directory. Local saves still use Herdr's atomic API.
- Text containing NUL/replacement characters or at least 1 MiB is read-only on
  every machine; never save a potentially truncated or undecodable read.

## Remaining editor work

Real remote-machine live validation; live draft recovery, external-change
conflict choices, replace/undo, and file-link selection once other mods land;
`ranch-files` sets `ranch-editor.moved` on rename/move; this pane retargets the open path. Native editor
shortcuts remain available.

## Keys

`keys.json` contains mergeable `layout:ranch` and `mod:ranch-editor` sections.
The editor installs its text-field shortcuts under `mod == ranch-editor > Input`
so native editor Find cannot swallow Cmd+F. Installation merges these sections
into Herdr's keys and preserves unrelated bindings. Cursor usage credentials
are outside this work.
Cmd+D (select next occurrence) is source-field only as well. Escape lives only in
`mod:ranch-editor`; Cmd+Shift+F is in both sections.
Mutating line/Markdown shortcuts live only in the nested source-field section;
they cannot edit the source while Find or Replace holds the keyboard.
