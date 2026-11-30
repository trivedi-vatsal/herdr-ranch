// What the dialog shows, from the collectors' documents (collect.mjs, v4). Pure: reduce.test.mjs.
//
//   prepare()    every machine's document as one set of rows, tagged with machine and project
//   weekView()   one source's weekly limit: bands by project, even pace, projection, earlier weeks
//   rangeView()  one range (and project filter): figures, bars, projects, sessions, models, machines
//   yearView()   the calendar of the last 53 weeks and its records
//   burning()    each source's projects of the last hour
//   forAgent()   the prepared data of one source: history is never combined across sources
//
// The results are plain data, small enough to keep as the snapshot shown at the next open.

import { pace, verdict, burn, evenAt, bends, usableMsBetween, WEEK_MS, HOUR_MS } from "./pace.js";

export const DAY_MS = 86_400_000;
export const TOP = 4;        // a weekly chart's colored projects
export const COLORS = 6;     // colored projects on the page; the rest are "other"
const POINTS_MOST = 12;      // projects whose points of a limit are kept one by one
const WEEKLY_AFTER = 90;     // days of "All" past which a bar is a week
const SPARK_MOST = 24;
const SESSIONS_LEAST = 3, SESSIONS_MOST = 6;
export const YEAR_WEEKS = 53;
const SCRATCH = ["/private/tmp/", "/private/var/", "/tmp/", "/var/folders/"];
export const SCRATCH_KEY = "scratch";

export const RANGES = [
  { id: "day", label: "24 hours", empty: "Nothing ran in the last 24 hours.", prev: true },
  { id: "week", label: "7 days", empty: "Nothing ran in the last 7 days.", prev: true },
  { id: "month", label: "30 days", empty: "Nothing ran in the last 30 days.", prev: true },
  { id: "all", label: "All", empty: "Nothing on record yet.", prev: false },
];
export const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
export const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

const pad = (n) => (n < 10 ? "0" : "") + n;
export const dayString = (ms) => { const t = new Date(ms); return `${t.getFullYear()}-${pad(t.getMonth() + 1)}-${pad(t.getDate())}`; };
export const dayMs = (d) => { const [y, m, dd] = d.split("-").map(Number); return new Date(y, m - 1, dd).getTime(); };
// Local days by the calendar: a day with a clock change is not 24 hours.
export const shiftDay = (ms, k) => { const t = new Date(ms); return new Date(t.getFullYear(), t.getMonth(), t.getDate() + k).getTime(); };
export const monday = (ms) => { const t = new Date(ms); return shiftDay(ms, -((t.getDay() + 6) % 7)); };
const round2 = (v) => Math.round(v * 100) / 100;
const sum4 = (to, t) => { for (let i = 0; i < 4; i++) to[i] += t[i]; };

// 412M, 5.1M, 28k: one decimal under 10. What rounds to 1000 of a unit is the next unit ("1B").
export function tokens(v) {
  const units = [[1e12, "T"], [1e9, "B"], [1e6, "M"], [1e3, "k"]];
  const say = (x) => (x < 10 ? Math.round(x * 10) / 10 : Math.round(x));
  for (let i = 0; i < units.length; i++) {
    const [d, u] = units[i];
    if (v < d) continue;
    return say(v / d) >= 1000 && i > 0 ? `${say(v / units[i - 1][0])}${units[i - 1][1]}` : `${say(v / d)}${u}`;
  }
  return say(v) >= 1000 ? "1k" : String(Math.round(v));
}

// A weekly window ending at `resets` as days: "9–15 Nov", "30 Nov – 6 Dec" (the last day is 12h
// before the reset).
export function weekSpan(resets) {
  const a = new Date(resets - 7 * DAY_MS), b = new Date(resets - 12 * HOUR_MS);
  return a.getMonth() === b.getMonth() ? `${a.getDate()}–${b.getDate()} ${MONTHS[b.getMonth()]}` : `${a.getDate()} ${MONTHS[a.getMonth()]} – ${b.getDate()} ${MONTHS[b.getMonth()]}`;
}

// "claude-opus-5-5" is "Opus 5.5"; "gpt-5.1-codex-mini" is "GPT-5.1 Codex Mini".
export function modelName(id) {
  if (!id || id === "unknown") return "Unknown model";
  const cap = (s) => (s ? s[0].toUpperCase() + s.slice(1) : s);
  let m = /^claude-([a-z]+)-(\d+)(?:-(\d{1,2}))?(?:-\d{8})?$/.exec(id);
  if (m) return `${cap(m[1])} ${m[2]}${m[3] !== undefined ? "." + m[3] : ""}`;
  m = /^claude-(\d+)(?:-(\d{1,2}))?-([a-z]+)(?:-\d{8})?$/.exec(id);
  if (m) return `${cap(m[3])} ${m[1]}${m[2] !== undefined ? "." + m[2] : ""}`;
  m = /^gpt-([\d.]+)(?:-(.*))?$/.exec(id);
  if (m) return `GPT-${m[1]}${m[2] ? " " + m[2].split("-").map(cap).join(" ") : ""}`;
  return id.split("-").map(cap).join(" ");
}

const base = (p) => { const s = p.replace(/\/+$/, ""); return s.slice(s.lastIndexOf("/") + 1) || s; };
const parentName = (p) => { const s = p.replace(/\/+$/, ""); const i = s.lastIndexOf("/"); return i > 0 ? base(s.slice(0, i)) : ""; };

// docs: [{ machine: null | name, doc }], every machine that answered.
export function prepare(docs, now) {
  const projects = new Map();
  const other = () => { if (!projects.has(SCRATCH_KEY)) projects.set(SCRATCH_KEY, { key: SCRATCH_KEY, name: "Other folders", dim: "", path: null, machine: null }); return SCRATCH_KEY; };
  const project = (m, p) => {
    if (SCRATCH.some((s) => p.startsWith(s) || p === s.slice(0, -1))) return other();
    const key = `${m ?? ""}\n${p}`;
    if (!projects.has(key)) projects.set(key, { key, name: base(p) || p, dim: "", path: p, machine: m, parent: parentName(p) });
    return key;
  };
  const days = new Map();
  const day = (d) => days.get(d) ?? days.set(d, dayMs(d)).get(d);
  const rows = [], top = [], recent = [];
  const limits = {};
  let older = [], tz = null, firstDay = null;
  for (const { machine, doc } of docs) {
    if (!Array.isArray(doc?.rows)) continue;
    if (machine === null) { older = doc.older ?? []; tz = doc.tz ?? null; }
    for (const [a, l] of Object.entries(doc.limits ?? {})) if (l && !(limits[a]?.at >= l.at)) limits[a] = l;
    for (const r of doc.rows) {
      const dm = day(r.d);
      if (firstDay === null || dm < firstDay) firstDay = dm;
      const tok = [r.in ?? 0, r.out ?? 0, r.cw ?? 0, r.cr ?? 0];
      const priced = typeof r.cost === "number";
      rows.push({
        t: r.h == null ? null : new Date(dm).setHours(r.h), day: dm, a: r.agent, m: machine, p: project(machine, r.project ?? ""),
        model: r.model ?? "unknown", sub: !!r.sub, n: r.n ?? 0, cost: priced ? r.cost : 0, priced, est: priced && r.est ? r.cost : 0, tok, T: tok[0] + tok[1] + tok[2] + tok[3],
      });
    }
    for (const s of doc.top ?? []) {
      const cost = typeof s.cost === "number" ? s.cost : null;
      top.push({ p: project(machine, s.project ?? ""), agent: s.agent, title: s.title?.trim() || null, last: s.last, tok: s.tok ?? 0, cost, est: s.est && cost !== null ? cost : 0, sub: s.sub ?? 0 });
    }
    for (const x of doc.recent ?? []) recent.push({ ...x, p: project(machine, x.project ?? "") });
  }
  // The home folder and folders holding two or more projects are no project: "Other folders".
  // A project with one project inside it (a plugin, a website) stays one.
  const list = [...projects.values()].filter((x) => x.key !== SCRATCH_KEY);
  const moved = new Map();
  for (const x of list) {
    const pre = x.path.replace(/\/+$/, "") + "/";
    const children = list.filter((y) => y !== x && y.machine === x.machine && y.path.startsWith(pre) && !y.path.slice(pre.length).includes("/")).length;
    if (x.path.split("/").filter(Boolean).length <= 2 || children >= 2) moved.set(x.key, other());
  }
  for (const k of moved.keys()) projects.delete(k);
  for (const x of [...rows, ...top, ...recent]) x.p = moved.get(x.p) ?? x.p;
  // A name two projects share gets its parent folder (or machine) beside it.
  const byName = new Map();
  for (const pr of projects.values()) byName.set(pr.name, [...(byName.get(pr.name) ?? []), pr]);
  for (const l of byName.values()) {
    if (l.length < 2) continue;
    const distinct = new Set(l.map((x) => x.parent)).size === l.length;
    for (const x of l) x.dim = distinct ? x.parent : (x.machine ?? "this Mac");
  }
  // One entry a project and source, its machines together.
  const merged = new Map();
  for (const x of recent) {
    const k = `${x.agent}\n${x.p}`;
    const o = merged.get(k) ?? merged.set(k, { p: x.p, agent: x.agent, tok60: 0, cost60: 0, n60: 0, last: 0 }).get(k);
    o.tok60 += x.tok60 ?? 0; o.cost60 += x.cost60 ?? 0; o.n60 += x.n60 ?? 0; o.last = Math.max(o.last, x.last ?? 0);
  }
  top.sort((a, b) => b.tok - a.tok);
  return {
    now, tz, rows, top, limits, older, firstDay, projects: Object.fromEntries(projects),
    recent: [...merged.values()].map((x) => ({ ...x, cost60: round2(x.cost60) })).sort((a, b) => b.tok60 - a.tok60 || b.n60 - a.n60 || (a.p < b.p ? -1 : 1)),
  };
}

// One source's rows, biggest sessions and last hour; Claude Code's older counts stay with Claude.
export function forAgent(data, agent) {
  const rows = data.rows.filter((r) => r.a === agent);
  return {
    ...data, rows, top: data.top.filter((x) => x.agent === agent), recent: data.recent.filter((x) => x.agent === agent),
    older: agent === "claude" ? data.older : [], firstDay: rows.reduce((m, r) => (m === null || r.day < m ? r.day : m), null),
  };
}

// Each source's first `most` projects of the last hour, the rest counted. → { agent: { rows, more, moreTok } }
export function burning(recent, most) {
  const out = {};
  for (const x of recent) (out[x.agent] ??= []).push(x);
  for (const [a, l] of Object.entries(out)) out[a] = { rows: l.slice(0, most), more: Math.max(0, l.length - most), moreTok: l.slice(most).reduce((s, x) => s + x.tok60, 0) };
  return out;
}

// One source's weekly limit at `now`. Its points are put on projects by cost (an estimate for a
// priced source); without any cost in the window, by tokens.
export function weekView(data, now, agent) {
  const lim = data.limits[agent];
  const week = lim?.week;
  const earlier = (lim?.weeks ?? []).filter((w) => !week?.resets || w.resets < week.resets - 3 * HOUR_MS)
    .slice(0, 6).reverse().map((w) => ({ resets: w.resets, peak: w.peak }));
  const rowsIn = (from, to) => data.rows.filter((r) => r.a === agent && r.t !== null && r.t + HOUR_MS > from && r.t < to);
  const weigher = (rows) => (rows.some((r) => r.cost > 0) ? (r) => r.cost : (r) => r.T);
  const rank = (rows, w) => {
    const m = new Map();
    for (const r of rows) { const v = w(r); if (v > 0) m.set(r.p, (m.get(r.p) ?? 0) + v); }
    return [...m].sort((a, b) => b[1] - a[1]);
  };
  if (!week || week.pct == null || !week.resets || week.resets <= now) {
    const rows = rowsIn(now - WEEK_MS, now);
    return { agent, none: true, stale: week?.resets && week.resets <= now ? week.resets : null, top: rank(rows, weigher(rows)).slice(0, TOP).map(([k]) => k), short: lim?.short ?? null, at: lim?.at ?? null, plan: lim?.plan ?? null, earlier };
  }
  const end = week.resets, start = end - WEEK_MS, upto = Math.min(now, end);
  const rows = rowsIn(start, upto);
  const wt = weigher(rows);
  const ranked = rank(rows, wt);
  const top = ranked.slice(0, TOP).map(([k]) => k);
  const slot = new Map(top.map((k, i) => [k, i]));
  const slots = Math.max(1, Math.ceil((upto - start) / HOUR_MS));
  const bands = top.length + 1;
  const per = Array.from({ length: bands }, () => new Float64Array(slots));
  let total = 0, cost = 0, tok = 0;
  for (const r of rows) {
    cost += r.cost; tok += r.T;
    const v = wt(r);
    if (!v) continue;
    per[slot.get(r.p) ?? top.length][Math.min(slots - 1, Math.max(0, Math.floor((r.t - start) / HOUR_MS)))] += v;
    total += v;
  }
  const times = [start];
  for (let i = 1; i < slots; i++) times.push(start + i * HOUR_MS);
  times.push(upto);
  // The weight so far is scaled to the readings: the curve passes through each recorded reading
  // (trail, samples), the weight between two scaled to the rise between them; after the last,
  // the last stretch's rate.
  const C = [0];
  for (let i = 0; i < slots; i++) { let x = 0; for (let b = 0; b < bands; b++) x += per[b][i]; C.push(C[i] + x); }
  const costAt = (t) => {
    if (t <= start) return 0;
    for (let i = 0; i < slots; i++) if (t <= times[i + 1]) return C[i] + (C[i + 1] - C[i]) * (t - times[i]) / Math.max(1, times[i + 1] - times[i]);
    return C[slots];
  };
  const samples = week.samples ?? [];
  const pts = [[start, 0, 0]];
  for (const [t, v] of [...(week.trail ?? []), ...samples, [lim.at, week.pct]].filter((x) => Number.isFinite(x?.[0]) && Number.isFinite(x[1]) && x[0] > start && x[0] <= upto).sort((a, b) => a[0] - b[0])) {
    const last = pts[pts.length - 1];
    const pv = Math.max(last[1], Math.min(100, v));
    if (t === last[0]) last[1] = pv; else pts.push([t, pv, costAt(t)]);
  }
  let tail = total > 0 ? week.pct / total : 0;
  for (let k = pts.length - 1; k > 0; k--) { const dc = pts[k][2] - pts[k - 1][2]; if (dc > 0) { tail = (pts[k][1] - pts[k - 1][1]) / dc; break; } }
  const valueAt = (t) => {
    const c = costAt(t);
    let k = 0;
    while (k + 1 < pts.length && pts[k + 1][0] <= t) k++;
    const [, v0, c0] = pts[k];
    if (k + 1 >= pts.length) return Math.min(100, v0 + (c - c0) * tail);
    const [, v1, c1] = pts[k + 1];
    return c1 > c0 ? v0 + (c - c0) / (c1 - c0) * (v1 - v0) : v0;
  };
  const V = times.map(valueAt);
  // tops[b][i]: band b's top edge (the bands under it included) at times[i]. Each hour's rise is
  // split as its weight was; a rise with no weight seen goes to the rest.
  const run = new Float64Array(bands);
  const tops = Array.from({ length: bands }, () => [0]);
  for (let i = 0; i < slots; i++) {
    const rise = Math.max(0, V[i + 1] - V[i]), s = C[i + 1] - C[i];
    let acc = 0;
    for (let b = 0; b < bands; b++) { run[b] += s > 0 ? rise * per[b][i] / s : b === bands - 1 ? rise : 0; acc += run[b]; tops[b].push(round2(acc)); }
  }
  const share = ranked.map(([k, v]) => [k, round2(total > 0 ? v / total * week.pct : 0)]);
  const p = pace(week.pct, end, now);
  let projection = null;
  if (p?.state === "ok") {
    // Over: the week's own rate, landing on 100 at runsOutAt. Else the line to where the
    // statusline says it ends (also on day one, when its elapsed time is floored).
    const left = usableMsBetween(now, end);
    const rate = p.runsOutAt ? p.rate : left > 0 ? (p.projected - week.pct) / left : 0;
    projection = bends(now, p.runsOutAt ?? end).map((t) => [t, Math.min(100, week.pct + rate * usableMsBetween(now, t))]);
  }
  return {
    agent, none: false, start, end, now: upto, pct: week.pct, at: lim.at, short: lim.short ?? null, plan: lim.plan ?? null,
    samples, pace: p, verdict: p ? verdict(p) : null, burst: burn(week, lim.at, now), top, times, tops,
    even: bends(start, end).map((t) => [t, evenAt(start, end, t)]), projection, cost: round2(cost), tok, earlier,
    pts: share.slice(0, POINTS_MOST), ptsRest: round2(share.slice(POINTS_MOST).reduce((a, x) => a + x[1], 0) + (total > 0 ? 0 : week.pct)),
  };
}

// One range's figures. `filter`: a project key or null. `claims`: the colored projects the limits
// claim (most in danger first); the range's own biggest follow, up to COLORS.
export function rangeView(data, id, filter, now, claims) {
  const today = shiftDay(now, 0);
  const hourly = id === "day";
  const len = { week: 7, month: 30 }[id];
  const from = hourly ? now - DAY_MS : len ? shiftDay(today, 1 - len) : data.firstDay ?? today;
  const rows = data.rows.filter(hourly ? (r) => r.t !== null && r.t + HOUR_MS > from && r.t <= now : (r) => r.day >= from);
  const byProject = new Map();
  for (const r of rows) byProject.set(r.p, (byProject.get(r.p) ?? 0) + r.T);
  const head = claims.slice(0, COLORS);
  const segKeys = [...head, ...[...byProject].filter(([k, v]) => !head.includes(k) && v > 0).sort((a, b) => b[1] - a[1]).slice(0, COLORS - head.length).map(([k]) => k)];
  const color = new Map(segKeys.map((k, i) => [k, i]));
  const mine = filter ? rows.filter((r) => r.p === filter) : rows;
  let T = 0, cost = 0, est = 0, subT = 0;
  const tok = [0, 0, 0, 0];
  for (const r of mine) { T += r.T; cost += r.cost; est += r.est; if (r.sub) subT += r.T; sum4(tok, r.tok); }

  // The change: full days (today left out) against as many full days before; for 24 hours, the
  // last 24 full hours against the 24 before. Only when the earlier period is wholly on record.
  let prev = null;
  if (id !== "all") {
    const h = new Date(now); h.setMinutes(0, 0, 0);
    const to = hourly ? h.getTime() : today, fromF = hourly ? to - DAY_MS : shiftDay(to, 1 - len), prevFrom = hourly ? to - 2 * DAY_MS : shiftDay(fromF, 1 - len);
    if (data.firstDay !== null && data.firstDay <= shiftDay(prevFrom, 0)) {
      let pv = 0, cv = 0;
      for (const r of data.rows) {
        const at = hourly ? r.t : r.day;
        if ((filter && r.p !== filter) || at === null) continue;
        if (at >= prevFrom && at < fromF) pv += r.T; else if (at >= fromF && at < to) cv += r.T;
      }
      if (pv > 0) prev = { change: (cv - pv) / pv };
    }
  }

  // The bars: an hour, a day or a week each.
  const bars = [];
  let unit = "day", slotOf;
  if (hourly) {
    unit = "hour";
    const first = new Date(now - 23 * HOUR_MS).setMinutes(0, 0, 0);
    for (let i = 0; i < 24; i++) bars.push(first + i * HOUR_MS);
    slotOf = (r) => { const i = Math.floor((r.t - first) / HOUR_MS); return i >= 0 && i < 24 ? i : -1; };
  } else {
    const weekly = id === "all" && Math.round((today - from) / DAY_MS) + 1 > WEEKLY_AFTER;
    unit = weekly ? "week" : "day";
    const index = new Map();
    for (let at = weekly ? monday(from) : from; at <= today; at = shiftDay(at, weekly ? 7 : 1)) { index.set(at, bars.length); bars.push(at); }
    slotOf = (r) => index.get(weekly ? monday(r.day) : r.day) ?? -1;
  }
  const barData = bars.map((at) => ({ at, segs: new Array(segKeys.length + 1).fill(0), v: 0, cost: 0, est: 0, tok: [0, 0, 0, 0] }));
  for (const r of mine) {
    const b = barData[slotOf(r)];
    if (!b) continue;
    b.segs[color.get(r.p) ?? segKeys.length] += r.T; b.v += r.T; b.cost += r.cost; b.est += r.est; sum4(b.tok, r.tok);
  }

  // Projects: the whole range whatever the filter, so another can be chosen; the first ones'
  // own buckets for their sparklines.
  const pm = new Map();
  for (const r of rows) {
    const p = pm.get(r.p) ?? pm.set(r.p, { key: r.p, T: 0, cost: 0, est: 0, n: 0, tok: [0, 0, 0, 0] }).get(r.p);
    p.T += r.T; p.cost += r.cost; p.est += r.est; p.n += r.n; sum4(p.tok, r.tok);
  }
  const all = rows.reduce((a, r) => a + r.T, 0);
  const projects = [...pm.values()].sort((a, b) => b.T - a.T || b.n - a.n)
    .map((p) => ({ ...p, cost: round2(p.cost), est: round2(p.est), share: all > 0 && p.T > 0 ? p.T / all : null }));
  const sparks = {};
  for (const p of projects.slice(0, SPARK_MOST)) sparks[p.key] = new Array(bars.length).fill(0);
  for (const r of rows) { const s = sparks[r.p], i = s ? slotOf(r) : -1; if (i >= 0) s[i] += r.T; }

  // The biggest sessions whose last reply is in the range: at or over their average, at least
  // SESSIONS_LEAST, at most SESSIONS_MOST.
  const cands = data.top.filter((s) => s.last >= from && s.last <= now && (!filter || s.p === filter));
  const avg = cands.reduce((a, s) => a + s.tok, 0) / (cands.length || 1);
  const biggest = cands.filter((s, i) => s.tok >= avg || i < SESSIONS_LEAST).slice(0, SESSIONS_MOST);

  // Machines, this Mac first.
  const mm = new Map();
  for (const r of mine) { const m = mm.get(r.m ?? "") ?? mm.set(r.m ?? "", { m: r.m ?? "", T: 0 }).get(r.m ?? ""); m.T += r.T; }
  const machines = [...mm.values()].sort((a, b) => (a.m === "" ? -1 : b.m === "" ? 1 : b.T - a.T)).map((m) => ({ ...m, share: T > 0 ? m.T / T : null }));

  // Models by source; each share is of every token of the range.
  const gm = new Map();
  for (const r of mine) {
    const g = gm.get(r.a) ?? gm.set(r.a, { agent: r.a, T: 0, cost: 0, est: 0, models: new Map() }).get(r.a);
    g.T += r.T; g.cost += r.cost; g.est += r.est;
    const m = g.models.get(r.model) ?? g.models.set(r.model, { id: r.model, name: modelName(r.model), T: 0, priced: false }).get(r.model);
    m.T += r.T; if (r.priced) m.priced = true;
  }
  const models = [...gm.values()].filter((g) => g.T > 0).sort((a, b) => b.T - a.T).map((g) => ({
    ...g, cost: round2(g.cost), est: round2(g.est),
    models: [...g.models.values()].filter((m) => m.T > 0).sort((a, b) => b.T - a.T).map((m) => ({ ...m, share: T > 0 ? m.T / T : 0 })),
  }));

  // Before the first transcript: Claude Code's own daily counts.
  let older = null;
  if (id === "all" && !filter && data.older.length) {
    let msgs = 0, sessions = 0, since = null;
    for (const a of data.older) { msgs += a.messageCount ?? 0; sessions += a.sessionCount ?? 0; if (since === null || a.date < since) since = a.date; }
    if (msgs > 0) older = { msgs, sessions, since: since ? dayMs(since) : null, before: data.firstDay };
  }

  return {
    id, filter, segKeys, T, cost: round2(cost), est: round2(est), tokens: tok, unit, prev, projects, sparks, biggest, machines, models, older,
    bars: barData.map((b) => ({ ...b, cost: round2(b.cost), est: round2(b.est) })), most: Math.max(0, ...barData.map((b) => b.v)),
    sub: T > 0 ? subT / T : null, empty: mine.length === 0,
  };
}

// Five steps by where a value stands among its kind's values: smallest 1, largest 5.
function stepper(values) {
  const v = values.filter((x) => x > 0).sort((a, b) => a - b);
  return (x) => {
    if (!(x > 0) || !v.length) return 0;
    let lo = 0, hi = v.length;
    while (lo < hi) { const mid = (lo + hi) >> 1; if (v[mid] <= x) lo = mid + 1; else hi = mid; }
    return v.length < 2 ? 5 : 1 + Math.floor((lo - 1) / (v.length - 1) * 4.999);
  };
}

// The last 53 weeks, Monday to Sunday. Days with rows rank by tokens, days known only from
// Claude Code's message counts by those, each into five steps. Records: the busiest day, active
// days since the first one, the longest streak.
export function yearView(data, now) {
  const today = shiftDay(now, 0);
  const first = shiftDay(monday(today), -7 * (YEAR_WEEKS - 1));
  const byDay = new Map();
  for (const r of data.rows) {
    if (r.day < first) continue;
    const d = byDay.get(r.day) ?? byDay.set(r.day, { T: 0, cost: 0 }).get(r.day);
    d.T += r.T; d.cost += r.cost;
  }
  const msgs = new Map();
  let lastOlder = null;
  for (const a of data.older) {
    const d = dayMs(a.date);
    if (lastOlder === null || d > lastOlder) lastOlder = d;
    if (d >= first && !byDay.has(d) && a.messageCount > 0) msgs.set(d, a.messageCount);
  }
  const byTok = stepper([...byDay.values()].map((d) => d.T)), byMsgs = stepper([...msgs.values()]);
  const steps = [], vals = {};
  let busiest = null, firstActive = null, active = 0, streak = 0, run = 0;
  for (let i = 0; i < YEAR_WEEKS * 7; i++) {
    const d = shiftDay(first, i);
    if (d > today) { steps.push(-1); continue; }
    const x = byDay.get(d), m = msgs.get(d);
    if (x || m) { firstActive ??= d; active++; streak = Math.max(streak, ++run); } else run = 0;
    if (x) {
      steps.push(x.T > 0 ? byTok(x.T) : 1); vals[i] = [x.T, round2(x.cost), 0];
      if (!busiest || x.T > busiest.T) busiest = { day: d, T: x.T };
    } else if (m) { steps.push(byMsgs(m)); vals[i] = [0, 0, m]; } else steps.push(0);
  }
  const months = [];
  for (let c = 0, last = null; c < YEAR_WEEKS; c++) {
    const m = new Date(shiftDay(first, c * 7)).getMonth();
    if (m !== last && (c > 0 || new Date(first).getDate() <= 7)) months.push([c, MONTHS[m]]);
    last = m;
  }
  // What the colors stand on, the days between the two kinds of record, and the column where
  // the rows begin (drawn with a wider gap).
  let caption = "", split = null;
  if (lastOlder !== null && data.firstDay !== null && data.firstDay > lastOlder) {
    const date = (ms) => { const t = new Date(ms); return `${t.getDate()} ${MONTHS[t.getMonth()]}`; };
    caption = `Before ${date(data.firstDay)}: Claude Code's message counts.`;
    const a = shiftDay(lastOlder, 1), b = shiftDay(data.firstDay, -1);
    if (b >= a) caption += a === b ? ` ${date(a)}: no record.` : ` ${new Date(a).getMonth() === new Date(b).getMonth() ? new Date(a).getDate() : date(a)}–${date(b)}: no record.`;
    if (data.firstDay > first) split = Math.floor(Math.round((data.firstDay - first) / DAY_MS) / 7);
  }
  return { first, steps, vals, months, caption, split, records: { busiest, active, days: firstActive === null ? 0 : Math.round((today - firstActive) / DAY_MS) + 1, streak } };
}
