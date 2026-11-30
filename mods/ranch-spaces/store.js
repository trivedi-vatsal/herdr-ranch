// What the sidebar, its menu and its naming dialog share through Herdr: the folder model, the
// menu's hand-offs, and hide names.

import { shared, setShared } from "herdr";
import * as model from "./model.js";
import * as alias from "./alias.js";
import { title } from "./stacks.js";

const KEY = "space.folders";
export const load = () => model.parse(shared(KEY));

// Writes only a real change (every write redraws every mod), and only when `save`. Returns the model.
export function change(fn, save = true) {
  const m = load();
  fn(m);
  if (save && model.canon(m) !== model.canon(load())) setShared(KEY, m);
  return m;
}

// The menu popup is gone before its work would finish, so it leaves a request the sidebar takes
// (once; one older than 10 s was left by a window that closed). Kinds: "open", "stack".
export const request = (kind, r) => setShared(`ranch-spaces.${kind}`, { ...r, at: Date.now() });
export const waiting = (kind) => Boolean(shared(`ranch-spaces.${kind}`));
export function take(kind) {
  const r = shared(`ranch-spaces.${kind}`);
  if (!r) return null;
  setShared(`ranch-spaces.${kind}`, null);
  return Date.now() - (r.at ?? 0) < 10000 ? r : null;
}

// Hide names (ranch-hide): only what's drawn changes.
export const hidden = () => shared("ranch-hide.hidden") === true;
export const space = (name) => (hidden() ? alias.project(name) : name);
export const repo = space;
export const branch = (name) => (hidden() ? alias.branch(name) : name);
export const machine = (name) => (name && hidden() ? alias.machine(name) : name);
export const stack = (s) => title(hidden() ? { ...s, name: alias.project(s.name) } : s);
// Folder name by id: made up and distinct while hidden, given in id order so the sidebar and the
// menu agree.
export function folderName(m) {
  if (!hidden()) return (f) => f.name;
  const out = new Map(), taken = new Set();
  for (const f of model.folders(m).sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))) {
    const n = alias.folder(f.name, taken);
    taken.add(n);
    out.set(f.id, n);
  }
  return (f) => out.get(f.id) ?? f.name;
}
