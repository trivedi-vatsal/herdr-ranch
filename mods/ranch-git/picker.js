// The branch picker, a dialog copy of this mod with props { picker: { review, root, on, branch, tab, refs } }.
//   switch (review false): `branch` is HEAD's branch; the choice goes back as "pick-branch".
//   review (review true): `branch` is the full ref under review; the choice is its base.
// `refs` were read by the panel: [{ ref, name, sha, subject, current, checkedOut, remote, ahead, behind, gone }].
import { div, svg } from "gpui-kit";
import { v_flex, h_flex, InputState, Input, Scrollbar, VirtualListScrollHandle, v_virtual_list } from "gpui-base";
import { props, closeOverlay, theme, nextCommand, keys } from "herdr";
import { request } from "./ops.js";

const CHROME = (name) => `mods/workspace-chrome/${name}.svg`;
const ROW = 44;

// Text fields eat ↑/↓; these bindings, scoped to the picker's field, turn them into commands.
let bound = null;
function bind(cx) {
  const now = JSON.stringify(keys());
  if (bound === now) return;
  cx.bind_keys([["up", "prev"], ["down", "next"]].map(([keystroke, step]) => ({
    keystroke, action: `ranch-git.picker-${step}`, context: "mod == ranch-git > GitBranchPicker > Input",
  })));
  bound = now;
}

export default class Picker {
  init(cx) {
    const p = props();
    this.overlay = p.overlay;
    this.o = p.picker;
    this.refs = this.o.review ? this.o.refs.filter((r) => r.ref !== this.o.branch) : this.o.refs;
    this.scroll = VirtualListScrollHandle.new();
    this.input = InputState.new({ placeholder: this.o.review ? "Find a base branch" : "Find a branch" });
    this.input.on("change", (_e, cx) => { this.filter(this.input.value()); cx.notify(); });
    this.input.on("submit", () => this.pick(this.matches[this.at]));
    this.filter("");
    bind(cx);
    this.input.focus();
    cx.spawn(async (cx) => {
      for (;;) {
        const c = await nextCommand();
        const n = this.matches.length;
        if (!n || (c !== "picker-prev" && c !== "picker-next")) continue;
        this.at = (this.at + (c === "picker-prev" ? n - 1 : 1)) % n;
        this.scroll.scroll_to_item(this.at);
        cx.notify();
      }
    });
  }

  filter(query) {
    const words = query.toLowerCase().split(/\s+/).filter(Boolean);
    this.matches = this.refs.filter((r) => words.every((w) => r.name.toLowerCase().includes(w)));
    this.at = 0;
    this.scroll.scroll_to_item(0, "top");
  }

  pick(row) {
    if (!row) return;
    const { root, on, tab, branch, review } = this.o;
    closeOverlay(this.overlay);
    if (review) request({ op: "review-branch", root, on, tab, branch, base: row.ref });
    else if (!row.current) request({ op: "pick-branch", root, on, row, expect: { branch, refs: [[row.ref, row.sha]] } });
  }

  row(t, r, selected) {
    const label = r.current ? "Current" : r.checkedOut ? "In a worktree" : r.remote ? "Remote" : "";
    return h_flex().w_full().h(ROW).px(8).gap(8).items_center().rounded(6).cursor_pointer().bg(selected ? t.selected : t.popover)
      .child(svg(CHROME(r.current ? "check" : "git-branch")).size(13).flex_none().text_color(selected ? t.accent : t.dim))
      .child(v_flex().flex_1().min_w(0).gap(1)
        .child(div().truncate().text_size(12.5).text_color(t.foreground).child(r.name))
        .when(Boolean(r.subject), (e) => e.child(div().truncate().text_size(11).text_color(t.muted).child(r.subject))))
      .child(h_flex().flex_none().gap(6).items_center().text_size(11)
        .when(Boolean(r.gone), (e) => e.child(div().text_color(t.ansi1).child("Upstream gone")))
        .when(Boolean(r.ahead), (e) => e.child(div().text_color(t.ansi2).child(`↑${r.ahead}`)))
        .when(Boolean(r.behind), (e) => e.child(div().text_color(t.muted).child(`↓${r.behind}`)))
        .when(Boolean(label), (e) => e.child(div().text_color(t.dim).child(label))));
  }

  render(cx) {
    if (bound !== JSON.stringify(keys())) cx.spawn(async (cx) => { await null; bind(cx); });
    const t = theme(), rows = this.matches, at = this.at, sel = rows[at];
    const verb = this.o.review ? "compare from the common ancestor" : sel?.checkedOut && !sel.current ? "go to checkout" : "switch";
    return v_flex().id("git-branch-picker").key_context("GitBranchPicker").size_full().min_h(0).p(14).gap(8).bg(t.popover).text_color(t.foreground)
      .child(div().truncate().font_semibold().child(this.o.review ? `Review ${this.o.branch.replace(/^refs\/(heads|remotes)\//, "")}` : "Switch branch"))
      .child(Input.new(this.input).w_full().h(32).px(8).rounded(6).border_1().border_color(t.input).bg(t.background))
      .child(div().flex_1().min_h(0).relative()
        .child(div().absolute().inset_0().child(rows.length
          ? v_virtual_list("git-branch-matches", rows.length, ROW, (i) => rows[i].ref,
            (range) => rows.slice(range.start, range.end).map((r, i) => this.row(t, r, range.start + i === at)))
            .size_full().track_scroll(this.scroll).on_item_click((ref) => this.pick(rows.find((r) => r.ref === ref)))
          : div().p(6).text_color(t.dim).child("No matching branches")))
        .when(rows.length > 0, (e) => e.child(Scrollbar.vertical("git-branch-matches").viewport_from_layout().absolute().inset_0())))
      .child(div().px(6).text_size(11).text_color(t.dim).child(`↑ ↓  Navigate   ·   Enter to ${verb}`));
  }
}
