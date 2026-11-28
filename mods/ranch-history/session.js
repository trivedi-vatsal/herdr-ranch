// Pure helpers for ranch-history (session.test.mjs). Spec: docs/history.md.

export const LIMIT = 100;

export function ago(ms) {
  if (!ms) return "";
  const s = Math.max(0, (Date.now() - ms) / 1000);
  if (s < 60) return "just now";
  if (s < 3600) return `${Math.floor(s / 60)}m ago`;
  if (s < 86400) return `${Math.floor(s / 3600)}h ago`;
  if (s < 86400 * 7) return `${Math.floor(s / 86400)}d ago`;
  const d = new Date(ms), pad = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export function clock(ms) {
  if (!ms) return "";
  const d = new Date(ms), pad = (n) => String(n).padStart(2, "0");
  return `${d.getMonth() + 1}/${d.getDate()} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export const inside = (path, root) =>
  Boolean(path && root && (path === root || path.startsWith(root.endsWith("/") ? root : `${root}/`)));

export const short = (path, home) => (path && home && path.startsWith(home) ? `~${path.slice(home.length)}` : path ?? "");

/** Sessions in scope ("all", or "here": inside root) whose title, folder or agent contains the query. */
export function filterSessions(sessions, { scope, root, query }) {
  const q = query.trim().toLowerCase();
  return sessions.filter((s) => (scope === "all" || inside(s.cwd, root)) &&
    (!q || [s.title, s.cwd ?? "", s.agent].some((x) => x.toLowerCase().includes(q))));
}
