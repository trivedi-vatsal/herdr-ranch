// Antigravity: limits only, from `agy -p /usage --output-format json` (no tokens used).
// A source file has no imports and one default export (sources.js).

const READ = `a=$(command -v agy 2>/dev/null || echo "$HOME/.gemini/bin/agy")
[ -x "$a" ] || exit 0
"$a" -p /usage --output-format json`;
const WINDOWS = { weekly: ["week", 7 * 86_400_000], "5h": ["5h", 5 * 3_600_000] };

// "Gemini Models" → "Gemini", "Claude and GPT models" → "Claude & GPT".
const groupName = (s) => String(s ?? "").replace(/\s+models$/i, "").replace(/\s+and\s+/i, " & ");

// The answer as limits: each group's buckets are windows; a reset in 1970 is not started.
function parse(text, at) {
  let o;
  try { o = JSON.parse(text); } catch { return null; }
  const groups = o?.command?.data?.groups;
  if (!Array.isArray(groups)) return null;
  const windows = [];
  for (const g of groups) {
    for (const b of g?.buckets ?? []) {
      const kind = WINDOWS[b?.window];
      if (!kind || typeof b.remaining_fraction !== "number") continue;
      const resets = Date.parse(b.reset_time);
      windows.push({ id: b.id ?? `${g.name}-${b.window}`, name: kind[0], group: groupName(g.name), windowMs: kind[1],
        pct: Math.round(100 * (1 - b.remaining_fraction) * 10) / 10, resets: Number.isFinite(resets) && resets > 86_400_000 ? resets : null });
    }
  }
  return windows.length ? { at, plan: null, windows } : null;
}

async function glance({ exec }) {
  const at = Date.now();
  const r = await exec("sh", ["-c", READ], { timeout: 60000 });
  if (r.code !== 0) return { at, note: `agy failed: ${(r.stderr || r.stdout || `exit ${r.code}`).trim().split("\n")[0]}` };
  if (!r.stdout.trim()) return null; // no agy
  return parse(r.stdout, at) ?? { at, note: "agy's /usage answer was not readable." };
}

export default {
  id: "antigravity", label: "Antigravity", icon: "icons/antigravity.svg", glanceEvery: 10 * 60_000,
  matches: (a) => a.program?.key === "antigravity" || /antigravity|agy/i.test(a.app ?? ""),
  glance, parse,
};
