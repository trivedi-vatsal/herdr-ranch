// Files panel for the focused pane's folder. Opens files via ranch-tabs; highlights ranch-editor's file.
import { View, div, svg, image } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { spaces, panes, focused, exec, watchFolder, pickFiles, theme, settings, window, props, openOverlay, notify, nextCommand, keys, run, shared, setShared } from "herdr";
import Menu, { any } from "./menu.js";
import Naming from "./naming.js";
import Confirm from "./confirm.js";
import { fileIcon, folderIcon } from "./icons.js";
import * as ops from "./ops.js";
import { parent, base, join, within } from "./path.js";
import { directory } from "./list.js";
import { repoStatus, mix } from "./repo.js";

const MOD = "ranch-files";
const EDITOR = "ranch-editor";
const SEARCH = "ranch-search";
const CLEAR = "#00000000";
const DRAG_FROM = 2;
const HEAD = 43;
const UNDO_FOR = 5 * 60000;
const PER_FOLDER = 500, TOTAL = 5000;

const markColor = (t, mark) => (mark === "A" ? t.ansi2 : mark === "D" || mark === "U" ? t.ansi1 : t.blocked);

function failed(r) {
  if (r.op === "clip") return "Couldn't copy it to the clipboard";
  if (r.op === "trash") return "Couldn't move it to the Trash";
  if (r.op === "copy") return "Couldn't duplicate it";
  if (r.op === "make") return `Couldn't create the ${r.dir ? "folder" : "file"}`;
  if (r.op === "restore") return "Couldn't put it back";
  const what = parent(r.from) === parent(r.to) ? "rename" : "move";
  return r.undo ? `Couldn't undo the ${what}` : `Couldn't ${what} it`;
}

function reverse(r, done) {
  if (r.undo) return null;
  if (r.op === "move") return { op: "move", root: r.root, on: r.on, from: r.to, to: r.from, undo: true };
  if (r.op === "trash" && done.trashed) return { op: "restore", root: r.root, on: r.on, trashed: done.trashed, to: r.from, undo: true };
  return null;
}

const SIGN = { ctrl: "⌃", alt: "⌥", shift: "⇧", cmd: "⌘" };
function keyLabel(chord) {
  const parts = chord.split("-"), key = parts.pop() || "-";
  return ["ctrl", "alt", "shift", "cmd"].filter((m) => parts.includes(m)).map((m) => SIGN[m]).join("") + (key.length === 1 ? key.toUpperCase() : key);
}
function keyOf(action) {
  const bound = keys().find((k) => k.action === action && !k.keys.includes(" "));
  return bound ? keyLabel(bound.keys) : null;
}
const undoKey = () => keyOf(`${MOD}.undo`);

const held = new Map();
function location() {
  const space = spaces().find((s) => s.active), f = focused();
  const pane = f?.pane ? panes().find((p) => p.pane === f.pane) : null;
  if (pane?.mod && held.has(pane.tab)) return held.get(pane.tab);
  const on = f?.pane === null ? (f.terminal?.includes("/") ? f.terminal.split("/")[0] : null) : space?.machine ?? null;
  const at = { cwd: pane?.cwd || f?.cwd || space?.folder, on, space: space?.id };
  if (pane && !pane.mod) held.set(pane.tab, at);
  return at;
}
const key = () => JSON.stringify(location());

export default class Files extends View {
  init(_props, cx) {
    const p = props();
    const Other = p?.menu ? Menu : p?.naming ? Naming : p?.confirm ? Confirm : null;
    if (Other) {
      this.other = new Other();
      this.other.init(cx);
      return;
    }
    this.saved = new Map();
    this.entries = new Map();
    this.folders = new Set();
    this.pending = new Set();
    this.marks = {};
    this.changed = {};
    this.ignored = new Set();
    this.inIgnored = false;
    this.top = null;
    this.drag = null;
    this.over = null;
    this.last = null;
    this.lastAt = 0;
    this.turn = 0;
    this.refresh(cx);
    cx.timer.every(500, (cx) => this.refreshIfDue(cx));
    cx.spawn(async (cx) => {
      for (;;) if ((await nextCommand()) === "undo") this.undo(cx);
    });
  }

  refreshIfDue(cx) {
    const active = window()?.active !== false, context = this.context;
    const refocused = active && this.windowActive === false;
    this.windowActive = active;
    if (!context) return;
    if (refocused && (context.dirtyAt || !context.watch)) context.catchUp = true;
    if (!active || this.loading) return;
    const now = Date.now();
    if (context.catchUp || (context.dirtyAt && now >= context.watchAt) || now >= context.pollAt) this.refresh(cx);
  }

  watchRoot(root, context, cx) {
    if (context.on || context.watch?.root === root) return;
    context.watch?.pending?.cancel();
    const watch = { root };
    context.watch = watch;
    cx.spawn(async (cx) => {
      try {
        while (this.context === context && context.watch === watch) {
          watch.pending = watchFolder(root);
          const paths = await watch.pending;
          if (paths.length && context.watch === watch && this.current(context)) {
            context.dirtyAt = Date.now() + 1;
            this.refreshIfDue(cx);
          }
        }
      } catch {
        if (context.watch === watch) context.watch = null;
      }
    });
  }

  current(context) {
    return this.context === context && key() === context.key;
  }

  async loadFolder(path, context) {
    const { on, cwd: root } = context;
    const entries = await directory(path ? `${root}/${path}` : root, on);
    if (!this.current(context) || (path && !this.folders.has(path))) return;
    const used = [...this.entries.entries()].filter(([p]) => p !== path).reduce((n, [, e]) => n + e.length, 0);
    this.entries.set(path, entries.slice(0, Math.max(0, Math.min(PER_FOLDER, TOTAL - used))).sort((a, b) => Number(b.dir) - Number(a.dir) || a.name.localeCompare(b.name)));
    if (entries.length > PER_FOLDER || used + entries.length > TOTAL) this.limited = true;
  }

  refresh(cx, force = false) {
    const { cwd, on } = location(), next = key();
    const visiting = next !== this.context?.key;
    if (visiting) {
      if (this.context) {
        this.saved.set(this.context.key, { folders: this.folders });
        this.context.watch?.pending?.cancel();
      }
      const saved = this.saved.get(next);
      this.context = { key: next, cwd, on, dirtyAt: 0 };
      this.root = cwd;
      this.on = on;
      this.entries = new Map();
      this.folders = new Set(saved?.folders);
      this.pending = new Set();
      this.marks = {};
      this.changed = {};
      this.error = null;
      this.limited = false;
      this.ignored = new Set();
      this.inIgnored = false;
      this.top = null;
      this.drag = null;
      this.over = null;
      this.last = null;
      this.loading = false;
      this.again = false;
    }
    const context = this.context;
    const now = Date.now();
    if (!cwd) {
      context.catchUp = false;
      context.dirtyAt = 0;
      context.pollAt = now + 10000;
      return;
    }
    if (this.loading) { this.again = this.again === "force" || force ? "force" : true; return; }
    if (force || (context.catchUp && !context.dirtyAt)) context.dirtyAt = now + 1;
    const request = {
      after: visiting ? now + 1 : context.dirtyAt || (context.lastStatus ?? -1) + 1,
      visiting,
      urgent: force || visiting || context.catchUp,
      allowInactive: force || visiting,
    };
    context.catchUp = false;
    context.pollAt = context.watchAt = now + 10000;
    this.loading = true;
    this.limited = false;
    cx.spawn(async (cx) => {
      try {
        this.watchRoot(cwd, context, cx);
        const dirtyAtListing = context.dirtyAt;
        for (const path of ["", ...this.folders]) {
          if (!this.current(context)) return;
          if (path && !this.folders.has(path)) continue;
          await this.loadFolder(path, context);
        }
        const top = await exec("git", ["rev-parse", "--show-toplevel"], { cwd, on }).catch(() => null);
        if (!this.current(context)) return;
        const marks = {}, changed = {}, ignored = new Set();
        const root = top?.code === 0 ? top.stdout.trim() : null;
        let covered = dirtyAtListing;
        if (root) {
          const scan = await repoStatus(root, on, request, cx, () => this.context === context);
          if (!scan || !this.current(context)) return;
          const { status, started, pollAt, watchAt } = scan;
          context.lastStatus = started;
          context.pollAt = pollAt;
          context.watchAt = watchAt;
          covered = Math.min(dirtyAtListing, started);
          if (request.urgent && request.after > started) context.catchUp = true;
          let marked = 0;
          if (status?.code === 0) for (const entry of status.stdout.split("\0").filter(Boolean)) {
            const xy = entry.slice(0, 2), path = `${root}/${entry.slice(3)}`;
            if (xy === "!!") { if (ignored.size < TOTAL) ignored.add(path.replace(/\/$/, "")); }
            else if (marked++ < TOTAL) marks[path] = xy === "??" || xy.includes("A") ? "A" : xy.includes("U") ? "U" : xy.includes("D") ? "D" : "M";
          }
          for (const [path, mark] of Object.entries(marks)) {
            for (let dir = parent(path); dir.length > root.length; dir = parent(dir)) changed[dir] = mix(changed[dir], mark);
          }
        } else {
          context.watchAt = Date.now();
        }
        if (!this.current(context)) return;
        if (context.dirtyAt <= covered) context.dirtyAt = 0;
        this.marks = marks;
        this.changed = changed;
        this.ignored = ignored;
        this.top = root;
        this.error = null;
        this.inIgnored = [...ignored].some((path) => within(cwd, path));
      } catch (e) { if (this.current(context)) this.error = String(e); }
      finally {
        if (this.context === context) {
          this.loading = false;
          if (this.again) { const forced = this.again === "force"; this.again = false; this.refresh(cx, forced); }
        }
        cx.notify();
      }
    });
  }

  menu(entry) {
    if (!this.root) return;
    const project = this.top ?? this.root;
    const m = { root: this.root, on: this.on, path: entry?.path ?? null, dir: Boolean(entry?.dir), project, repo: this.top };
    if (any(m)) openOverlay({ mod: MOD, kind: "popup", width: 236, height: 620, props: { menu: m } });
  }

  act(r, cx) {
    if (r.op === "add" || r.op === "paste" || r.op === "pick") return this.bring(r, cx);
    const quiet = r.op === "open" || r.op === "clip";
    const before = this.last, turn = quiet ? this.turn : ++this.turn;
    if (!quiet) this.last = null;
    cx.spawn(async (cx) => {
      const done = await ops.perform(r);
      if (done.error) {
        notify({ title: done.title ?? failed(r), body: done.error, level: "error" });
        if (!quiet && !r.undo && turn === this.turn) this.last = before;
      } else if (r.op === "clip") notify({ title: `Copied “${base(r.from)}”`, body: "Paste it in Finder, or in a folder here" });
      else if (!quiet) {
        if (r.root === this.root && (r.on ?? null) === (this.on ?? null)) {
          if (r.op === "move") this.moved(r.from, r.to);
          else if (r.op === "trash") this.gone(r.from);
          else if (r.op === "make") this.made(r.to, Boolean(r.dir));
        }
        if (r.op === "move") setShared(`${EDITOR}.moved`, { from: `${r.root}/${r.from}`, to: `${r.root}/${r.to}`, on: r.on ?? null, at: Date.now() });
        if (turn === this.turn) { this.last = reverse(r, done); this.lastAt = Date.now(); }
        if (r.op === "make" && !r.dir && r.root === this.root && (r.on ?? null) === (this.on ?? null)) this.open(r.to);
        const where = parent(r.to ?? "") || base(this.root), name = base(r.to ?? "");
        if (r.dropped) notify({ title: `Moved “${name}”`, body: [`to ${where}`, undoKey() && `${undoKey()} to undo`].filter(Boolean).join(" · ") });
        else if (r.op === "restore") notify({ title: `Put “${name}” back`, body: `in ${where}` });
        else if (r.undo && parent(r.from) === parent(r.to)) notify({ title: `Renamed “${base(r.from)}” back`, body: `to “${name}”` });
        else if (r.undo) notify({ title: `Moved “${name}” back`, body: `to ${where}` });
      }
      if (!quiet) this.refresh(cx, true);
      cx.notify();
    });
  }

  bring(r, cx) {
    cx.spawn(async (cx) => {
      let sources = r.sources ?? [];
      if (r.op === "paste") {
        const got = await ops.clipboardFiles();
        if (got.error) return notify({ title: "Couldn't paste", body: got.error, level: "error" });
        if (!got.paths.length) return notify({ title: "Nothing to paste", body: "The clipboard holds no files: copy some in Finder first" });
        sources = got.paths;
      }
      if (r.op === "pick") {
        await cx.sleep(0);
        let got;
        try { got = await pickFiles({ prompt: "Add", multiple: true }); }
        catch (e) { return notify({ title: "Couldn't add files", body: String(e?.message ?? e), level: "error" }); }
        if (!got?.length) return;
        sources = got;
      }
      const made = [], missed = [];
      const before = this.last, turn = ++this.turn;
      this.last = null;
      for (const source of sources) {
        const done = await ops.perform({ op: "add", root: r.root, on: r.on, to: r.to, source });
        if (done.error) missed.push({ name: base(source), error: done.error });
        else made.push(done.name);
      }
      if (made.length) {
        if (r.to && r.root === this.root && (r.on ?? null) === (this.on ?? null)) this.folders.add(r.to);
        notify({ title: made.length === 1 ? `Copied “${made[0]}”` : `Copied ${made.length} items`, body: `to ${r.to || base(r.root)}` });
      } else if (turn === this.turn) this.last = before;
      if (missed.length) notify({ title: missed.length === 1 ? `Couldn't copy “${missed[0].name}”` : `Couldn't copy ${missed.length} items`, body: missed[0].error, level: "error" });
      this.refresh(cx, true);
      cx.notify();
    });
  }

  dropped(paths, to, cx) {
    this.drag = null;
    this.over = null;
    this.act({ op: "add", root: this.root, on: this.on, to, sources: paths }, cx);
  }

  undo(cx) {
    const r = this.last;
    this.last = null;
    if (r && Date.now() - this.lastAt < UNDO_FOR) this.act(r, cx);
  }

  still(cx) {
    if (!this.drag && !this.over) return;
    this.drag = null;
    this.over = null;
    cx.notify();
  }

  moved(from, to) {
    const swap = (path) => path === from ? to : path.startsWith(`${from}/`) ? to + path.slice(from.length) : path;
    const entry = this.take(from);
    this.folders = new Set([...this.folders].map(swap));
    this.entries = new Map([...this.entries].map(([path, list]) => [swap(path), list]));
    const list = this.entries.get(parent(to));
    if (entry && list) {
      list.push({ ...entry, name: base(to) });
      list.sort((a, b) => Number(b.dir) - Number(a.dir) || a.name.localeCompare(b.name));
    }
  }

  made(path, dir) {
    const into = parent(path), list = this.entries.get(into);
    if (into) this.folders.add(into);
    if (list && !list.some((e) => e.name === base(path))) {
      list.push({ name: base(path), dir });
      list.sort((a, b) => Number(b.dir) - Number(a.dir) || a.name.localeCompare(b.name));
    }
  }

  gone(path) {
    this.take(path);
    for (const folder of [...this.folders]) if (within(folder, path)) { this.folders.delete(folder); this.entries.delete(folder); }
  }

  take(path) {
    const list = this.entries.get(parent(path)), at = list?.findIndex((e) => e.name === base(path)) ?? -1;
    return at < 0 ? null : list.splice(at, 1)[0];
  }

  aim(dir, cx) {
    const d = this.drag;
    const next = d && dir !== null && dir !== parent(d.path) && !(d.dir && within(dir, d.path)) ? dir : null;
    if (next === (this.over?.dir ?? null)) return;
    this.over = next === null ? null : { dir: next };
    cx.notify();
  }

  release(cx, click) {
    const d = this.drag, o = this.over;
    this.drag = null;
    this.over = null;
    if (d && o) {
      const to = join(o.dir, d.name);
      this.act({ op: "move", root: this.root, on: this.on, from: d.path, to, dropped: true }, cx);
    } else if (d && click) click(d);
    cx.notify();
  }

  toggle(path, cx) {
    if (this.folders.has(path)) {
      for (const folder of [...this.folders]) if (folder === path || folder.startsWith(`${path}/`)) {
        this.folders.delete(folder);
        this.entries.delete(folder);
      }
    } else {
      this.folders.add(path);
      if (!this.entries.has(path) && !this.pending.has(path)) {
        const context = this.context;
        this.pending.add(path);
        cx.spawn(async (cx) => {
          try { await this.loadFolder(path, context); }
          catch (e) { if (this.current(context)) this.error = String(e); }
          finally { if (this.context === context) this.pending.delete(path); cx.notify(); }
        });
      }
    }
    cx.notify();
  }

  open(path) {
    const f = focused(), tab = f?.tab;
    if (!tab || !this.root) return;
    setShared("ranch-tabs.open", { tab, path: `${this.root}/${path}`, on: this.on ?? null, at: Date.now(), select: null });
    run("ranch-tabs.open-file");
  }

  shown() {
    const tab = focused()?.tab, s = tab ? shared(`${EDITOR}.shown`)?.[tab] : null;
    if (!this.root || typeof s?.path !== "string" || (s.on ?? null) !== (this.on ?? null) || !s.path.startsWith(`${this.root}/`)) return null;
    if (!panes().some((p) => p.tab === tab && p.mod === EDITOR)) return null;
    const path = s.path.slice(this.root.length + 1);
    for (let at = path.indexOf("/"); at >= 0; at = path.indexOf("/", at + 1)) {
      if (!this.folders.has(path.slice(0, at))) return path.slice(0, at);
    }
    return path;
  }

  rows(prefix, depth, out, t, s) {
    if (out.length >= TOTAL || depth > 40) return out;
    const d = this.drag, aim = this.over?.dir ?? null;
    for (const entry of this.entries.get(prefix) ?? []) {
      if (out.length >= TOTAL) break;
      const path = prefix ? `${prefix}/${entry.name}` : entry.name, open = this.folders.has(path);
      const mark = entry.dir ? this.changed[`${this.root}/${path}`] ?? this.marks[`${this.root}/${path}`] : this.marks[`${this.root}/${path}`];
      const ignored = s.ignored || this.ignored.has(`${this.root}/${path}`);
      const icon = entry.dir ? folderIcon(entry.name, s.parent, open, s.dark) : fileIcon(entry.name, s.parent, s.dark);
      const into = entry.dir ? path : prefix;
      const target = aim !== null && aim !== "" && within(path, aim);
      out.push(h_flex().id(`file-${path}`).h(28).flex_none().pl(8 + depth * 18).pr(8).gap(7).items_center().rounded(7).cursor_pointer()
        .when(target, (el) => el.bg(path === aim ? t.selected : t.hover))
        .when(!target && path === s.shown, (el) => el.bg(t.selected))
        .when(!target && path !== s.shown, (el) => el.hover((st) => st.bg(t.hover)))
        .when(Boolean(d?.moving) && !d.out && d.path === path, (el) => el.opacity(0.5))
        .drag_paths([`${this.root}/${path}`], { on: this.on ?? null })
        .on_mouse_down("left", (e, cx) => { this.drag = { path, name: entry.name, dir: entry.dir, x: e.position.x, y: e.position.y }; this.over = null; cx.notify(); })
        .on_mouse_move((e, cx) => { if (this.drag) { this.stir(e, cx); this.aim(into, cx); } })
        .on_mouse_up("left", (_e, cx) => { this.aim(into, cx); this.release(cx, (d) => { if (d.path === path) entry.dir ? this.toggle(path, cx) : this.open(path); }); })
        .on_mouse_down("right", () => this.menu({ path, dir: entry.dir }))
        .on_drop((e, cx) => this.dropped(e.paths, into, cx))
        .child(entry.dir ? svg(`mods/${MOD}/chevron-${open ? "down" : "right"}.svg`).size(12).flex_none().text_color(t.dim) : div().w(12).flex_none())
        .child(image(icon).size(16).flex_none().when(ignored, (el) => el.opacity(0.45)))
        .child(div().flex_1().min_w(0).truncate().text_color(ignored ? t.dim : t.foreground).child(entry.name))
        .when(Boolean(mark), (el) => el.child(entry.dir ? div().size(7).mx(1).flex_none().rounded(4).bg(markColor(t, mark)) : div().text_size(11).text_color(markColor(t, mark)).child(mark))));
      if (entry.dir && open) this.rows(path, depth + 1, out, t, { ...s, parent: entry.name, ignored });
    }
    return out;
  }

  tail() {
    return div().id("files-tail").flex_1().min_h(24)
      .on_mouse_down("left", () => { this.drag = null; this.over = null; })
      .on_mouse_move((e, cx) => { if (this.drag) { this.stir(e, cx); this.aim("", cx); } })
      .on_mouse_up("left", (_e, cx) => { this.aim("", cx); this.release(cx); })
      .on_drop((e, cx) => this.dropped(e.paths, "", cx))
      .on_mouse_down("right", () => this.menu());
  }

  follow(e, cx) {
    const d = this.drag;
    if (!d) return;
    if (e.pressed_button !== "left") return this.still(cx);
    this.stir(e, cx);
    const l = e.local_position, b = e.bounds;
    const out = l.x < 0 || l.y < 0 || l.x >= b.width || l.y >= b.height;
    if (out || l.y < HEAD * (Number(settings()?.zoom) || 1)) this.aim(null, cx);
    if (out !== Boolean(d.out)) { d.out = out; cx.notify(); }
  }

  ended(cx) {
    const d = this.drag;
    if (d) cx.timer.after(0, (cx) => { if (this.drag === d) this.still(cx); });
  }

  stir(e, cx) {
    const d = this.drag;
    if (!d.moving && Math.hypot(e.position.x - d.x, e.position.y - d.y) > DRAG_FROM) { d.moving = true; cx.notify(); }
  }

  render(cx) {
    if (this.other) return this.other.render(cx);
    if (key() !== this.context?.key) this.refresh(cx);
    else this.refreshIfDue(cx);
    if (ops.waiting()) cx.spawn(async (cx) => { const r = ops.take(); if (r) this.act(r, cx); });
    const t = theme();
    const list = this.rows("", 0, [], t, { dark: settings().dark !== false, parent: this.root?.split("/").pop(), ignored: this.inIgnored, shown: this.shown() });
    return v_flex().id("files").size_full().min_h(0).rounded(10).overflow_hidden().bg(t.background).border_1().border_color(t.border).text_color(t.foreground).text_size(13)
      .when(Boolean(this.drag), (el) => el.on_window_mouse_move((e, cx) => this.follow(e, cx)).on_window_mouse_up("left", (_e, cx) => this.ended(cx)))
      .on_mouse_down("left", (e, cx) => { const d = this.drag; if (d && (d.x !== e.position.x || d.y !== e.position.y)) this.still(cx); })
      .on_mouse_down_out((_e, cx) => this.still(cx))
      .child(h_flex().id("files-head").h(42).flex_none().px(14).gap(8).items_center().border_b(1).border_color(t.border)
        .on_mouse_down("right", () => this.menu())
        .child(div().font_semibold().child("Files"))
        .child(div().flex_1().min_w(0).truncate().text_right().text_size(12).text_color(t.dim).child(this.root?.split(/[\\/]/).pop() ?? ""))
        .child(h_flex().id("files-search").size(24).flex_none().items_center().justify_center().rounded(6).cursor_pointer()
          .hover((st) => st.bg(t.hover))
          .tooltip(keyOf(`${SEARCH}.open`) ? `Search in the project (${keyOf(`${SEARCH}.open`)})` : "Search in the project")
          .on_click(() => run(`${SEARCH}.open`))
          .child(svg("mods/workspace-chrome/search.svg").size(15).flex_none().text_color(t.muted))))
      .child(v_flex().id("files-tree").flex_1().min_h(0).overflow_y_scrollbar().p(5).border_1().border_color(this.over?.dir === "" ? t.accent : CLEAR).rounded_b(10)
        .on_mouse_up("left", (_e, cx) => this.still(cx))
        .on_drop((e, cx) => this.dropped(e.paths, "", cx))
        .children(list)
        .when(Boolean(this.error) || !this.entries.get("")?.length, (el) => el.child(div().p(8).text_size(12).text_color(t.dim).child(this.error || (this.loading ? "Loading files…" : this.root ? "No files" : "No folder"))))
        .when(this.limited, (el) => el.child(div().p(8).text_size(11).text_color(t.dim).child("File list limited to 500 entries per folder and 5,000 total")))
        .child(this.tail()));
  }
}