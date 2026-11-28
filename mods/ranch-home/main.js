// A space's home page, shown in place of a bare shell: a new space's first tab, and the tab that
// keeps a space open when its last one closes (ranch-tabs). Props: { tab }. Shows the folder, its
// git branch, what runs in the space's other tabs, uncommitted changes and recent commits, and the
// newest plans with how many of their TASKS.md boxes are ticked (the same folder the Plans panel
// uses, shared "ranch-plans.folders"), and where you left off: the last files opened here (shared
// "ranch-tabs.recent", from ranch-tabs) and the last Claude Code session in this folder, to resume.
// Buttons open a shell or an agent beside it; a file opens in a tab of its own (ranch-tabs).
import { View, div, svg, image } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { spaces, panes, props, exec, home, theme, run, shared, setShared, checking, knownAgents } from "herdr";

const ORDER = ["AUDIT.md", "PLAN.md", "TASKS.md"];
// $1 folder, $2 plans folder ("" = first of the usual ones). Sections start with "@name".
const SCRIPT = `cd "$1" 2>/dev/null || exit 0
echo @top; git rev-parse --show-toplevel 2>/dev/null
echo @branch; git branch --show-current 2>/dev/null
echo @ab; git rev-list --left-right --count @{u}...HEAD 2>/dev/null
echo @status; git status --porcelain 2>/dev/null | head -400
echo @log; git log -6 --format='%ct%x09%h%x09%s' 2>/dev/null
echo @claude; l=$(ls -t "$HOME/.claude/projects/$(printf %s "$1" | sed 's/[^A-Za-z0-9]/-/g')"/*.jsonl 2>/dev/null | head -1)
[ -n "$l" ] && { stat -f %m "$l" 2>/dev/null || stat -c %Y "$l"; }
echo @plans; d="$2"; [ -z "$d" ] && for c in plans docs/plans .plans plan; do [ -d "$c" ] && d=$c && break; done
echo "$d"; [ -n "$d" ] && [ -d "$d" ] || exit 0
if stat -f %m . >/dev/null 2>&1; then f='-f%m	%N'; else f='-c%Y	%n'; fi
find "$d" -mindepth 1 -maxdepth 2 -name '*.md' -exec stat "$f" {} + 2>/dev/null
echo @tasks; find "$d" -mindepth 2 -maxdepth 2 -name TASKS.md | while IFS= read -r t; do
  printf '%s\t%s\t%s\n' "$t" "$(grep -cE '^[[:space:]]*[-*] \\[[xX]\\]' "$t")" "$(grep -cE '^[[:space:]]*[-*] \\[[ xX]\\]' "$t")"; done; true`;

function ago(sec) {
  const s = Math.max(0, Date.now() / 1000 - sec);
  if (s < 3600) return `${Math.max(1, Math.floor(s / 60))}m ago`;
  if (s < 86400) return `${Math.floor(s / 3600)}h ago`;
  if (s < 86400 * 30) return `${Math.floor(s / 86400)}d ago`;
  return new Date(sec * 1000).toISOString().slice(0, 10);
}

function parse(out, folder) {
  const sec = {};
  let cur = null;
  for (const line of out.split("\n")) {
    if (/^@(top|branch|ab|status|log|claude|plans|tasks)$/.test(line)) sec[cur = line.slice(1)] = [];
    else if (cur && line) sec[cur].push(line);
  }
  const top = sec.top?.[0] ?? null, [behind = 0, ahead = 0] = (sec.ab?.[0] ?? "").split(/\s+/).map(Number);
  const changes = (sec.status ?? []).map((l) => {
    const p = l.slice(3).split(" -> ").pop().replace(/^"|"$/g, "");
    return { code: l.slice(0, 2).trim() || "?", path: p, abs: `${top}/${p}` };
  });
  const commits = (sec.log ?? []).map((l) => { const [t, h, ...s] = l.split("\t"); return { t: Number(t), h, s: s.join("\t") }; });
  const [dir = "", ...files] = sec.plans ?? [];
  const byPlan = new Map();
  for (const line of files) {
    const [m, rel] = line.split("\t");
    if (!rel) continue;
    const sub = rel.slice(dir.length + 1), slash = sub.indexOf("/");
    const name = slash < 0 ? sub.replace(/\.md$/, "") : sub.slice(0, slash);
    const p = byPlan.get(name) ?? { name, files: [], updated: 0 };
    p.files.push({ name: slash < 0 ? sub : sub.slice(slash + 1), path: rel.startsWith("/") ? rel : `${folder}/${rel}` });
    p.updated = Math.max(p.updated, Number(m) || 0);
    byPlan.set(name, p);
  }
  // "<dir>/<plan>/TASKS.md\t<ticked>\t<boxes>"
  for (const line of sec.tasks ?? []) {
    const [rel, done, all] = line.split("\t"), p = byPlan.get(rel.slice(dir.length + 1).split("/")[0]);
    if (p && Number(all) > 0) p.tasks = { done: Number(done), all: Number(all) };
  }
  const rank = (f) => ORDER.indexOf(f.name) + 1 || 99;
  const plans = [...byPlan.values()].sort((a, b) => b.updated - a.updated);
  for (const p of plans) p.files.sort((a, b) => rank(a) - rank(b) || a.name.localeCompare(b.name));
  return { claude: Number(sec.claude?.[0]) || 0, git: Boolean(top), branch: sec.branch?.[0] ?? null, ahead, behind, changes, commits, plansDir: dir, plans };
}

export default class RanchHome extends View {
  init(_p, cx) {
    this.tab = props()?.tab ?? null;
    this.data = null; this.agents = []; this.error = null;
    if (checking()) return;
    this.refresh(cx);
    cx.timer.every(10000, (cx) => this.refresh(cx));
    cx.spawn(async (cx) => { try { this.agents = (await knownAgents()).filter((a) => a.installed); cx.notify(); } catch {} });
  }

  space() { return spaces().find((s) => s.tabs.some((t) => t.id === this.tab)) ?? spaces().find((s) => s.active) ?? null; }
  me() { return panes().find((p) => p.mod === "ranch-home" && p.tab === this.tab) ?? null; }

  refresh(cx) {
    const s = this.space();
    if (!s?.folder) return;
    cx.spawn(async (cx) => {
      try {
        const plans = shared("ranch-plans.folders")?.[s.folder] ?? "";
        const r = await exec("sh", ["-c", SCRIPT, "sh", s.folder, plans.replace(/^~(?=\/|$)/, home())], { on: s.machine ?? null });
        this.data = parse(r.stdout, s.folder); this.error = null;
      } catch (e) { this.error = String(e); }
      cx.notify();
    });
  }

  open(path) {
    setShared("ranch-tabs.open", { tab: this.tab, path, on: this.space()?.machine ?? null, at: Date.now(), select: null });
    run("ranch-tabs.open-file");
  }

  beside(argv) {
    const me = this.me();
    if (me) run("pane.split", { pane: me.pane, direction: "right", ...(argv ? { argv } : {}) });
  }

  render(cx) {
    const t = theme(), s = this.space(), d = this.data;
    const section = (title, extra, body) => v_flex().gap(6)
      .child(h_flex().gap(8).items_center().text_size(11).font_semibold().text_color(t.dim)
        .child(div().child(title.toUpperCase())).when(Boolean(extra), (el) => el.child(div().font_weight(400).child(extra))))
      .child(body);
    const box = () => v_flex().rounded(10).border_1().border_color(t.border).bg(t.raised).overflow_hidden();
    const row = (id) => h_flex().id(id).h(30).px(12).gap(10).items_center().border_b(1).border_color(t.border);
    const chip = (label, color) => div().px(7).py(2).rounded(5).border_1().border_color(t.border).text_size(11).text_color(color ?? t.muted).child(label);
    const action = (id, icon, label, act) => h_flex().id(id).h(30).px(12).gap(7).items_center().rounded(8).border_1().border_color(t.border).bg(t.raised)
      .cursor_pointer().text_size(12.5).hover((st) => st.bg(t.hover)).on_click(act).when(Boolean(icon), (el) => el.child(icon)).child(label);
    const empty = (text) => div().px(12).py(10).text_size(12).text_color(t.dim).child(text);
    const tone = (c) => (c === "??" || c.includes("A") ? t.done : c.includes("D") ? t.blocked : t.working);
    const changes = d?.changes ?? [], SHOW = 12;
    const recent = (shared("ranch-tabs.recent")?.[s?.folder || s?.id] ?? []).slice(0, 5);
    const claude = d?.claude ? this.agents.find((a) => a.key === "claude") : null;
    const rel = (p) => (s?.folder && p.startsWith(`${s.folder}/`) ? p.slice(s.folder.length + 1) : p.replace(home(), "~"));
    const tabs = (s?.tabs ?? []).filter((x) => x.id !== this.tab);
    const running = panes().filter((p) => p.terminal && tabs.some((x) => x.id === p.tab))
      .sort((a, b) => Number(Boolean(b.program?.agent)) - Number(Boolean(a.program?.agent)));
    const dot = { working: t.working, blocked: t.blocked, done: t.done };
    const what = (p) => p.name || tabs.find((x) => x.id === p.tab && x.named)?.name || p.program?.name || p.title || "Terminal";

    return v_flex().id("ranch-home").size_full().overflow_y_scrollbar().bg(t.background).text_color(t.foreground).text_size(13)
      .child(v_flex().w_full().max_w(760).mx_auto().px(28).py(28).gap(22)
        .child(v_flex().gap(6)
          .child(h_flex().gap(10).items_center()
            .child(div().text_size(22).font_semibold().child(s?.name ?? "Space"))
            .child(div().flex_1())
            .child(div().id("home-refresh").size(26).flex().items_center().justify_center().rounded(6).cursor_pointer().text_color(t.dim)
              .hover((st) => st.bg(t.hover).text_color(t.foreground)).on_click((_e, cx) => this.refresh(cx)).child("↻")))
          .child(div().text_size(12).text_color(t.dim).truncate().child(`${s?.machine ? `${s.machine}:` : ""}${(s?.folder ?? "").replace(home(), "~") || "~"}`))
          .when(Boolean(d?.git), (el) => el.child(h_flex().gap(6).flex_wrap()
            .child(chip(d.branch ? `⎇ ${d.branch}` : "detached HEAD", t.foreground))
            .when(d.ahead > 0, (el) => el.child(chip(`↑ ${d.ahead} to push`)))
            .when(d.behind > 0, (el) => el.child(chip(`↓ ${d.behind} to pull`)))
            .child(chip(changes.length ? `${changes.length}${changes.length >= 400 ? "+" : ""} changed` : "clean", changes.length ? t.working : t.done)))))
        .when(Boolean(this.error), (el) => el.child(div().text_size(12).text_color(t.blocked).child(this.error)))
        .child(h_flex().gap(8).flex_wrap()
          .child(action("home-shell", null, "›_  Terminal", () => this.beside(null)))
          .children(this.agents.map((a) => action(`home-agent-${a.key}`, a.tint ? svg(a.icon).size(14) : image(a.icon).size(14), a.name, () => this.beside(a.run)))))
        .when(recent.length > 0 || Boolean(claude), (el) => el.child(section("Pick up where you left off", null, box()
          .when(Boolean(claude), (el) => el.child(row("home-resume").cursor_pointer().hover((st) => st.bg(t.hover))
            .on_click(() => this.beside([...claude.run, "--continue"]))
            .child(claude?.tint ? svg(claude.icon).size(14) : image(claude?.icon ?? "").size(14))
            .child(div().flex_1().min_w(0).truncate().text_size(12.5).child("Resume the last Claude Code session"))
            .child(div().flex_none().text_size(11).text_color(t.dim).child(ago(d.claude)))))
          .children(recent.map((p, i) => row(`home-recent-${i}`).cursor_pointer().hover((st) => st.bg(t.hover))
            .on_click(() => this.open(p))
            .child(div().flex_none().text_size(12.5).child(p.split("/").pop()))
            .child(div().flex_1().min_w(0).truncate().text_size(11).text_color(t.dim).child(rel(p).split("/").slice(0, -1).join("/"))))))))
        .when(running.length > 0, (el) => el.child(section("Running here", null, box()
          .children(running.map((p) => row(`home-run-${p.pane}`).cursor_pointer().hover((st) => st.bg(t.hover))
            .on_click(() => { run("tab.select", { id: p.tab }); run("pane.focus", { pane: p.pane }); })
            .child(div().size(7).flex_none().rounded(4).bg(dot[p.status] ?? t.border))
            .when(Boolean(p.program?.icon), (el) => el.child(p.program.tint ? svg(p.program.icon).size(14).text_color(t.muted) : image(p.program.icon).size(14)))
            .child(div().flex_1().min_w(0).truncate().text_size(12.5).child(what(p)))
            .child(div().flex_none().text_size(11).text_color(t.dim).child(p.status && p.status !== "idle" ? p.status : p.program?.agent ? "idle" : (p.cwd ?? "").replace(home(), "~"))))))))
        .child(section("Plans", d?.plansDir ? d.plansDir : null, box()
          .when(!d?.plans.length, (el) => el.child(empty(d ? (d.plansDir ? `No .md files in ${d.plansDir}` : "No plans folder. Set one in the Plans panel.") : "Loading…")))
          .children((d?.plans ?? []).slice(0, 5).map((p) => row(`home-plan-${p.name}`).cursor_pointer().hover((st) => st.bg(t.hover))
            .on_click(() => this.open((p.files.find((f) => f.name === "PLAN.md") ?? p.files[0]).path))
            .child(div().flex_1().min_w(0).truncate().child(p.name))
            .children(p.files.slice(0, 4).map((f) => div().id(`home-plan-${p.name}-${f.name}`).px(6).py(1).rounded(4).text_size(10.5).text_color(t.muted)
              .border_1().border_color(t.border).hover((st) => st.bg(t.selected).text_color(t.foreground))
              .on_click((_e, cx) => { cx.stop_propagation(); this.open(f.path); }).child(f.name.replace(/\.md$/, ""))))
            .when(Boolean(p.tasks), (el) => el.child(h_flex().flex_none().gap(6).items_center()
              .child(div().w(44).h(4).rounded(2).bg(t.border).overflow_hidden()
                .child(div().h_full().w(Math.round(44 * p.tasks.done / p.tasks.all)).bg(p.tasks.done === p.tasks.all ? t.done : t.accent)))
              .child(div().w(38).text_size(11).text_color(t.dim).child(`${p.tasks.done}/${p.tasks.all}`))))
            .child(div().w(56).flex_none().text_size(11).text_color(t.dim).child(ago(p.updated)))))))
        .when(Boolean(d?.git), (el) => el.child(section("Changes", changes.length > SHOW ? `${SHOW} of ${changes.length}` : null, box()
          .when(!changes.length, (el) => el.child(empty("Nothing uncommitted")))
          .children(changes.slice(0, SHOW).map((c, i) => row(`home-change-${i}`).cursor_pointer().hover((st) => st.bg(t.hover))
            .on_click(() => this.open(c.abs))
            .child(div().w(18).flex_none().text_size(11).font_semibold().text_color(tone(c.code)).child(c.code === "??" ? "U" : c.code))
            .child(div().flex_1().min_w(0).truncate().text_size(12.5).child(c.path)))))))
        .when(Boolean(d?.commits.length), (el) => el.child(section("Recent commits", null, box()
          .children(d.commits.map((c) => row(`home-commit-${c.h}`)
            .child(div().w(58).flex_none().text_size(11).text_color(t.dim).child(c.h))
            .child(div().flex_1().min_w(0).truncate().text_size(12.5).child(c.s))
            .child(div().w(56).flex_none().text_size(11).text_color(t.dim).child(ago(c.t)))))))));
  }
}