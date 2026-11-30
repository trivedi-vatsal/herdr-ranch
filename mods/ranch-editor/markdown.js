const item = /^([ \t]*)([-+*]|\d{1,9}[.)])([ \t]+)(?:\[([ xX])\]([ \t]+))?(.*)$/;

function edit(start, end, text, a = start, b = a) {
  return { range: { start, end }, text, selection: { start: a, end: b } };
}

function linesAt(text, range) {
  const start = range.start ? text.lastIndexOf("\n", range.start - 1) + 1 : 0;
  const last = range.end > range.start && text[range.end - 1] === "\n" ? range.end - 1 : range.end;
  let end = text.indexOf("\n", last);
  if (end < 0) end = text.length;
  if (text[end - 1] === "\r") end--;
  return { start, end };
}

export function markdownEdit(command, text, range) {
  const selected = text.slice(range.start, range.end);
  const marks = { bold: "**", italic: "*", code: "`", strikethrough: "~~" };
  if (command in marks) {
    let mark = marks[command];
    if (command === "code") {
      const selectedMark = /^(`+)([\s\S]*?)\1$/.exec(selected);
      if (selectedMark && !selectedMark[2].startsWith("`") && !selectedMark[2].endsWith("`")) {
        let inner = selectedMark[2];
        if (inner.startsWith(" ") && inner.endsWith(" ") && inner.trim()) inner = inner.slice(1, -1);
        return edit(range.start, range.end, inner, range.start, range.start + inner.length);
      }
      const before = /(`+)( ?)$/.exec(text.slice(0, range.start));
      const after = /^( ?)(`+)/.exec(text.slice(range.end));
      if (before && after && before[1] === after[2] && before[2] === after[1]) {
        return edit(range.start - before[0].length, range.end + after[0].length, selected, range.start - before[0].length, range.end - before[0].length);
      }
      let longest = 0;
      for (const run of selected.matchAll(/`+/g)) longest = Math.max(longest, run[0].length);
      mark = "`".repeat(longest + 1);
      const pad = selected.startsWith("`") || selected.endsWith("`") || selected.startsWith(" ") && selected.endsWith(" ") && selected.trim() ? " " : "";
      const n = mark.length + pad.length;
      return edit(range.start, range.end, mark + pad + selected + pad + mark, range.start + n, range.end + n);
    }
    const n = mark.length;
    const italicSelected = command !== "italic" || /^\*+/.exec(selected)?.[0].length % 2 === 1 && /\*+$/.exec(selected)?.[0].length % 2 === 1;
    if (italicSelected && selected.length >= n * 2 && selected.startsWith(mark) && selected.endsWith(mark)) {
      const inner = selected.slice(n, -n);
      return edit(range.start, range.end, inner, range.start, range.start + inner.length);
    }
    const italicAround = command !== "italic" || /\*+$/.exec(text.slice(0, range.start))?.[0].length % 2 === 1 && /^\*+/.exec(text.slice(range.end))?.[0].length % 2 === 1;
    if (italicAround && text.slice(range.start - n, range.start) === mark && text.slice(range.end, range.end + n) === mark) {
      return edit(range.start - n, range.end + n, selected, range.start - n, range.end - n);
    }
    return edit(range.start, range.end, mark + selected + mark, range.start + n, range.end + n);
  }
  if (command === "link") {
    const label = selected || "text";
    const value = `[${label}](url)`;
    const start = range.start + (selected ? label.length + 3 : 1);
    return edit(range.start, range.end, value, start, start + (selected ? 3 : label.length));
  }
  if (!["bullets", "numbers", "tasks"].includes(command)) return null;
  const bounds = linesAt(text, range);
  const rows = text.slice(bounds.start, bounds.end).split("\n");
  const parsed = rows.map((row) => item.exec(row.replace(/\r$/, "")));
  const all = parsed.some(Boolean) && parsed.every((m, i) => !rows[i].trim() || m && (command === "tasks" ? m[4] !== undefined : m[4] === undefined && (command === "numbers" ? /^\d/.test(m[2]) : /^[-+*]$/.test(m[2]))));
  const checked = all && command === "tasks" && parsed.every((m, i) => !rows[i].trim() || /[xX]/.test(m[4]));
  let number = 0;
  const next = rows.map((row, i) => {
    const cr = row.endsWith("\r") ? "\r" : "";
    const body = row.replace(/\r$/, ""), m = parsed[i];
    if (!body.trim() && rows.length > 1) return row;
    const indent = m?.[1] ?? /^[ \t]*/.exec(body)[0];
    const content = m ? m[6] : body.slice(indent.length);
    let marker = "";
    if (command === "tasks") marker = `- [${all && !checked ? "x" : " "}] `;
    else if (!all) marker = command === "bullets" ? "- " : `${++number}. `;
    return indent + marker + content + cr;
  }).join("\n");
  return edit(bounds.start, bounds.end, next, bounds.start, bounds.start + next.length);
}

function inFence(text) {
  let fence = null;
  for (const line of text.split("\n")) {
    const m = /^ {0,3}(`{3,}|~{3,})(.*)$/.exec(line.replace(/\r$/, ""));
    if (!m) continue;
    if (!fence && !(m[1][0] === "`" && m[2].includes("`"))) fence = m[1];
    else if (fence && m[1][0] === fence[0] && m[1].length >= fence.length && !m[2].trim()) fence = null;
  }
  return fence !== null;
}

// Called only by submit after native Enter; a change/undo alone must never continue a list.
export function continueList(text, range) {
  if (range.start !== range.end) return null;
  const caret = range.start, start = caret ? text.lastIndexOf("\n", caret - 1) + 1 : 0;
  if (!start || !/^[ \t]*$/.test(text.slice(start, caret))) return null;
  const previousStart = start > 1 ? text.lastIndexOf("\n", start - 2) + 1 : 0;
  const previous = text.slice(previousStart, start).replace(/\r?\n$/, "");
  const m = item.exec(previous);
  if (!m || inFence(text.slice(0, previousStart))) return null;
  const eol = text[start - 2] === "\r" ? "\r\n" : "\n";
  if (!m[6].trim()) return edit(previousStart + m[1].length, caret, eol + m[1], previousStart + m[1].length + eol.length + m[1].length);
  let marker = m[2], end = caret, tail = "";
  if (/^\d/.test(marker)) {
    const currentEnd = text.indexOf("\n", caret);
    const after = currentEnd < 0 ? [] : text.slice(currentEnd + 1).split("\n");
    const siblings = [];
    for (let i = 0; i < after.length; i++) {
      const next = item.exec(after[i].replace(/\r$/, ""));
      if (next && next[1].length > m[1].length) continue;
      if (!next || next[1] !== m[1] || !/^\d/.test(next[2]) || next[2].slice(-1) !== marker.slice(-1)) break;
      siblings.push({ i, match: next });
    }
    const aboveStart = previousStart > 1 ? text.lastIndexOf("\n", previousStart - 2) + 1 : 0;
    const above = item.exec(text.slice(aboveStart, previousStart).replace(/\r?\n$/, ""));
    const ones = Number.parseInt(marker) === 1 && (siblings.some(({ match }) => Number.parseInt(match[2]) === 1) || above?.[1] === m[1] && above[2].slice(-1) === marker.slice(-1) && Number.parseInt(above[2]) === 1) && siblings.every(({ match }) => Number.parseInt(match[2]) === 1);
    let number = ones ? 1 : Number.parseInt(marker) + 1;
    marker = `${number}${marker.slice(-1)}`;
    if (!ones && siblings.length) {
      for (const { i, match } of siblings) after[i] = match[1] + `${++number}${match[2].slice(-1)}` + after[i].slice(match[1].length + match[2].length);
      tail = text.slice(caret, currentEnd + 1) + after.join("\n");
      end = text.length;
    }
  }
  const prefix = m[1] + marker + m[3] + (m[4] === undefined ? "" : `[ ]${m[5]}`);
  return edit(start, end, prefix + tail, start + prefix.length);
}
