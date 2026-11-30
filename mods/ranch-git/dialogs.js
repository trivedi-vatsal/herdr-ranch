// The two small dialogs, opened by menu.js as copies of this mod. Both only leave a request
// (ops.js) for the panel.
//   Confirm: props { confirm: { title, detail, button, request } }. Enter confirms, Esc cancels.
//   Naming:  props { naming: { root, on, what: "branch" | "tag", at, go } }. `go`: switch to
//            the new branch (only offered when `at` is HEAD's commit, and guarded on that).
import { div } from "gpui-kit";
import { v_flex, h_flex, InputState, Input } from "gpui-base";
import { props, closeOverlay, theme } from "herdr";
import { request } from "./ops.js";
import { nameError } from "./git.js";

function button(t, id, label, primary, enabled, click) {
  return h_flex().id(id).h(32).px(14).items_center().rounded(8).border_1().text_size(12).cursor_pointer()
    .border_color(primary ? t.solid : t.input).bg(primary ? t.solid : t.raised).text_color(primary ? t.solid_foreground : t.foreground)
    .when(!enabled, (e) => e.opacity(0.5)).hover((s) => s.opacity(0.88)).on_click(click).child(label);
}

const title = (t, text) => h_flex().items_center().gap(8)
  .child(div().flex_1().min_w(0).truncate().text_size(15).font_semibold().text_color(t.foreground).child(text))
  .child(div().flex_none().text_size(11).text_color(t.dim).child("Esc"));

export class Confirm {
  init(cx) {
    this.handle = cx.focus_handle();
    this.handle.focus();
  }

  yes() {
    const p = props();
    closeOverlay(p.overlay);
    request(p.confirm.request);
  }

  render() {
    const t = theme(), p = props() ?? {}, c = p.confirm ?? {};
    return v_flex().id("confirm").track_focus(this.handle).size_full().min_h(0).p(18).gap(12).rounded(8).bg(t.popover).text_size(13)
      .on_key_down((e, cx) => {
        if (e.key === "enter") { if (!e.is_held) this.yes(); } // not the Enter still held from the menu
        else if (e.key === "escape") closeOverlay(p.overlay);
        else return;
        cx.stop_propagation();
      })
      .child(title(t, c.title ?? "Are you sure?"))
      .child(div().flex_1().min_h(0).text_color(t.muted).child(c.detail ?? ""))
      .child(h_flex().justify_end().gap(8)
        .child(button(t, "no", "Cancel", false, true, () => closeOverlay(p.overlay)))
        .child(button(t, "yes", c.button ?? "Confirm", true, true, () => this.yes())));
  }
}

export class Naming {
  init(cx) {
    this.text = "";
    this.focused = true;
    this.input = InputState.new({ value: "", placeholder: "Name" });
    this.input.on("change", (_e, cx) => { this.text = this.input.value(); cx.notify(); });
    this.input.on("submit", () => this.submit());
    this.input.on("focus", (_e, cx) => { this.focused = true; cx.notify(); });
    this.input.on("blur", (_e, cx) => { this.focused = false; cx.notify(); });
    this.input.focus();
    cx.timer.after(600, () => this.input.focus()); // the dialog may take focus after init
    this.handle = cx.focus_handle();
  }

  submit() {
    const p = props(), n = p.naming ?? {}, name = this.text.trim();
    if (nameError(name) !== null) return;
    const at = { root: n.root, on: n.on, name, at: n.at };
    if (n.what === "tag") request({ ...at, op: "tag" });
    else request({ ...at, op: "branch", go: Boolean(n.go), ...(n.go ? { expect: { refs: [["HEAD", n.at]] } } : {}) });
    closeOverlay(p.overlay);
  }

  render() {
    const t = theme(), p = props() ?? {}, n = p.naming ?? {};
    const short = String(n.at ?? "").slice(0, 7), error = nameError(this.text.trim());
    const heading = n.what === "tag" ? `New tag at ${short}` : n.go ? "New branch" : `New branch at ${short}`;
    return v_flex().id("naming").track_focus(this.handle).w_full().min_h(0).p(18).bg(t.popover).text_color(t.foreground)
      .on_key_down((e, cx) => { if (e.key === "escape") { closeOverlay(p.overlay); cx.stop_propagation(); } })
      .child(title(t, heading))
      .child(div().pt(16).pb(7).text_size(11.5).text_color(t.dim).child(n.what === "branch" && n.go ? "Name (it is switched to)" : "Name"))
      .child(Input.new(this.input).h(36).px(10).rounded(9).border_1().bg(t.background).text_size(12.8).text_color(t.foreground)
        .border_color(error ? t.blocked : this.focused ? t.accent : t.input))
      .child(div().h(18).pt(5).text_size(11).text_color(t.blocked).child(error ?? ""))
      .child(h_flex().pt(14).gap(8).justify_end()
        .child(button(t, "nm-cancel", "Cancel", false, true, () => closeOverlay(p.overlay)))
        .child(button(t, "nm-save", "Create", true, error === null, () => this.submit())));
  }
}
