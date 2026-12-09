// worktree-sweep: lists every linked worktree under the projects root, says which are safe to
// delete, and removes only those. A worktree open as a Space is never removed here: Open only.
// The scan and the rules live in flow.js and rules.js (tested in Node); this file is the dialog.

import { View, div } from "gpui-kit";
import { v_flex, h_flex, Scrollbar } from "gpui-base";
import { exec, run, home, spaces, window, theme, props, closeOverlay, checking, shared, setShared } from "herdr";
import { scanAll, listWorktrees, checkRow, removeRow, pruneRepo, fetchRepo, sortRows } from "./flow.js";

const KEY = "worktree-sweep";
// How long the "click again" state of Remove all clean lasts.
const CONFIRM_MS = 5000;

const ago = (ms) => {
  if (ms == null) return "";
  const d = (Date.now() - ms) / 86400000;
  return !isFinite(d) ? "" : d < 1 ? "today" : d < 30 ? `${Math.floor(d)}d` : d < 365 ? `${Math.floor(d / 30)}mo` : `${Math.floor(d / 365)}y`;
};
const needsFetch = (row) => (row.reasons ?? []).some((r) => r === "Not merged" || r === "Merge state unknown");
// The set Remove all clean would remove, as one comparable string.
const pathsOf = (rows) => rows.map((r) => r.path).sort().join("\n");
const status = (row) => (row.prunable ? "folder missing" : row.removable ? "merged" : (row.reasons ?? [])[0] ?? "");

export default class WorktreeSweep extends View {
  init(_props, cx) {
    const c = shared(KEY);
    this.root = typeof c?.root === "string" ? c.root : null;
    this.rows = Array.isArray(c?.rows) ? c.rows : [];
    this.errors = [];       // scan failures, per repo
    this.error = "";        // the last action's failure
    this.scanning = false;
    this.busy = {};         // path or "repo:<main>" -> label while an action runs
    this.confirmAt = 0;     // when Remove all clean was first clicked
    this.confirmPaths = ""; // pathsOf the rows it offered then
    this.handle = cx.focus_handle();
    this.handle.focus();
    // `herdr-app check` runs init for real: don't run git there.
    if (checking()) return;
    this.scan(cx);
  }

  io() {
    return { exec, run, platform: window()?.platform, home: home(), spaces: spaces() };
  }

  close() {
    closeOverlay(props().overlay);
  }

  save() {
    setShared(KEY, { root: this.root, rows: this.rows });
  }

  // Click handlers fail silently in Herdr: every action reports its own errors here.
  // Actions and the scan never overlap: the scan replaces every row when it ends, so an
  // action finishing during it would be undone, and one started before it ends would work
  // from the stale list saved last time.
  act(key, label, cx, fn) {
    if (this.busy[key] || this.scanning) return;
    this.busy = { ...this.busy, [key]: label };
    this.error = "";
    cx.notify();
    cx.spawn(async (cx) => {
      try {
        await fn();
      } catch (e) {
        this.error = String(e?.message ?? e);
      }
      const { [key]: _done, ...rest } = this.busy;
      this.busy = rest;
      this.save();
      cx.notify();
    });
  }

  scan(cx) {
    if (this.scanning || Object.keys(this.busy).length) return;
    this.scanning = true;
    this.error = "";
    cx.notify();
    cx.spawn(async (cx) => {
      try {
        const r = await scanAll(this.io());
        this.root = r.root;
        this.rows = r.rows;
        this.errors = r.errors;
        this.save();
      } catch (e) {
        this.error = String(e?.message ?? e);
      }
      this.scanning = false;
      cx.notify();
    });
  }

  // Replaces one repo's rows with a fresh listing and check.
  async refreshRepo(main) {
    const io = this.io();
    const fresh = [];
    for (const row of await listWorktrees(io, main)) fresh.push({ ...row, ...(await checkRow(io, row)) });
    this.rows = sortRows([...this.rows.filter((r) => r.main !== main), ...fresh]);
  }

  replace(row) {
    this.rows = sortRows(this.rows.map((r) => (r.path === row.path ? row : r)));
  }

  // Applies a removeRow result to the list; returns the error to show, or "".
  applyRemove(row, r) {
    if (r.ok || r.gone) this.rows = this.rows.filter((x) => x.path !== row.path);
    else if (r.row) this.replace(r.row);
    return r.ok ? "" : `${row.repo} ${row.branch ?? ""}: ${r.error}`;
  }

  remove(row, cx) {
    this.act(row.path, "Removing…", cx, async () => {
      this.error = this.applyRemove(row, await removeRow(this.io(), row));
    });
  }

  removeAll(cx) {
    const targets = this.rows.filter((r) => r.removable && !r.space);
    if (!targets.length || this.scanning) return;
    // The second click removes only what the first one offered: if the set changed in
    // between, this click asks again with the new count.
    const paths = pathsOf(targets);
    if (Date.now() - this.confirmAt > CONFIRM_MS || paths !== this.confirmPaths) {
      this.confirmAt = Date.now();
      this.confirmPaths = paths;
      cx.timer.after(CONFIRM_MS, (cx) => cx.notify());
      cx.notify();
      return;
    }
    this.confirmAt = 0;
    this.act("all", "Removing…", cx, async () => {
      const failed = [];
      for (const row of targets) {
        const error = this.applyRemove(row, await removeRow(this.io(), row));
        if (error) failed.push(error);
      }
      if (failed.length) this.error = failed.join("\n");
    });
  }

  prune(main, cx) {
    this.act(`repo:${main}`, "Pruning…", cx, async () => {
      const r = await pruneRepo(this.io(), main);
      if (!r.ok) throw new Error(r.error);
      await this.refreshRepo(main);
    });
  }

  fetch(main, cx) {
    this.act(`repo:${main}`, "Fetching…", cx, async () => {
      const r = await fetchRepo(this.io(), main);
      if (!r.ok) throw new Error(r.error);
      await this.refreshRepo(main);
    });
  }

  open(row) {
    if (row.space) run("space.select", { id: row.space });
    else run("space.new", { folder: row.path, machine: "" });
    this.close();
  }

  render() {
    const t = theme();
    const clean = this.rows.filter((r) => r.removable && !r.space);
    const confirming = Date.now() - this.confirmAt <= CONFIRM_MS && pathsOf(clean) === this.confirmPaths;
    const busyAll = Boolean(this.busy.all);
    const busyAny = Object.keys(this.busy).length > 0;

    const button = (id, label, onClick, { primary = false, disabled = false } = {}) =>
      div()
        .id(id)
        .h(24)
        .px(8)
        .flex()
        .flex_none()
        .items_center()
        .rounded(6)
        .text_size(12)
        .when(primary, (el) => el.bg(t.solid ?? t.accent).text_color(t.solid_foreground ?? "#ffffff"))
        .when(!primary, (el) => el.border(1).border_color(t.border).text_color(t.muted))
        .when(!disabled, (el) => el.cursor_pointer().hover((s) => s.opacity(0.88)).on_click((_e, cx) => onClick(cx)))
        .when(disabled, (el) => el.opacity(0.5))
        .child(label);

    const row = (r, i) => {
      const repoBusy = this.busy[`repo:${r.main}`];
      const busy = this.busy[r.path] ?? repoBusy;
      // Open only opens a space, so it stays usable during a scan; the rest change the list.
      const openDisabled = Boolean(busy) || busyAll;
      const disabled = openDisabled || this.scanning;
      const pruneCount = this.rows.filter((x) => x.main === r.main && x.prunable).length;
      const buttons = [];
      if (r.removable && !r.space) buttons.push(button(`ws-rm-${i}`, this.busy[r.path] ?? "Remove", (cx) => this.remove(r, cx), { primary: true, disabled }));
      if (!r.prunable) buttons.push(button(`ws-open-${i}`, "Open", () => this.open(r), { disabled: openDisabled }));
      if (needsFetch(r)) buttons.push(button(`ws-fetch-${i}`, repoBusy ?? "Fetch & recheck", (cx) => this.fetch(r.main, cx), { disabled }));
      if (r.prunable) buttons.push(button(`ws-prune-${i}`, repoBusy ?? `Prune ${pruneCount} in ${r.repo}`, (cx) => this.prune(r.main, cx), { disabled }));
      const word = status(r);
      return v_flex()
        .id(`ws-row-${i}`)
        .px(10)
        .py(6)
        .gap(2)
        .flex_none()
        .rounded(6)
        .hover((s) => s.bg(t.hover))
        .child(h_flex().gap(10).items_center()
          .child(div().w(8).flex_none().text_color(r.removable ? t.accent : t.dim).child(r.prunable ? "○" : "●"))
          .child(div().w(150).flex_none().truncate().text_color(t.foreground).child(r.repo))
          .child(div().flex_1().min_w(0).truncate().text_color(t.muted).child(r.branch ?? String(r.head ?? "").slice(0, 8)))
          .child(div().w(36).flex_none().text_size(11).text_color(t.dim).child(ago(r.at)))
          .child(div().w(120).flex_none().truncate().text_size(12).text_color(r.removable ? t.accent : t.dim).child(word))
          // Fixed width so the columns line up whatever buttons a row has.
          .child(h_flex().w(190).gap(6).flex_none().justify_end().children(buttons)))
        .when(!r.removable && !r.prunable && (r.reasons ?? []).length > 0, (el) => el.child(
          div().pl(18).selectable().text_size(11).text_color(t.dim).child((r.reasons ?? []).join(" · "))));
    };

    const group = (title, rows, offset) => rows.length === 0 ? [] : [
      div().px(10).pt(8).pb(2).text_size(11).font_semibold().text_color(t.dim).child(title),
      ...rows.map((r, i) => row(r, offset + i)),
    ];
    const closed = this.rows.filter((r) => !r.space);
    const open = this.rows.filter((r) => r.space);

    return v_flex()
      .id("worktree-sweep")
      .track_focus(this.handle)
      .size_full()
      .min_h(0)
      .p(14)
      .gap(8)
      .bg(t.popover)
      .text_size(13)
      .on_key_down((e) => { if (e.key === "escape") this.close(); })
      .child(h_flex().items_center().gap(8)
        .child(div().flex_1().text_size(15).font_semibold().text_color(t.foreground).child("Clean up worktrees"))
        .child(div().text_size(11).text_color(t.dim).child(`${this.root ?? ""} · as of last fetch`)))
      .child(h_flex().items_center().gap(8)
        .child(button("ws-all", busyAll ? this.busy.all : confirming ? `Remove ${clean.length} worktrees? Click again` : `Remove all clean (${clean.length})`,
          (cx) => this.removeAll(cx), { primary: true, disabled: clean.length === 0 || busyAll || this.scanning }))
        .child(div().flex_1())
        .child(button("ws-rescan", this.scanning ? "Scanning…" : "Rescan", (cx) => this.scan(cx), { disabled: this.scanning || busyAny })))
      .children(this.errors.map((e) => div().selectable().text_size(12).text_color(t.blocked).child(e)))
      .when(Boolean(this.error), (el) => el.child(div().selectable().text_size(12).text_color(t.blocked).child(this.error)))
      .child(
        div()
          .relative()
          .flex_1()
          .min_h(0)
          .child(
            v_flex()
              .id("ws-list")
              .size_full()
              .overflow_y_scroll()
              .children([...group("No space", closed, 0), ...group("Open as a space", open, closed.length)])
              .when(this.rows.length === 0, (el) => el.child(div().p(10).text_color(t.muted)
                .child(this.scanning ? "Scanning repos…" : "No linked worktrees."))),
          )
          .child(Scrollbar.vertical("ws-list").absolute().inset_0()),
      );
  }
}
