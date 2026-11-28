// ranch-tabs: the tab bar, and the one place that opens and closes tabs for the other ranch mods.
// Behaviour and shared keys: docs/tabs.md.

import { View, div, svg, image } from "gpui-kit";
import { h_flex, ScrollHandle } from "gpui-base";
import { spaces, panes, terminals, run, shared, setShared, openOverlay, theme, window, layout, settings, checking, nextCommand, knownAgents } from "herdr";
import { tabLabel, fileTabName } from "./names.js";

const EDITOR = "ranch-editor", HOME = "ranch-home", MENU = "ranch-menu";
const PANELS = [
  { id: "files", label: "Files", icon: "mods/files/file.svg" },
  { id: "changes", label: "Changes", icon: "mods/changes/changes.svg" },
  { id: "usage", label: "Usage", icon: "mods/ranch-usage/usage.svg" },
  { id: "history", label: "History", icon: "mods/ranch-history/history.svg" },
  { id: "plans", label: "Plans", icon: "mods/ranch-plans/plans.svg" },
];
const DOUBLE_OPEN_MS = 600, NEW_SPACE_MS = 5000, EDITOR_ANSWER_MS = 1000;

const activeSpace = () => spaces().find((s) => s.active);
const spaceOf = (tab) => spaces().find((s) => s.tabs.some((t) => t.id === tab));
const panesIn = (tab) => panes().filter((p) => p.tab === tab);
const isFileTab = (tab) => { const here = panesIn(tab); return here.length === 1 && here[0].mod === EDITOR; };
const findNode = (node, id) => node?.id === id ? node : (node?.children ?? []).reduce((hit, c) => hit ?? findNode(c, id), null);
// Swaps a pane (a fresh tab's shell) for a mod pane.
const replacePane = (pane, mod) => {
  run("pane.split", { pane: pane.pane, direction: "right", mod, props: { tab: pane.tab } });
  run("pane.close", { pane: pane.pane });
};
const showPanel = (id) => {
  if (!id) return run("layout.hide", { id: "panel" });
  run("layout.select", { stack: "panel-body", child: id });
  run("layout.show", { id: "panel" });
};
const step = (dy) => run(dy > 0 ? "tab.prev" : "tab.next");

export default class Tabs extends View {
  init(_props, cx) {
    this.preview = {};        // { [space]: tab } the space's preview file tab
    this.lastOpen = null;     // { path, tab, at } to spot a double click
    this.spaceSeen = {};      // { [space]: time first seen, 0 once settled }
    this.started = Date.now();
    this.agents = [];
    this.dragFrom = null;
    this.gesture = { sum: 0, steps: 0, at: 0, last: 0 };
    this.scroll = ScrollHandle.new();
    this.panels = {};
    try { const p = JSON.parse(localStorage.getItem("panels") ?? "{}"); if (p && typeof p === "object" && !Array.isArray(p)) this.panels = p; } catch {}
    if (checking()) return;
    cx.spawn(async (cx) => { for (;;) { await this.command(await nextCommand(), cx); cx.notify(); } });
    cx.spawn(async (cx) => { try { this.agents = (await knownAgents()).filter((a) => a.installed); cx.notify(); } catch {} });
    cx.timer.every(500, () => this.welcomeNewSpaces());
  }

  async command(line, cx) {
    const i = line.indexOf(":");
    const verb = i < 0 ? line : line.slice(0, i), arg = i < 0 ? "" : line.slice(i + 1);
    if (verb === "close-tab") await this.closeTab(arg, cx);
    else if (verb === "drop-tab") await this.closeTab(arg, cx, true);
    else if (verb === "close-pane") await this.closePane(arg, cx);
    else if (verb === "open-file") await this.openFile(cx);
    else if (verb === "close-files" || verb === "close-others") await this.closeFiles(arg, verb === "close-others", cx);
  }

  // force: skip asking the editor (it sends drop-tab once it has closed its file).
  async closeTab(id, cx, force = false) {
    const space = id ? spaceOf(id) : activeSpace();
    const tab = space?.tabs.find((t) => (id ? t.id === id : t.active));
    if (!tab) return;
    if (!force && isFileTab(tab.id) && (await this.editorTakesClose(tab.id, cx))) return;
    if (space.tabs.length === 1) await this.newModTab(space.id, HOME, null, cx);
    run("tab.close", { id: tab.id });
  }

  // The file's editor asks about unsaved changes. False when no editor answered (a tab never drawn).
  async editorTakesClose(tab, cx) {
    const at = Date.now();
    setShared("ranch-editor.close", { tab, at });
    for (let waited = 0; waited < EDITOR_ANSWER_MS; waited += 50) {
      if (shared("ranch-editor.close")?.at !== at) return true;
      await cx.sleep(50);
    }
    setShared("ranch-editor.close", null);
    return false;
  }

  async closePane(id, cx) {
    const current = activeSpace()?.tabs.find((t) => t.active)?.id;
    const pane = panes().find((p) => (id ? p.pane === id : p.tab === current && p.focused));
    if (!pane) return;
    if (panesIn(pane.tab).length > 1) run("pane.close", { pane: pane.pane });
    else await this.closeTab(pane.tab, cx);
  }

  async openFile(cx) {
    const req = shared("ranch-tabs.open");
    const space = spaceOf(req?.tab) ?? activeSpace();
    if (!req?.path || !space) return;
    const shown = shared("ranch-editor.shown") ?? {};
    const exists = (id) => space.tabs.some((t) => t.id === id);
    const last = this.lastOpen;
    const twice = last?.path === req.path && Date.now() - last.at < DOUBLE_OPEN_MS;
    const keep = Boolean(req.keep) || twice;
    const name = fileTabName(req.path), preview = this.preview[space.id];
    const showing = (t) => shown[t.id]?.path === req.path && (shown[t.id].on ?? null) === (req.on ?? null);
    // The first click's tab may not be in `shown` yet.
    let tab = (twice && exists(last.tab) ? last.tab : null) ?? space.tabs.find(showing)?.id ?? null;
    let replace = false;
    if (tab) {
      if (keep && preview === tab) delete this.preview[space.id];
    } else if (!keep && preview && exists(preview) && isFileTab(preview) && !shown[preview]?.dirty) {
      tab = preview; replace = true;
      run("tab.rename", { id: tab, name });
    } else {
      tab = await this.newModTab(space.id, EDITOR, name, cx);
      if (!tab) return;
      if (!keep) this.preview[space.id] = tab;
    }
    this.lastOpen = { path: req.path, tab, at: Date.now() };
    const recent = { ...(shared("ranch-tabs.recent") ?? {}) }, key = space.folder || space.id;
    recent[key] = [req.path, ...(recent[key] ?? []).filter((p) => p !== req.path)].slice(0, 8);
    setShared("ranch-tabs.recent", recent);
    setShared("ranch-editor.open", { ...req, tab, replace, at: Date.now() });
    run("tab.select", { id: tab });
  }

  // Unsaved files stay open. If every tab would go, the home page opens first so the space stays.
  async closeFiles(id, keepGiven, cx) {
    const space = spaceOf(id);
    if (!space) return;
    const shown = shared("ranch-editor.shown") ?? {};
    const going = space.tabs.filter((t) => !(keepGiven && t.id === id) && isFileTab(t.id) && !shown[t.id]?.dirty);
    if (!going.length) return;
    if (going.length === space.tabs.length) await this.newModTab(space.id, HOME, null, cx);
    for (const t of going) await this.closeTab(t.id, cx, true);
  }

  // A new background tab whose only pane is `mod` (props { tab }). Resolves with its id, or null.
  async newModTab(space, mod, name, cx) {
    const before = new Set(spaces().find((s) => s.id === space)?.tabs.map((t) => t.id));
    run("tab.new", { space, focus: false, ...(name ? { name } : {}) });
    for (let i = 0; i < 40; i++) {
      const fresh = spaces().find((s) => s.id === space)?.tabs.find((t) => !before.has(t.id));
      const shell = fresh && panes().find((p) => p.tab === fresh.id);
      if (shell) { replacePane(shell, mod); return fresh.id; }
      await cx.sleep(50);
    }
    return null;
  }

  // A space made while the app runs whose one pane is a plain login shell gets its home page.
  // Restored spaces (seen in the first 5 s) and `-c` shells (agents, tasks) are left alone.
  welcomeNewSpaces() {
    if (checking()) return;
    const now = Date.now();
    for (const s of spaces()) {
      if (!(s.id in this.spaceSeen)) this.spaceSeen[s.id] = now - this.started < NEW_SPACE_MS ? 0 : now;
      const seen = this.spaceSeen[s.id];
      if (!seen) continue;
      if (now - seen > NEW_SPACE_MS) { this.spaceSeen[s.id] = 0; continue; }
      const here = s.tabs.length === 1 ? panesIn(s.tabs[0].id) : [];
      const term = here.length === 1 && here[0].terminal && terminals().find((t) => t.address === here[0].terminal);
      if (!term) continue;
      this.spaceSeen[s.id] = 0;
      if (Array.isArray(term.argv) && !term.argv.some((a) => /^-\w*c/.test(a))) replacePane(here[0], HOME);
    }
  }

  // A wheel notch is one tab. A touchpad sends many small deltas: 20 px for the first tab of a
  // gesture, 60 px for each after, at most one per 100 ms. A pause or a turn starts a new gesture.
  wheel(e) {
    if (e.delta_lines) { if (e.delta_lines.y) step(e.delta_lines.y); return; }
    const g = this.gesture, now = Date.now();
    if (e.touch_phase === "started" || now - g.at > 250 || e.delta.y * g.sum < 0) { g.sum = 0; g.steps = 0; }
    g.at = now;
    g.sum += e.delta.y;
    const need = g.steps ? 60 : 20;
    if (Math.abs(g.sum) < need || now - g.last < 100) return;
    g.sum -= Math.sign(g.sum) * need;
    g.steps++;
    g.last = now;
    step(e.delta.y);
  }

  // The side panel is remembered per space. On a space switch the stored one is shown, and the
  // panel's state isn't recorded until that lands (or a second passes).
  rememberPanel(space, panel, body, enabled) {
    if (!space || !panel) return;
    const open = panel.hidden ? null : body?.active ?? null;
    if (space.id !== this.space) {
      const first = this.space === undefined;
      this.space = space.id;
      this.restoring = null;
      if (!first || space.id in this.panels) {
        const want = enabled.includes(this.panels[space.id]) ? this.panels[space.id] : null;
        if (want !== open) { this.restoring = { want, until: Date.now() + 1000 }; showPanel(want); return; }
      }
    }
    if (this.restoring) {
      if (this.restoring.want !== open && Date.now() < this.restoring.until) return;
      this.restoring = null;
    }
    if (this.panels[space.id] === open) return;
    this.panels[space.id] = open;
    try { localStorage.setItem("panels", JSON.stringify(this.panels)); } catch {}
  }

  render() {
    this.welcomeNewSpaces();
    const t = theme(), space = activeSpace(), tabs = space?.tabs ?? [];
    const files = shared("ranch-editor.shown") ?? {};
    const plans = (space && shared("ranch-plans.progress")?.[space.folder]) ?? {};
    const preview = space && this.preview[space.id];
    if (preview && (files[preview]?.dirty || !tabs.some((x) => x.id === preview))) delete this.preview[space.id];
    const active = tabs.findIndex((x) => x.active);
    if (tabs[active]?.id !== this.selected || active !== this.selectedIndex) {
      this.selected = tabs[active]?.id;
      this.selectedIndex = active;
      if (active >= 0) this.scroll.scroll_to_item(active);
    }
    const stop = (_e, cx) => cx.stop_propagation();
    const keepActiveInView = (_size, cx) => { if (active >= 0) { this.scroll.scroll_to_item(active); cx.notify(); } };
    const iconOf = (p, size) => (p.tint ? svg(p.icon).size(size).text_color(t.muted) : image(p.icon).size(size));
    const button = (id, label, onClick) => div().id(id).size(26).flex_none().flex().items_center().justify_center().rounded(6)
      .text_color(t.dim).hover((s) => s.bg(t.hover).text_color(t.foreground))
      .on_mouse_down("left", stop).on_click(onClick).child(label);

    const chip = (tab, i) => {
      const here = panesIn(tab.id);
      const lead = here.find((p) => p.program?.agent) ?? here[0];
      const name = tabLabel(tab, lead);
      const progress = plans[tab.name];
      const isPreview = preview === tab.id;
      return h_flex().id(`tab-${tab.id}`).h(29).px(10).gap(7).rounded(7).items_center().flex_none().text_size(12.8)
        .border(1).border_color(tab.active ? t.border : t.chrome).bg(tab.active ? t.raised : t.chrome)
        .text_color(tab.active ? t.foreground : t.muted).hover((s) => s.bg(t.hover))
        // A chip at or before the active one changing width can push the active one out of view.
        .when(i <= active, (el) => el.on_size_change(keepActiveInView))
        .on_mouse_down("left", (e, cx) => {
          cx.stop_propagation();
          this.dragFrom = i;
          if (e.click_count !== 2) return;
          if (isPreview) { delete this.preview[space.id]; cx.notify(); } else run("tab.rename", { id: tab.id });
        })
        .on_mouse_up("left", () => {
          const from = this.dragFrom;
          this.dragFrom = null;
          if (from !== null && from !== i) run("tab.move", { id: tabs[from].id, index: i + 1 });
          else run("tab.select", { id: tab.id });
        })
        .on_mouse_down("right", (_e, cx) => {
          cx.stop_propagation();
          openOverlay({ mod: MENU, kind: "popup", width: 200, props: { tab: "tab", target: { id: tab.id, space: space.id } } });
        })
        .when(Boolean(lead?.program?.icon), (el) => el.child(iconOf(lead.program, 14)))
        .child(div().max_w(170).truncate().when(isPreview, (el) => el.italic()).child(tab.zoomed ? `${name} Z` : name))
        .when(Boolean(progress?.all), (el) => el.child(div().flex_none().text_size(10.5).text_color(t.dim).child(`${progress.done}/${progress.all}`)))
        .when(Boolean(files[tab.id]?.dirty), (el) => el.child(div().text_size(9).text_color(t.foreground).child("●")))
        .when(tab.status === "working", (el) => el.child(svg("mods/workspace-chrome/spinner.svg").size(12).flex_none().text_color(t.working).spin(900)))
        .when(tab.status === "blocked" || tab.status === "done", (el) => el.child(div().size(6).rounded(3).bg(t[tab.status])))
        .when(tab.active, (el) => el.child(div().id(`close-${tab.id}`).text_color(t.dim).on_mouse_down("left", stop)
          .on_click((_e, cx) => { cx.stop_propagation(); run(`ranch-tabs.close-tab:${tab.id}`); })
          .child(svg("mods/pane/close.svg").size(12))));
    };

    const root = layout(), w = window(), sidebar = findNode(root, "sidebar");
    // Room for the macOS traffic lights when they sit over the bar.
    const left = w?.platform === "macos" && w.titlebar === "none" && !w.fullscreen && root?.traffic_lights
      ? Math.max(10, (root.traffic_lights[0] + 64) / settings().zoom - (sidebar?.hidden ? 0 : sidebar?.size?.px ?? 0))
      : 10;
    const panel = findNode(root, "panel"), body = findNode(root, "panel-body");
    // Herdr's own panels, plus ours when the layout has them.
    const enabled = [...(shared("workspace.panels") ?? ["files", "changes"]), ...["usage", "history", "plans"].filter((id) => findNode(root, id))];
    this.rememberPanel(space, panel, body, enabled);
    const panelButton = (p) => {
      const on = panel && !panel.hidden && body?.active === p.id;
      return h_flex().id(`panel-${p.id}`).h(26).px(8).gap(5).flex_none().items_center().rounded(6).text_size(12)
        .bg(on ? t.selected : t.chrome).text_color(on ? t.foreground : t.muted).hover((s) => s.bg(t.hover))
        .on_mouse_down("left", stop)
        .on_click(() => (p.command ? run(p.command) : showPanel(on ? null : p.id)))
        .child(svg(p.icon).size(14)).child(p.label);
    };
    const winIcon = (name, fallback) => (w.platform === "windows" ? svg(`mods/ranch-tabs/${name}.svg`).size(16) : fallback);

    return h_flex().size_full().min_w(0).px(10).pl(left).gap(3).items_center().bg(t.chrome).border_b(1).border_color(t.border)
      .on_mouse_up("left", () => { this.dragFrom = null; })
      .on_scroll_wheel((e) => this.wheel(e))
      .child(h_flex().id("tab-scroll").flex_1().min_w(0).h_full().items_center().gap(3).overflow_x_scrollbar().track_scroll(this.scroll)
        .on_size_change(keepActiveInView).children(tabs.map(chip)))
      .child(button("tab-new", "+", () => openOverlay({ mod: "new-menu", kind: "popup", width: 250, height: 512 })))
      .children(this.agents.map((a) => button(`agent-${a.key}`, iconOf(a, 14), () => run("tab.new", { name: a.name, space: space?.id, argv: a.run }))))
      .children(PANELS.filter((p) => enabled.includes(p.id)).map(panelButton))
      .when(Boolean(w?.buttons), (el) => el
        .child(button("minimize", winIcon("win-min", "−"), () => run("window.minimize")))
        .child(button("maximize", winIcon(w.maximized ? "win-restore" : "win-max", "□"), () => run("window.maximize")))
        .child(button("close-window", winIcon("win-close", svg("mods/pane/close.svg").size(13)), () => run("window.close"))));
  }
}
