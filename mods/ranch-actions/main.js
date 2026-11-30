// ranch-actions: saved project commands, run in a new tab or in the background. Spec: docs/actions.md.
//
// props.part "status": the status-bar icon. It handles the key commands (open, run-<id>) and
// watches background jobs. Otherwise the dialog: list, form, confirm and output views; with
// props { confirm: <id>, target } it is only the question before one run (opened by run-<id>).

import { View, div, svg } from "gpui-kit";
import { h_flex, v_flex, InputState, TextareaState, ScrollHandle } from "gpui-base";
import { theme, keys, props, focused, closeOverlay, openOverlay, nextCommand, run, checking, window, knownAgents, pickFiles } from "herdr";
import * as A from "./actions.js";
import * as R from "./run.js";
import * as U from "./ui.js";

const { MOD } = R;
const MAX_LINES = 600; // of the output view

// The search field swallows Up and Down, so they are bound as deep as the field and arrive as
// commands. Herdr drops script bindings when keys.json changes: bound again then (never from render).
let boundFor = null;
const keysSign = () => JSON.stringify(keys() ?? []);
function bindKeys(cx) {
  if (keysSign() === boundFor) return;
  boundFor = keysSign();
  cx.bind_keys(["up", "down"].map((k) => ({ keystroke: k, action: `${MOD}.${k}`, context: "RanchActionsSearch > Input" })));
}

const span = (ms) => {
  const s = Math.max(0, Math.round(ms / 1000));
  return s < 60 ? `${s} s` : s < 3600 ? `${Math.round(s / 60)} min` : `${Math.round(s / 3600)} h`;
};

function jobState(t, j) {
  if (!j) return { text: "", color: t.dim, icon: "alert" };
  if (R.isRunning(j)) return { text: `Runs for ${span(Date.now() - j.started)}`, color: t.working, icon: "refresh", spin: true };
  const ago = `${span(Date.now() - j.ended)} ago`;
  if (j.status === "ok") return { text: `Done in ${span(j.ended - j.started)} · ${ago}`, color: t.ansi2 ?? t.accent, icon: "check" };
  if (j.status === "stopped") return { text: `Stopped · ${ago}`, color: t.muted, icon: "close" };
  const what = j.status === "failed" ? `Failed${j.code != null ? ` (exit ${j.code})` : ""}` : j.status === "lost" ? "Lost" : "Timed out";
  return { text: `${what} · ${ago}`, color: t.blocked, icon: "alert" };
}

const boundKeys = (id) => (keys() ?? []).filter((k) => k.action === `${MOD}.run-${id}`).map((k) => k.keys);
const keycap = (t, text) => div().h(20).px(7).flex().items_center().rounded(5).bg(t.raised).border_1().border_color(t.input)
  .font_family(U.mono()).text_size(10.5).font_semibold().child(text);
const dim = (t, text) => div().text_size(11.5).text_color(t.dim).child(text);

function errorsOf(d) {
  const e = {};
  if (!d.name.trim()) e.name = "Write a name.";
  if (d.source === "file" && !d.file.trim()) e.script = "Write the path of a script file, or click Write with an agent….";
  if (d.source === "inline" && !d.script.trim()) e.script = "Write the script.";
  return e;
}

/** Async work of a handler, with the spawn's cx (a handler's cx is gone after an await). Errors toast. */
const spawn = (cx, fn) => cx.spawn(async (cx) => {
  try { await fn(cx); } catch (e) { R.fail("", R.errText(e)); }
  cx.notify();
});

export default class RanchActions extends View {
  init(_p, cx) {
    // Read once: props() in a later callback can answer for another copy.
    this.props = props() ?? {};
    this.handle = cx.focus_handle();
    if (this.props.part === "status") this.initStatus(cx);
    else this.initDialog(cx);
  }

  // ---- status copy ---------------------------------------------------------------------------

  initStatus(cx) {
    if (checking()) return;
    cx.timer.every(2000, (cx) => {
      if (this.watching || !R.anyRunning()) return;
      this.watching = true;
      cx.spawn(async () => {
        await R.checkJobs().catch((e) => console.log(`${MOD}: ${R.errText(e)}`));
        this.watching = false;
      });
    });
    cx.spawn(async () => {
      for (;;) {
        const c = await nextCommand();
        if (c === "open") run("mod.open", { name: MOD });
        else if (c.startsWith("run-")) await this.runById(c.slice(4)).catch((e) => R.fail(c.slice(4), R.errText(e)));
      }
    });
  }

  async runById(id) {
    const target = R.currentTarget();
    const { list, error } = await R.loadList();
    const a = list?.find((x) => x.id === id);
    if (!a) return R.fail(id, error ?? `No action has the id ${id}.`);
    const asks = A.asksOf((await R.scriptText(a)).text ?? "").length;
    if (a.confirm || asks) openOverlay({ mod: MOD, kind: "dialog", width: 640, height: 340 + asks * 58, props: { confirm: a.id, target } });
    else await R.runAction(a, target);
  }

  statusView(t) {
    return h_flex().size_full().items_center().justify_center().bg(t.chrome).border_t(1).border_color(t.border)
      .child(div().id("ra-open").size(22).flex().items_center().justify_center().rounded(5).cursor_pointer()
        .text_color(R.anyRunning() ? t.working : t.dim)
        .hover((s) => s.bg(t.hover).text_color(t.foreground))
        .tooltip("Ranch Actions")
        .on_click(() => run("mod.open", { name: MOD }))
        .child(svg(U.icon("actions")).size(13)));
  }

  // ---- dialog state --------------------------------------------------------------------------

  initDialog(cx) {
    this.overlay = this.props.overlay ?? null;
    this.confirmOnly = Boolean(this.props.confirm);
    this.target = this.confirmOnly ? this.props.target : R.currentTarget();
    this.values = null; // the target's variables, for the header and "Only in"
    this.targetError = "";
    this.list = []; this.listError = null; this.rev = undefined; this.loaded = false;
    this.view = this.confirmOnly ? "confirm" : "list";
    this.selected = 0; this.scroll = ScrollHandle.new();
    this.deleting = null; this.busy = null;
    this.action = null; this.asks = []; // the confirm view
    this.draft = null; this.writer = null; // the form
    this.preview = null; this.previewKey = null;
    this.outputId = null; this.outputText = null;
    this.search = InputState.new({ placeholder: "Search the actions" });
    this.search.on("change", (_e, cx) => { this.selected = 0; this.scroll.scroll_to_item(0); cx.notify(); });
    this.search.on("submit", (_e, cx) => this.runRow(cx, this.visible()[this.selected]));
    if (this.target) {
      cx.spawn(async (cx) => {
        try { this.values = await R.context(this.target); } catch (e) { this.targetError = R.errText(e); }
        cx.notify();
      });
    }
    if (checking()) return;
    bindKeys(cx);
    cx.spawn(async (cx) => {
      for (;;) {
        const c = await nextCommand();
        if (this.view === "list" && (c === "up" || c === "down")) this.move(c === "up" ? -1 : 1);
        cx.notify();
      }
    });
    // Running times in the list, and the live output.
    cx.timer.every(1000, (cx) => {
      if (window()?.visible === false) return;
      if (this.view === "output") this.readOutput(cx);
      else if (R.anyRunning()) cx.notify();
    });
    this.focusSoon(cx, this.confirmOnly ? this.handle : this.search);
  }

  focusSoon(cx, what) { cx.timer.after(40, () => what.focus()); }

  close() { if (this.overlay) closeOverlay(this.overlay); }

  reload(cx) {
    this.rev = R.listRev();
    cx.spawn(async (cx) => {
      const d = await R.loadList();
      this.listError = d.list ? null : d.error;
      if (d.list) this.list = d.list;
      if (this.confirmOnly && !this.loaded) {
        const a = this.list.find((x) => x.id === this.props.confirm);
        if (a) await this.openConfirm(cx, a);
      }
      this.loaded = true;
      cx.notify();
    });
  }

  /** Saves a change of the list; false (after a toast) when it could not. */
  async save(fn) {
    try {
      this.list = await R.updateList(fn);
      this.rev = R.listRev();
      return true;
    } catch (e) {
      R.fail("", `Cannot save: ${R.errText(e)}`);
      return false;
    }
  }

  visible() {
    const q = this.search.value().trim().toLowerCase();
    return this.list.filter((a) => a.name.toLowerCase().includes(q)).sort((a, b) => Number(b.pinned) - Number(a.pinned));
  }

  allowed(a) { return !this.values || A.filterMatches(a.filter, this.values); }

  move(by) {
    const n = this.visible().length;
    if (!n) return;
    this.selected = (this.selected + by + n) % n;
    this.scroll.scroll_to_item(this.selected);
  }

  back(cx) {
    this.view = "list";
    this.draft = null; this.writer = null; this.action = null; this.asks = [];
    this.preview = null; this.previewKey = null; this.outputId = null; this.outputText = null;
    this.focusSoon(cx, this.search);
    cx.notify();
  }

  key(e, cx) {
    if (e.key === "enter" && this.view === "confirm" && !this.asks.length) this.runConfirmed(cx);
    else if (e.key !== "escape") return;
    else if (this.view === "list" || (this.view === "confirm" && this.confirmOnly)) this.close();
    else this.back(cx);
    cx.stop_propagation();
  }

  /** The preview of the form or the confirm view, prepared again when what it depends on changes. */
  updatePreview(cx) {
    const a = this.view === "edit" ? this.collect() : this.view === "confirm" ? this.action : null;
    if (!a) return;
    const answers = this.answers();
    const key = JSON.stringify([a.source, a.script, a.file, a.filter, a.where, a.shell, answers]);
    if (key === this.previewKey) return;
    this.previewKey = key;
    cx.spawn(async (cx) => {
      const p = await R.prepare(a, this.target, answers);
      if (this.previewKey === key) { this.preview = p; cx.notify(); }
    });
  }

  // ---- running -------------------------------------------------------------------------------

  runRow(cx, a) {
    if (!a || !this.allowed(a)) return;
    if (this.busy) return R.fail("", `${this.list.find((x) => x.id === this.busy)?.name ?? "An action"} is still starting.`);
    spawn(cx, async (cx) => {
      const asks = A.asksOf((await R.scriptText(a)).text ?? "");
      if (a.confirm || asks.length) await this.openConfirm(cx, a);
      else await this.exec(cx, a);
    });
  }

  async openConfirm(cx, a) {
    const text = (await R.scriptText(a)).text ?? "";
    this.action = a;
    this.asks = A.asksOf(text).map((q) => {
      const state = InputState.new({ value: q.def, placeholder: q.label });
      state.on("change", (_e, cx) => cx.notify());
      state.on("submit", (_e, cx) => this.runConfirmed(cx));
      return { label: q.label, state };
    });
    this.preview = null; this.previewKey = null;
    this.view = "confirm";
    this.focusSoon(cx, this.asks[0]?.state ?? this.handle);
  }

  answers() {
    return this.view === "confirm" && this.asks.length ? Object.fromEntries(this.asks.map((f) => [f.label, f.state.value()])) : null;
  }

  runConfirmed(cx) {
    const a = this.action, p = this.preview;
    if (!a || !p || p.error || this.busy) return;
    const answers = this.answers();
    spawn(cx, (cx) => this.exec(cx, a, answers));
  }

  async exec(cx, a, answers = null) {
    this.busy = a.id;
    cx.notify();
    let where = null;
    try { where = await R.runAction(a, this.target, answers); } finally { this.busy = null; }
    if (where === "tab" || (where && this.confirmOnly)) this.close();
    else if (where) this.back(cx);
  }

  // ---- background output ---------------------------------------------------------------------

  openOutput(cx, a) {
    this.outputId = a.id; this.outputText = null; this.outputAt = 0;
    this.view = "output";
    this.handle.focus();
    this.readOutput(cx);
    cx.notify();
  }

  /** Every second while the job runs, once after it ended. */
  readOutput(cx) {
    const id = this.outputId, j = R.jobs()[id];
    if (!id || this.reading || (!R.isRunning(j) && this.outputText != null && this.outputAt > (j?.ended ?? 0))) return;
    this.reading = true;
    cx.spawn(async (cx) => {
      try { this.outputText = await R.jobOutput(id); } catch { this.outputText ??= ""; }
      this.outputAt = Date.now();
      this.reading = false;
      cx.notify();
    });
  }

  // ---- editing -------------------------------------------------------------------------------

  edit(cx, a) {
    const d = A.normalize(a ? { ...a } : {});
    const input = (value, placeholder) => {
      const s = InputState.new({ value, placeholder });
      s.on("change", (_e, cx) => cx.notify());
      return s;
    };
    this.draft = d; this.isNew = !a; this.showErrors = false; this.writer = null;
    this.f = {
      name: input(d.name, "Example: Sync the repository"),
      file: input(d.file, "Example: ~/scripts/sync.sh, or empty: Write with an agent… picks it"),
      filter: input(d.filter, "Example: ~/code/shop, blog"),
    };
    this.script = TextareaState.new({ value: d.script, placeholder: "Example:\ngit pull --ff-only && npm install", rows: 7 });
    this.script.on("change", (_e, cx) => cx.notify());
    this.preview = null; this.previewKey = null;
    this.view = "edit";
    this.focusSoon(cx, this.f.name);
    cx.notify();
  }

  collect() {
    return {
      ...this.draft,
      name: this.f.name.value().trim(), file: this.f.file.value().trim(), filter: this.f.filter.value().trim(),
      script: this.script.value().replace(/\s+$/, ""),
    };
  }

  /** A click on a form control: the change, then the keyboard back to the dialog so Esc works. */
  set(cx, fn) { fn(this.draft); this.handle.focus(); cx.notify(); }

  saveDraft(cx) {
    const d = this.collect();
    if (Object.keys(errorsOf(d)).length) { this.showErrors = true; cx.notify(); return; }
    spawn(cx, async (cx) => { if (await this.save(R.upsert({ ...d, updatedAt: Date.now() }))) this.back(cx); });
  }

  pickFile(cx) {
    spawn(cx, async () => {
      const file = (await pickFiles({ prompt: "Choose script" }))?.[0];
      if (file && this.view === "edit") this.f.file.set_value(A.shortPath(file, R.homeDir()));
    });
  }

  openWriter(cx) {
    const desc = TextareaState.new({ placeholder: "Example: pull the branch, then install the npm packages", rows: 4 });
    desc.on("change", (_e, cx) => cx.notify());
    const w = this.writer = { desc, agents: null, agent: null, error: "", busy: false };
    cx.spawn(async (cx) => {
      try { w.agents = (await knownAgents()).filter((x) => x.installed); } catch { w.agents = []; }
      w.agent = w.agents[0]?.key ?? null;
      cx.notify();
    });
    this.focusSoon(cx, desc);
    cx.notify();
  }

  /** Saves the action as a file action, opens the agent in a tab to write that file, closes the dialog. */
  startWriter(cx) {
    const w = this.writer;
    if (!w || w.busy) return;
    const d = this.collect(), what = w.desc.value().trim(), agent = w.agents?.find((x) => x.key === w.agent);
    w.error = !d.name ? "Write a name for the action first." : !what ? "Write what the script must do." : !agent ? "Choose an agent." : "";
    if (w.error) return cx.notify();
    const path = A.writerPath(d, this.list, R.scriptsDir(), R.homeDir());
    const saved = { ...d, source: "file", file: A.shortPath(path, R.homeDir()), updatedAt: Date.now() };
    w.busy = true;
    spawn(cx, async () => {
      if (!(await this.save(R.upsert(saved)))) { w.busy = false; return; }
      // Saved now: the form shows the file, and Save (not Create).
      this.draft = { ...this.draft, source: "file", file: saved.file };
      this.f.file.set_value(saved.file);
      this.isNew = false;
      try {
        await R.startWriter({ path, name: d.name, agent, what, space: this.target?.space ?? focused()?.space });
      } catch (e) {
        w.busy = false;
        w.error = `The agent did not start: ${R.errText(e)}`;
        return;
      }
      this.close();
    });
  }

  // ---- views ---------------------------------------------------------------------------------

  render(cx) {
    const t = theme();
    if (this.props.part === "status") return this.statusView(t);
    if (R.listRev() !== this.rev) this.reload(cx);
    if (!checking() && keysSign() !== boundFor) cx.spawn(async (cx) => { await null; bindKeys(cx); });
    this.updatePreview(cx);
    const body = this.view === "edit" ? this.editView(t)
      : this.view === "confirm" ? this.confirmView(t)
      : this.view === "output" ? this.outputView(t)
      : this.listView(t);
    return v_flex().id("ranch-actions").size_full().min_h(0).bg(t.popover).text_color(t.foreground)
      .track_focus(this.handle)
      .on_key_down((e, cx) => this.key(e, cx))
      .child(body);
  }

  closeFn() { return this.overlay ? () => this.close() : null; }

  listView(t) {
    const shown = this.visible();
    if (this.selected >= shown.length) this.selected = Math.max(0, shown.length - 1);
    const tg = this.target;
    const sub = this.values ? `${A.shortPath(tg.folder, R.homeDir())}${tg.branch ? ` · ${tg.branch}` : ""}`
      : this.targetError || (tg ? "Reading the terminal…" : "Open Ranch Actions from a tab with a terminal.");
    return v_flex().size_full().min_h(0)
      .child(U.header(t, { iconName: "actions", title: "Ranch Actions", sub, close: this.closeFn(),
        right: U.button(t, "ra-new", "New", (cx) => this.edit(cx, null), { kind: "primary", iconName: "plus" }) }))
      .when(Boolean(this.listError), (e) => e.child(h_flex().mx(16).mt(12).p(10).rounded(8).bg(U.tint(t.blocked, "1c"))
        .child(U.errorLine(t, this.listError))))
      .when(this.list.length === 0, (e) => e.child(this.emptyView(t)))
      .when(this.list.length > 0, (e) => e
        .child(div().w_full().px(16).pt(12).flex_none().key_context("RanchActionsSearch").child(U.field(t, this.search)))
        .child(shown.length
          ? v_flex().id("ra-list").flex_1().min_h(0).overflow_y_scrollbar().track_scroll(this.scroll).p(16).gap(6)
            .children(shown.map((a, i) => this.row(t, a, i)))
          : v_flex().flex_1().items_center().justify_center().child(dim(t, "No action has this name.")))
        .child(h_flex().w_full().h(34).px(16).gap(14).items_center().flex_none().border_t(1).border_color(t.border)
          .text_size(11).text_color(t.dim).child("↑ ↓ select").child("Enter run").child("Esc close")));
  }

  emptyView(t) {
    const example = (name, icon, script) => A.normalize({ name, icon, script });
    const add = (cx) => spawn(cx, () => this.save((l) => [...l,
      example("Show Git status", "git-branch", "git status --short --branch"),
      example("DDEV project details", "server", "ddev describe")]));
    return v_flex().flex_1().items_center().justify_center().gap(14).p(30)
      .child(U.tile(t, "actions", t.accent, 56))
      .child(v_flex().items_center().gap(4)
        .child(div().text_size(15).font_semibold().child("No actions yet"))
        .child(dim(t, "Save a project command and run it in its own tab.")))
      .child(h_flex().gap(8)
        .child(U.button(t, "ra-examples", "Add 2 examples", add, { iconName: "file", tip: "Saves Show Git status and DDEV project details" }))
        .child(U.button(t, "ra-new-empty", "New action", (cx) => this.edit(cx, null), { kind: "primary", iconName: "plus" })));
  }

  row(t, a, i) {
    const ok = this.allowed(a), selected = i === this.selected, color = ok ? t.accent : t.dim;
    const j = R.jobs()[a.id], bg = R.isRunning(j), parts = A.filterParts(a.filter);
    const lines = a.script.trim() ? a.script.trim().split(/\r?\n/).length : 0;
    const src = (a.source === "file" ? a.file.split("/").pop() || "(no file)" : lines === 1 ? "1 line" : `${lines} lines`)
      + (a.shell !== "auto" ? ` · ${A.SHELL_LABEL[a.shell]}` : "");
    const st = j && jobState(t, j);
    const jobChip = st && h_flex().id(`ra-job-${i}`).flex_none().gap(5).items_center().h(20).px(7).rounded(5).cursor_pointer()
      .bg(U.tint(st.color, "14")).border_1().border_color(U.tint(st.color, "55")).hover((s) => s.bg(U.tint(st.color, "2a")))
      .tooltip(j.reason ? `${j.reason} Click to see the output.` : "Click to see the output.")
      .on_click((_e, cx) => { cx.stop_propagation(); this.openOutput(cx, a); })
      .child(svg(U.icon(st.icon)).size(11).flex_none().text_color(st.color).when(Boolean(st.spin), (e) => e.spin(900)))
      .child(div().text_size(11).text_color(st.color).child(st.text));
    const chips = h_flex().gap(6).flex_wrap()
      .child(U.chip(t, a.source === "file" ? "file" : "code", src))
      .child(a.where === "background" ? U.chip(t, "server", "background") : U.chip(t, "plus", "new tab"))
      .when(a.confirm || (a.source === "inline" && A.asksOf(a.script).length > 0), (e) => e.child(U.chip(t, "check", "asks first")))
      .when(parts.length > 0, (e) => e.child(U.chip(t, "filter", parts.join(", "))))
      .children(boundKeys(a.id).map((k) => keycap(t, k)))
      .when(Boolean(jobChip), (e) => e.child(jobChip));
    const spinning = bg || this.busy === a.id;
    const runButton = h_flex().id(`ra-run-${i}`).h(28).px(10).gap(5).items_center().flex_none().rounded(7)
      .bg(U.tint(color, "1a")).text_color(color).text_size(12).font_medium()
      .tooltip(bg ? "Running in the background: click to see the output" : ok ? "Run (Enter)" : `Runs only in: ${parts.join(", ")}`)
      .when(bg || ok, (e) => e.cursor_pointer().hover((s) => s.bg(U.tint(t.accent, "33")))
        .on_click((_e, cx) => { cx.stop_propagation(); if (bg) this.openOutput(cx, a); else this.runRow(cx, a); }))
      .child(svg(U.icon(spinning ? "refresh" : "play")).size(12).text_color(color).when(spinning, (e) => e.spin(900)))
      .child(bg ? "Output" : "Run");
    const deleting = this.deleting === a.id;
    return h_flex().id(`ra-row-${i}`).w_full().px(12).py(10).gap(12).items_center().rounded(10).cursor_pointer()
      .border_1().border_color(selected ? t.accent : t.border).bg(selected ? t.hover : t.surface)
      .when(!ok, (e) => e.opacity(0.7))
      .on_click((_e, cx) => { this.selected = i; this.search.focus(); cx.notify(); })
      .child(U.tile(t, a.icon, color, 36))
      .child(v_flex().flex_1().min_w(0).gap(5)
        .child(div().truncate().text_size(13.5).font_semibold().child(a.name || "(no name)"))
        .child(chips))
      .child(h_flex().gap(4).items_center().flex_none()
        .child(runButton)
        .child(U.iconButton(t, `ra-pin-${i}`, "pin", a.pinned ? "Remove from favorites" : "Favorite",
          (cx) => spawn(cx, () => this.save((l) => l.map((x) => (x.id === a.id ? { ...x, pinned: !x.pinned, updatedAt: Date.now() } : x)))),
          a.pinned ? t.accent : null))
        .child(U.iconButton(t, `ra-edit-${i}`, "pencil", "Edit", (cx) => this.edit(cx, a)))
        .child(U.iconButton(t, `ra-del-${i}`, "trash", deleting ? "Click again to delete" : "Delete", (cx) => {
          if (!deleting) { this.deleting = a.id; cx.notify(); return; }
          this.deleting = null;
          spawn(cx, async () => { if (await this.save((l) => l.filter((x) => x.id !== a.id))) R.dropJob(a.id); });
        }, deleting ? t.blocked : null)));
  }

  previewView(t) {
    const p = this.preview;
    if (!p) return dim(t, "Reading the terminal…");
    if (p.error) return U.errorLine(t, p.error, p.info ? t.muted : t.blocked);
    return v_flex().gap(6).w_full()
      .child(div().text_size(11.2).text_color(t.dim).child(p.how))
      .child(U.code(t, p.expanded).id("ra-preview").max_h(150).overflow_y_scrollbar());
  }

  writerPanel(t) {
    const w = this.writer;
    const path = A.shortPath(A.writerPath(this.collect(), this.list, R.scriptsDir(), R.homeDir()), R.homeDir());
    return v_flex().w_full().gap(8).p(12).rounded(8).border_1().border_color(t.input).bg(t.surface)
      .child(div().text_size(12).font_medium().child("What must the script do, or what must change?"))
      .child(U.area(t, w.desc))
      .child(!w.agents ? dim(t, "Looking for agents…")
        : w.agents.length ? U.segmented(t, "ra-agent", w.agents.map((x) => ({ value: x.key, label: x.name })), w.agent, (v, cx) => { w.agent = v; cx.notify(); })
        : U.errorLine(t, "No agent is installed."))
      .child(dim(t, `Start saves the action with the script file ${path}, then the agent writes it in a new tab. Run the action when it is done.`))
      .when(Boolean(w.error), (e) => e.child(U.errorLine(t, w.error)))
      .child(h_flex().gap(8)
        .child(U.button(t, "ra-agent-go", w.busy ? "Starting…" : "Start", (cx) => this.startWriter(cx), { kind: "primary", iconName: "sparkles", disabled: w.busy || !w.agents?.length }))
        .child(U.button(t, "ra-agent-cancel", "Cancel", (cx) => { this.writer = null; cx.notify(); })));
  }

  editView(t) {
    const d = this.draft, live = this.collect();
    const errs = this.showErrors ? errorsOf(live) : {};
    const firstError = Object.values(errs)[0] ?? "";
    const pick = (field) => (v, cx) => this.set(cx, (x) => { x[field] = v; });
    const insert = (text) => (cx) => { this.script.replace(text); this.script.focus(); cx.notify(); };
    const tokens = [...A.VARIABLES, ["ask:Name", "Asks for a value before the run. {ask:Name=default} gives a default."]];
    const script = v_flex().gap(8).w_full()
      .child(U.segmented(t, "ra-src", [{ value: "inline", label: "Inline" }, { value: "file", label: "Script file" }], d.source, pick("source")))
      .when(d.source === "inline", (e) => e
        .child(U.area(t, this.script).font_family(U.mono()))
        .child(h_flex().flex_wrap().gap(5).children(tokens.map(([n, tip], i) => div().id(`ra-var-${i}`).h(22).px(8).flex().items_center().rounded(6)
          .cursor_pointer().bg(U.tint(t.accent, "16")).text_color(t.accent).font_family(U.mono()).text_size(11)
          .hover((s) => s.bg(U.tint(t.accent, "2a"))).tooltip(tip).on_click((_e, cx) => insert(`{${n}}`)(cx)).child(`{${n}}`)))))
      .when(d.source === "file", (e) => e.child(h_flex().gap(8).w_full()
        .child(div().flex_1().min_w(0).child(U.field(t, this.f.file)))
        .child(U.button(t, "ra-pick", "Choose…", (cx) => this.pickFile(cx), { iconName: "file" }))))
      .child(this.writer ? this.writerPanel(t)
        : U.button(t, "ra-agent", "Write with an agent…", (cx) => this.openWriter(cx), { iconName: "sparkles", tip: "An agent writes or changes the script file from your description" }));
    const bound = boundKeys(d.id);
    const form = v_flex().w_full()
      .child(U.formRow(t, "Name", "Shown in the list.", U.field(t, this.f.name), errs.name))
      .child(U.formRow(t, "Icon", null, h_flex().flex_wrap().gap(4).children(A.ICONS.map((name, i) => div().id(`ra-icon-${i}`).size(30)
        .flex().items_center().justify_center().rounded(7).cursor_pointer().tooltip(name)
        .border_1().border_color(d.icon === name ? t.accent : t.border).bg(d.icon === name ? U.tint(t.accent, "22") : t.background)
        .hover((s) => s.bg(t.hover)).on_click((_e, cx) => pick("icon")(name, cx))
        .child(svg(U.icon(name)).size(15).text_color(d.icon === name ? t.accent : t.muted))))))
      .child(U.formRow(t, "Script", d.source === "inline"
        ? "A click on a variable inserts it. Its value comes quoted: write cd {repo}, not cd \"{repo}\"."
        : "A .sh, .zsh, .py or .js file (~ is your home folder). Variables in the file get their values too.", script, errs.script))
      .child(U.formRow(t, "Shell", "Auto: sh, or the file's extension. Python runs with python3.",
        U.segmented(t, "ra-shell", A.SHELL_CHOICES.map((s) => ({ value: s, label: A.SHELL_LABEL[s] })), d.shell, pick("shell"))))
      .child(U.formRow(t, "Preview", "With the values of the terminal Ranch Actions opened from.", this.previewView(t)))
      .child(U.formRow(t, "Where it runs", "A new tab keeps its output. Background runs without a terminal; the list shows its output.",
        U.segmented(t, "ra-where", [{ value: "tab", label: "New tab" }, { value: "background", label: "Background" }], d.where, pick("where"))))
      .child(U.formRow(t, "Ask before run", "Shows the script and asks before it runs.", U.toggle(t, "ra-confirm", d.confirm, (cx) => this.set(cx, (x) => { x.confirm = !x.confirm; }))))
      .child(U.formRow(t, "Favorite", "Listed first.", U.toggle(t, "ra-pinned", d.pinned, (cx) => this.set(cx, (x) => { x.pinned = !x.pinned; }))))
      .child(U.formRow(t, "Only in", "Folders (and everything in them) or repository names, separated by commas. * works. Empty: everywhere.", U.field(t, this.f.filter)))
      .child(U.formRow(t, "Key", "Bind it in keys.json, for example:", v_flex().gap(6)
        .child(div().text_size(11.5).font_family(U.mono()).text_color(t.muted).child(`"ctrl-shift-1": "${MOD}.run-${d.id}"`))
        .child(h_flex().gap(6).flex_wrap().children(bound.map((k) => keycap(t, k))).when(!bound.length, (e) => e.child(dim(t, "No key yet."))))));
    return v_flex().size_full().min_h(0)
      .child(U.header(t, { back: (cx) => this.back(cx), iconName: d.icon, title: live.name || (this.isNew ? "New action" : "(no name)"), close: this.closeFn() }))
      .child(v_flex().id("ra-form").flex_1().min_h(0).overflow_y_scrollbar().px(24).py(4).child(form))
      .child(U.footer(t)
        .child(h_flex().flex_1().min_w(0).when(Boolean(firstError), (e) => e.child(U.errorLine(t, firstError))))
        .child(U.button(t, "ra-cancel", "Cancel", (cx) => this.back(cx)))
        .child(U.button(t, "ra-save", this.isNew ? "Create" : "Save", (cx) => this.saveDraft(cx), { kind: "primary", iconName: "check" })));
  }

  confirmView(t) {
    const a = this.action, p = this.preview;
    return v_flex().size_full().min_h(0)
      .child(U.header(t, { iconName: a?.icon ?? "zap", title: a ? `Run ${a.name}?` : this.loaded ? "The action is gone." : "Reading…",
        sub: p && !p.error ? p.how : null, close: this.closeFn() }))
      .child(v_flex().id("ra-confirm").flex_1().min_h(0).overflow_y_scrollbar().p(16).gap(10)
        .children(this.asks.map((f) => v_flex().w_full().gap(4)
          .child(div().text_size(11.5).font_medium().text_color(t.muted).child(f.label))
          .child(U.field(t, f.state))))
        .when(Boolean(a), (e) => e.child(!p ? dim(t, "Reading the terminal…") : p.error ? U.errorLine(t, p.error) : U.code(t, p.expanded))))
      .child(U.footer(t).justify_end()
        .child(U.button(t, "ra-no", "Cancel", (cx) => (this.confirmOnly ? this.close() : this.back(cx))))
        .child(U.button(t, "ra-yes", "Run", (cx) => this.runConfirmed(cx), { kind: "primary", iconName: "play", disabled: !p || Boolean(p.error) || Boolean(this.busy) })));
  }

  outputView(t) {
    const id = this.outputId, j = R.jobs()[id], st = jobState(t, j), running = R.isRunning(j);
    const name = this.list.find((x) => x.id === id)?.name ?? j?.name ?? "Output";
    const lines = String(this.outputText ?? "").replace(/\s+$/, "").split(/\r?\n/);
    const cut = Math.max(0, lines.length - MAX_LINES);
    const text = this.outputText == null ? dim(t, "Reading the output…")
      : !this.outputText.trim() ? dim(t, running ? "No output yet." : "No output.")
      : v_flex().w_full().font_family(U.mono()).text_size(11)
        .when(cut > 0, (e) => e.child(div().text_color(t.dim).child(`(${cut} older lines are not shown)`)))
        .children(lines.slice(cut).map((l) => div().w_full().whitespace_normal().child(l || " ")));
    return v_flex().size_full().min_h(0)
      .child(U.header(t, { back: (cx) => this.back(cx), iconName: st.icon, color: st.color, title: name, sub: ["In the background", st.text].filter(Boolean).join(" · "), close: this.closeFn() }))
      .child(v_flex().id("ra-output").flex_1().min_h(0).overflow_y_scrollbar().p(16).gap(10)
        .when(Boolean(j?.reason) && !running && j.status !== "stopped", (e) => e.child(U.errorLine(t, j.reason)))
        .child(div().w_full().p(10).rounded(7).bg(t.background).border_1().border_color(t.border).child(text)))
      .child(U.footer(t)
        .child(div().flex_1().text_size(11).text_color(t.dim).child(running ? "The output follows the job. A background job cannot answer a question." : ""))
        .when(running, (e) => e.child(U.button(t, "ra-stop", "Stop", (cx) => spawn(cx, () => R.stopJob(id)), { kind: "danger", iconName: "close" })))
        .child(U.button(t, "ra-out-back", "Back", (cx) => this.back(cx))));
  }
}
