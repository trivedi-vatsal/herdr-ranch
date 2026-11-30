// Right-click menus, opened as a popup of this mod with props { menu: "space" | "folder" | "root",
// target, keys }. Space target: { id, git: "main" | "linked" | null, nested, kids,
// open: { path, dir, on } | null, stacks: [stack + { acting }], local }. Folder target: { id }.

import { div, svg } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { run, props, closeOverlay, openOverlay, theme, keys, spaces } from "herdr";
import * as model from "./model.js";
import * as store from "./store.js";
import * as external from "./external-apps.js";

const MOD = "ranch-spaces";
const OWN = new Set(["open", "play", "stop", "globe"]);
const icon = (name) => (OWN.has(name) ? `mods/${MOD}/${name}.svg` : `mods/workspace-chrome/${name}.svg`);
const ROW = 31;
const MANY = 7; // more folders to move to than this scroll

export const naming = (n) => openOverlay({ mod: MOD, kind: "dialog", width: 440, height: 196, props: { naming: n } });
export const here = () => spaces().find((s) => s.active)?.machine ?? null;
const shortcut = (action) => keys().find((b) => b.section === "global" && b.action === action)?.keys ?? "";

// "New space here": the folder opens and takes the next new space on its machine.
export function newSpaceIn(f) {
  store.change((m) => { model.setFolded(m, f.id, false); model.expect(m, f.id, Date.now()); });
  run("space.new", { machine: f.on ?? "" });
}

// { label, icon, act, hint?, rule? (line above), many? (in the scrolling folder list) } or { section }.
function rows(p, apps) {
  const tg = p.target ?? {};
  const m = store.load();
  if (p.menu === "folder") {
    const f = model.folder(m, tg.id);
    return f ? [
      { label: "New space here", icon: "plus", act: () => newSpaceIn(f) },
      { label: "Rename", icon: "square-pen", act: () => naming({ title: "Rename folder", folder: f.id, value: f.name }) },
      { label: "Remove folder", icon: "x", rule: true, hint: f.spaces.length ? "spaces stay" : "", act: () => store.change((m) => model.removeFolder(m, f.id)) },
    ] : [];
  }
  if (p.menu !== "space") {
    const on = here();
    return [
      { label: "New folder", icon: "folder-plus", hint: store.machine(on) ?? "", act: () => naming({ title: on ? `New folder on ${store.machine(on)}` : "New folder", on }) },
      { label: "New space", icon: "plus", hint: shortcut("space.new"), act: () => run("space.new", { machine: on ?? "" }) },
    ];
  }
  const at = model.folderOf(m, tg.id);
  const opts = { kids: tg.kids ?? [], keys: p.keys ?? {} };
  const move = (dest) => () => store.change((m) => model.file(m, tg.id, dest, opts));
  const worktree = (action, size) => () => openOverlay({ mod: "worktree", kind: "dialog", ...size, props: { space: tg.id, action } });
  const small = { width: 440, height: 260 };
  const name = store.folderName(m);
  const on = model.machineOf(tg.id);
  return [
    { label: "Rename", icon: "square-pen", hint: shortcut("space.rename"), act: () => run("space.rename", { id: tg.id }) },
    ...(tg.git ? [
      { label: "New worktree", icon: "git-branch", act: worktree("new", small) },
      { label: "Open worktree", icon: "git-branch", act: worktree("open", { width: 560, height: 480 }) },
    ] : []),
    ...(tg.git === "linked" ? [{ label: "Remove worktree", icon: "git-branch", act: worktree("remove", small) }] : []),
    ...(tg.open ? external.choices(apps, tg.open, { reveal: false }) : []).map(({ id, label }, i) => ({
      label, icon: "open", rule: i === 0, act: () => store.request("open", { app: id, ...tg.open }),
    })),
    ...(tg.stacks ?? []).flatMap((s, i) => {
      const up = s.state !== "stopped";
      const act = (op) => () => store.request("stack", { op, on, stacks: [s], url: s.url });
      return [
        { label: `${up ? "Stop" : "Start"} ${store.stack(s)}`, icon: up ? "stop" : "play", rule: i === 0, hint: s.acting ?? "", act: s.acting ? () => {} : act(up ? "stop" : "start") },
        ...(up && s.url && tg.local ? [{ label: "Open site", icon: "globe", hint: store.hidden() ? "" : s.url.replace(/^https?:\/\//, ""), act: act("site") }] : []),
      ];
    }),
    ...(tg.nested ? [] : [
      { section: "Move to", rule: true },
      ...model.folders(m).filter((f) => f.on === on && f.id !== at?.id).map((f) => ({ label: name(f), icon: "folder", many: true, act: move({ folder: f.id }) })),
      ...(at ? [{ label: "Out of folder", icon: "minus", act: move({ folder: null, after: at.id }) }] : []),
      { label: "New folder…", icon: "folder-plus", act: () => naming({ title: "New folder", around: tg.id, ...opts }) },
    ]),
    { label: "Close", icon: "x", rule: true, act: () => run("space.close", { id: tg.id }) },
  ];
}

export default class Menu {
  init(cx) {
    this.at = 0;
    this.handle = cx.focus_handle();
    this.handle.focus();
    if (props()?.target?.open) cx.spawn(async (cx) => {
      this.apps = await external.load(null);
      cx.notify();
    });
  }

  render() {
    const t = theme();
    const p = props() ?? {};
    const list = rows(p, this.apps);
    const choices = list.filter((r) => r.act);
    const choose = (r) => { closeOverlay(p.overlay); r.act(); };
    const draw = (r, i) => v_flex().flex_none()
      .when(Boolean(r.rule), (el) => el.child(div().mx(7).my(4).h(1).bg(t.border)))
      .child(r.section
        ? div().px(8).pt(3).pb(4).text_size(11).text_color(t.dim).child(r.section)
        : h_flex().id(`mi-${i}`).h(ROW).px(8).gap(9).rounded(7).items_center().text_color(t.foreground)
          .when(choices[this.at] === r, (el) => el.bg(t.selected))
          .hover((s) => s.bg(t.hover))
          .on_click(() => choose(r))
          .child(svg(icon(r.icon)).size(14).flex_none().text_color(t.muted))
          .child(div().flex_1().min_w(0).truncate().child(r.label))
          .child(div().flex_none().text_size(11).text_color(t.dim).child(r.hint ?? "")));
    // The popup is as tall as its rows: a long folder list gets a fixed height and scrolls inside.
    const first = list.findIndex((r) => r.many), count = list.filter((r) => r.many).length;
    const parts = count <= MANY ? list.map(draw) : [
      ...list.slice(0, first).map(draw),
      v_flex().id("mi-folders").flex_none().h(MANY * ROW).overflow_y_scrollbar().children(list.slice(first, first + count).map((r, j) => draw(r, first + j))),
      ...list.slice(first + count).map((r, j) => draw(r, first + count + j)),
    ];
    return v_flex().id("menu").track_focus(this.handle).w_full().min_h(0).p(5).bg(t.popover).text_size(12.8)
      .on_key_down((e, cx) => {
        if (e.key === "down") this.at = (this.at + 1) % choices.length;
        else if (e.key === "up") this.at = (this.at + choices.length - 1) % choices.length;
        else if (e.key === "enter") { if (choices[this.at]) choose(choices[this.at]); }
        else if (e.key === "escape") closeOverlay(p.overlay);
        else return;
        cx.notify();
      })
      .children(parts);
  }
}
