// Pure edits for the native editor's single exposed UTF-16 selection.
export function lineEdit(command, path, text, range) {
  if (!["move-line-up", "move-line-down", "duplicate-line", "toggle-comment"].includes(command)) return null;
  const start = Math.max(0, Math.min(text.length, range.start));
  const end = Math.max(start, Math.min(text.length, range.end));
  const rows = [];
  const re = /([^\n]*?)(\r?\n|$)/g;
  for (let m; (m = re.exec(text));) {
    rows.push({ value: m[1], eol: m[2], start: m.index });
    if (!m[2]) break;
  }
  const rowAt = (at) => {
    for (let i = rows.length - 1; i >= 0; i--) if (at >= rows[i].start) return i;
    return 0;
  };
  // EOF includes its empty final row, so a moved block keeps that row selected.
  const first = rowAt(start), last = rowAt(end > start && end < text.length ? end - 1 : end);
  const blockStart = rows[first].start;
  const blockEnd = rows[last].start + rows[last].value.length;
  const selected = rows.slice(first, last + 1);
  const join = (list, slots = list) => list.map((r, i) => r.value + (i < list.length - 1 ? slots[i].eol : "")).join("");

  if (command === "duplicate-line") {
    const content = join(selected), eol = rows[last].eol || rows.find((r) => r.eol)?.eol || "\n";
    const shift = content.length + eol.length;
    return { range: { start: blockStart, end: blockEnd }, text: content + eol + content,
      selection: { start: start + shift, end: end + shift } };
  }
  if (command === "move-line-up" || command === "move-line-down") {
    const up = command === "move-line-up";
    if (up ? first === 0 : last === rows.length - 1) return null;
    const from = up ? first - 1 : first, to = up ? last : last + 1;
    const slots = rows.slice(from, to + 1), neighbor = up ? rows[first - 1] : rows[last + 1];
    const ordered = up ? [...selected, neighbor] : [neighbor, ...selected];
    const newStart = rows[from].start + (up ? 0 : neighbor.value.length + slots[0].eol.length);
    const shift = newStart - blockStart;
    const newEnd = newStart + join(selected, rows.slice(up ? from : from + 1, up ? to : to + 1)).length
      + rows[up ? last - 1 : last + 1].eol.length;
    const endsOnFinalBlank = end > start && end === text.length && !rows[last].value && !rows[last].eol;
    return { range: { start: rows[from].start, end: rows[to].start + rows[to].value.length }, text: join(ordered, slots),
      selection: { start: Math.min(start + shift, newEnd), end: endsOnFinalBlank ? newEnd : Math.min(end + shift, newEnd) } };
  }
  if (command !== "toggle-comment") return null;
  const name = path.split("/").pop().toLowerCase(), ext = name.split(".").pop();
  let open, close = "";
  if (["js", "mjs", "cjs", "jsx", "ts", "tsx", "java", "c", "cpp", "cc", "h", "hpp", "cs", "go", "rs", "swift", "kt", "scala", "dart", "jsonc"].includes(ext)) open = "//";
  else if (["py", "rb", "sh", "bash", "zsh", "fish", "yaml", "yml", "toml", "conf", "ini", "pl", "r", "ps1", "mk"].includes(ext) || /^(makefile|dockerfile)(\.|$)/.test(name)) open = "#";
  else if (["sql", "lua"].includes(ext)) open = "--";
  else if (["html", "htm", "xml", "svg", "md", "mdx"].includes(ext)) [open, close] = ["<!--", "-->"];
  else if (["css", "scss", "less"].includes(ext)) [open, close] = ["/*", "*/"];
  else return null;
  const nonblank = selected.filter((r) => r.value.trim());
  if (!nonblank.length) return null;
  const commented = (value) => value.trimStart().startsWith(open) && (!close || value.trimEnd().endsWith(close));
  const remove = nonblank.every((r) => commented(r.value));
  if (!remove && close && nonblank.some((r) => r.value.includes(open) || r.value.includes(close))) return null;
  const patches = [];
  for (const row of nonblank) {
    const indent = row.value.match(/^[\t ]*/)[0].length;
    const at = row.start + indent;
    if (remove) {
      const body = row.value.slice(indent);
      const prefixEnd = at + open.length + (body[open.length] === " " ? 1 : 0);
      patches.push({ start: at, end: prefixEnd, text: "" });
      if (close) {
        const right = row.start + row.value.trimEnd().length - close.length;
        patches.push({ start: Math.max(prefixEnd, right - (text[right - 1] === " " ? 1 : 0)), end: right + close.length, text: "" });
      }
    } else {
      patches.push({ start: at, end: at, text: open + " " });
      if (close) patches.push({ start: row.start + row.value.length, end: row.start + row.value.length, text: " " + close });
    }
  }
  let replacement = text.slice(blockStart, blockEnd);
  for (const patch of [...patches].reverse()) replacement = replacement.slice(0, patch.start - blockStart) + patch.text + replacement.slice(patch.end - blockStart);
  const map = (at) => {
    let shift = 0;
    for (const p of patches) {
      if (p.start > at) break;
      if (p.start === p.end && p.text.startsWith(" ")) { if (p.start === at) break; }
      if (at < p.end) return p.start + shift;
      shift += p.text.length - (p.end - p.start);
    }
    return at + shift;
  };
  return { range: { start: blockStart, end: blockEnd }, text: replacement, selection: { start: map(start), end: map(end) } };
}
