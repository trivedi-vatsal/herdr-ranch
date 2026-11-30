# History (`ranch-history`)

Side panel listing your recent **Claude Code** and **Codex** sessions. Find one, read what was said, resume it in a new tab.

Lives in the ranch layout's side-panel stack as block `history`; the tab bar's History button (`ranch-tabs`, icon `mods/ranch-history/history.svg`) shows it.

## Sources

Local files only, on this computer.

**Claude Code**: every `~/.claude/projects/<project>/<session id>.jsonl`.
- Sub-agent transcripts (`<session id>/subagents/…`) are not sessions. Only the main conversation counts: `user` and `assistant` records that are not `isSidechain`; `isMeta` records are never shown.
- **Title**: the last `custom-title` (`/rename`), else the last `ai-title`, else the first prompt.
- **Id**: the file name. **Folder**: the first `cwd`. **Created / updated**: first and last user/assistant record.

**Codex**: every `~/.codex/sessions/YYYY/MM/DD/*.jsonl` rollout.
- `session_meta` gives id, folder (`cwd`) and created. A rollout whose first `session_meta` has a `subagent` source is a sub-agent thread, not a session.
- Messages are `response_item` `message`s with role `user` / `assistant` (`developer` and `reasoning` are not shown); tool calls are `function_call`, `custom_tool_call`, `local_shell_call`. Tool outputs and `event_msg` are not shown.
- **Title**: the latest `thread_name` for the id in `~/.codex/session_index.jsonl` (renames, read on every refresh), else the first prompt.
- **Updated**: the last message or tool call.

Both:
- **Prompt** = a user message with a text part that isn't injected context. Injected = starts with `<` (command tags, `<system-reminder>`, `<ide_selection>`, `<environment_context>`…), `# AGENTS.md`, `Caveat:` or `[Request interrupted`. A message with injected context *and* typed text counts, with the typed text.
- A transcript with no prompt is not listed. Titles: whitespace collapsed, 160 chars max.

## List

- Header: `History`, the number of matching sessions, scope chips **This folder** / **All**, refresh (the history icon, spinning while loading).
- **This folder** (default) follows the focused pane's folder, else the active space's folder, widened to its git repo root when it is in one. Sessions whose folder is that folder or below it.
- Search filters on title, folder and agent (`codex` shows Codex sessions), case-insensitive. No agent chips: search covers it.
- Rows, newest update first: the agent's icon (`icons/claude.svg` / `icons/codex.svg` from the app home), title; `3h ago · 12 prompts`, plus `· ~/path` under **All**.
- Click a row: open its transcript. The play button on the right of the row: resume.
- At most **100** rows; past that a footer says `Showing the 100 most recent of N; search to narrow`.
- Empty states: `Loading sessions…` (first load), the read error in red, `No folder`, `No matching sessions`, `No sessions in this folder`, `No sessions`.
- Refreshes when shown first, every **20 s**, and on the refresh button. A refresh while one is running is skipped.

## Transcript

- Header: back `‹`, the agent's icon and the title. Under it: folder, `created → updated`, and **Resume**.
- Messages oldest first, in a lazy list with a scrollbar. Each session keeps its scroll position until the panel reloads.
  - **You**: raised block, time, Markdown, selectable.
  - **Claude** / **Codex**: plain, time, Markdown, selectable. Thinking / reasoning is not shown.
  - **Tool calls**: consecutive calls merge into one monospace block, one line each (`Bash · npm test`: the tool and its command, cmd, file, path, pattern, query, url, description or prompt; Codex's JS `exec` shows the `cmd:"…"` it runs), first **6** lines then `… N more tool calls`. Tool results are not shown.
- Each text is cut at 6000 chars. Only the last **400** entries load; a note says `Showing the last 400 of N entries`.
- `Loading transcript…`, the read error in red, or `No messages`.

## Resume

`tab.new { argv, folder: <session folder> }` in the active space, folder omitted when unknown.

| Agent | argv |
|---|---|
| Claude | `claude --resume <id>` (only finds the session from its project folder) |
| Codex | `codex resume <id>` (`codex resume --help`: `[SESSION_ID]`, a UUID or name) |

## Keys

Esc: blurs the search box if it has the keyboard, else closes the transcript, else does nothing (and lets Esc through).

## Commands, palette, shared keys

None. `mod.json`: `place: none` (only the ranch layout places it).

## Backend: `history.py` (python3)

Reading is out of process: the transcripts run to gigabytes, and a cold index takes seconds.

- `history.py list` → sessions `{ agent, id, file, cwd, title, turns, created, updated }`, newest first. Each file's entry is cached by (mtime, size) in `~/.cache/ranch-history/index.json` (`v` 2), so a refresh re-reads only changed transcripts (~0.1 s warm; ~8 s cold for ~325 sessions). An unreadable transcript is skipped.
- `history.py show AGENT FILE` → `{ total, messages: [{ role: user | assistant | tool, text, time }] }`.
- One reader per agent yields messages, tool lines and session fields; `index` and `show` are shared.
- Errors show the last line of stderr. `exec` timeout 2 min (a cold index of a large history).

Why not read in JS: `readTextFile` loads a whole file into the window's script runtime; parsing ~1 GB of JSON lines there would stall the UI, and an mtime cache needs `stat` plus a cache file anyway.

## Dropped from the original (PostHog `history`)

| Dropped | Why |
|---|---|
| Pi source | Not used. Cursor stores chats differently (SQLite); add a reader when it's used. |
| Agent filter chips | Search matches the agent name. |
| Turn rail (dot per prompt, hover preview, jump, "Show earlier") | ~45 lines of workaround (the lazy list can't scroll from code, so jumps re-keyed the list). Scrolling covers reading a transcript. |
| "View only" state | Every listed session is resumable now. |
| Remote-space "Resuming on this computer" toast | No remote machines are configured. Transcripts are local, so resume is local. |
| Hover-to-expand Resume label | A play button with a `Resume` tooltip; no hover state to track. |
| Claude `summary` / `workspace-directories` records, numeric timestamps | Not in current transcripts. |
| Old cache `~/.cache/herdr-history/` | New path and shape; the old folder can be deleted. |

## Files

| File | Role |
|---|---|
| `main.js` | Panel UI |
| `session.js` | Time, path and filter helpers (`session.test.mjs`) |
| `history.py` | Index and transcript reader (`history.test.mjs` runs it on a fake home with Claude and recorded-shape Codex transcripts) |
| `history.svg`, `resume.svg` | Panel icon (also used by `ranch-tabs`) and row resume icon |
