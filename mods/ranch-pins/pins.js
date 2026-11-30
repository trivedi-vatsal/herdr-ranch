// Pinned spaces, kept in shared "space.pins": [{ name, folder, machine, tabs: [name] }].
// A pin is a recipe: opening it shows its live space, or makes the space again (folder, tab names).
import { shared, setShared, run, pickFolder } from "herdr";

export const KEY = "space.pins";
export const load = () => (Array.isArray(shared(KEY)) ? shared(KEY) : []);
const save = (pins) => setShared(KEY, pins);

export const recipe = (s) => ({ name: s.name, folder: s.folder, machine: s.machine ?? null, tabs: s.tabs.map((t) => (t.named ? t.name : "")) });
const same = (p, s) => (p.machine ?? null) === (s.machine ?? null) && (p.name === s.name || (p.folder && p.folder === s.folder));

export function liveOf(pin, spaces) {
  const here = spaces.filter((s) => (s.machine ?? null) === (pin.machine ?? null));
  const named = here.filter((s) => s.name === pin.name);
  const pick = (l) => l.find((s) => s.active) ?? l[0];
  return pick(named) ?? pick(here.filter((s) => pin.folder && s.folder === pin.folder)) ?? null;
}
export const pinOf = (space, pins) => pins.findIndex((p) => same(p, space));

export function pin(space, pins = load()) {
  const i = pinOf(space, pins);
  const next = i < 0 ? [...pins, recipe(space)] : pins.map((p, j) => (j === i ? recipe(space) : p));
  save(next);
  return next;
}
export function unpin(i, pins = load()) {
  const next = pins.filter((_, j) => j !== i);
  save(next);
  return next;
}
export function move(i, by, pins = load()) {
  const j = i + by;
  if (j < 0 || j >= pins.length) return pins;
  const next = [...pins];
  [next[i], next[j]] = [next[j], next[i]];
  save(next);
  return next;
}

export function open(p, live) {
  const s = liveOf(p, live);
  if (s) return run("space.select", { id: s.id });
  const { name, folder, machine, tabs = [] } = p;
  run("space.new", { name, folder, machine: machine ?? "", ...(tabs[0] ? { tab: tabs[0] } : {}) });
  for (const tab of tabs.slice(1)) run("tab.new", { folder, ...(tab ? { name: tab } : {}) });
}

export async function pinFolder() {
  const folder = await pickFolder({ prompt: "Pin a folder as a space" }).catch(() => null);
  if (folder) pin({ name: folder.replace(/\/+$/, "").split("/").pop() || "~", folder, machine: null, tabs: [] });
}