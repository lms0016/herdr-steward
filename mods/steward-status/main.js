// Status line at the bottom of steward-main: which window this is (ADMIN),
// the focused terminal's git state, and how many agents are in each state.
// Clicking a pushed GitHub branch opens its page.
import { View, div, svg } from "gpui-kit";
import { h_flex } from "gpui-base";
import { agents, appHome, checking, exec, focused, layout, notify, spaces, theme, window } from "herdr";
import {
  agentCounts, githubBranchUrl, homeLabel, isLinkedWorktree, parseGitStatus, sheetLeftOffset, upstreamRemote,
} from "./format.js";

const POLL_MS = 5000;

// How to hand a URL to the person's browser. On Windows, explorer.exe passes it
// to the already-running desktop shell, so the browser does not inherit the
// Admin window's elevation.
const OPENERS = { windows: "explorer.exe", macos: "open", linux: "xdg-open" };

export default class StewardStatus extends View {
  init(_props, cx) {
    this.label = homeLabel(appHome());
    this.git = null;    // parsed git status of this.cwd, null when not a repo
    this.cwd = null;    // the cwd this.git belongs to
    this.busy = false;
    if (checking()) return;
    cx.timer.every(POLL_MS, (cx) => {
      if (window()?.visible) this.refresh(cx);
    });
  }

  where() {
    const f = focused();
    if (!f?.cwd) return null;
    const space = spaces().find((s) => s.id === f.space);
    return { cwd: f.cwd, on: space?.machine ?? null };
  }

  refresh(cx) {
    const at = this.where();
    if (!at || this.busy) return;
    this.busy = true;
    cx.spawn(async (cx) => {
      try {
        const opts = { cwd: at.cwd, on: at.on, timeout: 10000 };
        const r = await exec("git", ["status", "--porcelain=v2", "--branch"], opts);
        this.git = r.code === 0 ? parseGitStatus(r.stdout) : null;
        if (this.git) {
          const d = await exec("git", ["rev-parse", "--path-format=absolute", "--git-dir", "--git-common-dir"], opts);
          this.git.worktree = d.code === 0 && isLinkedWorktree(d.stdout);
          const remote = upstreamRemote(this.git.upstream);
          if (remote) {
            const u = await exec("git", ["remote", "get-url", remote], opts);
            this.git.url = u.code === 0 ? githubBranchUrl(u.stdout, this.git.upstream) : null;
          }
        }
      } catch {
        this.git = null;
      } finally {
        this.cwd = at.cwd;
        this.busy = false;
      }
      cx.notify();
    });
  }

  openUrl(url, cx) {
    const opener = OPENERS[window()?.platform];
    if (!opener) return;
    cx.spawn(async () => {
      try {
        // explorer.exe exits 1 even when it opened the page, so only a failure to start counts.
        await exec(opener, [url]);
      } catch (e) {
        notify({ title: "Could not open the branch page", body: String(e?.message ?? e), level: "error" });
      }
    });
  }

  render(cx) {
    const t = theme();
    const at = this.where();
    // Focus moved to another terminal or folder: read git right away, not at the next tick.
    if ((at?.cwd ?? null) !== this.cwd && !checking()) {
      if (!at) { this.cwd = null; this.git = null; } else this.refresh(cx);
    }

    const icon = (name, color) => svg(`mods/workspace-chrome/${name}.svg`).size(13).text_color(color);
    const item = (...kids) => h_flex().gap(5).items_center().children(kids);
    const g = this.git;
    const n = agentCounts(agents());
    const dot = (color, count, word) =>
      item(div().size(7).rounded(4).bg(color), div().child(`${count} ${word}`));

    // Insets line the text up with the pane header inside the sheet card above.
    // The card stops 8px short of this block's right edge; on the left it is
    // flush, or pushed in by the margin shown while the sidebar is hidden.
    return h_flex().size_full().pl(15 + sheetLeftOffset(layout())).pr(23).gap(14).items_center()
      .bg(t.chrome).border_t(1).border_color(t.border)
      .text_size(11.8).text_color(t.muted)
      .when(Boolean(this.label), (el) => el.child(
        div().px(6).rounded(3).bg(t.blocked).text_color(t.background).font_semibold().child(this.label)))
      .when(Boolean(g), (el) => el
        .child(item(icon("git-branch", t.muted),
          h_flex().id("branch").items_center().px(3).rounded(3)
            .when(g.worktree, (el) => el.child(div().text_color(t.accent).child("[worktree]")))
            .child(div().text_color(t.foreground).child(g.branch))
            .when(Boolean(g.url), (el) => el.cursor_pointer().hover((s) => s.bg(t.hover))
              .on_click((_e, cx) => this.openUrl(g.url, cx)))))
        .when(g.ahead > 0 || g.behind > 0, (el) => el.child(div().child(`↑${g.ahead} ↓${g.behind}`)))
        .when(!g.upstream, (el) => el.child(div().text_color(t.dim).child("no upstream")))
        .child(g.changes > 0
          ? item(icon("square-pen", t.done), div().text_color(t.done).child(`${g.changes} changed`))
          : div().text_color(t.dim).child("clean")))
      .child(div().flex_1())
      .when(n.blocked > 0, (el) => el.child(dot(t.blocked, n.blocked, "blocked")))
      .when(n.working > 0, (el) => el.child(dot(t.working, n.working, "working")))
      .when(n.done > 0, (el) => el.child(dot(t.done, n.done, "done")))
      .when(n.idle > 0, (el) => el.child(dot(t.idle, n.idle, "idle")));
  }
}
