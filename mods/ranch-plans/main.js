// Plans panel: the plan folders of the active space (each a folder of AUDIT.md / PLAN.md /
// TASKS.md, as the audit-plan-tasks skill makes them). The plans folder is set per space folder
// in shared "ranch-plans.folders" ({ [space folder]: "docs/plans" }); unset, the first of AUTO that
// exists is used. Each plan is a card: PLAN.md's title line and branch (and which open space has
// it checked out), how many TASKS.md boxes are ticked and the next one, its files. Its tasks unfold
// to tick there; Continue starts an agent on the next one, in a tab named after the plan (whose
// progress the tab bar shows: shared "ranch-plans.progress"). A file opens in a tab of its own (ranch-tabs).
import { View, div, svg } from "gpui-kit";
import { v_flex, h_flex, InputState, Input } from "gpui-base";
import { spaces, exec, home, theme, run, shared, setShared, checking, knownAgents, readTextFile, writeTextFile } from "herdr";

const KEY = "ranch-plans.folders";
const AUTO = ["plans", "docs/plans", ".plans", "plan"];
const ORDER = ["AUDIT.md", "PLAN.md", "TASKS.md"];
const ICON = "mods/workspace-chrome";
// $1 space folder, $2 plans folder (empty: first of AUTO). Prints the folder, then "mtime\tpath"
// per .md, then after "@meta" a line per plan folder: "path\tticked\tboxes\t# title\tBranch: `b`\tnext task".
const LIST = `cd "$1" 2>/dev/null || exit 0
d="$2"; [ -z "$d" ] && for c in ${AUTO.join(" ")}; do [ -d "$c" ] && d=$c && break; done
echo "$d"; [ -n "$d" ] && [ -d "$d" ] || exit 0
if stat -f %m . >/dev/null 2>&1; then f='-f%m	%N'; else f='-c%Y	%n'; fi
find "$d" -mindepth 1 -maxdepth 2 -name '*.md' -exec stat "$f" {} + 2>/dev/null
echo @meta
for p in "$d"/*/; do p=\${p%/}; t="$p/TASKS.md"; m="$p/PLAN.md"; dn=0; al=0; h=; b=
  [ -f "$t" ] && dn=$(grep -cE '^[[:space:]]*[-*] \\[[xX]\\]' "$t"); [ -f "$t" ] && al=$(grep -cE '^[[:space:]]*[-*] \\[[ xX]\\]' "$t")
  [ -f "$m" ] && h=$(grep -m1 '^# ' "$m" | tr '\\t' ' '); [ -f "$m" ] && b=$(grep -m1 -oE '^Branch: \`[^\`]+\`' "$m")
  n=; [ -f "$t" ] && n=$(grep -m1 -E '^[[:space:]]*[-*] \\[ \\]' "$t" | sed -E 's/^[[:space:]]*[-*] \\[ \\][[:space:]]*//' | tr '\\t' ' ')
  printf '%s\\t%s\\t%s\\t%s\\t%s\\t%s\\n' "$p" "$dn" "$al" "$h" "$b" "$n"; done; true`;
// Each folder given: "folder\tbranch checked out there".
const BRANCHES = `for f; do printf '%s\\t%s\\n' "$f" "$(git -C "$f" branch --show-current 2>/dev/null)"; done`;
// A TASKS.md line with a box: what comes before the mark, the mark, and after.
const BOX = /^(\s*[-*] \[)([ xX])(\].*)$/;

const folders = () => (shared(KEY) && typeof shared(KEY) === "object" ? shared(KEY) : {});
const active = () => spaces().find((s) => s.active) ?? null;
const keyOf = (s) => s?.folder || s?.name || "";
const expand = (p) => p.replace(/^~(?=\/|$)/, home());

function ago(sec) {
  const s = Math.max(0, Date.now() / 1000 - sec);
  if (s < 3600) return `${Math.max(1, Math.floor(s / 60))}m`;
  if (s < 86400) return `${Math.floor(s / 3600)}h`;
  if (s < 86400 * 30) return `${Math.floor(s / 86400)}d`;
  return new Date(sec * 1000).toISOString().slice(0, 10);
}

// A plan with every box ticked is done; one with boxes, some ticked, is under way.
const stateOf = (p) => (!p.all ? "none" : p.done === p.all ? "done" : p.done ? "doing" : "todo");

export default class Plans extends View {
  init(_props, cx) {
    this.plans = []; this.dir = ""; this.key = null; this.typing = false;
    this.editing = false; this.filter = "active";
    this.branches = {}; // { [space folder]: branch }
    this.unfolded = {}; // { [plan]: { path, lines } }: its TASKS.md, unfolded under the card
    this.agents = [];
    this.input = InputState.new({ placeholder: `auto: ${AUTO.join(", ")}` });
    this.input.on("focus", (_e, cx) => { this.typing = true; cx.notify(); });
    this.input.on("blur", (_e, cx) => { this.typing = false; cx.notify(); });
    this.input.on("submit", (_e, cx) => { this.save(cx); this.editing = false; });
    if (checking()) return;
    cx.timer.every(15000, (cx) => this.refresh(cx));
    cx.spawn(async (cx) => { try { this.agents = (await knownAgents()).filter((a) => a.installed); cx.notify(); } catch {} });
  }

  save(cx) {
    const v = this.input.value().trim().replace(/\/+$/, ""), all = { ...folders() };
    if (v) all[this.key] = v; else delete all[this.key];
    setShared(KEY, all);
    this.refresh(cx);
  }

  refresh(cx) {
    const s = active(), key = keyOf(s);
    if (!s?.folder) { this.plans = []; this.dir = ""; return cx.notify(); }
    cx.spawn(async (cx) => {
      try {
        const r = await exec("sh", ["-c", LIST, "sh", s.folder, expand(folders()[key] ?? "")], { on: s.machine ?? null });
        if (key !== this.key) return;
        const out = r.stdout.trimEnd(), cut = out.indexOf("\n@meta");
        const [dir = "", ...lines] = (cut < 0 ? out : out.slice(0, cut)).split("\n");
        const meta = cut < 0 ? [] : out.slice(cut + 7).split("\n").filter(Boolean);
        this.dir = dir; this.error = r.code ? r.stderr.trim() : null;
        const byPlan = new Map();
        for (const line of lines) {
          const [m, rel] = line.split("\t");
          if (!rel) continue;
          const sub = rel.slice(dir.length + 1), slash = sub.indexOf("/");
          const name = slash < 0 ? sub.replace(/\.md$/, "") : sub.slice(0, slash);
          const p = byPlan.get(name) ?? { name, files: [], updated: 0, done: 0, all: 0, title: "", branch: "" };
          p.files.push({ name: slash < 0 ? sub : sub.slice(slash + 1), path: rel.startsWith("/") ? rel : `${s.folder}/${rel}` });
          p.updated = Math.max(p.updated, Number(m) || 0);
          byPlan.set(name, p);
        }
        for (const line of meta) {
          const [rel, done, all, head = "", branch = "", next = ""] = line.split("\t"), p = byPlan.get(rel.split("/").pop());
          if (!p) continue;
          p.done = Number(done) || 0; p.all = Number(all) || 0;
          // "# name — what it is": the part after the dash, else the whole heading.
          const title = head.replace(/^#\s+/, "");
          p.title = title.includes(" — ") ? title.slice(title.indexOf(" — ") + 3) : title === p.name ? "" : title;
          p.branch = branch.replace(/^Branch: `|`$/g, "");
          p.next = next.replace(/`/g, "");
          if (p.next.length > 150) p.next = `${p.next.slice(0, 150).trimEnd()}…`;
        }
        const rank = (f) => (ORDER.indexOf(f.name) + 1 || 99);
        this.plans = [...byPlan.values()].sort((a, b) => b.updated - a.updated);
        for (const p of this.plans) p.files.sort((a, b) => rank(a) - rank(b) || a.name.localeCompare(b.name));
        // For the tab bar: how far each plan is, by space folder. Only when it changed.
        const progress = Object.fromEntries(this.plans.filter((p) => p.all).map((p) => [p.name, { done: p.done, all: p.all }]));
        const kept = shared("ranch-plans.progress") ?? {};
        if (JSON.stringify(kept[s.folder] ?? {}) !== JSON.stringify(progress)) setShared("ranch-plans.progress", { ...kept, [s.folder]: progress });
        // Which branch each open space (on this machine) has checked out.
        const local = spaces().filter((x) => x.folder && !x.machine).map((x) => x.folder);
        const b = await exec("sh", ["-c", BRANCHES, "sh", ...local]);
        this.branches = Object.fromEntries(b.stdout.split("\n").filter(Boolean).map((l) => l.split("\t")));
        for (const name of Object.keys(this.unfolded)) this.unfold(name, cx, true);
      } catch (e) { this.error = String(e); }
      cx.notify();
    });
  }

  // In a tab of its own in the active space (ranch-tabs), focused pane or not.
  openFile(path) {
    const s = active();
    if (!s) return;
    setShared("ranch-tabs.open", { tab: s.tabs.find((t) => t.active)?.id ?? null, path, on: s.machine ?? null, at: Date.now(), select: null });
    run("ranch-tabs.open-file");
  }

  // An agent in a new tab named after the plan, told to go on with it.
  continuePlan(p) {
    const s = active(), a = this.agents.find((x) => x.key === "claude") ?? this.agents.find((x) => x.agent);
    if (!s || !a) return;
    const dir = `${this.dir}/${p.name}`;
    run("tab.new", { space: s.id, name: p.name, argv: a.run,
      task: `Continue the plan in ${dir} (AUDIT.md, PLAN.md, TASKS.md). Read them, do the next unticked task in TASKS.md, and tick it there when it's done.` });
  }

  // Its TASKS.md unfolded under the card, or folded again (`again`: read it once more, still open).
  unfold(name, cx, again = false) {
    const p = this.plans.find((x) => x.name === name), f = p?.files.find((x) => x.name === "TASKS.md");
    if (!f || (!again && this.unfolded[name])) { delete this.unfolded[name]; return cx.notify(); }
    cx.spawn(async (cx) => {
      const text = await readTextFile(f.path, { on: active()?.machine ?? null });
      if (text === null) delete this.unfolded[name]; else this.unfolded[name] = { path: f.path, lines: text.split("\n") };
      cx.notify();
    });
  }

  // Ticks or unticks line `i` of the plan's TASKS.md, if it is still that task there.
  tick(name, i, cx) {
    const u = this.unfolded[name], was = u?.lines[i];
    if (!u) return;
    cx.spawn(async (cx) => {
      try {
        const on = active()?.machine ?? null, text = await readTextFile(u.path, { on });
        const lines = text?.split("\n") ?? [], m = lines[i]?.match(BOX);
        if (!m || lines[i] !== was) throw new Error("TASKS.md changed: shown again as it is now");
        lines[i] = `${m[1]}${m[2] === " " ? "x" : " "}${m[3]}`;
        await writeTextFile(u.path, lines.join("\n"), text);
      } catch (e) { this.error = String(e?.message ?? e); }
      this.unfold(name, cx, true);
      this.refresh(cx);
    });
  }

  card(t, p, open) {
    const state = stateOf(p), pct = p.all ? Math.round((100 * p.done) / p.all) : 0;
    const here = p.files.some((f) => f.path === open);
    const tone = { done: t.done, doing: t.working, todo: t.dim, none: t.dim }[state];
    const tasks = p.files.some((f) => f.name === "TASKS.md"), u = this.unfolded[p.name];
    const stop = (_e, cx) => cx.stop_propagation();
    // The open spaces with its branch checked out.
    const where = p.branch ? spaces().filter((x) => x.folder && this.branches[x.folder] === p.branch) : [];
    const onHere = where.some((x) => x.active), elsewhere = !onHere && where[0];
    const agent = state !== "done" && (this.agents.find((x) => x.key === "claude") ?? this.agents.find((x) => x.agent));
    return v_flex().id(`plan-${p.name}`).flex_none().p(10).gap(7).rounded(10).cursor_pointer()
      .border_1().border_color(here ? t.accent : t.border).bg(here ? t.selected : t.raised)
      .hover((st) => st.bg(t.hover))
      .on_click(() => this.openFile((p.files.find((f) => f.name === "PLAN.md") ?? p.files[0]).path))
      // Name, and how long since a file of it changed.
      .child(h_flex().gap(7).items_center()
        .child(state === "done" ? svg(`${ICON}/circle-check.svg`).size(14).flex_none().text_color(t.done)
          : div().size(8).mx(3).flex_none().rounded(4).bg(tone))
        .child(div().flex_1().min_w(0).truncate().text_size(13).font_semibold().child(p.name))
        .child(div().flex_none().text_size(11).text_color(t.dim).child(ago(p.updated))))
      // What it is, from PLAN.md's title line.
      .when(Boolean(p.title), (el) => el.child(div().text_size(12).text_color(t.muted).child(p.title)))
      // The next task.
      .when(Boolean(p.next) && state !== "done", (el) => el.child(h_flex().gap(6).items_start()
        .child(div().flex_none().mt(1).px(5).rounded(4).text_size(10).font_semibold().text_color(t.accent).border_1().border_color(t.accent).child("NEXT"))
        .child(div().flex_1().min_w(0).text_size(12).text_color(t.foreground).child(p.next))))
      // Progress; with a TASKS.md, a click unfolds its tasks.
      .when(p.all > 0, (el) => el.child(h_flex().id(`plan-progress-${p.name}`).gap(8).items_center().rounded(5)
        .when(tasks, (el) => el.on_mouse_down("left", stop).on_click((_e, cx) => { cx.stop_propagation(); this.unfold(p.name, cx); })
          .tooltip(u ? "Fold the tasks" : "Show the tasks, to tick them here"))
        .child(div().flex_1().h(5).rounded(3).bg(t.border).overflow_hidden()
          .child(div().h_full().w(`${pct}%`).rounded(3).bg(state === "done" ? t.done : t.accent)))
        .child(div().flex_none().text_size(11).text_color(t.muted).child(`${p.done}/${p.all}`))
        .when(tasks, (el) => el.child(svg(`${ICON}/${u ? "chevron-down" : "chevron-right"}.svg`).size(12).flex_none().text_color(t.dim)))))
      // The tasks, unfolded: headings, and boxes to tick.
      .when(Boolean(u), (el) => el.child(v_flex().id(`plan-tasks-${p.name}`).py(4).gap(1).rounded(8).bg(t.background).border_1().border_color(t.border)
        .on_mouse_down("left", stop).on_click(stop)
        .children(u.lines.flatMap((line, i) => {
          const h = line.match(/^#{2,}\s+(.*)$/);
          if (h) return [div().px(8).pt(6).pb(2).text_size(10.5).font_semibold().text_color(t.dim).child(h[1].toUpperCase())];
          const m = line.match(BOX);
          if (!m) return [];
          const ticked = m[2] !== " ", text = m[3].replace(/^\]\s*/, "").replace(/`/g, "");
          return [h_flex().id(`plan-task-${p.name}-${i}`).px(8).py(4).gap(8).items_start().cursor_pointer().hover((st) => st.bg(t.hover))
            .on_click((_e, cx) => this.tick(p.name, i, cx))
            .child(div().size(14).mt(1).flex_none().flex().items_center().justify_center().rounded(4).border_1()
              .border_color(ticked ? t.done : t.border).when(ticked, (el) => el.bg(t.done))
              .when(ticked, (el) => el.child(svg(`${ICON}/check.svg`).size(11).text_color(t.background))))
            .child(div().flex_1().min_w(0).text_size(12).text_color(ticked ? t.dim : t.foreground).when(ticked, (el) => el.line_through()).child(text))];
        }))))
      // Branch (and where it is checked out), the files (the one open in this tab lit), Continue.
      .child(h_flex().gap(4).items_center().flex_wrap()
        .when(Boolean(p.branch), (el) => el.child(h_flex().id(`plan-branch-${p.name}`).h(20).px(6).gap(4).items_center().rounded(5).min_w(0).max_w(190)
          .text_size(10.5).bg(t.background).text_color(onHere ? t.done : elsewhere ? t.foreground : t.dim)
          .tooltip(onHere ? `${p.branch}: checked out in this space` : elsewhere ? `${p.branch}: checked out in ${elsewhere.name}. Go there`
            : `${p.branch}: not checked out in any open space`)
          .when(Boolean(elsewhere), (el) => el.hover((st) => st.bg(t.hover)).on_mouse_down("left", stop)
            .on_click((_e, cx) => { cx.stop_propagation(); run("space.select", { id: elsewhere.id }); }))
          .child(svg(`${ICON}/git-branch.svg`).size(11).flex_none())
          .child(div().min_w(0).truncate().child(elsewhere ? `${p.branch} · ${elsewhere.name} ↗` : p.branch))))
        .child(div().flex_1())
        .children(p.files.map((f) => {
          const on = f.path === open;
          return div().id(`plan-${p.name}-${f.name}`).h(20).px(7).flex().items_center().rounded(5)
            .text_size(10.5).font_semibold()
            .text_color(on ? t.accent_foreground : t.muted).bg(on ? t.accent : t.background)
            .hover((st) => (on ? st : st.bg(t.hover).text_color(t.foreground)))
            .on_click((_e, cx) => { cx.stop_propagation(); this.openFile(f.path); })
            .child(f.name.replace(/\.md$/, ""));
        }))
        .when(Boolean(agent), (el) => el.child(h_flex().id(`plan-go-${p.name}`).h(20).px(7).gap(4).items_center().rounded(5)
          .text_size(10.5).font_semibold().bg(t.solid).text_color(t.solid_foreground)
          .hover((st) => st.opacity(0.85)).tooltip(`${agent.name} on the next task, in a tab of its own`)
          .on_mouse_down("left", stop).on_click((_e, cx) => { cx.stop_propagation(); this.continuePlan(p); })
          .child("▶ Continue"))));
  }

  render(cx) {
    const t = theme(), s = active(), key = keyOf(s);
    if (key !== this.key) {
      this.key = key; this.plans = []; this.dir = "";
      if (!this.typing) this.input.set_value(folders()[key] ?? "");
      if (!checking()) this.refresh(cx);
    }
    const set = folders()[key];
    // The file shown in the active tab, to light its plan.
    const open = (shared("ranch-editor.shown") ?? {})[s?.tabs.find((x) => x.active)?.id]?.path ?? null;
    const done = this.plans.filter((p) => stateOf(p) === "done"), rest = this.plans.filter((p) => stateOf(p) !== "done");
    const list = this.filter === "done" ? done : this.filter === "all" ? this.plans : rest;
    const editing = this.editing || (Boolean(s?.folder) && !this.dir);
    const empty = !s?.folder ? "This space has no folder" : !this.dir ? "No plans folder found. Set one above."
      : this.error ? this.error : !this.plans.length ? `No .md files in ${this.dir}`
      : this.filter === "done" ? "Nothing finished yet" : "Every plan is done";
    const iconButton = (id, icon, act, on = false) => div().id(id).size(24).flex().items_center().justify_center().rounded(6).cursor_pointer()
      .text_color(on ? t.foreground : t.dim).when(on, (el) => el.bg(t.selected))
      .hover((st) => st.bg(t.hover).text_color(t.foreground)).on_click(act).child(icon);
    const seg = (id, label, n) => {
      const on = this.filter === id;
      return h_flex().id(`plans-filter-${id}`).flex_1().h(24).gap(5).items_center().justify_center().rounded(6).cursor_pointer()
        .text_size(11.5).text_color(on ? t.foreground : t.muted).when(on, (el) => el.bg(t.raised).border_1().border_color(t.border))
        .hover((st) => (on ? st : st.text_color(t.foreground)))
        .on_click((_e, cx) => { this.filter = id; cx.notify(); })
        .child(label).child(div().text_size(10.5).text_color(t.dim).child(`${n}`));
    };
    return v_flex().id("plans").size_full().min_h(0).rounded(10).overflow_hidden().bg(t.background).border_1().border_color(t.border)
      .text_color(t.foreground).text_size(13)
      // Header: title, where the plans are, the folder setting, refresh.
      .child(v_flex().flex_none().px(12).pt(10).pb(10).gap(8).border_b(1).border_color(t.border)
        .child(h_flex().gap(8).items_center()
          .child(svg("mods/ranch-plans/plans.svg").size(15).text_color(t.muted))
          .child(div().font_semibold().child("Plans"))
          .child(div().flex_1().min_w(0).truncate().text_size(11).text_color(t.dim).child(this.dir ? `${this.dir}${set ? "" : " · auto"}` : ""))
          .child(iconButton("plans-folder-edit", svg(`${ICON}/settings.svg`).size(14), (_e, cx) => { this.editing = !this.editing; cx.notify(); }, this.editing))
          .child(iconButton("plans-refresh", "↻", (_e, cx) => this.refresh(cx))))
        .when(editing, (el) => el.child(v_flex().gap(4)
          .child(div().text_size(11).text_color(t.dim).child("Plans folder for this space. Enter saves; empty means auto."))
          .child(div().id("plans-folder").h(30).px(10).flex().items_center().rounded(8).border_1().border_color(this.typing ? t.accent : t.border).bg(t.input ?? t.raised).cursor_text()
            .on_mouse_down("left", (_e, cx) => cx.stop_propagation()).child(Input.new(this.input).h_full().text_size(12).text_color(t.foreground)))))
        .when(this.plans.length > 0, (el) => el.child(h_flex().p(2).gap(2).rounded(8).bg(t.chrome)
          .child(seg("active", "Active", rest.length)).child(seg("done", "Done", done.length)).child(seg("all", "All", this.plans.length)))))
      .child(v_flex().id("plans-list").flex_1().min_h(0).overflow_y_scrollbar().p(10).gap(8)
        .when(!list.length, (el) => el.child(div().p(8).text_size(12).text_color(t.dim).child(empty)))
        .children(list.map((p) => this.card(t, p, open))));
  }
}