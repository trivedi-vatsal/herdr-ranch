import test from "node:test";
import assert from "node:assert/strict";
import { Document, selection, matches, replaceText, indentation, language, wordAt, nextOccurrence } from "./document.js";

test("clean files follow disk; drafts require an explicit conflict decision", () => {
  const d = new Document("/file");
  d.take("old");
  d.take("new");
  assert.equal(d.text, "new");
  d.text = "mine";
  d.take("theirs");
  assert.equal(d.text, "mine");
  assert.equal(d.base, "new");
  assert.equal(d.conflict, true);
  d.resolve(true);
  assert.equal(d.base, "theirs");
  assert.equal(d.dirty, true);
  d.take("another");
  d.resolve(false);
  assert.equal(d.text, "another");
  assert.equal(d.dirty, false);
});

test("deleted files conflict with drafts and can be recreated with a null base", async () => {
  const d = new Document("/file");
  d.take("old"); d.text = "mine"; d.take(null);
  assert.equal(d.conflict, true);
  assert.equal(await d.save(() => assert.fail("must not write a conflict")), false);
  d.resolve(true);
  await d.save(async (path, text, base) => assert.deepEqual([path, text, base], ["/file", "mine", null]));
  assert.equal(d.dirty, false);
});

test("restored drafts remain dirty during loading and detect an intervening disk change", () => {
  const source = new Document("/file");
  source.take("old"); source.text = "draft"; source.wrap = false;
  const d = new Document("/file", null, JSON.parse(JSON.stringify(source.snapshot())));
  assert.equal(d.dirty, true);
  assert.equal(d.loaded, false);
  assert.equal(d.wrap, false);
  d.take("new");
  assert.equal(d.text, "draft");
  assert.equal(d.disk, "new");
});

test("failed compare-and-write preserves the base and draft", async () => {
  const d = new Document("/file");
  d.take("old"); d.text = "draft";
  await assert.rejects(d.save(async () => { throw new Error("stale"); }), /stale/);
  assert.equal(d.text, "draft");
  assert.equal(d.base, "old");
  assert.equal(d.dirty, true);
});

test("typing during a save stays dirty against the snapshot actually saved", async () => {
  const d = new Document("/file");
  d.take("old"); d.text = "first";
  let finish;
  const saving = d.save(async (_p, text, base) => {
    assert.equal(text, "first"); assert.equal(base, "old");
    await new Promise((resolve) => { finish = resolve; });
  });
  d.text = "second"; finish(); await saving;
  assert.equal(d.text, "second");
  assert.equal(d.base, "first");
  assert.equal(d.dirty, true);
});

test("undecodable and potentially truncated text cannot be saved on any machine", async () => {
  for (const [on, text] of [[null, "binary\0"], [null, "\ufffd"], [null, "a".repeat(1048576)], ["server", "binary\0"], ["server", "\ufffd"], ["server", "a".repeat(1048576)]]) {
    const d = new Document("/file", on); d.take(text);
    assert.equal(d.readonly, true);
    assert.equal(await d.save(() => assert.fail("must not write")), false);
  }
  const unread = new Document("/file");
  assert.equal(await unread.save(() => assert.fail("must not write an unread file")), false);
});

test("remote text uses the same snapshot and conflict protection as local text", async () => {
  const d = new Document("/remote/file", "server");
  d.take("old");
  assert.equal(d.readonly, false);
  d.text = "new";
  await d.save(async (path, text, expected) => assert.deepEqual([path, text, expected], ["/remote/file", "new", "old"]));
  assert.equal(d.dirty, false);
  d.text = "draft"; d.take("external");
  assert.equal(await d.save(() => assert.fail("must not write a conflict")), false);
  assert.equal(d.text, "draft");
});

test("selection clamps lines and UTF-16 columns, including CRLF and empty lines", () => {
  const text = "a\r\n😀xyz\n\nlast";
  assert.deepEqual(selection(text, { line: 2, start: 2, end: 99 }), { start: 5, end: 8 });
  assert.deepEqual(selection(text, { line: -5, start: -1 }), { start: 0, end: 0 });
  assert.deepEqual(selection(text, { line: 99, start: 99 }), { start: text.length, end: text.length });
  assert.deepEqual(selection(text, { line: 3, start: 1 }), { start: 9, end: 9 });
});

test("literal searches do not overlap, interpret regex syntax, or loop on empty queries", () => {
  assert.deepEqual(matches("aaaa", "aa"), [{ start: 0, end: 2 }, { start: 2, end: 4 }]);
  assert.deepEqual(matches("a.b", "."), [{ start: 1, end: 2 }]);
  assert.deepEqual(matches("abc", ""), []);
  assert.equal(matches("a".repeat(20000), "a").length, 10000);
});

test("indentation and language follow the file", () => {
  assert.deepEqual(indentation("/Makefile", "target:\n\techo hi"), { tab_size: 4, hard_tabs: true });
  assert.deepEqual(indentation("a.py", "def f():\n    if x:\n        f()\n    return"), { tab_size: 4, hard_tabs: false });
  assert.deepEqual(indentation("a.js", "if (x) {\n\tx();\n}"), { tab_size: 4, hard_tabs: true });
  assert.deepEqual(indentation("empty", ""), { tab_size: 2, hard_tabs: false });
  assert.equal(language("TASKS.md"), "markdown");
});

test("case controls preserve original UTF-16 coordinates for literal and regex search", () => {
  assert.deepEqual(matches("Cat cat CAT", "cat"), [{ start: 4, end: 7 }]);
  assert.deepEqual(matches("Cat cat CAT", "cat", { caseSensitive: false }), [
    { start: 0, end: 3 }, { start: 4, end: 7 }, { start: 8, end: 11 },
  ]);
  assert.deepEqual(matches("😀A.B a.b", "a.b", { caseSensitive: false }), [{ start: 2, end: 5 }, { start: 6, end: 9 }]);
  assert.deepEqual(matches("a[\\]$", "[\\]$"), [{ start: 1, end: 5 }]);
  assert.deepEqual(matches("x1 X22", "x\\d+", { regex: true, caseSensitive: false }), [{ start: 0, end: 2 }, { start: 3, end: 6 }]);
});

test("regex supports multiline anchors and zero-width matches without splitting emoji", () => {
  const regex = { regex: true };
  assert.deepEqual(matches("😀x", "(?=.)|$", regex), [{ start: 0, end: 0 }, { start: 2, end: 2 }, { start: 3, end: 3 }]);
  assert.deepEqual(matches("one\ntwo\n", "^", regex), [{ start: 0, end: 0 }, { start: 4, end: 4 }, { start: 8, end: 8 }]);
  assert.deepEqual(matches("", "^$", regex), [{ start: 0, end: 0 }]);
  assert.throws(() => matches("abc", "[", regex), SyntaxError);
  assert.deepEqual(matches("abc", "", regex), []);
});

test("replace all respects case and literal dollars, including matches beyond the navigation cap", () => {
  assert.equal(replaceText("Cat cat", "cat", "$&", { caseSensitive: false }), "$& $&");
  assert.equal(replaceText("a.b aXb", "a.b", "!"), "! aXb");
  assert.equal(replaceText("a".repeat(10005), "a", "b"), "b".repeat(10005));
  assert.equal(replaceText("abc", "", "!", { regex: true }), "abc");
});

test("regex replacement expands captures and original context for all or one chosen match", () => {
  const regex = { regex: true };
  assert.equal(replaceText("one:1 two:22", "(?<key>\\w+):(\\d+)", "$2=$<key>", regex), "1=one 22=two");
  assert.equal(replaceText("a1 b2", "([a-z])(\\d)", "$2$1", regex, { start: 3, end: 5 }), "a1 2b");
  assert.equal(replaceText("abc", "b", "[$`][$&][$'][$$]", regex, { start: 1, end: 2 }), "a[a][b][c][$]c");
  assert.equal(replaceText("😀x", "(?=.)|$", "|", regex), "|😀|x|");
  assert.equal(replaceText("😀x", "$", "!", regex, { start: 3, end: 3 }), "😀x!");
});

test("next occurrence selects the caret's word, then later copies of the selection with wraparound", () => {
  const text = "foo bar foo_x foo\nbaz foo";
  assert.deepEqual(nextOccurrence(text, { start: 1, end: 1 }), { start: 0, end: 3 });
  assert.deepEqual(nextOccurrence(text, { start: 3, end: 3 }), { start: 0, end: 3 });
  assert.deepEqual(nextOccurrence(text, { start: 0, end: 3 }), { start: 8, end: 11 });
  assert.deepEqual(nextOccurrence(text, { start: 8, end: 11 }), { start: 14, end: 17 });
  assert.deepEqual(nextOccurrence(text, { start: 22, end: 25 }), { start: 0, end: 3 });
  assert.deepEqual(nextOccurrence(text, { start: 3, end: 0 }), { start: 8, end: 11 });
  assert.equal(nextOccurrence(text, { start: 4, end: 7 }), null);
  assert.equal(nextOccurrence("a  b", { start: 2, end: 2 }), null);
  assert.equal(nextOccurrence("", { start: 0, end: 0 }), null);
});

test("next occurrence is literal and case-sensitive, and finds text across lines", () => {
  assert.deepEqual(nextOccurrence("a.b axb a.b", { start: 0, end: 3 }), { start: 8, end: 11 });
  assert.equal(nextOccurrence("Foo foo", { start: 0, end: 3 }), null);
  assert.deepEqual(nextOccurrence("x\ny x\ny", { start: 0, end: 3 }), { start: 4, end: 7 });
  assert.deepEqual(wordAt("héllo wörld", 8), { start: 6, end: 11 });
  assert.deepEqual(wordAt("a b", 99), { start: 2, end: 3 });
  assert.equal(wordAt("a b ", 99), null);
});
