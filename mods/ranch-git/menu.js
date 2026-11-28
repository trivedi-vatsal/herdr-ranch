// The right-click menus, a popup copy of this mod with props { menu: { kind, root, on, branch,
// head, remotes, hub, tab, ... } }: `branch`/`head` are HEAD as the panel showed it, `hub` the
// GitHub URL or null, `tab` the tab focused when it opened. Kinds and their extra fields:
//   commit {sha, subject, run}            branch {head fields from git.js parseRefs, pr}
//   remote {name, sha, remote, short, local}   tag {name, sha}   stash {ref, sha, subject}
//   file {path, mark, staged, work, both}  work {staged, unstaged}   repo {name}
//   checkouts {name, places}
// A choice leaves a request (ops.js) or opens a dialog. ↑/↓ move, Enter runs, Esc closes.
import { div, svg } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { props, closeOverlay, openOverlay, theme } from "herdr";
import { request } from "./ops.js";

const MOD = "ranch-git";
const ROW = 31, TALLEST = 520;
const OWN = ["copy", "open", "trash", "fetch", "up", "down", "tag", "stash", "discard", "edit", "graph"];
const ICON = {
  ...Object.fromEntries(OWN.map((n) => [n, `mods/${MOD}/${n}.svg`])),
  branch: "mods/workspace-chrome/git-branch.svg", folder: "mods/workspace-chrome/folder.svg",
  plus: "mods/workspace-chrome/plus.svg", minus: "mods/workspace-chrome/minus.svg", check: "mods/workspace-chrome/check.svg",
};

// Rows: { label, icon, act, rule? } or { section, rule? } (a heading). `rule`: a line above.
function rows(m) {
  const out = [], at = { root: m.root, on: m.on };
  const item = (label, icon, r, rule) => ({ label, icon, rule, act: () => request({ ...at, ...r }) });
  const copy = (label, text, rule) => item(label, "copy", { op: "copy", text }, rule);
  const web = (label, url, rule) => item(label, "open", { op: "url", url }, rule);
  const naming = (label, n, rule) => ({ label, icon: n.what === "tag" ? "tag" : "branch", rule,
    act: () => openOverlay({ mod: MOD, kind: "dialog", width: 440, height: 214, props: { naming: { ...at, ...n } } }) });
  const confirm = (label, icon, c) => ({ label, icon, rule: true,
    act: () => openOverlay({ mod: MOD, kind: "dialog", width: 440, height: 188, props: { confirm: c } }) });
  const review = (ref) => item("Review branch…", "graph", { op: "choose-review-base", branch: ref, tab: m.tab });
  const showInGraph = (rule) => item("Show in Graph", "graph", { op: "show", sha: m.sha }, rule);
  const origin = m.remotes?.includes("origin") ? "origin" : m.remotes?.[0] ?? null;
  const here = { branch: m.branch ?? null };

  if (m.kind === "commit") {
    out.push({ section: `${m.sha.slice(0, 7)}  ${m.subject ?? ""}` });
    out.push(copy("Copy Commit ID", m.sha), copy("Copy Subject", m.subject ?? ""));
    // A branch from HEAD's own commit can be switched to without touching a file.
    out.push(naming("New Branch Here…", { what: "branch", at: m.sha, go: m.sha === m.head }, true));
    out.push(naming("New Tag Here…", { what: "tag", at: m.sha }));
    if (m.hub) out.push(web("Open Commit on GitHub", `${m.hub}/commit/${m.sha}`, true));
    if (m.run) out.push(web(`Open Workflow Run (${m.run.name})`, m.run.url, !m.hub));
  } else if (m.kind === "branch") {
    const current = m.name === m.branch, tip = { refs: [[`refs/heads/${m.name}`, m.sha]] };
    const tracked = m.upstream && !m.gone;
    out.push({ section: m.name });
    if (m.checkedOut && !current) out.push(item("Go to Open Checkout", "open", { op: "open-checkout", branch: m.name }));
    if (!current) out.push(item("Switch to Branch", "check", { op: "switch", branch: m.name, expect: tip }));
    if (tracked && current) out.push(item(`Pull from ${m.upstream}`, "down", { op: "pull", expect: here }));
    if (tracked && !current && m.behind > 0 && !m.ahead && m.remote && m.remoteBranch) {
      out.push(item(`Fast-forward to ${m.upstream}`, "down", { op: "forward", branch: m.name, remote: m.remote, remoteBranch: m.remoteBranch, expect: tip }));
    }
    if (tracked && m.remote && m.remoteBranch) {
      out.push(item(`Push to ${m.upstream}`, "up", { op: "push", branch: m.name, remote: m.remote, remoteBranch: m.remoteBranch, track: false, expect: tip }));
    } else if (!m.upstream && origin) {
      out.push(item(`Push to ${origin} and Track`, "up", { op: "push", branch: m.name, remote: origin, track: true, expect: tip }));
    }
    out.push(showInGraph(true), review(`refs/heads/${m.name}`));
    out.push(naming("New Branch from Here…", { what: "branch", at: m.sha, go: current }));
    out.push(copy("Copy Name", m.name));
    if (m.pr) out.push(web(`Open Pull Request #${m.pr.number}`, m.pr.url, true));
    if (!current) out.push(confirm("Delete Branch…", "trash", {
      title: `Delete the branch “${m.name}”?`,
      detail: "Only a branch whose commits are in another one is deleted: git refuses otherwise. Nothing on a remote is touched.",
      button: "Delete Branch",
      request: { ...at, op: "branch-delete", name: m.name, expect: tip },
    }));
  } else if (m.kind === "remote") {
    out.push({ section: m.name });
    out.push(m.local
      ? item(`Switch to “${m.short}”`, "check", { op: "switch", branch: m.short })
      : item(`Switch to It as “${m.short}”`, "check", { op: "track", name: m.name }));
    out.push(showInGraph(true), review(`refs/remotes/${m.name}`), copy("Copy Name", m.name));
    if (m.hub && m.remote === "origin") out.push(web("Open Branch on GitHub", `${m.hub}/tree/${m.short.split("/").map(encodeURIComponent).join("/")}`, true));
  } else if (m.kind === "tag") {
    out.push({ section: m.name });
    out.push(showInGraph(), copy("Copy Name", m.name), naming("New Branch Here…", { what: "branch", at: m.sha, go: m.sha === m.head }));
    if (origin) out.push(item(`Push Tag to ${origin}`, "up", { op: "tag-push", name: m.name, remote: origin }));
    out.push(confirm("Delete Tag…", "trash", {
      title: `Delete the tag “${m.name}”?`,
      detail: "It is deleted here only: a tag already pushed stays on the remote.",
      button: "Delete Tag",
      request: { ...at, op: "tag-delete", name: m.name, expect: { refs: [[`refs/tags/${m.name}^{commit}`, m.sha]] } },
    }));
  } else if (m.kind === "stash") {
    const same = { refs: [[m.ref, m.sha]] };
    out.push({ section: m.subject || m.ref });
    out.push(item("Apply", "down", { op: "stash-apply", ref: m.ref, expect: same }), item("Apply and Drop", "down", { op: "stash-pop", ref: m.ref, expect: same }));
    out.push(confirm("Drop Stash…", "trash", {
      title: "Drop this stash?",
      detail: `“${m.subject || m.ref}” is deleted without being applied. This can't be undone from here.`,
      button: "Drop Stash",
      request: { ...at, op: "stash-drop", ref: m.ref, expect: same },
    }));
  } else if (m.kind === "file") {
    const name = m.path.slice(m.path.lastIndexOf("/") + 1), untracked = m.mark === "U";
    out.push({ section: name });
    if (m.work) out.push(m.staged
      ? item("Unstage", "minus", { op: "unstage", paths: [m.path], expect: here })
      : item("Stage", "plus", { op: "stage", paths: [m.path], expect: here }));
    if (m.mark !== "D") out.push(item("Open in Editor", "edit", { op: "edit", path: m.path }));
    out.push(copy("Copy Path", m.path));
    if (m.work && !m.staged && m.mark !== "!") out.push(confirm(untracked ? "Remove…" : "Discard Changes…", "discard", {
      title: untracked ? `Remove “${name}”?` : `Discard the changes to “${name}”?`,
      detail: m.both
        ? "It also has staged changes: those go too, and the file is as the last commit has it. All of it is kept as a stash, to bring back from the Stashes list."
        : "They are kept as a stash, so they can be brought back from the Stashes list.",
      button: untracked ? "Remove" : "Discard",
      request: { ...at, op: "discard", path: m.path, expect: here },
    }));
  } else if (m.kind === "work") {
    out.push({ section: "Uncommitted changes" });
    if (m.unstaged) out.push(item("Stage All", "plus", { op: "stage", expect: here }));
    if (m.staged) out.push(item("Unstage All", "minus", { op: "unstage", expect: here }));
    out.push(item("Stash All", "stash", { op: "stash", expect: here }, true));
  } else if (m.kind === "repo") {
    out.push({ section: m.name ?? "Repository" });
    out.push(item("Fetch", "fetch", { op: "fetch" }));
    if (m.branch) out.push(review(`refs/heads/${m.branch}`));
    if (m.head) out.push(naming("New Branch…", { what: "branch", at: m.head, go: true }));
    if (m.hub) out.push(web("Open on GitHub", m.hub, true));
  } else if (m.kind === "checkouts") {
    out.push({ section: `Open checkout of ${m.name}` });
    for (const p of m.places) out.push(item(`${p.index} · ${p.name}`, "folder", { op: "open-checkout", branch: m.name, space: p.space }));
  }
  return out;
}

const tall = (list) => list.reduce((h, r) => h + (r.rule ? 9 : 0) + (r.section ? 24 : ROW), 12);
export const any = (m) => rows(m).some((r) => r.act);
export const height = (m) => Math.min(TALLEST, tall(rows(m)));

export default class Menu {
  init(cx) {
    this.at = 0;
    this.handle = cx.focus_handle();
    this.handle.focus();
  }

  render() {
    const t = theme(), p = props() ?? {};
    const list = rows(p.menu ?? {}), choices = list.filter((r) => r.act);
    const choose = (r) => { closeOverlay(p.overlay); r.act(); };
    const long = tall(list) > TALLEST; // the popup is capped: scroll inside it
    return v_flex().id("menu").track_focus(this.handle).w_full().p(5).bg(t.popover).text_size(12.8)
      .when(long, (e) => e.h(TALLEST).overflow_y_scroll()).when(!long, (e) => e.min_h(0))
      .on_key_down((e, cx) => {
        if (e.key === "down") this.at = (this.at + 1) % choices.length;
        else if (e.key === "up") this.at = (this.at + choices.length - 1) % choices.length;
        else if (e.key === "enter") { if (choices[this.at]) choose(choices[this.at]); }
        else if (e.key === "escape") closeOverlay(p.overlay);
        else return;
        cx.notify();
      })
      .children(list.map((r, i) => v_flex().flex_none()
        .when(Boolean(r.rule), (e) => e.child(div().mx(7).my(4).h(1).bg(t.border)))
        .child(r.section
          ? div().px(8).pt(3).pb(4).text_size(11).text_color(t.dim).truncate().child(r.section)
          : h_flex().id(`mi-${i}`).h(ROW).px(8).gap(9).rounded(7).items_center().text_color(t.foreground)
            .when(choices[this.at] === r, (e) => e.bg(t.selected)).hover((s) => s.bg(t.hover))
            .on_click(() => choose(r))
            .child(svg(ICON[r.icon]).size(14).flex_none().text_color(t.muted))
            .child(div().flex_1().min_w(0).truncate().child(r.label)))));
  }
}
