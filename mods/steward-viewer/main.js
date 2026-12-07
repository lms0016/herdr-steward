// steward-viewer: a read-only file view for a center tab, opened by steward-files' right-click
// menu with tab.new { mod: "steward-viewer", props: { file, on } }. Markdown is rendered (Source
// shows the text); everything else is a highlighted read-only editor. Re-reads every few seconds.

import { View, div } from "gpui-kit";
import { v_flex, h_flex, Editor, EditorState, TextView } from "gpui-base";
import { props, readTextFile, theme, settings, window } from "herdr";
import { viewOf, contentOf } from "./view.js";

const REFRESH_MS = 5000;

export default class StewardViewer extends View {
  init(_props, cx) {
    this.file = props()?.file ?? null;
    this.on = props()?.on ?? null;
    this.view = this.file ? viewOf(this.file) : null;
    this.source = false;   // Markdown: show the text instead of the rendering
    this.text = null;
    this.error = this.file ? null : "No file given";
    this.state = null;     // EditorState for code and Markdown source
    if (!this.file) return;
    this.load(cx);
    cx.timer.every(REFRESH_MS, (cx) => { if (window()?.active !== false) this.load(cx); });
  }

  load(cx) {
    if (this.loading) return;
    this.loading = true;
    cx.spawn(async (cx) => {
      try {
        const r = contentOf(await readTextFile(this.file, { on: this.on }));
        if (r.error) { this.error = r.error; this.setText(null); }
        else { this.error = null; this.setText(r.text); }
      } catch (e) {
        this.error = `Cannot read this file: ${String(e?.message ?? e)}`;
      }
      this.loading = false;
      cx.notify();
    });
  }

  // A new EditorState only when the text changed, so scrolling and selection survive a re-read.
  // Herdr refuses EditorState.new during render: it is made here, from the load task.
  setText(text) {
    if (text === this.text) return;
    this.text = text;
    this.state?.release();
    this.state = null;
    if (text !== null) {
      const t = theme();
      this.state = EditorState.new({
        language: this.view.language, value: this.text, readonly: true,
        syntax: { keyword: t.ansi5, string: t.ansi2, comment: t.dim, function: t.ansi4, type: t.ansi3, number: t.ansi1, constant: t.ansi6,
          heading: t.ansi4, strong: t.foreground, emphasis: t.ansi3, code: t.ansi2, quote: t.dim, list: t.ansi5, link: t.ansi6 },
      });
    }
  }

  editor() {
    const font = settings();
    return Editor.new(this.state).font_family(font.font_family).text_size(font.font_size).flex_1().min_h(0);
  }

  render() {
    const t = theme();
    const rendered = this.view?.markdown && !this.source;
    const body = this.error
      ? div().p(16).text_color(t.dim).selectable().child(this.error)
      : this.text === null
        ? div().p(16).text_color(t.dim).child("Loading…")
        : rendered
          // Not .selectable(): selecting rendered Markdown painted blocks over the text before.
          // Source has a normal text selection.
          ? v_flex().id("viewer-md").flex_1().min_h(0).overflow_y_scrollbar().px(24).py(16)
            .child(TextView.markdown("viewer-markdown", this.text))
          : this.editor();
    return v_flex().id("steward-viewer").size_full().min_h(0).overflow_hidden().bg(t.background).text_color(t.foreground).text_size(13)
      .child(h_flex().h(32).flex_none().px(14).gap(8).items_center().border_b(1).border_color(t.border)
        .child(div().flex_1().min_w(0).truncate().text_size(12).text_color(t.dim).child(this.file ?? ""))
        .when(Boolean(this.view?.markdown) && !this.error, (el) => el.child(
          div().id("viewer-source").px(8).h(22).flex().items_center().rounded(6).cursor_pointer().text_size(12)
            .text_color(this.source ? t.foreground : t.muted).when(this.source, (s) => s.bg(t.hover))
            .hover((s) => s.bg(t.hover))
            .on_click((_e, cx) => { this.source = !this.source; cx.notify(); })
            .child("Source"))))
      .child(body);
  }
}
