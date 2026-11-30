import { View, div } from "gpui-kit";
import { h_flex, v_flex, EditorState, Editor, InputState, Input, TextView } from "gpui-base";
import { checking, props, spaces, theme, settings, window, readTextFile, writeTextFile, exec, shared, setShared, nextCommand, run, keys, notify } from "herdr";
import { editorSize, SIZE_KEY, FORMAT_ON_SAVE_KEY, formatWithPrettier, prettierKinds, clampSize } from "./prettier.js";
import { Document, selection, matches, replaceText, indentation, language, nextOccurrence } from "./document.js";
import { saveRemote } from "./remote.js";
import { lineEdit } from "./lines.js";
import { markdownEdit, continueList } from "./markdown.js";
import { compare, markRange, nextMark } from "./diff.js";
import { readHead } from "./git.js";

export default class RanchEditor extends View {
  init(p, cx) {
    p = props() ?? {};
    this.tab = p.tab;
    this.handle = cx.focus_handle();
    this.doc = null;
    this.editor = null;
    this.busy = false;
    this.error = "";
    this.preview = false;
    this.find = false;
    this.replacing = false;
    this.found = [];
    this.searchOptions = { regex: false, caseSensitive: true };
    this.searchError = "";
    this.index = -1;
    this.closeAsked = false;
    this.pending = null;
    this.closed = false;
    this.head = null;
    this.marks = [];
    this.markLines = 1;
    this.markCoarse = false;
    this.markRevision = 0;
    this.rulerHeight = 0;
    this.gitJob = null;
    this.gitError = "";
    this.travel = null;
    this.formatting = false;
    this.seen = { moved: 0 };
    this.query = InputState.new({ placeholder: "Find" });
    this.replacement = InputState.new({ placeholder: "Replace with" });
    this.query.on("change", (_e, cx) => { this.search(); cx.notify(); });
    this.query.on("submit", (e, cx) => { this.step(e.shift ? -1 : 1); cx.notify(); });
    this.query.on("focus", () => { this.travel = null; });
    this.replacement.on("focus", () => { this.travel = null; });
    if (checking()) return;
    const bindings = keys().filter((k) => k.section === "mod:ranch-editor > Input" && typeof k.action === "string" && k.action.startsWith("ranch-editor."));
    this.fieldActions = bindings.map((k) => k.action.slice("ranch-editor.".length));
    cx.bind_keys(bindings.map((k) => ({ keystroke: k.keys, action: k.action, context: "mod == ranch-editor > Input" })));
    cx.spawn(async (cx) => {
      for (;;) { this.command(await nextCommand(), cx); cx.notify(); }
    });
    let draft;
    try {
      const saved = JSON.parse(localStorage.getItem("draft") ?? "null");
      if (typeof saved?.path === "string" && typeof saved.text === "string" && (saved.base === null || typeof saved.base === "string")) draft = saved;
    } catch {}
    if (this.tab && (draft || p.path)) cx.spawn(async (cx) => { await this.open(draft ?? p, cx, draft); cx.notify(); });
    cx.timer.every(3000, (cx) => {
      if (!this.busy && this.doc && window()?.active && spaces().some((s) => s.active && s.tabs.some((t) => t.id === this.tab && t.active))) {
        cx.spawn(async (cx) => { await this.refresh(cx); cx.notify(); });
      }
    });
  }

  stash() {
    if (this.doc) localStorage.setItem("draft", JSON.stringify(this.doc.snapshot()));
  }

  tell() {
    if (!this.tab || !this.doc) return;
    const value = { path: this.doc.path, on: this.doc.on, dirty: this.doc.dirty };
    const old = shared("ranch-editor.shown") ?? {};
    if (JSON.stringify(old[this.tab]) !== JSON.stringify(value)) setShared("ranch-editor.shown", { ...old, [this.tab]: value });
  }

  changed(cx) {
    this.travel = null;
    this.doc.text = this.editor.value();
    this.stash();
    this.tell();
    this.search();
    this.queueMarks(cx);
    cx.notify();
  }

  queueMarks(cx) {
    const revision = ++this.markRevision;
    cx.timer.after(80, (cx) => {
      if (this.closed || revision !== this.markRevision) return;
      this.updateMarks(); cx.notify();
    });
  }

  updateMarks() {
    const text = this.doc?.text ?? "", base = this.head?.text;
    if (text === this.markText && base === this.markBase && this.gitError === this.markError && this.doc?.readonly === this.markReadonly) return;
    const result = base !== undefined && !this.gitError && !this.doc?.readonly ? compare(base, text) : { marks: [], lines: 1, coarse: false };
    this.markText = text; this.markBase = base; this.markError = this.gitError; this.markReadonly = this.doc?.readonly;
    this.marks = result.marks; this.markLines = result.lines; this.markCoarse = result.coarse;
  }

  refreshHead(cx) {
    const doc = this.doc;
    if (!doc?.loaded || doc.readonly || this.gitJob?.doc === doc) return;
    const job = { doc };
    this.gitJob = job;
    cx.spawn(async (cx) => {
      try {
        const head = await readHead(exec, doc.path, doc.on, this.head);
        if (this.closed || this.doc !== doc || this.gitJob !== job) return;
        this.head = head; this.gitError = "";
      } catch (e) {
        if (this.closed || this.doc !== doc || this.gitJob !== job) return;
        this.gitError = `Git marks unavailable: ${String(e)}`;
      } finally {
        if (!this.closed && this.doc === doc && this.gitJob === job) {
          this.gitJob = null; this.updateMarks(); cx.notify();
        }
      }
    });
  }

  change(direction, cx, index = null) {
    if (!this.editor) return;
    this.updateMarks();
    if (!this.marks.length) return;
    index ??= nextMark(this.marks, this.doc.text, this.editor.selected_range().start, direction);
    if (!this.marks[index]) return;
    const range = markRange(this.doc.text, this.marks[index]);
    const editor = this.editor;
    const travel = this.travel = {};
    this.preview = false;
    // Give the native editor a frame at each position so the final selection is brought into view.
    const at = (range) => { if (!this.closed && this.editor === editor && this.travel === travel) { editor.set_selected_range(range); editor.focus(); } };
    cx.timer.after(50, () => at({ start: range.end, end: range.end }));
    cx.timer.after(100, () => at({ start: range.start, end: range.start }));
    cx.timer.after(150, () => at(range));
  }

  build(cx) {
    this.editor?.release();
    const d = this.doc, t = theme();
    this.editor = EditorState.new({
      value: d.text, language: language(d.path), readonly: d.readonly,
      soft_wrap: d.wrap, font_family: settings().font_family,
      ...indentation(d.path, d.text),
      syntax: { keyword: t.ansi5, string: t.ansi2, comment: t.muted, function: t.ansi4, type: t.ansi3, number: t.ansi6, heading: t.accent, link: t.ansi4 },
    });
    this.editor.on("change", (_e, cx) => this.changed(cx));
    this.editor.on("blur", () => { this.travel = null; });
    this.editor.on("submit", (e, cx) => {
      if (!e.shift && !e.secondary && language(this.doc.path) === "markdown" && !this.doc.readonly && !this.busy) {
        this.applyEdit(continueList(this.editor.value(), this.editor.selected_range()), cx);
      }
    });
    this.search();
    this.queueMarks(cx);
  }

  applyEdit(edit, cx) {
    if (!edit) return;
    this.editor.set_selected_range(edit.range);
    this.editor.replace(edit.text);
    this.editor.set_selected_range(edit.selection);
    this.changed(cx);
    this.editor.focus();
  }

  edit(command, cx) {
    if (!this.editor || this.doc.readonly || this.busy || this.preview) return;
    const text = this.editor.value(), range = this.editor.selected_range();
    const edit = lineEdit(command, this.doc.path, text, range)
      ?? (language(this.doc.path) === "markdown" ? markdownEdit(command, text, range) : null);
    this.applyEdit(edit, cx);
  }

  async open(req, cx, draft = null) {
    if (this.doc?.path === req.path && this.doc.on === (req.on ?? null)) {
      this.reveal(req.select, cx);
      return;
    }
    if (this.doc?.dirty && !draft) { this.pending = req; return; }
    this.busy = true;
    this.error = "";
    this.preview = false;
    this.editor?.release();
    this.editor = null;
    this.doc = new Document(req.path, req.on ?? null, draft);
    this.head = null; this.marks = []; this.gitError = ""; this.markText = null; this.markCoarse = false;
    this.tell(); // A restored draft is dirty even before the disk read finishes.
    try {
      this.doc.take(await readTextFile(req.path, { on: req.on ?? null }));
      this.build(cx);
      this.stash();
      this.reveal(req.select, cx);
      this.refreshHead(cx);
    } catch (e) { this.error = String(e); }
    finally { this.busy = false; this.tell(); }
  }

  reveal(place, cx) {
    if (!this.editor) return;
    this.preview = false;
    cx.timer.after(100, () => {
      if (this.closed || !this.editor) return;
      if (place) this.editor.set_selected_range(selection(this.doc.text, place));
      this.editor.focus();
    });
  }

  async refresh(cx) {
    if (this.busy || !this.doc) return;
    this.busy = true;
    try {
      const readonly = this.doc.readonly;
      this.doc.take(await readTextFile(this.doc.path, { on: this.doc.on }));
      if (!this.editor || readonly !== this.doc.readonly) this.build(cx);
      else if (this.editor.value() !== this.doc.text) {
        this.editor.set_value(this.doc.text);
        const indent = indentation(this.doc.path, this.doc.text);
        this.editor.set_tab_size(indent.tab_size, indent.hard_tabs);
        this.search();
      }
      this.stash();
      this.tell();
      this.error = "";
      this.queueMarks(cx);
    } catch (e) { this.error = String(e); }
    finally { this.busy = false; this.refreshHead(cx); }
  }

  async applyPrettier(text, cx) {
    const out = await formatWithPrettier(exec, this.doc.path, text, this.doc.on);
    if (out === text) return text;
    if (this.editor && this.editor.value() !== text) return this.editor.value();
    if (!this.editor) return out;
    const at = Math.min(this.editor.selected_range().start, out.length);
    this.editor.set_value(out);
    this.editor.set_selected_range({ start: at, end: at });
    this.changed(cx);
    return out;
  }

  format(cx) {
    if (!this.editor || !this.doc || this.doc.readonly || this.preview || this.busy || this.formatting) return;
    const text = this.editor.value();
    const name = this.doc.path.slice(this.doc.path.lastIndexOf("/") + 1);
    this.formatting = true;
    cx.notify();
    cx.spawn(async (cx) => {
      try { await this.applyPrettier(text, cx); }
      catch (e) { notify({ title: `Couldn't format "${name}"`, body: String(e?.message ?? e), level: "error" }); }
      finally { this.formatting = false; cx.notify(); }
    });
  }

  async save(cx, close = false) {
    if (this.busy || !this.doc) return;
    this.busy = true;
    this.error = "";
    try {
      if (this.editor) this.doc.text = this.editor.value();
      const name = this.doc.path.slice(this.doc.path.lastIndexOf("/") + 1);
      if (shared(FORMAT_ON_SAVE_KEY) !== false && prettierKinds(this.doc.path)) {
        try { this.doc.text = await this.applyPrettier(this.doc.text, cx); }
        catch (e) { notify({ title: `Saved "${name}" unformatted`, body: String(e?.message ?? e), level: "warning" }); }
      }
      const on = this.doc.on;
      const saved = await this.doc.save(on ? (path, text, expected) => saveRemote(exec, on, path, text, expected) : writeTextFile);
      this.stash();
      this.tell();
      if (saved && close && !this.doc.dirty) this.drop();
    } catch (e) {
      this.error = String(e);
    } finally { this.busy = false; }
    // A stale save must expose the new disk snapshot before offering Keep my text.
    if (this.error) await this.refreshAfterFailure(cx);
    cx.notify();
  }

  async refreshAfterFailure(cx) {
    const error = this.error;
    await this.refresh(cx);
    this.error = error;
  }

  drop() {
    localStorage.removeItem("draft");
    this.doc = null;
    this.closeAsked = false;
    run(`ranch-tabs.drop-tab:${this.tab}`);
  }

  command(command, cx) {
    if (command !== "change-next" && command !== "change-prev") this.travel = null;
    if (command === "focus") { (this.preview || !this.editor ? this.handle : this.editor).focus(); return; }
    if (command === "close") { this.closeAsked = true; return; }
    if (command === "format") return this.format(cx);
    if (command === "format-on-save") {
      const on = shared(FORMAT_ON_SAVE_KEY) === false;
      setShared(FORMAT_ON_SAVE_KEY, on);
      notify({ title: `Format on save ${on ? "on" : "off"}`, body: on ? "Prettier formats a file as it saves" : "Files save as typed" });
      return;
    }
    if (command === "bigger" || command === "smaller") {
      setShared(SIZE_KEY, clampSize(editorSize(shared) + (command === "bigger" ? 1 : -1)));
      return;
    }
    if (command === "size-reset") { setShared(SIZE_KEY, null); return; }
    if (command === "escape") {
      if (this.closeAsked) this.closeAsked = false;
      else if (this.find) this.closeFind();
      return;
    }
    if (command === "search-project") return this.searchProject();
    if (command === "select-next-occurrence") return this.selectNext();
    if (command === "save") cx.spawn(async (cx) => this.save(cx));
    else if (command === "find" || command === "replace") {
      this.find = true; this.replacing = command === "replace";
      this.query.focus(); this.search();
    } else if (command === "find-next" || command === "find-prev") this.step(command === "find-next" ? 1 : -1);
    else if (command === "change-next" || command === "change-prev") this.change(command === "change-next" ? 1 : -1, cx);
    else if (command === "wrap" && this.editor) {
      this.doc.wrap = !this.doc.wrap; this.editor.set_soft_wrap(this.doc.wrap); this.stash();
    } else if (command === "preview" && this.editor && language(this.doc.path) === "markdown") {
      this.preview = !this.preview;
      if (this.preview) { this.pageSelection = null; this.handle.focus(); }
      else {
        const range = this.pageSelection;
        cx.timer.after(100, () => { if (range) this.editor.set_selected_range(range); this.editor.focus(); });
      }
    } else this.edit(command, cx);
  }

  closeFind() {
    this.find = false; this.replacing = false;
    this.query.blur(); this.replacement.blur();
    (this.preview || !this.editor ? this.handle : this.editor).focus();
  }

  // A one-line source selection becomes the project search's query; the search panel scopes
  // itself to this file's repository because this pane has the keyboard (docs/search.md).
  searchProject() {
    const range = this.editor && !this.preview ? this.editor.selected_range() : null;
    const picked = range && range.end > range.start ? this.editor.value().slice(range.start, range.end) : "";
    setShared("ranch-search.ask", { ...(picked && !picked.includes("\n") ? { query: picked } : {}), at: Date.now() });
    run("ranch-search.open");
  }

  // Cmd+D: select the next copy of the selection (or the word at the caret). Moves only the
  // selection, so read-only text allows it; the preview has no source selection.
  selectNext() {
    if (!this.editor || this.preview) return;
    const next = nextOccurrence(this.editor.value(), this.editor.selected_range());
    if (!next) return;
    this.editor.set_selected_range(next);
    this.editor.focus();
  }

  search() {
    this.searchError = "";
    try { this.found = matches(this.doc?.text ?? "", this.query.value(), this.searchOptions); }
    catch (e) { this.found = []; this.searchError = `Invalid pattern: ${String(e)}`; }
    this.index = this.found.length ? 0 : -1;
  }

  step(direction) {
    if (!this.found.length) return;
    this.index = (this.index + direction + this.found.length) % this.found.length;
    if (!this.preview) this.editor?.set_selected_range(this.found[this.index]);
  }

  replace(all, cx) {
    if (!this.editor || this.doc.readonly || this.busy || !this.found.length) return;
    const text = this.doc.text;
    const range = all ? { start: 0, end: text.length } : this.found[this.index];
    const next = replaceText(text, this.query.value(), this.replacement.value(), this.searchOptions, all ? null : range);
    const inserted = next.length - text.length + range.end - range.start;
    this.editor.set_selected_range(range);
    this.editor.replace(next.slice(range.start, range.start + inserted));
    this.changed(cx);
    if (!all && this.found.length) {
      const index = this.found.findIndex((m) => m.start >= range.start + Math.max(1, inserted));
      this.index = index < 0 ? 0 : index;
    }
  }

  requests(cx) {
    if (checking() || !this.tab || this.queued) return;
    const moved = shared("ranch-editor.moved");
    if (moved && moved.at > this.seen.moved && typeof moved.from === "string" && typeof moved.to === "string" && this.doc) {
      this.seen.moved = moved.at;
      if ((this.doc.on ?? null) === (moved.on ?? null) && (this.doc.path === moved.from || this.doc.path.startsWith(`${moved.from}/`))) {
        this.doc.path = moved.to + this.doc.path.slice(moved.from.length);
        this.head = null;
        this.queueMarks(cx);
      }
    }
    const open = shared("ranch-editor.open"), close = shared("ranch-editor.close");
    const cleanClose = this.closeAsked && !this.busy && !this.doc?.dirty;
    if (close?.tab !== this.tab && (this.busy || (open?.tab !== this.tab && !cleanClose))) return;
    this.queued = true;
    cx.spawn(async (cx) => {
      await null; // Host calls and timers belong outside render.
      this.queued = false;
      const close = shared("ranch-editor.close");
      if (close?.tab === this.tab) {
        setShared("ranch-editor.close", null);
        this.closeAsked = true;
      }
      if (!this.busy) {
        const req = shared("ranch-editor.open");
        if (req?.tab === this.tab) {
          setShared("ranch-editor.open", null);
          if (typeof req.path === "string") await this.open(req, cx);
        }
        if (this.closeAsked && !this.doc?.dirty) this.drop();
      }
      cx.notify();
    });
  }

  button(label, action, cx) {
    return div().id(`button-${label}`).px(8).py(4).rounded(4).cursor_pointer()
      .hover((s) => s.bg(theme().hover)).child(label).on_click((_e, cx) => { action(cx); cx.notify(); });
  }

  render(cx) {
    this.requests(cx);
    const t = theme(), d = this.doc;
    const root = v_flex().id("ranch-editor").size_full().min_h(0).bg(t.background).text_color(t.foreground)
      .text_size(13).track_focus(this.handle);
    if (!d) return root.child(div().p(16).text_color(t.muted).child(this.tab ? "Open a file from a terminal link." : "Open this editor through ranch-tabs (a tab ID is required)."));
    const toolbar = h_flex().gap(4).items_center().px(8).py(4).bg(t.chrome)
      .child(div().flex_1().truncate().child(`${d.on ? d.on + ":" : ""}${d.path}${d.dirty ? " •" : ""}`));
    for (const [label, command] of [["Save", "save"], ["Find", "find"], [d.wrap ? "Wrap on" : "Wrap off", "wrap"]]) toolbar.child(this.button(label, (cx) => this.command(command, cx), cx));
    toolbar.child(this.button("A−", (cx) => this.command("smaller", cx), cx)).child(this.button("A+", (cx) => this.command("bigger", cx), cx));
    if (!d.readonly && !this.preview) toolbar.child(this.button(this.formatting ? "Formatting…" : "Format", (cx) => this.command("format", cx), cx));
    if (language(d.path) === "markdown") toolbar.child(this.button(this.preview ? "Source" : "Preview", (cx) => this.command("preview", cx), cx));
    if (this.head && !d.readonly && !this.gitError) toolbar.child(this.button(`± ${this.marks.length}${this.markCoarse ? "~" : ""}`, (cx) => this.change(1, cx), cx));
    root.child(toolbar);
    if (this.gitError) root.child(div().px(12).py(4).truncate().text_color(t.muted).child(this.gitError));
    if (!this.preview && language(d.path) === "markdown") root.child(h_flex().gap(2).px(8).bg(t.chrome)
      .children([["B", "bold"], ["I", "italic"], ["Code", "code"], ["Strike", "strikethrough"], ["Link", "link"], ["•", "bullets"], ["1.", "numbers"], ["☑", "tasks"]]
        .map(([label, command]) => this.button(label, (cx) => this.edit(command, cx), cx))));
    if (d.readonly && d.loaded) root.child(div().px(12).py(5).text_color(t.muted).child("Read-only — file may be too large, binary, or not UTF-8"));
    if (d.loaded && d.base === null && !d.conflict) root.child(div().px(12).py(5).child("File is missing. Save to create it."));
    if (this.error) root.child(h_flex().gap(8).px(12).child(div().flex_1().child(this.error)).child(this.button("Retry read", (cx) => cx.spawn(async (cx) => { await this.refresh(cx); cx.notify(); }), cx)));
    if (d.conflict) root.child(h_flex().gap(4).px(8).bg(t.chrome)
      .child(div().flex_1().child(d.disk === null ? "File deleted on disk." : "File changed on disk."))
      .children([false, true].map((keep) => this.button(keep ? "Keep my text" : "Reload disk", (cx) => {
        if (this.busy) return;
        d.resolve(keep); if (!keep) { this.editor?.set_value(d.text); this.search(); this.queueMarks(cx); }
        this.stash(); this.tell();
      }, cx))));
    if (this.pending) root.child(h_flex().px(8).gap(4).child(div().flex_1().child("Unsaved file: save before replacing it."))
      .child(this.button("Cancel replacement", () => { this.pending = null; }, cx))
      .child(this.button("Open after save", (cx) => cx.spawn(async (cx) => {
        await this.save(cx);
        if (!this.doc.dirty && !this.doc.conflict) { const req = this.pending; this.pending = null; await this.open(req, cx); }
        cx.notify();
      }), cx)));
    if (this.closeAsked) root.child(h_flex().px(8).gap(4).child(div().flex_1().child("Close this file?"))
      .child(this.button("Save and close", (cx) => cx.spawn(async (cx) => this.save(cx, true)), cx))
      .child(this.button("Discard", () => { if (!this.busy) this.drop(); }, cx))
      .child(this.button("Cancel", () => { this.closeAsked = false; }, cx)));
    if (this.find) {
      const match = this.found[this.index];
      const line = match ? d.text.slice(0, match.start).split("\n").length : null;
      root.child(h_flex().gap(4).px(8).items_center().child(Input.new(this.query).flex_1().min_w(80))
        .children([["caseSensitive", "Case"], ["regex", "Regex"]].map(([key, label]) => this.button(`${label}: ${this.searchOptions[key] ? "on" : "off"}`, () => {
          this.searchOptions[key] = !this.searchOptions[key]; this.search();
        }, cx)))
        .child(div().child(`${this.index + 1}/${this.found.length}${this.found.length === 10000 ? "+" : ""}`)));
      root.child(h_flex().gap(4).px(8).items_center()
        .child(this.button("Previous", () => this.step(-1), cx)).child(this.button("Next", () => this.step(1), cx))
        .child(this.button(line ? `Go to line ${line}` : "No match", (cx) => {
          if (!match) return; this.preview = false;
          cx.timer.after(100, () => { this.editor.set_selected_range(match); this.editor.focus(); });
        }, cx)).child(this.button("×", () => this.closeFind(), cx)));
      if (this.searchError) root.child(div().px(12).py(4).child(this.searchError));
      if (this.replacing) root.child(h_flex().gap(4).px(8).child(Input.new(this.replacement).w(220))
        .child(this.button("Replace", (cx) => this.replace(false, cx), cx)).child(this.button("Replace all", (cx) => this.replace(true, cx), cx)));
    }
    if (!this.editor) return root.child(div().p(16).child(this.busy ? "Loading…" : "Unable to read file."));
    if (this.preview) {
      const page = TextView.markdown("preview", d.text).raw_html(false).selectable(true)
        .on_selection_change((s) => { this.pageSelection = s?.range ?? null; });
      if (this.find) for (const [i, range] of this.found.slice(0, 500).entries()) page.highlight_range(range.start, range.end, i === this.index ? t.ansi3 : t.selection);
      root.child(div().id("preview-scroll").flex_1().min_h(0).overflow_y_scrollbar().p(16).child(page));
    } else {
      let field = div().flex_1().min_w(0).h_full().min_h(0).key_context("Input").child(Editor.new(this.editor).size_full().text_size(editorSize(shared)));
      for (const command of this.fieldActions ?? []) field = field.on_action(`ranch-editor.${command}`, (_e, cx) => { this.command(command, cx); cx.stop_propagation(); cx.notify(); });
      const source = h_flex().flex_1().min_h(0).child(field);
      if (this.head && !d.readonly && !this.gitError) source.child(this.ruler(cx));
      root.child(source);
    }
    return root;
  }

  ruler(cx) {
    const t = theme(), zoom = Number(settings().zoom) || 1;
    const rowHeight = Math.round(editorSize(shared) * 1.618 * zoom) / zoom;
    const height = this.rulerHeight, span = Math.min(height, this.markLines * rowHeight);
    const ruler = div().id("git-change-ruler").relative().w(10).h_full().flex_shrink(0).bg(t.chrome)
      .on_size_change((size, cx) => {
        const next = size.height / zoom;
        if (Math.abs(next - this.rulerHeight) > 0.1) { this.rulerHeight = next; cx.notify(); }
      });
    if (height <= 0) return ruler;
    for (const [index, mark] of this.marks.entries()) {
      const h = Math.min(height, Math.max(3, (mark.end - mark.start) * span / this.markLines));
      const y = Math.max(0, Math.min(height - h, mark.start * span / this.markLines));
      ruler.child(div().id(`git-mark-${index}`).absolute().left(1).right(1).top(y).h(h).rounded(2)
        .bg(({ added: t.ansi2, changed: t.ansi4, deleted: t.ansi1 })[mark.kind]).cursor_pointer()
        .on_click((_e, cx) => { this.change(1, cx, index); cx.notify(); }));
    }
    return ruler;
  }

  close() {
    this.closed = true;
    this.stash();
    const shown = { ...(shared("ranch-editor.shown") ?? {}) };
    if (this.tab in shown) { delete shown[this.tab]; setShared("ranch-editor.shown", shown); }
    this.editor?.release();
    this.query.release();
    this.replacement.release();
  }
}
