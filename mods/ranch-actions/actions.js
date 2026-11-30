// Pure logic of ranch-actions: the saved action format, variables, "Only in", shells, the writer's task.
// No herdr imports, so actions.test.mjs runs it under node. Spec: docs/actions.md.

export const ICONS = ["zap", "play", "terminal", "refresh", "download", "package", "git-branch", "sparkles", "code", "gear", "globe", "server", "file-terminal", "folder", "trash"];
export const SHELL_CHOICES = ["auto", "bash", "python", "node"];
export const SHELL_LABEL = { auto: "Auto", sh: "sh", bash: "bash", zsh: "zsh", python: "Python", node: "Node.js" };
// shell: [program, run-file extension]
const SHELLS = { sh: ["sh", "sh"], bash: ["bash", "sh"], zsh: ["zsh", "zsh"], python: ["python3", "py"], node: ["node", "js"] };
const BY_EXT = { sh: "bash", bash: "bash", zsh: "zsh", py: "python", js: "node", mjs: "node", cjs: "node" };

export const VARIABLES = [
  ["folder", "The folder of the terminal"],
  ["repo", "The root folder of its git repository (empty outside a repository)"],
  ["repo_name", "The name of that repository folder"],
  ["branch", "The git branch of the terminal"],
  ["space", "The name of the space"],
  ["tab", "The name of the tab"],
  ["terminal", "The address of the terminal"],
  ["home", "Your home folder"],
  ["date", "The date: YYYY-MM-DD"],
  ["time", "The time: HH:MM"],
];
const NAMES = new Set(VARIABLES.map((v) => v[0]));

export const newId = () => `q${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;

const str = (v) => (typeof v === "string" ? v : "");

/** A saved action with every field valid; unknown fields are kept. `normalize()` is a new blank action. */
export function normalize(a = {}) {
  if (!a || typeof a !== "object" || Array.isArray(a)) a = {};
  return {
    ...a,
    id: /^[a-z0-9-]{1,24}$/.test(a.id ?? "") ? a.id : newId(),
    name: str(a.name),
    icon: ICONS.includes(a.icon) ? a.icon : "zap",
    source: a.source === "file" ? "file" : "inline",
    script: str(a.script),
    file: str(a.file),
    where: a.where === "background" ? "background" : "tab",
    confirm: a.confirm === true,
    filter: str(a.filter),
    pinned: a.pinned === true,
    shell: SHELL_CHOICES.includes(a.shell) ? a.shell : "auto",
    updatedAt: typeof a.updatedAt === "number" ? a.updatedAt : Date.now(),
  };
}

export const extOf = (file) => /\.([a-z0-9]+)$/i.exec(String(file ?? ""))?.[1]?.toLowerCase() ?? "";

/** The shell an action runs with: its choice, else the file's extension, else sh. */
export const shellOf = (a) => (a.shell !== "auto" ? a.shell : a.source === "file" ? BY_EXT[extOf(a.file)] ?? "sh" : "sh");

/** The extension of the run file (a Node file keeps .mjs/.cjs). */
export const runExt = (a, shell) => (shell === "node" && a.source === "file" && ["mjs", "cjs"].includes(extOf(a.file)) ? extOf(a.file) : SHELLS[shell][1]);

export const argvFor = (shell, path) => [SHELLS[shell][0], path];

const shq = (s) => `'${String(s ?? "").replace(/'/g, `'\\''`)}'`;
const quoter = (shell) => (shell === "python" || shell === "node" ? (s) => JSON.stringify(String(s ?? "")) : shq);

const ASK_RE = /\{ask:([^{}=\n]+?)(?:=([^{}\n]*))?\}/g;
const TOKEN_RE = /\{(?:([a-z_]+)|ask:([^{}=\n]+?)(?:=([^{}\n]*))?)\}/g;

/** The known variables a text uses. */
export const usedVars = (text) => new Set([...String(text ?? "").matchAll(/\{([a-z_]+)\}/g)].map((m) => m[1]).filter((n) => NAMES.has(n)));

/** The {ask:Label=default} questions: [{ label, def }], each label once, in text order. */
export function asksOf(text) {
  const seen = new Map();
  for (const m of String(text ?? "").matchAll(ASK_RE)) {
    const label = m[1].trim();
    if (label && !seen.has(label)) seen.set(label, m[2] ?? "");
  }
  return [...seen].map(([label, def]) => ({ label, def }));
}

/** Replaces each known {name} and {ask:…} with one quoted literal, in one pass. Without answers, asks show their default or <Label>. */
export function expand(text, values, shell, answers = null) {
  const q = quoter(shell);
  return String(text ?? "").replace(TOKEN_RE, (m, name, label, def) => {
    if (name !== undefined) return NAMES.has(name) ? q(values[name] ?? "") : m;
    const key = label.trim();
    return q(answers ? answers[key] ?? def ?? "" : def ?? `<${key}>`);
  });
}

// ---- Only in -------------------------------------------------------------------------------

export const filterParts = (text) => String(text ?? "").split(/[,;\n]/).map((s) => s.trim()).filter(Boolean);
export const isFolderPart = (p) => /\//.test(p) || p.startsWith("~");
const trimSlash = (p) => (p === "/" ? p : p.replace(/\/+$/, ""));
const globRe = (g) => new RegExp(`^${g.replace(/[.+^${}()|[\]\\]/g, "\\$&").replace(/\*\*/g, "\0").replace(/\*/g, "[^/]*").replace(/\0/g, ".*").replace(/\?/g, "[^/]")}$`, "i");

/** True when an "Only in" text allows { folder, home, repo_name }. */
export function filterMatches(text, { folder, home, repo_name }) {
  const parts = filterParts(text);
  if (!parts.length) return true;
  const f = trimSlash(String(folder ?? "")).toLowerCase();
  return parts.some((raw) => {
    if (!isFolderPart(raw)) return Boolean(repo_name) && globRe(raw).test(repo_name);
    let p = trimSlash(raw.toLowerCase());
    if (p === "~" || p.startsWith("~/")) p = trimSlash(String(home ?? "")).toLowerCase() + p.slice(1);
    if (!/[*?]/.test(p)) return f === p || f.startsWith(p.endsWith("/") ? p : `${p}/`);
    const re = globRe(p);
    for (let at = f; at; at = at.slice(0, Math.max(0, at.lastIndexOf("/")))) if (re.test(at)) return true;
    return false;
  });
}

// ---- paths ---------------------------------------------------------------------------------

export const expandHome = (path, home) => String(path ?? "").trim().replace(/^~(?=\/|$)/, home.replace(/\/+$/, ""));
export const shortPath = (path, home) => {
  const h = home.replace(/\/+$/, "");
  return path === h || path.startsWith(`${h}/`) ? `~${path.slice(h.length)}` : path;
};
export const slug = (name) => String(name || "action").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40) || "action";

/** Where the agent writes the script: the action's file, else <dir>/<slug>.<ext> (with the id when another action uses that). */
export function writerPath(d, list, dir, home) {
  if (d.file.trim()) return expandHome(d.file, home);
  const base = `${dir}/${slug(d.name)}`;
  const ext = SHELLS[d.shell === "auto" ? "sh" : d.shell][1];
  const taken = list.some((x) => x.id !== d.id && x.file && expandHome(x.file, home) === `${base}.${ext}`);
  return taken ? `${base}-${d.id}.${ext}` : `${base}.${ext}`;
}

// ---- the agent's task ----------------------------------------------------------------------

const LANGUAGE = {
  sh: ["a POSIX sh script", "Put set -eu at the top."],
  bash: ["a bash script", "Put set -euo pipefail at the top."],
  zsh: ["a zsh script", "Put set -euo pipefail at the top."],
  python: ["a Python 3 script (standard library only, unless the task names a package)", "Use os.path.join({repo}, \"dist\") to join a value and more text. Run programs with subprocess.run([...], check=True)."],
  node: ["a Node.js script (built-in modules only, unless the task names a package)", "Use path.join({repo}, \"dist\") to join a value and more text. Run programs with child_process.execFileSync(cmd, args, { stdio: \"inherit\" })."],
};

/** The agent's first message. `change`: the file exists and is to be changed. */
export function writerTask(change, path, what) {
  const [lang, rule] = LANGUAGE[shellOf({ shell: "auto", source: "file", file: path })];
  return [
    change ? `Change the script in this file for the Ranch Actions mod of the Herdr app: ${path}` : `Write a script for the Ranch Actions mod of the Herdr app, and save it as this file: ${path}`,
    `It is ${lang}.`,
    change ? `What must change: ${what}` : `What the script must do: ${what}`,
    "",
    "Variables: before each run, Ranch Actions replaces these words in the file:",
    ...VARIABLES.map(([n, tip]) => `- {${n}}: ${tip}`),
    "- {ask:Label} or {ask:Label=default}: Ranch Actions asks the person for a value before the run.",
    "",
    "Rules:",
    "- Write only this file. Do not run the script, and do not change other files.",
    "- The script runs in a terminal of the person, in the folder of that terminal.",
    "- Each value becomes one quoted literal, so write a variable without quotes: cd {repo}, not cd \"{repo}\".",
    `- ${rule}`,
    "- Write a variable only where a value can go: not inside a string, a comment or a template. Put the value in a name first.",
    "- Other text in braces stays as it is.",
    "- Print a short line before each step.",
  ].join("\n");
}
