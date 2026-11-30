import { test } from "node:test";
import assert from "node:assert/strict";
import { tabLabel, fileTabName } from "./names.js";

const claude = { name: "Claude", key: "claude", agent: true };
const lead = (title) => ({ program: claude, title, terminal: "t1" });

test("tab labels", () => {
  assert.equal(tabLabel({ named: false }, null), "Terminal");
  assert.equal(tabLabel({ named: false }, { program: { name: "vim" } }), "vim");
  assert.equal(tabLabel({ named: true, name: "mine" }, lead("✳ Fix login")), "mine");
  assert.equal(tabLabel({ named: true, name: "Claude" }, lead("✳ Fix login")), "Fix login");
  assert.equal(tabLabel({ named: false }, lead("[ ! ] (draft) notes")), "(draft) notes");
  for (const dull of ["✳ ~/code/app", "/tmp", "me@box", "Claude", "claude", "t1", "✳ "]) assert.equal(tabLabel({ named: false }, lead(dull)), "Claude", dull);
});

test("file tab names", () => {
  assert.equal(fileTabName("/a/src/app.ts"), "app.ts");
  assert.equal(fileTabName("/a/plans/rewrite-all/PLAN.md"), "rewrite-all · PLAN");
  assert.equal(fileTabName("TASKS.md"), "TASKS.md");
  assert.equal(fileTabName("/a/MYPLAN.md"), "MYPLAN.md");
});
