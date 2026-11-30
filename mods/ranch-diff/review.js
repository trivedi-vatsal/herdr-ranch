// Branch review: ranges, viewed signatures and line notes. Every git read goes through the
// `git(args)` the caller gives, on the checkout's machine. No app imports: tested under node.

export const branchName = (ref) => ref.replace(/^refs\/(heads|remotes)\//, "");
// The shared, persisted state of one comparison: { checkpoint, viewed, notes }.
export const storeKey = (req) => "ranch-diff.review." + JSON.stringify([req.on ?? null, req.root, req.source.branch, req.source.base]);
const oid = (s) => /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/.test(s || "");
export const patchArgs = (from, tip, path) => ["diff", "--no-ext-diff", "--no-textconv", "--no-renames", "--no-color", "-U3", from, tip, "--", path];

// What to compare: fork → tip, or the reviewed tip → tip when the checkpoint still leads there
// (unless `scope` is "full").
export async function range(git, source, checkpoint, scope = "auto") {
  const resolve = async (ref) => {
    if (!/^refs\/(heads|remotes)\//.test(ref)) throw new Error("Choose a local or remote branch.");
    const r = await git(["rev-parse", "--verify", "--end-of-options", ref + "^{commit}"]);
    if (r.code || !oid(r.stdout.trim())) throw new Error("Branch is unavailable: " + branchName(ref));
    return r.stdout.trim();
  };
  const [tip, base] = await Promise.all([resolve(source.branch), resolve(source.base)]);
  const m = await git(["merge-base", base, tip]);
  if (m.code || !oid(m.stdout.trim())) throw new Error("These branches have no readable common ancestor.");
  const fork = m.stdout.trim();
  let notice = "", since = false;
  if (checkpoint) {
    if (checkpoint.fork !== fork) notice = "The common ancestor changed. Showing the whole branch.";
    else if (checkpoint.tip === tip) notice = "This revision was marked reviewed.";
    else if (oid(checkpoint.tip) && (await git(["merge-base", "--is-ancestor", checkpoint.tip, tip])).code === 0) since = true;
    else notice = "The reviewed commit is outside this history. Showing the whole branch.";
  }
  const incremental = since && scope !== "full";
  return { tip, fork, checkpoint, since, incremental, from: incremental ? checkpoint.tip : fork, notice };
}

// `diff --raw --no-abbrev -z`: path → { before, after, signature, mark }. The modes and blob ids
// on both sides change whenever that file's diff does.
export function rawFiles(text) {
  const f = text.split("\0"), out = new Map();
  for (let i = 0; i + 1 < f.length; i += 2) {
    if (!f[i].startsWith(":")) continue;
    const [oldMode, newMode, oldId, newId, mark] = f[i].slice(1).split(" ");
    const before = `${oldMode}:${oldId}`, after = `${newMode}:${newId}`;
    out.set(f[i + 1], { before, after, signature: `${before} ${after}`, mark: mark === "T" ? "M" : mark });
  }
  return out;
}

// Viewing a follow-up completes the whole-branch tick only when the file was unchanged at the
// checkpoint, or its earlier whole-branch diff was already ticked.
export function markSince(viewed, file, fullKey) {
  const full = file.full;
  if (full && (full.before === file.before || viewed[fullKey] === `${full.before} ${file.before}`)) viewed[fullKey] = full.signature;
}

// Where a note can go: each changed line, "old<n>" / "new<n>" → { side, line, text, before,
// after }, with the exact text of it and of its neighbours on that side.
export function anchors(hunks) {
  const out = new Map();
  for (const h of hunks) {
    for (const [side, take, start] of [["old", "-", h.old], ["new", "+", h.next]]) {
      const list = h.lines.filter((l) => l.kind === take || l.kind === " ");
      list.forEach((l, i) => {
        if (l.kind !== take || l.original == null) return;
        out.set(side + (start + i), { side, line: start + i, text: l.original, before: list[i - 1]?.original ?? null, after: list[i + 1]?.original ?? null });
      });
    }
  }
  return out;
}

// The one changed line with the same side, text and context, or null.
export function relocate(anchor, candidates) {
  const found = [...candidates.values()].filter((c) => c.side === anchor.side && c.text === anchor.text
    && (anchor.before === null || anchor.before === c.before) && (anchor.after === null || anchor.after === c.after));
  return found.length === 1 ? found[0] : null;
}

export function feedback(source, tip, notes) {
  return [`Review of ${branchName(source.branch)} against ${branchName(source.base)} at ${tip}`, ...notes.map(({ note, line }) =>
    `${JSON.stringify(note.path)}:${line} (${note.anchor.side} side, originally ${note.revision.slice(0, 12)})\n> ${note.anchor.text}\n${note.body}`)].join("\n\n");
}
