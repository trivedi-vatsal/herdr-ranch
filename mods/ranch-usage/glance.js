// The sidebar widget (props `{ role: "side" }`): the limit most in danger across providers. It
// never runs the collector: each minute while Herdr is active it polls the providers whose
// `glance()` is due. Readings live in shared `ranch-usage.limits` ({ agents: { id: limits },
// polled: { id: ms } }), which the dialog writes too. A click opens the dialog.

import { div, image, svg } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { readTextFile, exec, home, theme, settings, layout, run, checking, agents, shared, setShared, window as app } from "herdr";
import { levelColor, fresher, glanceView } from "./limits.js";
import { SOURCES, source } from "./sources.js";

export const SHARED = "ranch-usage.limits";
const TICK = 60_000;
const MONO = () => settings()?.font_family ?? "JetBrains Mono";
const pulse = { from: 0.25, to: 1, period: 1600 };

export const agentIcon = (id, size) => image(source(id)?.icon ?? "icons/claude.svg").w(size).h(size).flex_none();
export const readings = () => shared(SHARED)?.agents ?? {};

// What is kept of a reading in shared state: no trails.
const slim = (l) => l && { at: l.at ?? null, plan: l.plan ?? null, note: l.note ?? null, short: l.short ?? null, windows: l.windows ?? null,
  week: l.week ? { pct: l.week.pct, resets: l.week.resets, samples: l.week.samples ?? [] } : null };

// Readings into shared state: a history source's keeps the fresher of old and new; a
// limits-only source's newest replaces its last (null: gone).
function store(got, polledAt) {
  const cur = shared(SHARED) ?? {};
  const out = { agents: { ...(cur.agents ?? {}) }, polled: { ...(cur.polled ?? {}) } };
  for (const [id, l] of Object.entries(got)) {
    out.agents[id] = source(id)?.collect ? fresher(slim(l), out.agents[id]) : slim(l);
    if (polledAt) out.polled[id] = polledAt;
  }
  if (JSON.stringify(out) !== JSON.stringify(cur)) setShared(SHARED, out);
}

// After a collection: the history sources' limits.
export const publishLimits = (limits) => store(limits, null);

// Polls the sources whose interval is due (all of them when `force`).
export async function poll(force) {
  const now = Date.now(), polled = shared(SHARED)?.polled ?? {};
  const due = SOURCES.filter((s) => s.glance && (force || now - (polled[s.id] ?? 0) >= (s.glanceEvery ?? TICK) - 5000));
  if (!due.length) return;
  const io = { home: home(), readTextFile, exec, platform: app()?.platform ?? "macos" };
  const got = {};
  await Promise.all(due.map(async (s) => {
    try { got[s.id] = await s.glance(io); } catch (e) { got[s.id] = s.collect ? null : { at: now, note: String(e?.message ?? e).split("\n")[0] }; }
  }));
  store(got, now);
}

// The sidebar folds to a rail under 160px, as the spaces list does.
function narrow() {
  const find = (n) => (n?.id === "sidebar" ? n : (n?.children ?? []).map(find).find(Boolean));
  return (find(layout())?.size?.px ?? Infinity) < 160;
}

export default class Glance {
  constructor(cx) {
    this.busy = false;
    if (checking()) return;
    cx.spawn(async (cx) => this.look(cx, false));
    cx.timer.every(TICK, (cx) => { if (app()?.active !== false) cx.spawn(async (cx) => this.look(cx, false)); });
  }

  async look(cx, force) {
    if (this.busy) return;
    this.busy = true;
    if (force) cx.notify();
    try { await poll(force); } finally { this.busy = false; cx.notify(); }
  }

  render(_cx) {
    const t = theme();
    const v = glanceView(readings(), Date.now(), SOURCES);
    return narrow() ? v_flex().size_full().items_center().pb(2).child(this.rail(t, v)).child(this.refresh(t)) : this.side(t, v);
  }

  open() { run("mod.open", { name: "ranch-usage" }); }

  refresh(t) {
    const b = div().id("usage-refresh").size(18).flex_none().flex().items_center().justify_center().rounded(4).text_color(t.muted)
      .on_click((_e, cx) => { cx.stop_propagation(); cx.spawn(async (cx) => this.look(cx, true)); });
    if (this.busy) return b.tooltip("Refreshing usage").child(svg("mods/workspace-chrome/spinner.svg").size(12).spin(900));
    return b.cursor_pointer().hover((st) => st.bg(t.hover).text_color(t.foreground)).tooltip("Refresh usage").child(svg("mods/ranch-usage/refresh.svg").size(12));
  }

  track(t, x, h, tick) {
    return div().relative().w_full().h(h).flex_none().rounded(h / 2).bg(t.hover)
      .child(div().absolute().left(0).top(0).h_full().w(`${Math.max(0, Math.min(100, x.pct))}%`).rounded(h / 2).bg(x.old ? t.dim : levelColor(x.level, t)))
      .when(tick, (d) => d.child(div().absolute().left(`${Math.max(0, Math.min(100, x.even))}%`).top((h - 8) / 2).w(2).h(8).ml(-1).bg(x.old ? t.dim : t.foreground)));
  }

  side(t, v) {
    const el = v_flex().id("usage-side").size_full().px(16).justify_center().gap(4).cursor_pointer().hover((st) => st.bg(t.hover)).on_click(() => this.open());
    if (v.none) return el.child(h_flex().items_center().child(div().flex_1().text_size(11.5).text_color(t.dim).child("No reading yet")).child(this.refresh(t)));
    const mono = MONO(), working = agents().filter((a) => a.status === "working").length;
    return el
      .child(h_flex().gap(5).items_center()
        .child(agentIcon(v.agent, 12))
        .child(div().flex_1().min_w(0).truncate().text_size(11.5).text_color(v.old ? t.dim : t.muted).child(v.title))
        .child(div().font_family(mono).text_size(13).font_semibold().text_color(v.old ? t.dim : t.foreground).child(`${v.pct}%`)))
      .child(this.track(t, v, 4, true))
      // The other providers' own worst, one icon and percentage each.
      .when(v.others.length > 0, (d) => d.child(h_flex().gap(10).items_center().text_size(11).font_family(mono).children(v.others.map((x) =>
        h_flex().gap(4).items_center().child(agentIcon(x.agent, 11)).child(div().text_color(x.old ? t.dim : x.level === "ok" ? t.muted : levelColor(x.level, t)).child(`${x.pct}%`))))))
      // The worst limit's words, the working agents, the last hour's burn.
      .child(h_flex().gap(6).items_center().text_size(11.5)
        .child(div().flex_1().min_w(0).truncate().text_color(v.old ? t.dim : v.level === "ok" ? t.muted : levelColor(v.level, t)).child(v.words))
        .when(working > 0, (d) => d.child(div().size(5).rounded(2.5).flex_none().bg(t.working).loop("opacity", pulse)).child(div().flex_none().text_color(t.muted).child(String(working))))
        .when(Boolean(v.burn), (d) => d.child(div().flex_none().font_family(mono).text_size(11).text_color(t.muted).child(v.burn)))
        .child(this.refresh(t)));
  }

  rail(t, v) {
    const el = v_flex().id("usage-rail").flex_1().w_full().items_center().justify_center().gap(5).cursor_pointer().hover((st) => st.bg(t.hover)).on_click(() => this.open());
    if (v.none) return el.child(div().text_size(11.5).text_color(t.dim).child("—"));
    return el.child(div().font_family(MONO()).text_size(13).font_semibold().text_color(v.old ? t.dim : levelColor(v.level, t)).child(`${v.pct}%`))
      .child(div().w(28).child(this.track(t, v, 3, false)))
      .child(h_flex().gap(3).children([v, ...v.others].slice(0, 4).map((x, i) => agentIcon(x.agent, 10).when(i > 0, (d) => d.opacity(0.6)))));
  }
}
