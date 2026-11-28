import { test } from "node:test";
import assert from "node:assert/strict";
import { sameTab, tabExists, nextIndex, appendStep, MAX_STEPS } from "./nav.js";

const spaces = [
  { id: "s1", tabs: [{ id: "a" }, { id: "b" }] },
  { id: "s2", tabs: [{ id: "c" }] },
];

test("sameTab and tabExists", () => {
  assert.ok(sameTab({ space: "s1", tab: "a" }, { space: "s1", tab: "a", pane: "p1" }));
  assert.ok(!sameTab({ space: "s1", tab: "a" }, { space: "s1", tab: "b" }));
  assert.ok(tabExists({ space: "s1", tab: "a" }, spaces));
  assert.ok(!tabExists({ space: "s1", tab: "z" }, spaces));
  assert.ok(!tabExists({ space: "gone", tab: "a" }, spaces));
});

test("nextIndex skips missing tabs and current", () => {
  const steps = [
    { space: "s1", tab: "a" },
    { space: "s1", tab: "b" },
    { space: "s2", tab: "c" },
    { space: "s1", tab: "gone" },
  ];
  assert.equal(nextIndex(steps, 2, -1, spaces), 1);
  assert.equal(nextIndex(steps, 2, 1, spaces), null);
  assert.equal(nextIndex(steps, 0, -1, spaces), null);
  assert.equal(nextIndex(steps, 1, 1, spaces), 2);
});

test("appendStep branches and caps", () => {
  const branched = appendStep(
    [{ space: "s1", tab: "a" }, { space: "s1", tab: "b" }],
    0,
    { space: "s2", tab: "c" },
  );
  assert.deepEqual(branched.steps, [{ space: "s1", tab: "a" }, { space: "s2", tab: "c" }]);
  assert.equal(branched.index, 1);
  const r = appendStep([{ space: "s1", tab: "a" }], 0, { space: "s1", tab: "b" });
  assert.equal(r.index, 1);
  assert.equal(r.steps.length, 2);
  const long = Array.from({ length: MAX_STEPS }, (_, i) => ({ space: "s1", tab: `t${i}` }));
  const capped = appendStep(long, MAX_STEPS - 1, { space: "s1", tab: "new" });
  assert.equal(capped.steps.length, MAX_STEPS);
  assert.equal(capped.steps[0].tab, "t1");
});