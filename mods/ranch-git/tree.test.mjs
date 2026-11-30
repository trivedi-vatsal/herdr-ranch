import { test } from "node:test";
import assert from "node:assert/strict";
import { rows } from "./tree.js";

const show = (r) => r.map((x) => `${"  ".repeat(x.depth)}${x.dir ? `${x.open ? "v" : ">"} ${x.name} (${x.count})` : x.file.path}`);

test("folders first, single-folder chains joined, folded folders hide their files", () => {
  const files = ["README.md", "src/app/main.js", "src/app/ui/a.js", "src/lib.js", "docs/x/y/z.md"].map((path) => ({ path }));
  assert.deepEqual(show(rows(files)), [
    "v docs/x/y (1)", "  docs/x/y/z.md",
    "v src (3)", "  v app (2)", "    v ui (1)", "      src/app/ui/a.js", "    src/app/main.js", "  src/lib.js",
    "README.md",
  ]);
  assert.deepEqual(show(rows(files, (p) => p === "src/app")), [
    "v docs/x/y (1)", "  docs/x/y/z.md", "v src (3)", "  > app (2)", "  src/lib.js", "README.md",
  ]);
});
