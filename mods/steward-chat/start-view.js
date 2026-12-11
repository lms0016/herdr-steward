// steward-chat start form: topic, main repo, members, rounds, scribe and an opening message;
// below it the earlier discussions of the chosen repo. The flow lives in launch.js (tested in
// Node); this file is only the dialog. Every handler catches and shows its own errors,
// because Herdr swallows errors thrown from click handlers.

import { View, div } from "gpui-kit";
import { v_flex, h_flex, InputState, Input, Scrollbar } from "gpui-base";
import { exec, hc, run, appHome, spaces, focused, theme, closeOverlay, checking, pickFolder, readTextFile, window } from "herdr";
import { checkNode, listDiscussions, startDiscussion, reopenDiscussion } from "./launch.js";
import { memberNames, defaultScribe } from "./names.js";

const SOURCES = ["claude", "agy", "copilot"];
const MAX_ROUNDS = 50;

// Members and the main repo must be on this computer: the runner runs here.
const localSpaces = () => spaces().filter((s) => !s.machine && s.folder);

export default class StartView extends View {
  init(p, cx) {
    this.overlay = p?.overlay ?? null;
    this.handle = cx.focus_handle();
    this.topic = InputState.new({ placeholder: "What should the agents discuss?" });
    this.say = InputState.new({ placeholder: "Opening message (optional)" });
    this.topic.on("change", (_e, cx) => { this.error = ""; cx.notify(); });

    const f = focused();
    const local = localSpaces();
    const space = local.find((s) => s.id === f?.space) ?? local[0] ?? null;
    this.space = space?.id ?? null;
    this.repo = space?.folder ?? null;
    this.members = this.repo ? [{ folder: this.repo, source: "claude" }] : [{ folder: null, source: "claude" }];
    this.rounds = 3;
    this.scribe = null;   // null: the default scribe
    this.picking = null;  // "repo" or a member index whose folder list is open
    this.node = null;     // null while checking, then { ok, error? }
    this.earlier = null;  // null while loading
    this.busy = false;
    this.error = "";
    this.created = null;  // state path of the discussion this form already created
    this.createdTab = null; // and the chat tab that start opened, if it got that far

    this.handle.focus();
    cx.timer.after(100, () => this.topic.focus());
    // `herdr-app check` runs init for real: no node, no hc there.
    if (checking()) return;
    cx.spawn(async (cx) => {
      this.node = await checkNode(this.io(cx));
      cx.notify();
      if (this.node.ok) await this.loadEarlier(cx);
    });
  }

  io(cx) {
    return {
      exec, hc, run, readTextFile, spaces, focused,
      platform: window()?.platform, appHome: appHome(),
      wait: (ms) => new Promise((done) => cx.timer.after(ms, () => done())),
    };
  }

  close() {
    if (this.overlay) closeOverlay(this.overlay);
  }

  async loadEarlier(cx) {
    this.earlier = null;
    cx.notify();
    const repo = this.repo;
    const list = repo ? await listDiscussions(this.io(cx), repo) : [];
    if (repo === this.repo) this.earlier = list;
    cx.notify();
  }

  // Members with a folder, as the runner takes them.
  filled() {
    return this.members.filter((m) => m.folder).map((m) => ({ folder: m.folder, source: m.source }));
  }

  scribeName() {
    const list = this.filled();
    return list.length && memberNames(list).includes(this.scribe) ? this.scribe : defaultScribe(list);
  }

  setFolder(target, folder, cx) {
    this.picking = null;
    this.error = "";
    if (target === "repo") {
      this.repo = folder;
      cx.spawn(async (cx) => this.loadEarlier(cx));
    } else {
      this.members[target] = { ...this.members[target], folder };
    }
    cx.notify();
  }

  pickOther(target, cx) {
    cx.spawn(async (cx) => {
      try {
        const folder = await pickFolder({ prompt: "Choose" });
        if (folder) this.setFolder(target, folder, cx);
      } catch (e) {
        this.error = String(e?.message ?? e);
        cx.notify();
      }
    });
  }

  start(cx) {
    if (this.busy) return;
    try {
      const topic = this.topic.value().trim();
      const members = this.filled();
      if (!this.node?.ok) return this.fail(this.node?.error ?? "Still checking for node…", cx);
      if (!this.space) return this.fail("Open a space on this computer first.", cx);
      // Created already, but the tab or runner failed: retry that one, never a second discussion.
      if (this.created) return this.reopen({ state: this.created }, cx, this.createdTab);
      if (!this.repo) return this.fail("Choose the main repo.", cx);
      if (!topic) return this.fail("A topic is required.", cx);
      if (!members.length) return this.fail("Add at least one member with a folder.", cx);
      const form = { repo: this.repo, topic, members, rounds: this.rounds, scribe: this.scribeName(), say: this.say.value() };
      this.busy = true;
      this.error = "";
      cx.notify();
      cx.spawn(async (cx) => {
        try {
          const r = await startDiscussion(this.io(cx), form, this.space);
          if (r.ok) return this.close();
          this.error = r.error;
          if (r.state) {
            this.created = r.state;
            this.createdTab = r.tab ?? null;
            this.error = `${r.error} Start again to retry this discussion.`;
            cx.spawn(async (cx) => this.loadEarlier(cx));
          }
        } catch (e) {
          this.error = String(e?.message ?? e);
        }
        this.busy = false;
        cx.notify();
      });
    } catch (e) {
      this.fail(String(e?.message ?? e), cx);
    }
  }

  reopen(d, cx, tab = null) {
    if (this.busy || !this.space) return;
    this.busy = true;
    this.error = "";
    cx.notify();
    cx.spawn(async (cx) => {
      try {
        const r = await reopenDiscussion(this.io(cx), d.state, this.space, tab);
        if (r.ok) return this.close();
        this.error = r.error;
      } catch (e) {
        this.error = String(e?.message ?? e);
      }
      this.busy = false;
      cx.notify();
    });
  }

  fail(error, cx) {
    this.error = error;
    cx.notify();
  }

  render() {
    const t = theme();
    const names = memberNames(this.filled());
    const scribe = this.scribeName();
    const folders = [...new Set(localSpaces().map((s) => s.folder))];

    const label = (text) => div().w(110).flex_none().text_size(12).text_color(t.muted).child(text);
    const field = (state) => Input.new(state).flex_1().h(30).px(10).items_center().rounded(6).border(1)
      .border_color(t.border).bg(t.background).text_color(t.foreground);

    const chip = (id, text, on, action) =>
      div().id(id).h(26).px(9).flex().flex_none().items_center().rounded(6).border(1).cursor_pointer().text_size(12)
        .border_color(on ? t.accent : t.border)
        .text_color(on ? t.foreground : t.muted)
        .hover((s) => s.text_color(t.foreground))
        .on_click(action)
        .child(text);

    const folderButton = (id, target, folder) =>
      div().id(id).flex_1().min_w(0).h(30).px(10).flex().items_center().rounded(6).border(1).cursor_pointer()
        .border_color(this.picking === target ? t.accent : t.border).bg(t.background)
        .text_color(folder ? t.foreground : t.dim)
        .hover((s) => s.border_color(t.accent))
        .on_click((_e, cx) => { this.picking = this.picking === target ? null : target; cx.notify(); })
        .child(div().truncate().child(folder ?? "Choose a folder…"));

    const folderList = (target) =>
      v_flex().id(`sc-fl-${target}`).ml(110).p(4).gap(1).rounded(6).border(1).border_color(t.border).bg(t.popover)
        .children(folders.map((f, i) =>
          div().id(`sc-f-${target}-${i}`).h(26).px(8).flex().items_center().rounded(4).cursor_pointer().text_size(12)
            .text_color(t.foreground).hover((s) => s.bg(t.hover))
            .on_click((_e, cx) => this.setFolder(target, f, cx))
            .child(div().truncate().child(f))))
        .child(div().id(`sc-f-${target}-other`).h(26).px(8).flex().items_center().rounded(4).cursor_pointer().text_size(12)
          .text_color(t.muted).hover((s) => s.bg(t.hover).text_color(t.foreground))
          .on_click((_e, cx) => this.pickOther(target, cx))
          .child("Other folder…"));

    const memberRow = (m, i) =>
      v_flex().gap(4)
        .child(h_flex().gap(6).items_center()
          .child(label(i === 0 ? "Members" : ""))
          .child(folderButton(`sc-m-${i}`, i, m.folder))
          .children(SOURCES.map((s) => chip(`sc-m-${i}-${s}`, s, m.source === s, (_e, cx) => {
            this.members[i] = { ...this.members[i], source: s };
            cx.notify();
          })))
          .child(chip(`sc-m-${i}-x`, "×", false, (_e, cx) => {
            if (this.members.length > 1) this.members.splice(i, 1);
            if (this.picking === i) this.picking = null;
            cx.notify();
          })))
        .when(this.picking === i, (el) => el.child(folderList(i)));

    const earlier = this.earlier;
    const earlierRow = (d, i) =>
      h_flex().id(`sc-e-${i}`).h(28).px(8).gap(8).flex_none().items_center().rounded(6).cursor_pointer()
        .hover((s) => s.bg(t.hover))
        .on_click((_e, cx) => this.reopen(d, cx))
        .child(div().flex_1().min_w(0).truncate().text_color(t.foreground).child(d.title))
        .child(div().flex_none().text_size(11).text_color(d.status === "ended" ? t.dim : t.accent).child(d.status));

    const nodeMissing = this.node && !this.node.ok;
    const canStart = !this.busy && this.node?.ok;

    return v_flex()
      .id("steward-chat-start")
      .track_focus(this.handle)
      .on_key_down((e) => { if (e.key === "escape") this.close(); })
      .size_full()
      .min_h(0)
      .p(18)
      .gap(10)
      .bg(t.popover)
      .text_size(13)
      .child(div().text_size(15).font_semibold().text_color(t.foreground).child("Start a discussion"))
      .when(Boolean(nodeMissing), (el) => el.child(div().text_size(12).text_color(t.blocked).child(this.node.error)))
      .child(
        div().relative().flex_1().min_h(0).child(
          v_flex().id("sc-form").size_full().overflow_y_scroll().gap(10).pr(8)
            .child(h_flex().gap(6).items_center().child(label("Topic")).child(field(this.topic)))
            .child(v_flex().gap(4)
              .child(h_flex().gap(6).items_center().child(label("Main repo")).child(folderButton("sc-repo", "repo", this.repo)))
              .when(this.picking === "repo", (el) => el.child(folderList("repo"))))
            .children(this.members.map(memberRow))
            .child(h_flex().gap(6).items_center().child(label(""))
              .child(chip("sc-add", "+ Add member", false, (_e, cx) => {
                this.members.push({ folder: null, source: "claude" });
                this.picking = this.members.length - 1;
                cx.notify();
              })))
            .child(h_flex().gap(6).items_center().child(label("Rounds"))
              .child(chip("sc-r-dec", "−", false, (_e, cx) => { this.rounds = Math.max(1, this.rounds - 1); cx.notify(); }))
              .child(div().w(28).flex_none().text_center().text_color(t.foreground).child(String(this.rounds)))
              .child(chip("sc-r-inc", "+", false, (_e, cx) => { this.rounds = Math.min(MAX_ROUNDS, this.rounds + 1); cx.notify(); })))
            .child(h_flex().gap(6).items_center().flex_wrap().child(label("Scribe"))
              .children(names.map((n, i) => chip(`sc-s-${i}`, n, n === scribe, (_e, cx) => { this.scribe = n; cx.notify(); })))
              .when(names.length === 0, (el) => el.child(div().text_size(12).text_color(t.dim).child("Add a member first."))))
            .child(h_flex().gap(6).items_center().child(label("Opening message")).child(field(this.say)))
            .when(Boolean(this.error), (el) => el.child(div().selectable().text_size(12).text_color(t.blocked).child(this.error)))
            .child(h_flex().justify_end().child(
              div().id("sc-start").h(30).px(14).flex().items_center().rounded(6).text_size(13).font_medium()
                .bg(t.solid ?? t.accent).text_color(t.solid_foreground ?? "#ffffff")
                .when(Boolean(canStart), (el) => el.cursor_pointer().hover((s) => s.opacity(0.88)).on_click((_e, cx) => this.start(cx)))
                .when(!canStart, (el) => el.opacity(0.6))
                .child(this.busy ? "Starting…" : this.created ? "Retry" : "Start")))
            .child(div().h(1).flex_none().bg(t.border))
            .child(div().text_size(12).text_color(t.muted).child("Earlier discussions in this repo"))
            .when(earlier === null && !nodeMissing, (el) => el.child(div().px(8).text_size(12).text_color(t.dim).child("Loading…")))
            .when(Array.isArray(earlier) && earlier.length === 0, (el) => el.child(div().px(8).text_size(12).text_color(t.dim).child("None yet.")))
            .children((earlier ?? []).map(earlierRow)),
        ).child(Scrollbar.vertical("sc-form").absolute().inset_0()),
      );
  }
}
