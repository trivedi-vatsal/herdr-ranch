// Claude Code: transcripts and cost records in ~/.claude/projects, limits from the statusline's
// cache. A source file has no imports and one default export (sources.js, docs/usage.md).

const NEEDLES = ['"usage":{', '"type":"cost-state"', '"type":"ai-title"'];
const CACHE = ".claude/statusline/.usage-cache.json";
const HEAD_MOST = 1 << 20; // bytes read from a transcript's start for its first cwd
const FIVE_HOURS = 5 * 3_600_000;
const num = (x) => (typeof x === "number" && Number.isFinite(x) ? x : 0);
const ms = (x) => { const t = typeof x === "number" ? x : Date.parse(x); return x == null || !Number.isFinite(t) ? null : t; };
// How Claude Code's own cost splits over the messages of a model (cache writes by their TTL).
const weight = (m) => m.in + 5 * m.out + 0.1 * m.cr + 1.25 * (m.cw - m.cw1h) + 2 * m.cw1h;

// The statusline's cache as limits (without `at`). Every session's statusline writes it with its
// own last reply's reading, so an idle one puts an older, lower one back: inside one window take
// the highest seen (the reading, the week's peak, its samples).
function parseCache(text) {
  let c;
  try { c = JSON.parse(text); } catch { return null; }
  if (!c || typeof c !== "object" || typeof c.sevenDay !== "number") return null;
  const resets = ms(c.sevenDayResets);
  const w = c.week && typeof c.week === "object" && ms(c.week.resets) === resets ? c.week : null;
  const samples = Array.isArray(w?.samples) ? w.samples.filter((s) => Array.isArray(s) && Number.isFinite(s[0]) && Number.isFinite(s[1])) : [];
  const pct = Math.max(c.sevenDay, typeof w?.peak === "number" ? w.peak : 0, ...samples.map((s) => s[1]));
  const short = typeof c.fiveHour === "number" && ms(c.fiveHourResets) ? { pct: c.fiveHour, resets: ms(c.fiveHourResets), windowMs: FIVE_HOURS } : null;
  return { plan: null, week: { pct, resets, samples }, short };
}

function withAt(limits, at) {
  if (!limits) return null;
  const { week } = limits;
  return { ...limits, at, readings: [...week.samples, ...(at ? [[at, week.pct]] : [])].map(([t, p]) => [t, p, week.resets]) };
}

// The first top-level cwd in a transcript, from at most its first HEAD_MOST bytes.
function firstCwd(fs, file) {
  const cwdOf = (line) => { try { const o = JSON.parse(line); return typeof o?.cwd === "string" && o.cwd ? o.cwd : null; } catch { return null; } };
  let fd;
  try { fd = fs.openSync(file, "r"); } catch { return null; }
  try {
    const chunk = Buffer.alloc(65536);
    let pending = Buffer.alloc(0), read = 0, n;
    while (read < HEAD_MOST && (n = fs.readSync(fd, chunk, 0, chunk.length, read)) > 0) {
      read += n;
      pending = Buffer.concat([pending, chunk.subarray(0, n)]);
      for (let nl; (nl = pending.indexOf(10)) >= 0; pending = pending.subarray(nl + 1)) {
        const c = cwdOf(pending.toString("utf8", 0, nl));
        if (c) return c;
      }
    }
    return cwdOf(pending.toString("utf8"));
  } catch { return null; } finally { fs.closeSync(fd); }
}

async function collect(io) {
  const { fs, path, home } = io;
  const root = path.join(home, ".claude", "projects");
  // Per file: its messages by id, cost-state records, title. A session is <projdir>/<id>.jsonl
  // and its subagents' <projdir>/<id>/subagents/*.jsonl.
  const files = new Map();
  await io.scan([root], NEEDLES, (file, line) => {
    let o;
    try { o = JSON.parse(line); } catch { return; }
    let f = files.get(file);
    if (!f) {
      const rel = path.relative(root, file).split(path.sep);
      f = { file, projdir: path.join(root, rel[0]), session: rel.length >= 3 ? rel[1] : path.basename(file, ".jsonl"), sub: rel.length >= 3, msgs: new Map(), costs: [], cwd: null, title: null, maxTs: -Infinity };
      files.set(file, f);
    }
    if (o?.type === "ai-title" && typeof o.aiTitle === "string" && o.aiTitle) f.title = o.aiTitle;
    else if (o?.type === "cost-state" && typeof o.totalCostUSD === "number" && o.modelUsage && typeof o.modelUsage === "object") f.costs.push(o);
    else if (o?.type === "assistant" && o.message?.usage && typeof o.message.usage === "object") {
      const m = o.message, u = m.usage;
      const model = typeof m.model === "string" ? m.model : "unknown";
      const ts = Date.parse(o.timestamp);
      const id = m.id || o.requestId || o.uuid;
      if (model === "<synthetic>" || !Number.isFinite(ts) || !id) return;
      const cw = num(u.cache_creation_input_tokens);
      if (f.cwd === null && typeof o.cwd === "string" && o.cwd) f.cwd = o.cwd;
      if (ts > f.maxTs) f.maxTs = ts;
      // Streaming writes a message more than once: the last line is the whole one.
      f.msgs.set(id, { id, ts, model, sub: f.sub || o.isSidechain === true, in: num(u.input_tokens), out: num(u.output_tokens), cr: num(u.cache_read_input_tokens), cw, cw1h: Math.min(cw, num(u.cache_creation?.ephemeral_1h_input_tokens)) });
    }
  });

  // A resumed session copies its parent's messages into a new file: each message belongs to the
  // file that ends first.
  const owner = new Map();
  for (const f of [...files.values()].sort((a, b) => a.maxTs - b.maxTs || (a.file < b.file ? -1 : 1))) {
    for (const id of f.msgs.keys()) if (!owner.has(id)) owner.set(id, f);
  }
  const sessions = new Map();
  for (const f of [...files.values()].sort((a, b) => (a.file < b.file ? -1 : 1))) {
    const key = `${f.projdir}\n${f.session}`;
    let s = sessions.get(key);
    if (!s) sessions.set(key, (s = { key, projdir: f.projdir, id: f.session, files: [], cs: null, msgs: [] }));
    s.files.push(f);
    for (const c of f.costs) if (!s.cs || c.totalCostUSD > s.cs.totalCostUSD) s.cs = c;
    for (const m of f.msgs.values()) if (owner.get(m.id) === f) s.msgs.push(m);
  }

  // A resumed session's cost-state goes on from its parent's (same startTime): what it spent
  // itself is its total less the one before it in that chain.
  const chains = new Map();
  for (const s of sessions.values()) {
    if (!s.cs) continue;
    s.own = s.cs.modelUsage;
    if (typeof s.cs.startTime !== "number") continue;
    const k = `${s.projdir}\n${s.cs.startTime}`;
    chains.set(k, [...(chains.get(k) ?? []), s]);
  }
  for (const chain of chains.values()) {
    chain.sort((a, b) => a.cs.totalCostUSD - b.cs.totalCostUSD || (a.key < b.key ? -1 : 1));
    for (let i = chain.length - 1; i > 0; i--) {
      const own = {};
      for (const [model, mu] of Object.entries(chain[i].cs.modelUsage)) {
        const pu = chain[i - 1].cs.modelUsage[model] ?? {};
        const d = {};
        for (const k of ["inputTokens", "outputTokens", "cacheReadInputTokens", "cacheCreationInputTokens", "costUSD"]) d[k] = Math.max(0, num(mu[k]) - num(pu[k]));
        if (d.costUSD > 0 || d.outputTokens > 0) own[model] = d;
      }
      chain[i].own = own;
    }
  }

  // Each model's cost per weight over the sessions that recorded one: the price of the rest.
  const rate = new Map();
  for (const s of sessions.values()) {
    s.groups = new Map();
    for (const m of s.msgs) { const g = s.groups.get(m.model) ?? { w: 0, n: 0 }; g.w += weight(m); g.n++; s.groups.set(m.model, g); }
    for (const [model, mu] of Object.entries(s.own ?? {})) {
      const g = s.groups.get(model);
      if (!g || !(g.w > 0) || typeof mu.costUSD !== "number") continue;
      const r = rate.get(model) ?? [0, 0];
      rate.set(model, [r[0] + mu.costUSD, r[1] + g.w]);
    }
  }

  const messages = [];
  for (const s of sessions.values()) {
    const main = s.files.find((f) => !f.sub);
    const mainFile = main?.file ?? path.join(s.projdir, `${s.id}.jsonl`);
    // Lossy last resort: Claude Code writes '/', '.' and '_' as '-' in the folder's name.
    const project = firstCwd(fs, mainFile) ?? s.files.map((f) => firstCwd(fs, f.file) ?? f.cwd).find(Boolean) ?? (path.basename(s.projdir).replace(/-/g, "/") || "/");
    const title = s.files.map((f) => f.title).find(Boolean) ?? null;
    const base = { session: s.key, project, title };
    for (const m of s.msgs) {
      const g = s.groups.get(m.model), mu = s.own?.[m.model], r = rate.get(m.model);
      const cost = typeof mu?.costUSD === "number" ? (g.w > 0 ? mu.costUSD * weight(m) / g.w : mu.costUSD / g.n) : r?.[1] > 0 ? weight(m) * r[0] / r[1] : null;
      messages.push({ ...base, ts: m.ts, model: m.model, sub: m.sub, n: 1, in: m.in, out: m.out, cr: m.cr, cw: m.cw, cost });
    }
    // Cost recorded for a model with no message (title and summary calls): a reply-less message,
    // so the session's total matches Claude Code's own.
    const last = s.msgs.length ? Math.max(...s.msgs.map((m) => m.ts)) : Number(s.cs?.startTime);
    if (!Number.isFinite(last)) continue;
    for (const [model, mu] of Object.entries(s.own ?? {})) {
      if (s.groups.has(model) || typeof mu.costUSD !== "number" || model === "<synthetic>") continue;
      messages.push({ ...base, ts: last, model, sub: false, n: 0, in: num(mu.inputTokens), out: num(mu.outputTokens), cr: num(mu.cacheReadInputTokens), cw: num(mu.cacheCreationInputTokens), cost: mu.costUSD });
    }
  }

  let limits = null;
  try {
    const p = path.join(home, CACHE);
    limits = withAt(parseCache(fs.readFileSync(p, "utf8")), Math.round(fs.statSync(p).mtimeMs));
  } catch {}
  let older = [];
  try { older = JSON.parse(fs.readFileSync(path.join(home, ".claude", "stats-cache.json"), "utf8")).dailyActivity ?? []; } catch {}
  return { messages, limits, older };
}

// The cache file and its time (stat has whole seconds).
async function glance({ home, readTextFile, exec, platform }) {
  const p = `${home}/${CACHE}`;
  const limits = parseCache(await readTextFile(p).catch(() => null));
  if (!limits) return null;
  let at = null;
  try {
    const r = await exec("stat", platform === "linux" ? ["-c", "%Y", p] : ["-f", "%m", p], { timeout: 5000 });
    if (r.code === 0 && Number.isFinite(Number(r.stdout.trim()))) at = Number(r.stdout.trim()) * 1000;
  } catch {}
  return withAt(limits, at);
}

export default {
  id: "claude", label: "Claude", icon: "icons/claude.svg",
  matches: (a) => a.program?.key === "claude" || /claude/i.test(a.app ?? ""),
  collect, glance, parseCache,
};
