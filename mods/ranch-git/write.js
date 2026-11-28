// The commit-message writer: `claude -p` with the change as its prompt (git.js commitPrompt).
// git is read on the repository's machine; claude runs on this Mac, in the home folder, with no
// tools, no MCP servers, no slash commands and no session kept. The diff goes to Anthropic.
import { exec, home, readTextFile } from "herdr";
import { READ, commitPrompt, cleanMessage } from "./git.js";

const MODEL = "haiku";
const DIFF_MOST = 60000, FILE_MOST = 3000, FILES_MOST = 12000, EARLIER = 12, BODY_MOST = 500;

const cut = (text, most) => (text.length > most ? `${text.slice(0, most)}\n[… cut: ${text.length - most} more characters]` : text);

// `status` is the panel's parsed status. Resolves with { message } or { error }.
export async function writeMessage(root, on, status) {
  const git = (args) => exec("git", [...READ, ...args], { cwd: root, on });
  const staged = status.staged.length > 0, head = Boolean(status.oid);
  // What the commit button would commit: what is staged, else everything (vs HEAD when there is one).
  const range = staged ? ["--cached"] : head ? ["HEAD"] : [];
  const plain = ["--no-ext-diff", "--no-textconv", "--no-color"];
  const [stat, diff, log] = await Promise.all([
    git(["diff", ...plain, "--stat=100", ...range]),
    git(["diff", ...plain, ...range]),
    head ? git(["log", "--no-merges", `-n${EARLIER}`, "--format=%s%n%b%x1e"]) : { stdout: "" },
  ]);
  if (diff.code !== 0) return { error: diff.stderr.trim() || "git diff failed" };

  // Untracked files are in no diff: send their text, within a budget.
  let added = "", room = FILES_MOST;
  for (const f of staged ? [] : status.unstaged.filter((f) => f.mark === "U")) {
    const text = room > 0 ? await readTextFile(`${root}/${f.path}`, { on }).catch(() => null) : null;
    if (text === null || text.includes("\0")) { added += `--- new file: ${f.path} (not shown)\n`; continue; }
    const part = cut(text, Math.min(FILE_MOST, room));
    room -= part.length;
    added += `--- new file: ${f.path}\n${part}\n`;
  }
  const earlier = log.stdout.split("\x1e").map((m) => m.trim()).filter(Boolean).map((m) => {
    const [subject, ...body] = m.split("\n"), rest = body.join("\n").trim();
    return rest ? `${subject}\n\n${cut(rest, BODY_MOST)}` : subject;
  });
  const prompt = commitPrompt({ stat: stat.stdout.trim(), diff: cut(diff.stdout, DIFF_MOST), added, earlier, branch: status.branch });

  try {
    const r = await exec("claude", ["-p", prompt, "--model", MODEL, "--tools", "", "--strict-mcp-config",
      "--disable-slash-commands", "--no-session-persistence", "--output-format", "text"], { cwd: home(), timeout: 180000 });
    const message = cleanMessage(r.stdout);
    if (r.code === 0 && message) return { message };
    const said = r.stderr.split("\n").map((l) => l.trim()).filter(Boolean).pop();
    return { error: `Claude did not answer${said ? `: ${said.slice(0, 200)}` : ""}` };
  } catch (e) {
    const said = String(e?.message ?? e);
    return { error: /not found|cannot start/i.test(said) ? "The program “claude” was not found" : said };
  }
}
