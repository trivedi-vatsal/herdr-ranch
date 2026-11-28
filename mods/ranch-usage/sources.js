// The sources, in the order the dialog shows them. A new source is a file in sources/ and a line
// here (docs/usage.md, "Adding a source"). Pure: the collector and the tests import it under node.

import claude from "./sources/claude.js";
import codex from "./sources/codex.js";
import cursor from "./sources/cursor.js";
import antigravity from "./sources/antigravity.js";

export const SOURCES = [claude, codex, cursor, antigravity];
// The sources with token history: run by the collector on every machine.
export const HISTORY = SOURCES.filter((s) => s.collect);
export const source = (id) => SOURCES.find((s) => s.id === id) ?? null;

// The collector as one script for `node -e`, here and on other machines: each source file (no
// imports, one `export default`) becomes a function returning its object.
export function bundle(sourceTexts, collectText) {
  const fns = sourceTexts.map((t) => `(() => {\n${t.replace(/^export default /m, "return ")}\n})()`);
  return `globalThis.USAGE_SOURCES = [${fns.join(",\n")}];\n${collectText}`;
}
