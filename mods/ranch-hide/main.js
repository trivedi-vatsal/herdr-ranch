// ranch-hide: the ranch status bar, and the hide-names switch (shared `ranch-hide.hidden`). Spec: docs/hide.md.
// The bar is Herdr's `workspace-status` mod (Apache-2.0, see NOTICE), rewritten.

import { View, div, svg } from "gpui-kit";
import { h_flex } from "gpui-base";
import { spaces, agents, theme, run, window, keys, shared, setShared, nextCommand, exec, checking } from "herdr";
import * as alias from "./alias.js";

const HIDDEN = "ranch-hide.hidden";
// The parent of a program the app runs is the app: its name, then "<pid> <start time>".
const BOOT = 'ps -o comm= -p "$PPID"; echo "$PPID $(ps -o lstart= -p "$PPID")"';

// The key bound to the palette, drawn the platform's way: "⌘⇧P" on macOS, "Ctrl+Shift+P" elsewhere.
function paletteKey() {
  const b = keys().find((k) => k.section === "global" && k.action === "app.palette");
  if (!b) return "";
  const mac = window()?.platform === "macos";
  const mods = mac ? { cmd: "⌘", ctrl: "⌃", shift: "⇧", alt: "⌥", option: "⌥" } : { cmd: "Ctrl+", ctrl: "Ctrl+", shift: "Shift+", alt: "Alt+", option: "Alt+" };
  const parts = b.keys.endsWith("--") ? [...b.keys.slice(0, -2).split("-"), "-"] : b.keys.split("-");
  return parts.map((p) => mods[p.toLowerCase()] ?? p.toUpperCase()).join("");
}

export default class RanchHide extends View {
  init(_props, cx) {
    if (checking()) return;
    cx.spawn(async (cx) => {
      for (;;) {
        if ((await nextCommand()) === "toggle") setShared(HIDDEN, shared(HIDDEN) !== true);
        cx.notify();
      }
    });
    // A new start of the app shows real names again: the mode is for a screenshot.
    cx.spawn(async () => {
      try {
        const r = await exec("sh", ["-c", BOOT], { timeout: 5000 });
        const [name, id] = r.stdout.trim().split("\n").map((l) => l.trim());
        if (r.code !== 0 || !/(^|\/)Herdr$/i.test(name ?? "") || !id) return;
        const boot = id.replace(/\s+/g, " ");
        if (shared("ranch-hide.boot") === boot) return;
        if (shared(HIDDEN) === true) setShared(HIDDEN, false);
        setShared("ranch-hide.boot", boot);
      } catch { /* no ps: the mode stays as it is */ }
    });
  }

  render() {
    const t = theme();
    const space = spaces().find((s) => s.active);
    const hidden = shared(HIDDEN) === true;
    const count = agents().length;
    const needs = agents().filter((a) => a.status === "blocked").length;
    const key = paletteKey();
    const item = (icon, text) => h_flex().gap(6).items_center().child(svg(`mods/workspace-chrome/${icon}.svg`).size(13)).child(text);
    return h_flex().size_full().px(14).gap(16).items_center().bg(t.chrome).border_t(1).border_color(t.border).text_size(11.8).text_color(t.muted)
      .child(space?.machine ? item("server", hidden ? alias.machine(space.machine) : space.machine) : item("monitor", "This computer"))
      .when(Boolean(space?.branch), (el) => el.child(item("branch", hidden ? alias.branch(space.branch) : space.branch)))
      .child(h_flex().gap(6).items_center().child(div().size(6).rounded(3).bg(t.dim)).child(`${count} ${count === 1 ? "agent" : "agents"}`)
        .when(needs > 0, (el) => el.child(div().text_color(t.blocked).child(`· ${needs} ${needs === 1 ? "needs" : "need"} you`))))
      .child(div().flex_1())
      .child(div().id("palette").text_color(t.dim).on_click(() => run("app.palette")).child(key ? `${key}  commands` : "commands"));
  }
}
