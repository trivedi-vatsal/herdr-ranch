# Markdown preview (`ranch-md`)

Read-only Markdown preview (and source toggle) for a single file in a pane.

## Props

| Key | Meaning |
|---|---|
| `file` | Absolute path to the `.md` file |
| `on` | Optional machine name; when set, poll every 3 s instead of watching the folder |

## Behaviour

- **Preview** renders with `TextView.markdown`; relative `.md` links open inside the pane; `http(s)` and `mailto` open in the system browser.
- **Source** shows a read-only markdown editor with syntax colours from the theme.
- **←** when navigation history exists (from following internal links).
- Local files: folder watch reloads when the file changes. Truncates above 300k characters.

## Opening from the CLI

```bash
herdr-app do pane.split --direction right --mod ranch-md --props '{"file":"/abs/path/README.md"}'
```

## Left out

- Not wired into the ranch layout by default; opened on demand beside a terminal or from another mod once those call `ranch-md`.