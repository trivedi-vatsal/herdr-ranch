// Codex: session files in ~/.codex/sessions and archived_sessions, limits from their rate_limits
// events. A source file has no imports and one default export (sources.js, docs/usage.md).

const NEEDLES = ['"type":"session_meta"', '"type":"turn_context"', '"type":"token_count"'];
const WEEK_MIN = 10080;
const num = (x) => (typeof x === "number" && Number.isFinite(x) ? x : 0);

// USD per 1M tokens: [input, cached input, output, cache write or null (priced as input)].
// OpenAI's API prices, standard tier, fetched 2026-11-25; reasoning is output. A model not
// listed has no price. Applied when printed, so editing this re-prices history.
const PRICES = {
  "gpt-6.2-sol": [2.00, 0.10, 10.00, 2.50],
  "gpt-6.1-sol": [2.00, 0.10, 10.00, 2.50],
  "gpt-6.2-astra": [8.00, 0.40, 40.00, 10.00],
  "gpt-6-astra": [10.00, 1.00, 50.00, 12.50],
  "gpt-6-luna": [0.10, 0.01, 0.50, 0.125],
  "gpt-5.6-sol": [4.00, 0.40, 20.00, 5.00],
  "gpt-5.6-terra": [2.00, 0.20, 12.00, 2.50],
  "gpt-5.6-luna": [0.20, 0.02, 1.20, 0.25],
  "gpt-5.5": [5.00, 0.50, 30.00, null],
  "gpt-5.4": [2.50, 0.25, 15.00, null],
  "gpt-5.4-mini": [0.75, 0.075, 4.50, null],
  "gpt-5.3-codex": [1.75, 0.175, 14.00, null],
  "gpt-5.2-codex": [1.75, 0.175, 14.00, null],
  "gpt-5.2": [1.75, 0.175, 14.00, null],
  "gpt-5.1-codex-mini": [0.25, 0.025, 2.00, null],
  "codex-auto-review": [0.20, 0.02, 1.20, 0.25], // no public price: assumed as gpt-5.6-luna
};
function price(model, t) {
  const p = Object.hasOwn(PRICES, model) ? PRICES[model] : null;
  return p ? (num(t.in) * p[0] + num(t.cr) * p[1] + num(t.out) * p[2] + num(t.cw) * (p[3] ?? p[0])) / 1e6 : null;
}

// One rate_limits object as limits (without `at`): the weekly window and a shorter one.
function fromRateLimits(rl) {
  const ws = [rl?.primary, rl?.secondary].filter((x) => typeof x?.used_percent === "number" && typeof x.resets_at === "number" && x.window_minutes > 0)
    .map((x) => ({ pct: x.used_percent, resets: x.resets_at * 1000, windowMs: x.window_minutes * 60_000 }));
  const w = ws.find((x) => x.windowMs === WEEK_MIN * 60_000);
  return { plan: rl?.plan_type ?? null, week: w ? { pct: w.pct, resets: w.resets, samples: [] } : null, short: ws.find((x) => x !== w) ?? null };
}

async function collect(io) {
  const { path, home } = io;
  const files = new Map();
  await io.scan([path.join(home, ".codex", "sessions"), path.join(home, ".codex", "archived_sessions")], NEEDLES, (file, line) => {
    let o;
    try { o = JSON.parse(line); } catch { return; }
    const p = o?.payload;
    if (!p || typeof p !== "object") return;
    let f = files.get(file);
    if (!f) files.set(file, (f = { file, meta: null, model: null, prevTotal: undefined, events: [], limits: [] }));
    if (o.type === "session_meta") { f.meta ??= p; return; }
    if (o.type === "turn_context") { if (typeof p.model === "string" && p.model) f.model = p.model; return; }
    if (o.type !== "event_msg" || p.type !== "token_count") return;
    const ts = Date.parse(o.timestamp);
    if (!Number.isFinite(ts)) return;
    if (p.rate_limits && typeof p.rate_limits === "object") f.limits.push({ ts, fp: JSON.stringify(p), rl: p.rate_limits });
    const last = p.info?.last_token_usage;
    if (!last || typeof last !== "object") return;
    const total = p.info.total_token_usage?.total_tokens;
    if (total !== undefined && total === f.prevTotal) return; // repeats the event before it
    if (total !== undefined) f.prevTotal = total;
    f.events.push({ ts, fp: JSON.stringify([p.info.total_token_usage ?? null, last]), model: f.model, u: last });
  });

  // A forked thread replays its parent's events: each counts once, at its earliest.
  const sorted = [...files.values()].sort((a, b) => (a.file < b.file ? -1 : 1));
  const first = new Map();
  for (const f of sorted) for (const e of [...f.events, ...f.limits]) if (!first.has(e.fp) || e.ts < first.get(e.fp).ts) first.set(e.fp, { ts: e.ts, f, e });
  const messages = [];
  let newest = null;
  const readings = [];
  for (const f of sorted) {
    const meta = f.meta ?? {};
    // A session is its thread and the sub-agent threads forked from it (one session_id).
    const sub = !!meta.source?.subagent || meta.thread_source === "subagent";
    const session = meta.session_id || meta.id || path.basename(f.file, ".jsonl");
    const project = typeof meta.cwd === "string" && meta.cwd ? meta.cwd : "/";
    for (const e of f.events) {
      if (first.get(e.fp).e !== e) continue;
      const input = num(e.u.input_tokens), cached = Math.min(input, num(e.u.cached_input_tokens));
      messages.push({ ts: e.ts, session, project, title: null, model: e.model || meta.model || "unknown", sub, n: 1, in: input - cached, out: num(e.u.output_tokens), cr: cached, cw: num(e.u.cache_write_input_tokens), cost: null });
    }
    for (const l of f.limits) {
      if (first.get(l.fp).e !== l) continue;
      if (!newest || l.ts > newest.ts) newest = l;
      const w = fromRateLimits(l.rl).week;
      if (w) readings.push([l.ts, w.pct, w.resets]);
    }
  }
  return { messages, limits: newest ? { ...fromRateLimits(newest.rl), at: newest.ts, readings } : null };
}

// The newest session file of the last two day folders, the last line of its tail with limits.
// The folder is the script's argument, never part of its text.
const READ = `cd "$1" 2>/dev/null || exit 0
set --
for d in $(ls -d [0-9]*/[0-9]*/[0-9]* 2>/dev/null | sort | tail -n 2); do
  for f in "$d"/*.jsonl; do [ -f "$f" ] && set -- "$@" "$f"; done
done
[ $# -gt 0 ] || exit 0
tail -c 524288 "$(ls -1t "$@" | head -n 1)" | grep '"rate_limits":{' | tail -n 1`;

// A rate_limits line as limits, or null.
function parseLine(line) {
  let o;
  try { o = JSON.parse(line); } catch { return null; }
  const rl = o?.payload?.rate_limits;
  if (!rl || typeof rl !== "object") return null;
  const at = Date.parse(o.timestamp);
  return { ...fromRateLimits(rl), at: Number.isFinite(at) ? at : null };
}

async function glance({ home, exec }) {
  try {
    const r = await exec("sh", ["-c", READ, "sh", `${home}/.codex/sessions`], { timeout: 5000 });
    return r.code === 0 && r.stdout.trim() ? parseLine(r.stdout.trim().split("\n").pop()) : null;
  } catch { return null; }
}

export default {
  id: "codex", label: "Codex", icon: "icons/codex.svg", glanceEvery: 5 * 60_000,
  matches: (a) => a.program?.key === "codex" || /codex/i.test(a.app ?? ""),
  collect, price, glance, parseLine,
};
