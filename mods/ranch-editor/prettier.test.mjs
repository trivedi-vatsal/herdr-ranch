import assert from "node:assert/strict";
import test from "node:test";
import { clampSize, DEFAULT_SIZE, editorSize, prettierKinds, PRETTIER_KINDS } from "./prettier.js";

test("prettierKinds matches known extensions", () => {
  for (const path of ["a.ts", "b.tsx", "c.mjs", "d.json", "e.md", "f.yaml", "g.css", "h.vue"]) {
    assert.ok(prettierKinds(path), path);
    assert.ok(PRETTIER_KINDS.test(path), path);
  }
  for (const path of ["readme.txt", "image.png", "Cargo.toml", "main.go"]) assert.ok(!prettierKinds(path), path);
});

test("editorSize reads shared value with bounds", () => {
  const shared = (key) => ({ "ranch-editor.size": "16" }[key]);
  assert.equal(editorSize(shared), 16);
  assert.equal(editorSize(() => "7"), DEFAULT_SIZE);
  assert.equal(editorSize(() => "40"), 13);
  assert.equal(editorSize(() => null), 13);
});

test("clampSize stays within 8..32", () => {
  assert.equal(clampSize(13), 13);
  assert.equal(clampSize(7), 8);
  assert.equal(clampSize(100), 32);
});