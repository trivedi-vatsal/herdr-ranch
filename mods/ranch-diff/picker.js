// The changed-files search dialog (F). Opened by main.js with props { filePicker: { id, files,
// current } }; the pick goes back through shared PICK, tagged with that id.
import { div } from "gpui-kit";
import { v_flex, h_flex, InputState, Input, Scrollbar, VirtualListScrollHandle, v_virtual_list } from "gpui-base";
import { closeOverlay, theme, setShared, nextCommand, keys } from "herdr";

export const PICK = "ranch-diff.file-pick";
const ROW = 30;
let bound;

// ↑/↓ while the search field has the keyboard, again whenever keys.json changes.
function bind(cx) {
  const now = JSON.stringify(keys());
  if (bound === now) return;
  cx.bind_keys([["up", "prev"], ["down", "next"]].map(([keystroke, way]) => ({
    keystroke, action: `ranch-diff.picker-${way}`, context: "mod == ranch-diff > RanchDiffPicker > Input",
  })));
  bound = now;
}

export default class Picker {
  constructor(p, cx) {
    this.overlay = p.overlay;
    this.target = p.filePicker;
    this.rows = this.target.files;
    const cur = this.target.current;
    this.at = Math.max(0, this.rows.findIndex((f) => f.path === cur?.path && f.group === cur?.group));
    this.scroll = VirtualListScrollHandle.new();
    this.scroll.scroll_to_item(this.at);
    this.input = InputState.new({ placeholder: "Find a changed file" });
    this.input.on("change", (_e, cx) => {
      const words = this.input.value().toLowerCase().split(/\s+/).filter(Boolean);
      this.rows = this.target.files.filter((f) => words.every((w) => f.path.toLowerCase().includes(w)));
      this.at = 0;
      this.scroll.scroll_to_item(0, "top");
      cx.notify();
    });
    this.input.on("submit", () => this.pick(this.rows[this.at]));
    bind(cx);
    this.input.focus();
    cx.spawn(async (cx) => {
      for (;;) {
        const c = await nextCommand(), n = this.rows.length;
        if ((c !== "picker-prev" && c !== "picker-next") || !n) continue;
        this.at = (this.at + (c === "picker-prev" ? n - 1 : 1)) % n;
        this.scroll.scroll_to_item(this.at);
        cx.notify();
      }
    });
  }

  pick(file) {
    if (!file) return;
    setShared(PICK, { target: this.target.id, path: file.path, group: file.group });
    closeOverlay(this.overlay);
  }

  render(cx) {
    if (bound !== JSON.stringify(keys())) cx.spawn(async (cx) => { await null; bind(cx); });
    const t = theme(), rows = this.rows;
    return v_flex().id("ranch-diff-picker").key_context("RanchDiffPicker").size_full().min_h(0).p(14).gap(8).bg(t.popover).text_color(t.foreground)
      .child(div().font_semibold().child("Changed files"))
      .child(Input.new(this.input).w_full().h(32).px(8).rounded(6).border_1().border_color(t.input).bg(t.background))
      .child(div().flex_1().min_h(0).relative()
        .child(div().absolute().inset_0().child(rows.length
          ? v_virtual_list("rd-matches", rows.length, ROW, (i) => String(i), (r) => rows.slice(r.start, r.end).map((f, i) =>
            h_flex().w_full().h(ROW).px(8).gap(8).items_center().rounded(6).cursor_pointer().bg(r.start + i === this.at ? t.selected : t.popover)
              .child(div().flex_1().min_w(0).truncate().child(f.path))
              .child(div().flex_none().text_size(11).text_color(t.dim).child(f.label))))
            .track_scroll(this.scroll).size_full().on_item_click((key) => this.pick(rows[Number(key)]))
          : div().p(6).text_color(t.dim).child("No matching files")))
        .when(rows.length > 0, (e) => e.child(Scrollbar.vertical("rd-matches").viewport_from_layout().absolute().inset_0())));
  }
}
