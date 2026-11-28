// ranch-agents: the sidebar's agents list, with unread marks, a row menu and hide names.
// Spec: docs/agents.md. Herdr's `agents` mod (Apache-2.0, see NOTICE), rewritten.
// Opened as a popup with props { menu: { address } } (a row's menu) or { sortMenu: true }.

import { View, div, image, svg } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { agents, terminals, focused, spaces, machines, run, theme, shared, setShared, setAgentOrder, openOverlay, closeOverlay, props, window, layout, nextCommand, checking } from "herdr";
import { rank, machineOf, duration, label, details, kidStatus, tree, settle } from "./list.js";
import * as alias from "./alias.js";

const MOD = "ranch-agents";
const UNREAD = "agents.unread";
const SORTS = [
  { id: "priority", label: "Priority", icon: "clock" },
  { id: "grouped", label: "Grouped by space", icon: "layers" },
];
const SECTION = { 4: ["Needs you", "blocked"], 3: ["Done", "done"], 2: ["Working", "working"], 1: ["Idle", null] };
const EMPTY = "No agent status yet. Agents show up here when they report their status. Older versions and agents inside tmux may not.";

const sortOf = () => SORTS.find((s) => s.id === shared("agents.sort")) ?? SORTS[0];
const chrome = (name) => `mods/workspace-chrome/${name}.svg`;

function marks() {
  const m = shared(UNREAD);
  return m && typeof m === "object" && !Array.isArray(m) ? m : {};
}

// Marked: read again. Idle: unread. Anything else says for itself when it ends.
function toggleMark(address) {
  const { [address]: was, ...rest } = marks();
  if (was) setShared(UNREAD, rest);
  else if (agents().find((a) => a.address === address)?.status === "idle") setShared(UNREAD, { ...rest, [address]: { left: false } });
}

function find(node, id) {
  if (node?.id === id) return node;
  for (const child of node?.children ?? []) {
    const found = find(child, id);
    if (found) return found;
  }
  return null;
}

// The rail goes by the sidebar's width, not a flag: dragging its edge narrows it too.
const narrow = () => (find(layout(), "sidebar")?.size?.px ?? Infinity) < 160;

// To the rail (on macOS wide enough for the traffic lights), or back to the width it had.
function toggleSidebar() {
  if (!narrow()) setShared("sidebar.width", find(layout(), "sidebar")?.size?.px);
  setShared("sidebar.collapsed", !narrow()); // older mods read the flag
  run("layout.resize", { id: "sidebar", px: narrow() ? (shared("sidebar.width") ?? 268) : window()?.platform === "macos" ? 76 : 44 });
}

function icon(p, size, color) {
  if (!p?.icon) return null;
  return p.tint ? svg(p.icon).size(size).flex_none().text_color(color) : image(p.icon).w(size).h(size).flex_none();
}

// compact: "!" for blocked where a header already says "Needs you".
function status(t, s, compact) {
  if (s === "working") return svg(chrome("spinner")).size(12).mx(1).flex_none().text_color(t.working).spin(900);
  if (s === "blocked" && compact) return div().size(14).flex_none().rounded(4).bg(t.blocked + "26").text_size(10.5).font_bold().text_color(t.blocked).flex().items_center().justify_center().child("!");
  if (s === "blocked") return div().flex_none().px(6).h(18).rounded(5).bg(t.blocked + "26").text_size(10.5).font_semibold().text_color(t.blocked).flex().items_center().child("Needs you");
  if (s === "idle") return div().size(7).mx(3).flex_none().rounded(4).border(1.5).border_color(t.idle ?? t.dim);
  return div().size(7).mx(3).flex_none().rounded(4).bg(s === "done" ? t.done : t.dim + "00");
}

// The row menu's items for one agent: { id, icon, label, act }.
function menuItems(address) {
  const a = agents().find((a) => a.address === address);
  if (!a) return [];
  const marked = Boolean(marks()[address]);
  return [
    ...(marked || a.status === "idle" ? [{ id: "mark", icon: `mods/${MOD}/${marked ? "read" : "unread"}.svg`, label: marked ? "Mark as read" : "Mark as unread", act: () => toggleMark(address) }] : []),
    { id: "pin", icon: chrome(a.pinned ? "pin-off" : "pin"), label: a.pinned ? "Unpin" : "Pin to the top", act: () => run("terminal.pin", { terminal: address, pinned: !a.pinned }) },
    ...(a.status === "idle" && !marked && a.pane ? [{ id: "close", icon: "mods/pane/close.svg", label: "Close", act: () => run("pane.close", { pane: a.pane }) }] : []),
  ];
}

export default class RanchAgents extends View {
  init(_props, cx) {
    if (props()?.menu || props()?.sortMenu) return;
    this.folded = new Set(); // group ids and agent addresses
    this.missing = {}; // for settle()
    try { this.changed = JSON.parse(localStorage.getItem("changed") ?? "{}"); } catch { this.changed = {}; }
    if (!this.changed || typeof this.changed !== "object" || Array.isArray(this.changed)) this.changed = {};
    if (checking()) return;
    cx.timer.every(30000, (cx) => cx.notify()); // the "5m" beside each row
    cx.spawn(async (cx) => {
      for (;;) {
        if ((await nextCommand()) === "toggle") {
          const a = agents().find((a) => a.focused);
          if (a) toggleMark(a.address);
        }
        cx.notify();
      }
    });
  }

  // Stamps each agent's status change (done and idle as one: looking turns done into idle).
  track(list, now) {
    let dirty = false;
    for (const a of list) {
      const s = a.status === "done" ? "idle" : a.status;
      if (this.changed[a.address]?.s === s) continue;
      this.changed[a.address] = { s, at: now };
      dirty = true;
    }
    if (!dirty) return;
    const listed = new Set(list.map((a) => a.address));
    for (const [k, c] of Object.entries(this.changed)) if (!listed.has(k) && now - c.at > 30 * 86400000) delete this.changed[k];
    localStorage.setItem("changed", JSON.stringify(this.changed));
  }

  since(a) { return this.changed[a.address]?.at ?? 0; }

  unread(list, now) {
    const m = marks();
    const ready = (name) => machines().some((x) => x.name === name && x.layout === "ready");
    const next = settle(m, list, { at: focused()?.pane, ready, missing: this.missing, now });
    if (next) setShared(UNREAD, next);
    return next ?? m;
  }

  fold(id, cx) {
    this.folded.has(id) ? this.folded.delete(id) : this.folded.add(id);
    cx.notify();
  }

  button(t, id, path, tip, act) {
    return div().id(id).flex_none().p(2).rounded(4).text_color(t.dim).cursor_pointer()
      .hover((s) => s.bg(t.hover).text_color(t.foreground))
      .tooltip(tip)
      .on_click((_e, cx) => {
        cx.stop_propagation();
        act();
        this.hovered = null; // the row may move away, and no hover-out comes
        cx.notify();
      })
      .child(svg(path).size(13));
  }

  popup(t, p) {
    const on = sortOf().id;
    const items = p.sortMenu
      ? SORTS.map((s) => ({ id: `sort-${s.id}`, icon: chrome(s.icon), label: s.label, check: s.id === on, act: () => setShared("agents.sort", s.id) }))
      : menuItems(p.menu.address);
    return v_flex().w_full().p(5).bg(t.popover).text_size(12.8)
      .when(Boolean(p.sortMenu), (el) => el.child(div().px(8).pt(4).pb(6).text_size(11).text_color(t.dim).child("Sort agents")))
      .children(items.map((it) => h_flex().id(it.id).flex_none().h(31).px(8).gap(9).rounded(7).items_center().text_color(t.foreground)
        .hover((s) => s.bg(t.hover))
        .on_click(() => { closeOverlay(p.overlay); it.act(); })
        .child(svg(it.icon).size(14).flex_none().text_color(t.muted))
        .child(div().flex_1().min_w(0).truncate().child(it.label))
        .when(Boolean(it.check), (el) => el.child(svg(chrome("check")).size(14).flex_none().text_color(t.foreground)))));
  }

  render() {
    const t = theme();
    const p = props();
    if (p?.menu || p?.sortMenu) return this.popup(t, p);
    const collapsed = narrow();
    const sort = sortOf();
    const byPriority = sort.id === "priority";
    const hidden = shared("ranch-hide.hidden") === true;
    const now = Date.now();
    const raw = agents();
    const unread = this.unread(raw, now);
    // A marked idle agent reads as done: its dot, its section, its place.
    let list = raw.map((a) => (a.status === "idle" && unread[a.address] ? { ...a, status: "done", unread: true } : a));
    this.track(list, now);
    const listed = new Map(list.map((a) => [a.address, a.status]));
    const all = terminals();
    const subs = new Map(list.map((a) => [a.address, tree(all, a.address)]));
    // A sub-agent with a pane is listed too; under its parent it has no row of its own, unless pinned.
    const nested = new Set(collapsed ? [] : [...subs.values()].flat().map((s) => s.t.address));
    list = list.filter((a) => a.pinned || !nested.has(a.address));

    // Urgency: the row's own status or its most urgent sub-agent's (a sub-agent's done as idle).
    const kidRank = (k) => { const s = kidStatus(k, listed); return rank(s === "done" ? "idle" : s); };
    const urgency = new Map(list.map((a) => [a.address, Math.max(rank(a.status), ...subs.get(a.address).map((s) => kidRank(s.t)))]));
    if (byPriority) list.sort((x, y) => urgency.get(y.address) - urgency.get(x.address) || this.since(y) - this.since(x) || y.seq - x.seq);
    const pinned = list.filter((a) => a.pinned);
    const rest = list.filter((a) => !a.pinned);
    list = [...pinned, ...rest];
    setAgentOrder(list.map((a) => a.address));

    const tabs = new Map(spaces().flatMap((s) => s.tabs).map((x) => [x.id, x]));
    const perTab = {};
    for (const a of list) perTab[a.tab] = (perTab[a.tab] ?? 0) + 1;
    const labels = new Map(list.map((a) => [a.address, label(a, tabs.get(a.tab), perTab[a.tab] > 1)]));
    const labelOf = (a) => labels.get(a.address);
    const detail = details(list, labelOf);
    const fake = (s, prog) => (hidden && s ? alias.label(s, prog) : s);
    const shown = focused()?.agent;

    const subRow = (s) => {
      const k = s.t;
      const on = k.address === shown;
      const name = k.name || k.template;
      return h_flex().id(`sub-${k.address}`).pl(39).pr(8).rounded(8).h(26).flex_none().items_center().text_size(12.5)
        .when(on, (el) => el.bg(t.raised))
        .hover((s) => s.bg(t.hover))
        .on_click(() => run(listed.has(k.address) ? "pane.focus" : "terminal.peek", { terminal: k.address }))
        .children(s.lines.map((l) => div().self_start().mt(-4).w(9).h(17).mr(4).flex_none()
          .when(Boolean(l), (el) => el.border_l(1.5).border_color(t.input))
          .when(l === "└" || l === "├", (el) => el.border_b(1.5).rounded_bl(6))))
        .when(Boolean(k.program?.icon), (el) => el.child(div().mr(8).child(icon(k.program, 14, t.foreground))))
        .child(div().flex_1().truncate().text_color(on ? t.foreground : t.muted).child(name ? fake(name, k.program?.name) : k.program?.name || k.address))
        .child(status(t, kidStatus(k, listed), byPriority));
    };

    // The fold chevron of a row with sub-agents; folded, their count in the most urgent one's colour.
    const chevron = (a, kids) => {
      const open = !this.folded.has(a.address);
      const top = kids.map((s) => kidStatus(s.t, listed)).reduce((m, s) => (rank(s) > rank(m) ? s : m), null);
      return div().id(`fold-${a.address}`).h(18).px(3).gap(3).flex().items_center().rounded(4).text_size(11)
        .text_color(open ? t.dim : (t[top] ?? t.dim))
        .cursor_pointer()
        .hover((s) => s.bg(t.hover).text_color(t.foreground))
        .on_click((_e, cx) => { cx.stop_propagation(); this.fold(a.address, cx); })
        .child(svg(chrome(`chevron-${open ? "down" : "right"}`)).size(11).flex_none())
        .when(!open, (el) => el.child(String(kids.length)));
    };

    const railRow = (a, i) => h_flex().id(`ag-${a.address}`).h(26).mx(6).px(2).rounded(6).flex_none().items_center().gap(4)
      .when(a.focused, (el) => el.bg(t.selected))
      .hover((s) => s.bg(t.hover))
      .on_click(() => run("pane.focus", { pane: a.pane }))
      .on_mouse_down("right", () => this.menu(a))
      .child(div().flex_1().min_w(0).whitespace_nowrap().text_right().text_color(a.focused ? t.foreground : t.muted).child(String(i + 1)))
      .child(h_flex().w(14).flex_none().items_center().justify_center().child(status(t, a.status, true)));

    const row = (a) => {
      const kids = subs.get(a.address);
      const prog = a.program?.name;
      // Without a space header above (priority, pinned) the row names its space first.
      const full = byPriority || a.pinned;
      const more = detail.get(a.address);
      const name = full ? a.space_name || labelOf(a) : more ?? (/^\d+$/.test(labelOf(a)) ? prog || labelOf(a) : labelOf(a));
      const machine = machineOf(a.address);
      const hovered = this.hovered === a.address;
      const when = this.since(a);
      const dot = status(t, a.status, byPriority && !a.pinned);
      const pic = icon(a.program, 16, t.foreground);
      return h_flex().id(`ag-${a.address}`).px(8).h(30).flex_none().rounded(8).items_center().gap(9)
        .when(a.focused, (el) => el.bg(t.selected))
        .cursor_pointer()
        .hover((s) => s.bg(t.hover))
        .on_hover((on, cx) => {
          if (on) this.hovered = a.address;
          else if (this.hovered === a.address) this.hovered = null;
          cx.notify();
        })
        .on_click(() => run("pane.focus", { pane: a.pane }))
        .on_mouse_down("right", () => this.menu(a))
        .when(Boolean(pic), (el) => el.child(div().id(`agent-fold-${a.address}`)
          .when(kids.length > 0, (el) => el.on_click((_e, cx) => { cx.stop_propagation(); this.fold(a.address, cx); }))
          .child(pic)))
        .child(h_flex().flex_1().min_w(0).gap(5).items_center()
          .child(div().min_w(0).max_w(full && more ? 120 : 200).truncate().text_color(a.status === "idle" && !a.focused ? t.muted : t.foreground)
            .child(!hidden ? name : full && a.space_name ? alias.project(name) : alias.label(name, prog)))
          .when(full && Boolean(more), (el) => el.child(div().flex_1().min_w(0).truncate().text_color(t.dim).child(`· ${fake(more, prog)}`))))
        .when(Boolean(machine), (el) => el.child(div().text_size(10).text_color(t.dim).child(hidden ? alias.machine(machine) : machine)))
        .when(kids.length > 0, (el) => el.child(chevron(a, kids)))
        .when(hovered, (el) => el.child(this.button(t, `pin-${a.address}`, chrome(a.pinned ? "pin-off" : "pin"), a.pinned ? "Unpin" : "Pin to the top",
          () => run("terminal.pin", { terminal: a.address, pinned: !a.pinned }))))
        // An idle agent can be closed from here, not one marked unread: its pane goes, its terminal ends.
        .when(hovered && a.status === "idle" && Boolean(a.pane), (el) => el.child(this.button(t, `close-${a.address}`, "mods/pane/close.svg", "Close",
          () => run("pane.close", { pane: a.pane }))))
        .when(!hovered && Boolean(when), (el) => el.child(div().flex_none().text_size(11).text_color(t.dim).child(duration(now - when))))
        // The ring of an idle agent marks it unread, the dot of a marked one read: a wider target than the dot.
        .child(!a.unread && a.status !== "idle" ? dot : div().id(`mark-${a.address}`).size(19).mx(-3).flex_none().flex().items_center().justify_center().rounded(10)
          .cursor_pointer()
          .hover((s) => s.bg(t.done + "40"))
          .tooltip(a.unread ? "Mark as read" : "Mark as unread")
          .on_click((_e, cx) => { cx.stop_propagation(); toggleMark(a.address); })
          .child(dot));
    };

    const withKids = (a) => [row(a), ...(this.folded.has(a.address) ? [] : subs.get(a.address).map(subRow))];

    // Groups in list order: priority sections, or runs of one space (a space's agents are neighbours).
    const groups = pinned.length ? [{ id: "pinned", label: "Pinned", status: null, members: pinned }] : [];
    for (const a of rest) {
      const r = urgency.get(a.address) || 1;
      const id = byPriority ? `sec-${r}` : `sp-${a.space}`;
      if (groups.at(-1)?.id === id) groups.at(-1).members.push(a);
      else groups.push({ id, label: byPriority ? SECTION[r][0] : hidden ? alias.project(a.space_name || "") : a.space_name || "", status: byPriority ? SECTION[r][1] : null, members: [a] });
    }

    const header = (g) => {
      const open = !this.folded.has(g.id);
      const top = g.members.reduce((m, a) => (rank(a.status) > rank(m) ? a.status : m), null);
      return h_flex().id(g.id).px(8).pt(8).h(30).flex_none().gap(6).items_center().text_size(11).font_medium().cursor_pointer()
        .hover((s) => s.text_color(t.foreground))
        .on_click((_e, cx) => this.fold(g.id, cx))
        .child(div().truncate().text_color(t[g.status] ?? t.dim).child(g.label))
        .when(byPriority || !open, (el) => el.child(div().text_color(t.dim).child(String(g.members.length))))
        .child(div().flex_1())
        .when(!open, (el) => el
          .when(!byPriority && Boolean(top) && top !== "idle", (el) => el.child(status(t, top, true)))
          .child(svg(chrome("chevron-right")).size(11).flex_none().text_color(t.dim)));
    };

    const rows = collapsed
      ? list.map(railRow)
      : groups.flatMap((g) => [header(g), ...(this.folded.has(g.id) ? [] : g.members.flatMap(withKids))]);

    return v_flex().size_full().min_h(0).bg(t.chrome).border_t(1).border_color(t.border).text_size(13)
      .when(!collapsed, (el) => el.child(h_flex().px(16).h(41).pt(14).pb(5).flex_none().items_center().justify_between()
        .child(div().text_size(11.5).font_medium().text_color(t.dim).child("Agents"))
        .child(div().id("ag-sort").text_size(11).text_color(t.dim)
          .hover((s) => s.text_color(t.foreground))
          .on_click(() => openOverlay({ mod: MOD, kind: "popup", width: 200, height: 140, props: { sortMenu: true } }))
          .tooltip(`Sort agents: ${sort.label}`)
          .child(svg(chrome(sort.icon)).size(14)))))
      .when(list.length === 0 && !collapsed, (el) => el.child(div().px(12).text_size(12).text_color(t.dim).child(EMPTY)))
      .child(v_flex().id("ag-list").flex_1().min_h(0).px(collapsed ? 0 : 8).overflow_y_scrollbar().mode("always").children(rows))
      .when(collapsed, (el) => el.child(h_flex().h(28).items_center().justify_center()
        .child(div().id("collapse").text_size(13).text_color(t.dim).hover((s) => s.text_color(t.foreground)).on_click(toggleSidebar).child("»"))));
  }

  menu(a) {
    openOverlay({ mod: MOD, kind: "popup", width: 210, height: 120, props: { menu: { address: a.address } } });
  }
}
