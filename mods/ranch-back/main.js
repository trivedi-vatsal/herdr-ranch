// ranch-back: workspace back/forward in the status bar. Spec: docs/back-forward.md.

import { View, div, svg } from "gpui-kit";
import { h_flex } from "gpui-base";
import { checking, focused, nextCommand, panes, spaces, theme, run } from "herdr";
import { sameTab, nextIndex, appendStep, MAX_STEPS } from "./nav.js";

const ARRIVAL_WINDOW_MS = 1000;

export default class RanchBack extends View {
  init(_p, cx) {
    this.steps = [];
    this.index = -1;
    this.goingTo = null;
    if (!checking()) {
      cx.spawn(async (cx) => {
        for (;;) {
          const command = await nextCommand();
          if (command === "back" || command === "forward") this.go(command === "back" ? -1 : 1);
          cx.notify();
        }
      });
    }
  }

  follow() {
    const f = focused();
    if (!f?.space || !f.tab) return;
    if (this.goingTo !== null) {
      const target = this.steps[this.goingTo.index];
      if (target && sameTab(target, f)) {
        this.goingTo = null;
        this.index = this.steps.indexOf(target);
        if (f.pane) target.pane = f.pane;
        return;
      }
      if (target && Date.now() - this.goingTo.at < ARRIVAL_WINDOW_MS) return;
      this.goingTo = null;
    }
    const current = this.steps[this.index];
    if (current && sameTab(current, f)) {
      if (f.pane) current.pane = f.pane;
      return;
    }
    const next = appendStep(this.steps, this.index, { space: f.space, tab: f.tab, pane: f.pane }, MAX_STEPS);
    this.steps = next.steps;
    this.index = next.index;
  }

  go(direction) {
    const from = this.goingTo?.index ?? this.index;
    const i = nextIndex(this.steps, from, direction, spaces());
    if (i === null) return;
    const { space, tab, pane } = this.steps[i];
    this.goingTo = { index: i, at: Date.now() };
    if (focused()?.space !== space) run("space.select", { id: space });
    run("tab.select", { id: tab });
    if (pane && panes().some((p) => p.tab === tab && p.pane === pane)) run("pane.focus", { pane });
  }

  mouseHistory(e, cx) {
    const m = e.modifiers;
    if (!m.alt || m.shift || m.control || m.platform || m.function) return;
    if (e.button !== "back" && e.button !== "forward") return;
    cx.stop_propagation();
    this.go(e.button === "back" ? -1 : 1);
  }

  button(t, id, icon, direction, label, available) {
    const from = this.goingTo?.index ?? this.index;
    const enabled = nextIndex(this.steps, from, direction, available) !== null;
    return div().id(id).size(28).flex_none().flex().items_center().justify_center().rounded(7)
      .text_color(enabled ? t.foreground : t.dim).opacity(enabled ? 1 : 0.45)
      .when(enabled, (el) => el.cursor_pointer().hover((s) => s.bg(t.hover)))
      .tooltip(label)
      .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
      .on_click(() => this.go(direction))
      .child(svg(`mods/workspace-chrome/${icon}.svg`).size(18));
  }

  render() {
    this.follow();
    const t = theme(), available = spaces();
    const press = (e, cx) => this.mouseHistory(e, cx);
    return h_flex().size_full().bg(t.chrome).px(6).gap(2).items_center()
      .on_mouse_down_out(press)
      .on_mouse_down("back", press)
      .on_mouse_down("forward", press)
      .child(this.button(t, "ranch-back", "chevron-left", -1, "Back", available))
      .child(this.button(t, "ranch-back-forward", "chevron-right", 1, "Forward", available));
  }
}