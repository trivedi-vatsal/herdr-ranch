// File snapshots and text coordinates, independent of the native UI.
export class Document {
  constructor(path, on = null, draft = null) {
    this.path = path;
    this.on = on;
    this.base = draft?.base ?? null;
    this.text = draft?.text ?? "";
    this.wrap = draft?.wrap !== false;
    this.loaded = false;
    this.disk = undefined;
    this.readonly = true;
  }

  get dirty() { return this.text !== (this.base ?? ""); }
  get conflict() { return this.disk !== undefined; }

  take(text) {
    this.readonly = text !== null && (text.length >= 1048576 || /[\0\ufffd]/.test(text));
    if (this.dirty && text !== this.base) this.disk = text;
    else {
      if (!this.dirty) this.text = text ?? "";
      this.base = text;
      this.disk = undefined;
    }
    this.loaded = true;
  }

  resolve(keep) {
    if (!this.conflict) return;
    this.base = this.disk;
    if (!keep) this.text = this.disk ?? "";
    this.disk = undefined;
  }

  async save(write) {
    if (!this.loaded || this.readonly || this.conflict) return false;
    const snapshot = this.text;
    await write(this.path, snapshot, this.base);
    this.base = snapshot;
    return true;
  }

  snapshot() { return { path: this.path, on: this.on, text: this.text, base: this.base, wrap: this.wrap }; }
}

export function selection(text, place) {
  const lines = text.split("\n");
  const line = Math.max(0, Math.min(lines.length - 1, Math.trunc(Number(place.line) || 1) - 1));
  const offset = lines.slice(0, line).reduce((n, s) => n + s.length + 1, 0);
  const column = (n) => Math.max(0, Math.min(lines[line].replace(/\r$/, "").length, Math.trunc(Number(n) || 0)));
  const start = column(place.start);
  return { start: offset + start, end: offset + Math.max(start, column(place.end ?? start)) };
}

function pattern(query, { regex = false, caseSensitive = true } = {}) {
  // shortcut: JS regex runs synchronously; move to cancellable native search for costly patterns.
  const source = regex ? query : query.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(source, `gmu${caseSensitive ? "" : "i"}`);
}

export function matches(text, query, options) {
  if (!query) return [];
  const re = pattern(query, options);
  const found = [];
  // shortcut: cap navigation/highlights; paginate if larger result sets become useful.
  for (let match; found.length < 10000 && (match = re.exec(text));) {
    found.push({ start: match.index, end: match.index + match[0].length });
    if (!match[0].length) re.lastIndex += text.codePointAt(re.lastIndex) > 0xffff ? 2 : 1;
  }
  return found;
}

export function replaceText(text, query, value, options, range = null) {
  if (!query) return text;
  let re = pattern(query, options);
  if (range) {
    re = new RegExp(re.source, re.flags.replace("g", "y"));
    re.lastIndex = range.start;
  }
  // Dollar substitutions are enabled only in regex mode, using native JS semantics.
  return text.replace(re, options?.regex ? value : () => value);
}

const WORD = /[\p{L}\p{N}_]/u;

// The word (letters, digits, underscore) touching `at`, or null.
export function wordAt(text, at) {
  let start = Math.max(0, Math.min(text.length, at)), end = start;
  while (start > 0 && WORD.test(text[start - 1])) start--;
  while (end < text.length && WORD.test(text[end])) end++;
  return end > start ? { start, end } : null;
}

// Cmd+D: with nothing selected, the word under the caret; otherwise the next place the selected
// text occurs (literal, case-sensitive) after the selection, wrapping to the top. Null when there
// is nothing else to select.
export function nextOccurrence(text, range) {
  const start = Math.max(0, Math.min(text.length, Math.min(range.start, range.end)));
  const end = Math.max(start, Math.min(text.length, Math.max(range.start, range.end)));
  if (start === end) return wordAt(text, start);
  const needle = text.slice(start, end);
  let at = text.indexOf(needle, end);
  if (at < 0) at = text.indexOf(needle);
  return at < 0 || at === start ? null : { start: at, end: at + needle.length };
}

export function indentation(path, text) {
  if (/(^|\/)Makefile(?:\.[^/]*)?$|\.mk$/i.test(path)) return { tab_size: 4, hard_tabs: true };
  const indents = text.split("\n").slice(0, 2000).filter((s) => /^\s*\S/.test(s));
  const tabs = indents.filter((s) => /^\t/.test(s)).length;
  const spaces = indents.map((s) => /^( +)\S/.exec(s)?.[1].length ?? 0).filter(Boolean);
  if (tabs > spaces.length) return { tab_size: 4, hard_tabs: true };
  const counts = new Map([[2, 0], [4, 0], [8, 0]]);
  let previous = 0;
  for (const width of spaces) {
    const step = Math.abs(width - previous);
    if (counts.has(step)) counts.set(step, counts.get(step) + 1);
    previous = width;
  }
  return { tab_size: [...counts].sort((a, b) => b[1] - a[1])[0][0], hard_tabs: false };
}

export function language(path) {
  const ext = path.split(".").pop().toLowerCase();
  return ({ md: "markdown", mdx: "markdown", js: "javascript", mjs: "javascript", cjs: "javascript", ts: "typescript", py: "python", rs: "rust", sh: "bash", yml: "yaml" })[ext] ?? ext;
}
