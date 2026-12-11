// steward-chat chat tab (layout A, single column): top bar, the record as messages, and the
// controls for the discussion's status. It polls the state every POLL_MS (also while the
// window is hidden), restarts a dead runner in this tab, and sends commands through the
// runner's inbox. What it shows comes from chat-model.js and watch.js (tested in Node).
// Herdr swallows errors thrown from click handlers and render, so each one catches its own.

import { View, div } from "gpui-kit";
import { v_flex, h_flex, InputState, Input, ScrollHandle, Scrollbar, TextView } from "gpui-base";
import { exec, hc, run, appHome, spaces, focused, theme, checking, readTextFile, window } from "herdr";
import { runnerPath, ensureRunner } from "./launch.js";
import { messages } from "./record.js";
import { POLL_MS, poll, pollDue, transition, findChatTab, ensureStep, recordPathOf } from "./watch.js";
import {
  roundText, statusText, chips, premiumText, colorOf, entryLabel, latest,
  controls, inboxArgs, runnerAnswer, todoRows, issuesText, conclusionBody, entryKeys, textHash, waitingHint,
  queuedItem, stillQueued, queuedLabel, noImages, PENDING_WARNING,
} from "./chat-model.js";

const SPINNER = ["⠋", "⠙", "⠹", "⠸", "⠼", "⠴", "⠦", "⠧", "⠇", "⠏"];
const COMMAND_MS = 30000;
const ISSUES_MS = 120000;

const message = (e) => String(e?.message ?? e);

export default class ChatView extends View {
  init(p, cx) {
    this.statePath = p?.state ?? "";
    this.snap = null;          // last poll: { state, record, size, error }
    this.entries = [];
    this.polling = false;
    this.lastPoll = 0;
    this.tickError = "";       // a failure in the poll step itself (not a failed read)
    this.follow = true;        // scroll to the end on the next render
    this.where = null;         // { space, tab } of this chat tab, once found
    this.initFocus = focused(); // the tab shown when this view first appeared
    // The launchers (start, reopen) start the runner; this view only takes over a runner
    // that died, so its first attempt waits STALE_MS from now (two launchers would race).
    this.lastEnsure = Date.now();
    this.staleSince = null;    // when the beat was first seen stale (ensureStep)
    this.ensureError = "";
    this.banner = null;        // { title, body } of a status change seen while open
    this.busy = null;          // the inbox command in flight
    this.error = "";
    this.notice = "";
    this.selected = new Set(); // to-do indices ticked for issues
    this.issuesBusy = false;
    this.issues = null;        // issuesText(...) of the last run
    this.queued = [];          // sent say/decide texts the record does not hold yet
    this.input = InputState.new({ placeholder: "Say something, or @name to call on a member…" });
    this.input.on("submit", (_e, cx) => this.submit(cx));
    this.scroll = ScrollHandle.new();
    // `herdr-app check` runs init for real: no polling, no runner there.
    if (checking()) return;
    cx.timer.every(POLL_MS, (cx) => this.tick(cx));
    this.tick(cx);
  }

  io(cx) {
    return {
      exec, hc, run, readTextFile, spaces, focused,
      platform: window()?.platform, appHome: appHome(),
      wait: (ms) => new Promise((done) => cx.timer.after(ms, () => done())),
    };
  }

  runner() {
    return runnerPath(appHome());
  }

  // force: poll now even when an ended discussion would wait (after this view's own command).
  tick(cx, force = false) {
    if (this.polling) return;
    if (!pollDue(this.snap?.state, Date.now(), this.lastPoll, force)) return;
    this.polling = true;
    this.lastPoll = Date.now();
    cx.spawn(async (cx) => {
      try {
        const prev = this.snap?.state ?? null;
        const snap = await poll(this.io(cx), this.statePath, this.snap);
        if (snap.record !== this.snap?.record) {
          if (this.atEnd()) this.follow = true;
          this.entries = snap.record ? messages(snap.record) : [];
          this.queued = stillQueued(this.queued, this.entries);
        }
        if (snap.state && prev) {
          const news = transition(prev, snap.state);
          if (news) this.banner = news;
          if (snap.state.speaking !== prev.speaking && this.atEnd()) this.follow = true;
        }
        this.snap = snap;
        await this.ensure(cx);
        this.tickError = "";
      } catch (e) {
        this.tickError = message(e);
      }
      this.polling = false;
      cx.notify();
    });
  }

  // Restart the runner in this tab when its beat is stale (ensureRunner itself checks too).
  async ensure(cx) {
    const state = this.snap?.state;
    if (!state) return;
    this.where = findChatTab(spaces(), this.initFocus, state.title, this.where);
    this.initFocus = null; // only the first lookup may take the focused tab
    const now = Date.now();
    // A failed read keeps the old state: its beat says nothing about the runner now.
    if (this.snap.error) return;
    const step = ensureStep(state, now, this.lastEnsure, this.staleSince);
    this.staleSince = step.staleSince;
    if (!step.go) {
      if (state.status === "ended") this.ensureError = "";
      return;
    }
    this.lastEnsure = now;
    if (!this.where) {
      this.ensureError = "No tab carries this chat's name, so its runner is not restarted from here.";
      return;
    }
    const r = await ensureRunner(this.io(cx), this.statePath, state, this.where);
    this.ensureError = r.ok ? "" : `Runner did not start: ${r.error}`;
  }

  atEnd() {
    try {
      const o = this.scroll.offset();
      const v = this.scroll.viewport_size();
      const c = this.scroll.content_size();
      return c.height === 0 || o.y + v.height >= c.height - 1;
    } catch {
      return true;
    }
  }

  submit(cx) {
    const status = this.snap?.state?.status;
    if (controls(status).send) return this.command("say", cx);
    this.notice = waitingHint(status);
    cx.notify();
  }

  // Drops an inbox command through the runner CLI. `say` and `decide` send the input text.
  command(cmd, cx) {
    if (this.busy) return;
    try {
      const withText = cmd === "say" || cmd === "decide";
      const text = withText ? this.input.value().trim() : "";
      if (withText && !text) {
        this.error = cmd === "decide" ? "Type your ruling first." : "";
        cx.notify();
        return;
      }
      this.busy = cmd;
      this.error = "";
      this.notice = "";
      // Queued before the command runs, with the record as it is now: a poll that lands before
      // exec answers then already sees the item, and clears it once the record holds the text.
      const item = withText ? queuedItem(cmd, text, this.entries) : null;
      if (item) this.queued = [...this.queued, item];
      const unqueue = () => {
        if (item) this.queued = this.queued.filter((q) => q !== item);
      };
      cx.notify();
      cx.spawn(async (cx) => {
        try {
          const r = await exec("node", inboxArgs(this.runner(), cmd, this.statePath, text), { timeout: COMMAND_MS });
          const a = runnerAnswer(r);
          if (a.error) {
            this.error = a.error;
            unqueue();
          } else {
            if (withText) this.input.set_value("");
            this.notice = cmd === "say" ? "Sent: the next speaker reads it." : "";
            this.follow = true;
          }
        } catch (e) {
          this.error = message(e);
          unqueue();
        }
        this.busy = null;
        cx.notify();
        this.tick(cx, true);
      });
    } catch (e) {
      this.busy = null;
      this.error = message(e);
      cx.notify();
    }
  }

  openIssues(cx) {
    if (this.issuesBusy) return;
    try {
      const picked = [...this.selected].sort((a, b) => a - b);
      if (!picked.length) return;
      this.issuesBusy = true;
      this.issues = null;
      cx.notify();
      cx.spawn(async (cx) => {
        try {
          const r = await exec("node", [this.runner(), "issues", this.statePath, picked.join(",")], { timeout: ISSUES_MS });
          this.issues = issuesText(runnerAnswer(r));
          this.selected.clear();
        } catch (e) {
          this.issues = issuesText({ error: message(e) });
        }
        this.issuesBusy = false;
        cx.notify();
        this.tick(cx, true);
      });
    } catch (e) {
      this.issuesBusy = false;
      this.issues = issuesText({ error: message(e) });
      cx.notify();
    }
  }

  render() {
    const t = theme();
    try {
      return this.view(t);
    } catch (e) {
      return v_flex().size_full().p(18).bg(t.background).text_size(12).text_color(t.blocked)
        .child(div().selectable().child(`Chat view failed: ${message(e)}`));
    }
  }

  view(t) {
    const state = this.snap?.state ?? null;
    const root = v_flex().id("steward-chat").size_full().min_h(0).bg(t.background).text_color(t.foreground).text_size(13);
    if (!state) {
      const text = this.snap?.error ? `Cannot read ${this.statePath}: ${this.snap.error}` : "Loading…";
      return root.p(18).child(div().selectable().text_size(12).text_color(this.snap?.error ? t.blocked : t.dim).child(text));
    }
    return root
      .child(this.topBar(t, state))
      .when(Boolean(this.banner), (el) => el.child(this.bannerRow(t)))
      .child(this.body(t, state))
      .child(this.bottom(t, state));
  }

  topBar(t, state) {
    const status = statusText(state);
    const premium = premiumText(state);
    const tag = (text, color, border) =>
      div().h(22).px(8).flex().flex_none().items_center().rounded(6).border(1).text_size(12)
        .border_color(border ?? t.border).text_color(color ?? t.muted).child(text);
    return h_flex().flex_none().flex_wrap().px(14).py(8).gap(6).items_center().border_b(1).border_color(t.border).bg(t.chrome)
      .child(div().min_w(0).max_w(420).truncate().text_size(14).font_semibold().child(`💬 ${state.title}`))
      .when(state.status !== "waiting", (el) => el.child(tag(roundText(state))))
      .when(Boolean(status), (el) => el.child(tag(status, state.status === "stuck" ? t.blocked : t.foreground,
        state.status === "waiting" || state.status === "stuck" ? t.blocked : t.border)))
      .children(chips(state).map((c) => tag(c.text, t[c.color] ?? t.foreground, c.speaking ? t[c.color] : t.border)))
      .when(Boolean(premium), (el) => el.child(div().text_size(12).text_color(t.dim).child(premium)));
  }

  bannerRow(t) {
    return h_flex().id("sc-banner").flex_none().px(14).py(6).gap(8).items_center().bg(t.raised).border_b(1).border_color(t.border)
      .child(div().flex_none().text_size(12).font_semibold().child(this.banner.title))
      .child(div().flex_1().min_w(0).truncate().text_size(12).text_color(t.muted).child(this.banner.body ?? ""))
      .child(div().id("sc-banner-x").flex_none().px(6).rounded(4).cursor_pointer().text_color(t.muted)
        .hover((s) => s.bg(t.hover).text_color(t.foreground))
        .on_click((_e, cx) => { this.banner = null; cx.notify(); })
        .child("×"));
  }

  body(t, state) {
    const panelSummary = state.status === "waiting" ? latest(this.entries, "summary") : null;
    const panelConclusion = state.status === "ended" ? latest(this.entries, "conclusion") : null;
    const shown = this.entries.filter((e) => e !== panelSummary && e !== panelConclusion);
    const keys = entryKeys(shown);
    const items = shown.map((e, i) => this.entry(t, state, e, keys[i]));
    this.queued.forEach((q, i) => items.push(this.queuedRow(t, state, q, i)));
    if (state.speaking) {
      items.push(h_flex().gap(6).items_center().text_size(12).text_color(t.muted)
        .child(div().w(12).flex_none().frames(SPINNER, 90).child(SPINNER[0]))
        .child(`${state.speaking} is reading the code…`));
    }
    if (panelSummary) items.push(this.panel(t, "Disagreements", panelSummary, `sc-summary-${textHash(panelSummary.text)}`));
    if (panelConclusion) items.push(this.panel(t, "Conclusion", { ...panelConclusion, text: conclusionBody(panelConclusion.text) }, `sc-conclusion-${textHash(panelConclusion.text)}`));
    if (state.status === "ended") items.push(this.todos(t, state));
    items.push(div().h(1).flex_none()); // the end, for scrolling to it
    if (this.follow) {
      this.scroll.scroll_to_item(items.length - 1);
      this.follow = false;
    }
    return div().relative().flex_1().min_h(0).child(
      v_flex().id("sc-chat").size_full().overflow_y_scroll().track_scroll(this.scroll).px(18).py(12).gap(14)
        .children(items),
    ).child(Scrollbar.vertical("sc-chat").absolute().inset_0());
  }

  entry(t, state, e, key) {
    const color = t[colorOf(state, e)] ?? t.foreground;
    const note = e.kind === "note";
    return v_flex().flex_none().gap(3)
      .child(h_flex().gap(8).items_baseline()
        .child(div().text_size(12).font_semibold().text_color(color).child(entryLabel(e, state)))
        .child(div().text_size(11).text_color(t.dim).child(e.time)))
      .child(div().pl(10).border_l(2).border_color(color).text_size(note ? 12 : 13).text_color(note ? t.muted : t.foreground)
        .child(TextView.markdown(`sc-m-${key}`, noImages(e.text) || " ").raw_html(false).selectable(true)));
  }

  // A sent message the runner has not taken from its inbox yet: dim, with what it waits for.
  queuedRow(t, state, q, i) {
    return v_flex().id(`sc-q-${i}`).flex_none().gap(3).opacity(0.6)
      .child(h_flex().gap(8).items_baseline()
        .child(div().text_size(12).font_semibold().text_color(t.accent).child(q.kind === "decision" ? "Your ruling" : "You"))
        .child(div().text_size(11).text_color(t.dim).child(queuedLabel(state.speaking))))
      .child(div().pl(10).border_l(2).border_color(t.dim).text_size(13).text_color(t.muted).selectable().child(q.text));
  }

  panel(t, title, e, id) {
    return v_flex().flex_none().p(12).gap(6).rounded(8).border(1).border_color(t.accent).bg(t.surface)
      .child(h_flex().gap(8).items_baseline()
        .child(div().text_size(12).font_semibold().child(title))
        .child(div().text_size(11).text_color(t.dim).child(`${e.who} · ${e.time}`)))
      .child(TextView.markdown(id, noImages(e.text) || " ").raw_html(false).selectable(true));
  }

  todos(t, state) {
    const rows = todoRows(state);
    const box = (on, live) => div().w(14).h(14).flex_none().flex().items_center().justify_center().rounded(3).border(1)
      .border_color(on ? t.accent : t.input ?? t.border).bg(on ? t.accent : t.background)
      .text_size(10).text_color(t.accent_foreground ?? t.background).when(!live, (el) => el.opacity(0.4))
      .child(on ? "✓" : "");
    const row = (r) => {
      const live = !r.issue && !r.pending && !this.issuesBusy;
      const on = this.selected.has(r.index);
      return h_flex().id(`sc-todo-${r.index}`).flex_none().gap(8).px(6).py(4).items_start().rounded(6)
        .when(live, (el) => el.cursor_pointer().hover((s) => s.bg(t.hover)).on_click((_e, cx) => {
          if (this.selected.has(r.index)) this.selected.delete(r.index);
          else this.selected.add(r.index);
          cx.notify();
        }))
        .child(div().pt(2).child(box(on, live)))
        .child(v_flex().flex_1().min_w(0).gap(2)
          .child(h_flex().gap(8).items_baseline()
            .child(div().min_w(0).font_medium().child(r.title))
            .child(div().flex_none().text_size(12).text_color(t.muted).child(`→ ${r.repo}`))
            .when(Boolean(r.issue), (el) => el.child(div().flex_none().text_size(12).text_color(t.done).selectable()
              .child(`#${r.issue.number} ${r.issue.url}`)))
            .when(r.pending, (el) => el.child(div().flex_none().text_size(12).text_color(t.blocked).child(PENDING_WARNING))))
          .when(Boolean(r.detail), (el) => el.child(div().text_size(12).text_color(t.muted).child(r.detail))));
    };
    return v_flex().flex_none().gap(4)
      .child(div().text_size(12).font_semibold().child("To-dos"))
      .when(rows.length === 0, (el) => el.child(div().text_size(12).text_color(t.dim).child("None.")))
      .children(rows.map(row));
  }

  bottom(t, state) {
    const c = controls(state.status);
    const lines = [];
    if (state.status === "stuck" && state.stuckReason) lines.push([state.stuckReason, t.blocked]);
    if (this.ensureError) lines.push([this.ensureError, t.blocked]);
    if (this.error) lines.push([this.error, t.blocked]);
    if (this.snap?.error) lines.push([`Last update failed: ${this.snap.error}`, t.dim]);
    if (this.tickError) lines.push([`Last update failed: ${this.tickError}`, t.dim]);
    if (this.notice) lines.push([this.notice, t.dim]);
    if (this.issues) {
      for (const l of this.issues.ok) lines.push([l, t.done]);
      for (const l of this.issues.warnings) lines.push([l, t.blocked]);
      for (const l of this.issues.errors) lines.push([l, t.blocked]);
    }
    const button = (id, label, live, action, primary = false) =>
      div().id(id).h(30).px(12).flex().flex_none().items_center().rounded(6).text_size(13)
        .when(primary, (el) => el.bg(t.solid ?? t.accent).text_color(t.solid_foreground ?? "#ffffff"))
        .when(!primary, (el) => el.border(1).border_color(t.border).text_color(t.foreground))
        .when(live, (el) => el.cursor_pointer().hover((s) => s.opacity(0.85)).on_click(action))
        .when(!live, (el) => el.opacity(0.5))
        .child(label);

    const bar = v_flex().flex_none().px(14).py(10).gap(6).border_t(1).border_color(t.border).bg(t.chrome)
      .children(lines.map(([text, color]) => div().selectable().text_size(12).text_color(color).child(text)));

    if (state.status === "ended") {
      const n = this.selected.size;
      const label = this.issuesBusy ? "Opening issues…" : `Open ${n} issue${n === 1 ? "" : "s"}`;
      return bar.child(h_flex().gap(8).items_center()
        .child(div().flex_1().min_w(0).truncate().selectable().text_size(12).text_color(t.dim).child(recordPathOf(this.statePath)))
        .child(button("sc-issues", label, n > 0 && !this.issuesBusy, (_e, cx) => this.openIssues(cx), true)));
    }
    if (!c.input) {
      return bar.child(div().text_size(12).text_color(t.dim).child(recordPathOf(this.statePath)));
    }
    return bar.child(h_flex().gap(8).items_center()
      .child(Input.new(this.input).flex_1().h(30).px(10).items_center().rounded(6).border(1)
        .border_color(t.border).bg(t.background).text_color(t.foreground))
      .when(c.send, (el) => el.child(button("sc-send", this.busy === "say" ? "Sending…" : "Send", !this.busy, (_e, cx) => this.command("say", cx), true)))
      .children(c.buttons.map((b) => button(`sc-${b.id}`, this.busy === b.cmd ? `${b.label}…` : b.label, !this.busy,
        (_e, cx) => this.command(b.cmd, cx), b.id === "decide"))));
  }
}
