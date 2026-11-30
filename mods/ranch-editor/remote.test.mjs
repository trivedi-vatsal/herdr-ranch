import test from "node:test";
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { mkdtemp, readFile, writeFile, readdir, rm, chmod, stat, symlink, readlink, mkdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { saveRemote } from "./remote.js";

const run = promisify(execFile);
async function shell(command, args, options) {
  assert.equal(options.on, "test-machine");
  try {
    const { stdout, stderr } = await run(command, args, { timeout: options.timeout });
    return { code: 0, stdout, stderr };
  } catch (e) {
    if (typeof e.code !== "number") throw e;
    return { code: e.code, stdout: e.stdout, stderr: e.stderr };
  }
}

async function fixture(t) {
  const dir = await mkdtemp(join(tmpdir(), "ranch-remote-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  return { dir, path: join(dir, "file.md") };
}
const stages = async (dir) => (await readdir(dir)).filter((n) => n.startsWith(".ranch-save."));
const commit = (args) => args[1].includes("cmp -s");

test("remote protocol round-trips UTF-8, shell metacharacters, CRLF and trailing newlines in bounded arguments", async (t) => {
  const { dir } = await fixture(t);
  const path = join(dir, "a '$(touch injected)' `x`\n文.md");
  const old = "a".repeat(23999) + "😀" + "old\r\n\n";
  const text = "文".repeat(23999) + "😀" + "$(touch injected) `x` '$1' \\ \r\n\n".repeat(2000);
  await writeFile(path, old);
  let appends = 0;
  await saveRemote(async (command, args, options) => {
    for (const arg of args) {
      assert.ok(Buffer.byteLength(arg) < 100000);
      assert.equal(arg.isWellFormed(), true, "must not split a Unicode surrogate pair");
    }
    if (args[1].includes(" >> ")) appends++;
    return shell(command, args, options);
  }, "test-machine", path, text, old);
  assert.ok(appends > 1);
  assert.equal(await readFile(path, "utf8"), text);
  assert.deepEqual(await readdir(dir), [path.slice(dir.length + 1)]);
});

test("existing executables and symlinks keep their identity and permissions", async (t) => {
  const { dir, path } = await fixture(t);
  await writeFile(path, "old\n"); await chmod(path, 0o751);
  const link = join(dir, "link.md"); await symlink("file.md", link);
  const before = await stat(path);
  await saveRemote(shell, "test-machine", link, "new\n", "old\n");
  const after = await stat(path);
  assert.equal(await readlink(link), "file.md");
  assert.equal(after.ino, before.ino);
  assert.equal(after.mode & 0o777, 0o751);
  assert.equal(await readFile(path, "utf8"), "new\n");
  assert.deepEqual(await stages(dir), []);
});

test("empty files differ from missing files; creation never clobbers an existing file", async (t) => {
  const { dir, path } = await fixture(t);
  await saveRemote(shell, "test-machine", path, "", null);
  assert.equal(await readFile(path, "utf8"), "");
  await assert.rejects(saveRemote(shell, "test-machine", path, "overwrite", null), /changed on disk/);
  await saveRemote(shell, "test-machine", path, "new", "");
  assert.equal(await readFile(path, "utf8"), "new");
  await rm(path);
  await assert.rejects(saveRemote(shell, "test-machine", path, "draft", "new"), /changed on disk/);
  assert.deepEqual(await stages(dir), []);
});

test("disk changes during upload refuse the save without changing external text", async (t) => {
  const { dir, path } = await fixture(t);
  await writeFile(path, "old\n");
  await assert.rejects(saveRemote(async (command, args, options) => {
    if (commit(args)) await writeFile(path, "external\n\n");
    return shell(command, args, options);
  }, "test-machine", path, "draft", "old\n"), /changed on disk/);
  assert.equal(await readFile(path, "utf8"), "external\n\n");
  assert.deepEqual(await stages(dir), []);
});

test("newly created files, directories and dangling symlinks refuse saves", async (t) => {
  const { dir, path } = await fixture(t);
  await assert.rejects(saveRemote(async (command, args, options) => {
    if (commit(args)) await writeFile(path, "someone else created this");
    return shell(command, args, options);
  }, "test-machine", path, "draft", null), /changed on disk/);
  assert.equal(await readFile(path, "utf8"), "someone else created this");
  await rm(path); await mkdir(path);
  await assert.rejects(saveRemote(shell, "test-machine", path, "draft", ""), /changed on disk/);
  await rm(path, { recursive: true }); await symlink("missing.md", path);
  await assert.rejects(saveRemote(shell, "test-machine", path, "draft", null), /changed on disk/);
  assert.equal(await readlink(path), "missing.md");
  assert.deepEqual(await stages(dir), []);
});

test("upload failure leaves the target intact and cleans staging files", async (t) => {
  const { dir, path } = await fixture(t);
  await writeFile(path, "old");
  let calls = 0;
  await assert.rejects(saveRemote(async (...args) => {
    if (++calls === 2) throw new Error("connection lost during upload");
    return shell(...args);
  }, "test-machine", path, "draft", "old"), /connection lost/);
  assert.equal(await readFile(path, "utf8"), "old");
  assert.deepEqual(await stages(dir), []);
});

test("an uncertain commit retains both complete snapshots for recovery", async (t) => {
  const { dir, path } = await fixture(t);
  await writeFile(path, "old\n\n");
  let error;
  try {
    await saveRemote(async (command, args, options) => {
      if (commit(args)) {
        await writeFile(path, "partial");
        throw new Error("connection lost during write");
      }
      return shell(command, args, options);
    }, "test-machine", path, "complete replacement\n", "old\n\n");
  } catch (e) { error = e; }
  assert.match(error?.message ?? "", /retained in/);
  const [stage] = await stages(dir);
  assert.ok(stage);
  assert.ok(error.message.includes(join(dir, stage)));
  assert.equal((await stat(join(dir, stage))).mode & 0o777, 0o700);
  assert.equal(await readFile(join(dir, stage, "expected"), "utf8"), "old\n\n");
  assert.equal(await readFile(join(dir, stage, "new"), "utf8"), "complete replacement\n");
});

test("invalid paths and NUL data are rejected before launching a process", async () => {
  const noExec = () => assert.fail("must reject before exec");
  for (const [path, text, expected] of [["relative", "new", "old"], ["/file\0", "new", "old"], ["/file", "\0", "old"], ["/file", "new", "\0"]]) {
    await assert.rejects(saveRemote(noExec, "test-machine", path, text, expected));
  }
});

test("a reported write failure retains recovery files and reports the shell error", async (t) => {
  const { dir, path } = await fixture(t);
  await writeFile(path, "old");
  await assert.rejects(saveRemote(async (command, args, options) => {
    if (commit(args)) return { code: 1, stdout: "", stderr: "Permission denied" };
    return shell(command, args, options);
  }, "test-machine", path, "new", "old"), /Permission denied.*retained in/);
  const [stage] = await stages(dir);
  assert.ok(stage);
  assert.equal(await readFile(join(dir, stage, "expected"), "utf8"), "old");
  assert.equal(await readFile(join(dir, stage, "new"), "utf8"), "new");
  assert.equal(await readFile(path, "utf8"), "old");
});
