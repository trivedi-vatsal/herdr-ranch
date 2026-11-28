// Writes to a repository, and the hand-off that carries them from a menu or dialog to the panel.
//
// Menus and dialogs are short-lived copies of this mod, gone before git could answer them. So
// they leave a request in shared `ranch-git.request` and the panel copy showing that repository
// takes it, runs it and reports errors. A request is { op, root, on, expect?, ... }:
//   fetch | pull | push {branch, remote, remoteBranch, track} | forward {branch, remote, remoteBranch}
//   switch {branch} | track {name: "origin/x"} | branch {name, at, go} | branch-delete {name}
//   tag {name, at} | tag-delete {name} | tag-push {name, remote}
//   stash | stash-apply {ref} | stash-pop {ref} | stash-drop {ref}
//   stage {paths?} | unstage {paths?} | discard {path} | commit {message, all}
// and the panel's own, which run no git write (main.js act()):
//   copy {text} | url {url} | edit {path} | show {sha} | pick-branch {row} | open-checkout {branch, space?}
//   choose-review-base {branch, tab} | review-branch {branch, base, tab}
// `expect` is what the panel showed, checked by git-guard.js before anything runs:
// { branch?: HEAD's branch (null: detached), refs?: [[name, sha]] }.

import { exec, shared, setShared } from "herdr";
import { READ } from "./git.js";
import { guard } from "./git-guard.js";
export { probe } from "./git-guard.js";

const KEY = "ranch-git.request";
const FRESH = 10000; // older requests were left by a copy that closed before taking them
const LONG = 120000; // network and commit hooks

export const request = (r) => setShared(KEY, { ...r, at: Date.now() });
export const waiting = () => Boolean(shared(KEY));

// Takes the waiting request if it is for this copy (`mine`), or drops it once stale.
export function take(mine) {
  const r = shared(KEY);
  if (!r) return null;
  const fresh = Date.now() - (r.at ?? 0) < FRESH;
  if (fresh && !mine(r)) return null;
  setShared(KEY, null);
  return fresh ? r : null;
}

// git's complaint without its terminal hints.
function complaint(r, fallback) {
  const lines = `${r.stderr}\n${r.stdout}`.split("\n").map((l) => l.trim()).filter((l) => l && !l.startsWith("hint:"));
  if (lines.some((l) => l.includes("would be overwritten"))) return "Uncommitted changes would be overwritten: commit or stash them first";
  const said = lines.find((l) => /^(fatal|error):/.test(l)) ?? lines.find((l) => l.includes("rejected")) ?? lines[0];
  return said ? said.replace(/^(fatal|error): /, "") : fallback;
}

// Runs a git request. Resolves with {}, { note } or { error }.
export async function perform(r) {
  const at = { cwd: r.root, on: r.on };
  const read = (args) => exec("git", [...READ, ...args], at);
  // Literal pathspecs: "x*" is that file, not every file starting with x.
  const write = (args) => exec("git", ["--literal-pathspecs", ...args], { ...at, timeout: LONG });
  // Nobody is there to answer a password prompt.
  const net = (args) => exec("env", ["GIT_TERMINAL_PROMPT=0", "git", ...args], { ...at, timeout: LONG });
  const done = (res, fallback, note) => (res.code === 0 ? (note ? { note } : {}) : { error: complaint(res, fallback) });
  try {
    const why = await guard(r.root, r.on, read, r.expect, r.op !== "fetch");
    if (why) return { error: why };
    // A stash applied over changes can leave conflicts with no operation under way; staging
    // everything would commit the conflict markers.
    if ((r.op === "commit" && r.all) || (r.op === "stage" && !r.paths?.length)) {
      if ((await read(["ls-files", "--unmerged"])).stdout.trim()) return { error: "Some files are in conflict: resolve them, and stage each one, first" };
    }
    switch (r.op) {
      case "fetch": return done(await net(["fetch", "--all", "--prune"]), "The fetch failed");
      case "pull": return done(await net(["pull", "--ff-only"]), "The pull failed");
      case "push": return done(await net(["push", ...(r.track ? ["--set-upstream"] : []), r.remote, `refs/heads/${r.branch}:refs/heads/${r.remoteBranch ?? r.branch}`]), "The push failed");
      // Fetching into a branch that isn't checked out only succeeds as a fast-forward.
      case "forward": return done(await net(["fetch", r.remote, `refs/heads/${r.remoteBranch}:refs/heads/${r.branch}`]), "It could not be fast-forwarded");
      case "switch": return done(await write(["switch", "--", r.branch]), "The branch could not be switched to");
      case "track": return done(await write(["switch", "--track", "--", r.name]), "The branch could not be switched to");
      case "branch": return done(await write(r.go ? ["switch", "-c", r.name, r.at] : ["branch", "--", r.name, r.at]), "The branch could not be made");
      case "branch-delete": {
        const res = await write(["branch", "-d", "--", r.name]);
        if (res.code !== 0 && res.stderr.includes("not fully merged")) return { error: `“${r.name}” has commits that are in no other branch. To delete it anyway: git branch -D ${r.name}` };
        return done(res, "The branch could not be deleted");
      }
      case "tag": return done(await write(["tag", "--", r.name, r.at]), "The tag could not be made");
      case "tag-delete": return done(await write(["tag", "-d", "--", r.name]), "The tag could not be deleted");
      case "tag-push": return done(await net(["push", r.remote, `refs/tags/${r.name}:refs/tags/${r.name}`]), "The push failed");
      case "stash": return done(await write(["stash", "push", "--include-untracked"]), "Nothing could be stashed");
      case "stash-apply": return done(await write(["stash", "apply", r.ref]), "The stash could not be applied");
      case "stash-pop": return done(await write(["stash", "pop", r.ref]), "The stash could not be applied");
      case "stash-drop": return done(await write(["stash", "drop", r.ref]), "The stash could not be dropped");
      case "stage": return done(await write(["add", "-A", ...(r.paths?.length ? ["--", ...r.paths] : [])]), "It could not be staged");
      // `reset`, not `restore --staged`: it works before the first commit too.
      case "unstage": return done(await write(["reset", "-q", ...(r.paths?.length ? ["--", ...r.paths] : [])]), "It could not be unstaged");
      // Nothing is thrown away: the file's changes (staged too) become a stash.
      case "discard": return done(await write(["stash", "push", "--include-untracked", "-m", `Discarded: ${r.path}`, "--", r.path]), "It could not be discarded", "Kept as a stash");
      case "commit": {
        if (r.all) {
          const staged = await write(["add", "-A"]);
          if (staged.code !== 0) return { error: complaint(staged, "The changes could not be staged") };
        }
        return done(await write(["commit", "-m", r.message]), "The commit failed");
      }
      default: return { error: `Unknown request “${r.op}”` };
    }
  } catch (e) {
    return { error: String(e?.message ?? e) };
  }
}
