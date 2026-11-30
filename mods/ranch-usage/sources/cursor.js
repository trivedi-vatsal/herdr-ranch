// Cursor: limits only, from cursor.com's usage summary with the cookie the owner saved in
// ~/.config/herdr-app/data/cursor-session (docs/usage.md). No Keychain, no state.vscdb.
// A source file has no imports and one default export (sources.js).

const SESSION = ".config/herdr-app/data/cursor-session";
const HINT = "Save your cursor.com WorkosCursorSessionToken cookie to ~/.config/herdr-app/data/cursor-session (chmod 600).";
// printf is a shell builtin, so the cookie never shows in a process list; curl reads its header
// from stdin (-K -). No file: says whether Cursor is installed, so the tab can show the hint.
// The endpoint is undocumented and may change shape; the note then names the keys it got.
// The HTTP status comes last, on its own line.
const READ = `if [ ! -s "$1" ]; then
  { [ -d /Applications/Cursor.app ] || command -v cursor-agent >/dev/null 2>&1; } && echo NO_COOKIE
  exit 0
fi
printf 'header = "Cookie: WorkosCursorSessionToken=%s"\\n' "$(tr -d ' \\r\\n' < "$1")" | curl -s -m 10 -w '\\n%{http_code}' -K - https://cursor.com/api/usage-summary`;

// The summary as limits: the plan's share used this billing cycle, a `month` window.
function parse(text, at) {
  let o;
  try { o = JSON.parse(text); } catch { return null; }
  const p = o?.individualUsage?.plan;
  const start = Date.parse(o?.billingCycleStart), end = Date.parse(o?.billingCycleEnd);
  const pct = typeof p?.totalPercentUsed === "number" ? p.totalPercentUsed : p?.limit > 0 ? 100 * p.used / p.limit : null;
  if (pct == null || !Number.isFinite(end)) return null;
  const windowMs = Number.isFinite(start) && end > start ? end - start : 30 * 86_400_000;
  return { at, plan: typeof o.membershipType === "string" ? o.membershipType : null, windows: [{ id: "month", name: "month", group: null, windowMs, pct, resets: end }] };
}

async function glance({ home, exec }) {
  const at = Date.now();
  const r = await exec("sh", ["-c", READ, "sh", `${home}/${SESSION}`], { timeout: 15000 });
  const out = r.stdout.trim();
  if (r.code !== 0) return { at, note: `Cursor did not answer (curl ${r.code}).` };
  if (!out) return null; // no cookie, no Cursor
  if (out === "NO_COOKIE") return { at, note: HINT };
  const cut = out.lastIndexOf("\n"), status = Number(out.slice(cut + 1)), body = cut < 0 ? "" : out.slice(0, cut);
  return parse(body, at) ?? { at, note: problem(status, body) };
}

// Why a summary didn't parse, without echoing any of it: the status, or the keys it had.
function problem(status, body) {
  if (status === 401 || status === 403) return `Cursor refused the saved cookie (HTTP ${status}): it has expired. Sign in at cursor.com and save the new WorkosCursorSessionToken cookie to ~/.config/herdr-app/data/cursor-session.`;
  if (status && status !== 200) return `Cursor answered HTTP ${status}.`;
  let o;
  try { o = JSON.parse(body); } catch { return "Cursor's usage summary was not JSON."; }
  const keys = o && typeof o === "object" ? Object.keys(o).slice(0, 8).join(", ") : typeof o;
  return `Cursor's usage summary had an unexpected shape (${keys || "empty"}).`;
}

export default {
  id: "cursor", label: "Cursor", icon: "icons/cursor.svg", glanceEvery: 10 * 60_000,
  matches: (a) => a.program?.key === "cursor" || /cursor/i.test(a.app ?? ""),
  glance, parse, problem,
};
