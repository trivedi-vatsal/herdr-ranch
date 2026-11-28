// The agents list's pure logic: ranks, labels, sub-agent trees and unread marks. No "herdr" import,
// so list.test.mjs runs it under node. Spec: docs/agents.md.

export const RANK = { blocked: 4, done: 3, working: 2, idle: 1 };
export const rank = (status) => RANK[status] ?? 0;
// A mark whose agent is gone goes after this long with its machine's layout readable.
export const GONE_MS = 10000;

export const machineOf = (address) => (address.includes("/") ? address.split("/")[0] : null);

export function duration(ms) {
  const m = Math.floor(ms / 60000);
  if (m < 1) return "<1m";
  if (m < 60) return `${m}m`;
  const h = Math.floor(m / 60);
  return h < 24 ? `${h}h` : `${Math.floor(h / 24)}d`;
}

// Drops what an agent puts before its title: a status glyph or spinner and the separator after it
// ("✦  Working", "⠋ - Thinking"), and Codex's "[ ! ] " / "[ . ] ". Stops at a bracket or quote
// ("[web] login") and at an emoji ("🔴 login"), except the known status marks ✋ and ⏳.
export const clean = (s) => (s ?? "").replace(/^(?:\[ [!.] \] |[✋⏳]️?(?=\s)|(?!(?:\p{Emoji}️|[#*]⃣))[^\p{L}\p{N}\p{Ps}\p{Pi}\p{Emoji_Presentation}])+/u, "").trim();

// The agent's own title when it tells something: not its address, program, a path or user@host.
export function telling(a) {
  const live = clean(a.title);
  const path = /^[~/]|^[A-Za-z]:\\/.test((a.title ?? "").replace(/^[^\p{L}\p{N}~/]+/u, ""));
  const prog = a.program ?? {};
  return live && live !== a.address && live !== prog.name && !path && !live.includes("@") && live.toLowerCase() !== prog.key ? live : "";
}

// What a row calls the agent: its tab's name, or its own title when the tab has none of its own
// (unnamed, named after the program, or shared with other agents).
export function label(a, tab, many) {
  if (!tab) return a.title || a.program?.name || "";
  const live = telling(a);
  return live && (many || !tab.named || tab.name === a.program?.name) ? live : tab.name;
}

// address -> the detail a row shows after its space: its label, except a bare tab number, which
// stays only where two rows of one space would otherwise read the same.
export function details(list, labelOf) {
  const plain = (a) => /^\d+$/.test(labelOf(a)) || labelOf(a) === "";
  const bare = {};
  for (const a of list) if (plain(a)) bare[a.space_name] = (bare[a.space_name] ?? 0) + 1;
  return new Map(list.map((a) => [a.address, !/^\d+$/.test(labelOf(a)) || bare[a.space_name] > 1 ? labelOf(a) : null]));
}

// A sub-agent's status: its own when it is a listed agent, else the terminal's word (error is
// blocked; done is idle: it reports to its parent, whose done is the news).
export function kidStatus(k, listed) {
  if (listed.has(k.address)) return listed.get(k.address);
  return k.status === "error" ? "blocked" : k.status === "done" ? "idle" : k.status;
}

// Live sub-agents of `address`, depth first: { t: terminal, lines: tree marks in front of it }.
export function tree(terminals, address, lead = []) {
  const kids = terminals.filter((k) => k.parent === address && k.state === "live");
  return kids.flatMap((k, i) => {
    const last = i === kids.length - 1;
    return [{ t: k, lines: [...lead, last ? "└" : "├"] }, ...tree(terminals, k.address, [...lead, last ? "" : "│"])];
  });
}

// Unread marks { address: { left } } less the ones that have served, or null when none changed.
// A mark goes when its agent is no longer idle, when it is focused again after another pane had the
// focus (`left`), or when it has been gone GONE_MS with its machine ready (`missing` remembers since
// when, per address; time while the machine loads doesn't count).
export function settle(marks, agents, { at, ready, missing, now }) {
  const by = new Map(agents.map((a) => [a.address, a]));
  let next = null;
  for (const [address, m] of Object.entries(marks)) {
    const a = by.get(address);
    let keep = m;
    if (!a) {
      if (!ready(machineOf(address))) delete missing[address];
      else if (now - (missing[address] ??= now) >= GONE_MS) keep = null;
    } else {
      delete missing[address];
      if (a.status !== "idle" || (a.focused && m.left)) keep = null;
      else if (!m.left && !a.focused && at && at !== a.pane) keep = { left: true };
    }
    if (keep === m) continue;
    next ??= { ...marks };
    if (keep) next[address] = keep;
    else { delete next[address]; delete missing[address]; }
  }
  return next;
}
