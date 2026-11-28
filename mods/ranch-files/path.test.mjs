import { test } from "node:test";
import assert from "node:assert/strict";
import { join, parent, base, within, nameError, copyName } from "./path.js";

test("join parent base within", () => {
  assert.equal(join("", "a"), "a");
  assert.equal(join("src", "a.ts"), "src/a.ts");
  assert.equal(parent("a/b/c"), "a/b");
  assert.equal(parent("file"), "");
  assert.equal(base("a/b/c"), "c");
  assert.equal(within("a/b", "a"), true);
  assert.equal(within("a", "a/b"), false);
});

test("nameError", () => {
  assert.equal(nameError(""), "");
  assert.equal(nameError("ok"), null);
  assert.equal(nameError("."), "That name is reserved");
  assert.equal(nameError("a/b"), "A name can't contain a slash");
});

test("copyName", () => {
  assert.deepEqual(copyName("notes.md", false), { stem: "notes", ext: ".md", n: 1 });
  assert.deepEqual(copyName("notes copy.md", false), { stem: "notes", ext: ".md", n: 2 });
  assert.deepEqual(copyName(".git", true), { stem: ".git", ext: "", n: 1 });
});