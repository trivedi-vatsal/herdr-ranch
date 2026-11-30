// Running ripgrep (and stopping it), replace and undo on disk, and the menu's requests to the panel.
import { exec, shared, setShared, readTextFile, writeTextFile } from "herdr";
import * as search from "./search.js";
import { saveRemote } from "./remote.js";

const KEY = "ranch-search.request", FRESH = 10000;
const TIMEOUT = 20000, BYTES = 3000000;

export const base = (path) => path.slice(path.lastIndexOf("/") + 1);
export const parent = (path) => path.slice(0, Math.max(0, path.lastIndexOf("/")));

// The menu popup is gone before anything it starts could finish, so it leaves a request for the panel.
export const request = (r) => setShared(KEY, { ...r, at: Date.now() });
export const waiting = () => Boolean(shared(KEY));
export function take() {
  const r = shared(KEY);
  if (!r) return null;
  setShared(KEY, null);
  return Date.now() - (r.at ?? 0) < FRESH ? r : null;
}

// $1 most matches, $2 most bytes, $3 token, $4 awk filter, then ripgrep's own arguments (never part of
// this text). awk keeps only match records and the summary, and exits after $1 matches, which ends rg.
// The shell's PID sits in a file named by the token so stop() can end it. 127: no ripgrep.
const PID = 'f="${TMPDIR:-/tmp}/herdr-ranch-search.$t"';
const FIND = `command -v rg >/dev/null 2>&1 || exit 127; n=$1; c=$2; t=$3; p=$4; shift 4; ${PID}; echo $$ > "$f"; rg "$@" | LC_ALL=C awk -v n="$n" "$p" | head -c "$c"; s=$?; rm -f "$f"; exit $s`;
const KEEP = 'index($0, "{\\"type\\":\\"match\\"") == 1 { if (++k > n) exit; print; next } index($0, "{\\"data\\":") == 1 { print }';
const STOP = `t=$1; ${PID}; [ -f "$f" ] || exit 0; p=$(cat "$f"); rm -f "$f"; [ -n "$p" ] && pkill -TERM -P "$p"; exit 0`;

export const token = () => `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`;

// Herdr can't cancel an exec: this ends the search's ripgrep on its machine. Never rejects.
export const stop = (id, on) => exec("sh", ["-c", STOP, "ranch-search", id], { on, timeout: 5000 }).catch(() => null);

// Searches `root` on `on`. Resolves with search.parse()'s answer, { error, pattern? }, or { stale } when
// `stale()` says nobody wants it any more (parsing is most of a search's time).
export async function find(root, on, o, id, stale) {
  let done;
  try { done = await exec("sh", ["-c", FIND, "ranch-search", String(search.MOST), String(BYTES), id, KEEP, ...search.args(o)], { cwd: root, on, timeout: TIMEOUT }); }
  catch (e) {
    const said = String(e?.message ?? e), late = /tim(ed|e) ?out/i.test(said);
    if (late) await stop(id, on); // Herdr ends only the shell
    return { error: late ? "The search took too long: narrow it with a filter" : said };
  }
  if (stale()) return { stale: true };
  if (done.code === 127) return { error: `ripgrep (rg) is not installed on ${on ?? "this computer"}` };
  let found;
  try { found = search.parse(done.stdout, search.plain(o)); }
  catch (e) { return { error: `ripgrep's answer could not be read: ${e?.message ?? e}` }; }
  if (!found.count && done.stderr.trim()) return { error: search.reason(done.stderr), pattern: /regex parse error|error parsing/i.test(done.stderr) };
  return found;
}

// Writes `text` only if the file is still `expected`; throws otherwise.
const write = (path, on, text, expected) => (on ? saveRemote(exec, on, path, text, expected) : writeTextFile(path, text, expected));
const why = (e) => (e?.code === 73 ? "changed while it was replaced" : String(e?.message ?? e));

// plan: [{ path, edits }]. Each file is read, checked against the search, and written back only if it
// is still the text read. Resolves with { changed: [{ path, abs, before, after, count }], missed: [{ path, why }] }.
export async function replace(root, on, plan, tick) {
  const changed = [], missed = [];
  for (const [i, { path, edits }] of plan.entries()) {
    const abs = `${root}/${path}`;
    tick(i + 1);
    let text;
    try { text = await readTextFile(abs, { on }); }
    catch { missed.push({ path, why: "can't be read here (too large, or not text)" }); continue; }
    if (text === null) { missed.push({ path, why: "is no longer there" }); continue; }
    if (text.includes("\0") || text.includes("�")) { missed.push({ path, why: "is not plain UTF-8 text" }); continue; }
    const out = search.apply(text, edits);
    if (out.stale) { missed.push({ path, why: "changed since the search" }); continue; }
    if (out.text === text) continue;
    try { await write(abs, on, out.text, text); }
    catch (e) { missed.push({ path, why: why(e) }); continue; }
    changed.push({ path, abs, before: text, after: out.text, count: out.count });
  }
  return { changed, missed };
}

// Puts each file back, where it is still exactly what the replace wrote.
export async function restore(on, files) {
  let restored = 0;
  const missed = [];
  for (const f of files) {
    try { await write(f.abs, on, f.before, f.after); restored++; }
    catch (e) { missed.push({ path: f.path, why: e?.code === 73 ? "changed since the replace" : String(e?.message ?? e) }); }
  }
  return { restored, missed };
}
