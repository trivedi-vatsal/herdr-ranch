// node --test collect.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { bundle } from './sources.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const SCRIPT = path.join(HERE, 'collect.mjs');
const NOW = Date.parse('2026-11-24T12:00:00Z'); // 13:00 in Rome: today is 2026-11-24
const TZ = 'Europe/Rome';
const HAS_RG = spawnSync('rg', ['--version']).status === 0;
// What the mod runs: the collector and every source as one `node -e` script.
const BUNDLE = bundle(['claude', 'codex'].map((id) => fs.readFileSync(path.join(HERE, 'sources', `${id}.js`), 'utf8')), fs.readFileSync(SCRIPT, 'utf8'));

// ------------------------------------------------------------------ fixture

const jl = (...objs) => objs.map((o) => (typeof o === 'string' ? o : JSON.stringify(o))).join('\n') + '\n';
function put(file, text) { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, text); }

function usage(u) {
  return {
    input_tokens: u.in ?? 0, output_tokens: u.out ?? 0, cache_read_input_tokens: u.cr ?? 0,
    cache_creation_input_tokens: u.cw ?? 0,
    ...(u.cw1h !== undefined ? { cache_creation: { ephemeral_5m_input_tokens: (u.cw ?? 0) - u.cw1h, ephemeral_1h_input_tokens: u.cw1h } } : {}),
  };
}
function asst(session, id, ts, model, u, extra = {}) {
  return { type: 'assistant', timestamp: ts, cwd: extra.cwd ?? '/somewhere', sessionId: session, isSidechain: !!extra.side, requestId: 'req_' + id,
    message: { id, model, usage: usage(u), content: [{ type: 'text', text: 'hi "usage":{ inside text' }] } };
}
function costState(session, total, startTime, models) {
  return { type: 'cost-state', sessionId: session, totalCostUSD: total, startTime, modelUsage: models };
}
const mu = (cost, t = {}) => ({ inputTokens: t.in ?? 0, outputTokens: t.out ?? 0, cacheReadInputTokens: 0, cacheCreationInputTokens: 0, costUSD: cost });

// usage of each message, for the expected weights
const M = {
  m1: { in: 100, out: 20, cr: 1000, cw: 200, cw1h: 150 },
  m2: { in: 10, out: 5 },
  m3: { out: 100 },
  m4: { in: 1, out: 2 },
  m5: { out: 10 },
  m6: { in: 1, out: 1 },
  m7: { in: 50, out: 50 },
  m8: { in: 20, out: 20, cw: 100 }, // no split: counts as 5m
  m9: { in: 5, out: 5 },
  m10: { in: 3, out: 3 },
  m12: { in: 2, out: 2 },
  m13: { in: 1, out: 6 },
};
const weight = (u) => {
  const cw = u.cw ?? 0;
  const cw1h = u.cw1h ?? 0;
  return (u.in ?? 0) + 5 * (u.out ?? 0) + 0.1 * (u.cr ?? 0) + 1.25 * (cw - cw1h) + 2 * cw1h;
};

const STATUS = (pct) => JSON.stringify({
  fiveHour: null, fiveHourResets: null, sevenDay: pct, sevenDayResets: '2026-11-29T05:00:00.000Z',
  week: { resets: '2026-11-29T05:00:00.000Z', peak: pct, samples: [[1795500000000, 55], [1795510000000, pct]] },
});

function tokenCount(ts, total, last, rl) {
  return { timestamp: ts, type: 'event_msg', payload: { type: 'token_count', info: total === null ? null : {
    total_token_usage: { input_tokens: 0, output_tokens: 0, total_tokens: total }, last_token_usage: last }, rate_limits: rl ?? null } };
}
const RL = (pct, extra = {}) => ({ primary: { used_percent: pct, window_minutes: 10080, resets_at: 1795969395 }, secondary: null, plan_type: 'prolite', ...extra });

function makeHome() {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'usage-home-'));
  const P = path.join(home, '.claude', 'projects');
  const S1 = 'aaaaaaaa-0000-0000-0000-000000000001';
  put(path.join(P, '-fixtures-u-proj', `${S1}.jsonl`), jl(
    { type: 'mode', cwd: null, sessionId: S1 },
    { type: 'user', cwd: '/fixtures/u/proj', sessionId: S1, timestamp: '2026-11-24T08:59:00Z', message: { role: 'user', content: 'go' } },
    asst(S1, 'm1', '2026-11-24T09:00:00Z', 'claude-opus-5-5', { ...M.m1, out: 10 }, { cwd: '/fixtures/u/proj/sub' }), // streaming: first part
    asst(S1, 'm1', '2026-11-24T09:00:01Z', 'claude-opus-5-5', M.m1, { cwd: '/fixtures/u/proj/sub' }),
    asst(S1, 'm2', '2026-11-23T23:30:00Z', 'claude-opus-5-5', M.m2), // 00:30 in Rome: day 2026-11-24, hour 0
    asst(S1, 'syn', '2026-11-24T09:01:00Z', '<synthetic>', {}),
    '{"type":"assistant","message":{"usage":{"input_tokens": 3', // cut short: unparseable
    costState(S1, 0.5, 1000, { 'claude-opus-5-5': mu(0.5) }),
    costState(S1, 1.25, 1000, { 'claude-opus-5-5': mu(1.0), 'claude-haiku-5-5': mu(0.25, { in: 7, out: 3 }) }),
    { type: 'ai-title', aiTitle: 'First title', sessionId: S1 },
    { type: 'ai-title', aiTitle: 'Fix the login', sessionId: S1 },
  ));
  put(path.join(P, '-fixtures-u-proj', S1, 'subagents', 'agent-a1.jsonl'), jl(
    asst(S1, 'm3', '2026-11-24T10:00:00Z', 'claude-opus-5-5', M.m3, { side: true, cwd: '/fixtures/u/proj' }),
    asst(S1, 'm4', '2026-11-24T10:05:00Z', 'claude-sonnet-5-5', M.m4, { side: true, cwd: '/fixtures/u/proj' }),
  ));
  // A worktree session that resumed S1 (carries a copy of m2) and goes on.
  const S2 = 'aaaaaaaa-0000-0000-0000-000000000002';
  put(path.join(P, '-fixtures-u-proj--claude-worktrees-feat', `${S2}.jsonl`), jl(
    { type: 'user', cwd: '/fixtures/u/proj/.claude/worktrees/feat', sessionId: S2, timestamp: '2026-11-24T10:59:00Z' },
    asst(S2, 'm2', '2026-11-23T23:30:00Z', 'claude-opus-5-5', M.m2),
    asst(S2, 'm5', '2026-11-24T11:00:00Z', 'claude-opus-5-5', M.m5),
  ));
  // An old day, deleted later in the history test.
  const S3 = 'aaaaaaaa-0000-0000-0000-000000000003';
  put(path.join(P, '-fixtures-u-old', `${S3}.jsonl`), jl(
    { type: 'user', cwd: '/fixtures/u/old', sessionId: S3, timestamp: '2026-11-10T11:59:00Z' },
    asst(S3, 'm6', '2026-11-10T12:00:00Z', 'claude-opus-5-5', M.m6),
    costState(S3, 0.01, 2000, { 'claude-opus-5-5': mu(0.01) }),
  ));
  // A resume chain: S5 goes on from S4, and its cost-state counts S4's too.
  const S4 = 'aaaaaaaa-0000-0000-0000-000000000004';
  const S5 = 'aaaaaaaa-0000-0000-0000-000000000005';
  put(path.join(P, '-fixtures-u-chain', `${S4}.jsonl`), jl(
    { type: 'user', cwd: '/fixtures/u/chain', sessionId: S4, timestamp: '2026-11-21T07:59:00Z' },
    asst(S4, 'm7', '2026-11-21T08:00:00Z', 'claude-opus-5-5', M.m7),
    costState(S4, 1.0, 3000, { 'claude-opus-5-5': mu(1.0) }),
  ));
  put(path.join(P, '-fixtures-u-chain', `${S5}.jsonl`), jl(
    { type: 'user', cwd: '/fixtures/u/chain', sessionId: S5, timestamp: '2026-11-21T08:59:00Z' },
    asst(S5, 'm7', '2026-11-21T08:00:00Z', 'claude-opus-5-5', M.m7),
    asst(S5, 'm8', '2026-11-21T09:00:00Z', 'claude-opus-5-5', M.m8),
    costState(S5, 1.5, 3000, { 'claude-opus-5-5': mu(1.5) }),
  ));
  // A Herdr worktree of proj.
  const S6 = 'aaaaaaaa-0000-0000-0000-000000000006';
  put(path.join(P, '-x-herdr-worktrees-proj-feat-x', `${S6}.jsonl`), jl(
    { type: 'user', cwd: path.join(home, '.herdr', 'worktrees', 'proj', 'feat-x'), sessionId: S6, timestamp: '2026-11-20T07:59:00Z' },
    asst(S6, 'm9', '2026-11-20T08:00:00Z', 'claude-opus-5-5', M.m9),
  ));

  // Codex
  const C = path.join(home, '.codex', 'sessions', '2026', '11');
  const e1 = { input_tokens: 100, cached_input_tokens: 40, output_tokens: 10, reasoning_output_tokens: 2, total_tokens: 110 };
  const e2 = { input_tokens: 110, cached_input_tokens: 100, cache_write_input_tokens: 3, output_tokens: 10, total_tokens: 120 };
  const e3 = { input_tokens: 60, cached_input_tokens: 0, output_tokens: 10, total_tokens: 70 };
  put(path.join(C, '20', 'rollout-2026-11-20T10-00-00-A.jsonl'), jl(
    { timestamp: '2026-11-20T09:00:00Z', type: 'session_meta', payload: { id: 'A', session_id: 'A', cwd: '/fixtures/u/proj', source: 'cli', base_instructions: { text: 'x' } } },
    { timestamp: '2026-11-20T09:00:00Z', type: 'turn_context', payload: { cwd: '/fixtures/u/proj', model: 'gpt-x' } },
    tokenCount('2026-11-20T09:00:30Z', null, null, RL(4)),
    tokenCount('2026-11-20T09:01:00Z', 110, e1, RL(5)),
    tokenCount('2026-11-20T09:02:00Z', 110, e1, RL(6)), // same total: a repeat, but its limits count
    tokenCount('2026-11-20T09:03:00Z', 230, e2, RL(6)),
    '{"timestamp":"2026-11-20T09:04:00Z","type":"event_msg","payload":{"type":"token_count","info":', // cut short
  ));
  // A forked sub-agent thread: replays A's events at fork time, then its own.
  put(path.join(C, '21', 'rollout-2026-11-21T11-00-00-B.jsonl'), jl(
    { timestamp: '2026-11-21T10:00:00Z', type: 'session_meta', payload: { id: 'B', session_id: 'A', forked_from_id: 'A', cwd: '/fixtures/u/proj', source: { subagent: { thread_spawn: { parent_thread_id: 'A' } } }, thread_source: 'subagent' } },
    { timestamp: '2026-11-21T10:00:00Z', type: 'turn_context', payload: { cwd: '/fixtures/u/proj', model: 'gpt-x' } },
    { ...tokenCount('2026-11-21T10:00:00Z', 110, e1, RL(5)), timestamp: '2026-11-21T10:00:00Z' },
    { ...tokenCount('2026-11-21T10:00:00Z', 230, e2, RL(6)), timestamp: '2026-11-21T10:00:00Z' },
    { timestamp: '2026-11-21T10:01:00Z', type: 'turn_context', payload: { cwd: '/fixtures/u/proj', model: 'gpt-y' } },
    tokenCount('2026-11-21T10:05:00Z', 300, e3, RL(9, { plan_type: 'pro', secondary: { used_percent: 20, window_minutes: 300, resets_at: 1795600000 } })),
  ));

  // Limits and stats
  const cache = path.join(home, '.claude', 'statusline', '.usage-cache.json');
  put(cache, STATUS(58));
  fs.utimesSync(cache, new Date(1795520000000), new Date(1795520000000));
  put(path.join(home, '.claude', 'stats-cache.json'), JSON.stringify({
    dailyActivity: [{ date: '2026-11-01', messageCount: 5, sessionCount: 1, toolCallCount: 2 }, { date: '2026-11-15', messageCount: 9, sessionCount: 2, toolCallCount: 3 }],
    dailyModelTokens: [{ date: '2026-11-01', tokensByModel: { 'claude-opus-5-5': 100 } }, { date: '2026-11-15', tokensByModel: { 'claude-opus-5-5': 200 } }],
  }));
  return { home, P, S1, S3, cache };
}


// ------------------------------------------------------------------ running

function argsFor(mode, home, extra) {
  const flags = ['--home', home, '--now', String(NOW), ...extra];
  if (mode === 'eval') return ['--input-type=module', '-e', BUNDLE, '--', ...flags];
  return [SCRIPT, ...flags, ...(mode === 'norg' ? ['--no-rg'] : [])];
}
function run(home, extra = [], mode = 'file') {
  const r = spawnSync(process.execPath, argsFor(mode, home, extra), { env: { ...process.env, TZ }, encoding: 'utf8', maxBuffer: 1 << 28 });
  if (r.status !== 0) throw new Error(`exit ${r.status}: ${r.stderr}`);
  assert.equal(r.stderr, '');
  return JSON.parse(r.stdout);
}
function runAsync(home, extra) {
  return new Promise((resolve, reject) => {
    const p = spawn(process.execPath, argsFor('file', home, extra), { env: { ...process.env, TZ } });
    let out = '', err = '';
    p.stdout.on('data', (d) => (out += d));
    p.stderr.on('data', (d) => (err += d));
    p.on('close', (code) => (code === 0 ? resolve(JSON.parse(out)) : reject(new Error(`exit ${code}: ${err}`))));
  });
}
const stable = (doc) => ({ ...doc, via: null });
const pick = (rows, f) => rows.filter((r) => Object.entries(f).every(([k, v]) => r[k] === v));
const total = (rows, k) => rows.reduce((a, r) => a + (r[k] ?? 0), 0);
const close = (a, b, msg) => assert.ok(Math.abs(a - b) < 2e-6, `${msg}: ${a} != ${b}`);
const tok = (u) => (u.in ?? 0) + (u.out ?? 0) + (u.cr ?? 0) + (u.cw ?? 0);

const fx = makeHome();
const base = run(fx.home, ['--no-state']);

// ------------------------------------------------------------------ tests

test('ripgrep, plain Node and the bundled -e form give the same document', () => {
  if (HAS_RG) assert.equal(base.via, 'rg');
  const norg = run(fx.home, ['--no-state'], 'norg');
  assert.equal(norg.via, 'node');
  assert.deepEqual(stable(norg), stable(base));
  assert.deepEqual(stable(run(fx.home, ['--no-state'], 'eval')), stable(base));
});

test('document shape', () => {
  assert.deepEqual([base.v, base.at, base.tz], [4, NOW, TZ]);
  for (const r of base.rows) for (const k of ['d', 'h', 'agent', 'project', 'model', 'sub', 'n', 'in', 'out', 'cr', 'cw', 'cost']) assert.ok(k in r, k);
  for (const r of base.rows) assert.equal(r.est, r.agent === 'codex' ? true : undefined);
});

test('Claude messages: deduped, synthetic skipped, sub-agents flagged', () => {
  const cl = pick(base.rows, { agent: 'claude' });
  assert.equal(total(cl, 'n'), 9); // m1..m9, m2 and m7 once each
  assert.equal(total(pick(cl, { sub: true }), 'n'), 2);
  assert.equal(total(cl, 'out'), ['m1', 'm2', 'm3', 'm4', 'm5', 'm6', 'm7', 'm8', 'm9'].reduce((a, k) => a + (M[k].out ?? 0), 0) + 3); // + haiku's cost-only row
  assert.equal(pick(cl, { model: '<synthetic>' }).length, 0);
  const m1 = pick(cl, { d: '2026-11-24', h: 10, sub: false, model: 'claude-opus-5-5', project: '/fixtures/u/proj' }); // m1 at 09:00Z
  assert.deepEqual([m1.length, m1[0].n, m1[0].in, m1[0].out, m1[0].cr, m1[0].cw], [1, 1, 100, 20, 1000, 200]);
});

test('local days and hours; hours only for the last 8 days', () => {
  assert.equal(total(pick(base.rows, { d: '2026-11-24', h: 0, agent: 'claude' }), 'n'), 1); // 23:30Z the day before is 00:30 in Rome
  assert.equal(pick(base.rows, { d: '2026-11-20', agent: 'claude' })[0].h, 9);
  for (const r of base.rows) assert.equal(r.h === null, r.d < '2026-11-17', `${r.d} ${r.h}`);
});

test('projects: first cwd of the session, Claude and Herdr worktrees as their repo', () => {
  assert.deepEqual([...new Set(base.rows.map((r) => r.project))].sort(), ['/fixtures/u/chain', '/fixtures/u/old', '/fixtures/u/proj']);
});

test('Claude cost: session cost spread by weight, rate elsewhere, null without one', () => {
  const opus = (...ids) => ids.reduce((a, id) => a + weight(M[id]), 0);
  // own cost per session: S1 1.0 (largest cost-state), S3 0.01, S4 1.0, S5 1.5 - 1.0
  const rate = (1.0 + 0.01 + 1.0 + 0.5) / (opus('m1', 'm2', 'm3') + opus('m6') + opus('m7') + opus('m8'));
  const cost = (f) => total(pick(base.rows, { agent: 'claude', ...f }), 'cost');
  close(cost({ d: '2026-11-24', h: 10, sub: false, model: 'claude-opus-5-5' }), weight(M.m1) / opus('m1', 'm2', 'm3'), 'm1');
  close(cost({ d: '2026-11-24', h: 0 }), weight(M.m2) / opus('m1', 'm2', 'm3'), 'm2 stays with S1');
  close(cost({ d: '2026-11-20' }), rate * weight(M.m9), 'm9 from the rate');
  close(cost({ d: '2026-11-24', h: 11, sub: true }), weight(M.m3) / opus('m1', 'm2', 'm3'), 'm3');
  close(cost({ d: '2026-11-24', h: 12, model: 'claude-opus-5-5' }), rate * weight(M.m5), 'm5 from the rate');
  close(cost({ d: '2026-11-21', h: 9 }), 1.0, 'm7 carries S4');
  close(cost({ d: '2026-11-21', h: 10 }), 0.5, 'm8 carries only what S5 added');
  assert.equal(pick(base.rows, { model: 'claude-sonnet-5-5' })[0].cost, null);
  const haiku = pick(base.rows, { model: 'claude-haiku-5-5' });
  assert.deepEqual(haiku.map((r) => [r.n, r.in, r.out, r.cost]), [[0, 7, 3, 0.25]]);
});

test('Codex: repeats and forked replays dropped, cached input split out, unpriced model null', () => {
  const a = pick(base.rows, { agent: 'codex', d: '2026-11-20' });
  assert.deepEqual(a.map((r) => [r.model, r.sub, r.n, r.in, r.cr, r.cw, r.out, r.cost]), [['gpt-x', false, 2, 70, 140, 3, 20, null]]);
  const b = pick(base.rows, { agent: 'codex', d: '2026-11-21' });
  assert.deepEqual(b.map((r) => [r.model, r.sub, r.n, r.in, r.out, r.project]), [['gpt-y', true, 1, 60, 10, '/fixtures/u/proj']]);
});

test('sessions per day', () => {
  const s = (f) => total(pick(base.sessions, f), 'n');
  assert.equal(s({ d: '2026-11-24', agent: 'claude', project: '/fixtures/u/proj' }), 2); // S1, S2
  assert.equal(s({ d: '2026-11-21', agent: 'claude' }), 2); // S4, S5
  assert.equal(s({ d: '2026-11-21', agent: 'codex' }), 1); // the sub-agent thread belongs to A
});

test('limits: the statusline cache for Claude, the newest rate_limits for Codex, as trails', () => {
  const resets = Date.parse('2026-11-29T05:00:00.000Z');
  assert.deepEqual(base.limits.claude, {
    at: 1795520000000, plan: null, short: null, weeks: [],
    week: { pct: 58, resets, samples: [[1795500000000, 55], [1795510000000, 58]], trail: [[1795500000000, 55], [1795510000000, 58]] },
  });
  assert.deepEqual(base.limits.codex, {
    at: Date.parse('2026-11-21T10:05:00Z'), plan: 'pro', weeks: [],
    short: { pct: 20, resets: 1795600000000, windowMs: 300 * 60000 },
    // 4, 5 and 6 inside one hour are one point; the repeat of 6 is no rise.
    week: { pct: 9, resets: 1795969395000, samples: [], trail: [[Date.parse('2026-11-20T09:02:00Z'), 6], [Date.parse('2026-11-21T10:05:00Z'), 9]] },
  });
});

test('recent: what each project spent in the last hour', () => {
  for (const mode of ['file', 'norg']) {
    const at = Date.parse('2026-11-24T10:16:00Z'); // m3 at 10:00 and m4 at 10:05 are in; m1 at 09:00 is out
    const d = run(fx.home, ['--no-state', '--now', String(at)], mode);
    assert.deepEqual(d.recent.map((r) => [r.agent, r.project, r.n60, r.last, r.est]), [['claude', '/fixtures/u/proj', 2, Date.parse('2026-11-24T10:05:00Z'), false]], mode);
    close(d.recent[0].cost60, total(pick(d.rows, { d: '2026-11-24', h: 11, agent: 'claude', project: '/fixtures/u/proj' }), 'cost'), 'the hour 10:00-11:00Z');
  }
  assert.deepEqual(run(fx.home, ['--no-state', '--now', String(Date.parse('2026-11-24T13:30:00Z'))]).recent, []);
});

test('older days from stats-cache only before the first transcript day', () => {
  assert.deepEqual(base.older.map((x) => x.date), ['2026-11-01']);
});

test('an empty home is an empty document, not an error', () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'usage-empty-'));
  for (const mode of ['file', 'norg']) {
    const d = run(home, [], mode);
    assert.deepEqual([d.rows, d.sessions, d.limits, d.older, d.top, d.recent], [[], [], { claude: null, codex: null }, [], [], []]);
  }
  assert.ok(fs.existsSync(path.join(home, '.local', 'state', 'herdr-usage', 'history.json')));
});

test('history: settled days kept, the same rows again, a deleted transcript still counted', () => {
  const h = makeHome();
  const state = fs.mkdtempSync(path.join(os.tmpdir(), 'usage-state-'));
  const one = run(h.home, ['--state', state]);
  const hist = JSON.parse(fs.readFileSync(path.join(state, 'history.json'), 'utf8'));
  assert.deepEqual([...new Set(hist.rows.map((r) => r.d))].sort(), ['2026-11-10', '2026-11-20', '2026-11-21']);
  assert.ok(hist.rows.every((r) => r.h === null));
  assert.deepEqual(one.rows, base.rows);
  const two = run(h.home, ['--state', state]);
  assert.deepEqual([two.rows, two.sessions, two.limits], [one.rows, one.sessions, one.limits]);

  fs.rmSync(path.join(h.P, '-fixtures-u-old', `${h.S3}.jsonl`));
  const three = run(h.home, ['--state', state]);
  assert.deepEqual(pick(three.rows, { d: '2026-11-10' }), pick(one.rows, { d: '2026-11-10' }));
  assert.deepEqual(pick(three.sessions, { d: '2026-11-10' }), pick(one.sessions, { d: '2026-11-10' }));
  assert.equal(pick(run(h.home, ['--no-state']).rows, { d: '2026-11-10' }).length, 0);

  // A new reading: the trail keeps rising, one point an hour.
  put(h.cache, STATUS(60));
  fs.utimesSync(h.cache, new Date(1795530000000), new Date(1795530000000));
  assert.deepEqual(run(h.home, ['--state', state]).limits.claude.week.trail, [[1795500000000, 55], [1795510000000, 60]]);
});

test('history: a day half deleted keeps the fuller stored row', () => {
  const h = makeHome();
  const state = fs.mkdtempSync(path.join(os.tmpdir(), 'usage-state-'));
  const S8 = 'aaaaaaaa-0000-0000-0000-000000000008';
  const f8 = path.join(h.P, '-fixtures-u-old', `${S8}.jsonl`);
  put(f8, jl({ type: 'user', cwd: '/fixtures/u/old', sessionId: S8, timestamp: '2026-11-10T13:59:00Z' },
    asst(S8, 'm11', '2026-11-10T14:00:00Z', 'claude-opus-5-5', { in: 4, out: 4 })));
  const before = run(h.home, ['--state', state]);
  assert.equal(total(pick(before.rows, { d: '2026-11-10' }), 'n'), 2);
  fs.rmSync(f8);
  const after = run(h.home, ['--state', state]);
  assert.deepEqual(pick(after.rows, { d: '2026-11-10' }), pick(before.rows, { d: '2026-11-10' }));
  assert.equal(total(pick(after.sessions, { d: '2026-11-10' }), 'n'), 2);
});

test('history: runs at once leave valid files and the same rows', async () => {
  const h = makeHome();
  const state = fs.mkdtempSync(path.join(os.tmpdir(), 'usage-state-'));
  const docs = await Promise.all(Array.from({ length: 6 }, () => runAsync(h.home, ['--state', state])));
  for (const d of docs) assert.deepEqual(d.rows, base.rows);
  assert.equal(JSON.parse(fs.readFileSync(path.join(state, 'history.json'), 'utf8')).v, 1);
  const lim = JSON.parse(fs.readFileSync(path.join(state, 'limits.json'), 'utf8'));
  assert.deepEqual(Object.values(lim.claudeWeeks), [[[1795500000000, 55], [1795510000000, 58]]]);
  assert.deepEqual(fs.readdirSync(state).sort(), ['history.json', 'limits.json']);
});

test('bad flags fail with a message on stderr', () => {
  const r = spawnSync(process.execPath, [SCRIPT, '--bogus'], { encoding: 'utf8' });
  assert.deepEqual([r.status, r.stdout], [1, '']);
  assert.match(r.stderr, /unknown flag --bogus/);
});

test('top: the biggest sessions by tokens, both sources', () => {
  const t = base.top;
  for (let i = 1; i < t.length; i++) assert.ok(t[i - 1].tok >= t[i].tok);
  const s1 = t[0];
  const s1tok = tok(M.m1) + tok(M.m2) + tok(M.m3) + tok(M.m4) + 10; // + haiku's cost-only row
  assert.ok(s1.session.endsWith(fx.S1));
  assert.deepEqual([s1.agent, s1.project, s1.title, s1.n, s1.model, s1.tok, s1.est], ['claude', '/fixtures/u/proj', 'Fix the login', 4, 'claude-opus-5-5', s1tok, false]);
  assert.deepEqual([s1.first, s1.last], [Date.parse('2026-11-23T23:30:00Z'), Date.parse('2026-11-24T10:05:00Z')]);
  close(s1.cost, 1.25, 'S1 spent its cost-state');
  close(s1.sub, Math.round(((tok(M.m3) + tok(M.m4)) / s1tok) * 1e4) / 1e4, 'subagent share');
  // Codex: thread A and the sub-agent thread forked from it are one session; gpt-x has no price.
  const a = t.find((x) => x.agent === 'codex' && x.session === 'A');
  assert.deepEqual([a.project, a.n, a.tok, a.cost, a.est, a.title, a.model], ['/fixtures/u/proj', 3, 110 + 123 + 70, null, true, null, 'gpt-x']);
  const later = run(fx.home, ['--no-state', '--now', String(NOW + 20 * 86400000)]);
  assert.ok(later.top.every((x) => x.last >= NOW - 11 * 86400000));
});

test('earlier weeks of a limit, newest first, the current one left out', () => {
  const h = makeHome();
  const state = fs.mkdtempSync(path.join(os.tmpdir(), 'usage-state-'));
  const week = 7 * 86400000, cur = Date.parse('2026-11-29T05:00:00.000Z');
  fs.writeFileSync(path.join(state, 'limits.json'), JSON.stringify({ v: 1, claudeWeeks: { [cur - 2 * week]: [[1, 10], [2, 40], [3, 35]], [cur - week]: [[4, 70]] } }));
  const d = run(h.home, ['--state', state]);
  assert.deepEqual(d.limits.claude.weeks, [{ resets: cur - week, peak: 70 }, { resets: cur - 2 * week, peak: 40 }]);
});

test('Codex estimates: priced when printed, from history too, never kept there', () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'usage-price-'));
  const state = fs.mkdtempSync(path.join(os.tmpdir(), 'usage-state-'));
  const C = path.join(home, '.codex', 'sessions', '2026', '11');
  const u = (i, c, o, w = 0) => ({ input_tokens: i, cached_input_tokens: c, cache_write_input_tokens: w, output_tokens: o, total_tokens: i + o });
  const file = (day, model, ts, total, last) => jl(
    { timestamp: ts, type: 'session_meta', payload: { id: day, cwd: '/fixtures/u/priced', source: 'cli' } },
    { timestamp: ts, type: 'turn_context', payload: { model } },
    tokenCount(ts, total, last, RL(3)),
  );
  put(path.join(C, '24', 'r-now.jsonl'), file('now', 'gpt-5.5', '2026-11-24T11:30:00Z', 3_500_000, u(3_000_000, 2_000_000, 500_000)));
  put(path.join(C, '10', 'r-old.jsonl'), file('old', 'gpt-6.2-sol', '2026-11-10T11:30:00Z', 1_100_000, u(1_000_000, 0, 100_000, 400_000)));
  put(path.join(C, '23', 'r-none.jsonl'), file('none', 'gpt-unknown', '2026-11-23T11:30:00Z', 10, u(5, 0, 5)));
  const d = run(home, ['--state', state]);
  const row = (dd) => pick(d.rows, { agent: 'codex', d: dd })[0];
  close(row('2026-11-24').cost, 1 * 5 + 2 * 0.5 + 0.5 * 30, 'gpt-5.5, cache write priced as input');
  close(row('2026-11-10').cost, 1 * 2 + 0.1 * 10 + 0.4 * 2.5, 'gpt-6.2-sol with a cache-write price');
  assert.equal(row('2026-11-23').cost, null);
  assert.ok(d.rows.every((r) => r.est === true));
  const hist = JSON.parse(fs.readFileSync(path.join(state, 'history.json'), 'utf8'));
  assert.ok(hist.rows.length > 0 && hist.rows.every((r) => r.cost === null && !('est' in r)), 'no estimate in history');
  fs.rmSync(path.join(C, '10', 'r-old.jsonl'));
  close(pick(run(home, ['--state', state]).rows, { d: '2026-11-10' })[0].cost, 1 * 2 + 0.1 * 10 + 0.4 * 2.5, 'priced from history');
  const r = run(home, ['--no-state', '--now', String(Date.parse('2026-11-24T12:00:00Z'))]).recent;
  assert.deepEqual([r.length, r[0].agent, r[0].tok60, r[0].est], [1, 'codex', 3_500_000, true]);
  close(r[0].cost60, 21, 'recent estimate');
  close(d.top.find((x) => x.session === 'now').cost, 21, 'top estimate');
});

test('Codex weeks: earlier windows kept in limits.json, newest first', () => {
  const h = makeHome();
  const state = fs.mkdtempSync(path.join(os.tmpdir(), 'usage-state-'));
  const old = 1795969395 - 7 * 86400;
  const f = path.join(h.home, '.codex', 'sessions', '2026', '11', '15', 'r-old.jsonl');
  put(f, jl(
    { timestamp: '2026-11-15T09:00:00Z', type: 'session_meta', payload: { id: 'O', cwd: '/fixtures/u/proj', source: 'cli' } },
    tokenCount('2026-11-15T09:00:00Z', 5, { input_tokens: 5, output_tokens: 0, total_tokens: 5 }, { primary: { used_percent: 40, window_minutes: 10080, resets_at: old }, secondary: null, plan_type: 'pro' }),
    tokenCount('2026-11-15T12:00:00Z', 6, { input_tokens: 1, output_tokens: 0, total_tokens: 1 }, { primary: { used_percent: 71, window_minutes: 10080, resets_at: old + 3 }, secondary: null, plan_type: 'pro' }),
  ));
  const d = run(h.home, ['--state', state]);
  assert.deepEqual([d.limits.codex.weeks, d.limits.codex.week.pct], [[{ resets: old * 1000, peak: 71 }], 9]);
  assert.equal(Object.keys(JSON.parse(fs.readFileSync(path.join(state, 'limits.json'), 'utf8')).codexWeeks).length, 2);
  fs.rmSync(f);
  assert.deepEqual(run(h.home, ['--state', state]).limits.codex.weeks, [{ resets: old * 1000, peak: 71 }]);
});
