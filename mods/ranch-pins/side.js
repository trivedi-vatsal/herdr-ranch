// The sidebar part (props { role: "side" }): pinned spaces above Spaces, a click opens one.
// Header: pin the current space, pin a folder (+), all pins (the popup). Hover a row to unpin it.
import { div, svg } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { spaces, run, theme } from "herdr";
import { load, liveOf, pinOf, pin, unpin, open, pinFolder } from "./pins.js";

const HEAD = 31, ROW = 28, MAX = 8, ID = "pins-side";

export class Side {
  constructor(cx) {
    this.cx = cx;
    this.hover = -1;
    this.px = 0;
  }

  fit(n) {
    const px = HEAD + Math.max(1, Math.min(n, MAX)) * ROW + 6;
    if (px !== this.px) { this.px = px; run("layout.resize", { id: ID, px }); }
  }

  render() {
    const t = theme();
    const live = spaces();
    const pins = load();
    const current = live.find((s) => s.active);
    const canPin = current && pinOf(current, pins) < 0;
    this.fit(pins.length);
    const btn = (id, icon, tip, act) => div().id(id).size(26).flex_none().flex().items_center().justify_center().rounded(6)
      .hover((s) => s.bg(t.hover).text_color(t.foreground)).tooltip(tip).on_click((_e, cx) => { cx.stop_propagation(); act(); })
      .child(svg(`mods/workspace-chrome/${icon}.svg`).size(14));

    const rows = pins.map((p, i) => {
      const s = liveOf(p, live);
      return h_flex().id(`pin-${i}`).h(ROW).flex_none().px(8).gap(8).items_center().rounded(6).cursor_pointer()
        .when(s?.active, (el) => el.bg(t.selected)).when(!s?.active, (el) => el.hover((st) => st.bg(t.hover)))
        .on_hover((h, cx) => { this.hover = h ? i : this.hover === i ? -1 : this.hover; cx.notify(); })
        .on_click(() => open(p, spaces()))
        .child(div().w(10).flex_none().text_size(10).text_color(s ? (s.status ? t[s.status] ?? t.muted : t.muted) : t.dim).child(s ? "●" : "○"))
        .child(div().flex_1().min_w(0).truncate().text_color(s?.active ? t.foreground : t.muted).child(p.name))
        .child(this.hover === i
          ? div().id(`unpin-${i}`).size(20).flex_none().flex().items_center().justify_center().rounded(5).text_color(t.dim)
            .hover((st) => st.bg(t.border).text_color(t.foreground)).tooltip("Unpin")
            .on_click((_e, cx) => { cx.stop_propagation(); this.hover = -1; unpin(i); })
            .child(svg("mods/workspace-chrome/x.svg").size(12))
          : div().flex_none().text_size(11).text_color(t.dim).child(s ? "" : "closed"));
    });
    if (!pins.length) rows.push(h_flex().id("pin-empty").h(ROW).px(8).items_center().rounded(6).cursor_pointer().text_size(12).text_color(t.dim)
      .hover((st) => st.bg(t.hover).text_color(t.muted)).on_click(() => (canPin ? pin(current) : pinFolder()))
      .child(canPin ? `Pin “${current.name}” to open it fast` : "Pin a folder to open it fast"));

    return v_flex().size_full().min_h(0).bg(t.chrome).text_size(13)
      .child(h_flex().h(HEAD).flex_none().pl(16).pr(10).items_center().text_size(11.5).text_color(t.dim)
        .child(div().flex_1().child("Pinned"))
        .when(canPin, (el) => el.child(btn("pin-current", "pin", `Pin ${current.name}`, () => pin(current))))
        .child(btn("pin-folder", "plus", "Pin a folder…", pinFolder))
        .child(btn("pin-all", "layers", "All spaces (⌘⇧O)", () => run("mod.open", { name: "ranch-pins" }))))
      .child(v_flex().id("pins-list").flex_1().min_h(0).px(8).overflow_y_scrollbar().children(rows));
  }
}