// A space's containers: DDEV projects and Docker Compose stacks in its project folder (or up to
// DEPTH folders down), and a DDEV project it sits inside. Running state comes from `ddev list` and
// `docker compose ls` (readDdev, readCompose); never-started ones from `find` (FIND, readFound).
// Pure: runs under node. main.js runs the programs.

const DEPTH = 3; // `a/b/.ddev/config.yaml` is 3 down
const MANY = 4; // more under one folder: it holds projects, it isn't one
const COMPOSE = ["compose.yaml", "compose.yml", "docker-compose.yaml", "docker-compose.yml"];
const SKIP = ["node_modules", "vendor", ".git", "uploads", "wp-content", ".venv", "venv", "dist", "build", "target", ".devcontainer", ".next", ".cache"];

// The folder is the script's argument ($1), never its text.
export const FIND = `cd "$1" || exit 0
find . -maxdepth ${DEPTH + 1} \\( ${SKIP.map((n) => `-name '${n}'`).join(" -o ")} \\) -prune -o \\( -path '*/.ddev/config.yaml' -o ${COMPOSE.map((n) => `-name '${n}'`).join(" -o ")} \\) -type f -print 2>/dev/null | head -n 40`;

const parent = (p) => p.replace(/\/[^/]*$/, "") || "/";
export const base = (p) => p.replace(/\/+$/, "").split("/").pop();
const under = (p, dir) => p === dir || p.startsWith(`${dir}/`);
const levels = (p, dir) => p.slice(dir.length).split("/").filter(Boolean).length;

// The root, a one-level folder (/Volumes/x is two), home or anything holding it.
export function tooWide(folder, home) {
  const f = folder.replace(/\/+$/, "");
  return !f || f.split("/").filter(Boolean).length < 3 || under(home.replace(/\/+$/, ""), f);
}

// find's lines -> { ddev: [project dir], compose: [compose file's dir] }.
export function readFound(stdout, folder) {
  const ddev = new Set(), compose = new Set();
  for (const line of stdout.split("\n")) {
    if (!line.startsWith("./")) continue;
    const path = folder + line.slice(1);
    if (path.endsWith("/.ddev/config.yaml")) ddev.add(parent(parent(path)));
    else if (!path.includes("/.ddev/") && levels(parent(path), folder) <= DEPTH) compose.add(parent(path));
  }
  return { ddev: [...ddev], compose: [...compose] };
}

// `ddev list --json-output`: JSON lines, the one with `raw` lists the projects.
export function readDdev(stdout) {
  for (const line of stdout.split("\n")) {
    let d;
    try { d = JSON.parse(line); } catch { continue; }
    if (Array.isArray(d?.raw)) return d.raw.filter((p) => typeof p?.approot === "string")
      .map((p) => ({ name: p.name, dir: p.approot.replace(/\/+$/, ""), status: p.status ?? "", url: p.primary_url || null }));
  }
  return null;
}

// `docker compose ls --all --format json`, minus DDEV's own. `dev`: the project folder of a stack
// whose compose file is in `.devcontainer/` (a dev container).
export function readCompose(stdout) {
  let list;
  try { list = JSON.parse(stdout || "[]"); } catch { return null; }
  if (!Array.isArray(list)) return null;
  return list.filter((c) => typeof c?.Name === "string" && !c.Name.startsWith("ddev-") && !String(c.ConfigFiles ?? "").includes("/.ddev/"))
    .map((c) => {
      const files = String(c.ConfigFiles ?? "").split(",").filter(Boolean);
      const dev = files.find((f) => f.includes("/.devcontainer/"));
      return { name: c.Name, files, status: String(c.Status ?? ""), dev: dev ? dev.slice(0, dev.indexOf("/.devcontainer/")) || "/" : null };
    });
}

// "running" | "partial" | "stopped" | "busy".
export function ddevState(status) {
  if (status === "running") return "running";
  if (status === "starting") return "busy";
  return /unhealthy|problem/.test(status) ? "partial" : "stopped";
}

export function composeState(status) {
  if (!/running\(\d+\)/.test(status)) return /restarting/.test(status) ? "partial" : "stopped";
  return status.split(",").every((s) => s.trim().startsWith("running")) ? "running" : "partial";
}

// [{ id, kind: "ddev" | "compose", name, dir, state, url?, project?, dev? }]. `lists`: the machine's
// { ddev, compose }; `found`: readFound() of the folder.
export function stacksFor(folder, home, lists, found) {
  const f = folder.replace(/\/+$/, "");
  if (tooWide(f, home)) return [];
  const near = (dir) => under(dir, f) && levels(dir, f) <= DEPTH;
  const out = [];
  for (const p of lists?.ddev ?? []) if (near(p.dir) || (under(f, p.dir) && !tooWide(p.dir, home)))
    out.push({ id: `ddev:${p.dir}`, kind: "ddev", name: p.name, dir: p.dir, state: ddevState(p.status), url: p.url });
  for (const dir of found?.ddev ?? []) if (!out.some((s) => s.kind === "ddev" && s.dir === dir))
    out.push({ id: `ddev:${dir}`, kind: "ddev", name: base(dir), dir, state: "stopped", url: null });
  for (const c of lists?.compose ?? []) {
    // A dev container's first file may be the project's own ../docker-compose.yml: go by its project.
    const dir = c.dev ?? (c.files[0] ? parent(c.files[0]) : null);
    if (dir && near(dir)) out.push({ id: `compose:${c.name}`, kind: "compose", name: c.dev ? base(c.dev) : c.name, dir, state: composeState(c.status), project: c.name, dev: Boolean(c.dev) });
  }
  for (const dir of found?.compose ?? []) if (!out.some((s) => s.kind === "compose" && !s.dev && s.dir === dir))
    out.push({ id: `compose:${dir}`, kind: "compose", name: base(dir), dir, state: "stopped", project: null });
  return out.length > MANY ? [] : out;
}

// Several stacks on one button: busy if one is on its way, running if all are, partial if some.
export function overall(stacks, acting) {
  if (stacks.some((s) => acting[s.id] || s.state === "busy")) return "busy";
  if (stacks.every((s) => s.state === "running")) return "running";
  return stacks.some((s) => s.state !== "stopped") ? "partial" : "stopped";
}

export const title = (s) => `${s.dev ? "Dev container" : s.kind === "ddev" ? "DDEV" : "Docker"} ${s.name}`;

// The program that starts or stops a stack: [command, args] run in stack.dir.
export function command(op, s) {
  if (s.kind === "ddev") return ["ddev", [op]];
  if (op === "stop") return ["docker", ["compose", "-p", s.project ?? base(s.dir), "stop"]];
  // Existing containers start as they were made; a stack never brought up is made from its file.
  return s.project ? ["docker", ["compose", "-p", s.project, "start"]] : ["docker", ["compose", "up", "-d"]];
}
