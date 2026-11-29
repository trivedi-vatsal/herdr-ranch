// Ranch Usage: every provider's limits and token history (docs/usage.md). The dialog
// (`mod.open {name: "ranch-usage"}`, Cmd+Shift+U), the same view in a panel block, and the
// sidebar widget (`props.role: "side"`, glance.js).
//
//   collect()  runs the collector (sources.js bundle()) here and on every connected machine,
//              reduces each history provider's rows apart (reduce.js) and keeps the result as
//              the snapshot shown at the next open; polls the limits-only providers (glance.js)
//   render()   a tab row: Overview (every provider's worst limit, one verdict, then a chosen
//              history provider's week and history) or one provider's tab

import { View, div, svg, PathBuilder, Background } from "gpui-kit";
import { v_flex, h_flex, ScrollHandle } from "gpui-base";
import { exec, readTextFile, writeTextFile, home, appHome, checking, machines, spaces, panes, agents, theme, settings, shared, setShared, run, props, nextCommand, closeOverlay, window as app } from "herdr";
import { prepare, forAgent, weekView, rangeView, yearView, burning, tokens, weekSpan, shiftDay, RANGES, WEEKDAYS, MONTHS, SCRATCH_KEY, YEAR_WEEKS, COLORS, TOP } from "./reduce.js";
import { HOUR_MS, WEEK_MS, localMidnight, nextLocalMidnight, usableStart, evenAt } from "./pace.js";
import { judge, limitBlock, paceWords, levelColor, dayWord, clock, dur, dryAt, shortWhen, windowsOf, windowName, worstOf, OLD } from "./limits.js";
import Glance, { agentIcon, publishLimits, poll, readings } from "./glance.js";
import { SOURCES, HISTORY, source, bundle } from "./sources.js";
import * as alias from "./alias.js";

const HERE = () => `${appHome()}/mods/ranch-usage`;
const SNAPSHOT = () => `${home()}/.local/state/herdr-usage/view.json`;
const SNAPSHOT_V = 8;
const TAB = "ranch-usage.tab";
const SPINNER = "mods/workspace-chrome/spinner.svg";
const EVERY = 5 * 60_000, EVERY_BUSY = 2 * 60_000, TICK = 30_000, COLLECT_TIMEOUT = 120_000;
const STALE_SAY = 30 * 60_000;           // a reading older than this says its time
const LIST_FIRST = 10, BURNING_MOST = 3, QUIET_MS = 15 * 60_000;
// Project colors, told apart by color-blind eyes; no green (the "ok" level's). The sidebar's
// space-avatar colors (space.colors) map from theme names.
const PALETTE = ["#5b8def", "#e3814f", "#8b7cf6", "#22a99a", "#b08d1e", "#d9649a"];
const MARK = { ansi6: "#22a99a", ansi3: "#e3814f", ansi4: "#5b8def", ansi5: "#8b7cf6", ansi2: "#3fae6a", ansi1: "#d9649a" };
const GREEN = "#3fae6a";
const MONO = "Geist Mono";
const LABEL = 11.5, BODY = 13, SECTION = 15, FIGURE = 20;
const PAD = 24, ROW_H = 20, BAR_H = 26, AXIS_W = 40, AXIS_B = 20;
const CHART_H = 160, LOWER_H = 320, BARS_H = 100, BAR_GUTTER = 44;
const COL_W = { 1: "100%", 2: "50%", 3: "36%" };
const TOK_W = 52, USD_W = 62, SHARE_W = 36, TRACK_W = 44, SPARK_W = 56, SPARK_H = 14;
const CELL_GAP = 2, YEAR_LABELS = 30, RECORDS_W = 200, YEAR_GAP = 36, EARLIER_H = 28;
const STEPS = [0.22, 0.4, 0.58, 0.78, 1]; // the heat map's five steps
const pulse = { from: 0.35, to: 1, period: 1600 };

// ---------------------------------------------------------------- words

const short = (ms) => WEEKDAYS[new Date(ms).getDay()].slice(0, 3);
const date = (ms) => { const t = new Date(ms); return `${t.getDate()} ${MONTHS[t.getMonth()]}`; };
function ago(ms, now) {
  const m = Math.floor((now - ms) / 60_000);
  return m < 1 ? "just now" : m < 60 ? `${m} min ago` : m < 1440 ? `${Math.floor(m / 60)} h ago` : `on ${dayWord(ms, now)} ${clock(ms)}`;
}
const commas = (n) => String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, ",");
// "$4,818", "<$1"; "≈" when the estimated part is 5% of it or more.
const money = (v, est = 0) => (!v ? "$0" : v < 1 ? "<$1" : `${est >= 0.05 * v ? "≈" : ""}$${commas(v)}`);
const cents = (v) => `$${(v >= 1 ? Math.round(v * 10) / 10 : v).toFixed(2)}`;
const share = (f) => (f == null ? "" : f > 0 && f < 0.005 ? "<1%" : `${Math.round(f * 100)}%`);
const label = (id) => source(id)?.label ?? id;
const cap = (s) => s[0].toUpperCase() + s.slice(1);
const textW = (s, size) => s.length * size * 0.56; // about, in the UI font
// A color with its alpha multiplied.
function fade(c, a) {
  if (typeof c !== "string" || !/^#([0-9a-f]{6}|[0-9a-f]{8})$/i.test(c)) return c;
  const v = Math.round(Math.max(0, Math.min(1, (c.length === 9 ? parseInt(c.slice(7), 16) / 255 : 1) * a)) * 255);
  return c.slice(0, 7) + v.toString(16).padStart(2, "0");
}
// The largest of 1, 2, 2.5, 5 × 10^k that fits under `most` twice.
function niceStep(most) {
  const raw = Math.max(most / 2, 1e-9), p = 10 ** Math.floor(Math.log10(raw));
  return [5, 2.5, 2, 1].map((k) => k * p).find((s) => s <= raw) ?? p;
}
const fill = (pts) => PathBuilder.fill().add_polygon(pts, true).build();
const box = (w, h) => fill([[0, 0], [w, 0], [w, h], [0, h]]);
function line(pts, width, dash) {
  const b = PathBuilder.stroke(width).move_to(pts[0][0], pts[0][1]);
  for (const [x, y] of pts.slice(1)) b.line_to(x, y);
  if (dash) b.dash_array(dash);
  return b.build();
}
// A sparkline, each segment its own stroke (the builder has no line join).
function sparkPath(vals) {
  const most = Math.max(...vals) || 1, reach = vals.filter((v) => v > 0).length <= 1 ? 0.4 : 1;
  const pt = (v, i) => [i / (vals.length - 1) * (SPARK_W - 2) + 1, SPARK_H - 1 - v / most * reach * (SPARK_H - 2)];
  const p = PathBuilder.stroke(1.25);
  for (let i = 0; i < vals.length - 1; i++) p.move_to(...pt(vals[i], i)).line_to(...pt(vals[i + 1], i + 1));
  return p.build();
}
const full = (path, bg) => window.paint_path(path, bg).absolute().top(0).left(0).size_full();

// ---------------------------------------------------------------- the view

export default class Usage extends View {
  init(_props, cx) {
    if (props()?.role === "side") { this.glance = new Glance(cx); return; }
    this.overlay = props()?.overlay ?? null; // kept: after an `await`, props() may answer for another copy
    this.handle = cx.focus_handle();
    this.handle.focus();
    this.projectsScroll = ScrollHandle.new();
    this.modelsScroll = ScrollHandle.new();
    this.range = "week";
    this.filter = null;     // a project key
    this.snap = null;       // what is shown (collect())
    this.data = {};         // each history provider's rows of the last collection, for filters
    this.version = 0;
    this.shapes = new Map();
    this.dims = { width: 1280, height: 1000 };
    this.widths = {};       // rulers, and each chart by source
    this.links = new Map(); // project key → space id
    this.busy = false;
    this.failed = null;
    this.hover = {};        // project, bar, chart: { agent, at }, day, week
    this.open = false;      // the projects list shows all
    this.overHist = null;   // Overview: the history provider whose week and history show
    this.lastCollect = 0;
    if (checking()) return;
    cx.timer.after(300, () => this.handle.focus());
    cx.spawn(async (cx) => { await this.restore(); cx.notify(); await this.collect(cx); });
    cx.timer.every(TICK, (cx) => {
      if (app()?.active === false) return;
      const every = agents().some((a) => a.status === "working") ? EVERY_BUSY : EVERY;
      if (!this.busy && Date.now() - this.lastCollect >= every) cx.spawn(async (cx) => this.collect(cx));
      else cx.notify(); // the ages change
    });
    cx.spawn(async (cx) => {
      for (;;) {
        const c = await nextCommand();
        if (c === "refresh") await this.collect(cx, true);
        else if (RANGES.some((r) => r.id === c)) this.choose(c);
        else if (c === "names") this.flipNames();
        else if (c === "overview" || source(c)) this.setTab(c);
        cx.notify();
      }
    });
  }

  render(cx) { return this.glance ? this.glance.render(cx) : this.draw(cx); }

  // ---------------------------------------------------------------- data

  async restore() {
    try {
      this.snapText = await readTextFile(SNAPSHOT());
      const s = JSON.parse(this.snapText);
      if (s?.v === SNAPSHOT_V) { this.snap = s; this.version++; }
    } catch { /* none yet: the first collection writes it */ }
  }

  async save(snap) {
    const text = JSON.stringify(snap);
    try { await writeTextFile(SNAPSHOT(), text, this.snapText ?? null); }
    catch { try { await writeTextFile(SNAPSHOT(), text, await readTextFile(SNAPSHOT()).catch(() => null)); } catch { return; } } // written meanwhile by another copy
    this.snapText = text;
  }

  async collect(cx, force = false) {
    if (this.busy) return;
    this.busy = true;
    this.failed = null;
    cx.notify();
    try {
      const polled = poll(force).catch(() => {});
      const read = (f) => readTextFile(`${HERE()}/${f}`);
      const script = bundle(await Promise.all(HISTORY.map((s) => read(`sources/${s.id}.js`))), await read("collect.mjs"));
      const args = ["--input-type=module", "-e", script, "--"];
      const tz = this.snap?.tz ?? null;
      // Other machines get this Mac's time zone, so their days and hours line up.
      const ask = async (m) => {
        if (m && m.layout !== "ready") return { machine: m.name, error: "unreachable" };
        try {
          const r = m ? await exec(tz ? "env" : "node", tz ? [`TZ=${tz}`, "node", ...args] : args, { on: m.name, timeout: COLLECT_TIMEOUT })
            : await exec("node", args, { timeout: COLLECT_TIMEOUT });
          if (r.code !== 0) return { machine: m?.name ?? null, error: (r.stderr || `exit code ${r.code}`).trim().split("\n")[0] };
          return { machine: m?.name ?? null, doc: JSON.parse(r.stdout) };
        } catch (e) { return { machine: m?.name ?? null, error: String(e?.message ?? e).split("\n")[0] }; }
      };
      const answers = await Promise.all([null, ...machines().filter((m) => m.name !== null && !m.temporary)].map(ask));
      await polled;
      if (answers[0].error) { this.failed = answers[0].error; return; }
      const now = Date.now();
      const all = prepare(answers.filter((a) => a.doc), now);
      // Each history provider apart: its week, its colors (first the week's projects that ate a
      // point or more), its ranges, last hour and year.
      const views = {}, data = {}, used = new Set();
      for (const s of HISTORY) {
        const d = (data[s.id] = forAgent(all, s.id));
        if (!d.rows.length && !all.limits[s.id]) continue;
        const week = weekView(d, now, s.id);
        const claims = (week.none ? week.top : week.pts.filter(([, v]) => v >= 1).slice(0, TOP).map(([k]) => k)).slice(0, COLORS);
        const ranges = Object.fromEntries(RANGES.map((r) => [r.id, rangeView(d, r.id, null, now, claims)]));
        const recent = burning(d.recent, BURNING_MOST)[s.id] ?? { rows: [], more: 0, moreTok: 0 };
        views[s.id] = { week, claims, ranges, recent, year: yearView(d, now), hasTop: d.top.length > 0 };
        // Only the projects something names: the snapshot stays small.
        for (const k of [...claims, ...week.top, ...(week.pts ?? []).map(([k]) => k), ...recent.rows.map((x) => x.p),
          ...Object.values(ranges).flatMap((r) => [...r.projects.map((p) => p.key), ...r.biggest.map((x) => x.p)])]) used.add(k);
      }
      const snap = {
        v: SNAPSHOT_V, at: now, tz: all.tz, views, limits: all.limits,
        projects: Object.fromEntries([...used].filter((k) => all.projects[k]).map((k) => [k, all.projects[k]])),
        machines: answers.slice(1).map((a) => ({ name: a.machine, ok: !a.error })),
      };
      this.data = data;
      this.snap = snap;
      this.version++;
      this.shapes.clear();
      this.lastCollect = Date.now();
      publishLimits(all.limits);
      await this.save(snap);
    } catch (e) {
      this.failed = String(e?.message ?? e).split("\n")[0];
    } finally {
      this.busy = false;
      cx.notify();
    }
  }

  // The history shown: a history tab's own; on Overview the chosen one (Claude first).
  histIds() { return HISTORY.map((s) => s.id).filter((id) => this.snap?.views?.[id]); }
  histId() {
    const tab = this.tab();
    if (tab !== "overview") return tab;
    const ids = this.histIds();
    return ids.includes(this.overHist) ? this.overHist : ids[0] ?? null;
  }
  setHist(id) { if (id !== this.histId()) { this.overHist = id; this.filter = null; this.hover = {}; } }
  pv() { return this.snap?.views?.[this.histId()] ?? null; }

  // The range shown, for the filter. A filter is only taken once rows are here (toggle()).
  view() {
    const pv = this.pv(), d = this.data[this.histId()];
    if (!pv) return null;
    if (!this.filter || !d) return pv.ranges[this.range];
    const k = `${this.version}|${this.histId()}|${this.range}|${this.filter}`;
    if (this.filtered?.k !== k) this.filtered = { k, v: rangeView(d, this.range, this.filter, d.now, pv.claims) };
    return this.filtered.v;
  }

  // The tabs: Overview, then each provider with history, a reading or a note.
  tabs() {
    const live = readings();
    return ["overview", ...SOURCES.filter((s) => this.snap?.views?.[s.id] || windowsOf(this.limitsOf(s.id)).length || live[s.id]?.note).map((s) => s.id)];
  }
  tab() { const t = shared(TAB); return this.tabs().includes(t) ? t : "overview"; }
  setTab(id) {
    if (id === this.tab()) return;
    setShared(TAB, id);
    this.filter = null;
    this.hover = {};
  }
  // A provider's limits: a history provider's as collected (its chart is of that moment), the
  // others' as last polled.
  limitsOf(id) { return source(id)?.collect ? this.snap?.limits?.[id] ?? null : readings()[id] ?? null; }

  // Which projects are open spaces: by the live folders of panes (a space's own folder is where
  // it was made, often another project's). A folder belongs to the longest project path holding it.
  relink() {
    const pn = panes();
    const sig = `${this.version}|${pn.map((p) => `${p.pane}\t${p.tab}\t${p.cwd ?? ""}`).join("\n")}`;
    if (sig === this.linkSig || !this.snap) return;
    this.linkSig = sig;
    const tabSpace = new Map(spaces().flatMap((s) => s.tabs.map((t) => [t.id, s])));
    const projects = Object.values(this.snap.projects).filter((p) => p.path);
    this.links = new Map();
    this.paneProject = new Map();
    for (const p of pn) {
      const s = tabSpace.get(p.tab);
      if (!s || !p.cwd) continue;
      let best = null;
      for (const pr of projects) if ((pr.machine ?? null) === (s.machine ?? null) && (p.cwd === pr.path || p.cwd.startsWith(pr.path + "/")) && pr.path.length > (best?.path.length ?? 0)) best = pr;
      if (!best) continue;
      this.paneProject.set(p.pane, best.key);
      if (!this.links.has(best.key)) this.links.set(best.key, s.id);
    }
  }

  // Herdr agents of a source working in a project.
  working(agent, key) {
    const s = source(agent);
    return agents().filter((a) => a.status === "working" && s?.matches(a) && this.paneProject?.get(a.pane) === key);
  }

  // One color a project: the claims, then the range's own; an open space's avatar color wins
  // when it is no green and not taken.
  palette(rv) {
    const keys = (rv?.segKeys ?? this.pv()?.claims ?? []).slice(0, COLORS);
    const avatars = shared("space.colors") ?? {};
    const sig = `${this.version}|${this.histId()}|${keys.join("|")}|${[...this.links].join(",")}|${JSON.stringify(avatars)}`;
    if (this.paint?.sig === sig) return this.paint.colors;
    const colors = new Map(), taken = new Set();
    for (const k of keys) {
      const c = avatars[this.links.get(k)];
      const hex = c ? (c.startsWith("#") ? c : MARK[c]) : null;
      const pick = hex && hex !== GREEN && !taken.has(hex) ? hex : PALETTE.find((x) => !taken.has(x));
      if (pick) { colors.set(k, pick); taken.add(pick); }
    }
    this.paint = { sig, colors };
    return colors;
  }

  color(key, t) { return this.colors.get(key) ?? t.dim; }
  // The project shown brighter than the rest: the hovered one, else the filter.
  lit() { return this.hover.project ?? this.filter; }
  isLit(key) { const hl = this.lit(); return !hl || (key === null ? !this.colors.has(hl) : key === hl); }
  hoverProject(key, on, cx) {
    if (on ? this.hover.project === key : this.hover.project !== key) return;
    this.hover.project = on ? key : null;
    cx.notify();
  }
  // A shape made once per key (keys carry the data version and size).
  shape(key, make) {
    if (!this.shapes.has(key)) { if (this.shapes.size > 400) this.shapes.clear(); this.shapes.set(key, make()); }
    return this.shapes.get(key);
  }

  // ---------------------------------------------------------------- actions

  hidden() { return shared("ranch-hide.hidden") === true; }
  flipNames() { setShared("ranch-hide.hidden", !this.hidden()); }
  name(key) {
    if (key === SCRATCH_KEY) return "Other folders";
    const real = this.snap?.projects?.[key]?.name ?? "";
    return this.hidden() ? alias.project(real) : real;
  }
  machineName(m) { return !m ? "This Mac" : this.hidden() ? alias.machine(m) : m; }
  choose(id) { this.range = id; this.hover.bar = null; }
  toggle(key, cx) {
    if (key !== null && !this.data[this.histId()]) return;
    this.filter = this.filter === key ? null : key;
    this.hover.bar = null;
    cx.notify();
  }
  close() { if (this.overlay) closeOverlay(this.overlay); }
  refresh(cx) { cx.spawn(async (cx) => this.collect(cx, true)); }

  key(e, cx) {
    if (e.key === "escape") {
      cx.stop_propagation();
      if (this.filter) this.toggle(null, cx); else this.close();
      return;
    }
    const m = e.modifiers ?? {};
    if (m.control || m.alt || m.platform || m.shift) return;
    const i = ["1", "2", "3", "4"].indexOf(e.key);
    const tabs = this.tabs(), at = tabs.indexOf(this.tab());
    if (i >= 0) { this.choose(RANGES[i].id); cx.notify(); }
    else if (e.key === "[" || e.key === "]") this.setTab(tabs[(at + (e.key === "]" ? 1 : tabs.length - 1)) % tabs.length]);
    else if (e.key === "0") this.setTab("overview");
    else if (e.key === "r") this.refresh(cx);
    else if (e.key === "h") this.flipNames();
    else return;
    cx.stop_propagation();
  }

  zoom() { return Number(settings()?.zoom) || 1; }
  // Keeps an element's width (px at zoom 1) under `key`.
  sized(key) {
    return (size, cx) => { const w = size.width / this.zoom(); if (Math.abs((this.widths[key] ?? 0) - w) > 1) { this.widths[key] = w; cx.notify(); } };
  }

  // A provider's verdict (its week, with history) and one ruler per window, at the moment of
  // its reading: a history provider's snapshot, else now.
  reading(id) {
    const l = this.limitsOf(id), pv = this.snap?.views?.[id], hist = !!source(id)?.collect;
    const now = hist ? this.snap?.at ?? Date.now() : Date.now();
    const rulers = windowsOf(l).map((w) => ({
      id: `${id}-${w.id}`, agent: id, name: windowName(w, label(id)), plan: l.plan, at: l.at, now, w,
      block: limitBlock(w.pct, w.resets, w.windowMs, now), week: w.id === "week" && pv?.week && !pv.week.none ? pv.week : null,
    }));
    const wk = pv?.week && !pv.week.none ? pv.week : null;
    const verdict = wk ? judge([{ agent: id, name: label(id), week: { pct: wk.pct, resets: wk.end, samples: wk.samples }, at: wk.at }], now) : null;
    return { l, rulers, verdict, now, worst: l ? worstOf(l, now) : null };
  }

  // Overview: each provider's limit most in danger (or its note), and one verdict over the
  // history providers' weeks.
  overviewReading() {
    const rulers = [], weeks = [];
    for (const id of this.tabs().slice(1)) {
      const rd = this.reading(id), pv = this.snap?.views?.[id];
      const worst = rd.worst && rd.rulers.find((r) => r.w.id === rd.worst.w.id);
      if (worst) rulers.push(worst);
      else if (rd.l?.note) rulers.push({ id: `${id}-note`, agent: id, name: label(id), note: rd.l.note });
      else if (rd.rulers.length) rulers.push(rd.rulers[0]);
      if (pv?.week && !pv.week.none) weeks.push({ agent: id, name: label(id), week: { pct: pv.week.pct, resets: pv.week.end, samples: pv.week.samples }, at: pv.week.at });
    }
    const lead = this.histId();
    return { l: lead ? this.limitsOf(lead) : null, rulers, verdict: weeks.length ? judge(weeks, this.snap?.at ?? Date.now()) : null };
  }

  age(at) { return at ? Date.now() - at : null; }

  // ---------------------------------------------------------------- draw

  draw(cx) {
    const t = theme();
    this.relink();
    const tab = this.tab();
    const rv = this.view();
    this.colors = this.palette(rv);
    const root = v_flex().id("usage").size_full().min_h(0).bg(t.popover).text_color(t.foreground).text_size(BODY)
      .track_focus(this.handle)
      .on_key_down((e, cx) => this.key(e, cx))
      .on_size_change((size, cx) => {
        const d = { width: size.width / this.zoom(), height: size.height / this.zoom() };
        if (Math.abs(d.width - this.dims.width) > 1) { this.dims = d; cx.notify(); }
      })
      .child(this.header(t)).child(this.tabRow(t, tab));
    const body = v_flex().id("usage-body").flex_1().min_h(0).overflow_y_scroll();
    if (this.failed) {
      body.child(h_flex().flex_none().px(PAD).py(8).gap(12).items_center().border_b(1).border_color(t.border)
        .child(div().flex_1().min_w(0).truncate().text_color(t.ansi1).child(this.failed))
        .child(this.button(t, "usage-retry", "Try again", (cx) => this.refresh(cx))));
    }
    const W = this.dims.width, over = tab === "overview";
    const rd = over ? this.overviewReading() : this.reading(tab);
    if (over && !rd.rulers.length) return root.child(body.child(this.note(t, this.busy ? "Reading…" : "No provider has a reading yet.").h(200)));
    if (rd.verdict) body.child(this.headline(t, W, rd));
    body.child(this.rulers(t, rd));
    const hid = this.histId(), pv = this.pv();
    if (!pv) return root.child(over ? body : body.child(this.limitsOnly(t, rd)));
    if (!pv.week.none) body.child(this.weekly(t, hid, pv, over));
    // Three columns when wide, two in a dialog, one in a docked panel (names need the room).
    const cols = W >= 1000 ? 3 : W >= 900 ? 2 : 1, three = cols === 3;
    const lower = v_flex().flex_none().pt(10).border_t(1).border_color(t.border).child(this.toolbar(t, rv, W, over));
    if (over && this.histIds().length > 1) lower.child(this.byAgent(t));
    if (cols === 1) {
      lower.child(h_flex().flex_none().h(LOWER_H).child(this.projects(t, rv, cols)))
        .child(h_flex().flex_none().h(LOWER_H).child(this.middle(t, rv, cols)))
        .child(v_flex().flex_none().px(PAD).pt(14).pb(12).gap(14).child(this.models(t, rv, false)).child(this.machines(t, rv)));
      return root.child(body.child(lower).child(this.year(t, W, hid, pv)));
    }
    const top = h_flex().flex_none().h(LOWER_H).child(this.projects(t, rv, cols)).child(this.middle(t, rv, cols));
    if (three) lower.child(top.child(v_flex().w("28%").min_w(0).h_full().pt(14).pl(16).pr(PAD).child(this.models(t, rv, true)).child(this.machines(t, rv).pt(10).border_t(1).border_color(t.border))));
    else lower.child(top).child(h_flex().flex_none().items_start().pb(12)
      .child(v_flex().w("50%").min_w(0).pl(PAD).pr(16).pt(14).child(this.models(t, rv, false)))
      .child(v_flex().w("50%").min_w(0).pl(16).pr(PAD).pt(14).child(this.machines(t, rv))));
    return root.child(body.child(lower).child(this.year(t, W, hid, pv)));
  }

  tabRow(t, tab) {
    return h_flex().flex_none().h(34).px(PAD - 9).gap(2).items_center().border_b(1).border_color(t.border).children(this.tabs().map((id) => {
      const on = id === tab;
      return h_flex().id(`usage-tab-${id}`).gap(6).px(9).py(4).rounded(5).cursor_pointer().text_color(on ? t.foreground : t.muted)
        .when(on, (d) => d.bg(t.selected).font_semibold()).when(!on, (d) => d.hover((st) => st.bg(t.hover).text_color(t.foreground)))
        .on_click((_e, cx) => { this.setTab(id); cx.notify(); })
        .when(id !== "overview", (d) => d.child(agentIcon(id, 13))).child(id === "overview" ? "Overview" : label(id));
    }));
  }

  // Under a limits-only provider's rulers: when it was read, its note.
  limitsOnly(t, rd) {
    return v_flex().flex_none().px(PAD).py(14).gap(6).text_color(t.muted)
      .when(rd.l?.at != null, (d) => d.child(`read ${ago(rd.l.at, Date.now())}`))
      .when(Boolean(rd.l?.note), (d) => d.child(div().text_color(t.foreground).child(rd.l.note)));
  }

  button(t, id, text, act) {
    return div().id(id).px(8).py(3).rounded(5).cursor_pointer().text_color(t.muted)
      .hover((st) => st.bg(t.hover).text_color(t.foreground)).on_click((_e, cx) => act(cx)).child(text);
  }
  note(t, text) { return div().flex_1().flex().items_center().justify_center().text_size(BODY).text_color(t.muted).child(text); }
  title(t, text, right) {
    return h_flex().flex_none().h(22).mb(6).items_center().child(div().flex_1().text_size(SECTION).font_semibold().child(text))
      .when(Boolean(right), (d) => d.child(div().text_size(LABEL).text_color(t.dim).child(right)));
  }

  header(t) {
    const s = this.snap;
    const working = agents().filter((a) => a.status === "working").length;
    const hidden = this.hidden();
    return h_flex().flex_none().h(44).px(PAD).gap(14).items_center()
      .child(div().text_size(SECTION).font_semibold().child("Ranch Usage"))
      .when(working > 0, (d) => d.child(h_flex().gap(7).items_center().text_color(t.muted)
        .child(div().size(6).rounded(3).flex_none().bg(t.working).loop("opacity", pulse))
        .child(`${working} ${working === 1 ? "agent" : "agents"} working`)))
      .child(div().flex_1())
      .child(div().id("usage-names").px(7).py(3).rounded(4).cursor_pointer().text_size(LABEL).text_color(hidden ? t.foreground : t.muted)
        .when(hidden, (d) => d.bg(t.selected)).hover((st) => st.bg(t.hover).text_color(t.foreground))
        .on_click(() => this.flipNames()).child(hidden ? "Show names" : "Hide names"))
      .child(div().text_size(LABEL).text_color(t.muted).child(s ? `updated ${ago(s.at, Date.now())}` : this.busy ? "reading…" : ""))
      .child(h_flex().id("usage-refresh").gap(5).items_center().px(5).py(3).ml(-8).rounded(4).cursor_pointer().text_color(t.muted)
        .hover((st) => st.bg(t.hover).text_color(t.foreground)).on_click((_e, cx) => this.refresh(cx))
        .child(this.busy ? svg(SPINNER).size(13).spin(900) : svg("mods/ranch-usage/refresh.svg").size(13))
        .child(div().text_size(LABEL).text_color(t.dim).child("R")))
      .when(Boolean(this.overlay), (d) => d.child(div().id("usage-close").p(4).ml(-6).rounded(4).cursor_pointer().text_color(t.muted)
        .hover((st) => st.bg(t.hover).text_color(t.foreground))
        .on_click((_e, cx) => { cx.stop_propagation(); this.close(); }).child(svg("mods/pane/close.svg").size(14))));
  }

  // ---------------------------------------------------------------- will it last

  headline(t, W, rd) {
    const v = rd.verdict, dim = (this.age(rd.l?.at) ?? 0) > OLD;
    return h_flex().flex_none().h(76).px(PAD).pt(14).gap(14).items_start()
      .child(div().w(3).h(56).flex_none().rounded(1.5).bg(dim ? t.dim : levelColor(v.level, t)))
      .child(v_flex().gap(6).min_w(0).text_color(dim ? t.dim : t.foreground)
        .child(div().text_size(W >= 1000 ? 28 : 22).line_height(1.15).font_semibold().truncate().child(v.one))
        .child(div().text_color(dim ? t.dim : t.muted).child(v.two || " ")));
  }

  rulers(t, rd) {
    const el = v_flex().id("usage-rulers").flex_none().px(PAD).pt(14).gap(10).on_size_change(this.sized("rulers"));
    const stale = this.pv()?.week?.stale;
    if (!rd.rulers.length) return el.child(div().h(24).text_color(t.muted).child(stale ? `No reading since the reset ${dayWord(stale, Date.now())} ${clock(stale)}.` : "No limit reading yet."));
    // A ruler; or one line: a window not started or past its reset, or a provider's note.
    const line = (r, words) => h_flex().id(`usage-ruler-${r.id}`).h(24).gap(10).items_center().text_color(t.muted)
      .child(agentIcon(r.agent, 15)).child(div().flex_none().text_size(SECTION).font_semibold().text_color(t.foreground).child(r.name))
      .child(div().flex_1().min_w(0).text_right().truncate().child(words));
    return el.children(rd.rulers.map((r) => (r.note ? line(r, r.note) : r.block ? this.ruler(t, r)
      : line(r, r.w.resets ? `${Math.round(r.w.pct)}%, reset passed` : "not started"))));
  }

  // One limit: name and where it stands; the bar (each project's points, the projected burn
  // hatched, the even pace); the window's days or hours.
  ruler(t, r) {
    const b = r.block, p = b.pace, now = r.now, W = this.widths.rulers ? this.widths.rulers - 2 * PAD : null;
    const age = this.age(r.at) ?? 0, dim = age > OLD;
    const tone = levelColor(b.level, t);
    const out = p?.state === "out";
    const dry = p?.runsOutAt ? dryAt(p.runsOutAt) : null;
    const end = out ? 100 : Math.min(100, p?.projected ?? b.pct);
    const x = (v) => Math.max(0, Math.min(100, v)) / 100 * (W ?? 0);
    const dryWords = dry ? `dry ${shortWhen(dry, now)}` : null;
    const endWords = !out && !dry && p ? `ends at ${Math.round(p.projected)}%` : null;
    const hatchW = Math.round(x(end) - x(b.pct));
    const dryInside = dryWords && hatchW >= textW(dryWords, LABEL) + 16;
    const endInside = endWords && W - x(end) >= textW(endWords, LABEL) + 10;
    const head = h_flex().h(24).flex_none().gap(10).items_center().text_color(dim ? t.dim : t.foreground)
      .child(h_flex().gap(7).items_center().child(agentIcon(r.agent, 15)).child(div().text_size(SECTION).font_semibold().child(r.name)))
      .when(Boolean(r.plan), (d) => d.child(div().text_color(t.dim).child(cap(r.plan))))
      .child(div().flex_1())
      .when(age > STALE_SAY, (d) => d.child(div().text_size(LABEL).text_color(t.dim).child(`at ${age > 86_400_000 ? `${short(r.at)} ` : ""}${clock(r.at)}`)))
      .child(div().text_color(dim ? t.dim : t.muted).child(out ? "dry" : paceWords(b)))
      .child(div().font_family(MONO).text_size(FIGURE).font_semibold().child(`${Math.round(b.pct)}%`))
      .when(dryWords && !dryInside, (d) => d.child(div().text_color(dim ? t.dim : tone).child(dryWords)))
      .when(endWords && !endInside && W, (d) => d.child(div().text_color(t.muted).child(endWords)))
      .child(div().text_color(dim ? t.dim : t.muted).child(`${out ? "until" : "resets"} ${shortWhen(b.resets, now)}`));
    const el = v_flex().id(`usage-ruler-${r.id}`).flex_none().child(head);
    if (!W) return el.child(div().h(BAR_H + 19));
    const bar = div().relative().mt(4).w(W).h(BAR_H).flex_none().rounded(5).bg(t.hover);
    // The colored projects in the order of the points they ate, then the rest; scaled to the
    // reading drawn. A short window is one segment.
    const segs = [];
    if (r.week) {
      let rest = r.week.ptsRest ?? 0;
      for (const [k, v] of r.week.pts) if (this.colors.has(k)) segs.push([k, v]); else rest += v;
      segs.push([null, rest]);
      const f = b.pct / (segs.reduce((a, s) => a + s[1], 0) || 1);
      for (const s of segs) s[1] *= f;
    } else segs.push([undefined, b.pct]);
    let at = 0;
    segs.forEach(([k, v], i) => {
      const w0 = x(at), w1 = x((at += v));
      if (w1 - w0 < 0.5) return;
      const c = k === undefined ? t.muted : k === null ? t.dim : this.color(k, t);
      const seg = div().id(`usage-rs-${r.id}-${i}`).absolute().left(w0).top(0).w(w1 - w0).h(BAR_H)
        .bg(dim ? t.dim : fade(c, k === undefined || this.isLit(k) ? 1 : 0.3)).border_r(2).border_color(t.popover).when(i === 0, (d) => d.rounded_l(5));
      if (k !== undefined) {
        seg.on_hover((on, cx) => this.hoverProject(k, on, cx));
        const nm = k === null ? "other" : this.name(k), pts = String(Math.round(v));
        if (w1 - w0 - 2 >= textW(nm, LABEL) + pts.length * 7.5 + 16) {
          seg.child(h_flex().size_full().px(7).gap(5).items_center().text_size(LABEL).text_color(t.popover)
            .child(div().min_w(0).truncate().font_semibold().child(nm)).child(div().font_family(MONO).child(pts)));
        }
      }
      bar.child(seg);
    });
    if (!out && hatchW >= 2) {
      const hc = dim ? t.dim : b.level === "ok" ? (r.week ? t.muted : t.dim) : tone;
      bar.child(div().absolute().left(x(b.pct)).top(0).w(hatchW).h(BAR_H)
        .child(full(this.shape(`hatch|${hatchW}`, () => box(hatchW, BAR_H)), Background.pattern_slash(fade(hc, 0.75), 1.5, 6))));
      if (dryInside) bar.child(div().absolute().right(8).top(5).px(5).h(16).rounded(3).bg(t.popover).flex().items_center().text_size(LABEL).text_color(dim ? t.dim : tone).whitespace_nowrap().child(dryWords));
    }
    if (endInside) bar.child(div().absolute().left(x(end) + 6).top(0).h(BAR_H).flex().items_center().text_size(LABEL).text_color(t.muted).whitespace_nowrap().child(endWords));
    bar.child(div().absolute().left(x(b.even) - 1).top(-3).w(2).h(BAR_H + 9).bg(dim ? t.dim : t.foreground));
    return el.child(bar).child(this.ticks(t, r, W, now));
  }

  // The window's days (a week, on the even pace's scale) or hours (a short window, by the clock).
  ticks(t, r, W, now) {
    const { start, resets: end } = r.block;
    const el = div().relative().w(W).h(14).flex_none().mt(5);
    if (r.week) {
      const at = (ms) => evenAt(start, end, ms) / 100 * W;
      for (let d = localMidnight(start); d < end; d = nextLocalMidnight(d)) {
        const a = Math.max(d, start), e = Math.min(nextLocalMidnight(d), end);
        if (d > start) el.child(div().absolute().left(at(d)).top(0).w(1).h(4).bg(t.border));
        if (at(e) - at(a) >= 26) el.child(div().absolute().left(at(a) + 4).top(1).text_size(LABEL - 1).text_color(d === localMidnight(now) ? t.foreground : t.dim).child(short(d + 12 * HOUR_MS)));
      }
    } else {
      const at = (ms) => (ms - start) / (end - start) * W;
      for (let h = Math.ceil(start / HOUR_MS) * HOUR_MS; h < end; h += HOUR_MS) {
        el.child(div().absolute().left(at(h)).top(0).w(1).h(4).bg(t.border));
        if (at(Math.min(h + HOUR_MS, end)) - at(h) >= 40) el.child(div().absolute().left(at(h) + 4).top(1).text_size(LABEL - 1).font_family(MONO).text_color(h === Math.floor(now / HOUR_MS) * HOUR_MS ? t.foreground : t.dim).child(clock(h)));
      }
    }
    return el;
  }

  // A history provider's weekly chart with its Burning now under it. On Overview the title is
  // a switch between the history providers (their weeks differ, so never one chart).
  weekly(t, agent, pv, over) {
    const lines = Math.max(1, pv.recent.rows.length + (pv.recent.more > 0 ? 1 : 0));
    const ids = over ? this.histIds() : [agent];
    const title = ids.length < 2 ? [h_flex().gap(8).items_center().child(agentIcon(agent, 14)).child(`${label(agent)} week`)]
      : ids.map((id) => h_flex().id(`usage-hist-${id}`).gap(6).px(7).py(2).ml(id === ids[0] ? -7 : 0).rounded(4).items_center().cursor_pointer()
        .text_color(id === agent ? t.foreground : t.muted).when(id === agent, (d) => d.bg(t.selected))
        .when(id !== agent, (d) => d.font_normal().hover((st) => st.bg(t.hover).text_color(t.foreground)))
        .on_click((_e, cx) => { this.setHist(id); cx.notify(); })
        .child(agentIcon(id, 14)).child(`${label(id)} week`));
    return v_flex().flex_none().mt(14).mb(12).px(PAD)
      .child(h_flex().flex_none().h(20).mb(6).gap(8).items_center().font_semibold().children(title)
        .child(div().flex_1()).child(div().text_size(LABEL).font_normal().text_color(t.dim).whitespace_nowrap().child("shaded: 00–08, not counted")))
      .child(this.chart(t, agent, pv.week)).child(this.burning(t, agent, pv, lines));
  }

  // A source's weekly chart: the used curve stacked by project, even pace, projection, burst.
  chart(t, agent, w) {
    const el = div().id(`usage-chart-${agent}`).w_full().h(CHART_H).flex_none().relative()
      .on_size_change(this.sized(agent));
    const width = this.widths[agent];
    if (!width) return el;
    const x0 = AXIS_W, x1 = width - 8, y0 = 6, y1 = CHART_H - AXIS_B;
    const x = (ms) => x0 + (ms - w.start) / (w.end - w.start) * (x1 - x0);
    const y = (v) => y1 - Math.max(0, Math.min(100, v)) / 100 * (y1 - y0);
    const dry = w.pace?.runsOutAt ? dryAt(w.pace.runsOutAt) : null;
    const tone = levelColor(w.verdict?.level ?? "ok", t);
    const last = w.tops[w.tops.length - 1];
    const p = this.shape(`chart|${this.version}|${agent}|${Math.round(width)}`, () => {
      const xs = w.times.map(x);
      const bu = w.burst && w.burst.runsOutAt > w.now && w.burst.runsOutAt < w.end ? w.burst : null;
      const grid = PathBuilder.stroke(1);
      for (const v of [25, 50, 75]) grid.move_to(x0, y(v) + 0.5).line_to(x1, y(v) + 0.5);
      return {
        bands: w.tops.map((top, b) => fill([...top.map((v, i) => [xs[i], y(v)]), ...(b ? w.tops[b - 1] : top.map(() => 0)).map((v, i) => [xs[i], y(v)]).reverse()])),
        top: line(last.map((v, i) => [xs[i], y(v)]), 1.5),
        even: line(w.even.map(([tm, v]) => [x(tm), y(v)]), 1),
        projection: w.projection?.length > 1 ? line(w.projection.map(([tm, v]) => [x(tm), y(v)]), 1.5, [4, 3]) : null,
        burst: bu ? line([[x(w.now), y(last[last.length - 1])], [x(bu.runsOutAt), y(100)]], 1.5, [2, 3]) : null,
        hundred: line([[x0, y(100) + 0.5], [x1, y(100) + 0.5]], 1, [2, 3]),
        grid: grid.build(),
        dry: dry !== null ? line([[x(dry) + 0.5, y0], [x(dry) + 0.5, y1]], 1, [3, 3]) : null,
        dryArea: dry !== null && x1 - x(dry) > 1 ? box(x1 - x(dry), y1 - y0) : null,
      };
    });
    // Nights, 00:00 to 08:00: the even pace and projection rest there.
    for (let d = localMidnight(w.start); d < w.end; d = nextLocalMidnight(d)) {
      const a = Math.max(d, w.start), b = Math.min(usableStart(d), w.end);
      if (b > a) el.child(div().absolute().left(x(a)).top(y0).w(Math.max(1, x(b) - x(a))).h(y1 - y0).bg(fade(t.hover, 0.5)));
    }
    if (p.dryArea) el.child(div().absolute().left(x(dry)).top(y0).w(x1 - x(dry)).h(y1 - y0).child(full(p.dryArea, Background.pattern_slash(fade(tone, 0.22), 1, 7))));
    if (p.dry) el.child(full(p.dry, fade(tone, 0.7)));
    el.child(full(p.grid, fade(t.border, 0.6))).child(full(p.hundred, t.border)).child(div().absolute().left(x0).top(y1).w(x1 - x0).h(1).bg(t.border));
    for (const [v, text] of [[100, "100%"], [50, "50%"]]) el.child(div().absolute().left(0).top(y(v) - 8).w(AXIS_W - 8).text_right().text_size(LABEL).text_color(t.dim).font_family(MONO).child(text));
    for (let d = localMidnight(w.start); d < w.end; d = nextLocalMidnight(d)) {
      if (d > w.start) el.child(div().absolute().left(x(d)).top(y1).w(1).h(5).bg(t.border));
      const a = Math.max(d, w.start);
      if (x(Math.min(nextLocalMidnight(d), w.end)) - x(a) >= 28) el.child(div().absolute().left(x(a) + 4).top(y1 + 4).text_size(LABEL).text_color(t.dim).child(short(d + 12 * HOUR_MS)));
    }
    const order = [...w.top, null];
    p.bands.forEach((band, b) => {
      const k = order[b], lit = this.isLit(k);
      el.child(full(band, Background.solid(lit && k && this.colors.has(k) ? this.color(k, t) : t.dim).opacity(lit ? (k ? 0.55 : 0.4) : 0.15)));
    });
    el.child(full(p.even, t.muted));
    if (p.projection) el.child(full(p.projection, tone));
    if (p.burst) el.child(full(p.burst, fade(tone, 0.5)));
    el.child(full(p.top, t.foreground));
    // The projection's end: a ring and "dry for …" when it runs dry, else "at this pace: N%".
    if (w.projection?.length > 1) {
      const [te, ve] = w.projection[w.projection.length - 1];
      const ex = x(dry ?? te), ey = y(ve);
      if (dry) {
        el.child(div().absolute().left(ex - 4).top(ey - 4).size(8).rounded(4).border(1.5).border_color(tone).bg(t.popover))
          .child(div().absolute().left(ex + 6).top(y1 - 22).px(4).py(1).rounded(2).bg(t.popover).text_size(LABEL).text_color(tone).whitespace_nowrap().child(`dry for ${dur(w.end - dry)}`));
      } else {
        el.child(div().absolute().right(width - ex + 2).top(ey - 18).text_size(LABEL).text_color(tone).whitespace_nowrap().child(`at this pace: ${Math.round(w.pace.projected)}%`));
      }
    }
    // "even pace" under the line at the right edge, on a chip over the dry hatch.
    const evenW = textW("even pace", LABEL) + 8;
    const ly = Math.min(y1 - 18, y(evenAt(w.start, w.end, w.start + (x1 - evenW - x0) / (x1 - x0) * (w.end - w.start))) + 4);
    el.child(div().absolute().right(width - x1).top(ly).px(4).h(16).flex().items_center().rounded(2).when(dry !== null && x1 - evenW >= x(dry) - 2, (d) => d.bg(t.popover))
      .text_size(LABEL).text_color(t.muted).whitespace_nowrap().child("even pace"));
    // Now: a hairline and a dot, pulsing while a Herdr agent of this source works.
    const busy = agents().some((a) => a.status === "working" && source(agent)?.matches(a));
    el.child(div().absolute().left(x(w.now)).top(y0).w(1).h(y1 - y0).bg(fade(t.foreground, 0.22)))
      .child(div().absolute().left(x(w.now) - 3.5).top(y(last[last.length - 1]) - 3.5).size(7).rounded(3.5).bg(t.foreground).when(busy, (d) => d.loop("opacity", pulse)));
    // The hovered hour's reading.
    const h = this.hover.chart;
    if (h?.agent === agent) {
      const r = this.readingAt(w, h.at), hx = x(h.at), left = hx > (x0 + x1) / 2;
      const tag = div().absolute().top(y0 + 2).px(6).py(2).rounded(4).bg(t.popover).border(1).border_color(t.border).text_size(LABEL).whitespace_nowrap()
        .child(`${shortWhen(h.at, Date.now())}: ${r.v === null ? "—" : `${Math.round(r.v)}%`} ${r.used ? "used" : "projected"}, pace ${Math.round(r.even)}%`);
      el.child(div().absolute().left(hx).top(y0).w(1).h(y1 - y0).bg(t.muted)).child(left ? tag.right(width - hx + 6) : tag.left(hx + 6));
    }
    return el.on_mouse_move((e, cx) => {
      const tm = w.start + ((e.local_position?.x ?? 0) / this.zoom() - x0) / (x1 - x0) * (w.end - w.start);
      const at = tm < w.start || tm > w.end ? null : Math.min(w.end, w.start + Math.round((tm - w.start) / HOUR_MS) * HOUR_MS);
      if (at !== this.hover.chart?.at || this.hover.chart?.agent !== agent) { this.hover.chart = at === null ? null : { agent, at }; cx.notify(); }
    }).on_hover((on, cx) => { if (!on && this.hover.chart?.agent === agent) { this.hover.chart = null; cx.notify(); } });
  }

  // Used by `at` (or projected), and the even pace there.
  readingAt(w, at) {
    const lerp = (pts) => {
      for (let i = 1; i < pts.length; i++) if (at <= pts[i][0]) { const [ta, va] = pts[i - 1], [tb, vb] = pts[i]; return tb > ta ? va + (vb - va) * (at - ta) / (tb - ta) : vb; }
      return pts.length ? pts[pts.length - 1][1] : 0;
    };
    const even = lerp(w.even);
    if (at <= w.now) return { used: true, v: w.tops[w.tops.length - 1][Math.min(w.times.length - 1, Math.max(0, Math.round((at - w.start) / HOUR_MS)))], even };
    if (w.projection?.length > 1 && at <= w.projection[w.projection.length - 1][0]) return { used: false, v: lerp(w.projection), even };
    return { used: false, v: w.projection?.length ? 100 : null, even };
  }

  // Burning now: a source's projects of the last hour; `lines` rows for every chart alike.
  burning(t, agent, pv, lines) {
    const w = pv.week, b = pv.recent;
    const el = v_flex().flex_none().h(30 + lines * ROW_H).pt(10)
      .child(h_flex().flex_none().h(20).gap(8).items_center()
        .child(div().font_semibold().child("Burning now")).child(div().text_size(LABEL).text_color(t.dim).child("last hour")).child(div().flex_1())
        .when(w.pct >= 5 && w.cost > 0, (d) => d.child(h_flex().gap(5).items_center().text_size(LABEL).text_color(t.muted)
          .child("1% ≈").child(div().font_family(MONO).text_size(BODY).text_color(t.foreground).child(cents(w.cost / w.pct))))));
    if (!b.rows.length) return el.child(div().h(ROW_H).text_color(t.dim).child("Nothing in the last hour."));
    b.rows.forEach((x, i) => {
      const list = this.working(agent, x.p);
      // % of the limit an hour, at the week's cost per point (tokens per point without a cost).
      const ph = w.cost > 0 && x.cost60 > 0 ? x.cost60 / (w.cost / w.pct) : w.tok > 0 && x.tok60 > 0 ? x.tok60 / (w.tok / w.pct) : null;
      el.child(h_flex().id(`usage-burn-${agent}-${i}`).flex_none().h(ROW_H).px(6).mx(-6).gap(8).items_center().rounded(4)
        .text_color(Date.now() - x.last > QUIET_MS ? t.muted : t.foreground)
        .child(div().size(8).rounded(4).flex_none().bg(this.color(x.p, t)))
        .child(div().min_w(0).truncate().child(this.name(x.p)))
        .when(list.length > 0, (d) => d.cursor_pointer().hover((st) => st.bg(t.hover))
          .on_click(() => { run("agent.focus", { terminal: list[0].address }); this.close(); })
          .child(h_flex().flex_none().gap(4).items_center().text_size(LABEL).text_color(t.dim)
            .child(div().size(5).rounded(2.5).flex_none().bg(t.working).loop("opacity", pulse)).child(`${list.length} ${list.length === 1 ? "agent" : "agents"}`)))
        .child(div().flex_1())
        .child(div().flex_none().font_family(MONO).child(tokens(x.tok60)))
        .child(div().w(58).flex_none().text_right().font_family(MONO).text_color(t.muted).child(ph === null ? "" : ph < 0.05 ? "<0.1%/h" : `${ph < 10 ? ph.toFixed(1) : Math.round(ph)}%/h`)));
    });
    if (b.more > 0) el.child(div().h(ROW_H).text_size(LABEL).text_color(t.dim).child(`${b.more} more, ${tokens(b.moreTok)} tokens`));
    return el;
  }

  // ---------------------------------------------------------------- where it went

  // Overview: the range summed over the history providers (no change figure: each has its own record).
  combined() {
    const rs = this.histIds().map((id) => this.snap.views[id].ranges[this.range]).filter((r) => r && !r.empty);
    if (!rs.length) return null;
    return { T: rs.reduce((a, r) => a + r.T, 0), tok: [0, 1, 2, 3].map((i) => rs.reduce((a, r) => a + (r.tokens?.[i] ?? 0), 0)),
      cost: rs.reduce((a, r) => a + r.cost, 0), est: rs.reduce((a, r) => a + r.est, 0) };
  }

  // Overview: the range's tokens by history provider; a row picks whose week and history show.
  byAgent(t) {
    const ids = this.histIds(), hid = this.histId();
    const rows = ids.map((id) => ({ id, r: this.snap.views[id].ranges[this.range], wk: this.snap.views[id].week }));
    const T = rows.reduce((a, x) => a + (x.r?.T ?? 0), 0);
    const el = v_flex().id("usage-by-agent").flex_none().px(PAD).pt(10).pb(6).child(this.title(t, "By agent"));
    for (const { id, r, wk } of rows) {
      const on = id === hid, tok = r?.T ?? 0;
      const row = h_flex().id(`usage-by-${id}`).flex_none().h(ROW_H + 6).gap(8).px(6).mx(-6).rounded(4).items_center().cursor_pointer()
        .when(on, (d) => d.bg(t.selected)).when(!on, (d) => d.hover((st) => st.bg(t.hover)))
        .on_click((_e, cx) => { this.setHist(id); cx.notify(); })
        .child(h_flex().flex_1().min_w(0).gap(7).items_center().child(agentIcon(id, 14)).child(div().flex_none().font_semibold().child(label(id)))
          .when(!wk.none, (d) => d.child(div().min_w(0).truncate().text_color(t.muted).child(`week ${Math.round(wk.pct)}%`))))
        .child(div().w(TRACK_W).h(3).flex_none().rounded(1.5).bg(t.hover)
          .child(div().h_full().rounded(1.5).w(T > 0 ? Math.max(tok > 0 ? 1 : 0, tok / T * TRACK_W) : 0).bg(t.muted)));
      el.child(this.figures(t, row, { T: tok, cost: r?.cost ?? 0, est: r?.est ?? 0, part: T > 0 ? tok / T : null }));
    }
    return el;
  }

  // Range tabs, filter, the range's (or hovered bar's or project's) tokens, split and dollars.
  toolbar(t, rv, W, over) {
    const hb = rv?.bars[this.hover.bar] ?? null;
    const hp = !hb && this.hover.project ? rv?.projects.find((p) => p.key === this.hover.project) : null;
    const el = h_flex().flex_none().h(34).px(PAD).gap(16).items_center()
      .child(h_flex().gap(2).items_center().children(RANGES.map((r, i) => {
        const on = r.id === this.range;
        return h_flex().id(`usage-range-${r.id}`).gap(5).px(9).py(3).rounded(5).cursor_pointer().text_color(on ? t.foreground : t.muted)
          .when(on, (d) => d.bg(t.selected)).when(!on, (d) => d.hover((st) => st.bg(t.hover).text_color(t.foreground)))
          .on_click((_e, cx) => { this.choose(r.id); cx.notify(); })
          .child(r.label).child(div().text_size(LABEL).text_color(t.dim).child(String(i + 1)));
      })));
    let fig = null;
    if (hb) { el.child(div().text_size(SECTION).font_semibold().whitespace_nowrap().child(this.barTitle(rv, hb))); fig = { T: hb.v, tok: hb.tok, cost: hb.cost, est: hb.est }; }
    else if (hp) { el.child(div().text_size(SECTION).font_semibold().max_w(220).truncate().child(this.name(hp.key))); fig = hp; }
    else {
      if (this.filter) {
        el.child(h_flex().gap(4).items_center().px(8).h(24).rounded(5).bg(t.selected)
          .child(div().size(8).rounded(4).flex_none().bg(this.color(this.filter, t)))
          .child(div().ml(2).max_w(200).truncate().font_semibold().child(this.name(this.filter)))
          .child(div().id("usage-unfilter").px(4).rounded(4).cursor_pointer().text_color(t.muted).hover((st) => st.bg(t.hover).text_color(t.foreground))
            .on_click((_e, cx) => this.toggle(null, cx)).child("×")));
      }
      if (over && !this.filter) fig = this.combined();
      else if (rv && !rv.empty) fig = { T: rv.T, tok: rv.tokens, cost: rv.cost, est: rv.est, prev: rv.prev };
    }
    if (fig) {
      const n = fig.prev ? Math.round(Math.abs(fig.prev.change) * 100) : null;
      el.child(h_flex().items_end().gap(6)
        .child(div().font_family(MONO).text_size(FIGURE).font_semibold().child(tokens(fig.T)))
        .child(div().mb(3).child("tokens"))
        .when(n !== null, (d) => d.child(div().ml(-5).mb(3).text_color(t.muted).child(n === 0 ? ", flat" : `, ${fig.prev.change > 0 ? "up" : "down"} ${n}%`))));
      if (W >= 1060) {
        el.child(h_flex().gap(12).items_center().text_size(12).children(["input", "output", "cache write", "cache read"].map((words, i) =>
          h_flex().gap(4).child(div().font_family(MONO).child(tokens(fig.tok[i]))).child(div().text_color(t.muted).child(words)))));
      }
    } else if (rv?.empty) el.child(div().text_color(t.muted).child(RANGES.find((r) => r.id === rv.id).empty));
    el.child(div().flex_1());
    if (fig?.cost > 0) el.child(h_flex().gap(5).items_baseline().text_color(t.muted).child(div().font_family(MONO).text_color(t.foreground).child(money(fig.cost, fig.est))).child("at API prices"));
    const away = (this.snap.machines ?? []).filter((m) => !m.ok).map((m) => this.machineName(m.name));
    if (!hb && !hp && away.length) el.child(div().text_size(LABEL).text_color(t.dim).child(`without ${away.join(", ")}`));
    return el;
  }

  barTitle(rv, b) {
    return rv.unit === "hour" ? `${short(b.at)} ${clock(b.at)}` : rv.unit === "week" ? `Week of ${date(b.at)}` : `${WEEKDAYS[new Date(b.at).getDay()]} ${date(b.at)}`;
  }

  // Under its bar: every sixth hour, every weekday, else every seventh bar from the last.
  barTick(rv, b, i, n) {
    if (i === n - 1) return rv.unit === "hour" ? "now" : rv.unit === "week" ? "this week" : "today";
    if (rv.unit === "hour") return new Date(b.at).getHours() % 6 === 0 ? clock(b.at) : "";
    if (rv.id === "week") return short(b.at);
    return (n - 1 - i) % 7 === 0 && (rv.unit !== "week" || n - 1 - i >= 10) ? date(b.at) : "";
  }

  // A list scrolling inside the body: the wheel over it moves it alone while it has more than it
  // shows (a scroll area doesn't stop the event, and the body scrolled with it).
  contain(id, list, handle) {
    return v_flex().id(id).flex_1().min_h(0).on_scroll_wheel((_e, cx) => { if (handle.content_size().height > handle.viewport_size().height + 1) cx.stop_propagation(); }).child(list);
  }

  figures(t, row, { T, cost, est, part }) {
    return row.child(div().w(TOK_W).flex_none().text_right().font_family(MONO).child(tokens(T)))
      .child(div().w(USD_W).flex_none().text_right().font_family(MONO).text_color(t.dim).child(cost > 0 ? money(cost, est) : ""))
      .child(div().w(SHARE_W).flex_none().text_right().font_family(MONO).text_color(t.muted).child(share(part)));
  }

  spark(t, rv, key) {
    const vals = rv.sparks[key];
    const el = div().w(SPARK_W).h(SPARK_H).flex_none().relative();
    if (!vals || vals.length < 2) return el;
    const c = this.colors.get(key) ?? t.muted;
    return el.child(full(this.shape(`spark|${this.version}|${rv.id}|${key}`, () => sparkPath(vals)), !this.lit() || this.lit() === key ? c : fade(c, 0.3)));
  }

  projects(t, rv, cols) {
    const el = v_flex().w(COL_W[cols]).min_w(0).h_full().pl(PAD).pr(cols === 1 ? PAD : 16).pt(14)
      .child(this.title(t, "Projects", this.tab() === "overview" ? label(this.histId()) : null));
    const list = v_flex().id("usage-projects").flex_1().min_h(0).overflow_y_scroll().track_scroll(this.projectsScroll)
      .on_hover((on, cx) => { if (!on && this.hover.project) { this.hover.project = null; cx.notify(); } });
    const shown = this.open ? rv.projects : rv.projects.slice(0, LIST_FIRST);
    // The word telling two same-named projects apart, only when both are rows here.
    const count = new Map();
    for (const p of shown) { const n = this.snap.projects[p.key]?.name; count.set(n, (count.get(n) ?? 0) + 1); }
    shown.forEach((p, i) => {
      const pr = this.snap.projects[p.key] ?? { name: p.key, dim: "" };
      const on = this.filter === p.key, linked = this.links.has(p.key);
      const nm = this.name(p.key);
      const name = h_flex().flex_1().min_w(0).gap(8).items_center()
        .child(div().size(8).rounded(4).flex_none().bg(this.color(p.key, t)))
        .child(div().id(`usage-pt-${i}`).min_w(0).truncate()
          .text_color(this.lit() && !on && this.hover.project !== p.key ? t.muted : t.foreground)
          .when(linked, (d) => d.cursor_pointer().hover((st) => st.underline()).on_click((_e, cx) => { cx.stop_propagation(); run("space.select", { id: this.links.get(p.key) }); }))
          .child(nm))
        .when(Boolean(pr.dim) && !this.hidden() && count.get(pr.name) >= 2, (d) => d.child(div().flex_1().min_w(0).truncate().text_color(t.dim).child(pr.dim)));
      list.child(this.figures(t, h_flex().id(`usage-p-${i}`).flex_none().h(ROW_H).gap(8).px(6).items_center().rounded(4).cursor_pointer()
        .child(name).child(this.spark(t, rv, p.key)), { T: p.T, cost: p.cost, est: p.est, part: p.share })
        .when(on, (d) => d.bg(t.selected)).when(!on, (d) => d.hover((st) => st.bg(t.hover)))
        .on_hover((h, cx) => { if (h) this.hoverProject(p.key, true, cx); })
        .on_click((_e, cx) => this.toggle(p.key, cx)));
    });
    if (rv.projects.length > LIST_FIRST) {
      const more = rv.projects.slice(LIST_FIRST);
      list.child(div().id("usage-more").flex_none().h(ROW_H).px(6).rounded(4).flex().items_center().cursor_pointer().text_size(LABEL).text_color(t.muted)
        .hover((st) => st.bg(t.hover).text_color(t.foreground)).on_click((_e, cx) => { this.open = !this.open; cx.notify(); })
        .child(this.open ? "fewer" : `${more.length} more, ${tokens(more.reduce((a, p) => a + p.T, 0))} tokens`));
    }
    return el.child(this.contain("usage-projects-wheel", list, this.projectsScroll));
  }

  // The range's bars, then its biggest sessions, as many as fit.
  middle(t, rv, cols) {
    const el = v_flex().id("usage-middle").w(COL_W[cols]).min_w(0).h_full().pl(cols === 1 ? PAD : 16).pr(cols === 3 ? 16 : PAD).pt(14).overflow_hidden().child(this.bars(t, rv));
    if (!this.pv().hasTop) return el;
    el.child(div().h(12).flex_none()).child(this.title(t, rv.id === "all" ? "Biggest sessions, last 31 days" : "Biggest sessions"));
    if (!rv.biggest.length) return el.child(div().h(ROW_H).text_color(t.dim).child("None in this range"));
    const room = Math.max(1, Math.floor((LOWER_H - 14 - BARS_H - 16 - (rv.older ? 19 : 0) - 12 - 28) / 38));
    const now = Date.now(), today = localMidnight(now), yesterday = shiftDay(today, -1);
    rv.biggest.slice(0, room).forEach((s, i) => {
      const d = localMidnight(s.last);
      const day = d === today ? "today" : d === yesterday ? "yesterday" : now - s.last < 6 * 86_400_000 ? short(s.last) : date(s.last);
      el.child(v_flex().flex_none().h(32).when(i > 0, (d) => d.mt(6))
        .child(h_flex().gap(8).items_center().line_height(1.3)
          .child(div().flex_1().min_w(0).truncate().child(s.title ? (this.hidden() ? alias.title(s.title) : s.title) : "Untitled session"))
          .child(div().flex_none().font_family(MONO).child(tokens(s.tok)))
          .child(div().w(USD_W).flex_none().text_right().font_family(MONO).text_color(t.dim).child(s.cost > 0 ? money(s.cost, s.est) : "")))
        .child(h_flex().gap(5).items_center().text_size(LABEL).line_height(1.3).text_color(t.muted)
          .child(agentIcon(s.agent, 11)).child(div().min_w(0).truncate().child([this.name(s.p), day, s.sub > 0.5 ? "mostly subagents" : ""].filter(Boolean).join(", ")))));
    });
    return el;
  }

  bars(t, rv) {
    const el = v_flex().flex_none();
    if (rv.empty) return el.child(div().h(BARS_H + 16).flex().items_center().text_color(t.muted).child(RANGES.find((r) => r.id === rv.id).empty));
    const most = rv.most || 1, step = niceStep(most);
    const area = div().relative().h(BARS_H).flex_none();
    for (let k = 1; k <= 3; k++) {
      const yy = BARS_H - k * step / most * BARS_H;
      if (yy < 6) continue;
      area.child(div().absolute().left(BAR_GUTTER).right(0).top(yy).h(1).bg(fade(t.border, 0.5)))
        .child(div().absolute().left(0).top(yy - 8).w(BAR_GUTTER - 8).text_right().text_size(LABEL).text_color(t.dim).font_family(MONO).child(tokens(k * step)));
    }
    area.child(div().absolute().left(BAR_GUTTER).right(0).top(BARS_H).h(1).bg(t.border));
    const n = rv.bars.length, gap = n <= 10 ? 6 : n <= 31 ? 3 : 2;
    const bars = h_flex().absolute().left(BAR_GUTTER).right(0).top(0).h(BARS_H).items_end();
    const ticks = h_flex().h(16).ml(BAR_GUTTER);
    rv.bars.forEach((b, i) => {
      const stack = v_flex().w_full().justify_end().rounded_t(3).overflow_hidden();
      for (let s = b.segs.length - 1, top = true; s >= 0; s--) {
        const h = b.segs[s] / most * BARS_H;
        if (h < 0.5) continue;
        const k = rv.segKeys[s] ?? null;
        // The last bar (now, today, this week) is not over yet: lighter.
        stack.child(div().flex_none().w_full().h(h).bg(fade(k ? this.color(k, t) : t.dim, (this.isLit(k) ? 1 : 0.25) * (i === n - 1 ? 0.5 : 1))).when(!top, (d) => d.border_t(1).border_color(t.popover)));
        top = false;
      }
      bars.child(h_flex().id(`usage-bar-${i}`).flex_1().min_w(0).h_full().px(gap / 2).items_end().justify_center()
        .when(this.hover.bar === i, (d) => d.bg(fade(t.hover, 0.7)))
        .on_hover((on, cx) => { if (on !== (this.hover.bar === i)) { this.hover.bar = on ? i : null; cx.notify(); } })
        .child(stack));
      ticks.child(div().flex_1().min_w(0).pt(3).flex().when(i === n - 1 && n > 10, (d) => d.justify_end()).when(i < n - 1 || n <= 10, (d) => d.justify_center())
        .text_size(LABEL).text_color(t.dim).whitespace_nowrap().child(this.barTick(rv, b, i, n)));
    });
    el.child(area.child(bars)).child(ticks);
    if (rv.older) {
      const o = rv.older;
      el.child(div().mt(2).text_size(LABEL).text_color(t.muted).truncate().child(`Before ${o.before ? date(o.before) : "the first transcript"}: ${commas(o.msgs)} messages, ${commas(o.sessions)} sessions${o.since ? ` since ${date(o.since)}` : ""}`));
    }
    return el;
  }

  // A row of Models or Machines: name, a thin bar to the top row, tokens, share.
  barRow(t, { name, indent, bar, T, part }) {
    return h_flex().flex_none().h(ROW_H).gap(8).items_center()
      .child(h_flex().flex_1().min_w(0).gap(6).items_center().pl(indent).children(name))
      .child(div().w(TRACK_W).h(3).flex_none().child(div().h_full().rounded(1.5).w(Math.max(bar > 0 ? 1 : 0, Math.min(1, bar) * TRACK_W)).bg(t.muted)))
      .when(T !== undefined, (d) => d.child(div().w(TOK_W).flex_none().text_right().font_family(MONO).child(tokens(T))))
      .child(div().w(SHARE_W).flex_none().text_right().font_family(MONO).text_color(t.muted).child(share(part)));
  }

  // The provider's models; under 1% fold into one line. `scroll`: three columns, the models
  // scroll over the machines pinned under them.
  models(t, rv, scroll) {
    const el = v_flex().min_w(0).when(scroll, (d) => d.flex_1().min_h(0)).child(this.title(t, "Models"));
    const list = scroll ? v_flex().id("usage-models").flex_1().min_h(0).overflow_y_scroll().track_scroll(this.modelsScroll).pb(6) : v_flex().flex_none();
    const ms = rv.models[0]?.models ?? [];
    const small = ms.slice(1).filter((m) => m.share < 0.01), folded = small.length >= 2;
    for (const m of folded ? ms.filter((x, i) => i === 0 || x.share >= 0.01) : ms) {
      list.child(this.barRow(t, { name: [div().min_w(0).truncate().child(m.name), ...(m.priced ? [] : [div().flex_none().text_size(LABEL).text_color(t.dim).child("no price")])], indent: 0, bar: m.share / (ms[0].share || 1), part: m.share }));
    }
    if (folded) list.child(div().flex_none().h(ROW_H).text_size(LABEL).text_color(t.dim).child(`${small.length} more, ${share(Math.max(0.004, small.reduce((a, m) => a + m.share, 0)))}`));
    return el.child(scroll ? this.contain("usage-models-wheel", list, this.modelsScroll) : list);
  }

  machines(t, rv) {
    const el = v_flex().flex_none().child(this.title(t, "Machines"));
    const most = Math.max(1, ...rv.machines.map((m) => m.T));
    for (const m of rv.machines) el.child(this.barRow(t, { name: [div().min_w(0).truncate().font_semibold().child(this.machineName(m.m))], indent: 0, bar: m.T / most, T: m.T, part: m.share }));
    for (const st of this.snap.machines) {
      if (rv.machines.some((m) => m.m === st.name)) continue;
      el.child(h_flex().flex_none().h(ROW_H).gap(10).items_center().child(div().flex_1().truncate().font_semibold().child(this.machineName(st.name))).child(div().text_color(t.dim).child(st.ok ? "idle" : "unreachable")));
    }
    if (rv.sub != null) el.child(h_flex().flex_none().mt(4).text_color(t.muted).child("Subagents: ").child(div().font_family(MONO).text_color(t.foreground).child(share(rv.sub))).child(" of the tokens"));
    return el;
  }

  // ---------------------------------------------------------------- the year

  // The calendar (cells as big as the width allows), the records, and the provider's earlier
  // weeks. Narrow: the records and earlier weeks under the calendar.
  year(t, W, agent, pv) {
    const y = pv.year;
    const groups = pv.week.earlier?.length ? [[agent, pv.week.earlier]] : [];
    const one = W >= 1000, inner = W - 2 * PAD;
    const pitch = Math.max(11, Math.min(13, Math.floor((inner - YEAR_LABELS - (one ? YEAR_GAP + RECORDS_W + (groups.length ? YEAR_GAP + 220 : 0) : 0)) / YEAR_WEEKS)));
    const cell = pitch - CELL_GAP;
    const colX = (c) => c * pitch + (y.split !== null && c >= y.split ? CELL_GAP * 2 : 0);
    const gridW = colX(YEAR_WEEKS - 1) + pitch;
    const paths = this.shape(`year|${this.version}|${agent}|${pitch}`, () => {
      const pts = Array.from({ length: 6 }, () => []);
      y.steps.forEach((s, i) => {
        if (s < 0) return;
        const x = colX(Math.floor(i / 7)), yy = (i % 7) * pitch;
        pts[s].push([[x, yy], [x + cell, yy], [x + cell, yy + cell], [x, yy + cell]]);
      });
      return pts.map((l) => { if (!l.length) return null; const b = PathBuilder.fill(); for (const p of l) b.add_polygon(p, true); return b.build(); });
    });
    const cells = div().id("usage-year-cells").relative().w(gridW).h(pitch * 7).flex_none()
      .on_mouse_move((e, cx) => {
        const lx = (e.local_position?.x ?? -1) / this.zoom(), ly = (e.local_position?.y ?? -1) / this.zoom();
        const c = y.split !== null && lx >= colX(y.split) ? y.split + Math.floor((lx - colX(y.split)) / pitch) : Math.floor(lx / pitch), r = Math.floor(ly / pitch);
        const i = c >= 0 && c < YEAR_WEEKS && r >= 0 && r < 7 && y.steps[c * 7 + r] >= 0 ? c * 7 + r : null;
        if (i !== this.hover.day) { this.hover.day = i; cx.notify(); }
      })
      .on_hover((on, cx) => { if (!on && this.hover.day != null) { this.hover.day = null; cx.notify(); } });
    paths.forEach((p, s) => { if (p) cells.child(full(p, s === 0 ? fade(t.hover, 0.6) : fade(t.accent, STEPS[s - 1]))); });
    if (this.hover.day != null) cells.child(div().absolute().left(colX(Math.floor(this.hover.day / 7)) - 1).top((this.hover.day % 7) * pitch - 1).size(cell + 2).border(1).border_color(t.foreground));
    const months = div().relative().h(15).ml(YEAR_LABELS).w(gridW).children(y.months.map(([c, name]) => div().absolute().left(colX(c)).top(0).text_size(LABEL - 1).text_color(t.dim).child(name)));
    const days = div().relative().w(YEAR_LABELS).h(pitch * 7).flex_none().children([[0, "Mon"], [2, "Wed"], [4, "Fri"]].map(([r, d]) => div().absolute().left(0).top(r * pitch + cell / 2 - 7).text_size(LABEL - 1).text_color(t.dim).child(d)));
    const cal = v_flex().flex_none().child(months).child(h_flex().items_start().child(days).child(cells))
      .child(h_flex().mt(5).ml(YEAR_LABELS).w(gridW).h(14).gap(12).items_center()
        .child(div().flex_1().min_w(0).truncate().text_size(LABEL).text_color(t.dim).child(this.hover.day != null ? this.dayWords(y, this.hover.day) : y.caption))
        .child(h_flex().flex_none().gap(2).items_center().text_size(LABEL).text_color(t.dim).child(div().mr(3).child("less"))
          .children(STEPS.map((a) => div().size(cell).flex_none().bg(fade(t.accent, a)))).child(div().ml(3).child("more"))));
    const rec = y.records;
    const line = (k, v) => h_flex().h(ROW_H).items_center().child(div().flex_1().text_color(t.dim).child(k)).child(div().font_family(MONO).child(v));
    const recs = v_flex().min_w(0).when(groups.length > 0, (d) => d.w(RECORDS_W).flex_none()).when(!groups.length, (d) => d.flex_1()).child(this.title(t, "The year"))
      .child(line("Busiest day", rec.busiest ? `${date(rec.busiest.day)}, ${tokens(rec.busiest.T)}` : "—"))
      .child(line("Active days", rec.days ? `${rec.active} of ${rec.days}` : "—"))
      .child(line("Longest streak", `${rec.streak} ${rec.streak === 1 ? "day" : "days"}`));
    const row = h_flex().items_start().gap(YEAR_GAP).when(!one, (d) => d.mt(14)).child(recs);
    if (groups.length) {
      const hw = this.hover.week;
      const said = hw ? `${weekSpan(hw.resets)}: ${hw.peak >= 100 ? "ran dry" : `${Math.round(hw.peak)}%`}` : null;
      row.child(v_flex().flex_1().min_w(0).gap(8).child(this.title(t, "Earlier weeks", said)).children(groups.map(([a, e]) => this.earlier(t, a, e, 2 * EARLIER_H + 8))));
    }
    const el = v_flex().id("usage-year").flex_none().px(PAD).py(10).border_t(1).border_color(t.border);
    return one ? el.child(h_flex().items_start().gap(YEAR_GAP).child(cal).child(row)) : el.child(cal).child(row);
  }

  // A source's earlier weeks, oldest left, colored by where they ended; a week that ran dry has
  // a cap, so it differs from a tight one by more than color.
  earlier(t, agent, weeks, h) {
    return h_flex().h(h).items_end().gap(4).text_size(LABEL)
      .child(h_flex().w(58).flex_none().gap(6).items_center().text_color(t.muted).child(agentIcon(agent, 12)).child(label(agent)))
      .child(div().flex_1())
      .children(weeks.map((wk, i) => {
        const on = this.hover.week?.agent === agent && this.hover.week.resets === wk.resets;
        const v = Math.max(2, Math.min(100, wk.peak) / 100 * h);
        return div().id(`usage-ew-${agent}-${i}`).relative().w(10).h(h).flex_none().rounded(1.5).bg(on ? t.selected : t.hover)
          .on_hover((hov, cx) => { if (hov !== on) { this.hover.week = hov ? { agent, ...wk } : null; cx.notify(); } })
          .child(div().absolute().left(0).bottom(0).w_full().h(v).rounded(1.5).bg(levelColor(wk.peak >= 100 ? "out" : wk.peak >= 85 ? "tight" : "ok", t)))
          .when(wk.peak >= 100, (d) => d.child(div().absolute().left(0).top(0).w_full().h(2).rounded_t(1.5).bg(t.foreground)));
      }))
      .child(div().w(30).ml(2).flex_none().text_right().text_color(t.dim).font_family(MONO).child(`${Math.round(weeks[weeks.length - 1].peak)}%`));
  }

  dayWords(y, i) {
    const d = shiftDay(y.first, i), v = y.vals[i];
    const name = `${WEEKDAYS[new Date(d).getDay()]} ${date(d)}`;
    if (!v) return `${name}: no record`;
    return v[2] ? `${date(d)}: ${commas(v[2])} messages` : `${name}: ${tokens(v[0])} tokens${v[1] > 0 ? `, ${money(v[1])}` : ""}`;
  }
}
