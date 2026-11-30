import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import * as match from "./match.js";

const top = (ix, terms, recent) => ix.paths[match.rank(ix, terms, match.SHOWN, recent).rows[0]];

test("parse strips line and column", () => {
  assert.deepEqual(match.parse("main.js:12"), { terms: ["main.js"], line: 12, column: null });
  assert.deepEqual(match.parse(" A  ./b:3:7 "), { terms: ["a", "b"], line: 3, column: 7 });
  assert.deepEqual(match.parse("foo:"), { terms: ["foo"], line: null, column: null });
  assert.deepEqual(match.parse(":12"), { terms: [], line: 12, column: null });
});

test("read finds the root and spots a cut answer", () => {
  const got = match.read("/repo\nsrc\n./a.js\n./b.ts\n\n", "/Users/me/repo/src");
  assert.deepEqual(got, { root: "/Users/me/repo", paths: ["a.js", "b.ts"], cut: false });
  assert.deepEqual(match.read("\n\n./x\n\n", "/tmp/d"), { root: "/tmp/d", paths: ["x"], cut: false });
  assert.deepEqual(match.read("/r\n\n./a\n./b\n./hal", "/r").paths, ["a", "b"]);
  assert.equal(match.read("/r\n\n./a\n./b\n./c\n\n", "/r", 2).cut, true);
});

test("rank: name beats folder beats letters", () => {
  const ix = match.index(["docs/readme.md", "src/git-panel/main.js", "src/main/index.js", "src/domain.js"]);
  assert.equal(top(ix, ["main", "git"]), "src/git-panel/main.js");
  assert.equal(top(ix, ["main.js"]), "src/git-panel/main.js");
  assert.equal(top(ix, ["gp", "main"]), "src/git-panel/main.js");
  assert.equal(top(ix, ["main/"]), "src/main/index.js");
  assert.equal(match.rank(ix, ["zzz"]).total, 0);
  assert.equal(match.rank(ix, []).total, 4);
});

test("rank: recent wins ties only", () => {
  const ix = match.index(["a/util.js", "b/util.js"]);
  assert.equal(top(ix, ["util"]), "a/util.js");
  assert.equal(top(ix, ["util"], new Set(["b/util.js"])), "b/util.js");
});

test("rank keeps the best of many", () => {
  const paths = Array.from({ length: 300 }, (_, i) => `dir${i}/file${i}.txt`);
  const { rows, total } = match.rank(match.index(paths), ["file1"], 10);
  const ix = match.index(paths), want = paths.filter((p) => match.rank(match.index([p]), ["file1"]).total).length;
  assert.equal(total, want);
  assert.equal(ix.paths[match.rank(ix, ["file1"], 10).rows[0]], "dir1/file1.txt");
  assert.equal(rows.length, 10);
});

test("pieces marks name hits", () => {
  const ix = match.index(["src/main.js"]);
  assert.deepEqual(match.pieces(ix, 0, ["main"]), [{ text: "main", hit: true }, { text: ".js", hit: false }]);
});

test("pattern is safe for ripgrep", { skip: !rg() }, () => {
  assert.equal(match.pattern("a*b"), "a.*\\x{2a}.*b");
  const out = execFileSync("rg", ["--ignore-case", "--regexp", match.pattern("a(b"), "-"], { input: "xa(yb\nab\n", encoding: "utf8" });
  assert.equal(out, "xa(yb\n");
});

function rg() {
  try { execFileSync("rg", ["--version"]); return true; } catch { return false; }
}
