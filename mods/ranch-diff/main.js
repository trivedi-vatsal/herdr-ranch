// ranch-diff: a change, file by file, beside the terminals. Spec: docs/git-diff.md.
// One pane per tab (props { tab }), asked what to show through shared `ranch-diff.open`.
// The same mod also draws its two dialogs: props { filePicker } and { reviewNotes }.
//
//   take()   a request → read() the file lists → open() one file's patch → table() draws it

import { View, div, svg } from "gpui-kit";
import { v_flex, h_flex, Scrollbar, v_virtual_list, VirtualListScrollHandle } from "gpui-base";
import { spaces, panes, exec, readTextFile, watchFolder, theme, settings, props, openOverlay, run, shared, setShared, nextCommand, checking, window as app } from "herdr";
import * as diff from "./diff.js";
import * as review from "./review.js";
import * as syntax from "./syntax.js";
import { guard } from "./git-guard.js";
import Picker, { PICK } from "./picker.js";
import Notes from "./notes.js";

const MOD = "ranch-diff", OPEN = `${MOD}.open`;
const ICON = (n) => `mods/${MOD}/${n}.svg`, CHROME = (n) => `mods/workspace-chrome/${n}.svg`;
// Pipes a hunk (argument 1) to git on the checkout's machine: exec has no stdin.
const APPLY = 'patch=$1; shift; printf "%s" "$patch" | git -c apply.ignoreWhitespace=no apply --cached --whitespace=nowarn "$@" -';
// A request older than FRESH was left by a window that closed. Uncommitted lists are read on a
// TICK when stale, and every REMOTE ms on another machine (no folder watch there).
const FRESH = 10000, TICK = 2000, REMOTE = 8000;
// The file list's width, most rows, and the pane width under which it hides; the least room
// for Auto to pick Split.
const LIST = 250, FILES = 500, NARROW = 700, WIDE = 900, SIGN = 16;
const CONTEXT = 3, WHOLE = 100000, VIEWED_MOST = 800;
// How much word comparing (line length × line length) and colouring (characters) a file gets.
const WORD_BUDGET = 6e6, COLOR_BUDGET = 18000;

const base = (p) => p.slice(p.lastIndexOf("/") + 1);
const folder = (p) => p.slice(0, Math.max(0, p.lastIndexOf("/")));
const same = (a, b) => Boolean(a && b) && a.path === b.path && a.group === b.group;
const sourceKey = (s) => (s.kind === "work" ? "work" : s.sha);
const lineKey = (l) => (l.pair == null ? l.text : `${l.text}\0${l.pair}`);
// Non-breaking: a text element drops spaces at either end of a piece.
const hard = (s) => s.replace(/ /g, " ");
const markColor = (t, m) => (m === "A" || m === "U" ? t.ansi2 : m === "D" || m === "!" ? t.ansi1 : t.blocked);
const TONE = { keyword: "ansi5", string: "ansi2", number: "ansi6", comment: "muted" };
const json = (s) => { try { return JSON.parse(s ?? "null"); } catch { return null; } };

export default class RanchDiff extends View {
  init(_p, cx) {
    const p = props() ?? {};
    if (p.reviewNotes) { this.dialog = new Notes(p, cx); return; }
    if (p.filePicker) { this.dialog = new Picker(p, cx); return; }
    this.tab = p.tab ?? null;
    this.handle = cx.focus_handle();
    this.scroll = VirtualListScrollHandle.new();
    this.groups = [];
    this.pending = {};
    this.mode = ["split", "unified"].includes(localStorage.getItem("mode")) ? localStorage.getItem("mode") : "auto";
    this.viewed = json(localStorage.getItem("viewed")) ?? {};
    this.fit();
    if (checking()) return;
    const last = json(localStorage.getItem("last"));
    if (last?.root && last.source) this.take(last, cx);
    cx.timer.every(TICK, (cx) => this.tick(cx));
    cx.spawn(async (cx) => {
      for (;;) {
        const c = await nextCommand();
        if (c === "focus") this.handle.focus(); else this.command(c, cx);
        cx.notify();
      }
    });
  }

  async close() { this.watched?.cancel?.(); }

  // Written at the next draw: after an await, localStorage may be another copy's.
  remember(name, value) { this.pending[name] = value; }

  // The terminal font size, and what grows with it.
  fit() {
    const size = Number(settings()?.font_size) || 12;
    this.m = { size, char: size * (7.23 / 12), row: Math.round(size * (20 / 12)), number: Math.round(size * (44 / 12)) };
  }

  git(req, args) { return exec("git", [...diff.READ, ...args], { cwd: req.root, on: req.on }); }

  // ---- reading

  take(o, cx) {
    const again = o.source.kind !== "branch" && this.req && this.req.root === o.root
      && this.req.on === (o.on ?? null) && sourceKey(this.req.source) === sourceKey(o.source);
    this.req = { root: o.root, on: o.on ?? null, source: o.source };
    this.scope = o.scope ?? "auto";
    this.error = this.actionError = null;
    this.reviewKey = o.source.kind === "branch" ? review.storeKey(this.req) : null;
    this.want = { path: o.path ?? null, group: o.group ?? null };
    this.remember("last", JSON.stringify({ ...this.req, ...this.want }));
    if (!again) { this.groups = []; this.cur = this.doc = this.range = null; this.whole = this.loaded = false; }
    this.read(cx);
    this.watch(cx);
  }

  // A local working tree is watched; anything else isn't.
  watch(cx) {
    const root = this.req.source.kind === "work" && !this.req.on ? this.req.root : null;
    if (this.watching === root) return;
    this.watched?.cancel?.();
    this.watching = root;
    if (root) cx.spawn(async () => {
      try {
        while (this.watching === root) { this.watched = watchFolder(root); await this.watched; this.stale = true; }
      } catch { if (this.watching === root) this.watching = null; }
    });
  }

  tick(cx) {
    if (this.req?.source.kind !== "work" || !spaces().some((s) => s.active && s.tabs.some((t) => t.active && t.id === this.tab))) return;
    if (app()?.active === false) { this.away = true; return; }
    if (this.away) { this.away = false; this.stale = true; }
    const since = Date.now() - (this.readAt ?? 0);
    // A slow read isn't repeated straight away: an agent at work changes files all the time.
    if (since < (this.cost ?? 0) * 4) return;
    if (this.stale || (this.req.on && since > REMOTE)) { this.stale = false; this.read(cx); }
  }

  // One read at a time; asked again meanwhile, it reads once more after.
  read(cx) {
    if (this.reading) { this.again = true; return; }
    const req = this.req;
    this.reading = true; this.readAt = Date.now();
    cx.spawn(async (cx) => {
      try { await this.load(req); } catch (e) { if (this.req === req) this.error = String(e?.message ?? e); }
      this.cost = Date.now() - this.readAt;
      this.reading = false;
      if (this.again) { this.again = false; this.read(cx); }
      cx.notify();
    });
  }

  async load(req) {
    const s = req.source, git = (args) => this.git(req, args);
    const files = async (id, label, args) => {
      const [names, stats] = await Promise.all([git([...diff.DIFF, "--name-status", "-z", ...args]), git([...diff.DIFF, "--numstat", "-z", ...args])]);
      if (names.code) throw new Error(names.stderr.trim() || "git diff failed");
      const counts = diff.parseNumstat(stats.stdout);
      // Without an index refresh (a read must not write) --name-status also lists touched files.
      return { id, label, files: diff.parseNameStatus(names.stdout).filter((f) => counts[f.path] || f.mark === "U")
        .map((f) => ({ ...f, ...counts[f.path], mark: f.mark === "U" ? "!" : f.mark })) };
    };
    let groups, from = null, range = null, expect = null;
    if (s.kind === "work") {
      const [staged, unstaged, fresh, branch, tip] = await Promise.all([
        files("staged", "Staged", ["--cached"]), files("unstaged", "Not staged", []),
        git(["ls-files", "--others", "--exclude-standard", "-z"]),
        git(["symbolic-ref", "-q", "HEAD"]), git(["rev-parse", "-q", "--verify", "HEAD"]),
      ]);
      // What hunk staging checks is still so (git-guard.js).
      expect = { branch: branch.code ? null : branch.stdout.trim().replace(/^refs\/heads\//, ""), refs: [["HEAD", tip.code ? null : tip.stdout.trim()]] };
      for (const path of fresh.stdout.split("\0")) if (path) unstaged.files.push({ path, mark: "U" });
      if (!staged.files.length) unstaged.label = "Changes";
      groups = [staged, unstaged];
    } else if (s.kind === "branch") {
      range = await review.range(git, s, shared(review.storeKey(req))?.checkpoint ?? null, this.scope);
      from = range.from;
      const [raw, stats, full] = await Promise.all([
        git([...diff.DIFF, "--raw", "--no-abbrev", "-z", from, range.tip, "--"]), git([...diff.DIFF, "--numstat", "-z", from, range.tip, "--"]),
        range.incremental ? git([...diff.DIFF, "--raw", "--no-abbrev", "-z", range.fork, range.tip, "--"]) : null,
      ]);
      const bad = [raw, stats, full].find((r) => r?.code);
      if (bad) throw new Error(bad.stderr.trim() || "Could not compare the branch.");
      const counts = diff.parseNumstat(stats.stdout), whole = full && review.rawFiles(full.stdout);
      groups = [{ id: "files", label: "Files", files: [...review.rawFiles(raw.stdout)].map(([path, info]) => ({ path, ...info, full: whole?.get(path), ...counts[path] })) }];
    } else {
      // A stash against its base; a commit against its first parent, or git's empty tree.
      from = s.kind === "stash" ? `${s.sha}^1` : s.parent || (await git(["hash-object", "-t", "tree", "/dev/null"])).stdout.trim();
      groups = [await files("files", "Files", [from, s.sha])];
      if (s.kind === "stash" && (await git(["rev-parse", "-q", "--verify", `${s.sha}^3`])).code === 0) {
        const list = await git(["ls-tree", "-r", "-z", "--name-only", `${s.sha}^3`]);
        groups.push({ id: "untracked", label: "Untracked", files: list.stdout.split("\0").filter(Boolean).map((path) => ({ path, mark: "U" })) });
      }
    }
    if (this.req !== req) return;
    Object.assign(this, { from, range, expect, groups: groups.filter((g) => g.files.length), error: null, loaded: true });
    this.prune();
    // The file asked for, else the one shown, else the first.
    const all = this.all(), want = this.want;
    this.want = null;
    const find = (w) => (w?.path ? all.find((f) => same(f, w)) ?? all.find((f) => f.path === w.path) : null);
    const next = find(want) ?? find(this.cur) ?? all[0];
    if (!next) { this.cur = this.doc = null; return; }
    const other = !same(next, this.cur);
    if (other) { this.cur = { path: next.path, group: next.group }; this.whole = false; }
    // A commit's file never changes; an uncommitted one is read every time.
    if (other || !this.doc || s.kind === "work") await this.open(other);
  }

  all() { return this.groups.flatMap((g) => g.files.map((f) => ({ ...f, group: g.id }))); }

  file() { return this.all().find((f) => same(f, this.cur)) ?? null; }

  // Reads the shown file's patch and makes its rows. `fresh`: another file, so from the top.
  async open(fresh) {
    const req = this.req, s = req.source, cur = this.cur, f = this.file(), whole = this.whole;
    if (!f) return;
    const turn = this.turn = (this.turn ?? 0) + 1;
    const stageable = s.kind === "work" && !whole && f.mark !== "U" && f.mark !== "!";
    let parsed, raw = "";
    try {
      if (s.kind === "work" && f.mark === "U") {
        raw = await readTextFile(`${req.root}/${f.path}`, { on: req.on });
        parsed = raw == null ? { note: "This file can't be shown (too large, or gone)" } : raw.includes("\0") ? { binary: true } : diff.added(raw);
      } else if (cur.group === "untracked") {
        const r = await this.git(req, ["show", `${s.sha}^3:${f.path}`]);
        raw = r.stdout;
        parsed = r.code ? { note: "This file can't be read" } : raw.includes("\0") ? { binary: true } : diff.added(raw);
      } else {
        const range = s.kind === "work" ? (cur.group === "staged" ? ["--cached"] : []) : [this.from, this.range?.tip ?? s.sha];
        const r = await this.git(req, [...diff.PATCH, `-U${whole ? WHOLE : CONTEXT}`, ...range, "--", f.path]);
        if (r.code) throw new Error(r.stderr.trim() || "git diff failed");
        raw = r.stdout;
        parsed = diff.parse(raw, { originals: s.kind === "branch", patches: stageable });
        if (parsed.conflict) parsed = { note: "This file is in conflict: open it in the editor to resolve it" };
      }
    } catch (e) {
      parsed = { note: `This diff can't be shown: ${e?.message ?? e}` };
    }
    if (this.req !== req || this.cur !== cur || this.turn !== turn || this.whole !== whole) return;
    const hunks = parsed.hunks ?? [], sum = diff.changes(hunks), key = this.key(f);
    // A tick on an uncommitted file goes when its changed lines do.
    if (s.kind === "work" && this.viewed[key] && this.viewed[key].h !== sum) { delete this.viewed[key]; this.keep(); }
    if (!fresh && this.doc?.raw === raw && this.doc.whole === whole) return;
    const doc = {
      raw, whole, sum, hunks, note: parsed.note ?? null, binary: Boolean(parsed.binary), cut: Boolean(parsed.cut),
      oneSided: "ADU".includes(f.mark), grammar: syntax.language(f.path), styles: new Map(),
      unified: diff.rows(hunks, false), split: diff.rows(hunks, true), widest: diff.widest(hunks),
      patches: stageable ? hunks.map((_, i) => diff.hunkPatch(parsed, i)) : [], staged: cur.group === "staged",
      anchors: s.kind === "branch" ? review.anchors(hunks) : null,
    };
    this.style(doc);
    this.doc = doc;
    if (fresh) this.scroll.scroll_to_item(0, "top");
  }

  // Changed words and syntax colours, worked out once per file, as far as the budgets go.
  style(doc) {
    let words = 0, chars = COLOR_BUDGET;
    for (const row of doc.unified) {
      if (row.kind === "hunk" || doc.styles.has(lineKey(row))) continue;
      let marks = null, tones = [];
      if (row.pair != null && (words += Math.min(row.text.length, 600) * Math.min(row.pair.length, 600)) <= WORD_BUDGET) marks = diff.words(row.text, row.pair);
      if (doc.grammar && row.text.length <= 400 && row.text.length <= chars) { chars -= row.text.length; tones = syntax.spans(row.text, doc.grammar); }
      doc.styles.set(lineKey(row), syntax.pieces(row.text, marks, tones));
    }
  }

  // ---- acting

  stage(index, cx) {
    const doc = this.doc, req = this.req, cur = this.cur, expect = this.expect, patch = doc?.patches[index];
    if (!patch || !expect || this.busy) return;
    const git = (args) => this.git(req, args);
    this.busy = { doc, index };
    this.actionError = null;
    cx.spawn(async (cx) => {
      try {
        const why = await guard(req.root, req.on, git, expect);
        if (why) throw new Error(why);
        const now = await git([...diff.PATCH, `-U${CONTEXT}`, ...(doc.staged ? ["--cached"] : []), "--", cur.path]);
        if (now.code || now.stdout !== doc.raw) throw new Error("The file changed. Review the refreshed diff and try again.");
        const r = await exec("sh", ["-c", APPLY, "ranch-diff-apply", patch, ...(doc.staged ? ["--reverse"] : [])], { cwd: req.root, on: req.on });
        if (r.code) throw new Error(r.stderr.trim() || "Git could not apply the hunk to the index.");
        setShared("ranch-git.index-changed", { root: req.root, on: req.on, at: Date.now() });
      } catch (e) {
        if (this.req === req) this.actionError = String(e?.message ?? e);
      }
      this.busy = null;
      if (this.req === req) this.read(cx);
      cx.notify();
    });
  }

  select(f, cx) {
    if (!f || same(f, this.cur)) return;
    this.cur = { path: f.path, group: f.group };
    this.whole = false; this.doc = this.actionError = null;
    this.remember("last", JSON.stringify({ ...this.req, path: f.path, group: f.group }));
    cx.spawn(async (cx) => { await this.open(true); cx.notify(); });
  }

  step(by, cx) {
    const all = this.all(), at = all.findIndex((f) => same(f, this.cur));
    if (all.length) this.select(all[(Math.max(0, at) + by + all.length) % all.length], cx);
  }

  edit() {
    const f = this.file(), r = this.req;
    if (!f || !this.tab || f.mark === "D") return;
    const line = r.source.kind === "work" ? this.doc?.unified.find((x) => x.kind === "+")?.next ?? this.doc?.hunks[0]?.next : null;
    setShared("ranch-tabs.open", { tab: this.tab, path: `${r.root}/${f.path}`, on: r.on, at: Date.now(), ...(line ? { select: { line, start: 0, end: 0 } } : {}) });
    run("ranch-tabs.open-file");
  }

  pickFile() {
    const files = this.all().map((f) => ({ path: f.path, group: f.group, label: f.group === "files" ? "" : this.groups.find((g) => g.id === f.group).label }));
    if (!files.length) return;
    this.picking = { id: Date.now().toString(36) + Math.random().toString(36).slice(2), req: this.req };
    openOverlay({ mod: MOD, kind: "dialog", width: 500, height: 386, props: { filePicker: { id: this.picking.id, files, current: this.cur } } });
  }

  // ---- viewed

  key(f) { return `${this.req.on ?? ""}|${this.req.root}|${sourceKey(this.req.source)}|${f.group}|${f.path}`; }
  fileKey(f) { return JSON.stringify([this.range.incremental ? "since" : "full", f.path]); }

  isViewed(f) {
    if (this.range) return this.reviewState?.viewed?.[this.fileKey(f)] === f.signature;
    const v = this.viewed[this.key(f)];
    return Boolean(v) && (this.req.source.kind !== "work" || (v.a === (f.add ?? 0) && v.d === (f.del ?? 0)));
  }

  keep() {
    const keys = Object.keys(this.viewed);
    for (const k of keys.slice(0, Math.max(0, keys.length - VIEWED_MOST))) delete this.viewed[k];
    this.remember("viewed", JSON.stringify(this.viewed));
  }

  // Ticks of uncommitted files whose counts changed go at once.
  prune() {
    if (this.req.source.kind !== "work") return;
    const gone = this.all().filter((f) => this.viewed[this.key(f)] && !this.isViewed(f));
    for (const f of gone) delete this.viewed[this.key(f)];
    if (gone.length) this.keep();
  }

  mark(cx) {
    const f = this.file();
    if (!f || !this.doc) return;
    const had = this.isViewed(f);
    if (this.range) {
      const state = this.reviewState ?? {}, viewed = { ...state.viewed }, key = this.fileKey(f), fullKey = JSON.stringify(["full", f.path]);
      if (had) delete viewed[key]; else viewed[key] = f.signature;
      if (this.range.incremental && !had) review.markSince(viewed, f, fullKey);
      else if (this.range.incremental && viewed[fullKey] === f.full?.signature) delete viewed[fullKey];
      this.setReview({ ...state, viewed });
    } else {
      const k = this.key(f);
      if (had) delete this.viewed[k];
      else this.viewed[k] = this.req.source.kind === "work" ? { a: f.add ?? 0, d: f.del ?? 0, h: this.doc.sum } : 1;
      this.keep();
    }
    if (had) return;
    // On to the next file not viewed yet.
    const all = this.all(), at = all.findIndex((x) => same(x, f));
    this.select([...all.slice(at + 1), ...all.slice(0, at)].find((x) => !this.isViewed(x)), cx);
  }

  // ---- branch review

  setReview(state) { this.reviewState = state; setShared(this.reviewKey, state); }

  notes(choices) {
    const { root, on, source } = this.req, { tip, fork, from } = this.range, f = this.file();
    openOverlay({ mod: MOD, kind: "dialog", width: 550, height: choices ? 215 : 400, props: {
      reviewNotes: { key: this.reviewKey, root, on, source, tip, fork, from, ...(choices ? { choices, path: f.path, signature: f.signature } : {}) },
    } });
  }

  // A click on a changed line of a branch comparison: a note on it (either side of a split row).
  noteLine(row, split) {
    const a = this.doc?.anchors;
    if (!this.range || !a || !row) return;
    const sides = split ? [row.left, row.right] : [row.kind === "-" ? { kind: "-", n: row.old } : row.kind === "+" ? { kind: "+", n: row.next } : null];
    const choices = sides.map((x) => x && x.kind !== " " && a.get((x.kind === "-" ? "old" : "new") + x.n)).filter(Boolean);
    if (choices.length) this.notes(choices);
  }

  // ---- commands

  // Split when the pane is wide and the widest line fits in half, unless chosen.
  layout() {
    if (this.mode !== "auto") return this.mode;
    const room = this.width() - (this.narrow() ? 0 : LIST), d = this.doc;
    return room >= WIDE && d && !d.oneSided && (d.widest + 1) * this.m.char + this.m.number + 12 <= room / 2 ? "split" : "unified";
  }

  // In the pane's own pixels: sizes come in the window's, more of them at a zoom.
  width() { return (this.size?.width ?? 0) / (Number(settings()?.zoom) || 1); }
  narrow() { return Boolean(this.size) && this.width() < NARROW; }

  command(name, cx) {
    const branch = Boolean(this.range);
    const scope = (s) => this.take({ ...this.req, path: this.cur?.path, scope: s }, cx);
    const mode = (m) => { this.mode = m; this.remember("mode", m); };
    ({
      next: () => this.step(1, cx),
      prev: () => this.step(-1, cx),
      viewed: () => this.mark(cx),
      files: () => this.pickFile(),
      edit: () => this.edit(),
      whole: () => {
        if (!this.cur) return;
        this.whole = !this.whole;
        cx.spawn(async (cx) => { await this.open(false); cx.notify(); });
      },
      mode: () => mode(this.layout() === "split" ? "unified" : "split"),
      unified: () => mode("unified"),
      split: () => mode("split"),
      auto: () => mode("auto"),
      "review-refresh": () => branch && scope("auto"),
      "review-scope": () => branch && scope(this.range.incremental ? "full" : "since"),
      "review-checkpoint": () => {
        if (!branch) return;
        this.setReview({ ...this.reviewState, checkpoint: { tip: this.range.tip, fork: this.range.fork } });
        scope("auto");
      },
      "review-notes": () => branch && this.notes(),
    })[name]?.();
  }

  // What ranch-git left for this tab's pane, and what the file picker chose.
  requests(cx) {
    const o = shared(OPEN);
    if (o && o.tab === this.tab && o.at !== this.seen && typeof o.root === "string" && o.source) {
      this.seen = o.at;
      cx.spawn(async (cx) => {
        await null;
        if (shared(OPEN)?.at === o.at) setShared(OPEN, null);
        if (Date.now() - o.at < FRESH) this.take(o, cx);
        cx.notify();
      });
    }
    const pick = this.picking, chosen = pick && shared(PICK);
    if (pick && chosen?.target === pick.id) {
      this.picking = null;
      cx.spawn(async (cx) => {
        await null;
        if (shared(PICK)?.target === pick.id) setShared(PICK, null);
        if (pick.req === this.req) this.select(this.all().find((f) => same(f, chosen)), cx);
        cx.notify();
      });
    }
  }

  // Focusing a mod pane doesn't give it the keyboard: take it a moment after.
  arrived(cx) {
    const now = Boolean(panes().find((p) => p.mod === MOD && p.tab === this.tab)?.focused);
    if (now && !this.wasFocused) cx.timer.after(60, () => this.handle.focus());
    this.wasFocused = now;
  }

  // ---- drawing

  button(t, id, icon, tip, name, o = {}) {
    return h_flex().id(id).flex_none().h(24).px(o.label ? 7 : 5).gap(4).items_center().rounded(6).text_size(11).tooltip(tip).cursor_pointer()
      .text_color(o.on ? t.foreground : t.muted).when(Boolean(o.on), (e) => e.bg(t.selected))
      .hover((s) => s.bg(t.hover).text_color(t.foreground))
      .on_click((_e, cx) => { cx.stop_propagation(); this.command(name, cx); if (name !== "review-notes") this.handle.focus(); cx.notify(); })
      .when(Boolean(icon), (e) => e.child(svg(icon).size(13).flex_none()))
      .when(Boolean(o.label), (e) => e.child(div().child(o.label)));
  }

  counts(t, f) {
    return h_flex().flex_none().gap(4).text_size(11)
      .when(f.add > 0, (e) => e.child(div().text_color(t.ansi2).child(`+${f.add}`)))
      .when(f.del > 0, (e) => e.child(div().text_color(t.ansi1).child(`−${f.del}`)));
  }

  head(t) {
    const s = this.req?.source, all = this.all(), seen = all.filter((f) => this.isViewed(f)).length, side = this.layout() === "split";
    const [title, sub] = !s ? ["Diff", ""] : s.kind === "work" ? ["Uncommitted changes", base(this.req.root)]
      : s.kind === "branch" ? [review.branchName(s.branch), "against " + review.branchName(s.base)] : [s.title || s.sha.slice(0, 7), s.sub ?? ""];
    return h_flex().flex_none().h(40).px(12).gap(8).items_center().border_b(1).border_color(t.border)
      .child(div().flex_none().max_w("55%").truncate().font_semibold().child(title))
      .child(div().flex_1().min_w(0).truncate().text_size(11.5).text_color(t.dim).child(sub))
      .when(all.length > 0, (e) => e
        .child(div().flex_none().text_size(11).text_color(seen === all.length ? t.ansi2 : t.dim).child(`${seen} / ${all.length} viewed`))
        .child(h_flex().flex_none().rounded(7).gap(1).p(2).bg(t.raised)
          .child(this.button(t, "rd-unified", ICON("unified"), "One column (S)", "unified", { label: "Unified", on: !side }))
          .child(this.button(t, "rd-split", ICON("split"), "Side by side (S)", "split", { label: "Split", on: side }))
          .when(this.mode !== "auto", (x) => x.child(this.button(t, "rd-auto", null, "Choose the layout to fit the pane", "auto", { label: "Auto" }))))
        .child(this.button(t, "rd-whole", ICON("whole"), this.whole ? "Changes only (W)" : "The whole file (W)", "whole", { label: "Whole file", on: this.whole })));
  }

  reviewBar(t) {
    const r = this.range, state = this.reviewState ?? {}, n = (state.notes ?? []).length;
    const marked = r && state.checkpoint?.tip === r.tip && state.checkpoint.fork === r.fork;
    return v_flex().flex_none().px(8).py(4).gap(3).border_b(1).border_color(t.border)
      .child(h_flex().flex_wrap().items_center().gap(4)
        .child(this.button(t, "rd-refresh", null, "Read both branch tips again", "review-refresh", { label: "Refresh" }))
        .when(Boolean(r?.since), (e) => e.child(this.button(t, "rd-scope", null, "Switch the compared range", "review-scope",
          { label: r.incremental ? "Show whole branch" : "Since my last review" })))
        .when(Boolean(r && !marked), (e) => e.child(this.button(t, "rd-checkpoint", null, "Remember the shown branch tip", "review-checkpoint", { label: "Mark this revision reviewed" })))
        .when(Boolean(r), (e) => e.child(this.button(t, "rd-notes", null, "Saved feedback. Click a changed line to add a note.", "review-notes", { label: n ? `Notes (${n})` : "Notes" }))))
      .when(Boolean(r), (e) => e.child(div().text_size(11).text_color(t.dim)
        .child(`${r.incremental ? "Since your review" : "Whole branch"} · ${r.from.slice(0, 7)} → ${r.tip.slice(0, 7)}${r.notice ? " · " + r.notice : ""}`)));
  }

  list(t) {
    const out = [];
    let n = 0;
    for (const g of this.groups) {
      if (this.groups.length > 1 || g.id !== "files") out.push(div().h(24).flex_none().px(8).flex().items_center().text_size(11).text_color(t.dim).child(`${g.label.toUpperCase()} · ${g.files.length}`));
      for (const f of g.files) {
        if (++n > FILES) break;
        const file = { ...f, group: g.id }, viewed = this.isViewed(file);
        out.push(h_flex().id(`rd-f-${g.id}-${n}`).h(25).flex_none().px(8).gap(6).items_center().rounded(6).cursor_pointer().tooltip(f.path)
          .when(same(file, this.cur), (e) => e.bg(t.selected)).hover((s) => s.bg(t.hover))
          .on_click((_e, cx) => { this.select(file, cx); this.handle.focus(); cx.notify(); })
          .child(viewed ? svg(CHROME("check")).size(11).flex_none().text_color(t.ansi2) : div().w(11).flex_none())
          .child(div().w(10).flex_none().text_size(11).text_color(markColor(t, f.mark)).child(f.mark))
          .child(div().flex_none().max_w(150).truncate().text_color(viewed ? t.muted : t.foreground).child(base(f.path)))
          .child(div().flex_1().min_w(0).truncate().text_size(11).text_color(t.dim).child(folder(f.path)))
          .child(this.counts(t, f)));
      }
    }
    if (n > FILES) out.push(div().px(8).h(22).text_size(11).text_color(t.dim).child(`and ${n - FILES} more`));
    return div().w(LIST).flex_none().h_full().relative().border_r(1).border_color(t.border)
      .child(v_flex().id("rd-files").absolute().inset_0().overflow_y_scroll().p(6).children(out))
      .child(Scrollbar.vertical("rd-files").absolute().inset_0());
  }

  // Over the diff: which file, how much changed, and what can be done with it.
  bar(t) {
    const f = this.file(), all = this.all();
    if (!f) return div();
    const viewed = this.isViewed(f), narrow = this.narrow();
    return h_flex().flex_none().h(34).px(10).gap(7).items_center().border_b(1).border_color(t.border).bg(t.surface)
      .child(div().flex_none().text_size(11).text_color(markColor(t, f.mark)).child(f.mark))
      .child(h_flex().id("rd-current").flex_1().min_w(0).h(25).gap(5).items_center()
        .when(narrow, (e) => e.px(4).rounded(5).cursor_pointer().hover((x) => x.bg(t.hover)).tooltip(`Choose a changed file (F) · ${f.path}`).on_click(() => this.pickFile()))
        .child(div().flex_none().max_w(narrow ? "85%" : "45%").truncate().font_medium().child(base(f.path)))
        .child(narrow ? svg(CHROME("chevron-down")).size(10).flex_none().text_color(t.muted) : div().flex_1().min_w(0).truncate().text_size(11).text_color(t.dim).child(folder(f.path))))
      .child(this.counts(t, f))
      .when(all.length > 1, (e) => e
        .child(div().flex_none().text_size(11).text_color(t.dim).child(`${all.findIndex((x) => same(x, f)) + 1} / ${all.length}`))
        .child(this.button(t, "rd-prev", CHROME("chevron-left"), "The previous file (K)", "prev"))
        .child(this.button(t, "rd-next", CHROME("chevron-right"), "The next file (J)", "next")))
      .when(f.mark !== "D", (e) => e.child(this.button(t, "rd-edit", ICON("edit"), "Open the file in the editor (O)", "edit")))
      .child(this.button(t, "rd-viewed", CHROME("check"), viewed ? "Viewed: click to take the tick back (V)" : "Mark as viewed and go to the next file (V)", "viewed", { label: "Viewed", on: viewed }));
  }

  // One line's text, in coloured pieces when it has any.
  text(doc, line, t) {
    const pieces = doc.styles.get(lineKey(line)), strong = (line.kind === "+" ? t.ansi2 : t.ansi1) + "50";
    if (!pieces) return div().flex_none().whitespace_nowrap().child(hard(line.text) || " ");
    return h_flex().flex_none().children(pieces.map((p) => div().flex_none().whitespace_nowrap()
      .when(Boolean(p.tone), (e) => e.text_color(t[TONE[p.tone]])).when(p.marked, (e) => e.bg(strong).rounded(2)).child(hard(p.text))));
  }

  hunk(doc, row, t) {
    const patch = doc.patches[row.hunk], busy = this.busy?.doc === doc && this.busy.index === row.hunk;
    return h_flex().w_full().h(this.m.row).flex_none().px(10).gap(8).items_center().bg(t.raised).border_t(1).border_color(t.border).text_size(11)
      .when(Boolean(patch), (e) => e.when(!this.busy, (x) => x.cursor_pointer())
        .child(div().flex_none().px(7).rounded(4).bg(t.surface).font_family(".SystemUIFont").text_color(busy ? t.muted : t.foreground)
          .child(busy ? "Updating index…" : doc.staged ? "Unstage hunk" : "Stage hunk")))
      .child(div().flex_none().text_color(t.dim).child(`@@ ${row.old} → ${row.next}`))
      .child(div().flex_1().min_w(0).truncate().text_color(t.muted).child(hard(row.note || "")));
  }

  number(n, t) { return div().w(this.m.number).flex_none().pr(8).text_right().text_color(t.dim).child(n == null ? "" : String(n)); }

  tint(kind, t) { return kind === "+" ? t.ansi2 + "40" : kind === "-" ? t.ansi1 + "40" : null; }

  row(doc, row, split, t) {
    if (row.kind === "hunk") return this.hunk(doc, row, t);
    const line = h_flex().w_full().h(this.m.row).flex_none();
    if (!split) {
      return line.items_center().when(row.kind !== " ", (e) => e.bg(this.tint(row.kind, t)))
        .child(this.number(row.old, t)).child(this.number(row.next, t))
        .child(div().w(SIGN).flex_none().text_color(row.kind === "+" ? t.ansi2 : t.ansi1).child(row.kind === "-" ? "−" : row.kind === "+" ? "+" : ""))
        .child(this.text(doc, row, t));
    }
    const half = (side) => {
      const el = h_flex().flex_1().flex_basis(0).min_w(0).h_full().overflow_hidden().items_center();
      if (!side) return el.bg(t.raised + "70");
      return el.when(side.kind !== " ", (e) => e.bg(this.tint(side.kind, t))).child(this.number(side.n, t)).child(this.text(doc, side, t));
    };
    return line.child(half(row.left)).child(div().w(1).flex_none().bg(t.border)).child(half(row.right));
  }

  table(t) {
    const doc = this.doc, say = (text) => div().p(16).text_color(t.dim).child(text);
    if (!doc) return say(this.error ?? (!this.req ? "Click a file in the Git panel to see its diff here" : this.cur || !this.loaded ? "Reading…" : "Nothing changed here"));
    if (doc.note) return say(doc.note);
    if (doc.binary) return say("A binary file: there are no lines to compare");
    const split = this.layout() === "split", rows = split ? doc.split : doc.unified;
    if (!rows.length) return say(this.file()?.mark === "D" ? "The file was deleted, and it was empty" : "No lines changed (only the file's mode, or it is empty)");
    const lines = v_virtual_list("rd-rows", rows.length, this.m.row, (i) => String(i), (r) => {
      const out = [];
      for (let i = r.start; i < r.end; i++) out.push(this.row(doc, rows[i], split, t));
      return out;
    }).track_scroll(this.scroll).size_full()
      .on_item_click((key, cx) => {
        const row = rows[Number(key)];
        if (doc !== this.doc || !row) return;
        if (row.kind === "hunk") { this.stage(row.hunk, cx); cx.notify(); } else this.noteLine(row, split);
      });
    const width = this.m.number * 2 + SIGN + (doc.widest + 2) * this.m.char;
    return div().size_full().relative().font_family(settings().font_family ?? "JetBrains Mono").text_size(this.m.size)
      .child(split ? lines : div().id("rd-x").size_full().overflow_x_scrollbar().child(div().w_full().min_w(width).h_full().child(lines)))
      .child(Scrollbar.vertical("rd-rows").viewport_from_layout().absolute().inset_0())
      .when(doc.cut, (e) => e.child(div().absolute().bottom(8).right(16).px(8).py(3).rounded(6).bg(t.raised).text_size(11).text_color(t.muted)
        .child(`Only the first ${diff.MOST} lines are shown`)));
  }

  render(cx) {
    if (this.dialog) return this.dialog.render(cx);
    for (const [k, v] of Object.entries(this.pending)) localStorage.setItem(k, v);
    this.pending = {};
    this.fit();
    this.requests(cx);
    this.arrived(cx);
    this.reviewState = this.reviewKey ? shared(this.reviewKey) ?? {} : null;
    const t = theme();
    const keys = { j: "next", down: "next", k: "prev", up: "prev", v: "viewed", s: "mode", w: "whole", o: "edit", f: "files" };
    return v_flex().id("ranch-diff").size_full().min_h(0).bg(t.background).text_color(t.foreground).text_size(12.5)
      .track_focus(this.handle)
      .on_size_change((size, cx) => { this.size = size; cx.notify(); })
      .on_mouse_down("back", (_e, cx) => { this.command("prev", cx); cx.notify(); })
      .on_mouse_down("forward", (_e, cx) => { this.command("next", cx); cx.notify(); })
      .on_key_down((e, cx) => {
        const m = e.modifiers ?? {}, name = keys[e.key];
        if (m.control || m.alt || m.platform || !name) return;
        this.command(name, cx);
        cx.stop_propagation();
        cx.notify();
      })
      .child(this.head(t))
      .when(Boolean(this.reviewKey), (e) => e.child(this.reviewBar(t)))
      .child(h_flex().flex_1().min_h(0).items_stretch()
        .when(!this.narrow() && this.groups.length > 0, (e) => e.child(this.list(t)))
        .child(v_flex().flex_1().min_w(0).min_h(0)
          .child(this.bar(t))
          .when(Boolean(this.actionError), (e) => e.child(h_flex().flex_none().px(10).py(5).gap(6).items_center().bg(t.surface)
            .child(div().flex_1().min_w(0).text_size(11).text_color(t.ansi1).child(this.actionError))
            .child(div().id("rd-dismiss").cursor_pointer().text_color(t.muted).tooltip("Dismiss").on_click((_e, cx) => { this.actionError = null; cx.notify(); }).child("×"))))
          .child(div().flex_1().min_h(0).child(this.table(t)))));
  }
}
