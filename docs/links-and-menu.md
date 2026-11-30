# Terminal links (`ranch-links`) and the right-click menu (`ranch-menu`)

## Links

Cmd-click (Ctrl-click) a file path in a terminal: it opens in a ranch editor tab (through `ranch-tabs.open-file`) at the line and column it ends with: `a.ts:42`, `a.ts:42:7`, `a.ts(42,7)`, `a.ts:5-12`, `a.ts#L5`, `a.ts#L5-L12` (a range opens at its first line). A path in a terminal on another machine opens in the editor there.

Passed on to the next handler, then Herdr's opener: images, PDFs, archives and other binaries; folders; missing files; `~` paths on another machine; a terminal outside any tab.

## Menu

- **Tab** (right-click a tab): Rename, New tab, Close, Close other files, Close all files. The three closes go through `ranch-tabs`, so unsaved files stay open and a space's last tab leaves its home page.
- **Pane** (the layout's `terminal_menu`): Rename, Split right, Split down, Zoom, the right-click toggle, Send back to parent (a kept sub-agent), Close pane.
- ↑/↓ move, Enter runs, Esc closes. Each item shows its key from `global` or `layout:ranch`.
- The space menu is the sidebar's (`ranch-spaces`); the global menu isn't used.
