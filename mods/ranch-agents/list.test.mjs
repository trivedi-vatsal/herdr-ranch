// node --test, in this folder: the agents list's pure logic.
import { test } from "node:test";
import assert from "node:assert/strict";
import { clean, label, details, duration, kidStatus, tree, settle, GONE_MS } from "./list.js";

const prog = { name: "Claude Code", key: "claude" };
const agent = (o) => ({ address: "t1", pane: "p1", space_name: "web", status: "idle", focused: false, title: "", program: prog, ...o });

test("clean drops status glyphs, keeps brackets and emoji", () => {
  assert.equal(clean("✦  Working on it"), "Working on it");
  assert.equal(clean("⠋ - Thinking"), "Thinking");
  assert.equal(clean("[ ! ] Fix login"), "Fix login");
  assert.equal(clean("[web] login"), "[web] login");
  assert.equal(clean("🔴 login"), "🔴 login");
  assert.equal(clean("✋ waiting"), "waiting");
});

test("label: tab name unless the tab has none of its own", () => {
  const named = { name: "payments", named: true };
  const unnamed = { name: "2", named: false };
  assert.equal(label(agent({ title: "✦ Fix login" }), named, false), "payments");
  assert.equal(label(agent({ title: "✦ Fix login" }), unnamed, false), "Fix login");
  assert.equal(label(agent({ title: "✦ Fix login" }), named, true), "Fix login");
  assert.equal(label(agent({ title: "Fix login" }), { name: "Claude Code", named: true }, false), "Fix login");
  // Titles that say nothing: the program, a path, user@host, the address.
  for (const title of ["Claude Code", "~/code/web", "/srv", "me@box", "t1", "claude"]) assert.equal(label(agent({ title }), unnamed, false), "2", title);
  assert.equal(label(agent({ title: "x" }), undefined, false), "x");
});

test("details: a bare tab number only where two rows of a space would match", () => {
  const list = [agent({ address: "a", space_name: "web" }), agent({ address: "b", space_name: "web" }), agent({ address: "c", space_name: "api" }), agent({ address: "d", space_name: "api" })];
  const labels = { a: "1", b: "2", c: "3", d: "tests" };
  const d = details(list, (x) => labels[x.address]);
  assert.deepEqual([...d.values()], ["1", "2", null, "tests"]);
});

test("duration", () => {
  assert.equal(duration(30000), "<1m");
  assert.equal(duration(5 * 60000), "5m");
  assert.equal(duration(3 * 3600000), "3h");
  assert.equal(duration(50 * 3600000), "2d");
});

test("sub-agents: tree lines and status", () => {
  const all = [
    { address: "k1", parent: "t1", state: "live" },
    { address: "k2", parent: "k1", state: "live" },
    { address: "k3", parent: "t1", state: "live" },
    { address: "k4", parent: "t1", state: "exited" },
  ];
  assert.deepEqual(tree(all, "t1").map((s) => [s.t.address, s.lines.join("")]), [["k1", "├"], ["k2", "│└"], ["k3", "└"]]);
  const listed = new Map([["k1", "done"]]);
  assert.equal(kidStatus({ address: "k1", status: "working" }, listed), "done");
  assert.equal(kidStatus({ address: "k2", status: "error" }, listed), "blocked");
  assert.equal(kidStatus({ address: "k2", status: "done" }, listed), "idle");
});

test("unread: left, then cleared on return", () => {
  const opts = (o) => ({ at: "p9", ready: () => true, missing: {}, now: 0, ...o });
  // Marked while looking at it: kept until the focus goes elsewhere.
  assert.equal(settle({ t1: { left: false } }, [agent({ focused: true })], opts({ at: "p1" })), null);
  assert.deepEqual(settle({ t1: { left: false } }, [agent()], opts()), { t1: { left: true } });
  assert.deepEqual(settle({ t1: { left: true } }, [agent({ focused: true })], opts({ at: "p1" })), {});
  // Working again: it says for itself.
  assert.deepEqual(settle({ t1: { left: true } }, [agent({ status: "working" })], opts()), {});
});

test("unread: a gone agent's mark waits for its machine", () => {
  const missing = {};
  const marks = { "vps/t7": { left: true } };
  assert.equal(settle(marks, [], { at: null, ready: () => false, missing, now: 0 }), null);
  assert.equal(settle(marks, [], { at: null, ready: (m) => m === "vps", missing, now: 1000 }), null);
  assert.equal(settle(marks, [], { at: null, ready: () => true, missing, now: 1000 + GONE_MS - 1 }), null);
  assert.deepEqual(settle(marks, [], { at: null, ready: () => true, missing, now: 1000 + GONE_MS }), {});
});
