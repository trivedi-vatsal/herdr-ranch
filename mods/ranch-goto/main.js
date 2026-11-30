// Go to File: a popup listing the project's files; the one picked opens in the editor. Spec: docs/go.md.
// keys.json opens it (`mod.open:ranch-goto`, the same key closes it); Up/Down come as commands (fieldkeys.js).
import { View, div, svg } from "gpui-kit";
import { v_flex, h_flex, InputState, Input, ScrollHandle } from "gpui-base";
import { spaces, panes, focused, exec, theme, props, closeOverlay, run, shared, setShared, nextCommand, checking } from "herdr";
import * as match from "./match.js";
import * as fieldKeys from "./fieldkeys.js";

const MOD = "ranch-goto", EDITOR = "ranch-editor", RECENT = "ranch-goto.recent";
const ROW = 30, TALL = 10, TYPE_AFTER = 180, REFOCUS = 600;
const PER = 12, PROJECTS = 40, TIMEOUT = 10000, BYTES = 4000000;

// Prints the repo top (empty outside one), the folder's prefix under it, then the files from the top
// (or the folder), sorted, and a blank line that marks a whole answer. $1 most lines, $2 most bytes;
// the rest are patterns (match.pattern) each path must match, passed as arguments, never as script.
// Dotfiles in, git-ignored and .git out. 127: no ripgrep.
const LIST = `command -v rg >/dev/null 2>&1 || exit 127
n=$1; c=$2; shift 2
if top=$(git rev-parse --show-toplevel 2>/dev/null); then pre=$(git rev-parse --show-prefix 2>/dev/null); cd "$top" || exit 1; else top=; pre=; fi
narrow() { if [ $# -eq 0 ]; then cat; else p=$1; shift; rg --ignore-case --no-line-number --no-filename --color never --regexp "$p" - | narrow "$@"; fi; }
{ printf '%s\\n%s\\n' "$top" "$pre"; rg --files --hidden --glob '!.git' ./ 2>/dev/null | narrow "$@" | head -n "$n" | LC_ALL=C sort; echo; } | head -c "$c"`;

const num = (n) => String(n).replace(/\B(?=(\d{3})+$)/g, ",");
const count = (n, one, many) => `${num(n)} ${n === 1 ? one : many}`;
const hard = (text) => text.replace(/ /g, " "); // a name is drawn in pieces; a piece would drop its edge spaces

// Where the popup was opened: the tab, the folder and machine to find the project by, and the
// editor's file (its folder is the place when the editor has the focus).
function where() {
  const f = focused(), space = spaces().find((s) => s.active);
  const pane = f?.pane ? panes().find((p) => p.pane === f.pane) : null;
  const shown = pane?.mod === EDITOR ? shared(`${EDITOR}.shown`)?.[f.tab] : null;
  if (shown?.path) return { tab: f.tab, cwd: shown.path.slice(0, shown.path.lastIndexOf("/")) || "/", on: shown.on ?? null, file: shown.path };
  // A layout terminal block is no pane: its machine is in its address.
  const on = f?.pane === null ? (f.terminal?.includes("/") ? f.terminal.split("/")[0] : null) : space?.machine ?? null;
  return { tab: f?.tab ?? null, cwd: (pane?.mod ? null : pane?.cwd) || f?.cwd || space?.folder || null, on, file: null };
}

// The project's files around `cwd` on `on`, narrowed by `patterns`: match.read()'s answer, or { error }.
async function list(cwd, on, patterns = []) {
  let done;
  try { done = await exec("sh", ["-c", LIST, MOD, String(match.MOST + 1), String(BYTES), ...patterns], { cwd, on, timeout: TIMEOUT }); }
  catch (e) {
    const said = String(e?.message ?? e);
    return { error: /tim(ed|e) ?out/i.test(said) ? "Listing the files took too long" : said };
  }
  if (done.code === 127) return { error: `ripgrep (rg) is not installed on ${on ?? "this computer"}` };
  if (done.code !== 0) return { error: done.stderr.trim() || "The files could not be listed" };
  return match.read(done.stdout, cwd);
}

// Files opened from here, newest first, per project ("<machine>\n<root>").
function recent(project) {
  const kept = shared(RECENT)?.[project];
  return Array.isArray(kept) ? kept.filter((p) => typeof p === "string") : [];
}
function remember(project, path) {
  const all = shared(RECENT), kept = all && typeof all === "object" && !Array.isArray(all) ? { ...all } : {};
  const mine = [path, ...recent(project).filter((p) => p !== path)].slice(0, PER);
  delete kept[project];
  const names = Object.keys(kept); // oldest first: the newest project is always written last
  for (const old of names.slice(0, Math.max(0, names.length - PROJECTS + 1))) delete kept[old];
  setShared(RECENT, { ...kept, [project]: mine });
}

export default class GoToFile extends View {
  init(_props, cx) {
    this.overlay = props()?.overlay;
    this.rows = []; this.total = 0; this.at = 0; this.turn = 0;
    this.ix = null; this.pool = null; // the project's list, and what is ranked (it, or the machine's narrowed answer)
    this.cut = false; this.more = false; this.error = null; this.loading = false; this.asking = false; this.again = false;
    this.lately = []; this.late = new Set();
    this.input = InputState.new({ placeholder: "Go to a file…" });
    this.input.on("change", (_e, cx) => { this.typed(cx); cx.notify(); });
    this.input.on("submit", () => this.pick(this.rows[this.at]));
    this.scroll = ScrollHandle.new();
    this.handle = cx.focus_handle();
    fieldKeys.bind(MOD, cx);
    this.input.focus();
    cx.timer.after(REFOCUS, () => this.input.focus()); // the field may not have been drawn yet
    if (checking()) return;
    this.from = where();
    cx.spawn(async (cx) => {
      for (;;) {
        const c = await nextCommand();
        if (c === "up" || c === "down") { this.move(c === "up" ? -1 : 1); cx.notify(); }
      }
    });
    this.load(cx);
  }

  load(cx) {
    const { cwd, on, file } = this.from;
    if (!cwd) { this.error = "There is no folder here to list"; return; }
    this.loading = true;
    cx.spawn(async (cx) => {
      const got = await list(cwd, on);
      this.loading = false;
      if (got.error) this.error = got.error;
      else {
        this.root = got.root; this.on = on; this.cut = got.cut;
        this.project = `${on ?? ""}\n${got.root}`;
        this.lately = recent(this.project); this.late = new Set(this.lately);
        this.ix = this.pool = match.index(got.paths);
        this.current = file?.startsWith(`${got.root}/`) ? file.slice(got.root.length + 1) : null;
        this.show();
        if (this.cut && match.parse(this.input.value()).terms.length) this.ask(cx); // typed while listing
      }
      cx.notify();
    });
  }

  // The rows for what the field says, from what is at hand.
  show() {
    const q = match.parse(this.input.value()), ix = q.terms.length ? this.pool : this.ix;
    this.rows = []; this.total = 0;
    if (!ix) return;
    const row = (path, pieces) => {
      const b = path.lastIndexOf("/") + 1;
      return { path, dir: path.slice(0, Math.max(0, b - 1)), pieces: pieces ?? [{ text: path.slice(b), hit: false }], late: this.late.has(path) };
    };
    if (q.terms.length) {
      const found = match.rank(ix, q.terms, match.SHOWN, this.late);
      this.rows = found.rows.map((i) => row(ix.paths[i], match.pieces(ix, i, q.terms)));
      this.total = found.total;
      return;
    }
    // Nothing typed: recent files, then the rest by name. A lone ":12" means the editor's file first;
    // otherwise that file is left out (Enter goes back to the previous one).
    const head = q.line && this.current ? [this.current] : [];
    head.push(...this.lately.filter((p) => p !== this.current && (this.cut || ix.paths.includes(p))));
    const seen = new Set(head);
    for (let i = 0; i < ix.paths.length && head.length < match.SHOWN; i++) if (!seen.has(ix.paths[i])) head.push(ix.paths[i]);
    this.rows = head.map((p) => row(p));
    this.total = ix.paths.length;
  }

  typed(cx) {
    this.at = 0;
    this.scroll.scroll_to_item(0);
    this.show();
    if (!this.cut) return;
    const turn = ++this.turn;
    cx.timer.after(TYPE_AFTER, (cx) => { if (turn === this.turn) this.ask(cx); });
  }

  // Too many files to list: the machine lists those matching every word. One query at a time.
  ask(cx) {
    if (this.asking) { this.again = true; return; }
    const q = match.parse(this.input.value());
    if (!q.terms.length) { this.pool = this.ix; this.more = false; this.show(); return cx.notify(); }
    this.asking = true;
    cx.spawn(async (cx) => {
      const got = await list(this.root, this.on, q.terms.map(match.pattern));
      this.asking = false;
      this.error = got.error ?? null;
      if (!got.error) { this.pool = match.index(got.paths); this.more = got.cut; }
      this.show();
      this.at = Math.min(this.at, Math.max(0, this.rows.length - 1));
      cx.notify();
      if (this.again) { this.again = false; this.ask(cx); }
    });
  }

  move(by) {
    const n = this.rows.length;
    if (!n) return;
    this.at = (this.at + by + n) % n;
    this.scroll.scroll_to_item(this.at);
  }

  pick(r) {
    if (!r || !this.root || this.gone) return;
    this.gone = true; // a double click or a second Enter must not open it twice (ranch-tabs would pin it)
    closeOverlay(this.overlay);
    remember(this.project, r.path);
    const q = match.parse(this.input.value()), column = Math.max(0, (q.column ?? 1) - 1);
    setShared("ranch-tabs.open", {
      tab: this.from.tab, path: `${this.root}/${r.path}`, on: this.on ?? null, at: Date.now(),
      select: q.line ? { line: q.line, start: column, end: column } : null,
    });
    run("ranch-tabs.open-file");
  }

  status(q) {
    if (this.error) return this.error;
    if (this.loading) return "Reading the files…";
    if (!this.ix) return "";
    if (!q.terms.length) return this.cut ? `More than ${num(match.MOST)} files: type to have ${this.on ?? "this computer"} look for one` : count(this.total, "file", "files");
    if (this.cut && this.asking) return "Looking…";
    if (!this.rows.length) return "No file matches";
    if (this.cut && this.more) return `More than ${num(match.MOST)} match: type more`;
    return this.total > this.rows.length ? `The best ${num(this.rows.length)} of ${count(this.total, "match", "matches")}` : count(this.total, "match", "matches");
  }

  row(t, r, i) {
    return h_flex().id(`gtf-${i}`).flex_none().h(ROW).mx(4).px(10).gap(10).items_center().rounded(7).cursor_pointer()
      .when(i === this.at, (el) => el.bg(t.hover))
      .hover((s) => s.bg(t.hover))
      .on_click(() => this.pick(r))
      .child(h_flex().flex_none().max_w(360).overflow_hidden().text_color(t.foreground)
        .children(r.pieces.map((p) => div().flex_none().whitespace_nowrap().when(p.hit, (d) => d.text_color(t.accent).font_semibold()).child(hard(p.text)))))
      .child(div().flex_1().min_w(0).truncate().text_size(11.5).text_color(t.dim).child(r.dir))
      .when(r.late, (el) => el.child(div().flex_none().text_size(11).text_color(t.dim).child("recent")));
  }

  render(cx) {
    fieldKeys.watch(MOD, cx);
    const t = theme(), rows = this.rows, q = match.parse(this.input.value()), says = this.status(q);
    this.at = Math.max(0, Math.min(this.at, rows.length - 1));
    const name = this.root ? `${this.root.split("/").pop() || this.root}${this.on ? ` on ${this.on}` : ""}` : "";
    return v_flex().id(MOD).track_focus(this.handle).w_full().min_h(0).p(18).gap(10).bg(t.popover).text_size(13)
      .on_key_down((e) => { if (e.key === "escape") closeOverlay(this.overlay); })
      .child(h_flex().items_center().gap(8)
        .child(div().flex_none().text_size(15).font_semibold().text_color(t.foreground).child("Go to File"))
        .child(div().flex_1().min_w(0).truncate().text_size(12).text_color(t.dim).child(name))
        .child(div().flex_none().text_size(11).text_color(t.dim).child("Esc")))
      .child(h_flex().h(36).flex_none().px(10).gap(8).items_center().rounded(9).border_1().border_color(t.accent).bg(t.background)
        .child(svg("mods/workspace-chrome/search.svg").size(15).flex_none().text_color(t.dim))
        .child(Input.new(this.input).flex_1().h_full().text_size(12.8).text_color(t.foreground))
        .when(Boolean(q.line), (el) => el.child(div().flex_none().text_size(11).text_color(t.dim).child(`line ${num(q.line)}`))))
      .when(rows.length > 0, (el) => el.child(v_flex().id("gtf-list").flex_none().h(Math.min(rows.length, TALL) * ROW).overflow_y_scrollbar().track_scroll(this.scroll)
        .children(rows.map((r, i) => this.row(t, r, i)))))
      .child(h_flex().flex_none().px(4).gap(10).text_size(11).text_color(this.error ? t.blocked : t.dim)
        .child(div().flex_1().min_w(0).truncate().child(says))
        .child(div().flex_none().text_color(t.dim).child("name:12 goes to a line")));
  }
}
