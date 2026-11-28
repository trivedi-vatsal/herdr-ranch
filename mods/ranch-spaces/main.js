// The ranch sidebar's spaces, grouped into folders (docs/spaces.md). Based on Herdr's `spaces` mod
// (0.1.16, Apache-2.0): see NOTICE at the repository root. The menu and the naming dialog are
// this mod again, opened as overlays with props.

import { View, div, svg } from "gpui-kit";
import { v_flex, h_flex, ScrollHandle } from "gpui-base";
import { spaces, machines, panes, agents, run, openOverlay, exec, theme, shared, setShared, watchFolder, window, layout, props, home, nextCommand, notify, checking } from "herdr";
import * as model from "./model.js";
import * as rows from "./rows.js";
import * as stacks from "./stacks.js";
import * as store from "./store.js";
import * as external from "./external-apps.js";
import Menu, { naming, here, newSpaceIn } from "./menu.js";
import Naming from "./naming.js";

const MOD = "ranch-spaces";
const INDENT = 14; // a folder's rows
const BEFORE_ZONE = 8; // top of a folder header that means "before it" to a dragged space
const RAIL = 32;
const SIDE_MIN = 48; // a name and its git tail never shrink below this
const SETTLE = 1500; // a new space waits this long at most for its git before it's placed
const QUIET = 5000; // a machine's layout ready this long: its missing spaces are closed
const FALLBACK = 60000; // git looked at again this often while the window is in front
const AT_ONCE = 6; // places looked at together (open files and the core's exec limit)
const STACK_POLL = 15000, STACK_FIND = 300000;
// A stored colour name on an avatar (the same in every mod that draws them).
const MARK = { ansi6: "#22a99a", ansi3: "#e3814f", ansi4: "#5b8def", ansi5: "#8b7cf6", ansi2: "#3fae6a", ansi1: "#d9649a" };

function node(n, id) {
  if (n?.id === id) return n;
  for (const c of n?.children ?? []) { const f = node(c, id); if (f) return f; }
  return null;
}
// The rail goes by the sidebar's width (ranch-agents collapses it; dragging its edge does too).
const narrow = () => (node(layout(), "sidebar")?.size?.px ?? Infinity) < 160;
// Where a space is now: its first terminal's live folder, else where it was made.
function place(s, ps) {
  const tabs = new Set((s.tabs ?? []).map((c) => c.id));
  return ps.find((p) => tabs.has(p.tab) && p.cwd)?.cwd || s.folder;
}
const where = (s, ps) => JSON.stringify([s.machine ?? null, place(s, ps)]);
const ready = () => machines().every((k) => k.layout === "ready");
// Both runs finished (a place keeps its slot until both are done); the first failure throws.
async function both(a, b) {
  const done = await Promise.allSettled([a, b]);
  const failed = done.find((d) => d.status === "rejected");
  if (failed) throw failed.reason;
  return done.map((d) => d.value);
}
const glyph = (status) => (status === "blocked" || status === "done" ? "●" : "·");
const tone = (t, status) => t[status] ?? t.unknown;
// A mark on another, ringed in the row's colour.
const cutout = (el, selected, t, radius) => {
  const ring = div().rounded(radius).p(1).child(el);
  return div().rounded(radius).bg(t.chrome).child(selected ? ring.bg(t.selected) : ring);
};
const railCell = (el) => h_flex().flex_none().justify_center().child(el);
const chrome = (name) => `mods/workspace-chrome/${name}.svg`;

export default class Spaces extends View {
  init(_props, cx) {
    const p = props();
    const Other = p?.menu ? Menu : p?.naming ? Naming : null;
    if (Other) {
      this.other = new Other();
      this.other.init(cx);
      return;
    }
    this.git = {}; // where -> { name, branch, ahead, behind, repo, top, linked } | null (not a repo)
    this.checked = {}; // where -> when last looked at
    this.unsure = new Set(); // wheres git couldn't answer for
    this.pending = new Set(); // wheres to look at next
    this.busy = {}; // pane -> an agent working or a program over its shell
    this.at = {}; // space -> its where at the last look
    this.watching = new Map(); // local repo -> its folder watch
    this.initial = new Set(spaces().map((s) => s.id)); // shown at once; later ones wait for git
    this.born = {}; // space -> first seen
    this.last = {}; // space -> its project key when last known (rows.sync)
    this.readySince = {}; // machine -> since when its layout is ready
    this.keys = {}; // space -> project key, for the menu
    this.movedAt = 0; // last space.move batch, while the order is off
    this.drag = null; // pressed: { kind: "space" | "folder", id, kids?, fixed?, row?, on }
    this.over = null; // where it'd land: { on: "space" | "folder" | "end", id?, folder?, pos? }
    this.hot = null; // the stack button under the pointer
    this.hotFolder = null; // the folder header under the pointer (its + shows)
    this.scroll = ScrollHandle.new();
    this.activeAt = -1; // the active row's index among the list's children
    this.stackLists = {}; // machine ("" here) -> { ddev, compose }
    this.listAt = {};
    this.listing = new Set();
    this.stackFiles = {}; // JSON [machine, folder] -> { at, found }
    this.finding = new Set();
    this.acting = {}; // stack id -> "starting" | "stopping"
    cx.spawn(async (cx) => {
      for (;;) {
        this.command(await nextCommand());
        cx.notify();
      }
    });
    if (checking()) return;
    this.pollStacks(cx, true);
    cx.timer.every(2000, (cx) => this.pollStacks(cx));
    cx.timer.every(250, (cx) => this.tick(cx));
  }

  command(name) {
    if (name === "new-folder") naming({ title: "New folder", on: here() });
    else if (name === "fold-all" || name === "unfold-all") store.change((m) => model.folders(m).forEach((f) => model.setFolded(m, f.id, name === "fold-all")));
  }

  settled(w, ps, now) {
    return where(w, ps) in this.git || now - (this.born[w.id] ??= now) > SETTLE;
  }

  tick(cx) {
    const now = Date.now(), sp = spaces(), ps = panes();
    const due = this.due(now, sp, ps);
    if (due.size) this.refreshGit(due, cx);
    // Redraw while a new space waits, or a reorder is to be tried again.
    if (sp.some((w) => !this.settled(w, ps, now)) || (this.movedAt && now - this.movedAt >= 1000)) cx.notify();
  }

  // ---- git ----

  // Places whose git could have changed: new ones, a space that moved there, where a terminal just
  // went idle (its whole repo), and, while the window is in front, repos due their fallback.
  due(now, sp, ps) {
    const at = {};
    for (const s of sp) at[s.id] = where(s, ps);
    const keys = new Set(Object.values(at).filter((k) => JSON.parse(k)[1]));
    for (const k of Object.keys(this.git)) if (!keys.has(k)) { delete this.git[k]; delete this.checked[k]; this.unsure.delete(k); }
    const repos = new Set(Object.values(this.git).filter(Boolean).map((g) => g.repo));
    for (const [repo, w] of this.watching) if (!repos.has(JSON.stringify([null, repo]))) { this.watching.delete(repo); w.cancel(); }
    const due = new Set([...keys].filter((k) => !(k in this.git)));
    for (const [id, k] of Object.entries(at)) if (this.at[id] && this.at[id] !== k && keys.has(k)) due.add(k);
    this.at = at;
    const spaceOf = {};
    for (const s of sp) for (const t of s.tabs) spaceOf[t.id] = s.id;
    const busy = {};
    for (const p of ps) {
      if (!p.terminal || !spaceOf[p.tab]) continue;
      busy[p.pane] = p.status === "working" || !(p.program?.shell || p.program?.agent);
      if (this.busy[p.pane] && !busy[p.pane]) this.sameRepo(at[spaceOf[p.tab]], keys).forEach((k) => due.add(k));
    }
    this.busy = busy;
    if (window()?.active) for (const k of keys) if ((this.git[k] || this.unsure.has(k)) && now - (this.checked[k] ?? 0) > FALLBACK) due.add(k);
    return due;
  }

  sameRepo(key, keys) {
    const repo = this.git[key]?.repo;
    return [key, ...(repo ? [...keys].filter((k) => this.git[k]?.repo === repo) : [])];
  }

  // One batch at a time, each place once however often it was asked for meanwhile.
  refreshGit(keys, cx) {
    for (const k of keys) this.pending.add(k);
    if (this.refreshing) return;
    this.refreshing = true;
    cx.spawn(async (cx) => {
      while (this.pending.size) {
        const batch = [...this.pending];
        this.pending.clear();
        let next = 0;
        await Promise.all(Array.from({ length: Math.min(AT_ONCE, batch.length) }, async () => {
          while (next < batch.length) await this.check(batch[next++], cx);
        }));
      }
      this.refreshing = false;
      cx.notify();
    });
  }

  async check(key, cx) {
    const [on, cwd] = JSON.parse(key);
    const git = (...args) => exec("git", args, { cwd, on });
    this.checked[key] = Date.now();
    this.unsure.delete(key);
    try {
      // Ref-only reads: no worktree scan. Two runs: a folder name may hold a newline.
      const [top, common] = await both(git("rev-parse", "--path-format=absolute", "--show-toplevel"), git("rev-parse", "--path-format=absolute", "--git-common-dir"));
      const bad = top.code !== 0 ? top : common.code !== 0 ? common : null;
      if (bad) {
        // Only git's own "no" is remembered; anything else is asked again later.
        if (/not a git repository/i.test(bad.stderr)) this.git[key] = null;
        else { this.unsure.add(key); this.git[key] ??= null; }
        return;
      }
      const t = top.stdout.replace(/\n$/, ""), repo = common.stdout.replace(/\n$/, "");
      const [branch, counts] = await both(git("symbolic-ref", "-q", "HEAD"), git("rev-list", "--left-right", "--count", "HEAD...@{upstream}"));
      const [ahead, behind] = counts.code === 0 ? counts.stdout.trim().split(/\s+/).map(Number) : [0, 0];
      this.git[key] = {
        name: rows.repoName(repo), branch: branch.code === 0 ? branch.stdout.trim().replace(/^refs\/heads\//, "") : "(detached)",
        ahead, behind, repo: JSON.stringify([on, repo]), top: t, linked: repo !== `${t}/.git`,
      };
      if (!on) this.watch(repo, cx);
    } catch {
      this.git[key] ??= null;
      this.unsure.add(key);
    }
  }

  // A local repo's git folder changed (a commit or checkout made elsewhere): look again.
  watch(repo, cx) {
    if (this.watching.has(repo)) return;
    let w = watchFolder(repo);
    this.watching.set(repo, w);
    const mine = JSON.stringify([null, repo]);
    cx.spawn(async (cx) => {
      try {
        for (;;) {
          await w;
          if (this.watching.get(repo) !== w) return;
          const keys = Object.keys(this.git).filter((k) => this.git[k]?.repo === mine);
          if (!keys.length) break;
          this.refreshGit(keys, cx);
          w = watchFolder(repo);
          this.watching.set(repo, w);
        }
      } catch {}
      if (this.watching.get(repo) === w) this.watching.delete(repo);
    });
  }

  // ---- containers ----

  // Each shown machine's lists, and project folders not looked in lately; only while the window is
  // in front unless `force` (at start, after a start or stop).
  pollStacks(cx, force = false) {
    if (!force && !window()?.active) return;
    const now = Date.now(), ps = panes(), on = new Set();
    for (const s of spaces()) {
      const m = s.machine ?? null;
      on.add(m);
      const folder = this.git[where(s, ps)]?.top ?? place(s, ps);
      if (!folder || stacks.tooWide(folder, m ? "/home" : home())) continue;
      const k = JSON.stringify([m, folder]);
      if (this.finding.has(k) || now - (this.stackFiles[k]?.at ?? 0) < STACK_FIND) continue;
      this.finding.add(k);
      cx.spawn(async (cx) => {
        const r = await exec("sh", ["-c", stacks.FIND, "sh", folder], { on: m, timeout: 15000 }).catch(() => null);
        // Couldn't look: keep what was found, look again next time.
        if (r?.code === 0) this.stackFiles[k] = { at: Date.now(), found: stacks.readFound(r.stdout, folder.replace(/\/+$/, "")) };
        this.finding.delete(k);
        cx.notify();
      });
    }
    for (const m of on) {
      const k = m ?? "";
      if (this.listing.has(k) || (!force && now - (this.listAt[k] ?? 0) < STACK_POLL)) continue;
      this.listing.add(k);
      this.listAt[k] = now;
      cx.spawn(async (cx) => {
        // A program that isn't there answers null for its part.
        const ask = (cmd, args, read) => exec(cmd, args, { on: m, timeout: 20000 }).then((r) => (r.code === 0 ? read(r.stdout) : null), () => null);
        const [ddev, compose] = await Promise.all([
          ask("ddev", ["list", "--json-output"], stacks.readDdev),
          ask("docker", ["compose", "ls", "--all", "--format", "json"], stacks.readCompose),
        ]);
        this.stackLists[k] = { ddev, compose };
        this.listAt[k] = Date.now();
        this.listing.delete(k);
        cx.notify();
      });
    }
  }

  stacksOf(w, folder) {
    const m = w.machine ?? null;
    return folder ? stacks.stacksFor(folder, m ? "/home" : home(), this.stackLists[m ?? ""], this.stackFiles[JSON.stringify([m, folder])]?.found) : [];
  }

  // Starts or stops stacks one after another, asking again what runs after each.
  runStacks(op, list, on, cx) {
    const todo = list.filter((s) => !this.acting[s.id]);
    for (const s of todo) this.acting[s.id] = op === "start" ? "starting" : "stopping";
    if (!todo.length) return;
    cx.notify();
    cx.spawn(async (cx) => {
      for (const s of todo) {
        const [cmd, args] = stacks.command(op, s);
        // Starting pulls images the first time: all the time exec allows.
        const r = await exec(cmd, args, { on, cwd: s.dir, timeout: 600000 }).catch((e) => ({ code: -1, stdout: "", stderr: String(e?.message ?? e) }));
        delete this.acting[s.id];
        if (r.code !== 0) notify({ title: `Couldn't ${op} ${store.stack(s)}`, body: (r.stderr.trim() || r.stdout.trim()).split("\n").slice(-6).join("\n") || `${op} failed (${r.code})`, level: "error" });
        this.listAt[on ?? ""] = 0;
        // Brought up for the first time: its compose stack has a name now.
        if (s.kind === "compose" && !s.project) for (const k of Object.keys(this.stackFiles)) if (JSON.parse(k)[0] === on) this.stackFiles[k].at = 0;
        this.pollStacks(cx, true);
        cx.notify();
      }
    });
  }

  // The menu's hand-offs: open a project in an app, start/stop a stack, open a site.
  takeRequests(cx) {
    // Taken in a task, not mid-render; only one copy gets each.
    if (store.waiting("open")) cx.spawn(async () => {
      await null;
      const r = store.take("open");
      const done = r && await external.open(r.app, r);
      if (done?.error) notify({ title: done.title, body: done.error, level: "error" });
    });
    if (store.waiting("stack")) cx.spawn(async (cx) => {
      await null;
      const r = store.take("stack");
      if (r?.op === "site") { if (!r.on && /^https?:\/\/[^/\s]+/i.test(r.url ?? "")) cx.open_url(r.url); }
      else if (r) this.runStacks(r.op, r.stacks, r.on ?? null, cx);
    });
  }

  // ---- the model ----

  // Rows for every space, the model brought up to date, the drawn tree, and the real order synced.
  arrange(sp, ps, now) {
    const list = sp.map((w, i) => {
      const at = where(w, ps), g = this.git[at] ?? null, dir = place(w, ps);
      return { w, i, g, dir: g?.top ?? dir, known: at in this.git, settled: this.settled(w, ps, now), key: rows.projectKey(w, g, at, dir, home()) };
    });
    this.keys = Object.fromEntries(list.map((r) => [r.w.id, r.key]));
    for (const k of machines()) {
      if (k.layout === "ready") this.readySince[k.name ?? ""] ??= now;
      else delete this.readySince[k.name ?? ""];
    }
    const ids = sp.map((w) => w.id), listed = new Set(sp.map((w) => w.machine ?? ""));
    const gone = (id) => {
      const on = model.machineOf(id) ?? "";
      return !ids.includes(id) && listed.has(on) && now - (this.readySince[on] ?? Infinity) > QUIET;
    };
    // `herdr-app check` loads this for real: it mustn't write or reorder.
    const live = !checking();
    const m = store.change((m) => { this.last = rows.sync(m, list, this.last, now, gone); }, live);
    const top = rows.tree(m, list);
    const goal = rows.target(top, ids, model.machineOf);
    if (goal.every((id, i) => id === ids[i])) this.movedAt = 0;
    else if (live && now - this.movedAt >= 1000 && ready()) {
      for (const mv of rows.moves(ids, goal)) run("space.move", mv);
      this.movedAt = now;
    }
    return { m, top };
  }

  menu(kind, target = {}) {
    openOverlay({ mod: MOD, kind: "popup", width: 236, height: 560, props: { menu: kind, target, keys: this.keys } });
  }

  // ---- drag and drop ----

  aim(next, cx) {
    if (JSON.stringify(next) === JSON.stringify(this.over)) return;
    this.over = next;
    cx.notify();
  }

  // The button went up on a row: a drop where aimed, else a click on what was pressed.
  release(cx, click) {
    const d = this.drag, o = this.over;
    this.drag = this.over = null;
    if (d && o) store.change((m) => {
      if (d.kind === "folder") return model.moveFolder(m, d.id, o.on === "end" ? {} : { [o.pos]: o.id });
      const dest = o.on === "end" ? { folder: null }
        : o.on === "space" ? { folder: o.folder, [o.pos]: o.id }
        : o.pos === "into" ? { folder: o.id, start: true }
        : { folder: null, [o.pos]: o.id };
      model.file(m, d.id, dest, { kids: d.kids, keys: this.keys });
    });
    else if (d && click) click(d);
    cx.notify();
  }

  line(t, edge, inset) {
    const el = div().absolute().left(inset).right(0).h(2).rounded(1).bg(t.accent);
    return edge === "top" ? el.top(0) : el.bottom(0);
  }

  // ---- drawing ----

  // The list's children (headers and rows), with `reveal` on what to scroll to for the active space.
  items(m, top, t, rail, now, ps) {
    const shown = (r) => this.initial.has(r.w.id) || this.settled(r.w, ps, now);
    const name = store.folderName(m);
    const out = [];
    const block = (n, f, closes) => {
      const kids = n.kids.filter(shown);
      [n.r, ...kids].forEach((r, j) => {
        const at = { node: n.r.w.id, kids: n.kids.map((k) => k.w.id), folder: f?.id ?? null, first: j === 0, last: j === kids.length, closes: closes && j === kids.length };
        out.push({ el: rail ? this.compact(r, t) : this.row(r, j > 0, t, at), reveal: r.w.active });
      });
    };
    for (const e of top) {
      if (!e.f) { if (shown(e.r)) block(e, null, false); continue; }
      const members = e.members.filter((n) => shown(n.r));
      const inside = members.flatMap((n) => [n.r.w, ...n.kids.filter(shown).map((k) => k.w)]);
      const label = name(e.f);
      out.push({ el: rail ? this.folderCell(e.f, label, inside, t) : this.folderRow(e.f, label, inside, t), reveal: e.f.folded && inside.some((w) => w.active) });
      if (e.f.folded) continue;
      if (!members.length) { if (!rail) out.push({ el: this.emptyRow(e.f, t) }); continue; }
      members.forEach((n, j) => block(n, e.f, j === members.length - 1));
    }
    return out;
  }

  // A space's row. `tree`: a worktree drawn under its main space. `at`: { node (the space it's drawn
  // under, or itself), kids, folder, first/last of its node's rows, closes (last row of its folder) }.
  row({ w, g, dir, stacks: own }, tree, t, at) {
    const d = this.drag, o = this.over;
    const aimed = o?.on === "space" && o.id === at.node;
    const inset = at.folder ? INDENT : 0;
    const color = (shared("space.colors") ?? {})[w.id] ?? "ansi6";
    const mine = agents().filter((a) => a.space === w.id);
    const unread = shared("agents.unread") ?? {};
    const urgent = ["blocked", "done", "working"].find((st) => mine.some((a) => (a.status === "idle" && unread[a.address] ? "done" : a.status) === st)) ?? "idle";
    const label = store.space(w.name);
    const badge = mine.length > 0 && this.badge(mine.length, urgent, w.active, t, tree);
    const kinds = [["stack", own.filter((s) => !s.dev)], ["dev", own.filter((s) => s.dev)]].filter(([, l]) => l.length);
    return v_flex().relative().id(`space-${w.id}`).pl(8 + inset).pr(8).h(tree ? 28 : 30).flex_none().justify_center().rounded(8)
      .when(w.active, (el) => el.bg(t.selected))
      .when(!w.active, (el) => el.hover((s) => s.bg(t.hover)))
      .when(Boolean(o) && d?.kind === "space" && d.id === at.node, (el) => el.opacity(0.5))
      .when(aimed && o.pos === "before" && at.first, (el) => el.child(this.line(t, "top", inset)))
      .when(aimed && o.pos === "after" && at.last, (el) => el.child(this.line(t, "bottom", inset)))
      .when(o?.on === "folder" && o.pos === "after" && at.closes && o.id === at.folder, (el) => el.child(this.line(t, "bottom", 0)))
      .on_mouse_down("left", () => {
        // A worktree row stays under its main space: clicked, never dragged.
        this.drag = { kind: "space", id: at.node, kids: at.kids, fixed: tree, row: w.id, on: w.machine ?? null };
        this.over = null;
      })
      .on_mouse_move((e, cx) => {
        const d = this.drag;
        if (!d) return;
        const pos = at.first && (e.local_position?.y ?? 0) < (e.bounds?.height ?? 0) / 2 ? "before" : "after";
        let next = null;
        if (d.on !== (w.machine ?? null)) next = null;
        else if (d.kind === "folder") {
          // Beside a loose space; after the folder of a filed one.
          if (!at.folder) next = { on: "space", id: at.node, folder: null, pos };
          else if (at.folder !== d.id) next = { on: "folder", id: at.folder, pos: "after" };
        } else if (!d.fixed && d.id !== at.node) next = { on: "space", id: at.node, folder: at.folder, pos };
        this.aim(next, cx);
      })
      .on_mouse_up("left", (_e, cx) => this.release(cx, (d) => { if (d.row === w.id) run("space.select", { id: w.id }); }))
      .on_mouse_down("right", () => this.menu("space", {
        id: w.id, git: g ? (g.linked ? "linked" : "main") : null, nested: tree, kids: tree ? [] : at.kids,
        open: !w.machine && dir ? { path: dir, dir: true, on: null } : null,
        stacks: own.map((s) => ({ ...s, acting: this.acting[s.id] ?? null })), local: !w.machine,
      }))
      .child(h_flex().gap(9).items_center()
        .when(tree, (el) => el.pl(22).child(svg(chrome("branch")).size(13).flex_none().text_color(t.dim)).when(Boolean(badge), (el) => el.child(badge)))
        .when(!tree, (el) => el.child(div().relative().size(18).flex_none()
          .child(h_flex().size_full().rounded(5).bg(color.startsWith("#") ? color : (MARK[color] ?? t[color])).items_center().justify_center()
            .text_size(10.5).font_bold().text_color("#ffffff").child(rows.avatar(label)))
          .when(Boolean(badge), (el) => el.child(badge))))
        .child(div().flex_initial().min_w(SIDE_MIN).truncate().text_color(t.foreground).child(label))
        .child(g ? this.gitTail(g, tree, w.name, t) : div().flex_1())
        .children(kinds.map(([key, list]) => this.stackButton(w, list, t, key))));
  }

  // Agent sessions on the avatar's corner (inline beside a worktree row's branch icon), in the most
  // urgent agent's colour; a ring when all are idle.
  badge(n, status, selected, t, inline) {
    const loud = status !== "idle";
    const el = h_flex().h(11).min_w(11).px(n > 9 ? 2 : 0).rounded(6)
      .when(loud, (el) => el.bg(tone(t, status)))
      .when(!loud, (el) => el.border_1().border_color(t.dim))
      .items_center().justify_center().text_size(8.5).font_semibold().text_color(loud ? t.chrome : t.foreground).child(String(n));
    return div().when(!inline, (el) => el.absolute().top(-5).right(-6)).when(inline, (el) => el.ml(-6)).flex_none().child(cutout(el, selected, t, 7));
  }

  gitTail(g, tree, name, t) {
    const { repo, branch } = rows.tail(g, tree, name);
    const text = [repo && store.repo(repo), branch && store.branch(branch)].filter(Boolean).join(" · ");
    return h_flex().flex_auto().min_w(text ? SIDE_MIN : 0).gap(5).justify_end().items_center().text_size(11.5).text_color(t.dim)
      .when(Boolean(text), (el) => el.child(div().min_w(0).truncate().child(text)))
      .when(g.ahead > 0, (el) => el.child(div().flex_none().text_color(t.ansi2).child(`↑${g.ahead}`)))
      .when(g.behind > 0, (el) => el.child(div().flex_none().text_color(t.ansi1).child(`↓${g.behind}`)));
  }

  // One button for a row's stacks of a kind ("stack" or "dev"): glyph for what, dot for how, a
  // spinner while busy, play/stop on hover. Click stops what runs, else starts all.
  stackButton(w, own, t, key) {
    const state = stacks.overall(own, this.acting);
    const up = own.filter((s) => s.state !== "stopped");
    const op = up.length ? "stop" : "start";
    const me = `${w.id}:${key}`;
    const hot = this.hot === me && state !== "busy";
    const dot = { running: t.ansi2, partial: t.ansi3 }[state];
    const glyph = key === "dev" ? `mods/${MOD}/devcontainer.svg` : own.every((s) => s.kind === "ddev") ? `mods/${MOD}/site.svg` : "icons/docker.svg";
    const says = own.map((s) => `${store.stack(s)}: ${this.acting[s.id] ?? (s.state === "partial" ? "partly running" : s.state)}`).join(", ");
    const icon = state === "busy" ? svg(chrome("spinner")).size(13).text_color(t.working).spin(900)
      : hot ? svg(`mods/${MOD}/${op === "stop" ? "stop" : "play"}.svg`).size(12)
      : div().relative().size(14).child(svg(glyph).size(14).text_color(dot ? t.muted : t.dim))
        .when(Boolean(dot), (el) => el.child(div().absolute().bottom(-3).right(-2).child(cutout(div().size(6).rounded(3).bg(dot), w.active, t, 4))));
    return h_flex().id(`${key}-${w.id}`).size(20).ml(-4).mr(-4).flex_none().rounded(5).items_center().justify_center().text_color(t.foreground)
      .when(hot, (el) => el.bg(t.raised))
      .tooltip(state === "busy" ? says : `${says}. Click to ${op}.`)
      .on_hover((on, cx) => {
        const next = on ? me : this.hot === me ? null : this.hot;
        if (next !== this.hot) { this.hot = next; cx.notify(); }
      })
      // Its own press: the row's would start a drag.
      .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
      .on_click((_e, cx) => {
        cx.stop_propagation();
        if (state !== "busy") this.runStacks(op, op === "stop" ? up : own, w.machine ?? null, cx);
      })
      .child(icon);
  }

  // Click folds, drag reorders, a space dropped on it goes in (top edge: before it). Folded, it
  // shows how many spaces it holds and a dot when one needs you. Hovered, a + for a new space.
  folderRow(f, label, inside, t) {
    const d = this.drag, o = this.over;
    const aimed = o?.on === "folder" && o.id === f.id;
    const into = aimed && o.pos === "into";
    const urgent = f.folded ? ["blocked", "done"].find((s) => inside.some((w) => w.status === s)) : null;
    const active = f.folded && inside.some((w) => w.active);
    return h_flex().relative().id(`folder-${f.id}`).h(28).flex_none().px(8).gap(9).items_center().rounded(8)
      .text_color(active ? t.foreground : t.muted)
      .when(into, (el) => el.bg(t.selected))
      .when(!into, (el) => el.hover((s) => s.bg(t.hover)))
      .when(Boolean(o) && d?.kind === "folder" && d.id === f.id, (el) => el.opacity(0.5))
      .when(aimed && o.pos === "before", (el) => el.child(this.line(t, "top", 0)))
      .when(aimed && o.pos === "after" && f.folded, (el) => el.child(this.line(t, "bottom", 0)))
      .on_mouse_down("left", () => { this.drag = { kind: "folder", id: f.id, on: f.on }; this.over = null; })
      .on_mouse_move((e, cx) => {
        const d = this.drag;
        if (!d) return;
        const y = e.local_position?.y ?? 0, h = e.bounds?.height ?? 0;
        let next = null;
        if (d.on !== f.on) next = null;
        else if (d.kind === "folder") { if (d.id !== f.id) next = { on: "folder", id: f.id, pos: y < h / 2 ? "before" : "after" }; }
        else if (!d.fixed) next = { on: "folder", id: f.id, pos: y < BEFORE_ZONE ? "before" : "into" };
        this.aim(next, cx);
      })
      .on_mouse_up("left", (_e, cx) => this.release(cx, (d) => { if (d.kind === "folder" && d.id === f.id) this.fold(f); }))
      .on_mouse_down("right", () => this.menu("folder", { id: f.id }))
      .on_hover((on, cx) => {
        const next = on ? f.id : this.hotFolder === f.id ? null : this.hotFolder;
        if (next !== this.hotFolder) { this.hotFolder = next; cx.notify(); }
      })
      .child(h_flex().size(18).flex_none().items_center().justify_center().child(svg(chrome("folder")).size(14).flex_none().text_color(active ? t.muted : t.dim)))
      .child(div().flex_1().min_w(0).truncate().font_medium().child(label))
      .when(Boolean(urgent), (el) => el.child(div().flex_none().text_color(tone(t, urgent)).child(glyph(urgent))))
      .when(f.folded && inside.length > 0, (el) => el.child(div().flex_none().text_size(11.5).text_color(t.dim).child(String(inside.length))))
      .when(this.hotFolder === f.id && !d, (el) => el.child(h_flex().id(`folder-new-${f.id}`).size(18).mx(-3).flex_none().rounded(4).items_center().justify_center()
        .text_color(t.dim).hover((s) => s.bg(t.hover).text_color(t.foreground))
        .tooltip(f.on ? `New space in ${label}, on ${store.machine(f.on)}` : `New space in ${label}`)
        // Its own press: the row's would start a drag, and its release fold the folder.
        .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
        .on_click((_e, cx) => { cx.stop_propagation(); newSpaceIn(f); })
        .child(svg(chrome("plus")).size(12))))
      .child(svg(chrome(`chevron-${f.folded ? "right" : "down"}`)).size(11).flex_none().text_color(t.dim));
  }

  fold(f) {
    store.change((m) => model.setFolded(m, f.id, !f.folded));
  }

  // An open folder with nothing in it: somewhere to drop the first space.
  emptyRow(f, t) {
    const o = this.over;
    const aimed = o?.on === "folder" && o.id === f.id;
    return h_flex().relative().id(`folder-empty-${f.id}`).h(24).flex_none().pl(8 + INDENT + 27).pr(8).items_center().rounded(8).text_size(11.5).text_color(t.dim)
      .when(aimed && o.pos === "into", (el) => el.bg(t.selected))
      .when(aimed && o.pos === "after", (el) => el.child(this.line(t, "bottom", 0)))
      .on_mouse_move((_e, cx) => {
        const d = this.drag;
        if (!d) return;
        if (d.on !== f.on) this.aim(null, cx);
        else if (d.kind === "folder") this.aim(d.id === f.id ? null : { on: "folder", id: f.id, pos: "after" }, cx);
        else this.aim(d.fixed ? null : { on: "folder", id: f.id, pos: "into" }, cx);
      })
      .on_mouse_up("left", (_e, cx) => this.release(cx))
      .on_mouse_down("right", () => this.menu("folder", { id: f.id }))
      .child("No spaces");
  }

  // Under the list: a drop there goes last, out of every folder. Right-click: the root menu.
  tail(t) {
    return div().relative().id("spaces-tail").flex_1().min_h(18)
      .when(this.over?.on === "end", (el) => el.child(this.line(t, "top", 0)))
      .on_mouse_move((_e, cx) => { if (this.drag) this.aim(this.drag.fixed ? null : { on: "end" }, cx); })
      .on_mouse_up("left", (_e, cx) => this.release(cx))
      .on_mouse_down("right", () => this.menu("root"));
  }

  compact({ w, i }, t) {
    return railCell(h_flex().id(`space-${w.id}`).relative().w(RAIL).h(26).rounded(6).justify_center().items_center()
      .when(w.active, (el) => el.bg(t.selected))
      .when(!w.active, (el) => el.hover((s) => s.bg(t.hover)))
      .on_click(() => run("space.select", { id: w.id }))
      .child(div().text_color(w.active ? t.foreground : t.muted).child(String(i + 1)))
      .child(div().absolute().right(5).text_color(tone(t, w.status)).child(glyph(w.status))));
  }

  folderCell(f, label, inside, t) {
    const urgent = f.folded ? ["blocked", "done"].find((s) => inside.some((w) => w.status === s)) : null;
    const active = f.folded && inside.some((w) => w.active);
    return railCell(h_flex().id(`folder-${f.id}`).relative().w(RAIL).h(26).rounded(6).justify_center().items_center()
      .tooltip(f.folded && inside.length ? `${label} · ${inside.length}` : label)
      .when(active, (el) => el.bg(t.selected))
      .when(!active, (el) => el.hover((s) => s.bg(t.hover)))
      .on_click(() => this.fold(f))
      .on_mouse_down("right", () => this.menu("folder", { id: f.id }))
      .child(svg(chrome("folder")).size(13).flex_none().text_color(f.folded ? t.muted : t.dim))
      .when(Boolean(urgent), (el) => el.child(div().absolute().right(5).text_color(tone(t, urgent)).child(glyph(urgent)))));
  }

  render(cx) {
    if (this.other) return this.other.render();
    this.takeRequests(cx);
    const t = theme(), rail = narrow(), now = Date.now(), sp = spaces(), ps = panes();
    if (sp.length && ready() && !checking()) {
      const c = rows.colors(shared("space.colors") ?? {}, sp);
      if (c) setShared("space.colors", c);
    }
    const { m, top } = this.arrange(sp, ps, now);
    for (const e of top) for (const n of e.f ? e.members : [e]) for (const r of [n.r, ...n.kids]) r.stacks = this.stacksOf(r.w, r.dir);
    const items = this.items(m, top, t, rail, now, ps);
    if (!items.length && (sp.length || machines().some((k) => k.layout === "loading"))) items.push({ el: h_flex().id("spaces-loading").h(28).flex_none().px(rail ? 0 : 8).items_center().when(rail, (el) => el.justify_center()).text_size(12).text_color(t.dim).child(rail ? "…" : "Loading…") });
    // Bring the active space into view when it, or its place in the list, changes.
    this.activeAt = items.findIndex((p) => p.reveal);
    const active = sp.find((w) => w.active)?.id;
    if (active !== this.revealed || this.activeAt !== this.revealedAt) {
      this.revealed = active;
      this.revealedAt = this.activeAt;
      if (this.activeAt >= 0) this.scroll.scroll_to_item(this.activeAt);
    }
    const button = (id, icon) => div().id(id).size(26).flex_none().flex().items_center().justify_center().rounded(6).hover((s) => s.bg(t.hover).text_color(t.foreground)).child(svg(chrome(icon)).size(14));
    return v_flex().size_full().min_h(0).bg(t.chrome).text_size(13)
      .child(h_flex().id("spaces-head").h(31).pl(16).pr(10).items_center().justify_between().text_size(11.5).text_color(t.dim)
        .on_mouse_down("right", () => this.menu("root"))
        .when(rail, (el) => el.pl(0).pr(0).justify_center())
        .when(!rail, (el) => el.child(div().flex_1().child("Spaces"))
          .child(button("folder-new", "folder-plus").tooltip("New folder").on_click(() => naming({ title: "New folder", on: here() }))))
        .child(button("space-new", "plus").on_click(() => run("space.new"))))
      .child(v_flex().id("spaces-list").flex_1().min_h(0).px(rail ? 0 : 8).pb(4).overflow_y_scrollbar().mode("always").track_scroll(this.scroll)
        // Another block growing or the window resizing can push the active space out of view.
        .on_size_change((_size, cx) => { if (this.activeAt >= 0) { this.scroll.scroll_to_item(this.activeAt); cx.notify(); } })
        // A release outside the list never reaches it: leaving the list ends the drag.
        .on_hover((on, cx) => { if (!on && this.drag) { this.drag = this.over = null; cx.notify(); } })
        .on_mouse_up("left", (_e, cx) => { this.drag = this.over = null; cx.notify(); })
        .children([...items.map((p) => p.el), this.tail(t)]));
  }
}
