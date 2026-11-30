// The folder model kept in shared `space.folders` (docs/spaces.md). Pure: runs under node.
//   { root: [spaceId | { id, name, folded, on, spaces: [spaceId] }],
//     projects: { projectKey: folderId }, next: { folder, at } | null }
// Change a parsed copy with these functions, then save it (store.js).

const NEXT_MS = 30000; // how long "New space here" waits for its space

const isFolder = (e) => e !== null && typeof e === "object";
const ref = (e) => (isFolder(e) ? e.id : e);
const machine = (v) => (typeof v === "string" && v !== "" ? v : null);
// "<machine>/<id>" away, bare here.
export const machineOf = (id) => (id.includes("/") ? id.slice(0, id.lastIndexOf("/")) : null);
export const clean = (name) => String(name ?? "").replace(/\s+/g, " ").trim().slice(0, 60);

// A repaired copy: malformed entries dropped, a space listed twice stays where it's first.
export function parse(raw) {
  const seen = new Set(), ids = new Set(), root = [];
  const fresh = (id) => typeof id === "string" && id !== "" && !seen.has(id) && Boolean(seen.add(id));
  for (const e of Array.isArray(raw?.root) ? raw.root : []) {
    if (typeof e === "string") { if (fresh(e)) root.push(e); continue; }
    if (!isFolder(e) || typeof e.id !== "string" || !e.id || ids.has(e.id)) continue;
    const list = Array.isArray(e.spaces) ? e.spaces : [];
    const on = "on" in e ? machine(e.on) : typeof list[0] === "string" ? machineOf(list[0]) : null;
    ids.add(e.id);
    root.push({ id: e.id, name: clean(e.name) || "Folder", folded: Boolean(e.folded), on, spaces: list.filter((s) => typeof s === "string" && machineOf(s) === on && fresh(s)) });
  }
  const projects = {};
  if (isFolder(raw?.projects)) for (const [k, v] of Object.entries(raw.projects)) if (ids.has(v)) projects[k] = v;
  const next = isFolder(raw?.next) && ids.has(raw.next.folder) ? { folder: raw.next.folder, at: Number(raw.next.at) || 0 } : null;
  return { root, projects, next };
}

// The same text for the same model, whatever order the store keeps object keys in.
export const canon = (m) => JSON.stringify([
  m.root.map((e) => (isFolder(e) ? [e.id, e.name, e.folded, e.on, e.spaces] : e)),
  Object.entries(m.projects).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)),
  m.next ? [m.next.folder, m.next.at] : null,
]);

export const folders = (m) => m.root.filter(isFolder);
export const folder = (m, id) => folders(m).find((f) => f.id === id) ?? null;
export const folderOf = (m, space) => folders(m).find((f) => f.spaces.includes(space)) ?? null;
export const has = (m, space) => m.root.includes(space) || Boolean(folderOf(m, space));

function take(m, space) {
  for (const list of [m.root, ...folders(m).map((f) => f.spaces)]) {
    const i = list.indexOf(space);
    if (i !== -1) list.splice(i, 1);
  }
}

// Index in `list` for { start } | { before: ref } | { after: ref }; the end otherwise.
function slot(list, { start, before, after }) {
  const at = (r) => list.findIndex((e) => ref(e) === r);
  if (start) return 0;
  if (before !== undefined && at(before) !== -1) return at(before);
  if (after !== undefined && at(after) !== -1) return at(after) + 1;
  return list.length;
}

// dest: { folder: id | null (root), start | before | after }. Refused into another machine's folder.
export function moveSpace(m, space, dest = {}) {
  const f = dest.folder ? folder(m, dest.folder) : null;
  if (dest.folder && (!f || f.on !== machineOf(space))) return false;
  take(m, space);
  const list = f ? f.spaces : m.root;
  list.splice(slot(list, dest), 0, space);
  return true;
}

// A person's move: the space, its worktree spaces right after it, and the project memory.
// `keys`: space id -> project key (null: nothing to remember it by).
export function file(m, space, dest, { kids = [], keys = {} } = {}) {
  if (!moveSpace(m, space, dest)) return false;
  const into = folderOf(m, space)?.id ?? null;
  kids.reduce((last, kid) => (moveSpace(m, kid, { folder: into, after: last }), kid), space);
  const key = keys[space];
  if (!key) return true;
  if (into) m.projects[key] = into;
  else if (!folder(m, m.projects[key])?.spaces.some((s) => keys[s] === key)) delete m.projects[key];
  return true;
}

// A space the model hasn't seen: into the folder waiting for it, else its project's folder, else
// last at the root. Only into a folder of its own machine; another machine's wait goes on.
export function admit(m, space, key, now) {
  if (has(m, space)) return;
  const on = machineOf(space);
  const mine = (f) => (f?.on === on ? f : null);
  const due = m.next && now - m.next.at < NEXT_MS ? folder(m, m.next.folder) : null;
  const waiting = mine(due);
  if (!due || waiting) m.next = null;
  const f = waiting ?? (key ? mine(folder(m, m.projects[key])) : null);
  (f ? f.spaces : m.root).push(space);
  if (waiting && key) m.projects[key] ??= waiting.id;
}

// Drops spaces `gone(id)` says are closed. Folders stay.
export function prune(m, gone) {
  m.root = m.root.filter((e) => isFolder(e) || !gone(e));
  for (const f of folders(m)) f.spaces = f.spaces.filter((s) => !gone(s));
}

export function addFolder(m, name, dest = { start: true }, on = null) {
  const id = `fd${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
  m.root.splice(slot(m.root, dest), 0, { id, name: clean(name) || "Folder", folded: false, on: machine(on), spaces: [] });
  return id;
}

export function renameFolder(m, id, name) {
  const f = folder(m, id);
  if (f && clean(name)) f.name = clean(name);
}

export function moveFolder(m, id, dest = {}) {
  const i = m.root.findIndex((e) => ref(e) === id && isFolder(e));
  if (i === -1 || dest.before === id || dest.after === id) return;
  const [f] = m.root.splice(i, 1);
  m.root.splice(slot(m.root, dest), 0, f);
}

// Its spaces take its place at the root; nothing closes.
export function removeFolder(m, id) {
  const i = m.root.findIndex((e) => ref(e) === id && isFolder(e));
  if (i === -1) return;
  m.root.splice(i, 1, ...m.root[i].spaces);
  for (const [k, v] of Object.entries(m.projects)) if (v === id) delete m.projects[k];
  if (m.next?.folder === id) m.next = null;
}

export function setFolded(m, id, folded) {
  const f = folder(m, id);
  if (f) f.folded = Boolean(folded);
}

// "New space here": the next new space on the folder's machine goes in.
export function expect(m, id, now) {
  if (folder(m, id)) m.next = { folder: id, at: now };
}
