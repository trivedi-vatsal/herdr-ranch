// collect.mjs: token usage and limits on this machine, from every source (sources.js), as one
// JSON document on stdout. Node 18+, no dependencies; errors go to stderr with exit code 1.
//
//   node collect.mjs [--home <dir>] [--state <dir> | --no-state] [--no-rg] [--now <ms>] [--pretty]
//   node --input-type=module -e "$(bundle)" -- [flags]     (what the mod runs: sources.js bundle())
//
// The document (v4):
//   rows      per local day (and hour, for the last HOURLY_DAYS), agent, project, model, subagent:
//             replies n, tokens in (uncached input), out, cr (cache read), cw (cache write), cost
//             in USD or null; est: true when the cost is the source's price table
//   sessions  sessions a day, per agent and project
//   top       the TOP_MOST biggest sessions by tokens whose last reply is within TOP_DAYS
//   recent    per agent and project, what the last hour spent
//   limits    per agent: { at, plan, week: { pct, resets, samples, trail }, short, weeks }
//   older     daily activity from before any transcript (Claude Code's own counts)
//
// History in <state> (default <home>/.local/state/herdr-usage): settled days in history.json
// (the fuller row wins, so deleted transcripts still count), weekly readings in limits.json.

import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { spawn, spawnSync } from 'node:child_process';

const SOURCES = (globalThis.USAGE_SOURCES ?? (await import('./sources.js')).SOURCES).filter((s) => s.collect);

const V = 4;
const HOURLY_DAYS = 8;
const SETTLED_DAYS = 2;
const TOP_DAYS = 31, TOP_MOST = 60;
const RECENT_MS = 60 * 60000;
const TRAIL_WEEKS = 12;
const JITTER = 3 * 3600000; // readings whose resets are this close are of one window
const LOCK_WAIT = 15000, LOCK_STALE = 60000;

// ---------------------------------------------------------------- arguments

function parseArgs(argv) {
  const o = { home: os.homedir(), state: undefined, rg: true, now: Date.now(), pretty: false };
  for (let i = 0; i < argv.length; i++) {
    const [a, inline] = argv[i].startsWith('--') && argv[i].includes('=') ? [argv[i].slice(0, argv[i].indexOf('=')), argv[i].slice(argv[i].indexOf('=') + 1)] : [argv[i], null];
    const val = () => { if (inline !== null) return inline; if (i + 1 >= argv.length) throw new Error(`${a} needs a value`); return argv[++i]; };
    if (a === '--home') o.home = path.resolve(val());
    else if (a === '--state') o.state = path.resolve(val());
    else if (a === '--no-state') o.state = null;
    else if (a === '--no-rg') o.rg = false;
    else if (a === '--now') { o.now = Number(val()); if (!Number.isFinite(o.now)) throw new Error('--now needs a number of ms'); }
    else if (a === '--pretty') o.pretty = true;
    else throw new Error(`unknown flag ${argv[i]}`);
  }
  if (o.state === undefined) o.state = path.join(o.home, '.local', 'state', 'herdr-usage');
  return o;
}

// ---------------------------------------------------------------- time

const pad = (n) => (n < 10 ? '0' : '') + n;
const dayOf = (t) => `${t.getFullYear()}-${pad(t.getMonth() + 1)}-${pad(t.getDate())}`;
const local = (ms) => { const t = new Date(ms); return { d: dayOf(t), h: t.getHours() }; };
const dayShift = (d, k) => { const [y, m, dd] = d.split('-').map(Number); return dayOf(new Date(y, m - 1, dd + k, 12)); };

// ---------------------------------------------------------------- scanning

// Every regular *.jsonl under root, symlinks not followed (as ripgrep).
function walk(root, out) {
  let ents;
  try { ents = fs.readdirSync(root, { withFileTypes: true }); } catch { return out; }
  for (const e of ents) {
    const p = path.join(root, e.name);
    if (e.isDirectory()) walk(p, out);
    else if (e.isFile() && e.name.endsWith('.jsonl')) out.push(p);
  }
  return out;
}

// onLine(file, line) for every line of a *.jsonl under roots holding one of the needles, in file
// order within a file. ripgrep when there is one (several times faster), else plain Node.
function scanner(useRg) {
  return (roots, needles, onLine) => {
    roots = roots.filter((r) => { try { return fs.statSync(r).isDirectory(); } catch { return false; } });
    if (!roots.length) return Promise.resolve();
    if (useRg) return rgScan(roots, needles, onLine);
    const nd = needles.map((n) => Buffer.from(n));
    for (const f of roots.flatMap((r) => walk(r, [])).sort()) {
      let data;
      try { data = fs.readFileSync(f); } catch { continue; }
      for (let s = 0; s < data.length;) {
        let e = data.indexOf(10, s);
        if (e < 0) e = data.length;
        const line = data.subarray(s, e);
        if (nd.some((n) => line.includes(n))) onLine(f, line.toString('utf8'));
        s = e + 1;
      }
    }
    return Promise.resolve();
  };
}

function rgScan(roots, needles, onLine) {
  return new Promise((resolve, reject) => {
    const args = ['--no-config', '-uu', '-a', '-F', '-H', '--null', '-N', '--no-heading', '--color', 'never', '-g', '*.jsonl'];
    for (const n of needles) args.push('-e', n);
    const rg = spawn('rg', [...args, '--', ...roots], { stdio: ['ignore', 'pipe', 'pipe'] });
    let rest = Buffer.alloc(0), err = '';
    const line = (b) => { const z = b.indexOf(0); if (z > 0) onLine(b.toString('utf8', 0, z), b.toString('utf8', z + 1)); };
    rg.stdout.on('data', (chunk) => {
      let b = rest.length ? Buffer.concat([rest, chunk]) : chunk, nl;
      while ((nl = b.indexOf(10)) >= 0) { line(b.subarray(0, nl)); b = b.subarray(nl + 1); }
      rest = Buffer.from(b);
    });
    rg.stderr.on('data', (d) => { if (err.length < 4000) err += d; });
    rg.on('error', reject);
    rg.on('close', (code) => {
      if (rest.length) line(rest);
      // 1: nothing matched; 2: a file could not be read (the walk skips those too)
      if (code <= 2) resolve(); else reject(new Error(`rg exited with ${code}: ${err.trim()}`));
    });
  });
}

// ---------------------------------------------------------------- projects

// Worktrees count as their repo: Claude's (<repo>/.claude/worktrees/<name>) and Herdr's
// (<worktrees.directory>/<repo>/<branch>, the repo found by its folder's name when unique).
function projectMapper(paths, home) {
  let wt = path.join(home, '.herdr', 'worktrees');
  try {
    const d = JSON.parse(fs.readFileSync(path.join(home, '.config', 'herdr-app', 'settings.json'), 'utf8'))?.worktrees?.directory;
    if (typeof d === 'string' && d) wt = d === '~' ? home : d.startsWith('~/') ? path.join(home, d.slice(2)) : path.resolve(d);
  } catch {}
  const claude = (p) => { const m = p.match(/^(.+?)\/\.claude\/worktrees\/[^/]+(\/.*)?$/); return m ? m[1] + (m[2] || '') : p; };
  const byBase = new Map();
  for (const raw of paths) {
    const p = claude(raw);
    if (p === wt || p.startsWith(wt + '/')) continue;
    const b = path.posix.basename(p);
    byBase.set(b, (byBase.get(b) ?? new Set()).add(p));
  }
  return (raw) => {
    const p = claude(raw);
    if (!p.startsWith(wt + '/')) return p;
    const rest = p.slice(wt.length + 1).split('/');
    if (rest.length < 2 || !rest[0]) return p;
    const same = byBase.get(rest[0]), tail = rest.slice(2).join('/');
    return (same?.size === 1 ? [...same][0] : `${wt}/${rest[0]}`) + (tail ? '/' + tail : '');
  };
}

// ---------------------------------------------------------------- rows

const SEP = '\u0001';
const rowKey = (r) => [r.d, r.h, r.agent, r.project, r.model, r.sub].join(SEP);
const sessKey = (r) => [r.d, r.agent, r.project].join(SEP);
const round6 = (x) => Math.round(x * 1e6) / 1e6;
const tokOf = (m) => m.in + m.out + m.cr + m.cw;

// Every source's messages as rows, sessions, the biggest sessions and the last hour.
function aggregate(results, home, now) {
  const today = local(now).d;
  const hourlyFrom = dayShift(today, -(HOURLY_DAYS - 1));
  const map = projectMapper(results.flatMap(({ out }) => out.messages.map((m) => m.project)), home);
  const rows = new Map(), sessions = new Map(), tops = new Map(), recent = new Map();
  for (const { src, out } of results) {
    for (const m of out.messages) {
      const agent = src.id, project = map(m.project), n = m.n ?? 1, tok = tokOf(m);
      // A priced source's cost is worked out when printed (finish()), never kept.
      const cost = src.price ? null : m.cost;
      const { d, h } = local(m.ts);
      const r = { d, h: d >= hourlyFrom ? h : null, agent, project, model: m.model, sub: !!m.sub };
      const k = rowKey(r);
      const row = rows.get(k) ?? rows.set(k, { ...r, n: 0, in: 0, out: 0, cr: 0, cw: 0, cost: null }).get(k);
      row.n += n; row.in += m.in; row.out += m.out; row.cr += m.cr; row.cw += m.cw;
      if (cost != null) row.cost = (row.cost ?? 0) + cost;
      if (n > 0) {
        const sk = sessKey(r);
        (sessions.get(sk) ?? sessions.set(sk, { d, agent, project, ids: new Set() }).get(sk)).ids.add(m.session);
      }
      const spent = m.cost ?? src.price?.(m.model, m) ?? null;
      const tk = `${agent}${SEP}${m.session}`;
      let t = tops.get(tk);
      if (!t) tops.set(tk, (t = { agent, session: m.session, project, title: m.title ?? null, first: Infinity, last: -Infinity, n: 0, tok: 0, subTok: 0, cost: null, models: new Map() }));
      if (!m.sub) t.project = project;
      t.title ??= m.title ?? null;
      t.tok += tok; if (m.sub) t.subTok += tok;
      if (spent != null) t.cost = (t.cost ?? 0) + spent;
      t.models.set(m.model, (t.models.get(m.model) ?? 0) + tok);
      if (n > 0) { t.n += n; t.first = Math.min(t.first, m.ts); t.last = Math.max(t.last, m.ts); }
      if (m.ts > now - RECENT_MS && m.ts <= now + 15 * 60000) {
        const rk = `${agent}${SEP}${project}`;
        const x = recent.get(rk) ?? recent.set(rk, { agent, project, n60: 0, tok60: 0, cost60: 0, est: !!src.price, last: 0 }).get(rk);
        x.n60 += n; x.tok60 += tok; x.cost60 += spent ?? 0;
        if (n > 0) x.last = Math.max(x.last, m.ts);
      }
    }
  }
  const top = [...tops.values()].filter((t) => t.n > 0 && t.last >= now - TOP_DAYS * 86400000)
    .map(({ models, subTok, ...t }) => ({
      ...t, cost: t.cost === null ? null : round6(t.cost), est: !!SOURCES.find((s) => s.id === t.agent)?.price,
      model: [...models].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1))[0][0], sub: t.tok > 0 ? Math.round(subTok / t.tok * 1e4) / 1e4 : 0,
    }))
    .sort((a, b) => b.tok - a.tok || (a.session < b.session ? -1 : 1)).slice(0, TOP_MOST);
  return {
    today, hourlyFrom, top,
    rows: [...rows.values()].map((r) => ({ ...r, cost: r.cost === null ? null : round6(r.cost) })),
    sessions: [...sessions.values()].map(({ ids, ...s }) => ({ ...s, n: ids.size })),
    recent: [...recent.values()].filter((x) => x.n60 > 0).map((x) => ({ ...x, cost60: round6(x.cost60) }))
      .sort((a, b) => b.tok60 - a.tok60 || b.n60 - a.n60 || (a.project < b.project ? -1 : 1)),
  };
}

// ---------------------------------------------------------------- limits

// Readings [ms, pct] as a trail: oldest first, only a rise, at most one point an hour (a rise in
// the hour of the last point moves it).
function risesHourly(points) {
  const out = [];
  for (const [ts, pct] of [...points].sort((a, b) => a[0] - b[0])) {
    const last = out[out.length - 1];
    if (last && pct <= last[1]) continue;
    if (last && Math.floor(ts / 3600000) === Math.floor(last[0] / 3600000)) { last[0] = ts; last[1] = pct; continue; }
    out.push([ts, pct]);
  }
  return out;
}

// A source's weekly readings joined to its kept weeks { resets: trail } (changed in place);
// → the limits to print: the week's trail and pct, the earlier weeks' peaks, newest first.
function weekly(limits, kept) {
  for (const [ts, pct, resets] of limits.readings ?? []) {
    if (!Number.isFinite(ts) || !Number.isFinite(pct) || !Number.isFinite(resets)) continue;
    const k = Object.keys(kept).find((x) => Math.abs(Number(x) - resets) <= JITTER) ?? String(resets);
    kept[k] = risesHourly([...(kept[k] ?? []), [ts, pct]]);
  }
  for (const k of Object.keys(kept).sort((a, b) => a - b).slice(0, -TRAIL_WEEKS)) delete kept[k];
  const { readings, ...out } = limits;
  const cur = out.week ? Object.keys(kept).find((x) => Math.abs(Number(x) - out.week.resets) <= JITTER) ?? null : null;
  if (cur !== null) out.week = { ...out.week, trail: kept[cur], pct: Math.max(out.week.pct, ...kept[cur].map((x) => x[1])) };
  out.weeks = Object.keys(kept).filter((k) => k !== cur).sort((a, b) => b - a)
    .map((k) => ({ resets: Number(k), peak: Math.max(0, ...kept[k].map((x) => x[1])) }));
  return out;
}

// ---------------------------------------------------------------- history

function withLock(dir, fn) {
  const lock = path.join(dir, '.lock');
  const start = Date.now();
  for (;;) {
    try { fs.mkdirSync(lock); break; } catch (e) {
      if (e.code !== 'EEXIST') throw e;
      try { if (Date.now() - fs.statSync(lock).mtimeMs > LOCK_STALE) { fs.rmSync(lock, { recursive: true, force: true }); continue; } } catch {}
      if (Date.now() - start > LOCK_WAIT) throw new Error(`the state folder stays locked: ${lock}`);
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 20 + Math.random() * 40);
    }
  }
  try { return fn(); } finally { fs.rmSync(lock, { recursive: true, force: true }); }
}

function writeAtomic(file, value) {
  const tmp = `${file}.${process.pid}.${Math.random().toString(36).slice(2)}.tmp`;
  try { fs.writeFileSync(tmp, JSON.stringify(value)); fs.renameSync(tmp, file); } catch (e) { fs.rmSync(tmp, { force: true }); throw e; }
}

// A state file, or `empty` when there is none; an unreadable one is kept aside, never overwritten.
function readState(file, ok, empty) {
  let v;
  try { v = JSON.parse(fs.readFileSync(file, 'utf8')); } catch (e) { if (e.code === 'ENOENT') return empty; }
  if (v && ok(v)) return v;
  const aside = `${file}.corrupt-${Date.now()}`;
  try { fs.renameSync(file, aside); } catch {}
  process.stderr.write(`collect: ${file} could not be read; kept as ${aside}\n`);
  return empty;
}

const bigger = (a, b) => a.n > b.n || (a.n === b.n && tokOf(a) > tokOf(b));

// Settled days into history.json; → the rows and sessions to print (older days from history),
// and every source's limits with its kept weeks from limits.json.
function history(dir, res, limits) {
  const settled = dayShift(res.today, -SETTLED_DAYS);
  const daily = new Map();
  for (const r of res.rows) {
    if (r.d > settled) continue;
    const k = rowKey({ ...r, h: null });
    const d = daily.get(k) ?? daily.set(k, { ...r, h: null, n: 0, in: 0, out: 0, cr: 0, cw: 0, cost: null }).get(k);
    d.n += r.n; d.in += r.in; d.out += r.out; d.cr += r.cr; d.cw += r.cw;
    if (r.cost !== null) d.cost = round6((d.cost ?? 0) + r.cost);
  }
  fs.mkdirSync(dir, { recursive: true });
  return withLock(dir, () => {
    const hfile = path.join(dir, 'history.json');
    const h = readState(hfile, (v) => v.v === 1, null);
    const hr = new Map((h?.rows ?? []).map((r) => [rowKey({ ...r, h: null }), r]));
    const hs = new Map((h?.sessions ?? []).map((s) => [sessKey(s), s]));
    let changed = !h;
    for (const [k, r] of daily) if (!hr.has(k) || bigger(r, hr.get(k))) { hr.set(k, r); changed = true; }
    for (const s of res.sessions) if (s.d <= settled && !(hs.get(sessKey(s))?.n >= s.n)) { hs.set(sessKey(s), s); changed = true; }
    if (changed) writeAtomic(hfile, { v: 1, rows: [...hr.values()], sessions: [...hs.values()] });

    // Each source's weeks under "<id>Weeks" ({ resets: trail }).
    const lfile = path.join(dir, 'limits.json');
    const l = readState(lfile, (v) => v.v === 1, { v: 1 });
    const before = JSON.stringify(l);
    const out = {};
    for (const [id, lim] of Object.entries(limits)) out[id] = lim && weekly(lim, (l[`${id}Weeks`] ??= {}));
    if (JSON.stringify(l) !== before || !fs.existsSync(lfile)) writeAtomic(lfile, l);
    return {
      limits: out,
      rows: [...res.rows.filter((r) => r.d >= res.hourlyFrom), ...[...hr.values()].filter((r) => r.d < res.hourlyFrom)],
      sessions: [...res.sessions.filter((s) => s.d >= res.hourlyFrom), ...[...hs.values()].filter((s) => s.d < res.hourlyFrom)],
    };
  });
}

// ---------------------------------------------------------------- main

async function main(argv) {
  const opt = parseArgs(argv);
  const useRg = opt.rg && (() => { try { return spawnSync('rg', ['--version'], { stdio: 'ignore' }).status === 0; } catch { return false; } })();
  const io = { home: opt.home, now: opt.now, fs, path, scan: scanner(useRg) };
  const results = await Promise.all(SOURCES.map(async (src) => {
    try { return { src, out: { messages: [], limits: null, older: [], ...(await src.collect(io)) } }; }
    catch (e) { process.stderr.write(`collect: ${src.id}: ${e?.message ?? e}\n`); return { src, out: { messages: [], limits: null, older: [] } }; }
  }));
  const res = aggregate(results, opt.home, opt.now);
  const limits = Object.fromEntries(results.map(({ src, out }) => [src.id, out.limits]));
  let doc = { rows: res.rows, sessions: res.sessions, limits: Object.fromEntries(Object.entries(limits).map(([id, l]) => [id, l && weekly(l, {})])) };
  if (opt.state) {
    try { doc = history(opt.state, res, limits); } catch (e) { process.stderr.write(`collect: history not kept: ${e.message}\n`); }
  }
  // Prices when printed, history's rows too.
  const rows = doc.rows.map((r) => {
    const src = SOURCES.find((s) => s.id === r.agent);
    if (!src?.price) return r;
    const c = src.price(r.model, r);
    return { ...r, cost: c === null ? null : round6(c), est: true };
  });
  const cmp = (a, b) => { for (const k of ['d', 'h', 'agent', 'project', 'model', 'sub']) if (a[k] !== b[k]) return (a[k] ?? -1) < (b[k] ?? -1) ? -1 : 1; return 0; };
  // Daily activity from before each source's first row.
  const first = {};
  for (const r of rows) if (!(first[r.agent] <= r.d)) first[r.agent] = r.d;
  const older = results.flatMap(({ src, out }) => (out.older ?? []).filter((x) => typeof x?.date === 'string' && !(x.date >= first[src.id])));
  const out = {
    v: V, at: opt.now, tz: Intl.DateTimeFormat().resolvedOptions().timeZone || null, via: useRg ? 'rg' : 'node',
    limits: doc.limits, rows: rows.sort(cmp), sessions: doc.sessions.sort(cmp), top: res.top, recent: res.recent, older,
  };
  process.stdout.write(JSON.stringify(out, null, opt.pretty ? 1 : 0) + '\n');
}

main(process.argv.slice(/\[eval\d*\]$/.test(import.meta.url) ? 1 : 2)).catch((e) => {
  process.stderr.write(`collect: ${e?.stack ?? e}\n`);
  process.exit(1);
});
