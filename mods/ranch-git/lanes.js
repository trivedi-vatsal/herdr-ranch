// Graph lanes: which column each commit sits in and the line segments drawn in its row.
// Pure; tested in lanes.test.mjs.
//
// Input is newest first, every commit before its parents (`git log --date-order`). `open[i]`
// is what column i waits for below the current row: { sha, color, loose } or null. A column
// that ends is left null rather than removed, so columns to its right never shift and lines
// passing a row stay straight; the leftmost free column is reused to keep the graph narrow.
// (Approach after pvigier's and DoltHub's write-ups on commit-graph drawing.)

// Segment ends: top of the row, the commit's dot, bottom of the row.
export const TOP = 0, MID = 1, BOTTOM = 2;

// commits: [{ sha, parents, loose? }]. `loose` marks the uncommitted row: its line down to its
// parent is dashed. Returns { rows: [{ lane, color, lines: [[fromLane, fromY, toLane, toY, color, loose]] }], width }.
export function layout(commits) {
  const open = [];
  let nextColor = 0, width = 0;
  const free = () => {
    const i = open.indexOf(null);
    return i >= 0 ? i : open.push(null) - 1;
  };
  const waiting = (sha) => open.findIndex((l) => l?.sha === sha);

  const rows = commits.map((commit) => {
    const lines = [];
    let lane = waiting(commit.sha), color;
    if (lane < 0) { lane = free(); color = nextColor++; } // a branch tip
    else color = open[lane].color;

    // Lines from above: those waiting for this commit end at its dot; the rest pass through.
    open.forEach((l, i) => {
      if (!l) return;
      if (l.sha === commit.sha) { lines.push([i, TOP, lane, MID, l.color, l.loose]); open[i] = null; }
      else lines.push([i, TOP, i, BOTTOM, l.color, l.loose]);
    });
    open[lane] = null;

    commit.parents.forEach((parent, n) => {
      let to = waiting(parent);
      if (n === 0) {
        // The first parent continues in this column and colour, unless a column to the left
        // already waits for it (this branch merges into that one there).
        const loose = commit.loose ? 1 : 0;
        if (to < 0 || to > lane) { to = lane; open[lane] = { sha: parent, color, loose }; }
        lines.push([lane, MID, to, BOTTOM, color, loose]);
      } else {
        // A merge's other parents get a column and colour of their own.
        if (to < 0) { to = free(); open[to] = { sha: parent, color: nextColor++, loose: 0 }; }
        lines.push([lane, MID, to, BOTTOM, open[to].color, 0]);
      }
    });
    while (open.length && open.at(-1) === null) open.pop();
    for (const l of lines) width = Math.max(width, l[0] + 1, l[2] + 1);
    width = Math.max(width, lane + 1);
    return { lane, color, lines };
  });
  return { rows, width };
}
