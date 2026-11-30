import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, writeFileSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import * as search from "./search.js";
import { saveRemote } from "./remote.js";

const opts = (o) => ({ query: "", cs: false, word: false, regex: false, ignored: false, include: "", exclude: "", replacing: false, to: "", ...o });

test("globs", () => {
  assert.deepEqual(search.globs("src, *.ts", false), ["**/src", "**/src/**", "**/*.ts", "**/*.ts/**"]);
  assert.deepEqual(search.globs("./docs/", false), ["/docs", "/docs/**"]);
  assert.deepEqual(search.globs("build", true), ["!**/build", "!**/build/**"]);
  assert.deepEqual(search.globs(" , .", false), []);
});

test("literal escapes glob characters and commas", () => {
  assert.equal(search.literal("a[1]/b,c*"), "a\\[1\\]/b?c\\*");
});

test("args follow the options", () => {
  const a = search.args(opts({ query: "foo", cs: true, word: true }));
  for (const f of ["--case-sensitive", "--word-regexp", "--fixed-strings"]) assert.ok(a.includes(f));
  assert.deepEqual(a.slice(-4), ["--regexp", "foo", "--", "./"]);
  const r = search.args(opts({ query: "x", regex: true, ignored: true, include: "src", replacing: true, to: "$1" }));
  assert.ok(r.includes("--no-ignore") && !r.includes("--fixed-strings"));
  assert.equal(r[r.indexOf("--replace") + 1], "$1");
  const lit = search.args(opts({ query: "x", replacing: true, to: "$1" }));
  assert.equal(lit[lit.indexOf("--replace") + 1], "$$1");
});

test("plain replacement fallback", () => {
  assert.equal(search.plain(opts({ replacing: true, to: "a$1", regex: true })), null);
  assert.equal(search.plain(opts({ replacing: true, to: "a$1" })), "a$1");
  assert.equal(search.plain(opts({ to: "x" })), null);
});

const SUMMARY = '{"data":{"elapsed_total":{"secs":0,"nanos":0},"stats":{}},"type":"summary"}\n';
const record = (path, line, text, subs) => JSON.stringify({ type: "match", data: { path: { text: path }, lines: { text }, line_number: line, submatches: subs } }) + "\n";

test("parse ripgrep JSON", () => {
  const out = record("./src/b.ts", 4, "  const foo = 1;\n", [{ match: { text: "foo" }, start: 8, end: 11, replacement: { text: "bar" } }])
    + record("./a.ts", 1, "é foo\n", [{ match: { text: "foo" }, start: 3, end: 6 }]) + SUMMARY;
  const got = search.parse(out, null);
  assert.equal(got.count, 2);
  assert.equal(got.capped, false);
  assert.deepEqual(got.files.map((f) => f.path), ["a.ts", "src/b.ts"]);
  const [a] = got.files[0].matches, [b] = got.files[1].matches;
  assert.deepEqual([b.line, b.start, b.end, b.hit, b.to], [4, 8, 11, "foo", "bar"]);
  assert.deepEqual([a.start, a.end, a.to], [2, 5, null]); // bytes → UTF-16
  assert.deepEqual(search.pieces(b), { before: "const ", shown: "foo", after: " = 1;" });
});

test("parse marks cut or capped answers", () => {
  const one = record("./a", 1, "x x\n", [{ match: { text: "x" }, start: 0, end: 1 }, { match: { text: "x" }, start: 2, end: 3 }]);
  assert.equal(search.parse(one).capped, true); // no summary
  const most = search.parse(one + SUMMARY, null, 1);
  assert.equal(most.count, 1);
  assert.equal(most.capped, true);
});

test("apply replaces in order and refuses stale text", () => {
  const edits = [
    { line: 2, start: 4, end: 7, hit: "foo", to: "baz", body: "bar foo" },
    { line: 1, start: 4, end: 7, hit: "foo", to: "", body: "one foo two" },
  ];
  assert.deepEqual(search.apply("one foo two\nbar foo\n", edits), { text: "one  two\nbar baz\n", count: 2 });
  assert.deepEqual(search.apply("﻿one foo two\nbar foo", edits), { text: "﻿one  two\nbar baz", count: 2 });
  assert.deepEqual(search.apply("one foo two\nbar foo!\n", edits), { stale: true }); // line changed
  assert.deepEqual(search.apply("one foo two\n", edits), { stale: true }); // line gone
  assert.deepEqual(search.apply("one foo two\n", [{ ...edits[1], to: null }]), { stale: true });
});

// The whole path against a real ripgrep and temp files only: search, then apply to the file.
test("ripgrep round trip and remote write on a temp folder", { skip: !rg() }, async () => {
  const dir = mkdtempSync(join(tmpdir(), "ranch-search-"));
  try {
    writeFileSync(join(dir, "a.txt"), "let fooBar = foo1;\r\nnaïve foo2\n");
    const o = opts({ query: "foo(\\d)", regex: true, replacing: true, to: "qux$1" });
    let out = "";
    try { out = execFileSync("rg", search.args(o), { cwd: dir, encoding: "utf8" }); } catch (e) { out = e.stdout; }
    const found = search.parse(out, search.plain(o));
    assert.equal(found.count, 2);
    const path = join(dir, found.files[0].path), text = readFileSync(path, "utf8");
    const done = search.apply(text, found.files[0].matches);
    assert.equal(done.text, "let fooBar = qux1;\r\nnaïve qux2\n");
    // The remote write ops.js uses: only over the text that was read.
    await saveRemote(shell, "box", path, done.text, text);
    assert.equal(readFileSync(path, "utf8"), done.text);
    await assert.rejects(saveRemote(shell, "box", path, "x", text), (e) => e.code === 73);
    assert.equal(readFileSync(path, "utf8"), done.text);
    assert.deepEqual(search.apply(done.text, found.files[0].matches), { stale: true }); // replacing twice is refused
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

function rg() {
  try { execFileSync("rg", ["--version"]); return true; } catch { return false; }
}

// exec() as Herdr's, run here.
function shell(command, args) {
  try { return { code: 0, stdout: execFileSync(command, args, { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }), stderr: "" }; }
  catch (e) { return { code: e.status, stdout: String(e.stdout ?? ""), stderr: String(e.stderr ?? "") }; }
}
