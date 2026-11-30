// The review-note dialogs of a branch comparison: add one note (`info.choices`), or list,
// verify, copy and remove them. Opened by main.js with props { reviewNotes: info }.
import { div } from "gpui-kit";
import { v_flex, h_flex, Textarea, TextareaState, Scrollbar } from "gpui-base";
import { closeOverlay, exec, shared, setShared, theme } from "herdr";
import { READ, parse } from "./diff.js";
import * as review from "./review.js";

const button = (id, label, t, action, enabled = true) => div().id(id).flex_none().px(9).py(5).rounded(6).text_size(12)
  .text_color(enabled ? t.foreground : t.dim).when(enabled, (e) => e.bg(t.raised).cursor_pointer().hover((s) => s.bg(t.hover)).on_click(action)).child(label);

export default class Notes {
  constructor(p, cx) {
    this.id = p.overlay;
    this.info = p.reviewNotes;
    this.git = (args) => exec("git", [...READ, ...args], { cwd: this.info.root, on: this.info.on });
    // id → { line } | { stale } | { error }; a note without one is still being checked.
    this.checked = new Map();
    this.skip = new Set();
    this.handle = cx.focus_handle();
    if (this.info.choices?.length) {
      this.anchor = this.info.choices.at(-1);
      this.input = TextareaState.new({ placeholder: "Feedback on this line" });
      this.input.on("change", (_e, cx) => cx.notify());
      this.input.on("submit", (e) => { if (e.secondary) this.save(); });
      this.input.focus();
    } else this.handle.focus();
  }

  state() { return shared(this.info.key) ?? {}; }

  save() {
    const i = this.info, body = this.input.value().trim(), state = this.state();
    if (!body) return;
    const note = { id: Date.now().toString(36) + Math.random().toString(36).slice(2), body, anchor: this.anchor,
      path: i.path, signature: i.signature, revision: i.tip, fork: i.fork, from: i.from };
    setShared(i.key, { ...state, notes: [...(state.notes ?? []), note] });
    closeOverlay(this.id);
  }

  // Where each unchecked note's line is at the shown tip. Edits elsewhere don't move a note;
  // when its file's blobs changed it follows only one exact match of its line and context.
  verify(notes, cx) {
    const todo = notes.filter((n) => !this.checked.has(n.id));
    if (!todo.length) return;
    for (const n of todo) this.checked.set(n.id, null);
    cx.spawn(async (cx) => {
      const i = this.info, files = new Map(), ancestor = new Map();
      for (const n of todo) {
        let result = { stale: true };
        try {
          if (n.revision === i.tip && n.fork === i.fork) result = { line: n.anchor.line };
          else if (n.fork === i.fork) {
            if (!ancestor.has(n.revision)) {
              const r = await this.git(["merge-base", "--is-ancestor", n.revision, i.tip]);
              if (r.code > 1) throw new Error("The original revision could not be read.");
              ancestor.set(n.revision, r.code === 0);
            }
            const key = JSON.stringify([n.from, n.path]);
            if (ancestor.get(n.revision) && !files.has(key)) {
              const raw = await this.git(["diff", "--raw", "--no-renames", "--no-abbrev", "-z", n.from, i.tip, "--", n.path]);
              if (raw.code) throw new Error(raw.stderr.trim() || "The file could not be compared.");
              files.set(key, { signature: review.rawFiles(raw.stdout).get(n.path)?.signature });
            }
            const file = files.get(key);
            if (!file?.signature) result = { stale: true };
            else if (file.signature === n.signature) result = { line: n.anchor.line };
            else {
              if (!file.anchors) {
                const patch = await this.git(review.patchArgs(n.from, i.tip, n.path));
                if (patch.code) throw new Error(patch.stderr.trim() || "The diff could not be read.");
                const parsed = parse(patch.stdout, { originals: true });
                // A cut diff might hide a second match.
                file.anchors = parsed.cut ? new Map() : review.anchors(parsed.hunks);
              }
              const at = review.relocate(n.anchor, file.anchors);
              result = at ? { line: at.line } : { stale: true };
            }
          }
        } catch (e) { result = { error: String(e?.message ?? e) }; }
        this.checked.set(n.id, result);
      }
      cx.notify();
    });
  }

  render(cx) {
    const t = theme(), i = this.info;
    const panel = v_flex().id("review-notes").track_focus(this.handle).size_full().min_h(0).p(14).gap(9).bg(t.popover).text_color(t.foreground).text_size(12.5);
    const title = (s) => div().font_semibold().text_size(15).truncate().child(s);
    if (this.input) {
      const a = this.anchor;
      return panel.child(title("Add review note"))
        .child(h_flex().gap(6).items_center().child(div().flex_1().truncate().child(i.path))
          .children(i.choices.map((at) => button("side-" + at.side, (a === at ? "✓ " : "") + at.side + " line " + at.line, t,
            (_e, cx) => { this.anchor = at; this.input.focus(); cx.notify(); }))))
        .child(div().truncate().text_color(t.dim).child(a.text || "(empty line)"))
        .child(Textarea.new(this.input).flex_1().min_h(40).px(8).py(6).border_1().border_color(t.input).rounded(6).bg(t.background))
        .child(h_flex().gap(6).justify_end().child(button("cancel", "Cancel", t, () => closeOverlay(this.id)))
          .child(button("save", "Save note", t, () => this.save(), Boolean(this.input.value().trim()))));
    }
    const notes = this.state().notes ?? [];
    this.verify(notes, cx);
    const chosen = notes.filter((n) => this.checked.get(n.id)?.line && !this.skip.has(n.id));
    const settled = notes.every((n) => this.checked.get(n.id));
    return panel.child(title("Review notes · " + review.branchName(i.source.branch)))
      .child(div().text_color(t.dim).child("Reviewed revision " + i.tip.slice(0, 12)))
      .child(div().flex_1().min_h(0).relative()
        .child(v_flex().id("review-note-list").absolute().inset_0().overflow_y_scroll().gap(8)
          .when(!notes.length, (e) => e.child(div().text_color(t.dim).child("Click a changed line to add a note.")))
          .children(notes.map((n) => {
            const c = this.checked.get(n.id), status = !c ? "Checking…" : c.stale ? "Outdated" : c.error ? "Could not verify" : "";
            return v_flex().flex_none().p(7).gap(4).rounded(5).bg(t.surface)
              .child(h_flex().items_center().gap(5)
                .child(button("pick-" + n.id, c?.line && !this.skip.has(n.id) ? "✓" : "□", t, (_e, cx) => {
                  if (!this.skip.delete(n.id)) this.skip.add(n.id);
                  this.copied = false; cx.notify();
                }, Boolean(c?.line)))
                .child(div().flex_1().min_w(0).truncate().child(`${n.path}:${c?.line || n.anchor.line} (${n.anchor.side})`))
                .when(Boolean(status), (e) => e.child(div().text_color(t.blocked).tooltip(c?.error || status).child(status)))
                .child(button("remove-" + n.id, "Remove", t, (_e, cx) => {
                  const state = this.state();
                  setShared(i.key, { ...state, notes: (state.notes ?? []).filter((x) => x.id !== n.id) });
                  this.copied = false; cx.notify();
                })))
              .child(div().text_color(t.dim).truncate().child(n.anchor.text || "(empty line)"))
              .child(div().child(n.body));
          })))
        .child(Scrollbar.vertical("review-note-list").absolute().inset_0()))
      .child(h_flex().justify_end().gap(5)
        .child(button("close", "Close", t, () => closeOverlay(this.id)))
        .child(button("copy", this.copied ? "Copied" : `Copy review notes (${chosen.length})`, t, (_e, cx) => {
          cx.write_to_clipboard(review.feedback(i.source, i.tip, chosen.map((note) => ({ note, line: this.checked.get(note.id).line }))));
          this.copied = true; cx.notify();
        }, chosen.length > 0 && settled)));
  }
}
