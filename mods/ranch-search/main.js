// Project search and replace, in the ranch side panel. Spec: docs/search.md.
// Three kinds of copy: the panel ({ back }), a keys-only listener ({ keys, show }), and the result menu ({ menu }).
import { View, div, svg } from "gpui-kit";
import { v_flex, h_flex, InputState, Input, ScrollHandle } from "gpui-base";
import { spaces, panes, focused, exec, theme, settings, props, openOverlay, notify, nextCommand, run, shared, setShared, home, checking } from "herdr";
import Menu from "./menu.js";
import * as search from "./search.js";
import * as ops from "./ops.js";
import * as external from "./external-apps.js";
import * as fieldKeys from "./fieldkeys.js";

const MOD = "ranch-search", EDITOR = "ranch-editor", ASK = `${MOD}.ask`, PANELS = "workspace.panels";
const FRESH = 10000, TYPE_AFTER = 150, PAGE = 100, HISTORY = 30, UNDO_MOST = 24000000, REFOCUS = 300;
const ICON = {
  right: "mods/workspace-chrome/chevron-right.svg", down: "mods/workspace-chrome/chevron-down.svg",
  x: "mods/workspace-chrome/x.svg", files: "mods/workspace-chrome/files.svg",
  replace: `mods/${MOD}/replace.svg`, all: `mods/${MOD}/replace-all.svg`, collapse: `mods/${MOD}/collapse.svg`,
  expand: `mods/${MOD}/expand.svg`, refresh: `mods/${MOD}/refresh.svg`, more: `mods/${MOD}/more.svg`,
};
const FIELDS = ["query", "to", "include", "exclude"];

const num = (n) => String(n).replace(/\B(?=(\d{3})+$)/g, ",");
const count = (n, one, many) => `${num(n)} ${n === 1 ? one : many}`;
const clip = (s, most = 60) => (s.length > most ? `${s.slice(0, most)}…` : s);
const tint = (color, alpha) => (/^#[0-9a-f]{6}$/i.test(color ?? "") ? color + alpha : color);
const fileKey = (path) => `\n${path}`; // match ids start with the path, so these never collide
const replaceable = (m) => typeof m.to === "string";

// The focused pane's folder and machine: the editor's file's folder, a terminal's cwd, else the space folder.
function location() {
  const f = focused(), space = spaces().find((s) => s.active);
  const pane = f?.pane ? panes().find((p) => p.pane === f.pane) : null;
  const shown = pane?.mod === EDITOR ? shared(`${EDITOR}.shown`)?.[f.tab] : null;
  if (shown?.path) return { cwd: ops.parent(shown.path) || "/", on: shown.on ?? null };
  // A layout terminal block is no pane: its machine is in its address.
  const on = f?.pane === null ? (f.terminal?.includes("/") ? f.terminal.split("/")[0] : null) : space?.machine ?? null;
  return { cwd: (pane?.mod ? null : pane?.cwd) || f?.cwd || space?.folder || null, on };
}

// The repository around `cwd`, spelled the way `cwd` is (git resolves symlinks), else `cwd` itself.
async function project(cwd, on) {
  const done = await exec("git", ["rev-parse", "--show-toplevel", "--show-prefix"], { cwd, on, timeout: 10000 }).catch(() => null);
  if (done?.code !== 0) return { root: cwd, repo: false };
  const [real, prefix = ""] = done.stdout.split("\n"), under = prefix.replace(/\/+$/, "");
  return { root: !under ? cwd : cwd.endsWith(`/${under}`) ? cwd.slice(0, -under.length - 1) : real, repo: true };
}

export default class Search extends View {
  init(_props, cx) {
    const p = props() ?? {};
    fieldKeys.bind(MOD, cx);
    if (p.menu) {
      this.popup = new Menu();
      this.popup.init(cx);
      return;
    }
    if (p.keys) return this.listen(p.show, cx);
    this.back = p.back ?? null;
    this.handle = cx.focus_handle(); // the results list
    this.scroll = ScrollHandle.new();
    let kept = {};
    try { kept = JSON.parse(localStorage.getItem("state") ?? "{}") ?? {}; } catch {}
    this.opt = Object.fromEntries(["cs", "word", "regex", "ignored", "replacing", "details"].map((k) => [k, Boolean(kept[k])]));
    this.history = Array.isArray(kept.history) ? kept.history.filter((q) => typeof q === "string" && q).slice(0, HISTORY) : [];
    this.recalled = -1; // index into history shown in the field, -1: what was typed (`draft`)
    this.draft = "";
    const placeholder = { query: "Search", to: "Replace", include: "files to include: src, *.ts, ./docs", exclude: "files to exclude" };
    this.fields = {};
    this.field = null; // the field with the keyboard
    for (const name of FIELDS) {
      const input = (this.fields[name] = InputState.new({ placeholder: placeholder[name], value: typeof kept[name] === "string" ? kept[name] : "" }));
      input.on("change", (_e, cx) => this.edited(name, cx));
      input.on("submit", (_e, cx) => { this.remember(); this.go(cx); });
      input.on("focus", (_e, cx) => { this.field = name; cx.notify(); });
      input.on("blur", (_e, cx) => { if (this.field === name) this.field = null; cx.notify(); });
    }
    this.ctx = null; // { key, root, on, name, repo, auto }
    this.where = null; this.placing = 0; this.placed = false;
    this.result = null; this.error = null; // result: parse() + { want, o, root, on, repo }; error: { text, pattern }
    this.running = null; this.again = false; this.turn = 0;
    this.folded = new Set(); this.limit = PAGE; this.cursor = null; this.hot = null;
    this.busy = null; this.undo = null; this.confirming = null;
    this.seen = 0; this.pending = null;
    cx.spawn(async (cx) => { for (;;) { this.command(await nextCommand(), cx); cx.notify(); } });
  }

  async close() {
    if (!this.fields) return;
    this.keep();
    if (this.running && !this.running.stopped) await ops.stop(this.running.id, this.running.on);
  }

  // The keys-only copy: always shown, so `open` reaches it while the panel is hidden. It shows the panel
  // and leaves an ask so the panel takes the keyboard. Listed in `workspace.panels`, the tab bar
  // remembers Search per space.
  listen(show, cx) {
    this.keysOnly = true;
    const listed = shared(PANELS);
    if (!checking() && show?.child && Array.isArray(listed) && !listed.includes(show.child)) setShared(PANELS, [...listed, show.child]);
    cx.spawn(async () => {
      for (;;) {
        if ((await nextCommand()) !== "open") continue;
        if (show?.stack && show.child) run("layout.select", { stack: show.stack, child: show.child });
        if (show?.panel) run("layout.show", { id: show.panel });
        if (Date.now() - (shared(ASK)?.at ?? 0) > FRESH) setShared(ASK, { at: Date.now() });
      }
    });
  }

  // A task that starts after the current draw (a draw can't notify).
  after(cx, body) {
    cx.spawn(async (cx) => { await null; await body(cx); cx.notify(); });
  }

  keep() {
    const values = Object.fromEntries(FIELDS.map((n) => [n, this.fields[n].value()]));
    try { localStorage.setItem("state", JSON.stringify({ ...this.opt, ...values, history: this.history })); } catch {}
  }

  // From render: follow the focused pane into its project.
  place(cx) {
    const at = location(), where = JSON.stringify(at);
    if (where === this.where || checking()) return;
    this.where = where;
    const turn = ++this.placing;
    this.after(cx, async (cx) => {
      const p = at.cwd ? await project(at.cwd, at.on) : null;
      if (turn !== this.placing) return;
      this.placed = true;
      const key = p ? `${at.on ?? ""}\n${p.root}` : null;
      if (key === (this.ctx?.key ?? null)) return this.answer(cx);
      // Outside a repository (or in the home folder) nothing says where the project ends: search on Enter.
      this.ctx = p && { key, root: p.root, on: at.on, name: p.root.split("/").pop() || p.root, repo: p.repo, auto: p.repo && !(!at.on && p.root === home()) };
      this.result = null; this.error = null; this.cursor = null;
      if (!this.answer(cx) && this.ctx?.auto) this.go(cx);
    });
  }

  // From render: an ask from another mod (or the keys copy), taken once.
  asked(cx) {
    const a = shared(ASK);
    if (!a || a.at === this.seen) return;
    this.seen = a.at;
    this.after(cx, (cx) => {
      if (shared(ASK)?.at === a.at) setShared(ASK, null);
      if (Date.now() - a.at > FRESH) return;
      this.pending = a;
      this.answer(cx);
    });
  }

  // Does the waiting ask once the project is known. True when it started a search.
  answer(cx) {
    const a = this.pending, c = this.ctx;
    if (!a || !this.placed) return false;
    this.pending = null;
    let any = false;
    if (typeof a.query === "string" && a.query) { this.fields.query.set_value(a.query); any = true; }
    if (typeof a.folder === "string" && c && (a.on ?? null) === c.on) {
      const under = a.folder === c.root ? "" : a.folder.startsWith(`${c.root}/`) ? a.folder.slice(c.root.length + 1) : null;
      if (under !== null) { this.fields.include.set_value(under && `./${search.literal(under)}`); this.opt.details = true; any = true; }
    }
    this.focusQuery(cx);
    if (any) this.go(cx);
    return any;
  }

  focusQuery(cx) {
    const q = this.fields.query;
    q.set_selected_range({ start: 0, end: q.value().length });
    q.focus();
    // The panel may not be drawn yet.
    cx.timer.after(REFOCUS, () => { if (!this.field && !this.handle.is_focused()) q.focus(); });
  }

  options() {
    const o = this.opt, v = (n) => this.fields[n].value();
    return {
      query: v("query"), cs: o.cs, word: o.word, regex: o.regex, ignored: o.details && o.ignored,
      include: o.details ? v("include") : "", exclude: o.details ? v("exclude") : "",
      replacing: o.replacing, to: o.replacing ? v("to") : "",
    };
  }

  want() { return this.ctx ? JSON.stringify([this.ctx.key, this.options()]) : null; }
  // The list is what the fields ask for now: only then can it be replaced from.
  fresh() { return Boolean(this.result) && !this.running && this.result.want === this.want(); }
  canReplace() { return this.fresh() && this.result.o.replacing && !this.busy; }

  edited(name, cx) {
    if (name === "query" && this.fields.query.value() !== this.history[this.recalled]) this.recalled = -1;
    if (this.ctx?.auto) {
      const turn = ++this.turn;
      cx.timer.after(TYPE_AFTER, (cx) => { if (turn === this.turn) this.go(cx); });
    }
    cx.notify();
  }

  // One search at a time. Asked again meanwhile: a different search stops the running one, and
  // whatever the fields say is searched once it ends.
  go(cx) {
    this.turn++;
    const c = this.ctx, o = this.options();
    if (!c || !o.query) {
      this.result = null; this.error = null;
      this.halt(cx);
      return cx.notify();
    }
    const want = this.want();
    if (this.running) {
      if (this.running.want !== want) this.halt(cx);
      this.again = true;
      return;
    }
    const job = (this.running = { want, id: ops.token(), on: c.on, stopped: false });
    this.keep();
    cx.notify();
    cx.spawn(async (cx) => {
      const found = await ops.find(c.root, c.on, o, job.id, () => job.stopped).catch((e) => ({ error: String(e?.message ?? e) }));
      this.running = null;
      if (!job.stopped) this.take(found, { want, o, root: c.root, on: c.on, repo: c.repo });
      if (this.again) { this.again = false; if (!this.fresh()) this.go(cx); }
      cx.notify();
    });
  }

  halt(cx) {
    const job = this.running;
    if (!job || job.stopped) return;
    job.stopped = true;
    cx.spawn(async () => { await null; await ops.stop(job.id, job.on); });
  }

  take(found, of) {
    if (found.error) {
      this.result = null;
      this.error = { text: found.error, pattern: Boolean(found.pattern) };
      return;
    }
    this.error = null;
    this.result = { ...found, ...of };
    const paths = new Set(found.files.map((f) => f.path));
    this.folded = new Set([...this.folded].filter((p) => paths.has(p)));
    this.limit = PAGE; this.hot = null;
    if (!this.rows().some((r) => r.key === this.cursor)) this.cursor = null;
  }

  remember() {
    const q = this.fields.query.value();
    if (!q) return;
    this.history = [q, ...this.history.filter((h) => h !== q)].slice(0, HISTORY);
    this.recalled = -1;
    this.keep();
  }

  // An older query (by 1) or a newer one (-1); past the newest, what was typed.
  recall(by, cx) {
    if (!this.history.length) return;
    if (this.recalled < 0) this.draft = this.fields.query.value();
    const at = Math.max(-1, Math.min(this.history.length - 1, this.recalled + by));
    if (at === this.recalled) return;
    this.recalled = at;
    const q = at < 0 ? this.draft : this.history[at];
    this.fields.query.set_value(q);
    this.fields.query.set_selected_range({ start: q.length, end: q.length });
    this.edited("query", cx);
  }

  // Every row: a file ({ key, f, m: null }), then its matches unless folded.
  rows() {
    const out = [];
    for (const f of this.result?.files ?? []) {
      out.push({ key: fileKey(f.path), f, m: null });
      if (!this.folded.has(f.path)) for (const m of f.matches) out.push({ key: m.id, f, m });
    }
    return out;
  }

  // Moves the cursor to `key` and scrolls to it, drawing more rows if needed.
  reveal(key) {
    this.cursor = key;
    const at = this.rows().findIndex((r) => r.key === key);
    if (at < 0) return;
    if (at >= this.limit) this.limit = (Math.floor(at / PAGE) + 1) * PAGE;
    this.scroll.scroll_to_item(at);
  }

  fold(f, folded) {
    if (folded) this.folded.add(f.path); else this.folded.delete(f.path);
  }

  open(f, m) {
    const r = this.result;
    if (!r) return;
    this.cursor = m.id;
    this.remember();
    setShared("ranch-tabs.open", { tab: focused()?.tab ?? null, path: `${r.root}/${f.path}`, on: r.on ?? null, at: Date.now(), select: { line: m.line, start: m.start, end: m.end } });
    run("ranch-tabs.open-file");
  }

  // F4 / Shift+F4: the next (1) or previous (-1) match from the cursor, wrapping, opened in the editor.
  step(by) {
    const all = (this.result?.files ?? []).flatMap((f) => f.matches.map((m) => ({ f, m })));
    if (!all.length) return;
    let at = all.findIndex((o) => o.m.id === this.cursor);
    if (at >= 0) at = (at + by + all.length) % all.length;
    else {
      // From a file row: its first match, or the last one before it.
      const first = all.findIndex((o) => fileKey(o.f.path) === this.cursor);
      at = first < 0 ? (by > 0 ? 0 : all.length - 1) : by > 0 ? first : (first - 1 + all.length) % all.length;
    }
    const { f, m } = all[at];
    this.fold(f, false);
    this.open(f, m);
    this.reveal(m.id);
  }

  // Out of the list until the next search. The cursor stays where the row was.
  dismiss(f, m) {
    const r = this.result;
    if (!r) return;
    const at = this.rows().findIndex((row) => row.key === (m ? m.id : fileKey(f.path)));
    const gone = m ? 1 : f.matches.length;
    if (m) f.matches = f.matches.filter((o) => o !== m);
    if (!m || !f.matches.length) { r.files = r.files.filter((o) => o !== f); this.folded.delete(f.path); }
    r.count -= gone;
    this.hot = null;
    const left = this.rows();
    if (this.cursor && !left.some((row) => row.key === this.cursor)) this.cursor = left[Math.min(Math.max(0, at), left.length - 1)]?.key ?? null;
  }

  // What a replace writes: [{ path, edits }] for one match, one file's listed matches, or all of them.
  plan(path, id) {
    return (this.result?.files ?? []).filter((f) => !path || f.path === path)
      .map((f) => ({ path: f.path, edits: f.matches.filter((m) => (!id || m.id === id) && replaceable(m)) }))
      .filter((p) => p.edits.length);
  }

  replace(path, id, cx) {
    if (!this.canReplace()) return;
    const r = this.result, plan = this.plan(path, id);
    if (!plan.length) return notify({ title: "Nothing to replace", body: "What these matches become is not known here" });
    this.undo = null; // nothing to take back while it runs, not even the replace before
    this.busy = "Replacing…";
    this.remember();
    cx.notify();
    cx.spawn(async (cx) => {
      const done = await ops.replace(r.root, r.on, plan, (n) => { if (plan.length > 1) { this.busy = `Replacing… ${num(n)} of ${num(plan.length)}`; cx.notify(); } });
      this.busy = null;
      const n = done.changed.reduce((sum, f) => sum + f.count, 0);
      if (n) {
        const size = done.changed.reduce((sum, f) => sum + f.before.length + f.after.length, 0);
        this.undo = size <= UNDO_MOST ? { on: r.on ?? null, files: done.changed, count: n } : null;
        const where = done.changed.length === 1 ? `“${ops.base(done.changed[0].path)}”` : count(done.changed.length, "file", "files");
        notify({ title: `Replaced ${count(n, "match", "matches")}`, body: `in ${where}${this.undo ? "" : " · too much text to undo from here"}` });
      } else if (!done.missed.length) notify({ title: "Nothing was replaced", body: "The replacement is the same text" });
      this.report(done.missed, "left as it was", "left as they were");
      this.go(cx);
    });
  }

  report(missed, one, many) {
    if (!missed.length) return;
    const [first] = missed, name = `“${ops.base(first.path)}”`;
    notify({
      title: missed.length === 1 ? `${name} was ${one}` : `${count(missed.length, "file", "files")} were ${many}`,
      body: missed.length === 1 ? `It ${first.why}` : `${name} ${first.why}, and ${count(missed.length - 1, "other", "others")}`,
      level: "warning",
    });
  }

  // Replace All asks first, in Herdr's confirm dialog, which runs `ranch-search.replace-all`.
  askAll() {
    if (!this.canReplace()) return;
    const r = this.result, plan = this.plan(), n = plan.reduce((sum, f) => sum + f.edits.length, 0);
    if (!n) return notify({ title: "Nothing to replace", body: "What these matches become is not known here" });
    this.confirming = r.want;
    const becomes = r.o.to ? `“${clip(r.o.query)}” becomes “${clip(r.o.to)}”.` : `“${clip(r.o.query)}” is deleted.`;
    openOverlay({ mod: "confirm", kind: "dialog", width: 440, height: 196, props: {
      title: `Replace ${count(n, "match", "matches")} in ${count(plan.length, "file", "files")}?`,
      detail: `${becomes} The files are written at once.${r.capped ? " Only the matches listed are replaced: there are more." : ""} Undo is in this panel until the next replace.`,
      command: { name: `${MOD}.replace-all` },
    } });
  }

  unreplace(cx) {
    const u = this.undo;
    if (!u || this.busy) return;
    this.undo = null;
    this.busy = "Undoing…";
    cx.spawn(async (cx) => {
      const done = await ops.restore(u.on, u.files);
      this.busy = null;
      if (done.restored) notify({ title: `Put ${count(done.restored, "file", "files")} back`, body: "as before the replace" });
      this.report(done.missed, "not put back", "not put back");
      this.go(cx);
    });
  }

  menu(f, m) {
    const r = this.result;
    if (!r) return;
    this.cursor = m ? m.id : fileKey(f.path);
    const replace = this.canReplace() && this.plan(f.path, m?.id).length > 0;
    openOverlay({ mod: MOD, kind: "popup", width: 236, height: 530, props: { menu: {
      root: r.root, on: r.on ?? null, path: f.path, id: m?.id ?? null, line: m?.line ?? null, text: m?.body ?? null, replace,
    } } });
  }

  // A request the menu left (ops.js).
  act(q, cx) {
    const r = this.result;
    const f = q.root === r?.root ? r.files.find((o) => o.path === q.path) : null, m = q.id ? f?.matches.find((o) => o.id === q.id) : null;
    if (!f || (q.id && !m)) return;
    if (q.op === "dismiss") this.dismiss(f, m);
    else if (q.op === "replace") this.replace(f.path, m?.id ?? null, cx);
    else if (q.op === "app" && !r.on) cx.spawn(async () => {
      const done = await external.open(q.app, { path: `${r.root}/${f.path}`, repo: r.repo ? r.root : null, on: null, line: m?.line, column: m ? m.start + 1 : null });
      if (done.error) notify({ title: done.title, body: done.error, level: "error" });
    });
  }

  // Esc: the keyboard back to the pane (the editor's text, else the terminal).
  leave() {
    const f = focused(), pane = f?.pane ? panes().find((p) => p.pane === f.pane) : null;
    if (pane?.mod === EDITOR) run(`${EDITOR}.focus`);
    else if (this.field) this.fields[this.field].blur();
    else if (pane) run("pane.focus", { pane: pane.pane });
  }

  command(name, cx) {
    if (name === "open") this.focusQuery(cx);
    else if (name === "next") this.step(1);
    else if (name === "prev") this.step(-1);
    else if (name === "older") this.recall(1, cx);
    else if (name === "newer") this.recall(-1, cx);
    else if (name === "replace-all") {
      if (this.confirming && this.confirming === this.result?.want) this.replace(null, null, cx);
      this.confirming = null;
    } else if (name === "list") {
      const rows = this.rows();
      if (!rows.length) return;
      this.handle.focus();
      this.reveal(rows.some((r) => r.key === this.cursor) ? this.cursor : rows[0].key);
    } else if (name === "tab" || name === "back-tab") {
      const shown = FIELDS.filter((n) => n === "query" || (n === "to" ? this.opt.replacing : this.opt.details));
      const at = Math.max(0, shown.indexOf(this.field));
      this.fields[shown[(at + (name === "tab" ? 1 : -1) + shown.length) % shown.length]].focus();
    }
  }

  // Keys no binding took: Esc anywhere in the panel, the rest while the list has the keyboard.
  key(e, cx) {
    const mods = e.modifiers ?? {};
    if (e.key === "escape") { this.leave(); return cx.stop_propagation(); }
    if (!this.handle.is_focused() || mods.control || mods.alt) return;
    const rows = this.rows(), at = rows.findIndex((r) => r.key === this.cursor), row = rows[at];
    if (e.key === "down") { if (rows.length) this.reveal(rows[Math.min(rows.length - 1, at + 1)].key); }
    else if (e.key === "up") { if (at <= 0) this.fields.query.focus(); else this.reveal(rows[at - 1].key); }
    else if (!row) return;
    else if (e.key === "enter") { if (row.m) this.open(row.f, row.m); else this.fold(row.f, !this.folded.has(row.f.path)); }
    else if (e.key === "left") { if (row.m) this.reveal(fileKey(row.f.path)); else this.fold(row.f, true); }
    else if (e.key === "right") { if (!row.m) this.fold(row.f, false); }
    else if (e.key === "backspace" && mods.platform) this.dismiss(row.f, row.m);
    else return;
    cx.stop_propagation();
    cx.notify();
  }

  // A small button: an icon, or a word (`o.label`). o: { on, off, size, glyph }.
  button(t, id, icon, tip, action, o = {}) {
    return h_flex().id(id).h(o.size ?? 24).min_w(o.size ?? 24).flex_none().items_center().justify_center().rounded(6).cursor_pointer()
      .when(Boolean(o.label), (el) => el.px(6).text_size(12).text_color(o.on ? t.foreground : t.muted))
      .when(Boolean(o.on), (el) => el.bg(t.selected))
      .when(Boolean(o.off), (el) => el.opacity(0.4))
      .hover((s) => s.bg(t.hover))
      .tooltip(tip)
      .on_click((_e, cx) => { cx.stop_propagation(); if (!o.off) action(cx); cx.notify(); })
      .child(o.label ?? svg(icon).size(o.glyph ?? 14).flex_none().text_color(o.on ? t.foreground : t.muted));
  }

  // A search option: flipped, kept, searched again, keyboard back in the query.
  flip(name, cx, focus = "query") {
    this.opt[name] = !this.opt[name];
    this.keep();
    this.fields[this.opt[name] ? focus : "query"].focus();
    this.go(cx);
  }

  form(t) {
    const o = this.opt, bad = Boolean(this.error?.pattern), can = this.canReplace() && this.result.count > 0;
    const field = (name) => Input.new(this.fields[name]).h(26).flex_1().min_w(60).px(8).rounded(6).border_1()
      .border_color(name === "query" && bad ? t.blocked : this.field === name ? t.accent : t.input).bg(t.background).text_size(12.5).text_color(t.foreground);
    const toggle = (name, label, tip) => this.button(t, `ps-${name}`, null, tip, (cx) => this.flip(name, cx), { label, on: o[name] });
    return v_flex().id("ps-form").flex_none().px(8).pt(8).pb(6).gap(6)
      .child(h_flex().gap(3).items_center()
        .child(this.button(t, "ps-replacing", o.replacing ? ICON.down : ICON.right, o.replacing ? "Hide the replace row" : "Replace", (cx) => this.flip("replacing", cx, "to"), { size: 22, glyph: 12 }))
        .child(field("query"))
        .child(toggle("cs", "Aa", "Match case"))
        .child(toggle("word", "ab", "Match whole words"))
        .child(toggle("regex", ".*", "Regular expression")))
      .when(o.replacing, (el) => el.child(h_flex().gap(3).items_center().pl(25)
        .child(field("to"))
        .child(this.button(t, "ps-all", ICON.all, can ? "Replace all" : "Replace all: when the search is done", () => this.askAll(), { off: !can }))))
      .when(o.details, (el) => el.child(v_flex().gap(6).pl(25)
        .child(field("include"))
        .child(field("exclude"))
        .child(h_flex().id("ps-ignored").h(22).gap(7).items_center().cursor_pointer().text_size(12).text_color(o.ignored ? t.foreground : t.muted)
          .tooltip("Also search what git ignores: node_modules, build output")
          .on_click((_e, cx) => this.flip("ignored", cx))
          .child(h_flex().size(14).flex_none().items_center().justify_center().rounded(4).border_1().border_color(o.ignored ? t.accent : t.input).bg(o.ignored ? t.accent : t.background)
            .text_size(10).text_color(t.accent_foreground).child(o.ignored ? "✓" : ""))
          .child("Search ignored files too"))));
  }

  status(t) {
    const r = this.result, c = this.ctx, query = this.fields.query.value();
    const waiting = Boolean(this.running) || (Boolean(c?.auto) && Boolean(query) && !this.fresh() && !this.error);
    let text = "", color = t.dim;
    if (!c) text = this.placed ? "No folder to search" : "";
    else if (this.busy) text = this.busy;
    else if (this.error && !waiting) { text = this.error.pattern ? `Not a pattern: ${this.error.text}` : this.error.text; color = t.blocked; }
    else if (!query) text = `In ${c.on ? `${c.on}: ` : ""}${c.name}`;
    else if (!r) text = waiting ? "Searching…" : "Press ↩ to search";
    else {
      text = r.count ? `${count(r.count, "result", "results")} in ${count(r.files.length, "file", "files")}` : "No results";
      if (r.capped) text += " · there are more";
      if (waiting) text += " · searching…"; else if (!this.fresh()) text += " · ↩ to search again";
    }
    return h_flex().id("ps-status").h(26).flex_none().pl(12).pr(8).gap(4).items_center().border_b(1).border_color(t.border)
      .child(div().flex_1().min_w(0).truncate().text_size(11.5).text_color(color).tooltip(text).child(text))
      .when(Boolean(this.undo) && !this.busy, (el) => el.child(this.button(t, "ps-undo", null, `Put back the ${count(this.undo.count, "match", "matches")} last replaced`, (cx) => this.unreplace(cx), { label: "Undo replace" })))
      .child(this.button(t, "ps-details", ICON.more, this.opt.details ? "Hide the filters" : "Filter the files searched", (cx) => this.flip("details", cx, "include"), { on: this.opt.details, size: 22 }));
  }

  // The hover buttons of a row.
  tools(t, f, m, can) {
    const id = m ? m.id : fileKey(f.path), small = { size: 20, glyph: 12 };
    return h_flex().flex_none().gap(1).items_center()
      .when(can, (el) => el.child(this.button(t, `ps-r-${id}`, ICON.replace, m ? "Replace" : "Replace in this file", (cx) => this.replace(f.path, m?.id ?? null, cx), small)))
      .child(this.button(t, `ps-x-${id}`, ICON.x, "Dismiss", () => this.dismiss(f, m), small));
  }

  row(t, { f, m, key }, s) {
    const hot = this.hot === key, on = this.cursor === key;
    const base = (el) => el.flex_none().items_center().cursor_pointer()
      .when(on, (el) => el.bg(t.selected))
      .when(!on, (el) => el.hover((st) => st.bg(t.hover)))
      .drag_paths([`${s.root}/${f.path}`], { on: s.on })
      .on_hover((hovered, cx) => {
        if (hovered === (this.hot === key)) return;
        this.hot = hovered ? key : null;
        cx.notify();
      })
      .on_mouse_down("right", (_e, cx) => { this.menu(f, m); cx.notify(); });
    if (!m) {
      const folded = this.folded.has(f.path);
      return base(h_flex().id(`ps-f-${f.path}`).h(28).pl(6).pr(5).gap(6).rounded(7))
        .on_click((_e, cx) => { this.fold(f, !folded); this.cursor = key; cx.notify(); })
        .child(svg(folded ? ICON.right : ICON.down).size(12).flex_none().text_color(t.dim))
        .child(div().min_w(0).truncate().text_color(t.foreground).child(ops.base(f.path)))
        .child(div().flex_1().min_w(0).truncate().text_size(11.5).text_color(t.dim).child(ops.parent(f.path)))
        .child(hot ? this.tools(t, f, null, s.replace && f.matches.some(replaceable))
          : div().flex_none().h(17).min_w(17).px(5).rounded(9).bg(t.raised).text_size(10.5).text_color(t.muted).text_center().child(num(f.matches.length)));
    }
    const becomes = s.replace && replaceable(m), p = search.pieces(m);
    return base(h_flex().id(`ps-m-${m.id}`).h(24).pl(24).pr(5).gap(6).rounded(6))
      .on_click((_e, cx) => { this.open(f, m); cx.notify(); })
      .child(h_flex().flex_1().min_w(0).overflow_hidden().whitespace_nowrap().font_family(s.mono).text_size(12).text_color(t.muted)
        .child(div().flex_none().child(p.before))
        .child(div().flex_none().px(1).rounded(3).text_color(t.foreground)
          .when(becomes, (el) => el.bg(tint(t.ansi1, "40")).line_through())
          .when(!becomes, (el) => el.bg(t.selection))
          .child(p.shown))
        .when(becomes && m.to !== "", (el) => el.child(div().flex_none().px(1).rounded(3).bg(tint(t.ansi2, "40")).text_color(t.foreground).child(clip(m.to.replace(/[\t\r\n]/g, " "), 120))))
        .child(div().flex_1().min_w(0).truncate().child(p.after)))
      .child(hot ? this.tools(t, f, m, becomes) : div().flex_none().text_size(10.5).text_color(t.dim).child(String(m.line)));
  }

  list(t) {
    const r = this.result, rows = this.rows();
    const s = { root: r?.root, on: r?.on ?? null, replace: this.canReplace(), mono: settings().font_family };
    return v_flex().id("ps-list").flex_1().min_h(0).overflow_y_scrollbar().track_scroll(this.scroll).p(5)
      .children(rows.slice(0, this.limit).map((row) => this.row(t, row, s)))
      .when(rows.length > this.limit, (el) => el.child(h_flex().id("ps-more").h(28).flex_none().px(10).items_center().rounded(7).cursor_pointer().text_size(12).text_color(t.accent)
        .hover((st) => st.bg(t.hover))
        .on_click((_e, cx) => { this.limit += PAGE; cx.notify(); })
        .child(`Show more (${num(rows.length - this.limit)} rows not shown)`)))
      .when(!r && !this.fields.query.value() && Boolean(this.ctx), (el) => el.child(div().p(10).text_size(12).text_color(t.dim).child(this.ctx?.auto
        ? "Type to search every file of the project. What git ignores is left out."
        : "Type, then press ↩ to search this folder: it is not in a repository.")));
  }

  render(cx) {
    fieldKeys.watch(MOD, cx);
    if (this.popup) return this.popup.render(cx);
    if (this.keysOnly) return div();
    this.place(cx);
    this.asked(cx);
    if (ops.waiting()) this.after(cx, (cx) => { const q = ops.take(); if (q) this.act(q, cx); });
    const t = theme(), r = this.result, c = this.ctx, query = this.fields.query.value();
    const all = Boolean(r?.files.length) && r.files.every((f) => this.folded.has(f.path));
    return v_flex().id(MOD).size_full().min_h(0).rounded(10).overflow_hidden().bg(t.background).border_1().border_color(t.border).text_color(t.foreground).text_size(13)
      .track_focus(this.handle)
      .on_key_down((e, cx) => this.key(e, cx))
      .child(h_flex().id("ps-head").h(42).flex_none().pl(14).pr(8).gap(2).items_center().border_b(1).border_color(t.border)
        .child(div().font_semibold().child("Search"))
        .child(div().flex_1().min_w(0).truncate().text_right().pr(6).text_size(12).text_color(t.dim).child(c ? `${c.on ? `${c.on}: ` : ""}${c.name}` : ""))
        .child(this.button(t, "ps-refresh", ICON.refresh, "Search again", (cx) => this.go(cx), { off: !query || !c }))
        .child(this.button(t, "ps-fold", all ? ICON.expand : ICON.collapse, all ? "Expand all" : "Collapse all", () => {
          this.folded = all ? new Set() : new Set(r.files.map((f) => f.path));
        }, { off: !r?.files.length }))
        .child(this.button(t, "ps-clear", ICON.x, "Clear the search", (cx) => { this.fields.query.set_value(""); this.fields.query.focus(); this.go(cx); }, { off: !query }))
        .when(Boolean(this.back?.stack && this.back.child), (el) => el.child(this.button(t, "ps-back", ICON.files, "Back to Files", () => run("layout.select", { stack: this.back.stack, child: this.back.child })))))
      .child(this.form(t))
      .child(this.status(t))
      .child(this.list(t));
  }
}
