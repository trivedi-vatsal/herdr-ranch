// Which files a query finds and in what order. Pure: tested under node (match.test.mjs).
//
// Every word must match the path. A word scores best in the file name in one piece, then in one piece
// anywhere in the path, then as letters in order (in the name, then anywhere). A word with "/" is only
// looked for in the whole path. "name:12" or "name:12:5" goes to a line and column.

export const MOST = 20000, SHOWN = 50;
const BREAK = "/-_. ";
const RECENT = 80; // a recent file wins among equals, never over a better match

// { terms (lower case), line, column } (line and column from 1, or null).
export function parse(text) {
  let words = String(text ?? "").trim(), line = null, column = null;
  const at = /^(.*?):(\d+)(?::(\d+))?:?$/.exec(words);
  if (at) { words = at[1]; line = Number(at[2]) || null; column = (line && Number(at[3])) || null; }
  else words = words.replace(/:+$/, ""); // a colon typed before its number
  return { terms: words.toLowerCase().split(/\s+/).map((w) => w.replace(/^\.\//, "")).filter(Boolean), line, column };
}

// The listing script's output (main.js): repo top, prefix under it, "./path" lines, then a blank line.
// Gives { root, paths, cut }: `root` spelled as `cwd` where possible; `cut`: more files than `most`.
export function read(out, cwd, most = MOST) {
  const first = out.indexOf("\n"), second = first < 0 ? -1 : out.indexOf("\n", first + 1);
  if (second < 0) return { root: cwd, paths: [], cut: false };
  const top = out.slice(0, first), under = out.slice(first + 1, second).replace(/\/+$/, "");
  const root = !top || !under ? cwd : cwd.endsWith(`/${under}`) ? cwd.slice(0, -under.length - 1) : top;
  let body = out.slice(second + 1), cut = false;
  // No blank line at the end: cut short, and the last line may be half a name.
  if (!out.endsWith("\n\n")) { body = body.slice(0, body.lastIndexOf("\n") + 1); cut = true; }
  while (body.endsWith("\n")) body = body.slice(0, -1);
  // One split, not a pattern or a step per line: the engine is slow on texts this long.
  const paths = body ? (body.startsWith("./") ? body.slice(2) : body).split("\n./") : [];
  if (paths.length > most) { paths.length = most; cut = true; }
  return { root, paths, cut };
}

// The paths ready to rank: lower case, where each name begins, and all of them as one text (`blob`)
// with where each line starts in it.
export function index(paths) {
  // One lower-casing and one split for all: the engine is slow per call. A newline in a path breaks that.
  let blob = paths.join("\n").toLowerCase(), lower = blob.split("\n");
  if (lower.length !== paths.length) { lower = paths.map((p) => p.toLowerCase().replace(/\n/g, " ")); blob = lower.join("\n"); }
  const base = [], line = [];
  for (let i = 0, at = 0; i < lower.length; i++) {
    base.push(lower[i].lastIndexOf("/") + 1);
    line.push(at);
    at += lower[i].length + 1;
  }
  return { paths, lower, base, blob, line };
}

const starts = (s, i, from) => i === from || BREAK.includes(s[i - 1]);

// The letters of `term` in order in `s` from `from`: a score (closer together and at word starts is
// better), or -1. `out` collects their places.
function loose(s, from, term, out) {
  let end = from - 1;
  for (let c = 0; c < term.length; c++) if ((end = s.indexOf(term[c], end + 1)) < 0) return -1;
  // Back from the last letter, the same letters as close to it as they come.
  let at = end, words = starts(s, at, from) ? 1 : 0;
  out?.push(at);
  for (let c = term.length - 2; c >= 0; c--) {
    at = s.lastIndexOf(term[c], at - 1);
    if (starts(s, at, from)) words++;
    out?.push(at);
  }
  return 40 - Math.min(end - at + 1 - term.length, 40) + Math.min(words, 6) * 10;
}

// `term` in one piece in `s` from `from`: at a word start if it is at one anywhere. -1: nowhere.
function whole(s, from, term) {
  const first = s.indexOf(term, from);
  for (let k = first; k >= 0; k = s.indexOf(term, k + 1)) if (starts(s, k, from)) return k;
  return first;
}

// How well `term` matches the lower-case path `s` whose name starts at `b`; -1: not at all.
function score(s, b, term, out) {
  const deep = term.includes("/");
  const hit = (k) => { if (out) for (let i = 0; i < term.length; i++) out.push(k + i); };
  if (!deep) {
    const k = whole(s, b, term);
    if (k >= 0) {
      hit(k);
      // The whole name, the name without its extension, the start of the name, a word in it.
      const end = k + term.length, how = k !== b ? (starts(s, k, b) ? 150 : 0) : end === s.length ? 400 : s[end] === "." ? 350 : 300;
      return 1000 + how - Math.min(s.length - b, 99);
    }
  }
  const k = whole(s, 0, term);
  if (k >= 0) { hit(k); return 600 + (starts(s, k, 0) ? 100 : 0); }
  const v = deep ? -1 : loose(s, b, term, out);
  if (v >= 0) return 300 + v;
  const w = loose(s, 0, term, out);
  return w < 0 ? -1 : 100 + w;
}

const better = (a, b) => b.v - a.v || a.i - b.i;

// The best `most` paths for `terms`, best first, and how many match: { rows: [index], total }.
//
// Herdr's engine is slow (a loop over every path costs ~4 µs a path) and stops long tasks; `indexOf`
// is the one fast thing. So the longest word's letters are found in order in `blob`, skipping every
// line that lacks one, and only lines that have them all are scored.
export function rank(ix, terms, most = SHOWN, recent = null) {
  const { paths, lower, base, blob, line } = ix, n = paths.length;
  if (!terms.length) return { rows: paths.slice(0, most).map((_, i) => i), total: n };
  const word = terms.reduce((a, b) => (b.length > a.length ? b : a));
  // Where each letter of the word next is; asked only forward, so an answer holds until passed.
  const next = new Array(word.length).fill(-1);
  const find = (c, from) => {
    if (next[c] < from) { const at = blob.indexOf(word[c], from); next[c] = at < 0 ? Infinity : at; }
    return next[c];
  };
  const skipTo = (i, at) => { while (i + 1 < n && line[i + 1] <= at) i++; return i; };
  let top = [], floor = -Infinity, total = 0;
  for (let i = 0; i < n; i++) {
    let at = find(0, line[i]);
    if (at === Infinity) break;
    i = skipTo(i, at);
    const s = lower[i], end = line[i] + s.length;
    let c = 1;
    for (; c < word.length && (at = find(c, at + 1)) < end; c++);
    if (c < word.length) {
      if (at === Infinity) break;
      i = skipTo(i, at) - 1; // the missing letter isn't in the lines before its next place either
      continue;
    }
    let sum = 0;
    for (const term of terms) {
      const v = score(s, base[i], term, null);
      if (v < 0) { sum = -1; break; }
      sum += v;
    }
    if (sum < 0) continue;
    total++;
    // Among equals: the shorter path, then the first by name.
    const v = (sum + (recent?.has(paths[i]) ? RECENT : 0)) * 1000 - Math.min(s.length, 999);
    if (v <= floor) continue;
    top.push({ i, v });
    // Kept short as it goes: sorting every match of a short word takes too long.
    if (top.length >= most * 2) { top.sort(better); top.length = most; floor = top[most - 1].v; }
  }
  top.sort(better);
  return { rows: top.slice(0, most).map((o) => o.i), total };
}

// The file name as [{ text, hit }] pieces, hit where the words matched it.
export function pieces(ix, i, terms) {
  const path = ix.paths[i], s = ix.lower[i], b = ix.base[i], name = path.slice(b);
  if (!terms.length || s.length !== path.length) return [{ text: name, hit: false }]; // lower case changed lengths
  const at = [];
  for (const term of terms) score(s, b, term, at);
  const hit = new Set(at.filter((k) => k >= b).map((k) => k - b)), out = [];
  for (let k = 0; k < name.length; k++) {
    const last = out[out.length - 1], is = hit.has(k);
    if (last?.hit === is) last.text += name[k];
    else out.push({ text: name[k], hit: is });
  }
  return out;
}

// A word as a case-insensitive ripgrep pattern: its letters in order, anything between; every
// character but a plain letter or digit by its code point, so none of them means anything.
export const pattern = (term) => [...term].map((ch) => (/^[a-z0-9]$/i.test(ch) ? ch : `\\x{${ch.codePointAt(0).toString(16)}}`)).join(".*");
