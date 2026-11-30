const MOST_EDITS = 80;
const MOST_WORK = 20000;
const CENTER = MOST_EDITS + 1;
const MOST_LINES = 50000;

// A bounded Myers search: common ends are trimmed before allocating its trace.
export function compare(base, text) {
  if (base === text) return { marks: [], lines: text.split("\n").length, coarse: false };
  const before = base ? base.split("\n") : [], after = text ? text.split("\n") : [];
  const lines = after.length || 1;
  // shortcut: dense files use one whole-file mark; refine only with a cancellable native diff.
  if (before.length > MOST_LINES || after.length > MOST_LINES) {
    return { marks: [{ kind: !base ? "added" : !text ? "deleted" : "changed", start: 0, end: after.length }], lines, coarse: true };
  }
  let start = 0, oldEnd = before.length, end = after.length;
  while (start < oldEnd && start < end && before[start] === after[start]) start++;
  while (oldEnd > start && end > start && before[oldEnd - 1] === after[end - 1]) { oldEnd--; end--; }
  const result = (marks, coarse = false) => ({ marks, lines, coarse });
  if (oldEnd === start) return result([{ kind: "added", start, end }]);
  if (end === start) return result([{ kind: "deleted", start, end: start }]);
  const a = before.slice(start, oldEnd), b = after.slice(start, end);
  const trace = [], frontier = new Int32Array(CENTER * 2 + 1);
  let work = 0;
  for (let distance = 0; distance <= MOST_EDITS; distance++) {
    trace.push(frontier.slice());
    for (let diagonal = -distance; diagonal <= distance; diagonal += 2) {
      if (++work > MOST_WORK) return coarse();
      let x = diagonal === -distance || diagonal !== distance && frontier[CENTER + diagonal - 1] < frontier[CENTER + diagonal + 1]
        ? frontier[CENTER + diagonal + 1] : frontier[CENTER + diagonal - 1] + 1;
      let y = x - diagonal;
      while (x < a.length && y < b.length && a[x] === b[y]) {
        x++; y++;
        if (++work > MOST_WORK) return coarse();
      }
      frontier[CENTER + diagonal] = x;
      if (x >= a.length && y >= b.length) return result(marks(trace, a.length, b.length, start));
    }
  }
  return coarse();

  // shortcut: large/repetitive diffs share one mark; raise bounds only after native timing checks.
  function coarse() { return result([{ kind: "changed", start, end }], true); }
}

function marks(trace, x, y, offset) {
  const steps = [];
  for (let distance = trace.length - 1; distance >= 0; distance--) {
    const frontier = trace[distance], diagonal = x - y;
    const previous = diagonal === -distance || diagonal !== distance && frontier[CENTER + diagonal - 1] < frontier[CENTER + diagonal + 1]
      ? diagonal + 1 : diagonal - 1;
    const oldX = frontier[CENTER + previous], oldY = oldX - previous;
    const equal = Math.min(x - oldX, y - oldY);
    if (equal > 0) { steps.push(["equal", equal]); x -= equal; y -= equal; }
    if (distance) {
      if (x === oldX) { steps.push(["added", 1]); y--; }
      else { steps.push(["deleted", 1]); x--; }
    }
  }
  const found = [];
  let at = offset, beginning = at, added = 0, removed = 0;
  function flush() {
    if (added || removed) found.push({ kind: added && removed ? "changed" : added ? "added" : "deleted", start: beginning, end: at });
    added = removed = 0;
  }
  for (const [kind, count] of steps.reverse()) {
    if (kind === "equal") { flush(); at += count; }
    else {
      if (!added && !removed) beginning = at;
      if (kind === "added") { added += count; at += count; }
      else removed += count;
    }
  }
  flush();
  return found;
}

export function markRange(text, mark) {
  const rows = text.split("\n");
  const start = Math.max(0, Math.min(rows.length - 1, mark.start));
  const end = Math.max(start + 1, Math.min(rows.length, mark.end));
  const at = (line) => line === 0 ? 0 : line >= rows.length ? text.length : rows.slice(0, line).join("\n").length + 1;
  return { start: at(start), end: at(end) };
}

export function nextMark(marks, text, cursor, direction) {
  if (!marks.length) return -1;
  if (marks.length === 1) return 0;
  const lines = text.split("\n").length;
  const line = text.slice(0, cursor).split("\n").length - 1;
  const inside = cursor > (cursor ? text.lastIndexOf("\n", cursor - 1) + 1 : 0);
  const starts = marks.map((mark) => Math.max(0, Math.min(lines - 1, mark.start)));
  if (direction < 0) {
    for (let i = starts.length - 1; i >= 0; i--) if (starts[i] < line || starts[i] === line && inside) return i;
    return marks.length - 1;
  }
  const index = starts.findIndex((at) => at > line);
  return index < 0 ? 0 : index;
}
