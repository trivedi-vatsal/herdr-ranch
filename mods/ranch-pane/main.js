// ranch-pane: the header on each framed pane of the ranch layout (props { pane }). Spec: docs/pane.md.
// Herdr's `pane` mod (Apache-2.0, see NOTICE), rewritten, with hide names.

import { View, div, svg, image } from "gpui-kit";
import { h_flex } from "gpui-base";
import { panes, props, run, theme, home, shared, spaces } from "herdr";
import * as alias from "./alias.js";

function folder(cwd) {
  const h = home();
  if (!cwd || cwd === h) return cwd ? "~" : "";
  return cwd.startsWith(h + "/") ? "~" + cwd.slice(h.length) : cwd;
}

// The pane's name; while hidden a terminal never shows its own title, and a given name is made up.
function name(p, hidden) {
  const prog = p.program?.name;
  if (hidden && p.terminal) return p.name ? alias.label(p.name, prog) : prog || "shell";
  return p.name || ((p.program?.agent || p.program?.shell) && prog) || p.title || prog || "shell";
}

export default class RanchPane extends View {
  init() { this.hovered = false; }

  button(t, id, icon, command, args) {
    return div().id(id).p(3).rounded(4).text_color(t.dim)
      .hover((s) => s.bg(t.hover).text_color(t.foreground))
      .on_click((_e, cx) => { cx.stop_propagation(); run(command, args); })
      .child(svg(`mods/ranch-pane/${icon}.svg`).size(14));
  }

  render() {
    const t = theme();
    const p = panes().find((x) => x.pane === props()?.pane);
    if (!p) return div();
    const pane = p.pane;
    const hidden = shared("ranch-hide.hidden") === true;
    const where = hidden ? alias.path(p.cwd, home(), spaces().find((s) => s.tabs.some((x) => x.id === p.tab))?.name) : folder(p.cwd);
    const prog = p.program;
    const icon = !prog?.icon ? null : prog.tint ? svg(prog.icon).size(14).flex_none().text_color(t.dim) : image(prog.icon).w(14).h(14).flex_none();
    return h_flex().id(`pane-head-${pane}`).size_full().px(10).gap(8).items_center()
      .bg(t.background).border_b(1).border_color(t.border).text_size(12)
      .on_hover((on, cx) => { this.hovered = on; cx.notify(); })
      .on_click(() => run("pane.focus", { pane }))
      .when(Boolean(icon), (el) => el.child(icon))
      .child(div().flex_none().truncate().max_w(260).font_medium().text_color(t.foreground).child(name(p, hidden)))
      .child(div().flex_1().truncate().text_color(t.dim).child(where))
      .when(p.status === "working", (el) => el.child(svg("mods/workspace-chrome/spinner.svg").size(12).flex_none().text_color(t.working).spin(900)))
      .when(p.status === "blocked", (el) => el.child(div().flex_none().px(6).h(18).flex().items_center().rounded(5).bg(t.blocked + "26").text_size(10.5).font_semibold().text_color(t.blocked).child("Needs you")))
      .when(p.status === "done", (el) => el.child(div().size(7).flex_none().rounded(4).bg(t.done)))
      .when(this.hovered, (el) => el
        .child(this.button(t, `ph-r-${pane}`, "split-right", "pane.split", { direction: "right", pane }))
        .child(this.button(t, `ph-d-${pane}`, "split-down", "pane.split", { direction: "down", pane }))
        .child(this.button(t, `ph-z-${pane}`, p.zoomed ? "unzoom" : "zoom", "pane.zoom", { pane }))
        .child(this.button(t, `ph-x-${pane}`, "close", `ranch-tabs.close-pane:${pane}`, {})));
  }
}
