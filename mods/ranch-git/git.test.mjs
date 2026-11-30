// node --test mods/ranch-git/*.test.mjs
// The last test runs real git, in a temporary repository only.
import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import * as git from "./git.js";

test("parseStatus: branch metadata, staged, unstaged, untracked, conflict", () => {
  const text = [
    "# branch.oid abc123", "# branch.head main", "# branch.upstream origin/main", "# branch.ab +2 -3",
    "1 M. N... 100644 100644 100644 1111 2222 staged.js",
    "1 MM N... 100644 100644 100644 1111 2222 both name.js",
    "1 .T N... 100644 100644 100644 1111 2222 type.js",
    "u UU N... 100644 100644 100644 100644 1111 2222 3333 conflict.js",
    "? new file.js", "",
  ].join("\0");
  const s = git.parseStatus(text);
  assert.deepEqual([s.branch, s.oid, s.upstream, s.ahead, s.behind], ["main", "abc123", "origin/main", 2, 3]);
  assert.deepEqual(s.staged, [{ path: "staged.js", mark: "M" }, { path: "both name.js", mark: "M" }]);
  assert.deepEqual(s.unstaged, [{ path: "both name.js", mark: "M" }, { path: "type.js", mark: "M" }, { path: "conflict.js", mark: "!" }, { path: "new file.js", mark: "U" }]);
  const fresh = git.parseStatus("# branch.oid (initial)\0# branch.head (detached)\0");
  assert.equal(fresh.oid, null);
  assert.equal(fresh.branch, null);
});

test("parseRefs: heads, remotes with slashed names, peeled tags", () => {
  const rec = (...f) => f.join("\x1f") + "\x1e";
  const text = rec("refs/heads/main", "aaa", "", "origin/main", "[ahead 1, behind 2]", "10", "origin", "refs/heads/main", "Y", "Main subject")
    + rec("refs/heads/old", "bbb", "", "origin/old", "[gone]", "5", "origin", "refs/heads/old", "", "x")
    + rec("refs/remotes/my/fork/feature", "ccc", "", "", "", "7", "", "", "", "f")
    + rec("refs/remotes/origin/HEAD", "aaa", "", "", "", "0", "", "", "", "")
    + rec("refs/tags/v1", "tagobj", "commit1", "", "", "3", "", "", "", "");
  const r = git.parseRefs(text, ["origin", "my/fork"]);
  assert.deepEqual(r.heads.map((h) => [h.name, h.ahead, h.behind, h.gone, h.checkedOut, h.remoteBranch]), [["main", 1, 2, false, true, "main"], ["old", 0, 0, true, false, "old"]]);
  assert.deepEqual(r.remotes.map((x) => [x.remote, x.branch]), [["my/fork", "feature"]]);
  assert.deepEqual(r.tags, [{ name: "v1", sha: "commit1", time: 3 }]);
});

test("parseLog, parseStashes, parseNumstat, parseNameStatus", () => {
  assert.deepEqual(git.parseLog("cafe\x1fp1 p2\x1fAda\x1f17\x1fSubject\x1e\n"), [{ sha: "cafe", parents: ["p1", "p2"], author: "Ada", time: 17, subject: "Subject" }]);
  assert.deepEqual(git.parseStashes("stash@{0}\x1fdead\x1f9\x1fWIP on main\x1e"), [{ ref: "stash@{0}", sha: "dead", time: 9, subject: "WIP on main" }]);
  assert.deepEqual(git.parseNumstat("3\t1\tfoo.js\0-\t-\timg.png\0"), { "foo.js": { add: 3, del: 1 }, "img.png": { add: 0, del: 0 } });
  assert.deepEqual(git.parseNameStatus("M\0a.js\0T\0b.js\0"), [{ mark: "M", path: "a.js" }, { mark: "M", path: "b.js" }]);
});

test("small text helpers", () => {
  assert.equal(git.ago(970, 1000), "now");
  assert.equal(git.ago(1000 - 7200, 1000), "2h");
  assert.equal(git.initials("Ada Lovelace"), "AL");
  assert.equal(git.initials("dependabot[bot]"), "DE");
  assert.equal(git.nameError("ok/name"), null);
  assert.equal(git.nameError(""), "");
  assert.match(git.nameError("bad name"), /spaces/);
  assert.match(git.nameError("a..b"), /allow/);
  assert.equal(git.unwrap("one\ntwo\n\n- item\n  code\nKey: v"), "one two\n\n- item\n  code\nKey: v");
});

test("cleanMessage strips fences and quotes, wraps the body", () => {
  assert.equal(git.cleanMessage("```\nfeat: x\n```"), "feat: x");
  assert.equal(git.cleanMessage('"fix: y"'), "fix: y");
  const long = `feat: z\n${"word ".repeat(20).trim()}`;
  const [head, blank, ...body] = git.cleanMessage(long).split("\n");
  assert.equal(head, "feat: z");
  assert.equal(blank, "");
  assert.ok(body.length > 1 && body.every((l) => l.length <= 72));
  assert.match(git.commitPrompt({ stat: "", diff: "d", added: "", earlier: [], branch: "main" }), /<branch>main<\/branch>/);
});

test("parsers against real git output (temporary repository)", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "ranch-git-test-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const run = (...args) => execFileSync("git", ["-c", "user.name=Ada Lovelace", "-c", "user.email=ada@example.org", "-c", "commit.gpgsign=false", "-c", "tag.gpgsign=false", ...args], { cwd: dir, encoding: "utf8" });
  run("init", "-q", "-b", "main");
  writeFileSync(join(dir, "a.txt"), "one\n");
  run("add", "a.txt");
  run("commit", "-q", "-m", "first");
  run("tag", "-a", "v1", "-m", "v1");
  run("branch", "side");
  writeFileSync(join(dir, "a.txt"), "two\n");
  run("commit", "-q", "-am", "second");
  writeFileSync(join(dir, "a.txt"), "three\n");
  run("stash", "push", "-q");
  writeFileSync(join(dir, "b.txt"), "staged\n");
  run("add", "b.txt");
  writeFileSync(join(dir, "a.txt"), "four\n");
  writeFileSync(join(dir, "c d.txt"), "untracked\n");

  const st = git.parseStatus(run(...git.READ, ...git.statusArgs));
  assert.equal(st.branch, "main");
  assert.deepEqual(st.staged, [{ path: "b.txt", mark: "A" }]);
  assert.deepEqual(st.unstaged, [{ path: "a.txt", mark: "M" }, { path: "c d.txt", mark: "U" }]);

  const refs = git.parseRefs(run(...git.READ, ...git.refArgs));
  assert.deepEqual(refs.heads.map((h) => h.name).sort(), ["main", "side"]);
  assert.equal(refs.heads.find((h) => h.name === "main").checkedOut, true);
  const log = git.parseLog(run(...git.READ, ...git.logArgs(10, true)));
  assert.deepEqual(log.map((c) => c.subject), ["second", "first"]);
  assert.equal(refs.tags[0].sha, log[1].sha); // the annotated tag is peeled to its commit
  assert.equal(log[0].author, "Ada Lovelace");

  const stashes = git.parseStashes(run(...git.READ, ...git.stashArgs));
  assert.equal(stashes.length, 1);
  assert.equal(stashes[0].ref, "stash@{0}");
  assert.deepEqual(git.parseNumstat(run("diff", "--numstat", "-z", "--no-renames")), { "a.txt": { add: 1, del: 1 } });
  assert.deepEqual(git.parseNameStatus(run("diff", "--name-status", "-z", "--no-renames", log[1].sha, log[0].sha)), [{ mark: "M", path: "a.txt" }]);
});
