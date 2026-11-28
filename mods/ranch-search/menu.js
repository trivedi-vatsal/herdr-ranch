// A result's right-click menu: this mod again, as a popup with props { menu: { root, on, path, id, line, text, replace } }.
// Copying happens here; the rest goes to the panel as a request (ops.js). ↑/↓ move, Enter runs, Esc closes.
import { div, svg } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { props, closeOverlay, theme } from "herdr";
import * as ops from "./ops.js";
import * as external from "./external-apps.js";

const ICON = {
  app: "mods/ranch-files/open.svg", reveal: "mods/workspace-chrome/folder.svg", copy: "mods/ranch-files/copy.svg",
  replace: "mods/ranch-search/replace.svg", dismiss: "mods/workspace-chrome/x.svg",
};

function items(m, apps) {
  const at = { root: m.root, path: m.path, id: m.id ?? null }, abs = `${m.root}/${m.path}`;
  const out = external.choices(apps, { path: abs })
    .map(({ id, label }) => ({ label, icon: external.isReveal(id) ? "reveal" : "app", act: () => ops.request({ op: "app", app: id, ...at }) }));
  out.push({ label: "Copy Path", icon: "copy", rule: out.length > 0, act: (cx) => cx.write_to_clipboard(abs) });
  out.push({ label: "Copy Relative Path", icon: "copy", act: (cx) => cx.write_to_clipboard(m.path) });
  if (m.id) out.push({ label: "Copy Line", icon: "copy", act: (cx) => cx.write_to_clipboard(m.text) });
  if (m.replace) out.push({ label: m.id ? "Replace" : "Replace in File", icon: "replace", rule: true, act: () => ops.request({ op: "replace", ...at }) });
  out.push({ label: "Dismiss", icon: "dismiss", rule: !m.replace, act: () => ops.request({ op: "dismiss", ...at }) });
  return out;
}

export default class Menu {
  init(cx) {
    this.at = 0;
    this.handle = cx.focus_handle();
    this.handle.focus();
    const m = props().menu;
    if (!m.on) cx.spawn(async (cx) => { this.apps = await external.load(null); cx.notify(); });
  }

  render() {
    const t = theme(), p = props(), m = p.menu, list = items(m, this.apps);
    const choose = (item, cx) => { item.act(cx); closeOverlay(p.overlay); };
    const title = m.id ? `${ops.base(m.path)} · line ${m.line}` : ops.base(m.path);
    return v_flex().id("menu").track_focus(this.handle).w_full().min_h(0).p(5).bg(t.popover).text_size(12.8)
      .on_key_down((e, cx) => {
        if (e.key === "down") this.at = (this.at + 1) % list.length;
        else if (e.key === "up") this.at = (this.at + list.length - 1) % list.length;
        else if (e.key === "enter") return choose(list[this.at], cx);
        else if (e.key === "escape") return closeOverlay(p.overlay);
        else return;
        cx.notify();
      })
      .child(div().px(8).pt(3).pb(4).text_size(11).text_color(t.dim).truncate().child(title))
      .children(list.map((item, i) => v_flex().flex_none()
        .when(Boolean(item.rule), (el) => el.child(div().mx(7).my(4).h(1).bg(t.border)))
        .child(h_flex().id(`mi-${i}`).h(31).px(8).gap(9).rounded(7).items_center().text_color(t.foreground)
          .when(i === this.at, (el) => el.bg(t.selected))
          .hover((s) => s.bg(t.hover))
          .on_click((_e, cx) => choose(item, cx))
          .child(svg(ICON[item.icon]).size(14).flex_none().text_color(t.muted))
          .child(div().flex_1().min_w(0).truncate().child(item.label)))));
  }
}
