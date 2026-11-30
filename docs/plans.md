# Plans panel (`ranch-plans`)

Side panel listing plan folders in the active space (AUDIT.md / PLAN.md / TASKS.md under each subfolder, as audit-plan-tasks layouts use).

## Plans folder

- Per space folder, optional path in shared `ranch-plans.folders` (`{ [folder]: "relative/path" }`). Empty saves remove the override.
- With no override, the first existing path among `plans`, `docs/plans`, `.plans`, `plan` is used.
- Header shows the resolved folder and “· auto” when auto-detected. Settings toggles an input; Enter saves.
- Refreshes on a 15s timer and on manual refresh.

## Cards

Each subfolder of the plans directory is one card, sorted by latest `.md` mtime.

- Title line from PLAN.md (`# … — …` uses the part after the em dash).
- State: no boxes → neutral; some ticked → in progress; all ticked → done. Active / Done / All filters.
- NEXT: first unchecked task from TASKS.md (truncated).
- Progress bar and `done/all`; click bar to unfold TASKS.md inline and tick/untick boxes (rewrites the file).
- Branch from PLAN.md `Branch: \`…\``; lit when checked out in this space, link to another space when checked out there.
- File chips open that file via `ranch-tabs.open` + `ranch-tabs.open-file`. Card body opens PLAN.md (or first file). Chip matching the open editor file highlights the card (reads `ranch-editor.shown`).
- **Continue** (when an agent is installed, plan not done): `tab.new` with a task to continue TASKS.md.

## Shared keys

| Key | Writer | Purpose |
|---|---|---|
| `ranch-plans.folders` | ranch-plans | per-space plans directory override |
| `ranch-plans.progress` | ranch-plans | `{ [space folder]: { [plan name]: { done, all } } }` for tab-bar dots (`ranch-tabs`) |

## Edge cases

- Space with no folder: empty state.
- No plans directory: prompt to set one.
- Shell/list errors surface in the list area.
- TASKS.md tick races: if the file changed since unfold, tick fails with a message and refresh.