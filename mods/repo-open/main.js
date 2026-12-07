// repo-open: the menu behind steward-side's "+". Lists the repos both GitHub accounts can see,
// opens a cloned one as a space, clones the rest into the projects folder layout, and opens
// any folder. The flow lives in flow.js (tested in Node); this file is only the dialog.

import { View, div, svg } from "gpui-kit";
import { v_flex, h_flex, InputState, Input, Scrollbar } from "gpui-base";
import { exec, run, home, spaces, theme, props, closeOverlay, checking, shared, setShared, pickFolder, notify, window } from "herdr";
import { findRoot, scan, listRepos, openFolder, cloneRepo } from "./flow.js";
import { destination, sepOf } from "./rules.js";

const KEY = "repo-open";
const cache = () => {
  const s = shared(KEY);
  return s && typeof s === "object" && !Array.isArray(s) ? s : {};
};

const ago = (iso) => {
  const d = (Date.now() - Date.parse(iso)) / 86400000;
  return !isFinite(d) ? "" : d < 1 ? "today" : d < 30 ? `${Math.floor(d)}d` : d < 365 ? `${Math.floor(d / 30)}mo` : `${Math.floor(d / 365)}y`;
};

export default class RepoOpen extends View {
  init(_props, cx) {
    const c = cache();
    this.root = typeof c.root === "string" ? c.root : null;
    this.clones = c.clones && typeof c.clones === "object" ? c.clones : {};
    this.groups = Array.isArray(c.groups) ? c.groups : [];
    this.repos = null;        // null while gh is loading
    this.errors = [];         // per-account gh failures and scan failures
    this.error = "";          // the last action's failure
    this.filter = "";
    this.at = 0;
    this.picked = null;       // a repo that isn't cloned, waiting for Clone
    this.group = null;
    this.busy = false;
    this.user = null;
    this.handle = cx.focus_handle();
    this.input = InputState.new({ placeholder: "Search repos…" });
    this.input.on("change", (_e, cx) => {
      this.filter = this.input.value();
      this.at = 0;
      cx.notify();
    });
    this.input.on("submit", (_e, cx) => this.choose(this.shown()[this.at], cx));
    this.handle.focus();
    cx.timer.after(100, () => this.input.focus());
    // `herdr-app check` runs init for real: don't call pwsh or GitHub there.
    if (checking()) return;
    cx.spawn(async (cx) => {
      const io = this.io();
      const [root, user] = await Promise.all([findRoot(io), this.whoami()]);
      this.root = root;
      this.user = user;
      cx.notify();
      const [s, l] = await Promise.all([scan(this.io(), root), listRepos(this.io())]);
      if (s.ok) {
        this.clones = s.clones;
        this.groups = s.groups;
        setShared(KEY, { root, clones: s.clones, groups: s.groups });
      }
      this.repos = l.repos;
      this.errors = [...(s.ok ? [] : [`Folder scan: ${s.error}`]), ...l.errors];
      cx.notify();
    });
  }

  io() {
    return { exec, run, home: home(), user: this.user ?? "", platform: window()?.platform, spaces: spaces() };
  }

  // Only Windows needs it: cloneRepo hands the clone to this user with icacls.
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

  // Cloned repos first, then the rest; each newest push first (the order listRepos gives).
  shown() {
    const f = this.filter.trim().toLowerCase();
    const all = (this.repos ?? []).filter((r) => !f || r.slug.includes(f));
    return [...all.filter((r) => this.clones[r.slug]), ...all.filter((r) => !this.clones[r.slug])];
  }

  choose(repo, cx) {
    if (!repo || this.busy) return;
    this.error = "";
    const path = this.clones[repo.slug];
    if (path) {
      openFolder(this.io(), path);
      return this.close();
    }
    if (this.picked?.slug !== repo.slug) this.group = null;
    this.picked = repo;
    cx.notify();
  }

  clone(cx) {
    const repo = this.picked;
    if (!repo || this.busy || !this.root) return;
    this.busy = true;
    this.error = "";
    cx.notify();
    cx.spawn(async (cx) => {
      try {
        const r = await cloneRepo(this.io(), this.root, repo, this.group);
        if (r.ok) {
          setShared(KEY, { ...cache(), clones: { ...this.clones, [repo.slug]: r.path } });
          if (r.warning) notify({ title: `Cloned ${repo.slug}`, body: r.warning, level: "warning" });
          return this.close();
        }
        this.error = r.error;
      } catch (e) {
        this.error = String(e?.message ?? e);
      }
      this.busy = false;
      cx.notify();
    });
  }

  openOther(cx) {
    cx.spawn(async (cx) => {
      try {
        const path = await pickFolder();
        if (!path) return;
        openFolder(this.io(), path);
        this.close();
      } catch (e) {
        this.error = String(e?.message ?? e);
        cx.notify();
      }
    });
  }

  // Where a cloned repo sits, relative to the projects root.
  where(path) {
    const root = String(this.root ?? "").replace(/[\\/]+$/, "");
    const s = sepOf(root);
    const p = String(path);
    const rel = root && p.toLowerCase().startsWith(`${root.toLowerCase()}${s}`) ? p.slice(root.length + 1) : p;
    return rel.split(s).slice(0, -1).join(s) || rel;
  }

  render() {
    const t = theme();
    const rows = this.shown();
    this.at = Math.max(0, Math.min(this.at, rows.length - 1));
    const picked = this.picked;
    const dest = picked && this.root ? destination(this.root, picked.owner, picked.name, this.group) : null;

    const row = (r, i) => {
      const path = this.clones[r.slug];
      return h_flex()
        .id(`ro-${i}`)
        .px(10)
        .h(30)
        .flex_none()
        .gap(8)
        .items_center()
        .rounded(6)
        .cursor_pointer()
        .when(i === this.at || picked?.slug === r.slug, (el) => el.bg(t.hover))
        .hover((s) => s.bg(t.hover))
        .on_click((_e, cx) => this.choose(r, cx))
        .child(div().w(10).flex_none().text_color(path ? t.accent : t.dim).child(path ? "●" : "○"))
        .child(div().flex_1().min_w(0).truncate().text_color(path ? t.foreground : t.muted).child(`${r.owner}/${r.name}`))
        .child(div().flex_none().text_size(11).text_color(t.dim).child(path ? this.where(path) : ago(r.pushedAt)));
    };

    const chip = (g) =>
      div()
        .id(`ro-g-${g}`)
        .h(24)
        .px(8)
        .flex()
        .items_center()
        .rounded(6)
        .border(1)
        .cursor_pointer()
        .text_size(12)
        .border_color(this.group === g ? t.accent : t.border)
        .text_color(this.group === g ? t.foreground : t.muted)
        .hover((s) => s.text_color(t.foreground))
        .on_click((_e, cx) => { this.group = g; this.error = ""; cx.notify(); })
        .child(g);

    const footRow = (id, icon, label, action) =>
      h_flex()
        .id(id)
        .h(30)
        .px(10)
        .gap(8)
        .flex_none()
        .items_center()
        .rounded(6)
        .cursor_pointer()
        .text_color(t.muted)
        .hover((s) => s.bg(t.hover).text_color(t.foreground))
        .on_click(action)
        .child(svg(icon).size(12))
        .child(label);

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
        if (!rows.length) return;
        if (k === "down") this.at = (this.at + 1) % rows.length;
        else if (k === "up") this.at = (this.at + rows.length - 1) % rows.length;
        else return;
        cx.stop_propagation();
        cx.notify();
      })
      .child(h_flex().items_center().gap(8)
        .child(div().flex_1().text_size(15).font_semibold().text_color(t.foreground).child("Open a space"))
        .child(div().text_size(11).text_color(t.dim).child(this.root ?? "")))
      .children(this.errors.map((e) => div().selectable().text_size(12).text_color(t.blocked).child(e)))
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
              .children(rows.map(row))
              .when(this.repos === null, (el) => el.child(div().p(10).text_color(t.muted).child("Loading repos…")))
              .when(this.repos !== null && rows.length === 0, (el) => el.child(div().p(10).text_color(t.dim).child("No repos match."))),
          )
          .child(Scrollbar.vertical("ro-list").absolute().inset_0()),
      )
      .when(Boolean(picked && dest?.needsGroup), (el) => el.child(
        h_flex().gap(6).flex_wrap().items_center()
          .child(div().text_size(12).text_color(t.muted).child("Group"))
          .children(this.groups.map(chip))
          .when(this.groups.length === 0, (el) => el.child(div().text_size(12).text_color(t.blocked).child(`No groups in ${[this.root, "IM"].join(sepOf(this.root ?? ""))}`))),
      ))
      .when(Boolean(picked && dest?.path), (el) => el.child(
        h_flex().gap(8).items_center().p(6).rounded(6).border(1).border_color(t.border)
          .child(div().flex_1().min_w(0).text_size(12).text_color(t.muted)
            .child(this.busy ? `Cloning ${picked.owner}/${picked.name}…` : `Clone ${picked.owner}/${picked.name} to ${dest.path}`))
          .child(div().id("ro-clone").h(26).px(10).flex().items_center().rounded(6).flex_none().text_size(12).font_medium()
            .bg(t.solid ?? t.accent).text_color(t.solid_foreground ?? "#ffffff")
            .when(!this.busy, (el) => el.cursor_pointer().hover((s) => s.opacity(0.88)).on_click((_e, cx) => this.clone(cx)))
            .when(this.busy, (el) => el.opacity(0.6))
            .child(this.busy ? "Cloning…" : "Clone")),
      ))
      .when(Boolean(this.error), (el) => el.child(div().selectable().text_size(12).text_color(t.blocked).child(this.error)))
      .child(div().h(1).flex_none().bg(t.border))
      .child(footRow("ro-folder", "mods/workspace-chrome/folder.svg", "Open a folder…", (_e, cx) => this.openOther(cx)))
      .child(footRow("ro-empty", "mods/workspace-chrome/plus.svg", "New empty space", () => { run("space.new"); this.close(); }));
  }
}
