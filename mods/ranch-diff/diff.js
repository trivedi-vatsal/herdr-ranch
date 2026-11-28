// What `git diff` prints, as rows to draw. No app imports: tested under node.

// A read writes nothing under .git (the pane watches it) and takes a path literally.
export const READ = ["--no-optional-locks", "--literal-pathspecs", "-c", "core.fsmonitor=false", "-c", "diff.autoRefreshIndex=false"];
export const DIFF = ["diff", "--no-ext-diff", "--no-textconv", "--no-color", "--no-renames"];
export const PATCH = [...DIFF, "--full-index", "--src-prefix=a/", "--dst-prefix=b/", "--line-prefix=", "--submodule=short"];

// The most patch lines kept, and the longest line shown.
export const MOST = 6000, LONG = 2000;

// Tabs to 4-column stops: text draws a tab as nothing.
const untab = (s) => s.includes("\t") ? s.replace(/[^\t]*\t/g, (m) => m.slice(0, -1).padEnd(m.length - 1 - (m.length - 1) % 4 + 4)) : s;
export const showLine = (s) => untab(s.length > LONG ? `${s.slice(0, LONG)}…` : s);

// { hunks: [{ old, oldCount, next, nextCount, note, lines: [{ kind, text, original? }], patch? }],
//   binary, cut, conflict, header }. `originals` keeps each line's exact text (review notes);
// `patches` keeps the raw lines of each hunk and the file header (hunk staging).
export function parse(text, { originals = false, patches = false } = {}) {
  const out = { hunks: [], binary: false, cut: false, conflict: false, header: [] };
  let hunk = null, count = 0;
  for (const line of text.split("\n")) {
    const raw = line.endsWith("\r") ? line.slice(0, -1) : line;
    if (raw.startsWith("@@@")) { out.conflict = true; continue; }
    const at = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@ ?(.*)$/.exec(raw);
    if (at) {
      hunk = { old: +at[1], oldCount: +(at[2] ?? 1), next: +at[3], nextCount: +(at[4] ?? 1), note: at[5], lines: [] };
      if (patches) hunk.patch = [line];
      out.hunks.push(hunk);
    } else if (!hunk) {
      if (raw.startsWith("Binary files ") || raw.startsWith("GIT binary patch")) out.binary = true;
      if (patches && line) out.header.push(line);
    } else if (line === "\\ No newline at end of file") {
      hunk.patch?.push(line);
    } else if (raw[0] === " " || raw[0] === "+" || raw[0] === "-") {
      if (++count > MOST) { out.cut = true; break; }
      const body = raw.slice(1);
      hunk.patch?.push(line);
      hunk.lines.push({ kind: raw[0], text: showLine(body), ...(originals && body.length <= LONG ? { original: body } : {}) });
    }
  }
  return out;
}

// A file git doesn't have yet: one hunk of added lines.
export function added(text) {
  const all = text.replace(/\r?\n$/, "").split(/\r?\n/);
  const lines = all.slice(0, MOST).map((l) => ({ kind: "+", text: showLine(l) }));
  return { hunks: text ? [{ old: 0, oldCount: 0, next: 1, nextCount: all.length, note: "", lines }] : [], cut: all.length > MOST };
}

// One hunk as a patch for `git apply --cached`, exactly as git printed it (tabs, CRLF, the
// missing-newline marker). A modification carries only the text headers, so a mode change stays
// unstaged. Null when the hunk can't be applied alone.
export function hunkPatch(parsed, index) {
  const { hunks, cut, binary, conflict, header } = parsed, hunk = hunks[index];
  if (cut || binary || conflict || !hunk?.patch || !header[0]?.startsWith("diff --git ")) return null;
  const modes = header.flatMap((l) => /^(?:(?:old|new|new file|deleted file) mode |index [a-f0-9]+\.\.[a-f0-9]+ )(\d{6})$/.exec(l)?.slice(1) ?? []);
  if (!modes.length || modes.some((m) => m !== "100644" && m !== "100755")) return null;
  const fileMode = header.find((l) => /^(new|deleted) file mode /.test(l));
  if (fileMode && (hunks.length !== 1 || (hunk.oldCount && hunk.nextCount))) return null;
  const paths = header.filter((l) => l.startsWith("--- ") || l.startsWith("+++ "));
  if (paths.length !== 2) return null;
  const patch = [header[0], ...(fileMode ? [fileMode] : []), ...paths, ...hunk.patch].join("\n") + "\n";
  // Passed as one shell argument: no stdin through exec.
  return patch.length <= 20000 && !/[\0�]/.test(patch) ? patch : null;
}

// Rows to draw: { kind: "hunk", hunk, old, next, note } before each hunk, then
//   unified: { kind: " " | "-" | "+", old?, next?, text, pair }
//   split:   { left, right }, each { kind, n, text, pair } or null
// A removed run and the added run after it are paired line by line; `pair` is the other
// line's text, which words() compares with.
export function rows(hunks, split) {
  const out = [];
  hunks.forEach((h, i) => {
    out.push({ kind: "hunk", hunk: i, old: h.old, next: h.next, note: h.note });
    let old = h.old, next = h.next, del = [], add = [];
    const flush = () => {
      if (split) {
        for (let k = 0; k < Math.max(del.length, add.length); k++) {
          out.push({ left: del[k] ? { kind: "-", n: del[k].n, text: del[k].text, pair: add[k]?.text ?? null } : null,
            right: add[k] ? { kind: "+", n: add[k].n, text: add[k].text, pair: del[k]?.text ?? null } : null });
        }
      } else {
        del.forEach((l, k) => out.push({ kind: "-", old: l.n, text: l.text, pair: add[k]?.text ?? null }));
        add.forEach((l, k) => out.push({ kind: "+", next: l.n, text: l.text, pair: del[k]?.text ?? null }));
      }
      del = []; add = [];
    };
    for (const l of h.lines) {
      if (l.kind === "-") { if (add.length) flush(); del.push({ n: old++, text: l.text }); }
      else if (l.kind === "+") add.push({ n: next++, text: l.text });
      else {
        flush();
        out.push(split ? { left: { kind: " ", n: old, text: l.text, pair: null }, right: { kind: " ", n: next, text: l.text, pair: null } }
          : { kind: " ", old, next, text: l.text, pair: null });
        old++; next++;
      }
    }
    flush();
  });
  return out;
}

export const widest = (hunks) => hunks.reduce((n, h) => h.lines.reduce((m, l) => Math.max(m, l.text.length), n), 0);

// A line as words, runs of space, and single other characters (whole code points).
const tokens = (s) => s.match(/[A-Za-z0-9_]+|\s+|[^A-Za-z0-9_\s]/gu) ?? [];

// The parts of `text` not in `other`, as [[start, end]]: null when the lines share too little
// (under 30%) for marks to mean anything, or are too long to compare.
export function words(text, other) {
  if (other == null || text === other) return null;
  const a = tokens(text), b = tokens(other);
  if (!a.length || !b.length || a.length > 300 || b.length > 300) return null;
  const w = b.length + 1, lcs = new Uint16Array((a.length + 1) * w);
  for (let i = a.length - 1; i >= 0; i--) {
    for (let j = b.length - 1; j >= 0; j--) lcs[i * w + j] = a[i] === b[j] ? lcs[(i + 1) * w + j + 1] + 1 : Math.max(lcs[(i + 1) * w + j], lcs[i * w + j + 1]);
  }
  const out = [];
  let i = 0, j = 0, at = 0, kept = 0, total = 0;
  while (i < a.length) {
    const len = a[i].length, blank = !a[i].trim();
    if (j < b.length && a[i] === b[j]) { if (!blank) { kept += len; total += len; } j++; }
    else if (j < b.length && lcs[i * w + j + 1] >= lcs[(i + 1) * w + j]) { j++; continue; }
    else {
      if (!blank) total += len;
      if (out.at(-1)?.[1] === at) out.at(-1)[1] = at + len; else out.push([at, at + len]);
    }
    i++; at += len;
  }
  return total && kept / total >= 0.3 ? out : null;
}

// A number for the added and removed lines only: the same with 3 lines of context or all.
export function changes(hunks) {
  let h = 5381;
  for (const hunk of hunks) {
    for (const l of hunk.lines) {
      if (l.kind === " ") continue;
      const s = l.kind + l.text;
      for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) | 0;
    }
  }
  return h;
}

// `--numstat -z`: { path: { add, del } }.
export function parseNumstat(text) {
  const out = {};
  for (const entry of text.split("\0")) {
    const [add, del, ...path] = entry.split("\t");
    if (path.length) out[path.join("\t")] = { add: Number(add) || 0, del: Number(del) || 0 };
  }
  return out;
}

// `--name-status -z`: [{ path, mark }] in git's order; a type change reads as M.
export function parseNameStatus(text) {
  const f = text.split("\0"), out = [];
  for (let i = 0; i + 1 < f.length; i += 2) if (f[i]) out.push({ mark: f[i][0] === "T" ? "M" : f[i][0], path: f[i + 1] });
  return out;
}
