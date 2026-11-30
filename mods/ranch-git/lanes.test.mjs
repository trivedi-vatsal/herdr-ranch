import { test } from "node:test";
import assert from "node:assert/strict";
import { layout, TOP, MID, BOTTOM } from "./lanes.js";

test("a branch and its merge: lanes, colours, reused columns", () => {
  // M merges F into C; F and C both come from B; A is the root.
  const { rows, width } = layout([
    { sha: "M", parents: ["C", "F"] },
    { sha: "F", parents: ["B"] },
    { sha: "C", parents: ["B"] },
    { sha: "B", parents: ["A"] },
    { sha: "A", parents: [] },
  ]);
  assert.equal(width, 2);
  assert.deepEqual(rows.map((r) => r.lane), [0, 1, 0, 0, 0]);
  assert.deepEqual(rows[0].lines, [[0, MID, 0, BOTTOM, 0, 0], [0, MID, 1, BOTTOM, 1, 0]]);
  // F continues in lane 1 while lane 0 passes through, waiting for C.
  assert.deepEqual(rows[1].lines, [[0, TOP, 0, BOTTOM, 0, 0], [1, TOP, 1, MID, 1, 0], [1, MID, 1, BOTTOM, 1, 0]]);
  // Both lanes meet at B; lane 1 ends there and the graph narrows.
  assert.deepEqual(rows[3].lines, [[0, TOP, 0, MID, 0, 0], [1, TOP, 0, MID, 1, 0], [0, MID, 0, BOTTOM, 0, 0]]);
  assert.deepEqual(rows[4].lines, [[0, TOP, 0, MID, 0, 0]]);
});

test("the uncommitted row's line is loose (dashed) down to HEAD", () => {
  const { rows } = layout([{ sha: "WORK", parents: ["H"], loose: true }, { sha: "H", parents: [] }]);
  assert.deepEqual(rows[0].lines, [[0, MID, 0, BOTTOM, 0, 1]]);
  assert.deepEqual(rows[1].lines, [[0, TOP, 0, MID, 0, 1]]);
});
