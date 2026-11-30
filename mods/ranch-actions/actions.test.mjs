import { test } from "node:test";
import assert from "node:assert/strict";
import { normalize, shellOf, runExt, argvFor, asksOf, expand, usedVars, filterMatches, expandHome, shortPath, writerPath } from "./actions.js";

test("normalize keeps valid fields and unknown ones, defaults the rest", () => {
  const a = normalize({ id: "q1", name: "Git", icon: "nope", source: "file", where: "background", shell: "ps", pinned: "yes", extra: 1 });
  assert.equal(a.id, "q1");
  assert.equal(a.icon, "zap");
  assert.equal(a.source, "file");
  assert.equal(a.where, "background");
  assert.equal(a.shell, "auto");
  assert.equal(a.pinned, false);
  assert.equal(a.extra, 1);
  assert.match(normalize({ id: "Bad Id" }).id, /^q[a-z0-9]+$/);
  assert.equal(normalize(null).where, "tab");
});

test("shell and run file come from the choice, then the extension", () => {
  const file = (f, shell = "auto") => normalize({ source: "file", file: f, shell });
  assert.equal(shellOf(normalize({ script: "x" })), "sh");
  assert.equal(shellOf(file("~/a.py")), "python");
  assert.equal(shellOf(file("~/a.zsh")), "zsh");
  assert.equal(shellOf(file("~/a.txt")), "sh");
  assert.equal(shellOf(file("~/a.py", "node")), "node");
  assert.equal(runExt(file("x.mjs"), "node"), "mjs");
  assert.equal(runExt(file("x.sh"), "bash"), "sh");
  assert.deepEqual(argvFor("python", "/r.py"), ["python3", "/r.py"]);
});

test("asks and variables", () => {
  const text = "echo {ask:Name=bob} {ask:Name} {ask:Port} {folder} {nope}";
  assert.deepEqual(asksOf(text), [{ label: "Name", def: "bob" }, { label: "Port", def: "" }]);
  assert.deepEqual([...usedVars(text)], ["folder"]);
});

test("expand quotes every value once and leaves unknown braces", () => {
  const values = { folder: "/a b/it's", repo: "{ask:X}" };
  assert.equal(expand("cd {folder} {nope}", values, "sh"), `cd '/a b/it'\\''s' {nope}`);
  assert.equal(expand("p = {folder}", values, "python"), `p = "/a b/it's"`);
  assert.equal(expand("echo {repo}", values, "sh", { X: "boom" }), "echo '{ask:X}'");
  assert.equal(expand("echo {ask:Name=bob}", values, "sh"), "echo 'bob'");
  assert.equal(expand("echo {ask:Name}", values, "sh"), "echo '<Name>'");
  assert.equal(expand("echo {ask:Name=bob}", values, "sh", { Name: "ann" }), "echo 'ann'");
});

test("Only in: folders, home, globs, repository names", () => {
  const ctx = { folder: "/Users/me/code/shop/web", home: "/Users/me", repo_name: "shop" };
  assert.ok(filterMatches("", ctx));
  assert.ok(filterMatches("/Users/me/code/shop", ctx));
  assert.ok(filterMatches("~/code", ctx));
  assert.ok(!filterMatches("~/code/sho", ctx));
  assert.ok(filterMatches("~/code/*/web", ctx));
  assert.ok(filterMatches("~/*/shop", ctx));
  assert.ok(filterMatches("other, SHOP", ctx));
  assert.ok(filterMatches("sh*", ctx));
  assert.ok(!filterMatches("blog; ~/notes", ctx));
  assert.ok(!filterMatches("shop", { ...ctx, repo_name: "" }));
});

test("paths", () => {
  assert.equal(expandHome("~/s/a.sh", "/Users/me/"), "/Users/me/s/a.sh");
  assert.equal(expandHome("~x/a", "/Users/me"), "~x/a");
  assert.equal(shortPath("/Users/me/s/a.sh", "/Users/me"), "~/s/a.sh");
  assert.equal(shortPath("/Users/meme/a", "/Users/me"), "/Users/meme/a");
  const d = normalize({ id: "q2", name: "Sync it!", shell: "python" });
  assert.equal(writerPath(d, [], "/d", "/h"), "/d/sync-it.py");
  assert.equal(writerPath(d, [normalize({ id: "q1", file: "/d/sync-it.py" })], "/d", "/h"), "/d/sync-it-q2.py");
  assert.equal(writerPath({ ...d, file: "~/x.sh" }, [], "/d", "/h"), "/h/x.sh");
});
