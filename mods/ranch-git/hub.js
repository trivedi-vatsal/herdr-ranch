// GitHub marks, read-only, through `gh` on the repository's machine. No `gh`, not logged in,
// or not a GitHub repository: null, and the panel shows no marks.
import { exec } from "herdr";

const MOST = "60";
const RANK = ["fail", "running", "pass"];
// The worse of two check states.
const worse = (a, b) => (!a ? b : !b ? a : RANK.indexOf(a) <= RANK.indexOf(b) ? a : b);

// One check or run as "fail", "running", "pass", or null (skipped, neutral).
function state(status, conclusion) {
  const s = String(status ?? "").toLowerCase(), c = String(conclusion ?? "").toLowerCase();
  if (["failure", "error", "timed_out", "cancelled", "action_required", "startup_failure"].includes(c || s)) return "fail";
  if (!c && ["in_progress", "queued", "pending", "waiting", "requested", "expected"].includes(s)) return "running";
  if (c === "success" || s === "success") return "pass";
  return null;
}

async function gh(args, cwd, on) {
  const r = await exec("gh", args, { cwd, on, timeout: 20000 });
  if (r.code !== 0) throw new Error(r.stderr.trim() || "gh failed");
  return JSON.parse(r.stdout || "null");
}

// { url, running, prs: [{ branch, oid, cross, number, url, draft, checks, failUrl }],
//   runs: { sha: { state, url, name } } } or null.
export async function read(cwd, on) {
  const repo = await gh(["repo", "view", "--json", "url"], cwd, on).catch(() => null);
  if (!repo?.url) return null;
  const [prs, runs] = await Promise.all([
    gh(["pr", "list", "--state", "open", "--limit", MOST, "--json", "number,headRefName,headRefOid,isDraft,isCrossRepository,url,statusCheckRollup"], cwd, on).catch(() => []),
    gh(["run", "list", "--limit", MOST, "--json", "headSha,status,conclusion,workflowName,url"], cwd, on).catch(() => []),
  ]);
  const out = { url: repo.url, running: false, prs: [], runs: {} };
  for (const p of prs ?? []) {
    let checks = null, failUrl = null;
    for (const c of p.statusCheckRollup ?? []) {
      const s = state(c.status ?? c.state, c.conclusion);
      checks = worse(checks, s);
      if (s === "fail" && !failUrl) failUrl = c.detailsUrl || c.targetUrl || null;
    }
    out.prs.push({ branch: p.headRefName, oid: p.headRefOid, cross: Boolean(p.isCrossRepository), number: p.number, url: p.url, draft: Boolean(p.isDraft), checks, failUrl });
  }
  for (const r of runs ?? []) {
    const s = state(r.status, r.conclusion);
    if (!s) continue;
    if (s === "running") out.running = true;
    const was = out.runs[r.headSha];
    if (!was || worse(was.state, s) !== was.state) out.runs[r.headSha] = { state: s, url: r.url, name: r.workflowName };
  }
  return out;
}
