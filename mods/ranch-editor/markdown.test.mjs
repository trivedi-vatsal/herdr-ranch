import test from "node:test";
import assert from "node:assert/strict";
import { markdownEdit, continueList } from "./markdown.js";

const range = (start, end = start) => ({ start, end });
function apply(text, change) {
  assert.ok(change);
  return text.slice(0, change.range.start) + change.text + text.slice(change.range.end);
}

test("inline Markdown wraps and toggles UTF-16 selections, retaining their contents", () => {
  for (const [command, marker] of [["bold", "**"], ["italic", "*"], ["strikethrough", "~~"]]) {
    const source = "a😀b", change = markdownEdit(command, source, range(1, 3));
    const wrapped = apply(source, change);
    assert.equal(wrapped, `a${marker}😀${marker}b`);
    assert.equal(wrapped.slice(change.selection.start, change.selection.end), "😀");
    assert.equal(apply(wrapped, markdownEdit(command, wrapped, change.selection)), source);
    assert.equal(apply(`${marker}word${marker}`, markdownEdit(command, `${marker}word${marker}`, range(0, marker.length * 2 + 4))), "word");
  }
  const empty = markdownEdit("bold", "", range(0));
  assert.equal(empty.text, "****");
  assert.deepEqual(empty.selection, range(2));
});

test("italic preserves existing bold and toggles nested emphasis", () => {
  const source = "**word**";
  const change = markdownEdit("italic", source, range(2, 6));
  const next = apply(source, change);
  assert.equal(next, "***word***");
  assert.equal(apply(next, markdownEdit("italic", next, change.selection)), source);
  assert.equal(apply(source, markdownEdit("italic", source, range(0, source.length))), "***word***");
});

test("code chooses safe delimiters and padding and toggles without losing literal backticks", () => {
  for (const source of ["hello", "a`b", "`edge", "edge`", "`a``b", " padded ", "   "]) {
    const change = markdownEdit("code", source, range(0, source.length));
    const next = apply(source, change);
    assert.equal(next.slice(change.selection.start, change.selection.end), source);
    if (source.startsWith("`") || source.endsWith("`")) assert.match(next, /^`{2,} /);
    assert.equal(apply(next, markdownEdit("code", next, change.selection)), source);
  }
  assert.equal(apply("`word`", markdownEdit("code", "`word`", range(0, 6))), "word");
  const many = "a`".repeat(100000);
  assert.ok(markdownEdit("code", many, range(0, many.length)).text.startsWith("`` "));
});

test("links select the URL for selected labels and the label at an empty cursor", () => {
  const linked = markdownEdit("link", "😀", range(0, 2));
  assert.equal(linked.text, "[😀](url)");
  assert.equal(linked.text.slice(linked.selection.start, linked.selection.end), "url");
  const empty = markdownEdit("link", "", range(0));
  assert.equal(empty.text.slice(empty.selection.start, empty.selection.end), "text");
  assert.equal(markdownEdit("unknown", "text", range(0)), null);
});

test("list formatting preserves indent and CRLF, and excludes a following line at column zero", () => {
  const source = "  alpha\r\n\tbeta\r\ngamma";
  const selection = range(2, source.indexOf("gamma"));
  const bullet = markdownEdit("bullets", source, selection);
  const next = apply(source, bullet);
  assert.equal(next, "  - alpha\r\n\t- beta\r\ngamma");
  assert.equal(apply(next, markdownEdit("bullets", next, bullet.selection)), source);
  assert.equal(apply(source, markdownEdit("numbers", source, selection)), "  1. alpha\r\n\t2. beta\r\ngamma");
  assert.equal(apply("", markdownEdit("bullets", "", range(0))), "- ");
  assert.equal(apply("\nnext", markdownEdit("bullets", "\nnext", range(0))), "- \nnext");
});

test("tasks convert list styles, tick on the next command, and untick again", () => {
  const source = "1. first\n- second";
  const unchecked = markdownEdit("tasks", source, range(0, source.length));
  const next = apply(source, unchecked);
  assert.equal(next, "- [ ] first\n- [ ] second");
  const checked = apply(next, markdownEdit("tasks", next, range(0, next.length)));
  assert.equal(checked, "- [x] first\n- [x] second");
  assert.equal(apply(checked, markdownEdit("tasks", checked, range(0, checked.length))), next);
  assert.equal(apply(checked, markdownEdit("bullets", checked, range(0, checked.length))), "- first\n- second");
});

test("Enter continues bullets/tasks and uses native indentation without duplicating it", () => {
  for (const [source, expected] of [["- first\n", "- first\n- "], ["  + first\n  ", "  + first\n  + "], ["\t* [x] done\n\t", "\t* [x] done\n\t* [ ] "], ["- 😀\nrest", "- 😀\n- rest"]]) {
    const caret = source.indexOf("\n") + 1 + (/^[ \t]*/.exec(source.slice(source.indexOf("\n") + 1))[0].length);
    const change = continueList(source, range(caret));
    assert.equal(apply(source, change), expected);
    assert.equal(change.selection.start, change.selection.end);
  }
});

test("Enter ends an empty list item and preserves CRLF and indentation", () => {
  for (const [source, expected] of [["- item\n- \n", "- item\n\n"], ["  - [ ] \r\n  ", "  \r\n  "], ["1. \n", "\n"]]) {
    assert.equal(apply(source, continueList(source, range(source.length))), expected);
  }
  const source = "  - first\r\n  ";
  assert.equal(apply(source, continueList(source, range(source.length))), "  - first\r\n  - ");
});

test("Enter renumbers later siblings, preserves nested lists, and keeps all-ones style", () => {
  const source = "1. first\n\n2. second\n  - nested\n3. third\nend";
  assert.equal(apply(source, continueList(source, range(9))), "1. first\n2. \n3. second\n  - nested\n4. third\nend");
  const ones = "1. first\n\n1. second\n1. third";
  assert.equal(apply(ones, continueList(ones, range(9))), "1. first\n1. \n1. second\n1. third");
  const last = "1. first\n1. second\n";
  assert.equal(apply(last, continueList(last, range(last.length))), last + "1. ");
  const crlf = "8) first\r\n\r\n9) second\r\n";
  assert.equal(apply(crlf, continueList(crlf, range(10))), "8) first\r\n9) \r\n10) second\r\n");
});

test("Enter leaves ordinary paragraphs, selections and fenced code alone", () => {
  for (const source of ["paragraph\n", "```md\n- item\n", "~~~~\n1. item\n", "", "\n"]) assert.equal(continueList(source, range(source.length)), null);
  assert.equal(continueList("- item\nxx", range(8)), null);
  assert.equal(continueList("- item\n", range(0, 7)), null);
  const closed = "```\n- code\n```\n- item\n";
  assert.equal(apply(closed, continueList(closed, range(closed.length))), closed + "- ");
});
