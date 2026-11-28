import { test } from "node:test";
import assert from "node:assert/strict";
import { inside, short, filterSessions, ago, clock } from "./session.js";

test("inside and short", () => {
  assert.ok(inside("/proj/src", "/proj"));
  assert.ok(inside("/proj", "/proj"));
  assert.ok(!inside("/project", "/proj"));
  assert.ok(!inside("/proj", null));
  assert.equal(short("/home/me/code", "/home/me"), "~/code");
  assert.equal(short("/tmp/x", "/home/me"), "/tmp/x");
});

test("filterSessions", () => {
  const sessions = [
    { agent: "claude", cwd: "/a/b", title: "Fix login" },
    { agent: "codex", cwd: "/a/c", title: "Refactor" },
    { agent: "claude", cwd: null, title: "Loose" },
  ];
  const all = { scope: "all", root: null, query: "" };
  assert.equal(filterSessions(sessions, all).length, 3);
  assert.equal(filterSessions(sessions, { ...all, scope: "here", root: "/a" }).length, 2);
  assert.equal(filterSessions(sessions, { ...all, scope: "here", root: "/a/b" }).length, 1);
  assert.equal(filterSessions(sessions, { ...all, scope: "here" }).length, 0, "no folder, nothing here");
  assert.equal(filterSessions(sessions, { ...all, query: " REF " }).length, 1);
  assert.equal(filterSessions(sessions, { ...all, query: "/a/c" }).length, 1, "matches the folder too");
  assert.equal(filterSessions(sessions, { ...all, query: "codex" }).length, 1, "and the agent");
});

test("ago and clock", () => {
  const now = Date.now();
  assert.equal(ago(0), "");
  assert.equal(ago(now - 30_000), "just now");
  assert.equal(ago(now - 5 * 60_000), "5m ago");
  assert.equal(ago(now - 3 * 86400_000), "3d ago");
  assert.match(ago(now - 30 * 86400_000), /^\d{4}-\d{2}-\d{2}$/);
  assert.match(clock(now), /^\d+\/\d+ \d{2}:\d{2}$/);
});
