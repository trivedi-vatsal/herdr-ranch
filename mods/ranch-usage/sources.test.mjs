// node --test sources.test.mjs
// The sources' pure parts: the shape every source has, and the widget's quick readings.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { SOURCES, source, bundle } from './sources.js';

const claude = source('claude'), codex = source('codex');
const DAY = 86_400_000;

test('every source: an id, a label, an icon, collect(), matches()', () => {
  for (const s of SOURCES) {
    assert.match(s.id, /^[a-z]+$/);
    assert.equal(typeof s.label, 'string');
    assert.match(s.icon, /^icons\//);
    assert.equal(typeof s.collect, 'function');
    assert.equal(typeof s.matches, 'function');
  }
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
