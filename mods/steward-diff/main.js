// steward-diff: one file's uncommitted changes, side by side, in a center tab. Opened by
// steward-changes' right-click menu with tab.new { mod: "steward-diff", props: { root, path, on } }.
// Same diff as the changes panel (working tree against HEAD; an untracked file is all added),
// long lines wrap instead of scrolling sideways. Re-reads every few seconds.

import { View, div, list } from "gpui-kit";
import { v_flex, h_flex, Scrollbar } from "gpui-base";
import { props, exec, readTextFile, theme, settings, window } from "herdr";
import { sideBySide, hunkLines, addedLines, limitLines, counts } from "./diff.js";

const REFRESH_MS = 5000;
// Reads write nothing under .git (no index refresh or lock, no fsmonitor cookie), as in changes.
const READ = ["--no-optional-locks", "-c", "core.fsmonitor=false", "-c", "diff.autoRefreshIndex=false"];

export default class StewardDiff extends View {
  init(_props, cx) {
    const p = props() ?? {};
    this.root = p.root ?? null;
    this.path = p.path ?? null;
    this.on = p.on ?? null;
    this.raw = null;       // the diff lines last shown, to skip a re-layout when nothing changed
    this.rows = [];
    this.stat = { add: 0, del: 0 };
    this.gutterChars = 4;
    this.cut = false;
    this.message = null;   // why there is no diff to show
    this.loaded = false;
    if (!this.root || !this.path) { this.message = "No file given"; this.loaded = true; return; }
    this.load(cx);
    cx.timer.every(REFRESH_MS, (cx) => { if (window()?.active !== false) this.load(cx); });
  }

  // The lines to show, or { message } when there is nothing to show.
  async read() {
    const { root, path, on } = this;
    const git = (args) => exec("git", [...READ, ...args], { cwd: root, on });
    const status = await git(["status", "--porcelain=v1", "-z", "--no-renames", "--untracked-files=all", "--", path]);
    if (status.code !== 0) throw new Error(status.stderr.trim() || "git status failed");
    const entry = status.stdout.split("\0").find(Boolean);
    if (!entry) return { message: "No changes" };
    const xy = entry.slice(0, 2);
    const hasHead = (await git(["rev-parse", "--verify", "HEAD"])).code === 0;
    if (xy === "??" || (!hasHead && xy.includes("A"))) {
      const text = await readTextFile(`${root}/${path}`, { on }).catch(() => null);
      if (text === null) return { message: "Cannot preview this file (binary, too large, or unreadable)" };
      if (text.includes("\0")) return { message: "Binary file · no text diff" };
      return { lines: addedLines(text) };
    }
    const r = await git(["diff", ...(hasHead ? ["HEAD"] : []), "--no-ext-diff", "--no-textconv", "--no-color", "--", path]);
    if (r.code !== 0) throw new Error(r.stderr.trim() || "git diff failed");
    const lines = hunkLines(r.stdout);
    return lines ? { lines } : { message: "No text diff (binary file?)" };
  }

  load(cx) {
    if (this.loading) return;
    this.loading = true;
    cx.spawn(async (cx) => {
      try {
        const r = await this.read();
        if (r.message) { this.message = r.message; this.show([]); }
        else { this.message = null; this.show(r.lines); }
      } catch (e) {
        this.message = `Cannot read this diff: ${String(e?.message ?? e)}`;
        this.show([]);
      }
      this.loaded = true;
      this.loading = false;
      cx.notify();
    });
  }

  show(lines) {
    const { lines: limited, cut } = limitLines(lines);
    const raw = limited.join("\n");
    if (raw === this.raw) return;
    this.raw = raw;
    this.cut = cut;
    this.rows = sideBySide(limited);
    this.stat = counts(limited);
    let top = 0;
    for (const row of this.rows) top = Math.max(top, row.left?.number ?? 0, row.right?.number ?? 0);
    this.gutterChars = Math.max(3, String(top).length);
  }

  // One side of a row. The side's background fills the row's height, which the taller side sets.
  // The changes panel's 9% tint was too faint to read at a glance in a full-width tab, so
  // changed lines get 22% and their line numbers 40%.
  half(side, t, gutter) {
    const hue = side?.change === "-" ? t.ansi1 : side?.change === "+" ? t.ansi2 : null;
    const bg = !side ? t.raised : hue ? hue + "38" : null;
    return div().flex().flex_1().min_w(0).when(Boolean(bg), (e) => e.bg(bg))
      .child(div().w(gutter).flex_none().pr(8).text_right().text_color(hue ? t.foreground : t.dim).when(Boolean(hue), (e) => e.bg(hue + "66"))
        .child(side ? String(side.number) : ""))
      .child(div().flex_1().min_w(0).pr(10).child(side ? side.text : ""));
  }

  row(row, t, gutter) {
    if (row.kind === "hunk") {
      return div().w_full().px(12).py(2).bg(t.raised).text_color(t.dim).truncate().child(row.text);
    }
    return div().flex().items_stretch().w_full()
      .child(this.half(row.left, t, gutter))
      .child(div().w(1).flex_none().bg(t.border))
      .child(this.half(row.right, t, gutter));
  }

  render() {
    const t = theme(), s = settings(), size = s.font_size;
    const gutter = Math.ceil(this.gutterChars * size * 0.64) + 16;
    const body = this.message !== null || !this.loaded
      ? div().p(16).text_color(t.dim).selectable().child(this.message ?? "Loading…")
      : v_flex().flex_1().min_h(0).relative().font_family(s.font_family ?? "JetBrains Mono").text_size(size)
        .child(list("steward-diff-rows", this.rows.length, (i) => String(i), (i) => this.row(this.rows[i], t, gutter)).size_full())
        .child(Scrollbar.vertical("steward-diff-rows").absolute().inset_0());
    return v_flex().id("steward-diff").size_full().min_h(0).overflow_hidden().bg(t.background).text_color(t.foreground).text_size(13)
      .child(h_flex().h(32).flex_none().px(14).gap(8).items_center().border_b(1).border_color(t.border)
        .child(div().flex_1().min_w(0).truncate().text_size(12).text_color(t.dim).child(this.path ?? ""))
        .when(this.stat.add > 0, (e) => e.child(div().text_size(11).text_color(t.ansi2).child(`+${this.stat.add}`)))
        .when(this.stat.del > 0, (e) => e.child(div().text_size(11).text_color(t.ansi1).child(`−${this.stat.del}`))))
      .when(this.cut, (e) => e.child(div().px(14).py(4).flex_none().text_size(11).text_color(t.dim).child("Showing the first 1,500 diff lines")))
      .child(body);
  }
}
