// Where in a file a clicked link points. Pure: runs under node (place.test.mjs).

// Tried in order; each gives [line, column?]. A range or an anchor gives its first line.
const FORMS = [
  /#L(\d+)(?:-L?\d+)?$/,          // f#L5, f#L5-9, f#L5-L9
  /:(\d+)-L?\d+$/,                // f:5-9
  /:(\d+)(?::(\d+))?:?$/,         // f:5, f:5:3, f:5:
  /\((\d+)(?:,\s*(\d+))?\):?$/,   // f(5), f(5,3)
];
const positive = (n) => (Number(n) > 0 ? Number(n) : null);

// "src/app.ts:42:7." → { path: "src/app.ts", line: 42, col: 7 }. A sentence's final period is dropped.
export function splitPlace(text) {
  const t = (text ?? "").replace(/\.$/, "");
  for (const form of FORMS) {
    const m = form.exec(t);
    if (m) return { path: t.slice(0, m.index), line: positive(m[1]), col: positive(m[2]) };
  }
  return { path: t, line: null, col: null };
}

// The file's path on a remote machine (Herdr resolves local ones): absolute, a file:// URI, or
// relative to the terminal's folder. Null when it can't be known (`~`: the remote home isn't known).
export function remotePath(path, cwd) {
  let p = path;
  if (p.startsWith("file://")) {
    try { p = decodeURIComponent(new URL(p).pathname); } catch { return null; }
  }
  if (p.startsWith("/")) return p;
  if (p.startsWith("~") || !cwd) return null;
  return `${cwd.replace(/\/+$/, "")}/${p.replace(/^\.\//, "")}`;
}
