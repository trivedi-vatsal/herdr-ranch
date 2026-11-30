import { test } from "node:test";
import assert from "node:assert/strict";
import * as model from "./model.js";
import * as rows from "./rows.js";
import * as stacks from "./stacks.js";

const F = (id, spaces = [], extra = {}) => ({ id, name: id, folded: false, on: null, spaces, ...extra });

test("parse keeps a stored model unchanged", () => {
  const raw = { root: ["a", F("f1", ["b", "c"]), "d"], projects: { "repo:x": "f1" }, next: null };
  const m = model.parse(raw);
  assert.deepEqual(m, raw);
  assert.equal(model.canon(m), model.canon(model.parse(JSON.parse(JSON.stringify(raw)))));
  // The user's live data: loose spaces only.
  const live = { root: ["spb1", "sp99"], projects: {}, next: null };
  assert.deepEqual(model.parse(live), live);
});

test("parse repairs", () => {
  const m = model.parse({ root: ["a", "a", 3, { id: "f", name: "  x   y ", spaces: ["a", "b", "m/c"] }, { id: "f" }], projects: { k: "f", j: "nope" }, next: { folder: "gone" } });
  assert.deepEqual(m.root, ["a", { id: "f", name: "x y", folded: false, on: null, spaces: ["b"] }]);
  assert.deepEqual(m.projects, { k: "f" });
  assert.equal(m.next, null);
  assert.deepEqual(model.parse(null), { root: [], projects: {}, next: null });
  // A folder from before `on` takes its first space's machine.
  assert.equal(model.parse({ root: [{ id: "g", spaces: ["box/s1"] }] }).root[0].on, "box");
});

test("file moves a space with its worktrees and remembers its project", () => {
  const m = model.parse({ root: ["a", "w", "b", F("f", ["c"])] });
  const keys = { a: "repo:r", w: "repo:r", c: "dir:c" };
  model.file(m, "a", { folder: "f", start: true }, { kids: ["w"], keys });
  assert.deepEqual(m.root, ["b", F("f", ["a", "w", "c"])]);
  assert.equal(m.projects["repo:r"], "f");
  // Out again: forgotten unless another space of the project stays in.
  model.file(m, "a", { folder: null, after: "f" }, { kids: ["w"], keys });
  assert.deepEqual(m.root, ["b", F("f", ["c"]), "a", "w"]);
  assert.equal(m.projects["repo:r"], undefined);
  // Another machine's folder refuses.
  assert.equal(model.moveSpace(m, "box/z", { folder: "f" }), false);
});

test("admit: waiting folder, then project folder, else root", () => {
  const m = model.parse({ root: [F("f"), F("g")], projects: { "repo:r": "g" } });
  model.expect(m, "f", 1000);
  model.admit(m, "s1", "repo:q", 2000);
  assert.deepEqual(model.folder(m, "f").spaces, ["s1"]);
  assert.equal(m.next, null);
  assert.equal(m.projects["repo:q"], "f");
  model.admit(m, "s2", "repo:r", 3000);
  assert.deepEqual(model.folder(m, "g").spaces, ["s2"]);
  model.expect(m, "f", 0);
  model.admit(m, "s3", null, 40000); // waited too long
  assert.equal(m.root.at(-1), "s3");
});

test("folders: add, rename, move, remove, fold", () => {
  const m = model.parse({ root: ["a", F("f", ["b"])], projects: { k: "f" } });
  const id = model.addFolder(m, " New ", { before: "a" });
  assert.equal(m.root[0].id, id);
  assert.equal(m.root[0].name, "New");
  model.renameFolder(m, id, "   ");
  assert.equal(m.root[0].name, "New");
  model.moveFolder(m, id, {});
  assert.equal(m.root.at(-1).id, id);
  model.setFolded(m, "f", true);
  assert.equal(model.folder(m, "f").folded, true);
  model.removeFolder(m, "f");
  assert.deepEqual(m.root.slice(0, 2), ["a", "b"]);
  assert.deepEqual(m.projects, {});
});

const row = (id, g = null, key = null, known = true) => ({ w: { id, machine: null }, g, key, known, settled: known });
const repo = (r, linked = false) => ({ repo: r, linked, name: "x", branch: "main" });

test("sync places new spaces: worktree after its main, cd into a filed project", () => {
  const m = model.parse({ root: [F("f", ["main"])], projects: { "dir:p": "f" } });
  const list = [row("main", repo("R"), "repo:R"), row("wt", repo("R", true), "repo:R"), row("loose", null, "dir:a")];
  let last = rows.sync(m, list, {}, 0, () => false);
  assert.deepEqual(model.folder(m, "f").spaces, ["main", "wt"]);
  assert.deepEqual(m.root.slice(1), ["loose"]);
  assert.equal(m.projects["repo:R"], "f");
  // Not yet known spaces wait.
  rows.sync(m, [...list, row("new", null, null, false)], last, 0, () => false);
  assert.equal(model.has(m, "new"), false);
  // The loose space cd's into the filed project p.
  last = rows.sync(m, [list[0], list[1], row("loose", null, "dir:p")], last, 0, () => false);
  assert.deepEqual(model.folder(m, "f").spaces, ["main", "wt", "loose"]);
  // Closed spaces go.
  rows.sync(m, list.slice(0, 1), last, 0, (id) => id !== "main");
  assert.deepEqual(model.folder(m, "f").spaces, ["main"]);
});

test("tree nests worktrees under their main and orders Herdr's spaces to match", () => {
  const m = model.parse({ root: ["b", F("f", ["main", "wt"])] });
  const list = [row("main", repo("R"), "repo:R"), row("wt", repo("R", true)), row("b"), row("new", null, null, false)];
  const top = rows.tree(m, list);
  assert.deepEqual(top.map((e) => (e.f ? e.f.id : e.r.w.id)), ["b", "f", "new"]);
  assert.deepEqual(top[1].members.map((n) => [n.r.w.id, n.kids.map((k) => k.w.id)]), [["main", ["wt"]]]);
  const ids = ["main", "wt", "b", "new"];
  const goal = rows.target(top, ids, model.machineOf);
  assert.deepEqual(goal, ["b", "main", "wt", "new"]);
  const mv = rows.moves(ids, goal);
  assert.deepEqual(mv, [{ id: "b", index: 1 }]);
  // Applying the moves gives the goal.
  const now = [...ids];
  for (const { id, index } of mv) now.splice(index - 1, 0, now.splice(now.indexOf(id), 1)[0]);
  assert.deepEqual(now, goal);
  // Machines stay together.
  assert.deepEqual(rows.target([{ r: { w: { id: "m/x" } }, kids: [] }, { r: { w: { id: "a" } }, kids: [] }], ["a", "m/x"], model.machineOf), ["a", "m/x"]);
});

test("names: avatar, git tail, project key, repo name", () => {
  assert.equal(rows.avatar("api"), "A");
  assert.equal(rows.avatar("🚀 launch"), "🚀");
  assert.deepEqual(rows.tail({ name: "herdr", branch: "spike" }, false, "app"), { repo: "herdr", branch: "spike" });
  assert.deepEqual(rows.tail({ name: "herdr", branch: "main" }, false, "Herdr"), { repo: "", branch: "" });
  assert.deepEqual(rows.tail({ name: "herdr", branch: "spike" }, true, "🔥 Spike"), { repo: "", branch: "" });
  assert.deepEqual(rows.tail({ name: "x", branch: null }, false, "x"), { repo: "", branch: "detached" });
  const w = { name: "p", named: false, machine: null };
  assert.equal(rows.projectKey(w, { repo: '[null,"/r/.git"]' }, "at", "/r", "/h"), 'repo:[null,"/r/.git"]');
  assert.equal(rows.projectKey(w, null, '[null,"/h/p"]', "/h/p/", "/h"), 'dir:[null,"/h/p"]');
  assert.equal(rows.projectKey(w, null, "at", "/h/", "/h"), null);
  assert.equal(rows.projectKey({ ...w, name: "~" }, null, "at", "/x", "/h"), null);
  assert.equal(rows.repoName("/c/herdr/.git"), "herdr");
  assert.equal(rows.repoName("/c/proj/.bare"), "proj");
  assert.equal(rows.repoName("/c/thing.git"), "thing");
});

test("colors: least-used, closed ones dropped, unchanged is null", () => {
  const c = rows.colors({ gone: "ansi6", a: "ansi6" }, [{ id: "a", name: "a" }, { id: "b", name: "b" }, { id: "h", name: "~" }]);
  assert.deepEqual(c, { a: "ansi6", b: "ansi3" });
  assert.equal(rows.colors(c, [{ id: "a", name: "a" }, { id: "b", name: "b" }]), null);
});

test("stacks", () => {
  const home = "/Users/me";
  assert.equal(stacks.tooWide("/Users/me", home), true);
  assert.equal(stacks.tooWide("/Volumes/x", home), true);
  assert.equal(stacks.tooWide("/Users/me/code/app", home), false);
  const found = stacks.readFound("./docker-compose.yml\n./web/.ddev/config.yaml\n./a/b/c/d/compose.yml\n", "/Users/me/code/app");
  assert.deepEqual(found, { ddev: ["/Users/me/code/app/web"], compose: ["/Users/me/code/app"] });
  const ddev = stacks.readDdev('noise\n{"raw":[{"name":"web","approot":"/Users/me/code/app/web/","status":"running","primary_url":"https://web.ddev.site"}]}');
  const compose = stacks.readCompose(JSON.stringify([
    { Name: "app", Status: "running(2), exited(1)", ConfigFiles: "/Users/me/code/app/docker-compose.yml" },
    { Name: "app_devcontainer", Status: "exited(1)", ConfigFiles: "/Users/me/code/app/.devcontainer/compose.yml" },
    { Name: "ddev-web", Status: "running(1)", ConfigFiles: "/x" },
  ]));
  assert.equal(compose.length, 2);
  const list = stacks.stacksFor("/Users/me/code/app", home, { ddev, compose }, found);
  assert.deepEqual(list.map((s) => [s.id, s.name, s.state, Boolean(s.dev)]), [
    ["ddev:/Users/me/code/app/web", "web", "running", false],
    ["compose:app", "app", "partial", false],
    ["compose:app_devcontainer", "app", "stopped", true],
  ]);
  assert.equal(stacks.overall(list, {}), "partial");
  assert.equal(stacks.overall(list, { "compose:app": "stopping" }), "busy");
  assert.deepEqual(stacks.command("start", list[1]), ["docker", ["compose", "-p", "app", "start"]]);
  assert.deepEqual(stacks.command("start", { kind: "compose", dir: "/a/b", project: null }), ["docker", ["compose", "up", "-d"]]);
  assert.equal(stacks.title(list[2]), "Dev container app");
});
