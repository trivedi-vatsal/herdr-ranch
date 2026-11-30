// What the sidebar shows and in what order, from the folder model and the spaces' git. Pure: runs
// under node. A row `r` is { w: SpaceInfo, g: git info | null, key: project key, known: git asked,
// settled: known or waited long enough }.

import { has, folder, folders, folderOf, moveSpace, admit, prune } from "./model.js";

// The whole leading emoji (Herdr's rule, shared with its spaces mod and picker).
export const EMOJI = /^(?:[#*0-9]️?⃣|\p{Regional_Indicator}{2}|(?:\p{Emoji_Presentation}|(?=[\u{1F000}-\u{1FFFF}])\p{Extended_Pictographic}|\p{Extended_Pictographic}(?=️)|\p{Emoji_Modifier_Base}(?=\p{Emoji_Modifier}))️?[\p{Emoji_Modifier}\u{E0020}-\u{E007F}]*(?:‍\p{Extended_Pictographic}️?\p{Emoji_Modifier}?)*)(?![\p{Grapheme_Extend}\p{Emoji_Modifier}‍])/u;
export const avatar = (name) => EMOJI.exec(name)?.[0] ?? ([...name][0]?.toUpperCase() ?? "?");

const base = (path) => path.replace(/\/+$/, "").split("/").pop();
// A repo's name from its common git dir: the folder holding .git, a bare repo's own name, or the
// folder holding a hidden bare repo (<project>/.bare).
export function repoName(common) {
  if (common.endsWith("/.git")) return base(common.slice(0, -5));
  const own = base(common);
  return own === ".bare" ? base(common.slice(0, -own.length - 1)) : own.replace(/\.git$/, "");
}

// What a space's place is remembered by: its repo, else its folder; nothing for "~" or home.
// `at`: JSON [machine, dir]; `dir`: where the space is.
export function projectKey(w, g, at, dir, home) {
  if (g) return `repo:${g.repo}`;
  const d = (dir ?? "").replace(/\/+$/, "");
  if (!d || (!w.named && w.name === "~") || (!w.machine && d === home.replace(/\/+$/, ""))) return null;
  return `dir:${at}`;
}

// The git tail's words, only where unusual: no repo on a worktree row or when the name says it, no
// branch on main/master or when the name says it. Case and a leading emoji don't count.
export function tail(g, tree, name) {
  const emoji = EMOJI.exec(name)?.[0];
  const names = [name.toLowerCase(), (emoji ? name.slice(emoji.length).trim() : name).toLowerCase()];
  const same = (a) => names.includes(a.toLowerCase());
  const branch = g.branch ?? "detached";
  return {
    repo: tree || same(g.name) ? "" : g.name,
    branch: same(branch) || branch === "main" || branch === "master" ? "" : branch,
  };
}

// Is a row a worktree drawn under its repo's main checkout?
export function nesting(list) {
  const mains = new Set(list.filter((r) => r.g && !r.g.linked).map((r) => r.g.repo));
  return (r) => Boolean(r.g?.linked && mains.has(r.g.repo));
}

// Brings the model up to date with the spaces there are. `last`: space -> project key when its git
// was last known (only changes seen while running move anything). `gone(id)`: closed for sure.
// Returns the new `last`.
export function sync(m, list, last, now, gone) {
  const nested = nesting(list);
  // New spaces: a worktree right after its main space, else admit() decides.
  for (const r of list) {
    if (!r.settled || has(m, r.w.id)) continue;
    const main = nested(r) && list.find((o) => o.g && !o.g.linked && o.g.repo === r.g.repo && has(m, o.w.id));
    if (!main || !moveSpace(m, r.w.id, { folder: folderOf(m, main.w.id)?.id ?? null, after: main.w.id })) admit(m, r.w.id, r.key, now);
  }
  // A loose space that cd'd into a filed project joins that project's folder.
  const seen = {};
  for (const r of list) {
    const id = r.w.id, before = last[id];
    seen[id] = r.known ? r.key : before;
    if (!r.known || before === undefined || !r.key || r.key === before || nested(r) || !m.root.includes(id)) continue;
    const f = folder(m, m.projects[r.key]);
    if (f) moveSpace(m, id, { folder: f.id });
  }
  // Filed spaces keep their project remembered, also once their git becomes known.
  const byId = new Map(list.map((r) => [r.w.id, r]));
  for (const f of folders(m)) for (const id of f.spaces) {
    const r = byId.get(id);
    if (r?.known && r.key) m.projects[r.key] ??= f.id;
  }
  prune(m, gone);
  return seen;
}

// The sidebar top to bottom: { r, kids } for a space (kids: worktree rows under it) and
// { f, members: [{ r, kids }] } for a folder. Spaces not in the model yet go last.
export function tree(m, list) {
  const nested = nesting(list);
  const byId = new Map(list.map((r) => [r.w.id, r]));
  const placed = new Set();
  const node = (id) => {
    const r = byId.get(id);
    if (!r || nested(r)) return null;
    const first = r.g && !r.g.linked && !placed.has(r.g.repo);
    if (first) placed.add(r.g.repo);
    return { r, kids: first ? list.filter((k) => nested(k) && k.g.repo === r.g.repo) : [] };
  };
  const top = m.root.map((e) => (typeof e === "string" ? node(e) : { f: e, members: e.spaces.map(node).filter(Boolean) }));
  for (const r of list) if (!has(m, r.w.id)) top.push(node(r.w.id));
  return top.filter(Boolean);
}

// The space order Herdr should have: the drawn order, each machine's spaces together (machines in
// the order Herdr lists them). `ids`: Herdr's order now.
export function target(top, ids, machineOf) {
  const drawn = top.flatMap((e) => (e.f ? e.members : [e])).flatMap((n) => [n.r.w.id, ...n.kids.map((k) => k.w.id)]);
  const flat = [...new Set([...drawn, ...ids])].filter((id) => ids.includes(id));
  return [...new Set(ids.map(machineOf))].flatMap((on) => flat.filter((id) => machineOf(id) === on));
}

// The space.move calls ({ id, index } 1-based) that turn `order` into `goal`, each index counted
// after the moves before it.
export function moves(order, goal) {
  const now = [...order], out = [];
  goal.forEach((id, i) => {
    const from = now.indexOf(id);
    if (from === i || from === -1) return;
    out.push({ id, index: i + 1 });
    now.splice(i, 0, now.splice(from, 1)[0]);
  });
  return out;
}

// Avatar colours: closed spaces' entries go, every space but an unnamed "~" gets the least-used.
// Null when nothing changes.
const PALETTE = ["ansi6", "ansi3", "ansi4", "ansi5", "ansi2", "ansi1"];
export function colors(old, sp) {
  const kept = Object.fromEntries(Object.entries(old).filter(([id]) => sp.some((s) => s.id === id)));
  let changed = Object.keys(kept).length !== Object.keys(old).length;
  for (const s of sp) {
    if (kept[s.id] || s.name === "~") continue;
    const uses = (c) => Object.values(kept).filter((v) => v === c).length;
    kept[s.id] = PALETTE.reduce((best, c) => (uses(c) < uses(best) ? c : best));
    changed = true;
  }
  return changed ? kept : null;
}
