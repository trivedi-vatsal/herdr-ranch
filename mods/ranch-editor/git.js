// Read HEAD without consulting the index or changing the working tree.
export async function readHead(exec, path, on = null, previous = null) {
  if (typeof path !== "string" || !path.startsWith("/") || path.includes("\0")) throw new TypeError("Expected an absolute file path");
  const slash = path.lastIndexOf("/"), parent = path.slice(0, slash) || "/", name = path.slice(slash + 1);
  if (!name || name === "." || name === "..") return null;
  const git = (args) => exec("git", ["-C", parent, "--literal-pathspecs", ...args], { on, timeout: 10000 });
  const failed = (result) => new Error(result.stderr.trim() || `Git failed (exit ${result.code})`);
  const head = await git(["rev-parse", "--verify", "--quiet", "HEAD^{commit}"]);
  if (head.code === 1 && !head.stderr.trim() || head.code === 128 && /not a git repository/i.test(head.stderr)) return null;
  if (head.code) throw failed(head);
  const commit = head.stdout.trim();
  if (!/^[0-9a-f]{40,64}$/.test(commit)) throw new Error("Invalid Git HEAD response");
  const tree = await git(["ls-tree", "-z", commit, "--", name]);
  if (tree.code) throw failed(tree);
  if (!tree.stdout) return null;
  const entry = /^(100644|100755) blob ([0-9a-f]{40,64})\t[^\0]*\0$/.exec(tree.stdout);
  if (!entry) return null; // A tree or symlink is not the editor's file content.
  const oid = entry[2];
  if (previous?.oid === oid && typeof previous.text === "string") return previous;
  const size = await git(["cat-file", "-s", oid]);
  if (size.code) throw failed(size);
  if (!/^\d+\n?$/.test(size.stdout)) throw new Error("Invalid Git blob size");
  if (Number(size.stdout) >= 1048576) return null;
  const blob = await git(["cat-file", "blob", oid]);
  if (blob.code) throw failed(blob);
  if (/[\0\ufffd]/.test(blob.stdout)) return null;
  return { oid, text: blob.stdout };
}
