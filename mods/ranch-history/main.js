// ranch-history: Claude Code and Codex sessions, their transcripts, and resume. Spec: docs/history.md.

import { View, div, svg, image, list } from "gpui-kit";
import { v_flex, h_flex, InputState, Input, TextView, Scrollbar } from "gpui-base";
import { checking, exec, focused, panes, spaces, appHome, home, theme, settings, run } from "herdr";
import { ago, clock, inside, short, filterSessions, LIMIT } from "./session.js";

const TOOL_LINES = 6;

// history.py does the reading (see its docstring); a cold index of every transcript takes seconds.
async function history(args) {
  const r = await exec("python3", [`${appHome()}/mods/ranch-history/history.py`, ...args], { timeout: 120000 });
  if (r.code !== 0) throw new Error(r.stderr.trim().split("\n").pop() || `exit ${r.code}`);
  return JSON.parse(r.stdout);
}

// The folder the panel follows: the focused pane's, else the active space's.
function currentFolder() {
  const f = focused(), pane = f?.pane ? panes().find((p) => p.pane === f.pane) : null;
  return pane?.cwd || f?.cwd || spaces().find((s) => s.active)?.folder || null;
}

const AGENTS = {
  claude: { name: "Claude", icon: "icons/claude.svg", resume: (id) => ["claude", "--resume", id] },
  codex: { name: "Codex", icon: "icons/codex.svg", resume: (id) => ["codex", "resume", id] },
};

const resume = (s) => run("tab.new", { argv: AGENTS[s.agent].resume(s.id), ...(s.cwd ? { folder: s.cwd } : {}) });
const icon = (s, size) => image(AGENTS[s.agent].icon).size(size).flex_none();

export default class RanchHistory extends View {
  init(_props, cx) {
    this.home = home();
    this.sessions = [];
    this.scope = "here";
    this.query = "";
    this.open = null; // the session being read
    this.transcript = null; // { total, messages } once loaded
    this.handle = cx.focus_handle();
    this.input = InputState.new({ placeholder: "Search sessions" });
    this.input.on("change", (_e, cx) => { this.query = this.input.value(); cx.notify(); });
    this.input.on("focus", (_e, cx) => { this.typing = true; cx.notify(); });
    this.input.on("blur", (_e, cx) => { this.typing = false; cx.notify(); });
    if (checking()) return;
    this.refresh(cx);
    cx.timer.every(20000, (cx) => this.refresh(cx));
  }

  refresh(cx) {
    if (this.loading) return;
    this.loading = true;
    cx.notify();
    cx.spawn(async (cx) => {
      try { this.sessions = await history(["list"]); this.error = null; }
      catch (e) { this.error = `Cannot read history: ${e.message}`; }
      this.loading = false;
      cx.notify();
    });
  }

  // "This folder" is the git repo the folder is in, else the folder itself.
  followFolder(cx) {
    const cwd = currentFolder();
    if (cwd === this.cwd) return;
    this.cwd = this.root = cwd;
    if (!cwd) return;
    cx.spawn(async (cx) => {
      const r = await exec("git", ["rev-parse", "--show-toplevel"], { cwd }).catch(() => null);
      if (this.cwd === cwd && r?.code === 0) { this.root = r.stdout.trim(); cx.notify(); }
    });
  }

  show(s, cx) {
    this.open = s;
    this.transcript = this.loadError = null;
    cx.spawn(async (cx) => {
      try { const tr = await history(["show", s.agent, s.file]); if (this.open === s) this.transcript = tr; }
      catch (e) { if (this.open === s) this.loadError = e.message; }
      cx.notify();
    });
  }

  back() {
    this.open = this.transcript = null;
  }

  header(t, children) {
    return h_flex().h(42).flex_none().px(14).gap(8).items_center().border_b(1).border_color(t.border).children(children);
  }

  chip(id, label, on, t, onClick) {
    return div().id(id).h(24).px(8).flex().flex_none().items_center().rounded(6).cursor_pointer().text_size(11.5)
      .bg(on ? t.selected : t.background).text_color(on ? t.foreground : t.muted).border_1().border_color(on ? t.border : t.background)
      .hover((s) => s.bg(t.hover)).on_click(onClick).child(label);
  }

  renderList(t) {
    const here = this.scope === "here";
    const rows = filterSessions(this.sessions, { scope: this.scope, root: this.root, query: this.query });
    const empty = this.error ?? (this.loading && !this.sessions.length ? "Loading sessions…"
      : here && !this.root ? "No folder" : this.query ? "No matching sessions" : here ? "No sessions in this folder" : "No sessions");
    return v_flex().size_full().min_h(0)
      .child(this.header(t, [
        div().font_semibold().child("History"),
        div().px(5).py(1).rounded(4).border_1().border_color(t.border).text_size(10).text_color(t.muted).child(`${rows.length}`),
        div().flex_1(),
        this.chip("scope-here", "This folder", here, t, (_e, cx) => { this.scope = "here"; cx.notify(); }),
        this.chip("scope-all", "All", !here, t, (_e, cx) => { this.scope = "all"; cx.notify(); }),
        div().id("history-refresh").size(24).flex().items_center().justify_center().rounded(6).cursor_pointer().text_color(t.dim)
          .hover((s) => s.bg(t.hover).text_color(t.foreground)).tooltip("Refresh").on_click((_e, cx) => this.refresh(cx))
          .child(svg("mods/ranch-history/history.svg").size(14).when(this.loading, (el) => el.spin(900))),
      ]))
      .child(div().flex_none().p(10).border_b(1).border_color(t.border)
        .child(div().id("history-search").h(30).px(10).flex().items_center().rounded(8).border_1().border_color(this.typing ? t.accent : t.border)
          .cursor_text().on_mouse_down("left", (_e, cx) => cx.stop_propagation())
          .child(Input.new(this.input).h_full().text_size(12).text_color(t.foreground))))
      .child(v_flex().id("history-list").flex_1().min_h(0).overflow_y_scrollbar().p(6).gap(2)
        .when(!rows.length, (el) => el.child(div().p(8).text_color(this.error ? t.ansi1 : t.dim).child(empty)))
        .children(rows.slice(0, LIMIT).map((s) => this.row(s, here, t))))
      .when(rows.length > LIMIT, (el) => el.child(div().px(12).py(4).text_size(11).text_color(t.dim)
        .child(`Showing the ${LIMIT} most recent of ${rows.length}; search to narrow`)));
  }

  row(s, here, t) {
    return h_flex().id(`session-${s.agent}-${s.id}`).flex_none().px(8).py(7).gap(10).items_center().rounded(8).cursor_pointer()
      .hover((st) => st.bg(t.hover)).on_click((_e, cx) => this.show(s, cx))
      .child(icon(s, 16))
      .child(v_flex().flex_1().min_w(0).gap(2)
        .child(div().text_size(12.5).truncate().child(s.title))
        .child(div().text_size(11).text_color(t.dim).truncate()
          .child([ago(s.updated), `${s.turns} ${s.turns === 1 ? "prompt" : "prompts"}`, ...(here ? [] : [short(s.cwd, this.home)])].join(" · "))))
      .child(div().id(`resume-${s.agent}-${s.id}`).size(24).flex().flex_none().items_center().justify_center().rounded(6).cursor_pointer()
        .text_color(t.dim).hover((st) => st.bg(t.solid).text_color(t.solid_foreground)).tooltip("Resume")
        .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
        .on_click((_e, cx) => { cx.stop_propagation(); resume(s); })
        .child(svg("mods/ranch-history/resume.svg").size(11)));
  }

  renderSession(t) {
    const s = this.open, tr = this.transcript;
    const note = this.loadError ?? (!tr ? "Loading transcript…" : !tr.messages.length ? "No messages"
      : tr.total > tr.messages.length ? `Showing the last ${tr.messages.length} of ${tr.total} entries` : null);
    return v_flex().size_full().min_h(0)
      .child(this.header(t, [
        div().id("history-back").size(24).flex().flex_none().items_center().justify_center().rounded(6).cursor_pointer().text_size(16)
          .text_color(t.muted).hover((st) => st.bg(t.hover).text_color(t.foreground)).tooltip("Back")
          .on_click((_e, cx) => { this.back(); cx.notify(); }).child("‹"),
        icon(s, 16),
        div().flex_1().min_w(0).font_semibold().truncate().child(s.title),
      ]))
      .child(h_flex().flex_none().px(14).py(8).gap(8).items_center().border_b(1).border_color(t.border).text_size(11).text_color(t.dim)
        .child(v_flex().flex_1().min_w(0).gap(2)
          .child(div().truncate().child(short(s.cwd, this.home) || "(unknown folder)"))
          .child(div().truncate().child(`${clock(s.created)} → ${ago(s.updated)}`)))
        .child(div().id("history-resume").h(28).px(12).flex().flex_none().items_center().rounded(7).cursor_pointer().text_size(12)
          .bg(t.solid).text_color(t.solid_foreground).on_click(() => resume(s)).child("Resume")))
      .when(Boolean(note), (el) => el.child(div().flex_none().px(14).py(8).text_size(11)
        .text_color(this.loadError ? t.ansi1 : t.dim).child(note)))
      .when(Boolean(tr?.messages.length), (el) => el.child(this.renderTranscript(s, tr.messages, t)));
  }

  renderTranscript(s, messages, t) {
    const n = messages.length, id = `transcript-${s.agent}-${s.id}`; // per session: each keeps its own scroll position
    return div().relative().flex_1().min_h(0)
      .child(list(id, n, (i) => `m${i}`, (i) =>
        div().w_full().pt(i === 0 ? 12 : 0).pb(i === n - 1 ? 12 : 10).child(this.message(messages[i], i, t))).size_full())
      .child(Scrollbar.vertical(id).absolute().inset_0());
  }

  message(m, i, t) {
    if (m.role === "tool") {
      const lines = m.text.split("\n");
      return v_flex().mx(12).px(10).py(5).rounded(6).bg(t.surface).border_1().border_color(t.border)
        .font_family(settings().font_family ?? "JetBrains Mono").text_size(10.5).text_color(t.dim)
        .children(lines.slice(0, TOOL_LINES).map((line) => div().truncate().child(`▸ ${line}`)))
        .when(lines.length > TOOL_LINES, (el) => el.child(div().child(`… ${lines.length - TOOL_LINES} more tool calls`)));
    }
    const user = m.role === "user";
    return v_flex().mx(12).gap(4).when(user, (el) => el.px(10).py(8).rounded(8).bg(t.raised))
      .child(h_flex().gap(6).text_size(10.5).text_color(t.dim)
        .child(div().font_semibold().text_color(user ? t.accent : t.muted).child(user ? "You" : AGENTS[this.open.agent].name))
        .child(div().child(clock(m.time))))
      .child(div().text_size(12.5).child(TextView.markdown(`msg-${i}`, m.text).selectable()));
  }

  render(cx) {
    this.followFolder(cx);
    const t = theme();
    return v_flex().id("ranch-history").size_full().min_h(0).rounded(10).overflow_hidden().bg(t.background).border_1().border_color(t.border)
      .text_color(t.foreground).text_size(13).track_focus(this.handle)
      .on_key_down((e, cx) => {
        if (e.key !== "escape") return;
        if (this.typing) { this.typing = false; this.handle.focus(); }
        else if (this.open) this.back();
        else return;
        cx.stop_propagation();
        cx.notify();
      })
      .child(this.open ? this.renderSession(t) : this.renderList(t));
  }
}
