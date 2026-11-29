// node --test sources.test.mjs
// The sources' pure parts: the shape every source has, and the widget's quick readings.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { SOURCES, HISTORY, source, bundle } from './sources.js';

const claude = source('claude'), codex = source('codex'), cursor = source('cursor'), antigravity = source('antigravity');
const DAY = 86_400_000;

test('every source: an id, a label, an icon, matches(), and collect() or glance()', () => {
  assert.deepEqual(SOURCES.map((s) => s.id), ['claude', 'codex', 'cursor', 'antigravity']);
  for (const s of SOURCES) {
    assert.match(s.id, /^[a-z]+$/);
    assert.equal(typeof s.label, 'string');
    assert.match(s.icon, /^icons\//);
    assert.equal(typeof s.matches, 'function');
    assert.ok(typeof s.collect === 'function' || typeof s.glance === 'function');
  }
  assert.deepEqual(HISTORY.map((s) => s.id), ['claude', 'codex']);
  assert.equal(claude.matches({ program: { key: 'claude' } }), true);
  assert.equal(codex.matches({ app: 'Codex CLI' }), true);
  assert.equal(codex.matches({ program: { key: 'claude' } }), false);
});

test('bundle: each source becomes a function returning its object', () => {
  const b = bundle(['const x = 1;\nexport default { id: "a", x };'], 'console.log(1);');
  assert.match(b, /^globalThis\.USAGE_SOURCES = \[\(\(\) => \{\nconst x = 1;\nreturn \{ id: "a", x \};\n\}\)\(\)\];\nconsole\.log\(1\);$/);
});

test('Claude\'s cache: the highest of the reading, the peak and the samples of the same window', () => {
  const resets = Date.parse('2026-11-29T05:00:00Z'), iso = new Date(resets).toISOString(), now = resets - 3 * DAY;
  const c = (o) => JSON.stringify({ fiveHour: null, fiveHourResets: null, sevenDay: 50, sevenDayResets: iso, ...o });
  assert.equal(claude.parseCache(c({})).week.pct, 50);
  assert.equal(claude.parseCache(c({ week: { resets: iso, peak: 61, samples: [[now, 58]] } })).week.pct, 61);
  assert.equal(claude.parseCache(c({ week: { resets: iso, peak: 52, samples: [[now, 63]] } })).week.pct, 63);
  assert.equal(claude.parseCache(c({ week: { resets: new Date(resets - 7 * DAY).toISOString(), peak: 90, samples: [[now, 95]] } })).week.pct, 50);
  assert.deepEqual(claude.parseCache(c({ fiveHour: 12, fiveHourResets: iso })).short, { pct: 12, resets, windowMs: 5 * 3_600_000 });
  assert.equal(claude.parseCache('{'), null);
  assert.equal(claude.parseCache('{"sevenDay":null}'), null);
});

test('Codex\'s line: the weekly window and the short one', () => {
  const line = JSON.stringify({ timestamp: '2026-11-27T10:00:00Z', payload: { rate_limits: { plan_type: 'plus',
    primary: { used_percent: 30, resets_at: 1_764_000_000, window_minutes: 10080 }, secondary: { used_percent: 80, resets_at: 1_763_000_000, window_minutes: 300 } } } });
  assert.deepEqual(codex.parseLine(line), { plan: 'plus', at: Date.parse('2026-11-27T10:00:00Z'),
    week: { pct: 30, resets: 1_764_000_000_000, samples: [] }, short: { pct: 80, resets: 1_763_000_000_000, windowMs: 300 * 60_000 } });
  assert.equal(codex.parseLine('{"payload":{}}'), null);
  assert.equal(codex.price('gpt-5.5', { in: 1e6, cr: 0, out: 0, cw: 0 }), 5);
  assert.equal(codex.price('nope', { in: 1 }), null);
});

// `agy -p /usage --output-format json`, recorded 2026-11-28 (descriptions shortened).
const AGY = {"conversation_id": "", "status": "SUCCESS", "response": "\u2026", "duration_seconds": 0, "num_turns": 0, "usage": {"input_tokens": 0, "output_tokens": 0, "thinking_tokens": 0, "cache_read_tokens": 0, "total_tokens": 0}, "command": {"name": "usage", "data": {"description": "\u2026", "groups": [{"name": "Gemini Models", "description": "\u2026", "buckets": [{"id": "gemini-weekly", "name": "Weekly Limit Remaining", "window": "weekly", "remaining_fraction": 1, "reset_time": "2026-12-05T14:00:43Z"}, {"id": "gemini-5h", "name": "Five Hour Limit Remaining", "window": "5h", "remaining_fraction": 1, "reset_time": "2026-11-28T19:00:43Z"}]}, {"name": "Claude and GPT models", "description": "\u2026", "buckets": [{"id": "3p-weekly", "name": "Weekly Limit Remaining", "window": "weekly", "remaining_fraction": 1, "reset_time": "1970-01-01T00:00:00Z"}, {"id": "3p-5h", "name": "Five Hour Limit Remaining", "window": "5h", "remaining_fraction": 1, "reset_time": "1970-01-01T00:00:00Z"}]}]}}};

test('Antigravity: two groups × two windows; a reset in 1970 is not started', () => {
  const l = antigravity.parse(JSON.stringify(AGY), 5);
  assert.equal(l.at, 5);
  assert.deepEqual(l.windows.map((w) => [w.id, w.group, w.name, w.windowMs, w.pct, w.resets]), [
    ['gemini-weekly', 'Gemini', 'week', 7 * DAY, 0, Date.parse('2026-12-05T14:00:43Z')],
    ['gemini-5h', 'Gemini', '5h', 5 * 3_600_000, 0, Date.parse('2026-11-28T19:00:43Z')],
    ['3p-weekly', 'Claude & GPT', 'week', 7 * DAY, 0, null],
    ['3p-5h', 'Claude & GPT', '5h', 5 * 3_600_000, 0, null],
  ]);
  const used = structuredClone(AGY);
  used.command.data.groups[0].buckets[1].remaining_fraction = 0.37;
  assert.equal(antigravity.parse(JSON.stringify(used), 0).windows[1].pct, 63);
  assert.equal(antigravity.parse('not json', 0), null);
  assert.equal(antigravity.parse('{"command":{"data":{"groups":[]}}}', 0), null);
});

// The shape the pre-rewrite parser read (cursor.com's usage summary is not recorded here: it
// needs the owner's cookie).
test("Cursor: the plan's share of this billing cycle as a month window", () => {
  const start = '2026-11-10T00:00:00Z', end = '2026-12-10T00:00:00Z';
  const l = cursor.parse(JSON.stringify({ billingCycleStart: start, billingCycleEnd: end, membershipType: 'pro', individualUsage: { plan: { totalPercentUsed: 42.5, used: 425, limit: 1000 } } }), 7);
  assert.deepEqual(l, { at: 7, plan: 'pro', windows: [{ id: 'month', name: 'month', group: null, windowMs: Date.parse(end) - Date.parse(start), pct: 42.5, resets: Date.parse(end) }] });
  assert.equal(cursor.parse(JSON.stringify({ billingCycleEnd: end, individualUsage: { plan: { used: 10, limit: 100 } } }), 0).windows[0].pct, 10);
  assert.equal(cursor.parse('not json', 0), null);
  assert.equal(cursor.parse('{}', 0), null);
});

test("Cursor: why a summary didn't parse names the status or the keys, never the values", () => {
  assert.match(cursor.problem(401, ''), /^Cursor refused the saved cookie \(HTTP 401\): it has expired\. Sign in at cursor\.com and save the new /);
  assert.equal(cursor.problem(500, 'oops'), 'Cursor answered HTTP 500.');
  assert.equal(cursor.problem(200, '<html>'), "Cursor's usage summary was not JSON.");
  const note = cursor.problem(200, JSON.stringify({ secretish: 'abc123', plan: { x: 1 } }));
  assert.equal(note, "Cursor's usage summary had an unexpected shape (secretish, plan).");
  assert.doesNotMatch(note, /abc123/);
});
