// Pure helpers for steward-status. No "herdr" or "gpui-*" imports, so Node can
// load this file directly in tests.

// `git status --porcelain=v2 --branch` -> what the status line shows.
export function parseGitStatus(stdout) {
  let oid = "";
  let head = "";
  let ahead = 0;
  let behind = 0;
  let upstream = null;
  let tracked = false;
  let changes = 0;
  for (const line of stdout.split(/\r?\n/)) {
    if (line.startsWith("# branch.oid ")) oid = line.slice(13).trim();
    else if (line.startsWith("# branch.head ")) head = line.slice(14).trim();
    else if (line.startsWith("# branch.upstream ")) upstream = line.slice(18).trim();
    else if (line.startsWith("# branch.ab ")) {
      const m = line.match(/\+(\d+) -(\d+)/);
      if (m) { ahead = Number(m[1]); behind = Number(m[2]); tracked = true; }
    } else if (/^[12u?] /.test(line)) changes++;
  }
  const branch = head === "(detached)" ? oid.slice(0, 7) : head;
  // An upstream without ahead/behind is one whose remote branch is gone.
  return { branch, ahead, behind, changes, upstream: tracked ? upstream : null };
}

export function agentCounts(list) {
  const counts = { working: 0, blocked: 0, done: 0, idle: 0 };
  for (const a of list) if (a.status in counts) counts[a.status]++;
  return counts;
}

// The elevated window runs from its own home (herdr-admin); say so, since the
// two windows look identical otherwise.
export function homeLabel(appHome) {
  const name = appHome.replace(/[\\/]+$/, "").split(/[\\/]/).pop();
  return name === "herdr-admin" ? "ADMIN" : null;
}

// The sheet card's left edge: flush with this block, or pushed in by
// sheet-left-margin, which the layout shows only while the sidebar is hidden.
export function sheetLeftOffset(root) {
  const margin = findNode(root, "sheet-left-margin");
  return margin && !margin.hidden ? margin.size?.px ?? 0 : 0;
}

// Whether the sidebar is folded to its icon rail. The rail's footer has no
// top hairline, so the status line drops its own to keep the bottom edge clean.
// 160 is sheet-side's cut-off between a rail and an expanded sidebar.
export function sidebarIsRail(root) {
  const sidebar = findNode(root, "sidebar");
  const px = sidebar?.size?.px;
  return Boolean(sidebar) && !sidebar.hidden && typeof px === "number" && px < 160;
}

function findNode(node, id) {
  if (!node || typeof node !== "object") return null;
  if (node.id === id) return node;
  for (const child of node.children ?? []) {
    const found = findNode(child, id);
    if (found) return found;
  }
  return null;
}

// `git rev-parse --path-format=absolute --git-dir --git-common-dir`: a linked
// worktree keeps its own git dir under the main repo's .git/worktrees/, so the
// two differ. A main checkout or a submodule prints the same path twice.
export function isLinkedWorktree(stdout) {
  const [gitDir, commonDir] = stdout.split(/\r?\n/).map((s) => s.trim());
  return Boolean(gitDir && commonDir && gitDir !== commonDir);
}

// The upstream's remote name: "origin/feat/x" -> "origin".
export function upstreamRemote(upstream) {
  return upstream ? upstream.split("/")[0] : null;
}

// GitHub page of the upstream branch, or null when the remote is not GitHub.
// `remoteUrl` is `git remote get-url <remote>`; `upstream` is "origin/feat/x".
// An ssh host alias counts as GitHub when its name contains "github"
// (e.g. "github-im:Org/repo.git" from ~/.ssh/config).
export function githubBranchUrl(remoteUrl, upstream) {
  if (!remoteUrl || !upstream || !upstream.includes("/")) return null;
  const m = remoteUrl.trim().match(/^(?:https?:\/\/(?:[^@/]+@)?|ssh:\/\/(?:[^@/]+@)?|(?:[^@/:]+@)?)([^/:]+)[:/]([^/]+)\/([^/]+?)(?:\.git)?\/?$/);
  if (!m || !/github/i.test(m[1])) return null;
  const branch = upstream.slice(upstream.indexOf("/") + 1);
  const path = branch.split("/").map(encodeURIComponent).join("/");
  return `https://github.com/${m[2]}/${m[3]}/tree/${path}`;
}

// `gh repo view --json issues`: issues.totalCount counts open issues only.
export function parseIssueCount(stdout) {
  try {
    const n = JSON.parse(stdout)?.issues?.totalCount;
    return Number.isInteger(n) ? n : null;
  } catch {
    return null;
  }
}

// null: gh could not read the repo.
export function issueLabel(count) {
  if (count === null) return "issues ?";
  if (count === 0) return "no open issues";
  return `${count} open issue${count === 1 ? "" : "s"}`;
}

/** Whether snip can paste into the focused terminal: one exists and it is on
 * this machine. Same rule as snip's targetOf (mods cannot import each other). */
export function canSnip(focused, spaces) {
  if (!focused?.terminal) return false;
  return !(spaces.find((s) => s.id === focused.space)?.machine ?? null);
}
