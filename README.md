# Herdr Ranch

A workspace for [Herdr](https://herdr.dev) with an editor, project search, Git review, agent usage, and session history alongside your terminals. The `ranch` layout brings 21 mods together and installs alongside your existing layouts.

![Ranch workspace showing the Spaces sidebar, a terminal, the editor, and the Git graph](docs/images/ranch-overview.webp)

[Take the tour](#the-tour) · [Keyboard shortcuts](#keyboard-shortcuts) · [Install and update](#install)

*The screenshots show Herdr Ranch running in a demo workspace with fictional projects and usage data.*

## What's included

| Feature | What you can do | Mod |
| --- | --- | --- |
| [Agent Usage](#agent-usage) | Check provider limits, weekly forecasts, and token and cost breakdowns | `ranch-usage` |
| [Session History](#session-history) | Find, read, and resume Claude Code and Codex sessions | `ranch-history` |
| [Spaces](#spaces) | Organize checkouts in folders and see branch, agent, and container status | `ranch-spaces` |
| [Agents](#agents) | Sort, pin, and mark agents unread | `ranch-agents` |
| [Pins](#pins) | Save a space and reopen it from the sidebar or picker | `ranch-pins` |
| [Project Home](#project-home) | See recent files, active terminals, plans, and Git activity | `ranch-home` |
| [Plans](#plans) | Read plans, check off tasks, and see what to do next | `ranch-plans` |
| [Git Panel](#git-panel) | Browse refs and history, stage changes, and commit from the workspace | `ranch-git` |
| [Git Diff](#git-diff-and-branch-review) | Compare changes, stage hunks, and leave branch review notes | `ranch-diff` |
| [Editor](#file-editor) | Edit files, recover drafts, and see changed lines in the gutter | `ranch-editor` |
| [Markdown Preview](#markdown-preview) | Read a rendered Markdown file in a dedicated pane | `ranch-md` |
| [Files](#files) | Browse and manage project files alongside the editor | `ranch-files` |
| [Project Search](#project-search) | Search across files and preview replacements | `ranch-search` |
| [Go to File](#go-to-file) | Find a path by name or jump to a line and column | `ranch-goto` |
| [Tabs](#tabs) | Preview files in one tab and keep the ones you want open | `ranch-tabs` |
| [Pane Headers](#pane-headers) | See pane status and access split, zoom, and close controls | `ranch-pane` |
| [Terminal Links](#terminal-links) | Open a clicked source path at its line and column | `ranch-links` |
| [Menus](#menus) | Manage tabs and panes from their context menus | `ranch-menu` |
| [Back and Forward](#back-and-forward) | Return to earlier tabs and restore their focused panes | `ranch-back` |
| [Quick Actions](#quick-actions) | Save and run project commands in a terminal or in the background | `ranch-actions` |
| [Hide Names](#hide-names) | Substitute aliases in supported workspace views while sharing your screen | `ranch-hide` |

Each mod folder also includes a `RECIPE.md` with setup and verification notes.

## The tour

### Agent Usage

**See whether your weekly limits will last.** Open Ranch Usage with <kbd>Cmd</kbd>+<kbd>Shift</kbd>+<kbd>U</kbd>. The Overview shows each provider's most urgent limit and adds up Claude Code and Codex tokens and costs for the selected range.

![Ranch Usage showing provider limits, the weekly forecast, and the usage breakdown by agent](docs/images/ranch-usage.webp)

- **Weekly forecast.** Switch between Claude Code and Codex to compare actual usage with an even pace and see where each week is headed.
- **Activity and costs.** Find projects active in the last hour, then break down history by project, model, session, or machine. Use the year view to see activity over time.
- **Provider tabs.** Claude Code and Codex show usage history. Cursor shows its billing-cycle limit and Antigravity shows available model windows when configured. The sidebar widget highlights the limit closest to running out.

[Usage setup and provider details](docs/usage.md)

### Session History

**Find the conversation you want to continue.** Open History from the tab bar and filter local Claude Code and Codex sessions by title, folder, or agent. Open a row to read the transcript or use its play button to resume in a new tab. Session names come from the agent's session title when available.

![History panel with recent Claude Code and Codex sessions and resume buttons](docs/images/ranch-history.webp)

[Session History](docs/history.md)

### Spaces

**Organize your checkouts and see who needs attention.** Drag spaces into foldable folders. Once Ranch knows where a project belongs, it can place a new checkout for that project in the same folder. Space rows show branch and agent activity and surface controls for detected DDEV or Docker Compose projects.

![Pinned projects and Spaces grouped under Services and Tools](docs/images/ranch-sidebar.webp)

[Spaces](docs/spaces.md)

### Agents

The Agents list can group agents by space or sort by urgency. Pin an agent to keep it near the top, or mark an idle agent unread to revisit it later. Collapse the sidebar to a narrow rail when you need more room for panes.

![Agents list showing blocked, working, and idle agents across three projects](docs/images/ranch-agents.webp)

[Agents](docs/agents.md)

### Pins

**Keep frequently used workspaces within reach.** Pin the current space or choose a folder to save. The sidebar shows your pins, and <kbd>Cmd</kbd>+<kbd>Shift</kbd>+<kbd>O</kbd> opens a searchable picker that also lists open spaces. A pin can reopen the matching live space or recreate it from its folder and saved tab names.

![Pins picker listing Atlas API and Nimbus Web above the open spaces](docs/images/ranch-pins.webp)

[Pins](docs/pins.md)

### Project Home

**See where you left off in a project.** The Home pane shows the current branch, changes, recent commits, recent files, running terminals, and plans. Start a shell or installed agent from the page. When you close a space's last tab, Ranch opens Home so you can keep the space.

![Project Home showing recent files, terminals, Git activity, and a rate limit plan](docs/images/ranch-home.webp)

[Project Home](docs/home.md)

### Plans

**Track work against the files in your repo.** Ranch finds folders containing `AUDIT.md`, `PLAN.md`, and `TASKS.md`. Each card shows its checkbox progress and next unchecked task. Expand the checklist to update it in place, open a plan file in the editor, or use **Continue** to hand the remaining work to an installed agent.

![Plans panel showing two completed tasks and the next unchecked task in a rate limit plan](docs/images/ranch-plans.webp)

[Plan folders and task controls](docs/plans.md)

### Git Panel

**Work with the repository of the focused pane.** Open Changes from the tab bar to see the working tree, commit graph, branches, remotes, tags, and stashes. Stage files, commit, fetch, pull, or push from the panel. Click a changed file to open its diff beside your terminal.

![Git graph with the current branch, recent commits, and an unstaged TypeScript change](docs/images/ranch-git.webp)

With the GitHub CLI signed in, Ranch can show open pull requests and workflow check states. The branch menu can jump to a checkout that is already open in another space.

[Git Panel](docs/git-panel.md)

### Git Diff and Branch Review

**Review one file at a time.** Open a working-tree change, commit, stash, or branch comparison in the diff pane. Expand folded context, use <kbd>S</kbd> to switch between split and unified views, or stage an individual hunk in a working-tree diff.

![Git diff highlighting the change that clamps a retry delay at zero](docs/images/ranch-diff.webp)

Use <kbd>J</kbd> and <kbd>K</kbd> to move between files and <kbd>V</kbd> to mark a file viewed. Branch review can save notes on changed lines and show changes since a review checkpoint.

[Diff and branch review](docs/git-diff.md)

### File Editor

**Edit the file next to the terminal running your agent.** The editor shows syntax highlighting, line numbers, and Git change marks. It supports find and replace, multiple cursors, and keyboard shortcuts for moving or duplicating lines, toggling comments, and formatting Markdown.

![TypeScript editor beside a Codex terminal, with the changed retry calculation visible](docs/images/ranch-editor.webp)

Save with <kbd>Cmd</kbd>+<kbd>S</kbd>. Drafts survive a restart. If the file changed on disk while you were editing, the editor asks whether to reload the disk version or keep your draft.

[Editor controls and save behavior](docs/editor.md)

### Markdown Preview

**Read Markdown as a document.** Open the dedicated Markdown pane to render a file, follow its relative links, and switch to source when you want to inspect the markup. The file editor also offers a Markdown preview for the draft you are working on.

![Markdown pane rendering the Atlas API README with a heading, list, and link to the rollout plan](docs/images/ranch-markdown.webp)

[Markdown Preview](docs/md.md) · [Editor Markdown shortcuts](docs/editor.md)

### Files

**Browse and manage the project tree.** The Files panel shows file-type icons, Git change indicators, and the current editor file. Right-click for file operations such as creating, renaming, duplicating, or moving entries. Use **Find in Folder** to narrow Project Search to a subtree.

![Files panel showing the Atlas API source, tests, plans, and Git change indicators](docs/images/ranch-files.webp)

Use <kbd>Cmd</kbd>+<kbd>Z</kbd> to undo the last supported move, rename, or Trash operation while the same folder is open.

[File operations and undo](docs/files.md)

### Project Search

**Find text across a checkout.** Open Project Search with <kbd>Cmd</kbd>+<kbd>Shift</kbd>+<kbd>F</kbd>. Narrow results by case, whole words, regular expressions, or include and exclude globs. Results are grouped by file, and clicking a match opens it in the editor.

![Project Search showing retry matches grouped by file in the Atlas API workspace](docs/images/ranch-search.webp)

The replace controls preview the proposed change and apply it to a match, a file, or all matching files. Walk results with <kbd>F4</kbd> and <kbd>Shift</kbd>+<kbd>F4</kbd>. Search uses ripgrep on the machine that holds the checkout.

[Search filters, replace, and undo](docs/search.md)

### Go to File

**Open a project file by typing part of its path.** Press <kbd>Cmd</kbd>+<kbd>O</kbd> and enter words from the filename or its parent folders. Add `:12` or `:12:5` to open at a line or column. Recent files come first while the search field is empty.

![Go to File picker listing paths from the Atlas API checkout](docs/images/ranch-goto.webp)

[Go to File matching and keyboard controls](docs/go.md)

### Tabs

**Keep a preview tab for browsing.** A single click in Files replaces the clean preview. Double-click or start editing to keep that tab. Dirty files show an indicator and prompt before closing. The tab bar also remembers the open side panel for each space.

![Ranch tab bar with a review tab, a test output tab, and side-panel buttons](docs/images/ranch-tabs.webp)

[Tabs](docs/tabs.md)

### Pane Headers

Pane headers show the program, folder, and agent status where applicable. Hover over a header for split, zoom, and close controls.

![Pane headers above the Codex terminal and Ranch editor, with controls visible on the terminal header](docs/images/ranch-panes.webp)

[Pane Headers](docs/pane.md)

### Terminal Links

**Go from terminal output to the relevant source.** Cmd-click a path such as `src/limits.ts:12:3` to open the editor at that line and column. Ranch also handles paths such as `file.ts(12,3)` and line references such as `file.ts#L12`.

![A source file reference in a terminal beside the corresponding line selected in the editor](docs/images/ranch-links.webp)

[Supported terminal link formats](docs/links-and-menu.md#links)

### Menus

**Manage tabs and panes with a right-click.** Use the tab menu to rename a tab or close groups of file tabs. The terminal pane menu offers split, zoom, and close actions. Use the arrow keys and Enter to choose an action from either menu.

![Ranch tab context menu showing rename and file tab close actions](docs/images/ranch-menu.webp)

[Tab and terminal pane menu actions](docs/links-and-menu.md#menu)

### Back and Forward

**Return to the tab and pane you left.** Use the arrows in the status bar or hold <kbd>Option</kbd> while pressing a mouse side button. The history follows visits across spaces and tabs and restores each tab's last focused pane. Closed tabs are skipped.

![Ranch status bar showing the Back and Forward arrows beside the Quick Actions control](docs/images/ranch-navigation.webp)

[Back and Forward](docs/back-forward.md)

### Quick Actions

**Save the commands you run repeatedly.** Open Quick Actions with <kbd>Alt</kbd>+<kbd>Q</kbd> or the status bar button. Store a script inline or point to a file, choose a terminal tab or a background run, and optionally limit the action to a project. Actions can ask for values before running.

![Quick Actions picker showing saved commands to run tests, check formatting, and follow service logs](docs/images/ranch-actions.webp)

[Quick Actions configuration](docs/actions.md)

### Hide Names

**Use consistent aliases where Ranch displays workspace names.** Press <kbd>Cmd</kbd>+<kbd>Shift</kbd>+<kbd>H</kbd> to disguise supported names in Spaces, Agents, pane headers, Usage, and the status bar. Tab labels and visible terminal, editor, and diff contents retain their real values.

![Ranch sidebar with aliases applied to space, folder, and agent names](docs/images/ranch-hide.webp)

[Hide Names coverage](docs/hide.md)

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
