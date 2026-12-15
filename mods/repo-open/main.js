// repo-open: the menu behind steward-side's "+". One tree of the repos on every machine plus the
// GitHub list: a button per machine opens the repo there, "Clone here" clones one of ours, and
// "Ask Claude" takes what needs judgement. The flow lives in flow.js, tree.js and messages.js
// (tested in Node); this file is only the dialog.

import { View, div, svg } from "gpui-kit";
import { v_flex, h_flex, InputState, Input, Scrollbar, ScrollHandle } from "gpui-base";
import { appHome, exec, hc, run, home, spaces, panes, theme, props, closeOverlay, checking, shared, setShared, pickFolder, notify, window } from "herdr";
import { scanMachine, findRoot, listRepos, openFolder, openAt, cloneRepo, askClaude } from "./flow.js";
import { buildTree, filterTree, restore } from "./tree.js";
import { destination, sepOf } from "./rules.js";

const KEY = "repo-open";
const HERE = "This computer";
// { machines: { [name, "" for this computer]: { root, repos, groups } } }; anything else is an old cache.
const cache = () => {
  const c = shared(KEY)?.machines;
  return c && typeof c === "object" && !Array.isArray(c) ? c : {};
};

const ago = (iso) => {
  const d = (Date.now() - Date.parse(iso)) / 86400000;
  return !isFinite(d) ? "" : d < 1 ? "today" : d < 30 ? `${Math.floor(d)}d` : d < 365 ? `${Math.floor(d / 30)}mo` : `${Math.floor(d / 365)}y`;
};

export default class RepoOpen extends View {
  init(_props, cx) {
    const c = cache();
    // This computer first. up: it can be opened now. error: its last scan failed.
    this.machines = [this.machine(null, true, c)];
    this.repos = null;        // the GitHub list, null while gh is loading
    this.errors = [];         // per-account gh failures
    this.error = "";          // the last action's failure
    this.filter = "";
    this.at = 0;              // the highlighted row among targets()
    this.col = null;          // its highlighted button, null: the one Enter means by default
    this.moved = false;       // the highlight was put there by hand, so it stays on its row
    this.picked = null;       // a repo waiting for Clone
    this.group = null;
    this.busy = false;
    this.user = "";
    this.retree();
    this.handle = cx.focus_handle();
    this.scroll = ScrollHandle.new();
    this.input = InputState.new({ placeholder: "Search, paste a git URL, or describe a new project…" });
    this.input.on("change", (_e, cx) => {
      this.filter = this.input.value();
      this.at = 0;
      this.col = null;
      this.moved = false;
      this.retree();
      cx.notify();
    });
    this.input.on("submit", (_e, cx) => this.enter(cx));
    this.handle.focus();
    cx.timer.after(100, () => this.input.focus());
    // `herdr-app check` runs init for real: don't call pwsh or GitHub there.
    if (checking()) return;
    cx.spawn(async (cx) => {
      this.user = await this.whoami();
    });
    cx.spawn(async (cx) => {
      const l = await listRepos(this.io());
      this.update(() => { this.repos = l.repos; this.errors = l.errors; }, cx);
    });
    cx.spawn((cx) => this.load(this.machines[0], cx));
    cx.spawn(async (cx) => {
      const c = cache();
      const others = (await this.others()).map(({ name, up }) => this.machine(name, up, c));
      this.update(() => { this.machines = [this.machines[0], ...others]; }, cx);
      for (const m of others) if (m.up) cx.spawn((cx) => this.load(m, cx));
    });
  }

  machine(name, up, c) {
    const had = c[name ?? ""];
    return { name, up, root: had?.root ?? null, repos: Array.isArray(had?.repos) ? had.repos : [], groups: had?.groups ?? [], error: "" };
  }

  async others() {
    try {
      const r = await hc(["machine", "ls", "--json"]);
      return (JSON.parse(r.stdout).machines ?? []).filter((m) => !m.temporary)
        .map((m) => ({ name: m.name, up: m.state === "connected" })).sort((a, b) => (a.name < b.name ? -1 : 1));
    } catch {
      return [];
    }
  }

  // One machine's scan. A failed one keeps what the last scan found.
  async load(m, cx) {
    let r;
    try { r = await scanMachine(this.io(), m.name); } catch (e) { r = { ok: false, error: String(e?.message ?? e) }; }
    this.update(() => {
      if (r.ok) {
        Object.assign(m, { root: r.root, repos: r.repos, groups: r.groups, error: "" });
        this.store(m);
      } else m.error = `${m.name ?? HERE}: ${r.error}`;
    }, cx);
  }

  // Something loaded: rows may arrive above the highlight, which stays on its row and button.
  update(change, cx) {
    const row = this.moved ? this.targets()[this.at] : null;
    const held = row && { key: row.key, label: row.buttons[this.col]?.label };
    change();
    this.retree();
    Object.assign(this, held ? restore(this.targets(), held) : { at: 0, col: null });
    cx.notify();
  }

  store(m) {
    setShared(KEY, { machines: { ...cache(), [m.name ?? ""]: { root: m.root, repos: m.repos, groups: m.groups } } });
  }

  retree() {
    this.tree = filterTree(buildTree(this.machines, this.repos), this.filter);
  }

  io() {
    const ps = panes();
    return {
      exec, run, home: home(), appHome: appHome(), user: this.user, platform: window()?.platform,
      spaces: spaces().map((s) => {
        const tabs = new Set((s.tabs ?? []).map((tab) => tab.id));
        return { id: s.id, machine: s.machine ?? null, cwd: ps.find((p) => tabs.has(p.tab) && p.cwd)?.cwd || s.folder };
      }),
    };
  }

  // Only Windows needs it: a clone is handed to this user with icacls.
  async whoami() {
    if (window()?.platform !== "windows") return "";
    try {
      const r = await exec("pwsh", ["-NoProfile", "-Command", "[Environment]::UserName"]);
      return r.code === 0 ? r.stdout.trim() : "";
    } catch {
      return "";
    }
  }

  close() {
    closeOverlay(props().overlay);
  }

  // Something that ends the menu: once, however often it is pressed.
  finish(action, cx) {
    if (this.busy) return;
    this.busy = true;
    this.error = "";
    try {
      action();
      this.close();
    } catch (e) {
      this.busy = false;
      this.error = String(e?.message ?? e);
      cx.notify();
    }
  }

  ask(text, entry, cx) {
    if (this.busy) return;
    cx.spawn(async (cx) => {
      const root = this.machines[0].root ?? await findRoot(this.io());
      if (!this.user) this.user = await this.whoami();
      this.finish(() => askClaude(this.io(), root, text, entry), cx);
    });
  }

  // The rows the arrows walk through, each with its buttons.
  targets() {
    const entry = (e) => ({
      key: `${e.rel}|${e.slug}`,
      entry: e,
      buttons: [
        ...e.at.map((a) => ({ label: a.machine ?? HERE, off: !a.up, machine: a.machine, act: (cx) => this.finish(() => openAt(this.io(), { ...a, rel: e.rel }), cx) })),
        ...(e.clone === "here" ? [{ label: "Clone here", act: (cx) => this.pick(e, cx) }] : []),
        ...(e.clone === "ask" ? [{ label: "Ask Claude", act: (cx) => this.ask("", e, cx) }] : []),
      ],
    });
    return [
      ...this.tree.folders.flatMap((f) => f.repos.map(entry)),
      ...this.tree.missing.map(entry),
      { key: "ask", buttons: [{ label: "Ask Claude…", act: (cx) => this.ask(this.filter, null, cx) }] },
      { key: "folder", buttons: [{ label: "Open a folder…", act: (cx) => this.openOther(cx) }] },
      { key: "empty", buttons: this.machines.map((m) => ({ label: m.name ?? HERE, off: !m.up, machine: m.name,
        act: (cx) => this.finish(() => run("space.new", { machine: m.name ?? "" }), cx) })) },
    ];
  }

  // This computer, else cloning or asking, else the first machine that is up.
  defaultButton(row) {
    const i = [(b) => b.machine === null, (b) => !("machine" in b), (b) => !b.off].map((ok) => row.buttons.findIndex(ok)).find((n) => n >= 0);
    return i ?? 0;
  }

  enter(cx) {
    const row = this.targets()[this.at];
    if (!row || this.busy) return;
    // Enter again on a repo waiting for Clone is the Clone button.
    if (this.picked && this.picked.slug === row.entry?.slug && this.destination()?.path) return this.clone(cx);
    const button = row.buttons[this.col ?? this.defaultButton(row)];
    if (button && !button.off) button.act(cx);
  }

  move(by, cx) {
    const rows = this.targets();
    this.at = (this.at + by + rows.length) % rows.length;
    this.col = null;
    this.moved = true;
    const shown = this.childOf(this.at);
    if (shown >= 0) this.scroll.scroll_to_item(shown);
    cx.notify();
  }

  // A row's place among the list's children, where each folder has a heading; -1 below the list.
  childOf(at) {
    let row = 0, child = 0;
    for (const n of [...this.tree.folders.map((f) => f.repos.length), this.tree.missing.length]) {
      if (at < row + n) return child + 1 + at - row;
      row += n;
      child += n ? n + 1 : 0;
    }
    return -1;
  }

  pick(entry, cx) {
    if (this.busy) return;
    if (this.picked?.slug !== entry.slug) this.group = null;
    this.picked = entry;
    this.error = "";
    cx.notify();
  }

  destination() {
    const root = this.machines[0].root;
    const e = this.picked;
    return e && root ? destination(root, e.repo.owner, e.repo.name, this.group, e.rel ?? undefined) : null;
  }

  clone(cx) {
    const e = this.picked;
    const here = this.machines[0];
    if (!e || this.busy || !here.root) return;
    this.busy = true;
    this.error = "";
    cx.notify();
    cx.spawn(async (cx) => {
      try {
        if (!this.user) this.user = await this.whoami();
        const r = await cloneRepo(this.io(), here.root, e.repo, this.group, e.rel ?? undefined);
        if (r.ok) {
          const rel = r.path.slice(here.root.length + 1).replace(/\\/g, "/");
          here.repos = [...here.repos, { rel, path: r.path, url: "", slug: e.slug }];
          this.store(here);
          if (r.warning) notify({ title: `Cloned ${e.slug}`, body: r.warning, level: "warning" });
          return this.close();
        }
        this.error = r.error;
      } catch (err) {
        this.error = String(err?.message ?? err);
      }
      this.busy = false;
      cx.notify();
    });
  }

  openOther(cx) {
    if (this.busy) return;
    cx.spawn(async (cx) => {
      try {
        const path = await pickFolder();
        if (path) this.finish(() => openFolder(this.io(), path), cx);
      } catch (e) {
        this.error = String(e?.message ?? e);
        cx.notify();
      }
    });
  }

  render() {
    const t = theme();
    const rows = this.targets();
    this.at = Math.max(0, Math.min(this.at, rows.length - 1));
    const { picked } = this;
    const dest = this.destination();
    const here = this.machines[0];

    const chip = (id, label, on, off, action) =>
      div()
        .id(id)
        .h(22)
        .px(7)
        .flex()
        .flex_none()
        .items_center()
        .rounded(6)
        .border(1)
        .text_size(11.5)
        .border_color(on ? t.accent : t.border)
        .text_color(on ? t.foreground : t.muted)
        .when(off, (el) => el.opacity(0.4).tooltip("Not connected"))
        .when(!off, (el) => el.cursor_pointer().hover((s) => s.text_color(t.foreground).border_color(t.accent)))
        .on_click((_e, cx) => { cx.stop_propagation(); if (!off) action(cx); })
        .child(label);

    const buttons = (row, i) => {
      const on = i === this.at ? this.col ?? this.defaultButton(row) : -1;
      return row.buttons.map((b, n) => chip(`ro-${i}-${n}`, b.label, n === on, b.off, b.act));
    };

    const line = (row, i, ...content) =>
      h_flex()
        .id(`ro-${i}`)
        .px(10)
        .py(3)
        .min_h(30)
        .flex_none()
        .gap(8)
        .items_center()
        .rounded(6)
        .cursor_pointer()
        .when(i === this.at || (picked && picked.slug === row.entry?.slug), (el) => el.bg(t.hover))
        .hover((s) => s.bg(t.hover))
        .on_click((_e, cx) => { this.at = i; this.col = null; this.moved = true; const b = row.buttons[this.defaultButton(row)]; if (b && !b.off) b.act(cx); cx.notify(); })
        .children(content);

    const repoLine = (row, i) => line(row, i,
      div().flex_1().min_w(110).truncate().text_color(row.entry.at.length ? t.foreground : t.muted)
        .child(row.entry.rel ? row.entry.name : `${row.entry.repo.owner}/${row.entry.name}`),
      ...(row.entry.rel ? [] : [div().flex_none().text_size(11).text_color(t.dim).child(ago(row.entry.repo.pushedAt))]),
      h_flex().gap(5).flex_wrap().justify_end().children(buttons(row, i)));

    const footLine = (row, i, icon, label) => line(row, i,
      svg(icon).size(12).flex_none().text_color(t.muted),
      div().flex_1().min_w(0).truncate().text_color(t.muted).child(label),
      ...(row.buttons.length > 1 ? [h_flex().gap(5).flex_wrap().justify_end().children(buttons(row, i))] : []));

    const heading = (name) => h_flex().h(26).px(10).flex_none().items_center().text_size(11).text_color(t.dim).child(name);

    let n = 0;
    const list = [
      ...this.tree.folders.flatMap((f) => [heading(f.folder), ...f.repos.map(() => repoLine(rows[n], n++))]),
      ...(this.tree.missing.length ? [heading("Not cloned yet"), ...this.tree.missing.map(() => repoLine(rows[n], n++))] : []),
    ];
    const typed = this.filter.trim();
    const errors = [...this.errors, ...this.machines.map((m) => m.error).filter(Boolean)];

    return v_flex()
      .id("repo-open")
      .track_focus(this.handle)
      .size_full()
      .min_h(0)
      .p(14)
      .gap(8)
      .bg(t.popover)
      .text_size(13)
      .on_key_down((e, cx) => {
        const k = e.key;
        if (k === "escape") return this.close();
        if (k === "down" || k === "up") this.move(k === "down" ? 1 : -1, cx);
        else if (k === "tab") {
          const row = rows[this.at];
          const count = row.buttons.length;
          this.col = ((this.col ?? this.defaultButton(row)) + (e.modifiers.shift ? count - 1 : 1)) % count;
          this.moved = true;
          cx.notify();
        } else return;
        cx.stop_propagation();
      })
      .child(h_flex().items_center().gap(8)
        .child(div().flex_1().text_size(15).font_semibold().text_color(t.foreground).child("Open a space"))
        .child(div().text_size(11).text_color(t.dim).child(here.root ?? "")))
      .children(errors.map((e) => div().selectable().text_size(12).text_color(t.blocked).child(e)))
      .child(Input.new(this.input).h(30).px(10).items_center().rounded(6).border(1).border_color(t.accent).bg(t.background).text_color(t.foreground))
      .child(
        div()
          .relative()
          .flex_1()
          .min_h(0)
          .child(
            v_flex()
              .id("ro-list")
              .size_full()
              .overflow_y_scroll()
              .track_scroll(this.scroll)
              .children(list)
              .when(list.length === 0, (el) => el.child(div().p(10).text_color(t.dim).child(typed ? "No repos match." : "Loading repos…"))),
          )
          .child(Scrollbar.vertical("ro-list").absolute().inset_0()),
      )
      .when(Boolean(picked && dest?.needsGroup), (el) => el.child(
        h_flex().gap(6).flex_wrap().items_center()
          .child(div().text_size(12).text_color(t.muted).child("Group"))
          .children(here.groups.map((g) => chip(`ro-g-${g}`, g, this.group === g, false, (cx) => { this.group = g; this.error = ""; cx.notify(); })))
          .when(here.groups.length === 0, (el) => el.child(div().text_size(12).text_color(t.blocked).child(`No groups in ${[here.root, "IM"].join(sepOf(here.root ?? ""))}`))),
      ))
      .when(Boolean(picked && dest?.path), (el) => el.child(
        h_flex().gap(8).items_center().p(6).rounded(6).border(1).border_color(t.border)
          .child(div().flex_1().min_w(0).text_size(12).text_color(t.muted)
            .child(this.busy ? `Cloning ${picked.repo.owner}/${picked.repo.name}…` : `Clone ${picked.repo.owner}/${picked.repo.name} to ${dest.path}`))
          .child(div().id("ro-clone").h(26).px(10).flex().items_center().rounded(6).flex_none().text_size(12).font_medium()
            .bg(t.solid ?? t.accent).text_color(t.solid_foreground ?? "#ffffff")
            .when(!this.busy, (el) => el.cursor_pointer().hover((s) => s.opacity(0.88)).on_click((_e, cx) => this.clone(cx)))
            .when(this.busy, (el) => el.opacity(0.6))
            .child(this.busy ? "Cloning…" : "Clone")),
      ))
      .when(Boolean(this.error), (el) => el.child(div().selectable().text_size(12).text_color(t.blocked).child(this.error)))
      .child(div().h(1).flex_none().bg(t.border))
      .child(footLine(rows.at(-3), rows.length - 3, "mods/workspace-chrome/square-pen.svg", typed ? `Ask Claude… “${typed}”` : "Ask Claude… to clone or start something"))
      .child(footLine(rows.at(-2), rows.length - 2, "mods/workspace-chrome/folder.svg", "Open a folder…"))
      .child(footLine(rows.at(-1), rows.length - 1, "mods/workspace-chrome/plus.svg", "New empty space"));
  }
}
