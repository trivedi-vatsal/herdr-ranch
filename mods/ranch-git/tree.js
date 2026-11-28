// Changed files as a folder tree, flattened to rows: folders first, then files, each by name.
// A folder whose only content is one folder is joined with it ("src/app").
// `closed(path)` says whether a folder is folded.
// Rows: { dir: true, path, name, depth, open, count } or { file, depth }.
export function rows(files, closed = () => false) {
  const node = () => ({ dirs: new Map(), files: [], count: 0 });
  const root = node();
  for (const f of files) {
    let n = root;
    n.count++;
    for (const part of f.path.split("/").slice(0, -1)) {
      if (!n.dirs.has(part)) n.dirs.set(part, node());
      n = n.dirs.get(part);
      n.count++;
    }
    n.files.push(f);
  }
  const out = [];
  const walk = (n, at, depth) => {
    for (let [name, d] of [...n.dirs].sort((a, b) => a[0].localeCompare(b[0]))) {
      while (!d.files.length && d.dirs.size === 1) {
        const [[child, next]] = d.dirs;
        name += `/${child}`;
        d = next;
      }
      const path = at ? `${at}/${name}` : name, open = !closed(path);
      out.push({ dir: true, path, name, depth, open, count: d.count });
      if (open) walk(d, path, depth + 1);
    }
    for (const file of [...n.files].sort((a, b) => a.path.localeCompare(b.path))) out.push({ file, depth });
  };
  walk(root, "", 0);
  return out;
}
