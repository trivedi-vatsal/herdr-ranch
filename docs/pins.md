# Pins (`ranch-pins`)

Pinned spaces: open saved spaces quickly from the sidebar or a popup.

## Modes

| `props.role` | UI |
|---|---|
| *(default)* | Popup (⌘⇧O from palette; sidebar header opens the same) |
| `"side"` | Sidebar block `pins-side` above the space list — resizes with pin count (up to eight rows visible) |

## Popup

- **Pinned** rows first (⌘1–9 opens by order). **Open now** lists spaces that are not pins. Type to filter; `~/path` offers to pin that folder.
- **Pin a folder…** at the bottom: native folder picker.
- Keys: Esc close; ↑/↓ move; Enter open; ⌘↑/⌘↓ reorder a pinned row; ctrl+D pin or unpin the selection.
- **Pin current space** / **Update pin** in the header saves the active space's recipe.

## Sidebar

- Click a row to open that pin (live space or recreate folder + tab names).
- Hover shows unpin. Header: pin current, pin folder (+), all spaces (popup).

## Pin recipe

Stored in shared `space.pins` (unchanged from the original mod so existing pins keep working):

```json
[{ "name", "folder", "machine", "tabs": ["tab name", …] }]
```

Opening a pin selects a matching live space (name, then folder on the same machine), or runs `space.new` plus `tab.new` for extra tab names.

## Files

- `main.js` — popup view
- `side.js` — sidebar (`role: "side"`)
- `pins.js` — load/save, open, pin folder helper