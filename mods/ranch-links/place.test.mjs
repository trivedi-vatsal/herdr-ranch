import { test } from "node:test";
import assert from "node:assert/strict";
import { splitPlace, remotePath } from "./place.js";

test("line and column", () => {
  const cases = {
    "a.ts": ["a.ts", null, null],
    "a.ts:42": ["a.ts", 42, null],
    "a.ts:42:7": ["a.ts", 42, 7],
    "a.ts:42:": ["a.ts", 42, null],
    "a.ts:42.": ["a.ts", 42, null],
    "a.ts(42,7)": ["a.ts", 42, 7],
    "a.ts(42)": ["a.ts", 42, null],
    "a.ts:5-12": ["a.ts", 5, null],
    "a.ts:5-L12": ["a.ts", 5, null],
    "a.ts#L5": ["a.ts", 5, null],
    "a.ts#L5-L12": ["a.ts", 5, null],
    "a.ts:0": ["a.ts", null, null],
  };
  for (const [text, [path, line, col]] of Object.entries(cases)) assert.deepEqual(splitPlace(text), { path, line, col }, text);
});

test("remote paths", () => {
  assert.equal(remotePath("/x/a.ts", "/w"), "/x/a.ts");
  assert.equal(remotePath("./src/a.ts", "/w/"), "/w/src/a.ts");
  assert.equal(remotePath("file:///x/a%20b.ts", null), "/x/a b.ts");
  assert.equal(remotePath("~/a.ts", "/w"), null);
  assert.equal(remotePath("a.ts", null), null);
});
