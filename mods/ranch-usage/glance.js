// The sidebar widget (props `{ role: "side" }`): every source's worst limit at a glance. It never
// runs the collector: each minute while Herdr is active it runs the sources' quick `glance()`
// readings, and merges them with what the dialog publishes after each collection (shared
// `ranch-usage.limits`). A click opens the dialog.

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

// After a collection: every source's limits, for the widget.
export function publishLimits(at, limits) {
  if ((shared(SHARED)?.at ?? 0) >= at) return;
  const out = {};
  for (const [id, l] of Object.entries(limits)) if (l) out[id] = { at: l.at, plan: l.plan ?? null, week: l.week ? { pct: l.week.pct, resets: l.week.resets, samples: l.week.samples ?? [] } : null, short: l.short ?? null };
  setShared(SHARED, { at, agents: out });
}

// The sidebar folds to a rail under 160px, as the spaces list does.
function narrow() {
  const find = (n) => (n?.id === "sidebar" ? n : (n?.children ?? []).map(find).find(Boolean));
  return (find(layout())?.size?.px ?? Infinity) < 160;
}

export default class Glance {
  constructor(cx) {
    this.own = {};      // id → the source's own last glance reading
    this.lastRun = {};  // id → when it was asked
    this.busy = false;
    if (checking()) return;
    cx.spawn(async (cx) => this.look(cx, true));
    cx.timer.every(TICK, (cx) => { if (app()?.active !== false) cx.spawn(async (cx) => this.look(cx, false)); });
  }

  async look(cx, all) {
    if (this.busy) return;
    this.busy = true;
    if (all) cx.notify();
    const io = { home: home(), readTextFile, exec, platform: app()?.platform ?? "macos" };
    const now = Date.now();
    await Promise.all(SOURCES.filter((s) => s.glance && (all || now - (this.lastRun[s.id] ?? 0) >= (s.glanceEvery ?? 0))).map(async (s) => {
      this.lastRun[s.id] = now;
      try { this.own[s.id] = await s.glance(io); } catch { this.own[s.id] = null; }
    }));
    this.busy = false;
    cx.notify();
  }

  render(_cx) {
    const t = theme();
    const published = shared(SHARED)?.agents ?? {};
    const readings = {};
    for (const s of SOURCES) readings[s.id] = fresher(this.own[s.id], published[s.id]);
    const v = glanceView(readings, Date.now(), SOURCES);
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
    const el = v_flex().id("usage-side").size_full().px(16).justify_center().gap(5).cursor_pointer().hover((st) => st.bg(t.hover)).on_click(() => this.open());
    if (v.none) return el.child(h_flex().items_center().child(div().flex_1().text_size(11.5).text_color(t.dim).child("No reading yet")).child(this.refresh(t)));
    const mono = MONO();
    if (v.rows.length === 1) {
      const x = v.rows[0];
      el.gap(4).child(h_flex().gap(5).items_center()
        .child(agentIcon(x.agent, 12))
        .child(div().flex_1().text_size(11.5).text_color(x.old ? t.dim : t.muted).child(x.title))
        .child(div().font_family(mono).text_size(13).font_semibold().text_color(x.old ? t.dim : t.foreground).child(`${x.pct}%`)));
      el.child(this.track(t, x, 4, true));
    } else {
      for (const x of v.rows) {
        el.child(h_flex().h(13).gap(8).items_center()
          .child(h_flex().w(74).flex_none().gap(5).items_center().child(agentIcon(x.agent, 12)).child(div().text_size(11.5).text_color(x.old ? t.dim : t.muted).child(x.label)))
          .child(div().flex_1().min_w(0).child(this.track(t, x, 4, true)))
          .child(div().w(32).flex_none().text_right().font_family(mono).text_size(12).font_semibold().text_color(x.old ? t.dim : t.foreground).child(`${x.pct}%`)));
      }
    }
    // The worst limit's words, the working agents, the last hour's burn.
    const working = agents().filter((a) => a.status === "working").length;
    return el.child(h_flex().gap(6).items_center().text_size(11.5)
      .when(Boolean(v.agent), (d) => d.child(agentIcon(v.agent, 12)))
      .child(div().flex_1().min_w(0).truncate().text_color(v.old ? t.dim : v.level === "ok" ? t.muted : levelColor(v.level, t)).child(v.words))
      .when(working > 0, (d) => d.child(div().size(5).rounded(2.5).flex_none().bg(t.working).loop("opacity", pulse)).child(div().flex_none().text_color(t.muted).child(String(working))))
      .when(Boolean(v.burn), (d) => d.child(div().flex_none().font_family(mono).text_size(11).text_color(t.muted).child(v.burn)))
      .child(this.refresh(t)));
  }

  rail(t, v) {
    const el = v_flex().id("usage-rail").flex_1().w_full().items_center().justify_center().gap(5).cursor_pointer().hover((st) => st.bg(t.hover)).on_click(() => this.open());
    if (v.none) return el.child(div().text_size(11.5).text_color(t.dim).child("—"));
    const x = v.rows[0];
    return el.child(div().font_family(MONO()).text_size(13).font_semibold().text_color(x.old ? t.dim : levelColor(x.level, t)).child(`${x.pct}%`))
      .child(div().w(28).child(this.track(t, x, 3, false)));
  }
}
