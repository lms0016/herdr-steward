// issue-start: list the open GitHub issues of the focused space's repo; pick one
// to get a worktree, a space and claude already asked to analyse it.
// The flow lives in flow.js (tested in Node); this file is only the dialog.

import { View, div } from "gpui-kit";
import { v_flex, h_flex, InputState, Input, Scrollbar } from "gpui-base";
import { exec, run, readTextFile, home, appHome, spaces, focused, theme, props, closeOverlay, checking, window } from "herdr";
import { findRepo, listIssues, startIssue } from "./flow.js";

const io = () => ({ exec, run, readTextFile, home: home(), appHome: appHome(), platform: window()?.platform, spaces: spaces() });

export default class IssueStart extends View {
  init(_props, cx) {
    this.stage = "loading"; // loading | list | error | starting
    this.error = "";
    this.repo = null;
    this.issues = [];
    this.filter = "";
    this.at = 0;
    this.handle = cx.focus_handle();
    this.input = InputState.new({ placeholder: "Filter issues…" });
    this.input.on("change", (_e, cx) => {
      this.filter = this.input.value();
      this.at = 0;
      cx.notify();
    });
    this.input.on("submit", (_e, cx) => this.start(this.shown()[this.at], cx));
    // The input only exists once the list has loaded, so a focus call now lands on nothing:
    // keep the keyboard on the root (Esc works while loading) and move it after loading.
    this.handle.focus();
    // `herdr-app check` runs init for real: don't call git or GitHub there.
    if (checking()) return;
    cx.spawn(async (cx) => {
      const f = focused();
      const space = spaces().find((s) => s.id === f?.space);
      const repo = await findRepo(io(), space ?? { folder: null, machine: null }, f?.cwd ?? null);
      if (!repo.ok) return this.fail(repo.error, cx);
      this.repo = repo;
      cx.notify();
      const list = await listIssues(io(), repo);
      if (!list.ok) return this.fail(list.error, cx);
      this.issues = list.issues;
      this.stage = "list";
      cx.notify();
      this.handle.focus();
      cx.timer.after(100, () => this.input.focus());
    });
  }

  fail(error, cx) {
    this.error = error;
    this.stage = "error";
    cx.notify();
  }

  close() {
    closeOverlay(props().overlay);
  }

  shown() {
    const f = this.filter.trim().toLowerCase();
    return this.issues.filter((i) => !f || `#${i.number} ${i.title} ${(i.labels ?? []).map((l) => l.name).join(" ")}`.toLowerCase().includes(f));
  }

  start(issue, cx) {
    if (!issue || this.stage === "starting" || !this.repo) return;
    this.stage = "starting";
    this.error = "";
    cx.notify();
    cx.spawn(async (cx) => {
      const r = await startIssue(io(), this.repo, issue);
      if (r.ok) return this.close();
      this.error = r.error;
      this.stage = "list";
      cx.notify();
    });
  }

  render() {
    const t = theme();
    const rows = this.shown();
    this.at = Math.max(0, Math.min(this.at, rows.length - 1));
    const title = this.repo ? `Issues · ${this.repo.slug} (${this.repo.account})` : "Issues";

    const row = (issue, i) =>
      h_flex()
        .id(`is-${issue.number}`)
        .px(10)
        .h(32)
        .flex_none()
        .gap(10)
        .items_center()
        .rounded(6)
        .cursor_pointer()
        .when(i === this.at, (el) => el.bg(t.hover))
        .hover((s) => s.bg(t.hover))
        .on_click((_e, cx) => this.start(issue, cx))
        .child(div().w(44).flex_none().text_color(t.dim).child(`#${issue.number}`))
        .child(div().flex_1().truncate().text_color(t.foreground).child(issue.title))
        .child(div().text_size(11).text_color(t.dim).child((issue.labels ?? []).map((l) => l.name).join(" · ")));

    return v_flex()
      .id("issue-start")
      .track_focus(this.handle)
      .size_full()
      .min_h(0)
      .p(18)
      .gap(10)
      .bg(t.popover)
      .text_size(13)
      .on_key_down((e, cx) => {
        const k = e.key;
        if (k === "escape") return this.close();
        if (!rows.length || this.stage !== "list") return;
        if (k === "down") this.at = (this.at + 1) % rows.length;
        else if (k === "up") this.at = (this.at + rows.length - 1) % rows.length;
        else return;
        cx.stop_propagation();
        cx.notify();
      })
      .child(h_flex().items_center().child(div().flex_1().truncate().text_size(15).font_semibold().text_color(t.foreground).child(title)))
      .when(this.stage === "loading", (el) => el.child(div().text_color(t.muted).child("Loading issues…")))
      .when(this.stage === "starting", (el) => el.child(div().text_color(t.muted).child("Creating the worktree…")))
      .when(Boolean(this.error), (el) => el.child(div().selectable().text_color(t.blocked).child(this.error)))
      .when(this.stage === "list" || this.stage === "starting", (el) =>
        el
          .child(Input.new(this.input).h(32).px(10).items_center().rounded(6).border(1).border_color(t.accent).bg(t.background).text_color(t.foreground))
          .child(
            div()
              .relative()
              .flex_1()
              .min_h(0)
              .child(
                v_flex()
                  .id("is-list")
                  .size_full()
                  .overflow_y_scroll()
                  .children(rows.map(row))
                  .when(rows.length === 0, (el) => el.child(div().p(10).text_color(t.dim).child(this.issues.length ? "No matching issues." : "No open issues."))),
              )
              .child(Scrollbar.vertical("is-list").absolute().inset_0()),
          ),
      )
      .child(h_flex().justify_end().text_size(11).text_color(t.dim).child("↑↓ choose · ↵ start · esc close"));
  }
}
