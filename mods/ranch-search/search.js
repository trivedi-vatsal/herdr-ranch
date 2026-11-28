// What ripgrep is asked, what it answers, and a replace applied to a file's text.
// Pure: tested under node (search.test.mjs).
//
// A search `o` is { query, cs, word, regex, ignored, include, exclude, replacing, to }.

export const MOST = 2000, PER_FILE = 500;
const BEFORE = 28, AFTER = 200;

// A filter field as ripgrep globs: "src" and "*.ts" at any depth, "./src" at the top, a folder covers what's in it.
export function globs(text, exclude) {
  return String(text ?? "").split(",").map((t) => t.trim().replace(/\/+$/, "")).filter((t) => t && t !== ".").flatMap((t) => {
    const g = t.startsWith("./") ? t.slice(1) : t.startsWith("/") || t.startsWith("**/") ? t : `**/${t}`;
    return [g, `${g}/**`].map((one) => (exclude ? `!${one}` : one));
  });
}

// A path as a filter meaning only that path. A comma would split the field, so it becomes "?".
export const literal = (path) => path.replace(/[\\*?[\]{}!]/g, "\\$&").replace(/,/g, "?");

export function args(o) {
  const a = ["--json", "--no-messages", "--hidden", "--max-count", String(PER_FILE), o.cs ? "--case-sensitive" : "--ignore-case"];
  if (o.word) a.push("--word-regexp");
  if (!o.regex) a.push("--fixed-strings");
  if (o.ignored) a.push("--no-ignore");
  for (const g of ["!.git/", ...globs(o.include, false), ...globs(o.exclude, true)]) a.push("--glob", g);
  // In literal mode a `$` is a dollar, not a group.
  if (o.replacing) a.push("--replace", o.regex ? o.to : o.to.replace(/\$/g, "$$$$"));
  a.push("--regexp", o.query, "--", "./");
  return a;
}

// The replacement when ripgrep (< 14) doesn't report one: the text itself, unless it names groups.
export const plain = (o) => (o.replacing && !(o.regex && o.to.includes("$")) ? o.to : null);

// UTF-8 byte offsets (ascending) in `text` as string indexes.
export function units(text, bytes) {
  const out = [];
  let b = 0, i = 0;
  for (const want of bytes) {
    while (b < want && i < text.length) {
      const c = text.charCodeAt(i);
      if (c < 0x80) { b += 1; i += 1; }
      else if (c < 0x800) { b += 2; i += 1; }
      else if (c >= 0xd800 && c <= 0xdbff && i + 1 < text.length) { b += 4; i += 2; }
      else { b += 3; i += 1; }
    }
    out.push(i);
  }
  return out;
}

const MATCH = '{"type":"match"', SUMMARY = '{"data":', SUMMARY_END = '"type":"summary"}';
const ASCII = /^[\x00-\x7f]*$/;
const flat = (s) => s.replace(/[\t\r\n]/g, " ");

// ripgrep's JSON as { files: [{ path, matches }], count, capped }, files sorted by path.
// A match: { id, line, start, end (string indexes in `body`), hit, to (replacement or null), body (the line) }.
// Only match records are decoded (the engine is slow); the summary record means the answer is whole.
export function parse(out, fallback = null, most = MOST) {
  const files = new Map();
  let count = 0, capped = false, whole = false;
  for (let at = 0; at < out.length && count < most; ) {
    const nl = out.indexOf("\n", at);
    if (nl < 0) break; // cut mid-record
    const line = out.slice(at, nl);
    at = nl + 1;
    if (!line.startsWith(MATCH)) {
      if (line.startsWith(SUMMARY) && line.endsWith(SUMMARY_END)) whole = true;
      continue;
    }
    let d;
    try { d = JSON.parse(line).data; } catch { continue; }
    const text = d?.lines?.text, raw = d?.path?.text;
    // Non-UTF-8 lines and paths come as bytes: nothing to show or replace.
    if (typeof text !== "string" || typeof raw !== "string" || !Array.isArray(d.submatches)) continue;
    const subs = d.submatches.filter((s) => s.end > s.start);
    if (!subs.length) continue;
    const path = raw.startsWith("./") ? raw.slice(2) : raw, body = text.endsWith("\n") ? text.slice(0, -1) : text;
    const bytes = subs.flatMap((s) => [s.start, s.end]), at16 = ASCII.test(body) ? bytes : units(body, bytes);
    let file = files.get(path);
    if (!file) files.set(path, (file = { path, matches: [], lines: 0 }));
    if (++file.lines >= PER_FILE) capped = true;
    subs.forEach((s, i) => {
      if (count >= most) return void (capped = true);
      const to = typeof s.replacement?.text === "string" ? s.replacement.text : fallback;
      file.matches.push({ id: `${path}\n${d.line_number}:${s.start}`, line: d.line_number, start: at16[i * 2], end: at16[i * 2 + 1], hit: s.match?.text ?? "", to, body });
      count++;
    });
  }
  const list = [...files.values()].sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
  return { files: list, count, capped: (capped || !whole) && count > 0 };
}

// What a row shows of a match's line: { before, shown, after }, cached on the match.
export function pieces(m) {
  if (m.pieces) return m.pieces;
  const lead = m.body.length - m.body.trimStart().length, from = Math.max(lead, m.start - BEFORE);
  return (m.pieces = {
    before: flat((from > lead ? "…" : "") + m.body.slice(from, m.start)),
    shown: flat(m.hit.slice(0, AFTER)),
    after: flat(m.body.slice(m.end, m.end + AFTER)).trimEnd(),
  });
}

// ripgrep's error in one line: its last, which for a bad pattern is the reason.
export function reason(stderr) {
  const lines = stderr.split("\n").map((l) => l.trim()).filter(Boolean);
  return (lines[lines.length - 1] ?? "").replace(/^(rg: )?(error: )?/, "");
}

// `text` with `edits` (matches from parse()) replaced: { text, count }, or { stale: true } when any
// edit's line or match is no longer exactly what was searched; then nothing is replaced.
export function apply(text, edits) {
  const bom = text.charCodeAt(0) === 0xfeff ? 1 : 0; // ripgrep doesn't count a BOM as text
  const starts = new Map();
  let line = 1, at = bom;
  for (const want of [...new Set(edits.map((e) => e.line))].sort((a, b) => a - b)) {
    for (; line < want; line++) {
      const nl = text.indexOf("\n", at);
      if (nl < 0) return { stale: true };
      at = nl + 1;
    }
    starts.set(want, at);
  }
  const spans = [];
  for (const e of edits) {
    if (typeof e.to !== "string") return { stale: true };
    const from = starts.get(e.line), nl = text.indexOf("\n", from);
    if (text.slice(from, nl < 0 ? text.length : nl) !== e.body || text.slice(from + e.start, from + e.end) !== e.hit) return { stale: true };
    spans.push({ start: from + e.start, end: from + e.end, to: e.to });
  }
  spans.sort((a, b) => a.start - b.start);
  let out = "", from = 0;
  for (const s of spans) {
    if (s.start < from) return { stale: true };
    out += text.slice(from, s.start) + s.to;
    from = s.end;
  }
  return { text: out + text.slice(from), count: spans.length };
}
