// The side of ranch-actions that touches the world: the saved list, the target terminal, runs,
// background jobs and the agent writer. Spec: docs/actions.md.

import { exec, hc, notify, readTextFile, writeTextFile, shared, setShared, spaces, panes, focused, home, appHome } from "herdr";
import * as fs from "fs/promises";
import * as A from "./actions.js";

export const MOD = "ranch-actions";
const REV = "ranch-actions.rev", JOBS = "ranch-actions.jobs";
const KEEP_RUNS = 20, TIMEOUT_MIN = 30, LABEL = "ranch-actions";

const dataDir = () => `${appHome().replace(/\/+$/, "")}/data`;
const listPath = () => `${dataDir()}/ranch-actions.json`;
const ownDir = (sub) => `${dataDir()}/ranch-actions/${sub}`;
export const scriptsDir = () => ownDir("scripts");
const outPath = (id) => `${ownDir("output")}/${id}.txt`;
export const homeDir = () => home().replace(/\/+$/, "");

export const fail = (name, body) => notify({ title: name ? `Ranch Actions: ${name}` : "Ranch Actions", body, level: "error", timeout: 8000 });
export const errText = (e) => String(e?.message ?? e);

// ---- the list ------------------------------------------------------------------------------

export const listRev = () => shared(REV) ?? null;

/** { list, text } or, for a broken file, { list: null, error }. */
export async function loadList() {
  const text = await readTextFile(listPath());
  if (text == null) return { list: [], text: null };
  try {
    const json = JSON.parse(text);
    return { list: (Array.isArray(json?.actions) ? json.actions : []).map(A.normalize), text };
  } catch (e) {
    return { list: null, error: `ranch-actions.json: ${errText(e)}` };
  }
}

/** Applies `change(list) => list` to the newest file and saves it. Returns the new list. */
export async function updateList(change) {
  await fs.mkdir(dataDir(), { recursive: true }).catch(() => null);
  for (let i = 0; ; i++) {
    const cur = await loadList();
    if (!cur.list) throw new Error(cur.error);
    const list = change(cur.list);
    try {
      await writeTextFile(listPath(), `${JSON.stringify({ actions: list }, null, 2)}\n`, cur.text);
      setShared(REV, Date.now());
      return list;
    } catch (e) {
      if (i === 2) throw e;
    }
  }
}

export const upsert = (d) => (list) => (list.some((x) => x.id === d.id) ? list.map((x) => (x.id === d.id ? d : x)) : [...list, d]);

// ---- target and context --------------------------------------------------------------------

/** The terminal to run in: the focused one, else the tab's focused terminal pane, else its first. */
export function currentTarget() {
  const f = focused();
  if (!f?.tab) return null;
  const inTab = panes().filter((p) => p.tab === f.tab && p.terminal && p.cwd);
  const p = (f.terminal && f.cwd && { terminal: f.terminal, cwd: f.cwd, branch: inTab.find((x) => x.terminal === f.terminal)?.branch })
    || inTab.find((x) => x.focused) || inTab[0];
  return p ? { space: f.space, tab: f.tab, terminal: p.terminal, folder: p.cwd, branch: p.branch ?? null } : null;
}

const git = (folder, args) => exec("git", ["-C", folder, ...args], { timeout: 8000 })
  .then((r) => (r.code === 0 ? r.stdout.trim() : ""), () => "");
const pad = (n) => String(n).padStart(2, "0");

/** The values of the variables at the target. Git runs only for the names in `need`. */
export async function context(target, need = new Set(["repo_name"])) {
  const sp = spaces().find((s) => s.id === target.space);
  if (sp?.machine) throw new Error(`This space is on ${sp.machine}: Ranch Actions runs on this computer only.`);
  const now = new Date();
  const v = {
    folder: target.folder, space: sp?.name ?? "", tab: sp?.tabs.find((t) => t.id === target.tab)?.name ?? "",
    terminal: target.terminal, home: homeDir(), branch: target.branch ?? "", repo: "", repo_name: "",
    date: `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`, time: `${pad(now.getHours())}:${pad(now.getMinutes())}`,
  };
  if (need.has("repo") || need.has("repo_name")) {
    v.repo = await git(target.folder, ["rev-parse", "--show-toplevel"]);
    v.repo_name = v.repo.split("/").pop();
  }
  if (need.has("branch") && !v.branch) v.branch = await git(target.folder, ["branch", "--show-current"]);
  return v;
}

// ---- runs ----------------------------------------------------------------------------------

/** { text } or { error, info }. A missing file is info, not a fault. */
export async function scriptText(a) {
  if (a.source !== "file") return { text: a.script };
  if (!a.file.trim()) return { error: "No script file yet. Write its path, or click Write with an agent…", info: true };
  const text = await readTextFile(A.expandHome(a.file, homeDir())).catch(() => null);
  return text == null ? { error: `The file ${a.file} does not exist yet.`, info: true } : { text };
}

/** Everything a run needs, without side effects: { shell, expanded, how } or { error, info? }. */
export async function prepare(a, target, answers = null) {
  if (!target) return { error: "Open Ranch Actions from a tab with a terminal." };
  try {
    const src = await scriptText(a);
    if (src.error) return src;
    if (!src.text.trim()) return { error: "The script is empty.", info: true };
    const need = A.usedVars(src.text);
    if (A.filterParts(a.filter).some((p) => !A.isFolderPart(p))) need.add("repo_name");
    const values = await context(target, need);
    if (!A.filterMatches(a.filter, values)) return { error: `Runs only in ${A.filterParts(a.filter).join(", ")}.`, info: true };
    const shell = A.shellOf(a);
    const how = a.where === "background"
      ? `In the background in ${A.shortPath(target.folder, homeDir())} · ${A.SHELL_LABEL[shell]} · stops after ${TIMEOUT_MIN} min`
      : `New tab in ${A.shortPath(target.folder, homeDir())} · ${A.SHELL_LABEL[shell]}`;
    return { shell, how, expanded: A.expand(src.text, values, shell, answers).trim() };
  } catch (e) {
    return { error: errText(e) };
  }
}

/** Writes the expanded script to runs/ and keeps the newest KEEP_RUNS. */
async function writeRun(name, ext, text) {
  const dir = ownDir("runs");
  await fs.mkdir(dir, { recursive: true });
  const path = `${dir}/${Date.now().toString(36)}-${A.slug(name).slice(0, 32)}.${ext}`;
  await fs.writeFile(path, text);
  const old = (await fs.readdir(dir).catch(() => [])).sort().slice(0, -KEEP_RUNS);
  for (const f of old) await fs.unlink(`${dir}/${f}`).catch(() => null);
  return path;
}

/** `tab.new` through the CLI, which answers with the tab or an error (run() answers nothing). */
async function newTab(cmd) {
  const r = await exec("herdr-app", ["do", "tab.new", JSON.stringify(cmd)]);
  let reply = null;
  try { reply = JSON.parse(r.stdout); } catch { /* below */ }
  if (r.code !== 0 || !reply?.tab) throw new Error(reply?.error?.message ?? reply?.error ?? (r.stderr.trim() || "The tab did not open."));
}

/** Runs an action. Returns "tab", "background", or null after an error toast. */
export async function runAction(a, target, answers = null) {
  try {
    const p = await prepare(a, target, answers);
    if (p.error) throw new Error(p.error);
    if (a.where === "background" && isRunning(jobs()[a.id])) throw new Error("It is already running in the background.");
    const argv = A.argvFor(p.shell, await writeRun(a.name, A.runExt(a, p.shell), `${p.expanded}\n`));
    if (a.where === "background") await startJob(a, argv, target.folder);
    else await newTab({ space: target.space, folder: target.folder, name: a.name, argv });
    return a.where;
  } catch (e) {
    fail(a.name, errText(e));
    return null;
  }
}

// ---- background jobs -----------------------------------------------------------------------

export function jobs() {
  const v = shared(JOBS);
  return v && typeof v === "object" && !Array.isArray(v) ? v : {};
}
export const isRunning = (j) => j?.status === "running";
export const anyRunning = () => Object.values(jobs()).some(isRunning);
const putJob = (id, patch) => { const all = jobs(); setShared(JOBS, { ...all, [id]: { ...all[id], ...patch } }); };

/** Forgets the job of a deleted action. */
export function dropJob(id) {
  const all = jobs();
  if (!all[id] || isRunning(all[id])) return;
  const { [id]: _gone, ...rest } = all;
  setShared(JOBS, rest);
  fs.unlink(outPath(id)).catch(() => null);
}

async function startJob(a, argv, cwd) {
  const r = await hc(["run", "--bg", "--json", "--no-parent", "--no-notify", "--label", `${LABEL}=${a.id}`, "--cwd", cwd, "--", ...argv]);
  let address = null;
  try { address = JSON.parse(r.stdout)?.address ?? null; } catch { /* below */ }
  if (r.code !== 0 || !address) throw new Error((r.stderr || r.stdout || "hc run failed").trim());
  setShared(JOBS, { ...jobs(), [a.id]: { status: "running", name: a.name, address, started: Date.now(), ended: null, code: null, reason: "" } });
  notify({ title: a.name, body: "Running in the background.", level: "info", timeout: 4000 });
}

/** The core terminal of a job, { gone: true } when it is not there (or not ours), or null when hc did not answer. */
async function terminalOf(id, j) {
  const r = await hc(["get", j.address, "--json"]).catch(() => null);
  if (!r) return null;
  let t = null;
  try { t = JSON.parse(r.stdout || r.stderr || "null"); } catch { return null; }
  if (t?.error) return t.error.kind === "not_found" ? { gone: true } : null;
  t = t?.terminal ?? t;
  if (r.code !== 0 || !t) return null;
  return t.labels?.[LABEL] === id ? t : { gone: true };
}

const screen = (address) => hc(["read", address, "--lines", "2000"]).then((r) => (r.code === 0 ? r.stdout.replace(/\s+$/, "") : ""), () => "");

/** The output of an action's job: live while it runs, else the saved file. */
export async function jobOutput(id) {
  const j = jobs()[id];
  if (!j) return "";
  return isRunning(j) ? screen(j.address) : (await readTextFile(outPath(id)).catch(() => null)) ?? "";
}

export async function stopJob(id) {
  const j = jobs()[id];
  if (!isRunning(j)) return;
  putJob(id, { stopping: true });
  await hc(["kill", j.address]).catch(() => null);
}

const took = (ms) => (ms < 60000 ? `${Math.max(1, Math.round(ms / 1000))} s` : `${Math.round(ms / 60000)} min`);

/** Checks the running jobs once: timeouts and ends. The status copy calls it while one runs. */
export async function checkJobs() {
  for (const [id, j] of Object.entries(jobs())) {
    if (!isRunning(j) || Date.now() - (j.ending ?? 0) < 60000) continue;
    const t = await terminalOf(id, j);
    if (!t) continue;
    if (!t.gone && t.state !== "finished") {
      if (Date.now() - j.started > TIMEOUT_MIN * 60000 && !j.stopping) {
        putJob(id, { stopping: true, timedOut: true });
        await hc(["kill", j.address]).catch(() => null);
      }
      continue;
    }
    // Marked before the first await: a second copy that sees the end skips it.
    putJob(id, { ending: Date.now() });
    await finish(id, jobs()[id], t.gone ? null : t);
  }
}

async function finish(id, j, t) {
  const text = t ? await screen(j.address) : "";
  const code = t?.exit_code ?? null;
  const last = text.split(/\r?\n/).map((s) => s.trim()).filter(Boolean).pop() ?? "";
  const status = !t ? "lost" : j.timedOut ? "timed out" : j.stopping ? "stopped" : code === 0 ? "ok" : "failed";
  const reason = {
    lost: "The background terminal is gone: herdr-core restarted, or it was removed.",
    "timed out": `Stopped after ${TIMEOUT_MIN} min. A background job cannot answer a question.`,
    failed: `Exit code ${code ?? "?"}${last ? `: ${last}` : "."}`,
  }[status] ?? "";
  await fs.mkdir(ownDir("output"), { recursive: true }).then(() => fs.writeFile(outPath(id), text ? `${text}\n` : "")).catch(() => null);
  if (t) await hc(["rm", j.address]).catch(() => null);
  const ended = Date.now();
  putJob(id, { status, code, ended, reason, ending: null });
  const body = status === "ok" ? `Done in ${took(ended - j.started)}.`
    : status === "stopped" ? `Stopped after ${took(ended - j.started)}.`
    : `${reason} Open Ranch Actions to see the output.`;
  notify({ title: j.name, body, level: status === "ok" || status === "stopped" ? "info" : "error", timeout: status === "ok" ? 6000 : 10000 });
}

// ---- the agent writer ----------------------------------------------------------------------

/** Opens a tab where `agent` writes (or changes) the script file at `path`. */
export async function startWriter({ path, name, agent, what, space }) {
  const folder = path.replace(/\/[^/]*$/, "") || "/";
  // fs/promises writes only under ~/.config/herdr-app; the folder may be anywhere.
  await exec("mkdir", ["-p", folder]);
  const exists = (await readTextFile(path).catch(() => null)) != null;
  await newTab({ space, folder, name: `Script: ${name}`.slice(0, 40), focus: true, argv: agent.run, task: A.writerTask(exists, path, what) });
}
