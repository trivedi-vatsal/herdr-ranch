import test from "node:test";
import assert from "node:assert/strict";
import { lineEdit } from "./lines.js";

function apply(command, text, selection, path = "/a.js") {
  const edit = lineEdit(command, path, text, selection);
  return edit && { text: text.slice(0, edit.range.start) + edit.text + text.slice(edit.range.end), selection: edit.selection };
}

test("move lines preserves EOF newline, CRLF, and relative Unicode selection", () => {
  const source = "first\r\n😀abc\r\nlast\r\n";
  const up = apply("move-line-up", source, { start: 9, end: 11 });
  assert.deepEqual(up, { text: "😀abc\r\nfirst\r\nlast\r\n", selection: { start: 2, end: 4 } });
  assert.deepEqual(apply("move-line-down", up.text, up.selection), { text: source, selection: { start: 9, end: 11 } });
  assert.equal(apply("move-line-up", source, { start: 0, end: 0 }), null);
  assert.equal(apply("move-line-down", source, { start: source.length, end: source.length }), null);
});

test("whole-line selection excludes the next line and moves an unterminated last line", () => {
  assert.deepEqual(apply("move-line-down", "a\nb\nc", { start: 0, end: 2 }), { text: "b\na\nc", selection: { start: 2, end: 4 } });
  assert.deepEqual(apply("move-line-up", "a\nb", { start: 2, end: 3 }), { text: "b\na", selection: { start: 0, end: 1 } });
  assert.deepEqual(apply("move-line-down", "a\nb", { start: 0, end: 2 }), { text: "b\na", selection: { start: 2, end: 3 } });
});

test("moving a multi-line block keeps its partial selection", () => {
  assert.deepEqual(apply("move-line-up", "aa\nbbb\ncccc\nd", { start: 4, end: 9 }), {
    text: "bbb\ncccc\naa\nd", selection: { start: 1, end: 6 },
  });
});

test("blank lines stay movable at EOF and repeated moves restore text and caret", () => {
  for (const eol of ["\n", "\r\n"]) {
    const original = "a" + eol + eol + "b";
    const selection = { start: 1 + eol.length, end: 1 + eol.length };
    const down = apply("move-line-down", original, selection);
    assert.deepEqual(down, { text: "a" + eol + "b" + eol, selection: { start: original.length, end: original.length } });
    assert.deepEqual(apply("move-line-up", down.text, down.selection), { text: original, selection });
  }
  const down = apply("move-line-down", "a\n\nb", { start: 0, end: 3 });
  assert.deepEqual(down, { text: "b\na\n", selection: { start: 2, end: 4 } });
  assert.deepEqual(apply("move-line-up", down.text, down.selection), { text: "a\n\nb", selection: { start: 0, end: 3 } });
  assert.deepEqual(apply("duplicate-line", "a\n", { start: 2, end: 2 }), { text: "a\n\n", selection: { start: 3, end: 3 } });
  assert.deepEqual(apply("duplicate-line", "a\n", { start: 0, end: 2 }), { text: "a\n\na\n", selection: { start: 3, end: 5 } });
  assert.equal(apply("toggle-comment", "a\n", { start: 2, end: 2 }), null);
});

test("duplicate lines preserves line endings and selects the new copy at the same columns", () => {
  assert.deepEqual(apply("duplicate-line", "a\r\nb\r\n", { start: 3, end: 4 }), { text: "a\r\nb\r\nb\r\n", selection: { start: 6, end: 7 } });
  assert.deepEqual(apply("duplicate-line", "a\nb", { start: 2, end: 3 }), { text: "a\nb\nb", selection: { start: 4, end: 5 } });
  assert.deepEqual(apply("duplicate-line", "a\nb\nc", { start: 0, end: 4 }), { text: "a\nb\na\nb\nc", selection: { start: 4, end: 8 } });
  assert.deepEqual(apply("duplicate-line", "", { start: 0, end: 0 }), { text: "\n", selection: { start: 1, end: 1 } });
});

test("line comments skip blank lines and preserve indentation, CRLF and cursor", () => {
  const text = "  alpha\r\n\r\n\tbeta\r\n";
  const commented = apply("toggle-comment", text, { start: 2, end: 16 });
  assert.equal(commented.text, "  // alpha\r\n\r\n\t// beta\r\n");
  assert.equal(commented.selection.start, 5);
  assert.deepEqual(apply("toggle-comment", commented.text, commented.selection), { text, selection: { start: 2, end: 16 } });
  assert.deepEqual(apply("toggle-comment", "  a", { start: 3, end: 3 }, "/x.py"), { text: "  # a", selection: { start: 5, end: 5 } });
});

test("comments handle mixed commented lines, compact markers, and column-zero endpoints", () => {
  assert.equal(apply("toggle-comment", "// a\nb\nc", { start: 0, end: 7 }).text, "// // a\n// b\nc");
  assert.equal(apply("toggle-comment", "//a\n// b", { start: 0, end: 8 }).text, "a\nb");
  assert.equal(apply("toggle-comment", "one\ntwo", { start: 0, end: 4 }, "/x.sql").text, "-- one\ntwo");
});

test("block comments toggle per line and refuse nesting or unsafe closing delimiters", () => {
  for (const [path, open, close] of [["/x.md", "<!--", "-->"], ["/x.css", "/*", "*/"]]) {
    const original = "  one\n  two";
    const first = apply("toggle-comment", original, { start: 2, end: 11 }, path);
    assert.equal(first.text, `  ${open} one ${close}\n  ${open} two ${close}`);
    assert.equal(apply("toggle-comment", first.text, first.selection, path).text, original);
    assert.equal(apply("toggle-comment", `unsafe ${close} content`, { start: 0, end: 0 }, path), null);
    assert.deepEqual(apply("toggle-comment", `${open} ${close}`, { start: 0, end: open.length + close.length + 1 }, path), {
      text: "", selection: { start: 0, end: 0 },
    });
    assert.equal(apply("toggle-comment", `${open}${close}`, { start: 0, end: 0 }, path).text, "");
  }
});

test("unknown syntax, blank comments, and unknown commands do nothing", () => {
  for (const path of ["/x.json", "/x.txt", "/x.unknown"]) assert.equal(apply("toggle-comment", "hello", { start: 0, end: 0 }, path), null);
  assert.equal(apply("toggle-comment", " \t\n", { start: 0, end: 3 }), null);
  assert.equal(apply("unknown", "hello", { start: 0, end: 0 }), null);
  assert.equal(apply("toggle-comment", "target", { start: 0, end: 0 }, "/Makefile").text, "# target");
  assert.equal(apply("toggle-comment", "a\rb", { start: 0, end: 0 }).text, "// a\rb");
});
