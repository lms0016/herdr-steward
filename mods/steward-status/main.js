// Status line at the bottom of steward-main: which window this is (ADMIN),
// the focused terminal's git state, and how many agents are in each state.
// the repo's open GitHub issues. Clicking a pushed GitHub branch opens its page;
// clicking the issue count opens issue-start, same as ctrl-shift-i. On the right: CPU, RAM and GPU load of this machine,
// and a Snip button that opens snip, same as its shortcut.
import { View, div, svg } from "gpui-kit";
import { h_flex } from "gpui-base";
import { agents, appHome, checking, exec, focused, layout, notify, run, spaces, theme, window } from "herdr";
import {
  agentCounts, canSnip, githubBranchUrl, homeLabel, isLinkedWorktree, issueLabel, parseGitStatus, parseIssueCount,
  sheetLeftOffset, sidebarIsRail, upstreamRemote,
} from "./format.js";
import { parseRemote, ghCommand } from "./github.js";
import { statsCommand, loadLevel, parseStats, statsLabels } from "./stats.js";

const POLL_MS = 5000;
// Issue counts come from the GitHub API: ask at most once a minute per repo.
const ISSUES_MS = 60_000;
// Each reading spawns pwsh (~0.8 s of work) or top (~1 s), so every 10 s is the compromise.
const STATS_MS = 10_000;
// Height of one line of machine load labels; see the stats group in render().
const STATS_LINE = 16;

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
    this.issues = null; // { slug, count, at } for the focused repo; count null when gh failed
    this.issuesBusy = false;
    if (checking()) return;
    cx.timer.every(POLL_MS, (cx) => {
      if (window()?.visible) this.refresh(cx);
    });
    this.stats = null;  // parsed machine load, null until the first reading
    this.statsBusy = false;
    this.refreshStats(cx);
    cx.timer.every(STATS_MS, (cx) => {
      if (window()?.visible) this.refreshStats(cx);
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
          const o = await exec("git", ["remote", "get-url", "origin"], opts);
          this.git.repo = o.code === 0 ? parseRemote(o.stdout) : null;
          this.refreshIssues(cx, this.git.repo);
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

  refreshIssues(cx, repo) {
    if (!repo || this.issuesBusy) return;
    const fresh = this.issues?.slug === repo.slug && Date.now() - this.issues.at < ISSUES_MS;
    if (fresh) return;
    this.issuesBusy = true;
    cx.spawn(async (cx) => {
      let count = null;
      try {
        const gh = ghCommand(window()?.platform, repo.account, ["repo", "view", repo.slug, "--json", "issues"]);
        const r = await exec(gh.cmd, gh.args, { timeout: 30000 });
        if (r.code === 0) count = parseIssueCount(r.stdout);
      } catch {
        // count stays null: shown as "issues ?"
      } finally {
        this.issuesBusy = false;
      }
      this.issues = { slug: repo.slug, count, at: Date.now() };
      cx.notify();
    });
  }

  refreshStats(cx) {
    if (this.statsBusy) return;
    this.statsBusy = true;
    cx.spawn(async (cx) => {
      try {
        const c = statsCommand(window()?.platform);
        if (!c) return;
        const r = await exec(c.cmd, c.args, { timeout: c.timeout });
        if (r.code === 0) this.stats = parseStats(r.stdout) ?? this.stats;
      } catch {
        // keep the last reading
      } finally {
        this.statsBusy = false;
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
    const item = (...kids) => h_flex().flex_none().gap(5).items_center().children(kids);
    const g = this.git;
    // Only the focused repo's count: a stale one from the previous repo would mislead.
    const issues = g?.repo && this.issues?.slug === g.repo.slug ? this.issues : null;
    const n = agentCounts(agents());
    const dot = (color, count, word) =>
      item(div().size(7).rounded(4).bg(color), div().child(`${count} ${word}`));
    const root = layout();

    // Insets line the text up with the pane header inside the sheet card above.
    // The card stops 8px short of this block's right edge; on the left it is
    // flush, or pushed in by the margin shown while the sidebar is hidden.
    // The hairline matches the sidebar footer's: none beside the icon rail.
    // Too narrow for everything: the machine load gives way first, then the
    // branch name is cut short.
    return h_flex().size_full().pl(15 + sheetLeftOffset(root)).pr(23).gap(14).items_center()
      .bg(t.chrome).border_t(1).border_color(sidebarIsRail(root) ? t.chrome : t.border)
      .text_size(11.8).text_color(t.muted)
      .when(Boolean(this.label), (el) => el.child(
        div().flex_none().px(6).rounded(3).bg(t.blocked).text_color(t.background).font_semibold().child(this.label)))
      .when(Boolean(g), (el) => el
        // The only part of the left side that shrinks: a long branch name ends in "…".
        .child(h_flex().flex_shrink_1().min_w(0).gap(5).items_center()
          .child(icon("git-branch", t.muted).flex_none())
          .child(h_flex().id("branch").min_w(0).items_center().px(3).rounded(3)
            .when(g.worktree, (el) => el.child(div().flex_none().text_color(t.accent).child("[worktree]")))
            .child(div().min_w(0).truncate().text_color(t.foreground).child(g.branch))
            .when(Boolean(g.url), (el) => el.cursor_pointer().hover((s) => s.bg(t.hover))
              .on_click((_e, cx) => this.openUrl(g.url, cx)))))
        .when(g.ahead > 0 || g.behind > 0, (el) => el.child(div().flex_none().child(`↑${g.ahead} ↓${g.behind}`)))
        .when(!g.upstream, (el) => el.child(div().flex_none().text_color(t.dim).child("no upstream")))
        .child(g.changes > 0
          ? item(icon("square-pen", t.done), div().text_color(t.done).child(`${g.changes} changed`))
          : div().flex_none().text_color(t.dim).child("clean"))
        .when(Boolean(issues), (el) => el.child(
          h_flex().id("issues").flex_none().items_center().gap(5).px(3).rounded(3).cursor_pointer()
            .hover((s) => s.bg(t.hover))
            .on_click(() => run("mod.open", { name: "issue-start" }))
            .child(icon("circle-check", issues.count ? t.foreground : t.dim))
            .child(div().text_color(issues.count ? t.foreground : t.dim).child(issueLabel(issues.count))))))
      .child(div().flex_1())
      // One line tall and wrapping: a label that does not fit drops to a second
      // line that is clipped away, so VRAM goes first, then GPU, RAM and CPU,
      // each whole. Its large shrink factor makes it give way before the branch.
      .when(Boolean(this.stats), (el) => el.child(h_flex().flex_wrap().justify_end().flex_shrink(1000).min_w(0)
        .h(STATS_LINE).overflow_hidden().gap(12).children(
          statsLabels(this.stats).map((l) => {
            const level = loadLevel(l.load);
            const color = level === "high" ? t.blocked : level === "warm" ? t.working : t.muted;
            return div().flex_none().h(STATS_LINE).flex().items_center().text_color(color).child(l.text);
          }))))
      .when(Boolean(this.stats), (el) => el.child(div().flex_none().w(1).h(12).bg(t.border)))
      .when(n.blocked > 0, (el) => el.child(dot(t.blocked, n.blocked, "blocked")))
      .when(n.working > 0, (el) => el.child(dot(t.working, n.working, "working")))
      .when(n.done > 0, (el) => el.child(dot(t.done, n.done, "done")))
      .when(n.idle > 0, (el) => el.child(dot(t.idle, n.idle, "idle")))
      // Same as the snip shortcut; shown only where snip can paste.
      .when(canSnip(focused(), spaces()), (el) => el.child(
        h_flex().id("snip").flex_none().items_center().gap(5).px(3).rounded(3).cursor_pointer()
          .hover((s) => s.bg(t.hover).text_color(t.foreground))
          .tooltip("Box part of the screen and paste its path into the terminal")
          .on_click(() => run("mod.open", { name: "snip" }))
          .child(svg("mods/steward-status/scissors.svg").size(13))
          .child(div().child("Snip"))))
      // herdr-steward's own settings (the sidebar's gear still opens Herdr's).
      .child(div().id("steward-settings").flex_none().p(3).rounded(3).cursor_pointer()
        .hover((s) => s.bg(t.hover))
        .on_click(() => run("mod.open", { name: "steward-settings" }))
        .child(icon("settings", t.muted)));
  }
}
