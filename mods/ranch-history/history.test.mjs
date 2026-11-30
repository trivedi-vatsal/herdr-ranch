// history.py against a fake home: what counts as a session, a prompt and a title.
// The Codex records are trimmed copies of a recorded ~/.codex/sessions rollout.
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, mkdirSync, writeFileSync, existsSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const home = mkdtempSync(join(tmpdir(), "ranch-history-"));
after(() => rmSync(home, { recursive: true }));
const at = (s) => `2026-01-01T00:00:${String(s).padStart(2, "0")}Z`;
const jsonl = (path, lines, tail = "") => writeFileSync(path, lines.map((l) => JSON.stringify(l)).join("\n") + "\n" + tail);

// Claude Code
const project = join(home, ".claude", "projects", "-proj");
mkdirSync(join(project, "abc", "subagents"), { recursive: true });
const rec = (type, content, s, extra = {}) => ({ type, cwd: "/proj", timestamp: at(s), message: { content }, ...extra });
jsonl(join(project, "abc.jsonl"), [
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
], "{truncated");
jsonl(join(project, "empty.jsonl"), [rec("user", "<system-reminder>", 1)]);
jsonl(join(project, "abc", "subagents", "agent-1.jsonl"), [rec("user", "sub", 1)]);

// Codex
const day = join(home, ".codex", "sessions", "2026", "01", "01");
mkdirSync(day, { recursive: true });
const item = (s, payload) => ({ timestamp: at(s), type: "response_item", payload });
const meta = (s, id, source) => ({ timestamp: at(s), type: "session_meta", payload: { id, session_id: id, timestamp: at(s), cwd: "/repo", source, originator: "codex_vscode" } });
const say = (role, text) => ({ type: "message", role, content: [{ type: role === "assistant" ? "output_text" : "input_text", text }] });
const codexFile = join(day, "rollout-2026-01-01T00-00-10-0001.jsonl");
jsonl(codexFile, [
  meta(10, "0001", "vscode"),
  item(11, say("developer", "You are Codex")),
  item(11, say("user", "<environment_context>\n  <cwd>/repo</cwd>\n</environment_context>")),
  item(12, say("user", "Start the plan")),
  item(13, { type: "reasoning", summary: [] }),
  item(14, say("assistant", "Reading it.")),
  item(15, { type: "custom_tool_call", name: "exec", input: 'text(await tools.exec_command({cmd:"cat PLAN.md"}))' }),
  item(16, { type: "custom_tool_call_output", output: "..." }),
  item(17, { type: "function_call", name: "exec_command", arguments: JSON.stringify({ cmd: "git  status" }) }),
  { timestamp: at(18), type: "event_msg", payload: { type: "token_count" } },
]);
jsonl(join(day, "rollout-2026-01-01T00-00-20-0002.jsonl"), [
  meta(20, "0002", { subagent: { thread_spawn: { parent_thread_id: "0001" } } }),
  meta(20, "0001", "vscode"),
  item(21, say("user", "Review the diff")),
]);
jsonl(join(home, ".codex", "session_index.jsonl"), [
  { id: "0001", thread_name: "Old name" },
  { id: "0001", thread_name: "Plan kickoff" },
]);

const py = (...args) => JSON.parse(execFileSync("python3", [new URL("./history.py", import.meta.url).pathname, ...args], { env: { ...process.env, HOME: home } }));

test("list: one entry per transcript with a typed prompt, newest first, cached", () => {
  const sessions = py("list");
  assert.deepEqual(sessions, [
    { agent: "codex", id: "0001", file: codexFile, cwd: "/repo", title: "Plan kickoff", turns: 1, created: Date.parse(at(10)), updated: Date.parse(at(17)) },
    { agent: "claude", id: "abc", file: join(project, "abc.jsonl"), cwd: "/proj", title: "Login fix", turns: 2, created: Date.parse(at(1)), updated: Date.parse(at(9)) },
  ]);
  assert.ok(existsSync(join(home, ".cache", "ranch-history", "index.json")));
  assert.deepEqual(py("list"), sessions, "a cached read gives the same answer");
});

test("show claude: typed text, replies, tool bursts merged", () => {
  const { total, messages } = py("show", "claude", join(project, "abc.jsonl"));
  assert.equal(total, 4);
  assert.deepEqual(messages.map((m) => [m.role, m.text]), [
    ["user", "Fix the login bug"],
    ["assistant", "On it."],
    ["tool", "Bash · npm test\nRead · /proj/a.js"],
    ["user", "Thanks"],
  ]);
});

test("show codex: no developer or injected context, shell commands from tool calls", () => {
  const { messages } = py("show", "codex", codexFile);
  assert.deepEqual(messages.map((m) => [m.role, m.text]), [
    ["user", "Start the plan"],
    ["assistant", "Reading it."],
    ["tool", "exec · cat PLAN.md\nexec_command · git status"],
  ]);
});
