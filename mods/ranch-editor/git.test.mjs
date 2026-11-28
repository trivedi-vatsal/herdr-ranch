import test from "node:test";
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { mkdtemp, mkdir, writeFile, rm, symlink } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { readHead } from "./git.js";

const run = promisify(execFile);
async function shell(command, args, options) {
  try {
    const { stdout, stderr } = await run(command, args, { timeout: options.timeout, maxBuffer: 2097152 });
    return { code: 0, stdout, stderr };
  } catch (e) {
    if (typeof e.code !== "number") throw e;
    return { code: e.code, stdout: e.stdout, stderr: e.stderr };
  }
}

async function fixture(t, initial = "old\r\n\n") {
  const dir = await mkdtemp(join(tmpdir(), "ranch-head-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const git = async (...args) => {
    const r = await shell("git", ["-C", dir, "-c", "user.name=Ranch Test", "-c", "user.email=ranch@example.invalid", "-c", "commit.gpgsign=false", "-c", "core.hooksPath=/dev/null", ...args], { timeout: 10000 });
    assert.equal(r.code, 0, r.stderr);
    return r.stdout;
  };
  await git("init", "--quiet");
  const path = join(dir, "file.txt");
  if (initial !== null) {
    await writeFile(path, initial);
    await git("add", "--", "file.txt");
    await git("commit", "--quiet", "-m", "initial");
  }
  return { dir, path, git };
}

test("HEAD snapshot preserves bytes and ignores staged/unstaged edits", async (t) => {
  const { path, git } = await fixture(t);
  const original = await readHead(shell, path);
  assert.equal(original.text, "old\r\n\n");
  await writeFile(path, "staged\n");
  await git("add", "--", "file.txt");
  await writeFile(path, "unstaged\n");
  assert.deepEqual(await readHead(shell, path), original);
  await git("commit", "--quiet", "-m", "new HEAD");
  const updated = await readHead(shell, path, null, original);
  assert.equal(updated.text, "staged\n");
  assert.notEqual(updated.oid, original.oid);
  await rm(path);
  assert.deepEqual(await readHead(shell, path), updated, "deleted worktree file retains HEAD baseline");
});

test("same blob is cached even across another commit", async (t) => {
  const { dir, path, git } = await fixture(t);
  const original = await readHead(shell, path);
  await writeFile(join(dir, "other"), "other");
  await git("add", "other"); await git("commit", "--quiet", "-m", "unrelated");
  const calls = [];
  const cached = await readHead(async (command, args, options) => {
    calls.push(args); return shell(command, args, options);
  }, path, null, original);
  assert.equal(cached, original);
  assert.equal(calls.some((args) => args.includes("cat-file")), false);
});

test("untracked paths, unborn HEAD and paths outside a repository have no baseline", async (t) => {
  const { dir, path } = await fixture(t, null);
  assert.equal(await readHead(shell, path), null);
  const outside = await mkdtemp(join(tmpdir(), "ranch-outside-"));
  t.after(() => rm(outside, { recursive: true, force: true }));
  await writeFile(join(outside, "file"), "outside");
  assert.equal(await readHead(shell, join(outside, "file")), null);
  const committed = await fixture(t);
  await writeFile(join(committed.dir, "untracked"), "untracked");
  assert.equal(await readHead(shell, join(committed.dir, "untracked")), null);
  assert.equal(await readHead(shell, dir + "/"), null);
});

test("literal paths handle subfolders, colons, globs, dashes and newlines", async (t) => {
  const { dir, git } = await fixture(t);
  const folder = join(dir, "folder\nwith:colon");
  await mkdir(folder);
  const names = ["-dash.txt", "a:b.txt", "[glob]*?.txt", "with\tand\nnewline.txt", "文😀.txt"];
  for (const name of names) await writeFile(join(folder, name), name + "\n\n");
  await git("add", "--all"); await git("commit", "--quiet", "-m", "literal names");
  for (const name of names) assert.equal((await readHead(shell, join(folder, name))).text, name + "\n\n");
});

test("worktree reads use that worktree HEAD", async (t) => {
  const { dir, path, git } = await fixture(t);
  const worktree = join(dir, "separate-worktree");
  await git("worktree", "add", "--quiet", "-b", "separate", worktree);
  const branchGit = async (...args) => git("-C", worktree, ...args);
  await writeFile(join(worktree, "file.txt"), "worktree branch\n");
  await branchGit("add", "file.txt"); await branchGit("commit", "--quiet", "-m", "branch");
  assert.equal((await readHead(shell, path)).text, "old\r\n\n");
  assert.equal((await readHead(shell, join(worktree, "file.txt"))).text, "worktree branch\n");
});

test("symlinks, trees, binary, undecodable and large blobs do not become baselines", async (t) => {
  const { dir, git } = await fixture(t);
  await symlink("file.txt", join(dir, "link"));
  await mkdir(join(dir, "folder")); await writeFile(join(dir, "folder", "child"), "child");
  await writeFile(join(dir, "binary"), "x\0y");
  await writeFile(join(dir, "invalid"), Buffer.from([0xff]));
  await writeFile(join(dir, "large"), "a".repeat(1048576));
  await writeFile(join(dir, "empty"), "");
  await git("add", "--all"); await git("commit", "--quiet", "-m", "unsupported blobs");
  for (const name of ["link", "folder", "binary", "invalid", "large"]) assert.equal(await readHead(shell, join(dir, name)), null, name);
  assert.equal((await readHead(shell, join(dir, "empty"))).text, "");
  const calls = [];
  await readHead(async (command, args, options) => { calls.push(args); return shell(command, args, options); }, join(dir, "large"));
  assert.equal(calls.some((args) => args.includes("blob")), false, "large blob is never read");
});

test("remote routing and failures preserve the caller's prior snapshot", async (t) => {
  const { path } = await fixture(t);
  const previous = await readHead(shell, path);
  let calls = 0;
  const result = await readHead(async (command, args, options) => {
    assert.equal(options.on, "test-machine"); assert.equal(options.timeout, 10000); calls++;
    return shell(command, args, options);
  }, path, "test-machine", previous);
  assert.equal(result, previous);
  assert.ok(calls > 0);
  await assert.rejects(readHead(async () => { throw new Error("disconnected"); }, path, "test-machine", previous), /disconnected/);
  for (const code of [1, 128]) await assert.rejects(readHead(async () => ({ code, stdout: "", stderr: "permission denied" }), path), /permission denied/);
  assert.equal(previous.text, "old\r\n\n");
  await assert.rejects(readHead(() => assert.fail("must not execute"), "relative"), /absolute/);
  await assert.rejects(readHead(() => assert.fail("must not execute"), "/bad\0path"), /absolute/);
});
