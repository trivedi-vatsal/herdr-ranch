// "Go to Open Checkout": terminal panes whose live folder is a checkout of this repository
// with the branch checked out. A space's folder and a pane's reported branch can be stale, so
// git is asked, in one shell call on the repository's machine. Checkouts match by git common
// dir identity: linked worktrees and symlinked paths match, separate clones don't.
import { exec, panes, spaces } from "herdr";

const FIND = `ref=$1; shift
common=$(git rev-parse --path-format=absolute --git-common-dir) || exit 1
i=0
for dir do
  if [ "$(git -C "$dir" symbolic-ref -q HEAD 2>/dev/null)" = "$ref" ] &&
     [ "$(git -C "$dir" rev-parse --is-inside-work-tree 2>/dev/null)" = true ] &&
     [ "$(git -C "$dir" rev-parse --path-format=absolute --git-common-dir 2>/dev/null)" -ef "$common" ]; then
    echo "$i"
  fi
  i=$((i+1))
done`;

// Terminal panes in spaces on machine `on` (one space, when given).
function candidates(on, only) {
  const where = new Map();
  for (const space of spaces()) {
    if ((space.machine ?? null) !== (on ?? null) || (only && space.id !== only)) continue;
    for (const tab of space.tabs) where.set(tab.id, { space, tab });
  }
  return panes().filter((p) => p.terminal && p.cwd && where.has(p.tab)).map((p) => ({ p, ...where.get(p.tab) }));
}

// One place per space, by space order: [{ space, name, index, tab, pane }].
export async function find({ root, on, branch, space }) {
  const dirs = [...new Set(candidates(on, space).map(({ p }) => p.cwd))];
  if (!dirs.length) return [];
  const r = await exec("sh", ["-c", FIND, "checkouts", `refs/heads/${branch}`, ...dirs], { cwd: root, on });
  if (r.code !== 0) throw new Error(r.stderr.trim() || "Could not read the branch’s checkouts.");
  const hits = new Set(r.stdout.split(/\s+/).filter(Boolean).map((i) => dirs[Number(i)]));
  const best = new Map();
  // Panes are read again: one may have moved or closed while git ran. Prefer the selected tab,
  // then the focused pane, then an agent over a shell.
  for (const { p, space: s, tab } of candidates(on, space)) {
    if (!hits.has(p.cwd)) continue;
    const score = (tab.active ? 4 : 0) + (p.focused ? 2 : 0) + (p.status ? 1 : 0);
    if ((best.get(s.id)?.score ?? -1) >= score) continue;
    best.set(s.id, { space: s.id, name: s.name, index: s.index, tab: tab.id, pane: p.pane, score });
  }
  return [...best.values()].sort((a, b) => a.index - b.index);
}
