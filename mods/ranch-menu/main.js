// ranch-menu: the right-click menu for a tab (tab bar) and a pane (the layout's terminal_menu).
// Opened as a popup with props { tab: "tab" | "pane", target }. Closing goes through ranch-tabs,
// so a space's last tab leaves its home page behind. ↑/↓ move, Enter runs, Esc closes.

import { View, div, svg } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { run, props, closeOverlay, theme, keys, terminals, panes } from "herdr";

const icon = (name) => `mods/workspace-chrome/${name}.svg`;
// An item: { label, command, args?, icon, line? } (line: a divider above it).
function itemsFor(p) {
  const target = p?.target ?? {};
  if (p?.tab === "tab") return [
    { label: "Rename", command: "tab.rename", args: { id: target.id }, icon: "square-pen" },
    { label: "New tab", command: "tab.new", args: { space: target.space }, icon: "plus" },
    { label: "Close", command: `ranch-tabs.close-tab:${target.id}`, icon: "x", line: true },
    { label: "Close other files", command: `ranch-tabs.close-others:${target.id}`, icon: "x" },
    { label: "Close all files", command: `ranch-tabs.close-files:${target.id}`, icon: "x" },
  ];
  if (p?.tab !== "pane") return [];
  const all = terminals(), term = all.find((x) => x.address === target.terminal);
  const parent = term?.parent && all.find((x) => x.address === term.parent);
  // A terminal outside a tab (a layout block, a window) has no pane to split, zoom or close.
  const inTab = panes().some((x) => x.pane === target.pane);
  const pane = { pane: target.pane };
  return [
    ...(inTab ? [
      { label: "Rename", command: "pane.rename", args: pane, icon: "square-pen" },
      { label: "Split right", command: "pane.split", args: { ...pane, direction: "right" }, icon: "panel-right" },
      { label: "Split down", command: "pane.split", args: { ...pane, direction: "down" }, icon: "panel-bottom" },
      { label: "Zoom", command: "pane.zoom", args: pane, icon: "square" },
    ] : []),
    ...(term ? [term.labels?.["herdr.right-click"] === "program"
      ? { label: "Use Herdr right-click menu", command: "terminal.right_click", args: { terminal: term.address, to: "menu" }, icon: "terminal" }
      : { label: "Send right-clicks to pane", command: "terminal.right_click", args: { terminal: term.address, to: "program" }, icon: "terminal" }] : []),
    ...(parent ? [{ label: `Send back to ${parent.name || parent.address}`, command: "terminal.park", args: { terminal: term.address }, icon: "terminal" }] : []),
    ...(inTab ? [{ label: "Close pane", command: `ranch-tabs.close-pane:${target.pane}`, icon: "x", line: true }] : []),
  ];
}

// The key bound to an item, from the ranch layout's keys or the global ones.
function shortcut(it) {
  // "pane.split:right" binds a split's direction; "ranch-tabs.close-tab" binds Close with no id.
  const wanted = [it.command, it.args?.direction && `${it.command}:${it.args.direction}`, it.command.replace(/:.*/, "")];
  const k = keys().find((b) => (b.section === "global" || b.section === "layout:ranch") && wanted.includes(b.action));
  return k?.keys ?? "";
}

export default class Menu extends View {
  init(_props, cx) {
    this.at = 0;
    this.handle = cx.focus_handle();
    this.handle.focus();
  }

  choose(it) {
    if (!it) return;
    closeOverlay(props()?.overlay);
    run(it.command, it.args ?? {});
  }

  render() {
    const t = theme(), list = itemsFor(props());
    return v_flex().id("menu").track_focus(this.handle).w_full().min_h(0).p(5).bg(t.popover).text_size(12.8)
      .on_key_down((e, cx) => {
        if (e.key === "down") this.at = (this.at + 1) % list.length;
        else if (e.key === "up") this.at = (this.at + list.length - 1) % list.length;
        else if (e.key === "enter") this.choose(list[this.at]);
        else if (e.key === "escape") closeOverlay(props()?.overlay);
        else return;
        cx.notify();
      })
      .children(list.map((it, i) => v_flex()
        .when(Boolean(it.line) && i > 0, (el) => el.child(div().mx(7).my(4).h(1).bg(t.border)))
        .child(h_flex().id(`item-${i}`).h(31).px(8).gap(9).rounded(7).items_center().text_color(t.foreground)
          .when(i === this.at, (el) => el.bg(t.selected)).hover((s) => s.bg(t.hover))
          .on_click(() => this.choose(it))
          .child(svg(icon(it.icon)).size(14).flex_none().text_color(t.muted))
          .child(div().flex_1().child(it.label))
          .child(div().text_size(11).text_color(t.dim).child(shortcut(it))))));
  }
}
