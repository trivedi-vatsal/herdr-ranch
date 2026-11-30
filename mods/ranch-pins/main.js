// Pinned spaces: a popup to open saved spaces fast. Pinned first (⌘1–9 opens one), then the spaces
// open now with a pin button. Type to filter, ↑/↓ + Enter to go, ⌘↑/⌘↓ to reorder a pin, ctrl+d to unpin.
// Opening a pin shows its live space, or makes it again in its folder with its tabs.
import { View, div, svg } from "gpui-kit";
import { v_flex, h_flex, InputState, Input } from "gpui-base";
import { spaces, run, theme, props, closeOverlay, home } from "herdr";
import { Side } from "./side.js";
import { load, liveOf, pinOf, pin, unpin, move, open, pinFolder } from "./pins.js";

const short = (f) => (f && f.startsWith(home()) ? `~${f.slice(home().length)}` : f || "~");

export default class RanchPins extends View {
  init(_props, cx) {
    if (props()?.role === "side") return (this.side = new Side(cx));
    this.filter = "";
    this.at = 0;
    this.input = InputState.new({ placeholder: "Open a space, or type a folder path to pin it…" });
    this.input.on("change", (_e, cx) => { this.filter = this.input.value(); this.at = 0; cx.notify(); });
    this.input.on("submit", (_e, cx) => this.go(this.rows()[this.at]));
    this.overlay = props()?.overlay;
    this.input.focus();
    cx.timer.after(600, () => this.input.focus());
  }

  close() { closeOverlay(this.overlay); }

  rows() {
    const f = this.filter.toLowerCase();
    const live = spaces();
    const pins = load();
    const hit = (...s) => !f || s.join(" ").toLowerCase().includes(f);
    const pinned = pins.map((p, i) => ({ kind: "pin", p, i, live: liveOf(p, live) })).filter((r) => hit(r.p.name, r.p.folder));
    const open = live.filter((s) => pinOf(s, pins) < 0 && hit(s.name, s.folder)).map((s) => ({ kind: "open", s }));
    const path = /^[~/]/.test(this.filter.trim()) ? this.filter.trim().replace(/^~(?=\/|$)/, home()).replace(/\/+$/, "") : "";
    const add = path ? [{ kind: "add", folder: path }] : [];
    return [...add, ...pinned, ...open, { kind: "folder" }];
  }

  go(r) {
    if (!r) return;
    if (r.kind === "add") {
      pin({ name: r.folder.split("/").pop() || "~", folder: r.folder, machine: null, tabs: [] });
      this.input.set_value("");
      this.filter = "";
      return;
    }
    this.close();
    if (r.kind === "open") return run("space.select", { id: r.s.id });
    if (r.kind === "folder") return pinFolder();
    open(r.p, spaces());
  }

  toggle(r, cx) {
    if (r.kind === "pin") unpin(r.i);
    else pin(r.s);
    cx?.stop_propagation();
  }

  render() {
    if (this.side) return this.side.render();
    const t = theme();
    const rows = this.rows();
    this.at = Math.max(0, Math.min(this.at, rows.length - 1));
    const sel = rows[this.at];
    const current = spaces().find((s) => s.active);
    const firstOpen = rows.findIndex((r) => r.kind === "open");
    const head = (text) => div().px(10).pt(10).pb(3).text_size(11).font_semibold().text_color(t.dim).child(text);

    const row = (r, n) => {
      if (r.kind === "folder") return h_flex().id(`sp-${n}`).mx(4).mt(4).px(10).h(34).rounded(7).gap(10).items_center().cursor_pointer().text_color(t.muted)
        .when(r === sel, (el) => el.bg(t.hover)).hover((s) => s.bg(t.hover)).on_click(() => this.go(r))
        .child(svg("mods/workspace-chrome/folder-plus.svg").size(14)).child("Pin a folder…");
      if (r.kind === "add") return h_flex().id(`sp-${n}`).mx(4).px(10).h(36).rounded(7).gap(10).items_center().cursor_pointer()
        .when(r === sel, (el) => el.bg(t.hover)).hover((s) => s.bg(t.hover)).on_click(() => this.go(r))
        .child(svg("mods/workspace-chrome/pin.svg").size(14).text_color(t.accent))
        .child(div().truncate().text_color(t.foreground).child(`Pin folder ${short(r.folder)}`));
      const pinned = r.kind === "pin";
      const name = pinned ? r.p.name : r.s.name;
      const folder = pinned ? r.p.folder : r.s.folder;
      const up = pinned ? r.live : r.s;
      const machine = pinned ? r.p.machine : r.s.machine;
      return h_flex().id(`sp-${n}`).mx(4).px(10).h(40).rounded(7).gap(10).items_center().cursor_pointer()
        .when(r === sel, (el) => el.bg(t.hover)).hover((s) => s.bg(t.hover))
        .on_click(() => this.go(r))
        .child(div().w(10).text_size(10).text_color(up ? (up.status ? t[up.status] ?? t.accent : t.accent) : t.dim).child(up ? "●" : "○"))
        .child(v_flex().flex_1().min_w(0)
          .child(div().truncate().text_color(t.foreground).when(up?.active, (d) => d.font_semibold()).child(name))
          .child(div().truncate().text_size(11).text_color(t.dim).child(`${machine ? `${machine}: ` : ""}${short(folder)}${pinned && r.p.tabs?.length > 1 ? `  ·  ${r.p.tabs.length} tabs` : ""}`)))
        .when(pinned && r.i < 9, (el) => el.child(div().text_size(11).text_color(t.dim).child(`⌘${r.i + 1}`)))
        .child(div().id(`sp-pin-${n}`).p(4).rounded(5).hover((s) => s.bg(t.border))
          .on_click((_e, cx) => this.toggle(r, cx))
          .child(svg(`mods/workspace-chrome/${pinned ? "pin-off" : "pin"}.svg`).size(14).text_color(pinned ? t.accent : t.dim)));
    };

    const list = [];
    const firstPin = rows.findIndex((r) => r.kind === "pin");
    rows.forEach((r, n) => {
      if (n === firstPin) list.push(head("Pinned"));
      if (n === firstOpen) list.push(head("Open now"));
      list.push(row(r, n));
    });
    if (rows.length === 1) list.unshift(div().px(10).py(12).text_color(t.dim).child(this.filter ? "Nothing matches." : "No spaces yet."));

    return v_flex().id("ranch-pins").w_full().h_full().min_h(0).p(18).gap(10).bg(t.popover).text_size(13)
      .on_key_down((e, cx) => {
        const k = e.key, cmd = e.modifiers.platform;
        if (k === "escape") return this.close();
        if (cmd && /^[1-9]$/.test(k)) { const r = rows.filter((x) => x.kind === "pin")[k - 1]; if (r) this.go(r); }
        else if (cmd && (k === "up" || k === "down") && sel?.kind === "pin") { move(sel.i, k === "up" ? -1 : 1); this.at += k === "up" ? -1 : 1; }
        else if (k === "down") this.at = (this.at + 1) % Math.max(1, rows.length);
        else if (k === "up") this.at = (this.at + rows.length - 1) % Math.max(1, rows.length);
        else if (k === "d" && e.modifiers.control && (sel?.kind === "pin" || sel?.kind === "open")) this.toggle(sel);
        else return;
        cx.stop_propagation();
        cx.notify();
      })
      .child(h_flex().items_center().gap(8)
        .child(div().flex_1().text_size(15).font_semibold().text_color(t.foreground).child("Spaces"))
        .when(current, (el) => el.child(div().id("sp-pin-current").px(8).py(3).rounded(6).text_size(11.5).border_1().border_color(t.border).text_color(t.muted).cursor_pointer()
          .hover((s) => s.bg(t.hover).text_color(t.foreground))
          .on_click((_e, cx) => { pin(current); cx.notify(); })
          .child(pinOf(current, load()) < 0 ? "Pin current space" : "Update pin")))
        .child(div().id("sp-esc").px(6).py(2).rounded(5).text_size(11).text_color(t.dim).cursor_pointer().hover((s) => s.bg(t.hover).text_color(t.foreground)).on_click(() => this.close()).child("Esc")))
      .child(h_flex().h(36).flex_none().px(10).gap(8).items_center().rounded(9).border_1().border_color(t.accent).bg(t.background)
        .child(svg("mods/workspace-chrome/search.svg").size(15).text_color(t.dim))
        .child(Input.new(this.input).flex_1().h_full().text_size(12.8).text_color(t.foreground)))
      .child(v_flex().id("sp-list").max_h(420).overflow_y_scrollbar().children(list))
      .child(div().text_size(11).text_color(t.dim).child("Enter open · ⌘1–9 pinned · ⌘↑/↓ reorder · ctrl+D pin/unpin"));
  }
}