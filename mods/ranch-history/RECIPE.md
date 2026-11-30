# Ranch History

Claude Code and Codex session list, transcript reader and resume. Spec: `docs/history.md`.

`sh scripts/link.sh` links the mod; the ranch layout's side-panel block `history` → `ranch-history`, shown from the tab bar's History button. Needs **python3**.

- `main.js` — `AGENTS` (name, icon, resume argv), list (scope, search, resume button), transcript view, resume via `tab.new`
- `session.js` / `session.test.mjs` — filter, path and time helpers
- `history.py` / `history.test.mjs` — reads `~/.claude/projects/*/*.jsonl` and `~/.codex/sessions/*/*/*/*.jsonl` (+ `session_index.jsonl` renames), cache in `~/.cache/ranch-history/` (derived from PostHog's MIT `history` mod, see NOTICE)
- `history.svg` — panel icon, also used by `ranch-tabs`; `resume.svg` — row resume button

Check: `herdr-app check mods/ranch-history` and `node --test mods/ranch-history/*.test.mjs`. Live: open History, toggle This folder / All, search, open a session, Back / Esc, resume from the row and from the transcript (try one Claude and one Codex session; search `codex`).
