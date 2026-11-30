# herdr-ranch

Independent rewrites of [Herdr](https://herdr.dev) workspace mods under the `ranch-` prefix, plus a `ranch` layout you can run side by side with your existing setup. Behaviour is specified in `docs/`. Every mod is rewritten from those specs; most replace a [herdr-powertools](https://github.com/stefanoginella/herdr-powertools) mod they derive from (credited in [NOTICE](NOTICE)). Licensed under Apache-2.0, like Herdr and Power Tools; see [LICENSE](LICENSE) and [NOTICE](NOTICE).

## Install

From the repo root:

```sh
sh scripts/link.sh
```

**`scripts/link.sh`** symlinks every `mods/ranch-*` folder and `layouts/ranch.json` into `~/.config/herdr-app` (or `$HERDR_APP_HOME`). For each mod symlink it runs `herdr-app check`. It then merges this repo’s `keys.json` sections into your app `keys.json` via `scripts/keys.py`. Existing non-symlinked paths are left alone; symlinks are replaced with `ln -sfn`.

**After `git pull`, or after editing a mod, run `sh scripts/link.sh` again.** Herdr watches its own folder and doesn't see changes behind a symlink, so edits don't hot-reload; relinking reloads every mod in place. To reload one mod while working on it: `touch -h ~/.config/herdr-app/mods/<mod>`.

Unlink:

```sh
sh scripts/link.sh --off
```

Switch layouts in Herdr (e.g. layout picker); `ranch` does not replace `main-folders` until you choose it.

## Layout: `ranch` vs `main-folders`

`layouts/ranch.json` started as a copy of Power Tools’ `main-folders.json`. Blocks use `ranch-*` mods where implemented; Herdr-shipped mods (`workspace-chrome`, `pane`, `confirm`, `worktree`, etc.) stay on upstream IDs.

Your original `main-folders` file in the app config is never edited by this repo, so you can always switch back.

## Ranch mods (21)

All listed mods live under `mods/` and pass `herdr-app check` after link.

| Mod | Replaces (conceptually) | Docs |
| --- | --- | --- |
| `ranch-tabs` | `tabs-names` | [tabs](docs/tabs.md) |
| `ranch-editor` | `file-editor` | [editor](docs/editor.md) |
| `ranch-links` | `editor-links` | [links-and-menu](docs/links-and-menu.md) |
| `ranch-menu` | `keep-menu` | [links-and-menu](docs/links-and-menu.md) |
| `ranch-plans` | `plans` | [plans](docs/plans.md) |
| `ranch-home` | `space-home` | [home](docs/home.md) |
| `ranch-pins` | `space-pins` | [pins](docs/pins.md) |
| `ranch-md` | `md-preview` | [md](docs/md.md) |
| `ranch-files` | `file-explorer` | [files](docs/files.md) |
| `ranch-goto` | `go-to-file` | [go](docs/go.md) |
| `ranch-search` | `project-search` | [search](docs/search.md) |
| `ranch-back` | `back-and-forward` | [back-forward](docs/back-forward.md) |
| `ranch-history` | `history` | [history](docs/history.md) |
| `ranch-diff` | `git-diff` | [git-diff](docs/git-diff.md) |
| `ranch-git` | `git-panel` | [git-panel](docs/git-panel.md) |
| `ranch-spaces` | `space-folders` | [spaces](docs/spaces.md) |
| `ranch-agents` | `mark-agents-unread` | [agents](docs/agents.md) |
| `ranch-pane` | `pane-names` | [pane](docs/pane.md) |
| `ranch-hide` | `hide-names` | [hide](docs/hide.md) |
| `ranch-actions` | `quick-actions` | [actions](docs/actions.md) |
| `ranch-usage` | `agent-usage` | [usage](docs/usage.md) (Claude Code, Codex, Cursor, Antigravity; overview tabs) |

Each mod has a `RECIPE.md` (install, check, live hints). Key bindings live in [`keys.json`](keys.json) and are merged on link.

**Tests:** `node --test mods/**/*.test.mjs` and `python3 scripts/keys.test.py`.

## Notice

herdr-ranch builds on [Herdr](https://herdr.dev) and [herdr-powertools](https://github.com/stefanoginella/herdr-powertools) (both Apache-2.0), plus MIT-licensed Quick Actions, PostHog’s Back and forward / History, and Material Icon Theme icons. [NOTICE](NOTICE) lists which files derive from where; MIT licences stay in the mod folders they cover. Herdr-bundled mods (`workspace-chrome`, `pane`, `files`, `changes`, `confirm`, `worktree`, `picker`, `machine-add`, `menu`, `new-menu`, etc.) remain Herdr’s and are depended on, not rewritten here.
