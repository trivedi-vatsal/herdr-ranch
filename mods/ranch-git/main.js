// The Git panel (docs/git-panel.md): the focused pane's repository as a graph, its refs, and
// what is uncommitted; stage, commit, fetch, pull, push. Files open as diffs in the tab's
// ranch-diff pane, or in the editor through ranch-tabs.
//
//   refresh() / read()  status, refs, stashes, numstats; the log only when something moved
//   act()               runs a request (ops.js), from a button here or left by a menu/dialog
//   head() graph() refs() detail() work()   drawing
//
// The same module is also the menu, dialogs and branch picker: init() hands those props off.

import { View, div, svg, PathBuilder } from "gpui-kit";
import { v_flex, h_flex, TextareaState, Textarea, Scrollbar, v_virtual_list, VirtualListScrollHandle } from "gpui-base";
import { spaces, panes, focused, exec, watchFolder, theme, settings, props, openOverlay, nextCommand, run, shared, setShared, layout, checking, window as app } from "herdr";
import Menu, { any, height } from "./menu.js";
import { Confirm, Naming } from "./dialogs.js";
import Picker from "./picker.js";
import * as ops from "./ops.js";
import * as hub from "./hub.js";
import * as git from "./git.js";
import * as checkout from "./checkout.js";
import { writeMessage } from "./write.js";
import { layout as lanes } from "./lanes.js";
import { rows as treeRows } from "./tree.js";

const MOD = "ranch-git", DIFF = "ranch-diff";
const ICON = (name) => `mods/${MOD}/${name}.svg`;
const CHROME = (name) => `mods/workspace-chrome/${name}.svg`;

const ROW = 26, LANE = 12, PAD = 9, LANES = 9;      // graph row height, lane width, left room, most lanes drawn
const AVATAR = 16, AGO = 28;                         // author circle, least width of the age column
const WORK = "WORK";                                 // key of the uncommitted row
const PAGE = 1000, MOST = 10000;                     // commits per "Load more", and the most read
const FILES = 300, INDENT = 12;                      // files drawn per list, tree indent
const TICK = 1500, HERE_EVERY = 15000, THERE_EVERY = 8000;
const HUB_EVERY = 60000, HUB_RUNNING = 15000, HUB_AGAIN = 600000;
const NOTE_FOR = 5000;

const short = (sha) => sha.slice(0, 7);
const base = (path) => path.slice(path.lastIndexOf("/") + 1);
const parent = (path) => (path.includes("/") ? path.slice(0, path.lastIndexOf("/")) : "");
const changed = (st) => new Set([...st.staged, ...st.unstaged].map((f) => f.path)).size;
const markColor = (t, mark) => (mark === "A" || mark === "U" ? t.ansi2 : mark === "D" || mark === "!" ? t.ansi1 : t.blocked);
const checkColor = (t, state) => (state === "fail" ? t.ansi1 : state === "running" ? t.blocked : t.ansi2);

// Whether the layout shows this mod's block: no hidden ancestor, every stack on its way.
// A copy not in the layout (a pane) counts as shown.
function visible() {
  const walk = (node, shown) => {
    if (!node || typeof node !== "object") return null;
    const here = shown && !node.hidden;
    if (node.content?.mod === MOD) return here;
    let found = null;
    for (const child of node.children ?? []) {
      const r = walk(child, here && (node.type !== "stack" || node.active === child.id));
      if (r) return true;
      if (r === false) found = false;
    }
    return found;
  };
  return walk(layout(), true) !== false;
}

export default class GitPanel extends View {
  init(_props, cx) {
    const p = props();
    const Other = p?.picker ? Picker : p?.menu ? Menu : p?.naming ? Naming : p?.confirm ? Confirm : null;
    if (Other) { this.other = new Other(); this.other.init(cx); return; }

    this.held = new Map();   // tab → last terminal location, kept while a mod pane has focus
    this.pending = {};       // localStorage writes, made in render (see remember())
    this.paths = new Map();  // graph line shapes, made once
    this.cost = 0;
    this.handle = cx.focus_handle();
    this.scroll = VirtualListScrollHandle.new();
    const view = localStorage.getItem("view");
    this.view = view === "changes" || view === "refs" ? view : "graph";
    this.tree = localStorage.getItem("tree") === "1";
    try { this.folded = JSON.parse(localStorage.getItem("folded") ?? "{}") ?? {}; } catch { this.folded = {}; }

    this.message = "";
    this.input = TextareaState.new({ placeholder: "Commit message" });
    this.input.set_auto_grow(1, 9);
    this.input.on("change", (_e, cx) => {
      const had = Boolean(this.message.trim());
      this.message = this.input.value();
      if (had !== Boolean(this.message.trim())) cx.notify();
    });
    this.input.on("submit", (e, cx) => { if (e?.secondary) this.commit(cx); }); // Enter is a new line; Cmd+Enter commits
    this.input.on("focus", (_e, cx) => { this.typing = true; cx.notify(); });
    this.input.on("blur", (_e, cx) => { this.typing = false; cx.notify(); });

    this.reset();
    if (checking()) return;
    cx.timer.every(TICK, (cx) => this.tick(cx));
    cx.spawn(async (cx) => {
      for (;;) {
        const c = await nextCommand();
        if (c === "refresh") { this.stale = true; this.refresh(cx); }
        else if (c === "fetch") this.ask({ op: "fetch" }, cx);
        else if (c === "pull") this.pull(cx);
        else if (c === "push") this.push(cx);
        else if (c === "write") this.generate(cx);
        else if (c === "branches") this.picker();
        cx.notify();
      }
    });
  }

  // The focused pane's folder and machine. A mod pane has no folder: keep its tab's last terminal's.
  location() {
    const space = spaces().find((s) => s.active), f = focused();
    const pane = f?.pane ? panes().find((p) => p.pane === f.pane) : null;
    if (pane?.mod && this.held.has(pane.tab)) return this.held.get(pane.tab);
    // A layout terminal block has no pane: its machine is its address's prefix.
    const on = f && f.pane === null ? (f.terminal?.includes("/") ? f.terminal.split("/")[0] : null) : space?.machine ?? null;
    const at = { cwd: pane?.cwd || f?.cwd || space?.folder, on };
    if (pane && !pane.mod) this.held.set(pane.tab, at);
    return at;
  }

  // localStorage is written in render: after an await it may answer for another copy.
  remember(name, value) { this.pending[name] = value; }

  reset() {
    this.context = null; this.root = null; this.on = null; this.common = null; this.state = null; this.error = null;
    this.status = git.parseStatus(""); this.heads = []; this.remotes = []; this.tags = []; this.stashes = []; this.remoteNames = [];
    this.stats = { staged: {}, unstaged: {} };
    this.commits = []; this.rows = []; this.width = 1; this.index = new Map(); this.pills = new Map();
    this.limit = PAGE; this.paged = null; this.more = false; this.stamp = null;
    this.sel = null; this.details = new Map(); this.empty = null; this.offer = null; this.note = null;
    this.stale = true; this.last = 0; this.hub = null; this.hubAt = 0; this.allTags = false;
    this.turn = (this.turn ?? 0) + 1; // ends the folder watch loops
    for (const w of this.watches ?? []) w?.cancel?.();
    this.watches = []; this.watching = null;
  }

  // Work started from render must wait a step: a notify inside the draw is refused.
  after(cx, body) { cx.spawn(async (cx) => { await null; await body(cx); }); }

  tick(cx) {
    const now = Date.now();
    if (app()?.active === false) { this.away = true; return; } // Herdr in the background: read nothing
    if (this.away) { this.away = false; this.stale = true; }
    if (!visible()) return;
    if (this.note && !this.note.error && now - this.note.at > NOTE_FOR) { this.note = null; cx.notify(); }
    if (now - this.last < this.cost * 4) return; // a slow repository is read less often
    if (this.stale || now - this.last > (this.on ? THERE_EVERY : HERE_EVERY)) this.refresh(cx);
    if (this.root && now - this.hubAt > (!this.hub ? HUB_AGAIN : this.hub.running ? HUB_RUNNING : HUB_EVERY)) this.readHub(cx);
  }

  // A change under the repository marks it stale. This machine only; a worktree's refs live in
  // its common git dir, watched too.
  watch(cx) {
    if (this.on || !this.root || this.watching === this.root) return;
    const turn = ++this.turn, dirs = [this.root]; // a new turn ends any older loops
    if (this.common && !this.common.startsWith(`${this.root}/`)) dirs.push(this.common);
    this.watching = this.root;
    dirs.forEach((dir, i) => cx.spawn(async () => {
      try {
        while (this.turn === turn) {
          this.watches[i] = watchFolder(dir);
          await this.watches[i];
          if (this.turn === turn) this.stale = true;
        }
      } catch { if (this.turn === turn) this.watching = null; } // the timer reads instead
    }));
  }

  refresh(cx) {
    const at = this.location(), key = JSON.stringify(at);
    if (key !== this.context) {
      this.reset();
      this.context = key;
      this.message = ""; this.input.set_value("");
    }
    if (this.loading) { this.again = true; return; }
    if (!at.cwd) { this.error = "No folder"; return; }
    const began = Date.now();
    this.loading = true; this.stale = false; this.last = began;
    cx.spawn(async (cx) => {
      try { await this.read(at.cwd, at.on, key, cx); }
      catch (e) { if (this.context === key) this.error = String(e?.message ?? e); }
      this.loading = false; this.cost = Date.now() - began;
      if (this.again) { this.again = false; this.stale = true; }
      if (this.context === key) this.watch(cx);
      cx.notify();
    });
  }

  async read(cwd, on, key, cx) {
    const at = await ops.probe(cwd, on);
    if (this.context !== key) return;
    if (!at) { this.reset(); this.context = key; this.stale = false; this.last = Date.now(); this.error = "Not a git repository"; return; }
    const ask = (args) => exec("git", [...git.READ, ...args], { cwd: at.root, on });
    const [status, refs, stashes, remotes, unstaged, staged] = await Promise.all([
      ask(git.statusArgs), ask(git.refArgs), ask(git.stashArgs), ask(["remote"]),
      ask(["diff", "--numstat", "-z", "--no-renames"]), ask(["diff", "--cached", "--numstat", "-z", "--no-renames"]),
    ]);
    if (status.code !== 0) throw new Error(status.stderr.trim() || "git status failed");
    if (this.context !== key) return;
    const st = git.parseStatus(status.stdout), dirty = st.staged.length + st.unstaged.length > 0;
    const limit = this.limit; // "Load more" may raise it meanwhile
    const stamp = `${git.hash(refs.stdout)}:${git.hash(stashes.stdout)}:${st.oid}:${st.branch}:${dirty}:${limit}`;
    const log = stamp !== this.stamp || at.root !== this.root ? await ask(git.logArgs(limit, Boolean(st.oid))) : null;
    if (this.context !== key) return;

    this.root = at.root; this.on = on; this.common = at.common; this.state = at.state; this.error = null;
    this.status = st;
    this.stats = { unstaged: git.parseNumstat(unstaged.stdout), staged: git.parseNumstat(staged.stdout) };
    this.remoteNames = remotes.stdout.split("\n").filter(Boolean);
    if (log) {
      const r = git.parseRefs(refs.stdout, this.remoteNames);
      this.heads = r.heads; this.remotes = r.remotes; this.tags = r.tags.sort((a, b) => b.time - a.time);
      this.stashes = git.parseStashes(stashes.stdout);
      this.history(log.code === 0 ? git.parseLog(log.stdout) : [], dirty, limit);
      this.stamp = stamp;
    }
    // Keep the selection only while it still exists.
    if (this.offer && this.offer.branch !== st.branch) this.offer = null;
    if (this.sel?.kind === "work" && !dirty && !this.offer) this.sel = null;
    if (this.sel?.kind === "commit" && !this.index.has(this.sel.sha)) this.sel = null;
    if (this.sel?.kind === "stash" && !this.stashes.some((s) => s.sha === this.sel.sha)) this.sel = null;
    this.sel ??= dirty ? { kind: "work" } : st.oid && this.index.has(st.oid) ? { kind: "commit", sha: st.oid } : null;
    if (this.sel?.kind === "commit") this.load(this.sel.sha, false, cx);
  }

  // Graph rows from the commits read; the uncommitted row hangs from HEAD on top.
  history(commits, dirty, limit) {
    const head = this.status.oid;
    this.more = commits.length >= limit && limit < MOST;
    this.paged = limit;
    if (dirty && head) commits.unshift({ sha: WORK, parents: [head], loose: true, subject: "", time: 0, author: "" });
    const placed = lanes(commits);
    this.commits = commits; this.rows = placed.rows; this.width = Math.max(1, Math.min(placed.width, LANES));
    this.index = new Map(commits.map((c, i) => [c.sha, i]));
    // Names at each commit. A local branch level with its upstream shows as one pill.
    const pills = new Map(), add = (sha, pill) => pills.set(sha, [...(pills.get(sha) ?? []), pill]);
    const synced = new Set();
    for (const h of this.heads) {
      const same = Boolean(h.upstream && this.remotes.some((r) => r.name === h.upstream && r.sha === h.sha));
      if (same) synced.add(h.upstream);
      add(h.sha, { kind: "head", name: h.name, current: h.name === this.status.branch, synced: same });
    }
    for (const r of this.remotes) if (!synced.has(r.name)) add(r.sha, { kind: "remote", name: r.name });
    for (const t of this.tags) add(t.sha, { kind: "tag", name: t.name });
    if (head && !this.status.branch) add(head, { kind: "head", name: "HEAD", current: true });
    for (const list of pills.values()) list.sort((a, b) => Number(Boolean(b.current)) - Number(Boolean(a.current)));
    this.pills = pills;
  }

  // A commit's (or stash's) message and files, read once; the last 60 are kept.
  load(sha, stash, cx) {
    if (this.details.has(sha)) return;
    const root = this.root, on = this.on, entry = { loading: true };
    this.details.set(sha, entry);
    if (this.details.size > 60) this.details.delete(this.details.keys().next().value);
    const ask = (args) => exec("git", [...git.READ, ...args], { cwd: root, on });
    cx.spawn(async (cx) => {
      try {
        let from = stash ? `${sha}^1` : this.commits[this.index.get(sha)]?.parents[0];
        // A first commit is compared with the empty tree.
        if (!from) from = this.empty ??= (await ask(["hash-object", "-t", "tree", "/dev/null"])).stdout.trim();
        const [body, names, stats] = await Promise.all([
          ask(["show", "-s", "--format=%B", sha]),
          ask(["diff", "--name-status", "-z", "--no-renames", from, sha]),
          ask(["diff", "--numstat", "-z", "--no-renames", from, sha]),
        ]);
        const counts = git.parseNumstat(stats.stdout);
        entry.files = git.parseNameStatus(names.stdout).map((f) => ({ ...f, ...counts[f.path] }));
        entry.body = body.stdout.trim();
        // A stash keeps the files git didn't track in a third parent.
        if (stash && (await ask(["rev-parse", "-q", "--verify", `${sha}^3`])).code === 0) {
          const list = await ask(["ls-tree", "-r", "-z", "--name-only", `${sha}^3`]);
          for (const path of list.stdout.split("\0").filter(Boolean)) entry.files.push({ path, mark: "U", untracked: true });
        }
      } catch (e) { entry.error = String(e?.message ?? e); }
      entry.loading = false;
      cx.notify();
    });
  }

  readHub(cx) {
    if (this.hubBusy || !this.root) return;
    const root = this.root, on = this.on;
    this.hubBusy = true; this.hubAt = Date.now();
    cx.spawn(async (cx) => {
      const data = await hub.read(root, on).catch(() => null);
      this.hubBusy = false;
      if (this.root === root && this.on === on) { this.hub = data; cx.notify(); }
    });
  }

  // A branch's open PR. A fork's PR of the same branch name counts only at the same commit.
  pullOf(h) {
    const upstream = h.upstream ? this.remotes.find((r) => r.name === h.upstream)?.sha : null;
    return this.hub?.prs.find((p) => p.branch === h.name && (!p.cross || p.oid === h.sha || (upstream && p.oid === upstream))) ?? null;
  }

  current() { return this.heads.find((h) => h.name === this.status.branch) ?? null; }

  say(text) { this.note = { text, at: Date.now() }; }
  fail(error) { this.note = { error, at: Date.now() }; }

  ask(r, cx) {
    if (!this.root) return;
    const request = { root: this.root, on: this.on, ...r };
    cx.spawn(async (cx) => { await this.act(request, cx); cx.notify(); });
  }

  async act(r, cx) {
    switch (r.op) {
      case "copy": cx.write_to_clipboard(String(r.text ?? "")); this.say("Copied"); return;
      case "url": if (/^https:\/\//.test(r.url ?? "")) cx.open_url(r.url); return;
      case "edit": this.edit(r.path); return;
      case "show": this.go(r.sha, true, cx); return;
      case "choose-review-base": this.picker({ branch: r.branch, tab: r.tab }); return;
      case "review-branch": this.diff({ root: r.root, source: { kind: "branch", branch: r.branch, base: r.base } }, r.tab); return;
      case "pick-branch": return this.pickBranch(r, cx);
      case "open-checkout": return this.openCheckout(r, cx);
    }
    if (this.busy) { this.fail("Something is still running: try again in a moment"); return; }
    this.busy = r.op; this.note = null;
    cx.notify();
    const done = await ops.perform(r);
    this.busy = null;
    if (done.error) this.fail(done.error);
    else {
      if (done.note) this.say(done.note);
      // After a commit the commit button offers the push, until something else is chosen.
      if (r.op === "commit") { this.message = ""; this.input.set_value(""); this.offer = { branch: r.expect?.branch ?? null }; this.sel = { kind: "work" }; }
      if (r.op === "push") this.offer = null;
      if (r.op === "push" || r.op === "tag-push") this.hubAt = 0;
      if ((r.op === "branch" || r.op === "tag") && this.index.has(r.at)) this.pick({ kind: "commit", sha: r.at }, true, cx);
    }
    this.stale = true;
    this.refresh(cx);
  }

  // A row of the branch picker: switch, track, or go to the worktree that has it.
  async pickBranch(r, cx) {
    const row = r.row;
    const local = row.remote
      ? this.heads.find((h) => h.upstream === row.name && h.name === row.branch) ?? this.heads.find((h) => h.upstream === row.name)
      : this.heads.find((h) => h.name === row.name);
    if (local?.name === this.status.branch) return;
    if (local?.checkedOut) return this.openCheckout({ ...r, branch: local.name }, cx);
    if (row.remote && !local && this.heads.some((h) => h.name === row.branch)) {
      this.fail(`Local branch “${row.branch}” already exists with a different upstream.`);
      return;
    }
    const expect = local && row.remote ? { ...r.expect, refs: [...r.expect.refs, [`refs/heads/${local.name}`, local.sha]] } : r.expect;
    await this.act(row.remote && !local
      ? { ...r, op: "track", name: row.name, expect }
      : { ...r, op: "switch", branch: local?.name ?? row.name, expect }, cx);
  }

  async openCheckout(r, cx) {
    const tab = focused()?.tab, key = this.context;
    this.looking = r;
    this.say("Looking for open checkouts…");
    cx.notify();
    try {
      const places = await checkout.find(r);
      if (this.looking !== r || this.context !== key || focused()?.tab !== tab) return;
      if (!places.length) { this.say("No open terminal is in this branch’s checkout."); return; }
      this.note = null;
      if (places.length > 1) { this.menu({ kind: "checkouts", name: r.branch, places }); return; }
      run("tab.select", { id: places[0].tab });
      run("pane.focus", { pane: places[0].pane });
    } catch (e) {
      if (this.looking === r && this.context === key) this.fail(String(e?.message ?? e));
    }
  }

  pull(cx) {
    const h = this.current();
    if (h?.upstream && !h.gone) this.ask({ op: "pull", expect: { branch: h.name } }, cx);
  }

  // Where the current branch pushes: its upstream, or origin (then it starts tracking).
  pushTarget() {
    const h = this.current();
    if (!h) return null;
    if (h.upstream) return !h.gone && h.remote && h.remoteBranch ? { remote: h.remote, remoteBranch: h.remoteBranch, track: false, label: h.upstream } : null;
    const remote = this.remoteNames.includes("origin") ? "origin" : this.remoteNames[0];
    return remote ? { remote, remoteBranch: h.name, track: true, label: `${remote}/${h.name}` } : null;
  }

  push(cx) {
    const h = this.current(), to = this.pushTarget();
    if (h && to) this.ask({ op: "push", branch: h.name, remote: to.remote, remoteBranch: to.remoteBranch, track: to.track, expect: { refs: [[`refs/heads/${h.name}`, h.sha]] } }, cx);
  }

  generate(cx) {
    const st = this.status, root = this.root, on = this.on, key = this.context;
    if (this.writing || !root || !changed(st)) return;
    this.writing = true; this.note = null;
    cx.spawn(async (cx) => {
      const done = await writeMessage(root, on, st).catch((e) => ({ error: String(e?.message ?? e) }));
      this.writing = false;
      if (this.context === key) { // dropped when another repository is shown by now
        if (done.error) this.fail(done.error);
        else { this.message = done.message; this.input.set_value(done.message); }
      }
      cx.notify();
    });
  }

  commit(cx) {
    const message = this.message.trim(), st = this.status;
    if (!message || this.busy || !changed(st)) return;
    // Nothing staged: commit everything.
    this.ask({ op: "commit", message, all: st.staged.length === 0, expect: { branch: st.branch } }, cx);
  }

  // `reveal`: scroll the graph to it (not for a click on a visible row).
  pick(sel, reveal, cx) {
    this.sel = sel;
    if (sel.kind !== "work") this.offer = null;
    if (sel.kind === "stash") this.load(sel.sha, true, cx);
    if (sel.kind !== "commit") return;
    this.load(sel.sha, false, cx);
    const at = this.index.get(sel.sha);
    if (reveal && at !== undefined) this.scroll.scroll_to_item(at, "center");
  }

  // Selects a ref's commit; `toGraph` also switches to the graph.
  go(sha, toGraph, cx) {
    if (!this.index.has(sha)) { this.fail(`That commit is not among the ${this.commits.length} read: load more in the graph`); return; }
    if (toGraph) this.setView("graph");
    this.pick({ kind: "commit", sha }, true, cx);
  }

  loadMore(cx) {
    if (!this.more || this.paged !== this.limit) return; // once per page
    this.limit = Math.min(MOST, this.limit + PAGE);
    this.stale = true;
    this.refresh(cx);
  }

  setView(view) { this.view = view; this.remember("view", view); }
  fold(name) { this.folded[name] = !this.folded[name]; this.remember("folded", JSON.stringify(this.folded)); }

  menu(m) {
    const all = { root: this.root, on: this.on, branch: this.status.branch, head: this.status.oid, remotes: this.remoteNames,
      hub: this.hub?.url ?? null, tab: focused()?.tab, ...m };
    if (this.root && any(all)) openOverlay({ mod: MOD, kind: "popup", width: 268, height: height(all), props: { menu: all } });
  }

  // The branch picker; `review` { branch: full ref, tab } picks a base to review against.
  picker(review = null) {
    if (!this.root) return;
    const branch = this.status.branch;
    const recent = (a, b) => Number(b.current) - Number(a.current) || b.time - a.time || a.name.localeCompare(b.name);
    const local = this.heads.map((h) => ({ ...h, ref: `refs/heads/${h.name}`, current: h.name === branch, remote: false }));
    const tracking = new Map(local.filter((h) => h.upstream).map((h) => [h.upstream, h]));
    const remote = this.remotes.map((r) => {
      const h = tracking.get(r.name);
      return { ...r, ref: `refs/remotes/${r.name}`, current: false, remote: true, checkedOut: Boolean(h?.checkedOut && !h.current), ahead: h?.ahead, behind: h?.behind };
    });
    let refs = [...local.sort(recent), ...remote.sort(recent)];
    if (review) {
      const first = ["refs/remotes/origin/main", "refs/heads/main", "refs/remotes/origin/master", "refs/heads/master"];
      const rank = (ref) => (first.includes(ref) ? first.indexOf(ref) : first.length);
      refs = refs.sort((a, b) => rank(a.ref) - rank(b.ref));
    }
    openOverlay({ mod: MOD, kind: "dialog", width: 540, height: 430, props: { picker: {
      review: Boolean(review), root: this.root, on: this.on, branch: review ? review.branch : branch, tab: review?.tab, refs,
    } } });
  }

  // Hands `ask` to the tab's ranch-diff pane, splitting one in beside the focused pane if needed.
  // `onlyTab`: do it only while that tab is still focused.
  diff(ask, onlyTab) {
    const f = focused(), tab = f?.tab;
    if (!tab || !this.root || (onlyTab && onlyTab !== tab)) return;
    const here = panes().filter((p) => p.tab === tab), there = here.find((p) => p.mod === DIFF);
    const beside = here.find((p) => p.pane === f.pane) ?? here[0];
    if (!there && !beside) return;
    setShared(`${DIFF}.open`, { tab, on: this.on ?? null, at: Date.now(), ...ask });
    if (there) run("pane.focus", { pane: there.pane });
    else run("pane.split", { pane: beside.pane, direction: "right", mod: DIFF, props: { tab } });
  }

  // A file's diff, for the selection: uncommitted (group staged/unstaged), a commit or a stash.
  show(path, group) {
    const s = this.sel;
    let source;
    if (s?.kind === "work") source = { kind: "work" };
    else if (s?.kind === "stash") {
      const stash = this.stashes.find((x) => x.sha === s.sha);
      source = { kind: "stash", sha: s.sha, title: stash?.subject ?? "Stash", sub: stash?.ref ?? "" };
    } else if (s?.kind === "commit") {
      const c = this.commits[this.index.get(s.sha)];
      if (!c) return;
      source = { kind: "commit", sha: c.sha, parent: c.parents[0] ?? null, title: c.subject, sub: `${short(c.sha)} · ${c.author} · ${git.when(c.time)}` };
    } else return;
    this.diff({ root: this.root, source, path, group: group ?? null });
  }

  edit(path) {
    const tab = focused()?.tab;
    if (!tab || !this.root) return;
    setShared("ranch-tabs.open", { tab, path: `${this.root}/${path}`, on: this.on ?? null, at: Date.now(), select: null });
    run("ranch-tabs.open-file");
  }

  // ---- drawing

  laneColor(t, n) {
    const palette = [t.ansi4, t.ansi5, t.ansi2, t.ansi3, t.ansi6, t.ansi1, t.ansi12, t.ansi13];
    return palette[n % palette.length];
  }

  // The author's initials, in a colour fixed per name.
  author(name, t) {
    const palette = [t.ansi4, t.ansi2, t.ansi5, t.ansi3, t.ansi6, t.ansi1, t.ansi12, t.ansi10, t.ansi13, t.ansi11, t.ansi14, t.ansi9];
    const color = palette[Math.abs(git.hash(name)) % palette.length];
    return div().flex_none().w(AVATAR).h(AVATAR).rounded(AVATAR / 2).bg(`${color}30`).flex().items_center().justify_center()
      .text_size(8.5).font_semibold().text_color(color).child(git.initials(name));
  }

  // One line segment, as a shape. The same few shapes make every row: built once and kept,
  // since rebuilding them each draw fills the memory all mods share.
  path(x1, y1, x2, y2, loose) {
    const id = `${x1},${y1},${x2},${y2},${loose}`;
    let p = this.paths.get(id);
    if (p) return p;
    const b = PathBuilder.stroke(1.5).move_to(x1, y1);
    if (x1 === x2) b.line_to(x2, y2);
    else if (y1 === 0) b.cubic_bezier_to(x2, y2, x1, y2 * 0.7, x1, y2);          // into a dot: down, then level
    else b.cubic_bezier_to(x2, y2, x2, y1, x2, y1 + (y2 - y1) * 0.3);           // out of a dot: level, then down
    if (loose) b.dash_array([2, 2]);
    p = b.build();
    if (this.paths.size > 4000) this.paths.clear();
    this.paths.set(id, p);
    return p;
  }

  cell(row, commit, t) {
    const x = (lane) => PAD + Math.min(lane, LANES - 1) * LANE, ys = [0, ROW / 2, ROW];
    const color = this.laneColor(t, row.color), cx = x(row.lane);
    const el = div().relative().w(PAD * 2 + (this.width - 1) * LANE).h(ROW).flex_none();
    for (const [a, ay, b, by, c, loose] of row.lines) {
      el.child(window.paint_path(this.path(x(a), ys[ay], x(b), ys[by], loose), this.laneColor(t, c)).absolute().top(0).left(0).size_full());
    }
    const dot = (r, e) => e.absolute().left(cx - r).top(ROW / 2 - r).w(r * 2).h(r * 2).rounded(r);
    if (commit.sha === this.status.oid) el.child(dot(5, div()).bg(t.background).border(2).border_color(color));
    else if (commit.sha === WORK || commit.parents.length > 1) el.child(dot(4, div()).bg(t.background).border(1.5).border_color(color));
    else el.child(dot(3.5, div()).bg(color));
    return el;
  }

  pill(p, t, color) {
    const el = h_flex().flex_shrink(1).min_w(28).max_w(104).h(17).px(5).gap(3).items_center().rounded(4).text_size(10.5);
    if (p.current) el.bg(color).text_color(t.background).font_semibold();
    else if (p.kind === "head") el.border_1().border_color(color).text_color(t.foreground);
    else el.border_1().border_color(t.border).text_color(t.muted);
    if (p.kind === "tag") el.child(svg(ICON("tag")).size(9).flex_none());
    el.child(div().min_w(0).truncate().child(p.name));
    if (p.synced) el.child(svg(ICON("remote")).size(9).flex_none().opacity(0.75));
    return el;
  }

  graphRow(c, row, t) {
    const work = c.sha === WORK;
    const selected = work ? this.sel?.kind === "work" : this.sel?.kind === "commit" && this.sel.sha === c.sha;
    const pills = this.pills.get(c.sha) ?? [], ci = this.hub?.runs[c.sha]?.state;
    const el = h_flex().w_full().h(ROW).flex_none().pr(10).gap(6).items_center().when(selected, (e) => e.bg(t.selected))
      .child(this.cell(row, c, t));
    if (pills.length) el.child(h_flex().flex_none().max_w("52%").gap(4).items_center().overflow_hidden()
      .children(pills.slice(0, 2).map((p) => this.pill(p, t, this.laneColor(t, row.color))))
      .when(pills.length > 2, (e) => e.child(div().flex_none().text_size(10.5).text_color(t.dim).child(`+${pills.length - 2}`))));
    if (work) return el.child(div().flex_1().min_w(0).truncate().text_color(t.muted).child(`Uncommitted changes (${changed(this.status)})`));
    return el
      .child(div().flex_1().min_w(0).truncate().text_color(c.parents.length > 1 ? t.muted : t.foreground).child(c.subject))
      .when(Boolean(ci), (e) => e.child(div().flex_none().w(6).h(6).rounded(3).bg(checkColor(t, ci))))
      .child(this.author(c.author, t))
      .child(div().flex_none().min_w(AGO).flex().justify_end().text_size(10.5).text_color(t.dim).child(git.ago(c.time)));
  }

  graph(t) {
    // Rows, keys and lanes all from the same read: an older list may still ask for rows.
    const commits = this.commits, rows = this.rows, n = commits.length, root = this.root;
    if (!n) return div().flex_1().min_h(0).p(14).text_color(t.dim).child(this.error ?? (this.loading ? "Reading the repository…" : "No commits yet"));
    return v_flex().flex_1().min_h(0)
      .child(div().flex_1().min_h(0).relative()
        .child(v_virtual_list("ranch-git", n, ROW, (i) => commits[i].sha,
          (range) => commits.slice(range.start, range.end).map((c, i) => this.graphRow(c, rows[range.start + i], t)))
          .track_scroll(this.scroll).size_full()
          .on_item_click((sha, cx) => {
            if (root !== this.root || !this.index.has(sha)) return;
            this.pick(sha === WORK ? { kind: "work" } : { kind: "commit", sha }, false, cx);
            cx.notify();
          })
          .on_item_secondary_click((sha) => {
            if (root !== this.root) return;
            if (sha === WORK) return this.menu({ kind: "work", staged: this.status.staged.length, unstaged: this.status.unstaged.length });
            const c = this.commits[this.index.get(sha)];
            if (c) this.menu({ kind: "commit", sha, subject: c.subject, run: this.hub?.runs[sha] ?? null });
          }))
        .child(Scrollbar.vertical("ranch-git").viewport_from_layout().absolute().inset_0()))
      .when(this.more, (e) => e.child(h_flex().id("git-more").flex_none().h(26).px(12).items_center().border_t(1).border_color(t.border)
        .text_size(11.5).text_color(t.muted).cursor_pointer().hover((s) => s.bg(t.hover))
        .on_click((_e, cx) => { this.loadMore(cx); cx.notify(); })
        .child(`${n} commits shown · ${this.paged === this.limit ? "Load more" : "Loading more…"}`)));
  }

  // A small icon button; `o.label` beside the icon, `o.spin` while its op runs.
  button(t, id, icon, tip, act, o = {}) {
    const off = Boolean(o.off || this.busy);
    return h_flex().id(id).flex_none().h(24).px(o.label ? 6 : 5).gap(3).items_center().rounded(6).text_size(11).text_color(off ? t.dim : t.muted).tooltip(tip)
      .when(!off, (e) => e.cursor_pointer().hover((s) => s.bg(t.hover).text_color(t.foreground)))
      .on_click((_e, cx) => { cx.stop_propagation(); if (!off) act(cx); cx.notify(); }) // not the row's click too
      .child(o.spin ? svg(CHROME("spinner")).size(13).flex_none().spin(900) : svg(icon).size(13).flex_none())
      .when(Boolean(o.label), (e) => e.child(div().child(o.label)));
  }

  head(t) {
    const st = this.status, h = this.current(), to = this.pushTarget(), n = changed(st);
    const name = this.root ? base(this.root) : "";
    const branch = st.branch ?? (st.oid ? `detached at ${short(st.oid)}` : this.root ? "no commits yet" : "");
    const tab = (view, label) => div().id(`git-view-${view}`).px(9).h(22).flex().items_center().rounded(6).text_size(11.5).cursor_pointer()
      .when(this.view === view, (e) => e.bg(t.selected).text_color(t.foreground))
      .when(this.view !== view, (e) => e.text_color(t.muted).hover((s) => s.text_color(t.foreground)))
      .on_click((_e, cx) => { this.setView(view); cx.notify(); }).child(label);
    return v_flex().flex_none().border_b(1).border_color(t.border)
      .child(h_flex().id("git-head").h(42).px(14).gap(6).items_center()
        .on_mouse_down("right", () => this.menu({ kind: "repo", name }))
        .child(div().font_semibold().child("Git"))
        .child(div().flex_shrink(1).min_w(0).truncate().text_size(11.5).text_color(t.dim).child(name))
        .child(div().flex_1())
        .when(Boolean(this.root), (e) => e
          .child(this.button(t, "git-fetch", ICON("fetch"), "Fetch every remote", (cx) => this.ask({ op: "fetch" }, cx), { spin: this.busy === "fetch" }))
          .child(this.button(t, "git-pull", ICON("down"), h?.upstream ? `Pull from ${h.upstream} (fast-forward only)` : "No upstream branch to pull from", (cx) => this.pull(cx),
            { off: !h?.upstream || h.gone, label: st.behind ? String(st.behind) : null, spin: this.busy === "pull" }))
          .child(this.button(t, "git-push", ICON("up"), to ? `Push to ${to.label}` : "No remote to push to", (cx) => this.push(cx),
            { off: !to, label: st.ahead ? String(st.ahead) : null, spin: this.busy === "push" }))))
      .when(Boolean(this.root), (e) => e.child(h_flex().h(32).px(12).pb(6).gap(8).items_center()
        .child(h_flex().id("git-branch-picker-button").flex_1().min_w(0).h(24).px(4).gap(5).items_center().rounded(6)
          .text_size(12).text_color(t.muted).tooltip("Switch branch…").cursor_pointer().hover((s) => s.bg(t.hover))
          .on_click(() => this.picker())
          .child(svg(CHROME("git-branch")).size(12).flex_none())
          .child(div().min_w(0).truncate().text_color(t.foreground).child(branch))
          .child(svg(CHROME("chevron-down")).size(10).flex_none())
          .when(Boolean(h?.gone), (x) => x.child(div().flex_none().text_size(10.5).text_color(t.ansi1).child("upstream gone"))))
        .child(h_flex().flex_none().p(2).gap(2).rounded(8).bg(t.raised)
          .child(tab("changes", n ? `Changes ${n}` : "Changes")).child(tab("graph", "Graph")).child(tab("refs", "Refs")))))
      .when(Boolean(this.state), (e) => e.child(div().px(14).py(5).text_size(11.5).bg(`${t.blocked}22`).text_color(t.foreground)
        .child(`${this.state} in progress: finish or abort it in a terminal. Actions wait until then.`)))
      .when(Boolean(this.note), (e) => e.child(h_flex().id("git-note").px(14).py(5).gap(8).items_start().text_size(11.5)
        .text_color(this.note?.error ? t.ansi1 : t.muted)
        .child(div().flex_1().min_w(0).child(this.note?.error ?? this.note?.text ?? ""))
        .when(Boolean(this.note?.error), (x) => x.child(div().id("git-note-x").flex_none().cursor_pointer().text_color(t.dim)
          .hover((s) => s.text_color(t.foreground)).on_click((_e, cx) => { this.note = null; cx.notify(); }).child("✕")))));
  }

  // ---- Refs view

  section(t, name, label, count) {
    const open = !this.folded[name];
    return h_flex().id(`git-sec-${name}`).h(26).px(8).gap(5).items_center().rounded(6).cursor_pointer().text_size(11).text_color(t.dim)
      .hover((s) => s.text_color(t.foreground)).on_click((_e, cx) => { this.fold(name); cx.notify(); })
      .child(svg(CHROME(open ? "chevron-down" : "chevron-right")).size(11).flex_none())
      .child(div().child(label.toUpperCase())).child(div().child(String(count)));
  }

  // o: { icon, tint?, name, strong?, selected?, after, click, twice?, menu }
  line(t, id, o) {
    return h_flex().id(id).h(26).px(8).gap(7).items_center().rounded(6).cursor_pointer()
      .when(Boolean(o.selected), (e) => e.bg(t.selected)).hover((s) => s.bg(t.hover))
      .on_click((e, cx) => { (e.click_count > 1 && o.twice ? o.twice : o.click)(cx); cx.notify(); })
      .on_mouse_down("right", () => o.menu())
      .child(svg(o.icon).size(12).flex_none().text_color(o.tint ?? t.dim))
      .child(div().flex_1().min_w(0).truncate().text_color(o.strong ? t.foreground : t.muted).when(Boolean(o.strong), (e) => e.font_medium()).child(o.name))
      .children(o.after);
  }

  // A PR's number and its checks' dot; a failing one opens the failing check.
  prBadge(t, pr) {
    return h_flex().id(`git-pr-${pr.number}`).flex_none().gap(3).items_center().text_size(10.5).text_color(pr.draft ? t.dim : t.muted)
      .when(pr.checks === "fail", (e) => e.cursor_pointer().tooltip("Open the failing check")
        .on_click((_e, cx) => { cx.stop_propagation(); cx.open_url(pr.failUrl || pr.url); }))
      .child(div().child(`#${pr.number}`))
      .when(Boolean(pr.checks), (e) => e.child(div().w(6).h(6).rounded(3).bg(checkColor(t, pr.checks))));
  }

  refs(t) {
    const small = (text, color) => div().flex_none().text_size(10.5).text_color(color ?? t.dim).child(text);
    const selected = (sha) => this.sel?.kind === "commit" && this.sel.sha === sha;
    const out = [this.section(t, "heads", "Branches", this.heads.length)];
    if (!this.folded.heads) for (const h of this.heads) {
      const current = h.name === this.status.branch, pr = this.pullOf(h);
      out.push(this.line(t, `git-h-${h.name}`, {
        icon: CHROME(current ? "check" : "git-branch"), tint: current ? t.accent : null, name: h.name, strong: current, selected: selected(h.sha),
        after: [pr && this.prBadge(t, pr), h.gone && small("gone", t.ansi1), h.ahead && small(`↑${h.ahead}`, t.muted), h.behind && small(`↓${h.behind}`, t.muted), small(git.ago(h.time))].filter(Boolean),
        click: (cx) => this.go(h.sha, false, cx),
        twice: current ? null : (cx) => this.ask({ op: "switch", branch: h.name, expect: { refs: [[`refs/heads/${h.name}`, h.sha]] } }, cx),
        menu: () => this.menu({ kind: "branch", ...h, pr }),
      }));
    }
    for (const remote of this.remoteNames) {
      const list = this.remotes.filter((r) => r.remote === remote), name = `remote:${remote}`;
      out.push(this.section(t, name, remote, list.length));
      if (!this.folded[name]) for (const r of list) out.push(this.line(t, `git-r-${r.name}`, {
        icon: ICON("remote"), name: r.branch, selected: selected(r.sha), after: [small(git.ago(r.time))],
        click: (cx) => this.go(r.sha, false, cx),
        menu: () => this.menu({ kind: "remote", name: r.name, sha: r.sha, remote: r.remote, short: r.branch, local: this.heads.some((h) => h.name === r.branch) }),
      }));
    }
    out.push(this.section(t, "tags", "Tags", this.tags.length));
    if (!this.folded.tags) {
      const shown = this.allTags ? this.tags : this.tags.slice(0, 50);
      for (const tag of shown) out.push(this.line(t, `git-t-${tag.name}`, {
        icon: ICON("tag"), name: tag.name, selected: selected(tag.sha), after: [small(git.ago(tag.time))],
        click: (cx) => this.go(tag.sha, false, cx),
        menu: () => this.menu({ kind: "tag", name: tag.name, sha: tag.sha }),
      }));
      if (shown.length < this.tags.length) out.push(div().id("git-all-tags").h(24).px(27).flex().items_center().text_size(11).text_color(t.dim)
        .cursor_pointer().hover((s) => s.text_color(t.foreground)).on_click((_e, cx) => { this.allTags = true; cx.notify(); })
        .child(`Show all ${this.tags.length}`));
    }
    out.push(this.section(t, "stashes", "Stashes", this.stashes.length));
    if (!this.folded.stashes) for (const s of this.stashes) out.push(this.line(t, `git-s-${s.sha}`, {
      icon: ICON("stash"), name: s.subject || s.ref, selected: this.sel?.kind === "stash" && this.sel.sha === s.sha, after: [small(git.ago(s.time))],
      click: (cx) => this.pick({ kind: "stash", sha: s.sha }, false, cx),
      menu: () => this.menu({ kind: "stash", ref: s.ref, sha: s.sha, subject: s.subject }),
    }));
    return div().flex_1().min_h(0).relative()
      .child(v_flex().id("git-refs").absolute().inset_0().overflow_y_scroll().p(6).children(out))
      .child(Scrollbar.vertical("git-refs").absolute().inset_0());
  }

  // ---- files and detail

  // o: { click, menu, act?: { icon, tip, run }, depth?, tree? }. `act` shows while hovered.
  file(t, id, f, o) {
    const hot = this.hot === id && o.act;
    return h_flex().id(id).h(25).flex_none().pl(8 + (o.depth ?? 0) * INDENT).pr(8).gap(7).items_center().rounded(6).cursor_pointer().hover((s) => s.bg(t.hover))
      .on_click((_e, cx) => { o.click(); cx.notify(); })
      .on_mouse_down("right", () => o.menu())
      .on_hover((on, cx) => { if (on) this.hot = id; else if (this.hot === id) this.hot = null; cx.notify(); })
      .child(div().w(10).flex_none().text_size(11).text_color(markColor(t, f.mark)).child(f.mark))
      .child(div().flex_none().max_w(190).truncate().child(base(f.path)))
      .child(div().flex_1().min_w(0).truncate().text_size(11).text_color(t.dim).child(o.tree ? "" : parent(f.path)))
      .when(Boolean(hot), (e) => e.child(this.button(t, `${id}-act`, o.act.icon, o.act.tip, o.act.run)))
      .when(!hot && f.add > 0, (e) => e.child(div().flex_none().text_size(11).text_color(t.ansi2).child(`+${f.add}`)))
      .when(!hot && f.del > 0, (e) => e.child(div().flex_none().text_size(11).text_color(t.ansi1).child(`−${f.del}`)));
  }

  // Files as a list, or (this.tree) under foldable folders; `key` separates lists' fold state.
  fileRows(t, key, files, opts) {
    const shown = files.slice(0, FILES);
    const out = !this.tree ? shown.map((f, i) => this.file(t, `${key}-${i}`, f, opts(f)))
      : treeRows(shown, (path) => this.folded[`tree:${key}:${path}`]).map((r, i) => r.dir
        ? h_flex().id(`${key}-d-${i}`).h(22).flex_none().pl(8 + r.depth * INDENT).pr(8).gap(5).items_center().rounded(6).cursor_pointer()
          .text_color(t.muted).hover((s) => s.bg(t.hover).text_color(t.foreground))
          .on_click((_e, cx) => { this.fold(`tree:${key}:${r.path}`); cx.notify(); })
          .child(svg(CHROME(r.open ? "chevron-down" : "chevron-right")).size(10).flex_none())
          .child(div().flex_1().min_w(0).truncate().child(r.name))
          .child(div().flex_none().text_size(11).text_color(t.dim).child(String(r.count)))
        : this.file(t, `${key}-${i}`, r.file, { ...opts(r.file), depth: r.depth + 1, tree: true }));
    if (files.length > FILES) out.push(div().px(8).h(22).text_size(11).text_color(t.dim).child(`and ${files.length - FILES} more`));
    return out;
  }

  treeButton(t, id) {
    return this.button(t, id, ICON(this.tree ? "list" : "tree"), this.tree ? "View as list" : "View as tree",
      () => { this.tree = !this.tree; this.remember("tree", this.tree ? "1" : "0"); });
  }

  heading(t, label, after = []) {
    return h_flex().h(24).flex_none().px(8).gap(6).items_center().text_size(11).text_color(t.dim).child(div().flex_1().child(label.toUpperCase())).children(after);
  }

  scrolled(t, id, rows) {
    return div().flex_1().min_h(0).relative()
      .child(v_flex().id(id).absolute().inset_0().overflow_y_scroll().p(6).children(rows))
      .child(Scrollbar.vertical(id).absolute().inset_0());
  }

  work(t) {
    const st = this.status, here = { branch: st.branch }, total = changed(st);
    const ask = (r) => (cx) => this.ask({ ...r, expect: here }, cx);
    const list = (group, files) => this.fileRows(t, `git-w-${group}`, files.map((f) => ({ ...f, ...this.stats[group][f.path] })), (f) => ({
      click: () => this.show(f.path, group),
      menu: () => this.menu({ kind: "file", path: f.path, mark: f.mark, staged: group === "staged", work: true,
        both: st.staged.some((x) => x.path === f.path) && st.unstaged.some((x) => x.path === f.path) }),
      act: f.mark === "!" ? null : group === "staged"
        ? { icon: CHROME("minus"), tip: "Unstage", run: ask({ op: "unstage", paths: [f.path] }) }
        : { icon: CHROME("plus"), tip: "Stage", run: ask({ op: "stage", paths: [f.path] }) },
    }));
    const rows = [];
    if (st.staged.length) rows.push(
      this.heading(t, `Staged · ${st.staged.length}`, [this.treeButton(t, "git-tree-staged"), this.button(t, "git-unstage-all", CHROME("minus"), "Unstage all", ask({ op: "unstage" }))]),
      ...list("staged", st.staged));
    if (st.unstaged.length) rows.push(
      this.heading(t, `${st.staged.length ? "Not staged" : "Changes"} · ${st.unstaged.length}`, [
        ...(st.staged.length ? [] : [this.treeButton(t, "git-tree-unstaged")]),
        this.button(t, "git-stash-all", ICON("stash"), "Stash all", ask({ op: "stash" })),
        this.button(t, "git-stage-all", CHROME("plus"), "Stage all", ask({ op: "stage" })),
      ]),
      ...list("unstaged", st.unstaged));
    if (!total) rows.push(div().px(8).py(10).text_size(12).text_color(t.dim).child("Committed. Nothing else to commit."));

    // The button: Commit, or right after a commit the push it made possible.
    const typed = Boolean(this.message.trim()), to = this.pushTarget(), h = this.current();
    const offering = Boolean(this.offer && !typed && to && h && h.sha === st.oid && (st.ahead > 0 || to.track) && !this.state);
    const count = st.staged.length || st.unstaged.length;
    const label = this.busy === "commit" ? "Committing…" : st.staged.length ? `Commit ${count} file${count === 1 ? "" : "s"}` : count ? `Commit all (${count})` : "Commit";
    const enabled = offering ? !this.busy : Boolean(typed && total && !this.busy && !this.state);
    const action = h_flex().id(offering ? "git-offer-push" : "git-commit").h(32).px(12).gap(5).flex_none().items_center().rounded(8).text_size(12)
      .bg(enabled ? t.solid : t.raised).text_color(enabled ? t.solid_foreground : t.dim).when(enabled, (e) => e.cursor_pointer())
      .tooltip(offering ? `Push to ${to.label}` : "Commit (Cmd+Enter in the message)")
      .on_click((_e, cx) => { if (enabled && offering) this.push(cx); else if (enabled) this.commit(cx); cx.notify(); })
      .child(offering ? (this.busy === "push" ? "Pushing…" : st.ahead ? `Push ↑${st.ahead}` : "Push") : label);

    return v_flex().size_full().min_h(0)
      .child(this.scrolled(t, "git-work", rows))
      .child(h_flex().flex_none().p(10).gap(8).items_end().border_t(1).border_color(t.border)
        .child(h_flex().id("git-message").flex_1().min_w(0).min_h(32).pl(10).pr(3).py(3).gap(4).items_start().rounded(8).border_1()
          .border_color(this.typing ? t.accent : t.border).cursor_text()
          .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
          // Cmd+Enter, should the field pass it on rather than submit.
          .on_key_down((e, cx) => { if (e.key === "enter" && e.modifiers?.platform) { this.commit(cx); cx.stop_propagation(); cx.notify(); } })
          .child(div().flex_1().min_w(0).py(3).child(Textarea.new(this.input).w_full().text_size(12).text_color(t.foreground)))
          .child(h_flex().id("git-write").flex_none().h(24).px(5).items_center().justify_center().rounded(6)
            .text_color(this.writing ? t.accent : total ? t.muted : t.dim)
            .tooltip(this.writing ? "Claude is writing…" : "Write the message with Claude")
            .when(Boolean(total) && !this.writing, (e) => e.cursor_pointer().hover((s) => s.bg(t.hover).text_color(t.foreground)))
            .on_click((_e, cx) => { cx.stop_propagation(); this.generate(cx); cx.notify(); })
            .child(this.writing ? svg(CHROME("spinner")).size(13).spin(900) : svg(ICON("write")).size(13))))
        .child(action));
  }

  // A commit's or stash's files, under `top(details)`.
  changedFiles(t, sha, top) {
    const d = this.details.get(sha), files = d?.files ?? [];
    const add = files.reduce((n, f) => n + (f.add || 0), 0), del = files.reduce((n, f) => n + (f.del || 0), 0);
    const title = !d || d.loading ? "Reading…" : d.error ? "Could not be read" : `${files.length} file${files.length === 1 ? "" : "s"}`;
    return this.scrolled(t, "git-changed", [
      top(d),
      this.heading(t, title, [div().text_color(t.ansi2).child(add ? `+${add}` : ""), div().text_color(t.ansi1).child(del ? `−${del}` : ""), this.treeButton(t, "git-tree-commit")]),
      ...this.fileRows(t, "git-c", files, (f) => ({
        click: () => this.show(f.path, f.untracked ? "untracked" : null),
        menu: () => this.menu({ kind: "file", path: f.path, mark: f.mark, staged: false, work: false }),
      })),
    ]);
  }

  detail(t) {
    const s = this.sel;
    if (!s) return div().p(14).text_size(12).text_color(t.dim).child("Select a commit to see what it changed");
    if (s.kind === "work") return this.work(t);
    if (s.kind === "stash") {
      const stash = this.stashes.find((x) => x.sha === s.sha);
      if (!stash) return div();
      const ask = (op) => (cx) => this.ask({ op, ref: stash.ref, expect: { refs: [[stash.ref, stash.sha]] } }, cx);
      return this.changedFiles(t, s.sha, () => v_flex().px(8).pt(4).pb(6).gap(6)
        .child(div().text_color(t.foreground).child(stash.subject || stash.ref))
        .child(h_flex().gap(4).items_center().text_size(11).text_color(t.dim)
          .child(div().flex_1().child(`${stash.ref} · ${git.when(stash.time)}`))
          .child(this.button(t, "git-stash-apply", ICON("down"), "Apply, and keep the stash", ask("stash-apply"), { label: "Apply" }))
          .child(this.button(t, "git-stash-pop", ICON("down"), "Apply, and drop the stash", ask("stash-pop"), { label: "Pop" }))));
    }
    const c = this.commits[this.index.get(s.sha)];
    if (!c) return div();
    const ci = this.hub?.runs[c.sha];
    return this.changedFiles(t, c.sha, (d) => {
      const lines = (d?.body ?? c.subject).split("\n"), rest = git.unwrap(lines.slice(1).join("\n").trim());
      return v_flex().px(8).pt(4).pb(6).gap(5)
        .child(div().text_color(t.foreground).font_medium().child(lines[0] || c.subject))
        .when(Boolean(rest), (e) => e.child(div().text_size(12).text_color(t.muted).child(rest.length > 1200 ? `${rest.slice(0, 1200)}…` : rest)))
        .child(h_flex().gap(6).items_center().text_size(11).text_color(t.dim)
          .child(div().flex_1().min_w(0).truncate().child(`${c.author} · ${git.when(c.time)}`))
          .when(Boolean(ci), (e) => e.child(h_flex().id("git-run").flex_none().gap(4).items_center().cursor_pointer()
            .hover((x) => x.text_color(t.foreground)).tooltip(`${ci.name} · Open the workflow run`)
            .on_click((_e, cx) => cx.open_url(ci.url))
            .child(div().w(6).h(6).rounded(3).bg(checkColor(t, ci.state)))
            .child(div().child(ci.state === "fail" ? "failed" : ci.state === "running" ? "running" : "passed"))))
          .child(h_flex().id("git-sha").flex_none().gap(3).items_center().cursor_pointer().hover((x) => x.text_color(t.foreground)).tooltip("Copy the commit ID")
            .on_click((_e, cx) => { cx.write_to_clipboard(c.sha); this.say("Copied"); cx.notify(); })
            .child(div().font_family(settings().font_family ?? "JetBrains Mono").child(short(c.sha)))
            .child(svg(ICON("copy")).size(10))));
    });
  }

  render(cx) {
    if (this.other) return this.other.render(cx);
    for (const [name, value] of Object.entries(this.pending)) localStorage.setItem(name, value);
    this.pending = {};
    const shown = visible();
    const moved = () => JSON.stringify(this.location()) !== this.context;
    if (shown && moved()) this.after(cx, (cx) => { if (moved()) this.refresh(cx); });
    // ranch-diff staged or unstaged a hunk in this repository.
    const index = shown && shared("ranch-git.index-changed");
    if (index && index.at !== this.indexAt && index.root === this.root && (index.on ?? null) === this.on) {
      this.indexAt = index.at;
      this.after(cx, (cx) => { this.stale = true; this.refresh(cx); });
    }
    // A menu or dialog left a request: taken in a task, so only one copy gets it.
    if (ops.waiting()) this.after(cx, async (cx) => {
      const r = ops.take((r) => r.root === this.root && (r.on ?? null) === this.on);
      if (r) { await this.act(r, cx); cx.notify(); }
    });

    const t = theme();
    // The detail takes 42% of the panel (170–460 px), leaving the list at least 200 px.
    const zoom = Number(settings()?.zoom) || 1, tall = (this.size?.height ?? 700) / zoom;
    const lower = Math.round(Math.max(120, Math.min(tall - 200, Math.max(170, Math.min(460, tall * 0.42)))));
    const el = v_flex().id("ranch-git").size_full().min_h(0).rounded(10).overflow_hidden().bg(t.background).border_1().border_color(t.border)
      .text_color(t.foreground).text_size(12.5).track_focus(this.handle)
      .on_size_change((size, cx) => { this.size = size; cx.notify(); })
      .on_key_down((e, cx) => { if (e.key === "escape" && this.typing) { this.typing = false; this.handle.focus(); cx.stop_propagation(); cx.notify(); } })
      .child(this.head(t));
    if (!this.root) return el.child(div().p(14).text_color(t.dim).child(this.error ?? (this.loading ? "Reading the repository…" : "No folder")));
    if (this.view === "changes") return el.child(div().flex_1().min_h(0).child(this.work(t)));
    return el.child(this.view === "refs" ? this.refs(t) : this.graph(t))
      .child(div().flex_none().h(lower).border_t(1).border_color(t.border).child(this.detail(t)));
  }
}
