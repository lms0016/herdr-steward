import { test } from "node:test";
import assert from "node:assert/strict";
import { parseGitStatus, agentCounts, homeLabel, sheetLeftOffset, sidebarIsRail, isLinkedWorktree, githubBranchUrl, parseIssueCount, issueLabel, canSnip } from "../mods/steward-status/format.js";

test("parseGitStatus reads branch, ahead/behind and change count", () => {
  const out = [
    "# branch.oid 5c57eb4",
    "# branch.head status-line",
    "# branch.upstream origin/status-line",
    "# branch.ab +2 -1",
    "1 .M N... 100644 100644 100644 aaa bbb mods/a.js",
    "? new.txt",
    "",
  ].join("\n");
  assert.deepEqual(parseGitStatus(out), { branch: "status-line", ahead: 2, behind: 1, changes: 2, upstream: "origin/status-line" });
});

test("parseGitStatus handles no upstream and a clean tree", () => {
  const out = "# branch.oid abc\n# branch.head main\n";
  assert.deepEqual(parseGitStatus(out), { branch: "main", ahead: 0, behind: 0, changes: 0, upstream: null });
});

test("parseGitStatus shows a detached head as its short oid", () => {
  const out = "# branch.oid 0123456789abcdef\n# branch.head (detached)\n";
  assert.equal(parseGitStatus(out).branch, "0123456");
});

test("parseGitStatus ignores ignored entries", () => {
  const out = "# branch.head main\n! bin/\n";
  assert.equal(parseGitStatus(out).changes, 0);
});

test("agentCounts tallies by status", () => {
  const list = [{ status: "working" }, { status: "working" }, { status: "blocked" }, { status: "idle" }];
  assert.deepEqual(agentCounts(list), { working: 2, blocked: 1, done: 0, idle: 1 });
});

test("homeLabel names the admin home and nothing else", () => {
  assert.equal(homeLabel("C:\\Users\\Alan\\.config\\herdr-admin"), "ADMIN");
  assert.equal(homeLabel("/home/a/.config/herdr-admin/"), "ADMIN");
  assert.equal(homeLabel("C:\\Users\\Alan\\.config\\herdr-app"), null);
});

test("sheetLeftOffset follows the left margin's visibility", () => {
  const tree = (hidden) => ({ id: "root", children: [{ id: "work", children: [
    { id: "sheet-left-margin", hidden, size: { px: 8 } }] }] });
  assert.equal(sheetLeftOffset(tree(true)), 0);
  assert.equal(sheetLeftOffset(tree(false)), 8);
  assert.equal(sheetLeftOffset({ id: "root", children: [] }), 0);
  assert.equal(sheetLeftOffset(null), 0);
});

test("sidebarIsRail: shown and narrower than sheet-side's expanded width", () => {
  const tree = (sidebar) => ({ id: "root", children: [sidebar] });
  assert.equal(sidebarIsRail(tree({ id: "sidebar", size: { px: 44 } })), true);
  assert.equal(sidebarIsRail(tree({ id: "sidebar", size: { px: 159 } })), true);
  assert.equal(sidebarIsRail(tree({ id: "sidebar", size: { px: 160 } })), false);
  assert.equal(sidebarIsRail(tree({ id: "sidebar", size: { px: 288 } })), false);
  assert.equal(sidebarIsRail(tree({ id: "sidebar", hidden: true, size: { px: 44 } })), false);
  assert.equal(sidebarIsRail(tree({ id: "sidebar" })), false);
  assert.equal(sidebarIsRail({ id: "root", children: [] }), false);
  assert.equal(sidebarIsRail(null), false);
});

test("isLinkedWorktree: git dir differs from the common dir only in a linked worktree", () => {
  assert.equal(isLinkedWorktree("D:/r/.git/worktrees/wt\nD:/r/.git\n"), true);
  assert.equal(isLinkedWorktree("D:/r/.git\nD:/r/.git\n"), false);
  assert.equal(isLinkedWorktree("D:/r/.git\r\nD:/r/.git\r\n"), false);
  assert.equal(isLinkedWorktree(""), false);
});

test("parseGitStatus drops an upstream whose remote branch is gone", () => {
  // git prints branch.upstream but no branch.ab once the remote branch is deleted.
  const out = ["# branch.head feat/x", "# branch.upstream origin/feat/x", ""].join("\n");
  assert.equal(parseGitStatus(out).upstream, null);
});

test("githubBranchUrl builds the tree page from the upstream's remote", () => {
  const url = "https://github.com/lms0016/herdr-steward/tree/feat/status-line";
  assert.equal(githubBranchUrl("git@github.com:lms0016/herdr-steward.git", "origin/feat/status-line"), url);
  assert.equal(githubBranchUrl("https://github.com/lms0016/herdr-steward.git", "origin/feat/status-line"), url);
  assert.equal(githubBranchUrl("https://github.com/lms0016/herdr-steward", "origin/feat/status-line"), url);
  assert.equal(githubBranchUrl("ssh://git@github.com/lms0016/herdr-steward.git", "origin/feat/status-line"), url);
});

test("githubBranchUrl accepts ssh host aliases for GitHub", () => {
  assert.equal(githubBranchUrl("github-im:Org/repo.git", "origin/develop"), "https://github.com/Org/repo/tree/develop");
});

test("githubBranchUrl encodes odd characters but keeps the slashes", () => {
  assert.equal(githubBranchUrl("git@github.com:a/b.git", "origin/fix/a#b"), "https://github.com/a/b/tree/fix/a%23b");
});

test("githubBranchUrl is null for other hosts and missing input", () => {
  assert.equal(githubBranchUrl("git@192.168.4.10:team/repo.git", "origin/main"), null);
  assert.equal(githubBranchUrl("", "origin/main"), null);
  assert.equal(githubBranchUrl("git@github.com:a/b.git", null), null);
});

test("parseIssueCount reads totalCount from gh repo view", () => {
  assert.equal(parseIssueCount('{"issues":{"totalCount":3},"nameWithOwner":"a/b"}'), 3);
  assert.equal(parseIssueCount('{"issues":{"totalCount":0}}'), 0);
  assert.equal(parseIssueCount("not json"), null);
  assert.equal(parseIssueCount('{"nameWithOwner":"a/b"}'), null);
});

test("issueLabel words the count", () => {
  assert.equal(issueLabel(0), "no open issues");
  assert.equal(issueLabel(1), "1 open issue");
  assert.equal(issueLabel(12), "12 open issues");
  assert.equal(issueLabel(null), "issues ?");
});

test("canSnip needs a focused terminal on this machine, as snip does", () => {
  const local = [{ id: "s1", machine: null }];
  assert.equal(canSnip({ terminal: "t1", space: "s1" }, local), true);
  assert.equal(canSnip({ terminal: null, space: "s1" }, local), false);
  assert.equal(canSnip(null, local), false);
  assert.equal(canSnip({ terminal: "t1", space: "s1" }, [{ id: "s1", machine: "back" }]), false);
});
