// A limit reading as words and as a block, for the dialog and the widget. Pure: limits.test.mjs.
//
//   limitBlock()  one limit: percentage, even-pace point, level, pace
//   byDanger()    most in danger first
//   judge()       the dialog's two sentences for the weekly limit most in danger
//   short()       the widget's few words
//   glanceView()  the widget's rows and words

import { pace, verdict, burn, usableMsBetween, formatBudget, formatRate, localMidnight, WEEK_MS, HOUR_MS, USABLE_DAY_MS } from "./pace.js";

export const OLD = 6 * HOUR_MS; // a reading older than this is drawn dim, with its time
const JITTER = 3 * HOUR_MS;     // readings whose resets are this close are of one window

export const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const pad = (n) => (n < 10 ? "0" : "") + n;
export const clock = (ms) => { const t = new Date(ms); return `${pad(t.getHours())}:${pad(t.getMinutes())}`; };

// "today", "tomorrow" or the weekday.
export function dayWord(ms, now) {
  const d = localMidnight(ms), today = localMidnight(now);
  if (d === today) return "today";
  const next = new Date(today); next.setDate(next.getDate() + 1);
  return d === next.getTime() ? "tomorrow" : WEEKDAYS[new Date(ms).getDay()];
}
// "Fri 11:32", "today 11:32".
export function shortWhen(ms, now) {
  const w = dayWord(ms, now);
  return `${w === "today" || w === "tomorrow" ? w : w.slice(0, 3)} ${clock(ms)}`;
}
// "1d 18h", "5h", under three hours with minutes: "2h 20m", "40m".
export function dur(ms) {
  if (ms < 3 * HOUR_MS) {
    const m = Math.max(0, Math.round(ms / 60_000)), h = Math.floor(m / 60);
    return h > 0 ? (m % 60 ? `${h}h ${m % 60}m` : `${h}h`) : `${m}m`;
  }
  const h = Math.round(ms / HOUR_MS), d = Math.floor(h / 24);
  return d > 0 ? (h % 24 ? `${d}d ${h % 24}h` : `${d}d`) : `${h}h`;
}
// A run-out time moves between readings: said to the half hour.
export const dryAt = (ms) => Math.round(ms / 1_800_000) * 1_800_000;

// One limit, or null without a live reading. Weeks count usable hours; short windows the clock.
export function limitBlock(pct, resets, windowMs, now) {
  if (pct == null || !resets || resets <= now) return null;
  const start = resets - windowMs;
  let even, p;
  if (windowMs >= 86_400_000) {
    const total = usableMsBetween(start, resets);
    even = total > 0 ? 100 * usableMsBetween(start, Math.min(now, resets)) / total : 0;
    p = pace(pct, resets, now, windowMs);
  } else {
    even = 100 * Math.max(0, Math.min(1, (now - start) / windowMs));
    const elapsed = Math.max(now - start, windowMs / 10);
    const projected = pct * windowMs / elapsed;
    const runsOutAt = pct < 100 && projected > 100 ? now + (100 - pct) * elapsed / pct : null;
    p = pct >= 100 ? { state: "out" } : { state: "ok", projected, runsOutAt: runsOutAt && runsOutAt < resets ? runsOutAt : null, budgetPerDay: null };
  }
  return { pct, resets, start, even, diff: Math.round(pct - even), level: p ? verdict(p).level : "ok", pace: p };
}

// "17 points over pace", "36 under pace", "on pace" (within one point).
export function paceWords(b) {
  const n = Math.abs(b.diff);
  return n <= 1 ? "on pace" : b.diff > 0 ? `${n} points over pace` : `${n} under pace`;
}

// The week's average per usable day, floored at one usable day elapsed (as the statusline).
export function perDay(pct, resets, now) {
  const start = resets - WEEK_MS;
  const elapsed = Math.min(usableMsBetween(start, resets), Math.max(usableMsBetween(start, now), USABLE_DAY_MS));
  return elapsed > 0 ? pct * USABLE_DAY_MS / elapsed : 0;
}

// [rank, projection]: dry 3, runs dry before the reset 2, tight 1, ok 0.
export function danger(b) {
  const p = b?.pace;
  if (!p) return [-1, 0];
  if (p.state === "out") return [3, 1000];
  if (p.runsOutAt) return [2, p.projected];
  return [b.level === "tight" ? 1 : 0, p.projected ?? b.pct];
}
// Most in danger first; equals keep their order.
export function byDanger(list, get = (x) => x.block ?? x) {
  return list.map((x, i) => [x, danger(get(x)), i]).sort((a, b) => b[1][0] - a[1][0] || b[1][1] - a[1][1] || a[2] - b[2]).map(([x]) => x);
}

// The verdict { level, one, two, burst, agent } for weekly limits [{ agent, name, week: { pct,
// resets, samples }, at }]. The one most in danger speaks; all on pace share the first line.
export function judge(limits, now) {
  const live = limits.filter((l) => l.week?.pct != null && l.week.resets > now)
    .map((l) => ({ ...l, block: limitBlock(l.week.pct, l.week.resets, WEEK_MS, now) }));
  if (!live.length) return { level: "none", one: "No limit reading yet.", two: "The statusline writes one after the next reply." };
  const [first, ...rest] = byDanger(live);
  const v = { ...say(first, now), agent: first.agent };
  if (v.level === "ok" && rest.length && rest.every((l) => l.block.level === "ok")) {
    v.one = `${first.name} is on pace to end the week at ${Math.round(first.block.pace.projected)}%, ${rest.map((l) => `${l.name} at ${Math.round(l.block.pace.projected)}%`).join(", ")}.`;
  }
  return v;
}

function say({ name, week, at, block: b }, now) {
  const p = b.pace;
  if (p?.state === "out") return { level: "out", one: `${name}'s week is dry.`, two: `Resets ${dayWord(week.resets, now)} ${clock(week.resets)}, in ${dur(week.resets - now)}.` };
  const budget = p.budgetPerDay != null ? formatBudget(p.budgetPerDay) : null;
  const bu = burn(week, at ?? now, now);
  const two = bu ? `Last hour: ${formatRate(bu.perHour)}% an hour, dry by ${shortWhen(bu.runsOutAt, now).replace(/^today /, "")} at that rate.`
    : `Using ${formatRate(perDay(week.pct, week.resets, now))}% a day.` + (budget ? ` ${b.level === "ok" ? "Up to " : ""}${budget}% would last.` : "");
  if (p.runsOutAt) {
    const r = dryAt(p.runsOutAt);
    return { level: "over", burst: bu, one: `${name} runs dry ${dayWord(r, now)} around ${clock(r)}, ${dur(week.resets - r)} before the reset.`, two };
  }
  return { level: b.level, burst: bu, one: `${name} is on pace to end the week at ${Math.round(p.projected)}%.`, two };
}

// The widget's words: "dry Fri ~11:30", "tight: on pace for 97%", "on pace for 86%", "dry until Sun 06:00".
export function short(b, now) {
  const p = b.pace;
  if (p?.state === "out") return `dry until ${shortWhen(b.resets, now)}`;
  if (p?.runsOutAt) { const [d, c] = shortWhen(dryAt(p.runsOutAt), now).split(" "); return `dry ${d} ~${c}`; }
  return `${b.level === "tight" ? "tight: " : ""}on pace for ${Math.round(p?.projected ?? b.pct)}%`;
}

export const levelColor = (level, t) => (level === "ok" ? t.ansi2 : level === "tight" ? t.ansi3 : level === "none" ? t.dim : t.ansi1);

// Of two limit readings: for the same weekly window the higher, else the newer.
export function fresher(a, b) {
  if (!a?.week && !a?.short) return b ?? null;
  if (!b?.week && !b?.short) return a;
  if (a.week && b.week && Math.abs(a.week.resets - b.week.resets) <= JITTER) return a.week.pct >= b.week.pct ? a : b;
  return (a.at ?? 0) >= (b.at ?? 0) ? a : b;
}

// A window's name in the widget: "Claude", "Claude 5h".
const windowLabel = (label, windowMs) => (windowMs === WEEK_MS ? label : `${label} ${Math.round(windowMs / HOUR_MS)}h`);

// What the widget draws, as plain values. `readings`: { id: limits }; `sources`: [{ id, label }].
export function glanceView(readings, now, sources) {
  const rows = [];
  for (const s of sources) {
    const r = readings[s.id];
    if (!r) continue;
    const blocks = [[r.week, WEEK_MS], [r.short, r.short?.windowMs]]
      .map(([x, ms]) => x && { b: limitBlock(x.pct, x.resets, ms, now), label: windowLabel(s.label, ms), title: ms === WEEK_MS ? `${s.label} week` : windowLabel(s.label, ms) })
      .filter((x) => x?.b);
    const worst = byDanger(blocks, (x) => x.b)[0];
    if (worst) rows.push({ ...worst, agent: s.id, old: r.at != null && now - r.at > OLD, r });
  }
  const sorted = byDanger(rows, (x) => x.b);
  if (!sorted.length) return { none: true };
  const w = sorted[0];
  const calm = sorted.length > 1 && sorted.every((x) => danger(x.b)[0] === 0 && x.b.level === "ok") && !w.old;
  const bu = w.old ? null : burn(w.r.week, w.r.at ?? now, now);
  return {
    rows: sorted.map((x) => ({ agent: x.agent, label: x.label, title: x.title, pct: Math.round(x.b.pct), even: Math.round(x.b.even * 2) / 2, level: x.b.level, old: x.old })),
    words: w.old ? `as of ${WEEKDAYS[new Date(w.r.at).getDay()].slice(0, 3)} ${clock(w.r.at)}` : calm ? (sorted.length > 2 ? "all on pace" : "both on pace") : short(w.b, now),
    level: w.b.level, old: w.old, agent: calm ? null : w.agent, burn: bu ? `${formatRate(bu.perHour)}%/h` : null,
  };
}

