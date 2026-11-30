# Herdr Ranch

A workspace for [Herdr](https://herdr.dev) with an editor, project search, Git review, agent usage, and session history alongside your terminals. The `ranch` layout brings 21 mods together and installs alongside your existing layouts.

![Ranch workspace showing the Spaces sidebar, a terminal, the editor, and the Git graph](docs/images/ranch-overview.webp)

[Take the tour](#the-tour) · [Keyboard shortcuts](#keyboard-shortcuts) · [Install and update](#install)

*The screenshots show Herdr Ranch running in a demo workspace with fictional projects and usage data.*

## What's included

- **Editing and navigation.** [Editor](docs/editor.md) (`ranch-editor`), [Files](docs/files.md) (`ranch-files`), [Go to File](docs/go.md) (`ranch-goto`), [Project Search](docs/search.md) (`ranch-search`), [Markdown Preview](docs/md.md) (`ranch-md`), and [terminal links and menus](docs/links-and-menu.md) (`ranch-links`, `ranch-menu`).
- **Git.** [Changes and commit graph](docs/git-panel.md) (`ranch-git`) and [diff and branch review](docs/git-diff.md) (`ranch-diff`).
- **Agents.** [Usage](docs/usage.md) (`ranch-usage`), [session history](docs/history.md) (`ranch-history`), and the [Agents sidebar](docs/agents.md) (`ranch-agents`).
- **Spaces and plans.** [Space folders](docs/spaces.md) (`ranch-spaces`), [Home](docs/home.md) (`ranch-home`), [Pins](docs/pins.md) (`ranch-pins`), and [Plans](docs/plans.md) (`ranch-plans`).
- **Workspace controls.** [Tabs](docs/tabs.md) (`ranch-tabs`), [pane headers](docs/pane.md) (`ranch-pane`), [Back and Forward](docs/back-forward.md) (`ranch-back`), [Quick Actions](docs/actions.md) (`ranch-actions`), and [Hide Names](docs/hide.md) (`ranch-hide`).

Each mod folder also has a `RECIPE.md` with setup and verification notes.

## The tour

### Agent usage and session history

**See how much of each limit is left.** Ranch Usage tracks Claude Code, Codex, Cursor, and Antigravity. Claude Code and Codex get weekly forecasts and token and cost breakdowns. The Overview totals the selected range across those two providers, then lets you choose which provider's chart and project breakdown to explore. Cursor and Antigravity show their usage limits. The sidebar keeps the limit closest to running out in view. [Usage setup and provider details](docs/usage.md)

![Ranch Usage showing Claude Code and Codex limits, a weekly forecast, and the usage breakdown by agent](docs/images/ranch-usage.webp)

**Pick up an earlier conversation.** Open History from the tab bar to search local Claude Code and Codex sessions, read the transcript, and resume a session in a new tab. [Session history](docs/history.md)

### Edit and search

**Browse files in one preview tab.** Click a file in the Files tree to preview it. Double-click or start editing to keep the tab open. Save with <kbd>Cmd</kbd>+<kbd>S</kbd>. The editor restores drafts after a restart, shows Git changes in the gutter, and can render a Markdown preview. [Files](docs/files.md) · [Tabs](docs/tabs.md) · [Editor](docs/editor.md)

**Open a file from a terminal.** Cmd-click a source path such as `src/main.js:42:7` to open it at that line and column. [Terminal links](docs/links-and-menu.md)

**Jump to a file or replace matches across the project.** Use <kbd>Cmd</kbd>+<kbd>O</kbd> and type part of a path. Append `:12` to jump to line 12. Open Project Search with <kbd>Cmd</kbd>+<kbd>Shift</kbd>+<kbd>F</kbd> to filter by glob, use regular expressions, and preview replacements before applying them. [Go to File](docs/go.md) · [Project Search](docs/search.md)

### Git and code review

**Work from the Changes panel.** See your working tree, commit graph, branches, tags, remotes, and stashes. Stage changes, commit, fetch, pull, or push from the panel. With the GitHub CLI, you can also see pull requests and check results. [Git panel](docs/git-panel.md)

**Review a change file by file.** Open a diff beside the terminal, switch between split and unified views, expand unchanged context, or stage individual hunks. Branch review lets you mark files viewed and leave notes on changed lines. [Git diff and branch review](docs/git-diff.md)

### Spaces, plans, and workspace controls

- Group spaces into folders, pin frequent checkouts, and see which agents are working or waiting. Mark an idle agent unread to return to it later. [Spaces](docs/spaces.md) · [Pins](docs/pins.md) · [Agents](docs/agents.md)
- Open Home for recent files, running terminals, plans, and Git activity. The Plans panel reads checkboxes from `TASKS.md` and shows progress and the next unchecked task. [Home](docs/home.md) · [Plans](docs/plans.md)
- Run saved project commands with <kbd>Alt</kbd>+<kbd>Q</kbd> and revisit tabs and spaces with the status bar arrows. Hide Names substitutes aliases in supported sidebar, pane, usage, and status views. Tab labels and pane contents still show their real values. [Quick Actions](docs/actions.md) · [Back and Forward](docs/back-forward.md) · [Hide Names](docs/hide.md)

![The Plans panel showing a rate limit plan with two of three tasks complete and the next task highlighted](docs/images/ranch-plans.webp)

## Keyboard shortcuts

The installer merges the included [key bindings](keys.json) into your Herdr configuration. Use the feature pages for panel-specific keys and commands.

- <kbd>Cmd</kbd>+<kbd>O</kbd> opens Go to File.
- <kbd>Cmd</kbd>+<kbd>Shift</kbd>+<kbd>F</kbd> opens Project Search. <kbd>F4</kbd> and <kbd>Shift</kbd>+<kbd>F4</kbd> move through matches.
- <kbd>Cmd</kbd>+<kbd>Shift</kbd>+<kbd>O</kbd> opens Pins.
- <kbd>Cmd</kbd>+<kbd>Shift</kbd>+<kbd>U</kbd> opens Ranch Usage.
- <kbd>Cmd</kbd>+<kbd>Shift</kbd>+<kbd>H</kbd> toggles Hide Names.
- <kbd>Alt</kbd>+<kbd>Q</kbd> opens Quick Actions.

## Install

Start Herdr once to initialize its configuration. The installer needs `herdr-app` and Python 3 on your PATH.

```sh
git clone https://github.com/trivedi-vatsal/herdr-ranch.git
cd herdr-ranch
sh scripts/link.sh
herdr-app do layout.switch '{"name":"ranch"}'
```

You can also select **ranch** from Herdr's layout picker. The installer links the Ranch mods and layout into `~/.config/herdr-app` (or `HERDR_APP_HOME` if set), checks the mods, and merges the shortcuts. Existing files and folders at the link destinations are left in place. Keep the checkout at its original path so the links stay valid.

Install [ripgrep](https://github.com/BurntSushi/ripgrep) on each machine where you use Go to File or Project Search. Usage history collection uses Node.js 18 or later. [Provider setup](docs/usage.md) · [GitHub integration](docs/git-panel.md)

### Update

From your Ranch checkout, pull and relink. Herdr watches the links in its configuration directory, so relinking makes it reload the updated mods.

```sh
git pull --ff-only
sh scripts/link.sh
```

### Uninstall

Switch to your previous layout in Herdr, then run the following from the Ranch checkout.

```sh
sh scripts/link.sh --off
```

Remove the Ranch entries from your Herdr `keys.json` if you also want to remove the merged shortcuts. [Ranch key bindings](keys.json)

## Development

Run the Node tests and the installer tests from the checkout.

```sh
git ls-files -z '*.test.mjs' | xargs -0 node --test
python3 scripts/keys.test.py
```

## Credits and license

Herdr Ranch is licensed under Apache-2.0. It builds on Herdr and Herdr Power Tools and includes work derived from Quick Actions, PostHog's Back and Forward and History mods, and Material Icon Theme. See the notices for provenance and bundled licenses. [Herdr](https://herdr.dev) · [Herdr Power Tools](https://github.com/stefanoginella/herdr-powertools) · [LICENSE](LICENSE) · [NOTICE](NOTICE)
