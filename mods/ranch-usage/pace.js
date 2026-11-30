// The weekly pace, as Claude Code's statusline works it out (~/.claude/statusline/statusline.mjs:
// getPace, usableMsBetween, addUsableMs, paceVerdict, getBurn). A port, not an import: a mod
// imports only from its own folder. pace.test.mjs compares both when the statusline is present.
//
// Time counts in usable hours, 08:00 to midnight local: nights add no usage.

export const DAY_START_HOUR = 8;
export const HOUR_MS = 3_600_000;
export const WEEK_MS = 7 * 86_400_000;
export const USABLE_DAY_MS = (24 - DAY_START_HOUR) * HOUR_MS; // elapsed time is never taken as less
export const PACE_TIGHT_AT = 85;
const MAX_DAYS = 10;
// The burst: the last stretch's rate, shown only when it empties the limit soon.
const BURN_KEEP_MS = 90 * 60_000, BURN_MIN_SPAN_MS = 20 * 60_000, BURN_MIN_RISE = 2, BURN_HORIZON_MS = 8 * HOUR_MS;

export function localMidnight(ms) { const m = new Date(ms); m.setHours(0, 0, 0, 0); return m.getTime(); }
// setHours, not +24h: a day with a clock change is 23 or 25 hours long.
export function nextLocalMidnight(ms) { const m = new Date(ms); m.setHours(24, 0, 0, 0); return m.getTime(); }
export function usableStart(dayMs) { const s = new Date(dayMs); s.setHours(DAY_START_HOUR, 0, 0, 0); return s.getTime(); }

// Usable ms inside [from, to).
export function usableMsBetween(from, to) {
  let total = 0, day = localMidnight(from);
  for (let i = 0; i < MAX_DAYS && day < to; i++) {
    const end = nextLocalMidnight(day);
    total += Math.max(0, Math.min(end, to) - Math.max(usableStart(day), from));
    day = end;
  }
  return total;
}

// The moment `ms` of usable time after `from`, or null.
export function addUsableMs(from, ms) {
  let left = ms, day = localMidnight(from);
  for (let i = 0; i < MAX_DAYS; i++) {
    const end = nextLocalMidnight(day);
    const start = Math.max(usableStart(day), from);
    const span = Math.max(0, end - start);
    if (left <= span) return Math.trunc(start + left);
    left -= span;
    day = end;
  }
  return null;
}

// → null, { state: "out" }, or { state: "ok", projected, runsOutAt, budgetPerDay, rate }
// (rate: % per usable ms, the week's average).
export function pace(pct, resets, now, windowMs = WEEK_MS) {
  if (pct == null || !resets || resets <= now) return null;
  if (pct >= 100) return { state: "out" };
  const start = resets - windowMs;
  const total = usableMsBetween(start, resets);
  if (total <= 0) return null;
  const elapsed = Math.min(total, Math.max(usableMsBetween(start, now), USABLE_DAY_MS));
  const projected = pct * total / elapsed;
  let runsOutAt = null;
  if (projected > 100) {
    const at = addUsableMs(now, (100 - pct) * elapsed / pct);
    if (at !== null && at < resets) runsOutAt = at;
  }
  const left = usableMsBetween(now, resets);
  const budgetPerDay = left >= USABLE_DAY_MS ? (100 - pct) * USABLE_DAY_MS / left : null;
  return { state: "ok", projected, runsOutAt, budgetPerDay, rate: pct / elapsed };
}

// The statusline's five-segment gauge.
export function verdict(p) {
  if (p.state === "out") return { filled: 0, level: "out" };
  if (p.runsOutAt) return { filled: 1, level: "over" };
  if (p.projected >= PACE_TIGHT_AT) return { filled: 2, level: "tight" };
  return { filled: p.projected > 70 ? 3 : p.projected > 50 ? 4 : 5, level: "ok" };
}

// Rounded down: never overstates what can be spent.
export const formatBudget = (v) => String(v >= 10 ? Math.floor(v) : Math.floor(v * 10) / 10);
export const formatRate = (v) => String(v >= 10 ? Math.round(v) : Math.round(v * 10) / 10);

// → null or { perHour, runsOutAt }, at the moment `at` of the reading; a burst whose end has
// passed by `now` is none.
export function burn(week, at, now) {
  if (!week || week.pct == null || !week.resets || !Array.isArray(week.samples)) return null;
  const samples = week.samples.filter((s) => Array.isArray(s) && Number.isFinite(s[0]) && Number.isFinite(s[1]) && s[0] <= at && at - s[0] <= BURN_KEEP_MS);
  const current = samples.reduce((m, s) => Math.max(m, s[1]), week.pct);
  if (current >= 100) return null;
  let base = null;
  for (const s of samples) if (at - s[0] >= BURN_MIN_SPAN_MS) base = s;
  if (!base || current - base[1] < BURN_MIN_RISE) return null;
  const perHour = (current - base[1]) / ((at - base[0]) / HOUR_MS);
  const msLeft = (100 - current) / perHour * HOUR_MS;
  if (msLeft > BURN_HORIZON_MS) return null;
  const runsOutAt = Math.trunc(at + msLeft);
  return runsOutAt <= now || runsOutAt >= week.resets ? null : { perHour, runsOutAt };
}

// The even pace at `t`: the share of the window's usable time gone by then.
export function evenAt(start, end, t) {
  const total = usableMsBetween(start, end);
  return total > 0 ? 100 * usableMsBetween(start, Math.min(Math.max(t, start), end)) / total : 0;
}

// The moments in [from, to] where the even pace or projection bends: the ends, each 08:00 and
// midnight. Straight lines between them draw the staircase exactly.
export function bends(from, to) {
  const out = [from];
  let day = localMidnight(from);
  for (let i = 0; i <= MAX_DAYS && day < to; i++) {
    const s = usableStart(day), e = nextLocalMidnight(day);
    if (s > from && s < to) out.push(s);
    if (e > from && e < to) out.push(e);
    day = e;
  }
  out.push(to);
  return out;
}
