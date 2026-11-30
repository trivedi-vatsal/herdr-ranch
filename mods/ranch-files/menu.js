import { div, svg } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { props, closeOverlay, openOverlay, theme, setShared, run, exec } from "herdr";
import * as ops from "./ops.js";
import * as external from "./external-apps.js";

const MOD = "ranch-files";
const SEARCH = "ranch-search";
const ROW = 31;
const ICON = {
  open: `mods/${MOD}/open.svg`, trash: `mods/${MOD}/trash.svg`, copy: `mods/${MOD}/copy.svg`, paste: `mods/${MOD}/clipboard.svg`,
  file: `mods/${MOD}/file-plus.svg`, folder: "mods/workspace-chrome/folder-plus.svg",
  rename: "mods/workspace-chrome/square-pen.svg", duplicate: "mods/workspace-chrome/layers.svg", reveal: "mods/workspace-chrome/folder.svg",
  find: "mods/workspace-chrome/search.svg", add: "mods/workspace-chrome/files.svg",
};

function rows(m, apps) {
  const out = [];
  const opening = (target) => external.choices(apps, target).map(({ id, label }) => ({
    label, icon: external.isReveal(id) ? "reveal" : "open",
    act: () => ops.request({ op: "open", app: id, repo: m.repo, on: m.on, ...target }),
  }));
  const paste = (to, rule) => ({ label: `Paste in “${ops.base(to || m.root)}”`, icon: "paste", rule, act: () => ops.request({ op: "paste", root: m.root, on: m.on, to }) });
  const add = (to) => ({ label: "Add Files…", icon: "add", act: () => ops.request({ op: "pick", root: m.root, on: m.on, to }) });
  const naming = (n) => openOverlay({ mod: MOD, kind: "dialog", width: 440, height: 214, props: { naming: { root: m.root, on: m.on, ...n } } });
  const create = (into, rule) => [
    { label: "New File…", icon: "file", rule, act: () => naming({ into, make: "file" }) },
    { label: "New Folder…", icon: "folder", act: () => naming({ into, make: "folder" }) },
  ];
  const find = (folder) => ({ label: "Find in Folder…", icon: "find", act: () => {
    setShared(`${SEARCH}.ask`, { folder: folder ? `${m.root}/${folder}` : m.root, on: m.on ?? null, at: Date.now() });
    run(`${SEARCH}.open`);
  } });
  const share = ops.canShare(m.on);
  if (m.path) {
    const name = ops.base(m.path), abs = `${m.root}/${m.path}`;
    const actions = opening({ path: abs, dir: m.dir });
    out.push({ section: name }, ...actions);
    out.push(...create(m.dir ? m.path : ops.parent(m.path), actions.length > 0));
    if (m.dir) out.push(find(m.path));
    out.push({ label: "Rename…", icon: "rename", rule: true, act: () => naming({ path: m.path }) });
    out.push({ label: "Duplicate", icon: "duplicate", act: () => ops.request({ op: "copy", root: m.root, on: m.on, from: m.path, dir: m.dir }) });
    const top = m.project ?? m.root, rel = abs.startsWith(`${top}/`) ? abs.slice(top.length + 1) : m.path;
    const pb = (text) => exec("sh", ["-c", 'printf %s "$1" | pbcopy', "sh", text]);
    out.push({ label: "Copy Relative Path", icon: "copy", rule: true, act: () => pb(rel) });
    out.push({ label: "Copy Absolute Path", icon: "copy", act: () => pb(abs) });
    if (share) {
      out.push({ label: "Copy", icon: "copy", rule: true, act: () => ops.request({ op: "clip", root: m.root, on: m.on, from: m.path }) });
      out.push(paste(m.dir ? m.path : ops.parent(m.path)), add(m.dir ? m.path : ops.parent(m.path)));
    }
    if (ops.canTrash(m.on)) out.push({
      label: "Move to Trash…", icon: "trash", rule: true,
      act: () => openOverlay({ mod: MOD, kind: "dialog", width: 440, height: 176, props: { confirm: {
        title: `Move “${name}” to the Trash?`,
        detail: m.dir ? "The folder and everything in it go to the Trash. You can put them back from there." : "You can put it back from the Trash.",
        button: "Move to Trash",
        request: { op: "trash", root: m.root, on: m.on, from: m.path },
      } } }),
    });
  }
  const project = m.project ? opening({ path: m.project, dir: true }) : [];
  if (project.length) out.push({ section: `Project · ${ops.base(m.project)}`, rule: Boolean(m.path) }, ...project);
  if (!m.path && m.root) {
    out.push({ section: ops.base(m.root), rule: out.length > 0 }, ...create(""), find(""));
    if (share) out.push(paste(""), add(""));
  }
  return out;
}

export const any = (m) => rows(m).some((r) => r.act);

export default class Menu {
  init(cx) {
    this.at = 0;
    this.handle = cx.focus_handle();
    this.handle.focus();
    const menu = props()?.menu;
    if (menu && !menu.on) cx.spawn(async (cx) => {
      this.apps = await external.load(menu.on);
      this.at = 0;
      cx.notify();
    });
  }

  render() {
    const t = theme();
    const p = props() ?? {};
    const list = rows(p.menu ?? {}, this.apps);
    const choices = list.filter((r) => r.act);
    const choose = (r) => { closeOverlay(p.overlay); r.act(); };
    return v_flex().id("menu").track_focus(this.handle).w_full().min_h(0).p(5).bg(t.popover).text_size(12.8)
      .on_key_down((e, cx) => {
        if (e.key === "down") this.at = (this.at + 1) % choices.length;
        else if (e.key === "up") this.at = (this.at + choices.length - 1) % choices.length;
        else if (e.key === "enter") { if (choices[this.at]) choose(choices[this.at]); }
        else if (e.key === "escape") closeOverlay(p.overlay);
        else return;
        cx.notify();
      })
      .children(list.map((r, i) => v_flex().flex_none()
        .when(Boolean(r.rule), (el) => el.child(div().mx(7).my(4).h(1).bg(t.border)))
        .child(r.section
          ? div().px(8).pt(3).pb(4).text_size(11).text_color(t.dim).truncate().child(r.section)
          : h_flex().id(`mi-${i}`).h(ROW).px(8).gap(9).rounded(7).items_center().text_color(t.foreground)
            .when(choices[this.at] === r, (el) => el.bg(t.selected))
            .hover((s) => s.bg(t.hover))
            .on_click(() => choose(r))
            .child(svg(ICON[r.icon]).size(14).flex_none().text_color(t.muted))
            .child(div().flex_1().min_w(0).truncate().child(r.label)))));
  }
}