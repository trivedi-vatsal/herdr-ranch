// node --test limits.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as L from './limits.js';

const H = 3_600_000, DAY = 86_400_000;
const resets = new Date(2026, 10, 29, 6, 0).getTime(); // Sunday 06:00
const now = new Date(2026, 10, 25, 11, 0).getTime(); // Wednesday 11:00
// One Claude weekly limit's verdict.
const verdict = (week, at, t) => L.judge([{ agent: 'claude', name: 'Claude', week, at }], t);

test('the verdict in each case', () => {
  const v = (pct) => verdict({ pct, resets, samples: [] }, now, now);
  assert.equal(v(20).level, 'ok');
  assert.match(v(20).one, /^Claude is on pace to end the week at \d+%\.$/);
  assert.match(v(20).two, /^Using [\d.]+% a day\. Up to [\d.]+% would last\.$/);
  assert.equal(v(45).level, 'tight');
  assert.match(v(45).two, /^Using [\d.]+% a day\. [\d.]+% would last\.$/);
  assert.equal(v(70).level, 'over');
  assert.match(v(70).one, /^Claude runs dry (today|tomorrow|\w+day) around \d\d:(00|30), (\d+d )?\d+h before the reset\.$/);
  assert.match(v(70).two, /^Using [\d.]+% a day\. [\d.]+% would last\.$/);
  assert.equal(v(100).one, "Claude's week is dry.");
  assert.equal(v(100).two, 'Resets Sunday 06:00, in 3d 19h.');
  assert.equal(verdict(null, now, now).one, 'No limit reading yet.');
  assert.equal(verdict(null, now, now).level, 'none');
});

test('a burst is the second line; the first keeps the weekly pace\'s time', () => {
  const week = { pct: 80, resets, samples: [[now - 50 * 60_000, 70], [now - 30 * 60_000, 74]] };
  const v = verdict(week, now - 60_000, now);
  const calm = verdict({ ...week, samples: [] }, now - 60_000, now);
  assert.ok(v.burst);
  assert.equal(v.one, calm.one);
  assert.match(v.two, /^Last hour: [\d.]+% an hour, dry by \d\d:\d\d at that rate\.$/);
});

test('the run-out time is said to the half hour, the same in the verdict and the glances', () => {
  const b = L.limitBlock(70, resets, 7 * DAY, now);
  const r = L.dryAt(b.pace.runsOutAt);
  assert.equal(r % (30 * 60_000), 0);
  assert.ok(Math.abs(r - b.pace.runsOutAt) <= 15 * 60_000);
  assert.ok(verdict({ pct: 70, resets, samples: [] }, now, now).one.includes(`around ${L.clock(r)}`));
  assert.equal(L.short(b, now), `dry ${L.shortWhen(r, now).split(' ')[0]} ~${L.clock(r)}`);
});

test('a block: the even point, the words, the short words', () => {
  const b = L.limitBlock(61, resets, 7 * DAY, now);
  assert.ok(b.even > 40 && b.even < 50);
  assert.equal(L.paceWords(b), `${b.diff} points over pace`);
  assert.equal(L.paceWords({ diff: -36 }), '36 under pace');
  assert.equal(L.paceWords({ diff: -1 }), 'on pace');
  assert.equal(L.paceWords({ diff: 0 }), 'on pace');
  assert.match(L.short(b, now), /^dry \w+ ~\d\d:(00|30)$/);
  assert.equal(L.short(L.limitBlock(100, resets, 7 * DAY, now), now), 'dry until Sun 06:00');
  assert.equal(L.limitBlock(10, now - 1, 7 * DAY, now), null);
  // A five-hour window, by the clock.
  const f = L.limitBlock(30, now + 2.5 * H, 5 * H, now);
  assert.equal(Math.round(f.even), 50);
  assert.equal(f.level, 'ok');
});

test('words for spans', () => {
  assert.equal(L.dur(1.75 * DAY + 20 * 60_000), '1d 18h');
  assert.equal(L.dur(3 * DAY + 2 * H), '3d 2h');
  assert.equal(L.dur(5 * H + 29 * 60_000), '5h');
  assert.equal(L.dur(2 * H + 20 * 60_000), '2h 20m');
  assert.equal(L.dur(40 * 60_000), '40m');
});

test('two weekly limits: the one most in danger speaks; both on pace share the first line', () => {
  const week = (pct) => ({ pct, resets, samples: [] });
  const two = (a, b) => L.judge([{ agent: 'claude', name: 'Claude', week: week(a), at: now }, { agent: 'codex', name: 'Codex', week: week(b), at: now }], now);
  const dry = two(20, 70);
  assert.equal(dry.agent, 'codex');
  assert.match(dry.one, /^Codex runs dry /);
  assert.equal(dry.one, verdict(week(70), now, now).one.replace('Claude', 'Codex'));
  const calm = two(20, 5);
  assert.equal(calm.level, 'ok');
  assert.match(calm.one, /^Claude is on pace to end the week at \d+%, Codex at \d+%\.$/);
  assert.equal(two(5, 20).agent, 'codex'); // the higher projection first
  assert.match(two(45, 5).one, /^Claude is on pace to end the week at \d+%\.$/); // tight: Claude alone
  assert.equal(two(100, 70).one, "Claude's week is dry.");
  assert.equal(L.judge([{ agent: 'codex', name: 'Codex', week: null, at: now }], now).level, 'none');
  const order = L.byDanger([L.limitBlock(20, resets, 7 * DAY, now), L.limitBlock(100, resets, 7 * DAY, now), L.limitBlock(70, resets, 7 * DAY, now)]);
  assert.deepEqual(order.map((b) => b.pct), [100, 70, 20]);
});

test('every window of a reading, and the one most in danger', () => {
  const l = { week: { pct: 20, resets, samples: [] }, short: { pct: 90, resets: now + H, windowMs: 5 * H },
    windows: [{ id: 'month', name: 'month', group: null, windowMs: 30 * DAY, pct: 10, resets: now + 20 * DAY }, { id: 'x', name: '5h', group: 'Gemini', windowMs: 5 * H, pct: 0, resets: null }] };
  assert.deepEqual(L.windowsOf(l).map((w) => L.windowName(w, 'Claude')), ['Claude week', 'Claude 5h', 'Claude month', 'Gemini 5h']);
  assert.equal(L.worstOf(l, now).w.id, 'short');
  assert.deepEqual(L.windowsOf(null), []);
  assert.equal(L.worstOf({ windows: [l.windows[1]] }, now), null); // not started: no block
  // A month paces by the clock: a third gone, 15% used ends near 45%.
  const m = L.limitBlock(15, now + 20 * DAY, 30 * DAY, now);
  assert.deepEqual([Math.round(m.even), Math.round(m.pace.projected), m.level], [33, 45, 'ok']);
});

test('the widget: the single limit most in danger across providers, then the others', () => {
  const sources = [{ id: 'claude', label: 'Claude' }, { id: 'codex', label: 'Codex' }, { id: 'cursor', label: 'Cursor' }, { id: 'antigravity', label: 'Antigravity' }];
  const week = (pct) => ({ pct, resets, samples: [] });
  const v = L.glanceView({
    claude: { at: now, week: week(20) }, codex: { at: now, week: week(70) },
    cursor: { at: now, windows: [{ id: 'month', name: 'month', group: null, windowMs: 30 * DAY, pct: 10, resets: now + 20 * DAY }] },
    antigravity: { at: now, windows: [{ id: 'g', name: '5h', group: 'Gemini', windowMs: 5 * H, pct: 0, resets: null }] },
  }, now, sources);
  assert.deepEqual([v.agent, v.title, v.pct], ['codex', 'Codex week', 70]);
  assert.match(v.words, /^dry /);
  assert.deepEqual(v.others.map((x) => x.agent), ['claude', 'cursor']); // Antigravity not started: no reading
  const old = L.glanceView({ claude: { at: now - 7 * H, week: week(10) } }, now, sources);
  assert.deepEqual([old.old, old.title, old.others], [true, 'Claude week', []]);
  assert.match(old.words, /^as of Wed 04:00$/);
  assert.deepEqual(L.glanceView({ cursor: { at: now, note: 'Save your cookie' } }, now, sources), { none: true });
});

test('fresher: of one window the higher reading, else the newer', () => {
  const r = (at, pct, rs = resets) => ({ at, week: { pct, resets: rs, samples: [] } });
  assert.equal(L.fresher(r(1, 50), r(2, 40)).week.pct, 50);
  assert.equal(L.fresher(r(1, 50, resets - 7 * DAY), r(2, 3)).week.pct, 3);
  assert.equal(L.fresher(null, r(2, 40)).week.pct, 40);
  assert.equal(L.fresher(r(1, 5), undefined).week.pct, 5);
});

test("a limits-only card's sentence: on pace, running out, used up", () => {
  const w5 = 5 * H, r5 = now + 2 * H; // 3h into a 5h window
  assert.equal(L.sentence('Gemini 5h', L.limitBlock(30, r5, w5, now), now), 'Gemini 5h is on pace to end at 50%.');
  assert.match(L.sentence('Gemini 5h', L.limitBlock(90, r5, w5, now), now), /^Gemini 5h runs out today around \d\d:\d\d, .+ before the reset\.$/);
  assert.match(L.sentence('Cursor month', L.limitBlock(100, r5, w5, now), now), /^Cursor month is used up until /);
});
