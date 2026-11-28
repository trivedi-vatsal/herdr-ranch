// history.py against a fake ~/.claude: what counts as a session, a prompt and a title.
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, mkdirSync, writeFileSync, existsSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const home = mkdtempSync(join(tmpdir(), "ranch-history-"));
after(() => rmSync(home, { recursive: true }));
const project = join(home, ".claude", "projects", "-proj");
mkdirSync(join(project, "abc", "subagents"), { recursive: true });
const at = (s) => `2026-01-01T00:00:${String(s).padStart(2, "0")}Z`;
const rec = (type, content, s, extra = {}) => ({ type, cwd: "/proj", timestamp: at(s), message: { content }, ...extra });
const lines = [
  rec("user", "<command-name>/clear</command-name>", 1),
  rec("user", [{ type: "text", text: "<ide_selection>x</ide_selection>" }, { type: "text", text: "Fix the login bug" }], 2),
  rec("assistant", [{ type: "text", text: "On it." }, { type: "tool_use", name: "Bash", input: { command: "npm  test" } }], 3),
  rec("assistant", [{ type: "tool_use", name: "Read", input: { file_path: "/proj/a.js" } }], 4),
  rec("user", [{ type: "tool_result", content: "ok" }], 5),
  rec("user", "Caveat: injected", 6),
  rec("user", "meta", 7, { isMeta: true }),
  rec("user", "side", 8, { isSidechain: true }),
  rec("user", "Thanks", 9),
  { type: "ai-title", aiTitle: "Login fix" },
];
writeFileSync(join(project, "abc.jsonl"), lines.map((l) => JSON.stringify(l)).join("\n") + "\n{truncated");
writeFileSync(join(project, "empty.jsonl"), JSON.stringify(rec("user", "<system-reminder>", 1)) + "\n");
writeFileSync(join(project, "abc", "subagents", "agent-1.jsonl"), JSON.stringify(rec("user", "sub", 1)) + "\n");

const py = (...args) => JSON.parse(execFileSync("python3", [new URL("./history.py", import.meta.url).pathname, ...args], { env: { ...process.env, HOME: home } }));

test("list: one entry per transcript with a typed prompt, cached", () => {
  const sessions = py("list");
  assert.deepEqual(sessions, [{
    id: "abc", file: join(project, "abc.jsonl"), cwd: "/proj", title: "Login fix", turns: 2,
    created: Date.parse(at(1)), updated: Date.parse(at(9)),
  }]);
  assert.ok(existsSync(join(home, ".cache", "ranch-history", "index.json")));
  assert.deepEqual(py("list"), sessions, "a cached read gives the same answer");
});

test("show: typed text, replies, tool bursts merged", () => {
  const { total, messages } = py("show", join(project, "abc.jsonl"));
  assert.equal(total, 4);
  assert.deepEqual(messages.map((m) => [m.role, m.text]), [
    ["user", "Fix the login bug"],
    ["assistant", "On it."],
    ["tool", "Bash · npm test\nRead · /proj/a.js"],
    ["user", "Thanks"],
  ]);
});
