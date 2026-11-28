# History (`ranch-history`)

Side panel listing your recent **Claude Code** sessions. Find one, read what was said, resume it in a new tab.

Lives in the ranch layout's side-panel stack as block `history`; the tab bar's History button (`ranch-tabs`, icon `mods/ranch-history/history.svg`) shows it.

## Sources

- Every `~/.claude/projects/<project>/<session id>.jsonl` on this computer. Sub-agent transcripts (`<session id>/subagents/…`) are not sessions.
- Inside a transcript only the main conversation counts: `user` and `assistant` records that are not `isSidechain`. `isMeta` records are never shown.
- **Prompt** = a user record with a text part that isn't injected context. Injected = starts with `<` (command tags, `<system-reminder>`, `<ide_selection>`…), `Caveat:` or `[Request interrupted`. A record with injected context *and* typed text counts, with the typed text.
- A transcript with no prompt is not listed.
- **Title**: the last `custom-title` (`/rename`), else the last `ai-title`, else the first prompt; whitespace collapsed, 160 chars max.
- **Folder**: the first `cwd` in the transcript. **Created / updated**: first and last record timestamps.

## List

- Header: `History`, the number of matching sessions, scope chips **This folder** / **All**, refresh (the history icon, spinning while loading).
- **This folder** (default) follows the focused pane's folder, else the active space's folder, widened to its git repo root when it is in one. Sessions whose folder is that folder or below it.
- Search filters on title and folder, case-insensitive.
- Rows, newest update first: title; `3h ago · 12 prompts`, plus `· ~/path` under **All**.
- Click a row: open its transcript. The play button on the right of the row: resume.
- At most **100** rows; past that a footer says `Showing the 100 most recent of N; search to narrow`.
- Empty states: `Loading sessions…` (first load), the read error in red, `No folder`, `No matching sessions`, `No sessions in this folder`, `No sessions`.
- Refreshes when shown first, every **20 s**, and on the refresh button. A refresh while one is running is skipped.

## Transcript

- Header: back `‹` and the title. Under it: folder, `created → updated`, and **Resume**.
- Messages oldest first, in a lazy list with a scrollbar. Each session keeps its scroll position until the panel reloads.
  - **You**: raised block, time, Markdown, selectable.
  - **Claude**: plain, time, Markdown, selectable. Thinking is not shown.
  - **Tool calls**: consecutive calls merge into one monospace block, one line each (`Bash · npm test`: the tool and its command, file, path, pattern, query, url, description or prompt), first **6** lines then `… N more tool calls`. Tool results are not shown.
- Each text is cut at 6000 chars. Only the last **400** entries load; a note says `Showing the last 400 of N entries`.
- `Loading transcript…`, the read error in red, or `No messages`.

## Resume

`tab.new { argv: ["claude", "--resume", <id>], folder: <session folder> }` in the active space (folder omitted when unknown; Claude then resumes from wherever the tab starts, which only works in the same project folder).

## Keys

Esc: blurs the search box if it has the keyboard, else closes the transcript, else does nothing (and lets Esc through).

## Commands, palette, shared keys

None. `mod.json`: `place: none` (only the ranch layout places it).

## Backend: `history.py` (python3)

Reading is out of process: the transcripts run to gigabytes, and a cold index takes seconds.

- `history.py list` → sessions `{ id, file, cwd, title, turns, created, updated }`, newest first. Each file's entry is cached by (mtime, size) in `~/.cache/ranch-history/index.json`, so a refresh re-reads only changed transcripts (~0.1 s warm). An unreadable transcript is skipped.
- `history.py show FILE` → `{ total, messages: [{ role: user | assistant | tool, text, time }] }`.
- Errors show the last line of stderr. `exec` timeout 2 min (a cold index of a large history).

Why not read in JS: `readTextFile` loads a whole file into the window's script runtime; parsing ~1 GB of JSON lines there would stall the UI, and an mtime cache needs `stat` plus a cache file anyway.

## Dropped from the original (PostHog `history`)

| Dropped | Why |
|---|---|
| Codex and Pi sources, agent icons and agent filter chips | Only Claude Code is used. Codex sessions on disk (`~/.codex/sessions`) no longer show. Cursor stores chats differently (SQLite); add a reader when it's used. |
| Turn rail (dot per prompt, hover preview, jump, "Show earlier") | ~45 lines of workaround (the lazy list can't scroll from code, so jumps re-keyed the list). Scrolling covers reading a transcript. |
| "View only" state | Every listed session is resumable now. |
| Remote-space "Resuming on this computer" toast | No remote machines are configured. Transcripts are local, so resume is local. |
| Hover-to-expand Resume label | A play button with a `Resume` tooltip; no hover state to track. |
| `summary` / `workspace-directories` records, numeric timestamps | Current Claude Code doesn't write them. |
| Old cache `~/.cache/herdr-history/` | New path and shape; the old folder can be deleted. |

## Files

| File | Role |
|---|---|
| `main.js` | Panel UI |
| `session.js` | Time, path and filter helpers (`session.test.mjs`) |
| `history.py` | Index and transcript reader (`history.test.mjs` runs it on a fake `~/.claude`) |
| `history.svg`, `resume.svg` | Panel icon (also used by `ranch-tabs`) and row resume icon |
