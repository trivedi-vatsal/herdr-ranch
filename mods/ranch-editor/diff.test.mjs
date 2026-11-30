import test from "node:test";
import assert from "node:assert/strict";
import { compare, markRange, nextMark } from "./diff.js";

const mark = (kind, start, end = start) => ({ kind, start, end });

test("identical text, including empty and CRLF, has no marks", () => {
  for (const text of ["", "a", "a\n", "😀\r\nlast\r\n"]) {
    assert.deepEqual(compare(text, text), { marks: [], lines: text.split("\n").length, coarse: false });
  }
});

test("additions at the start, middle and end retain independent unchanged sections", () => {
  assert.deepEqual(compare("a\nb", "first\na\nmiddle\nb\nlast"), {
    marks: [mark("added", 0, 1), mark("added", 2, 3), mark("added", 4, 5)], lines: 5, coarse: false,
  });
  assert.deepEqual(compare("", "a\nb").marks, [mark("added", 0, 2)]);
});

test("deletions are zero-width anchors, including deletion beyond the final surviving line", () => {
  assert.deepEqual(compare("first\na\nmiddle\nb\nlast", "a\nb").marks, [mark("deleted", 0), mark("deleted", 1), mark("deleted", 2)]);
  assert.deepEqual(compare("a\nb", "").marks, [mark("deleted", 0)]);
});

test("replacement groups combine adjacent adds/deletes and keep distinct hunks", () => {
  assert.deepEqual(compare("a\nb\nc\nd", "a\nnew\nlines\nc\nlast").marks, [mark("changed", 1, 3), mark("changed", 4, 5)]);
  assert.deepEqual(compare("old", "new").marks, [mark("changed", 0, 1)]);
  assert.deepEqual(compare("a\nb\na\nb", "a\na\nb").marks, [mark("deleted", 1)]);
});

test("final newline and carriage returns remain observable changes", () => {
  assert.deepEqual(compare("a", "a\n").marks, [mark("added", 1, 2)]);
  assert.deepEqual(compare("a\n", "a").marks, [mark("deleted", 1)]);
  assert.deepEqual(compare("a\r\nb\r\n", "a\nb\n").marks, [mark("changed", 0, 2)]);
  assert.deepEqual(compare("😀\r\nx", "😀\r\ny").marks, [mark("changed", 1, 2)]);
});

test("large diff falls back to one bounded hunk while preserving matching ends", () => {
  const old = ["prefix", ...Array.from({ length: 10000 }, (_, i) => `old-${i}`), "suffix"].join("\n");
  const next = ["prefix", ...Array.from({ length: 10000 }, (_, i) => `new-${i}`), "suffix"].join("\n");
  assert.deepEqual(compare(old, next), { marks: [mark("changed", 1, 10001)], lines: 10002, coarse: true });
  const repetitive = Array.from({ length: 10000 }, (_, i) => `${i % 2}`).join("\n");
  const result = compare(repetitive, "x\n" + repetitive + "\ny");
  assert.equal(result.coarse, false);
  assert.deepEqual(result.marks, [mark("added", 0, 1), mark("added", 10001, 10002)]);
});

test("large unchanged ends and straightforward insertion avoid the edit bound", () => {
  const text = "same\n".repeat(10000);
  const result = compare(text + "old\n" + text, text + "new\n" + text);
  assert.deepEqual(result.marks, [mark("changed", 10000, 10001)]);
  assert.equal(result.coarse, false);
  assert.equal(compare("", text).coarse, false);
});

test("newline-dense files use a whole-file coarse mark without long JS scans", () => {
  const text = "\n".repeat(1000000);
  const result = compare(text, text.slice(0, 500000) + "x" + text.slice(500000));
  assert.deepEqual(result, { marks: [mark("changed", 0, 1000001)], lines: 1000001, coarse: true });
  assert.deepEqual(markRange(text, result.marks[0]), { start: 0, end: text.length });
  assert.deepEqual(markRange(text, mark("deleted", 999999)), { start: 999999, end: 1000000 });
  assert.equal(nextMark(result.marks, text, 999999, 1), 0);
});

test("mark ranges use UTF-16 coordinates and clamp deletions to surviving lines", () => {
  const text = "😀\r\nlast\n";
  assert.deepEqual(markRange(text, mark("changed", 0, 1)), { start: 0, end: 4 });
  assert.deepEqual(markRange(text, mark("added", 1, 2)), { start: 4, end: 9 });
  assert.deepEqual(markRange(text, mark("deleted", 999)), { start: 9, end: 9 });
  assert.deepEqual(markRange("a\nb", mark("deleted", 2)), { start: 2, end: 3 });
  assert.deepEqual(markRange("", mark("deleted", 0)), { start: 0, end: 0 });
});

test("change navigation wraps in both directions and skips the current start", () => {
  const marks = [mark("changed", 0, 1), mark("added", 2, 3), mark("deleted", 4)];
  const text = "a\nb\nc\nd";
  assert.equal(nextMark(marks, text, 0, 1), 1);
  assert.equal(nextMark(marks, text, 7, 1), 0);
  assert.equal(nextMark(marks, text, 0, -1), 2);
  assert.equal(nextMark(marks, text, 6, -1), 1);
  assert.equal(nextMark([], text, 0, 1), -1);
});
