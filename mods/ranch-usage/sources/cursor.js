// Cursor: limits only, from cursor.com's usage summary with the cookie the owner saved in
// ~/.config/herdr-app/data/cursor-session (docs/usage.md). No Keychain, no state.vscdb.
// A source file has no imports and one default export (sources.js).

const SESSION = ".config/herdr-app/data/cursor-session";
const HINT = "Save your cursor.com WorkosCursorSessionToken cookie to ~/.config/herdr-app/data/cursor-session (chmod 600).";
// printf is a shell builtin, so the cookie never shows in a process list; curl reads its header
// from stdin (-K -). No file: says whether Cursor is installed, so the tab can show the hint.
// ponytail: undocumented endpoint, may change shape; the note shows when it does.
const READ = `if [ ! -s "$1" ]; then
  { [ -d /Applications/Cursor.app ] || command -v cursor-agent >/dev/null 2>&1; } && echo NO_COOKIE
  exit 0
fi
printf 'header = "Cookie: WorkosCursorSessionToken=%s"\\n' "$(tr -d ' \\r\\n' < "$1")" | curl -s -m 10 -K - https://cursor.com/api/usage-summary`;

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
  return parse(out, at) ?? { at, note: "Cursor's usage summary was not readable: the saved cookie may have expired." };
}

export default {
  id: "cursor", label: "Cursor", icon: "icons/cursor.svg", glanceEvery: 10 * 60_000,
  matches: (a) => a.program?.key === "cursor" || /cursor/i.test(a.app ?? ""),
  glance, parse,
};
