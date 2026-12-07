import { test } from "node:test";
import assert from "node:assert/strict";
import { parseGitStatus, agentCounts, homeLabel, sheetLeftOffset, isLinkedWorktree } from "../mods/steward-status/format.js";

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
  assert.deepEqual(parseGitStatus(out), { branch: "status-line", ahead: 2, behind: 1, changes: 2, upstream: true });
});

test("parseGitStatus handles no upstream and a clean tree", () => {
  const out = "# branch.oid abc\n# branch.head main\n";
  assert.deepEqual(parseGitStatus(out), { branch: "main", ahead: 0, behind: 0, changes: 0, upstream: false });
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

test("isLinkedWorktree: git dir differs from the common dir only in a linked worktree", () => {
  assert.equal(isLinkedWorktree("D:/r/.git/worktrees/wt\nD:/r/.git\n"), true);
  assert.equal(isLinkedWorktree("D:/r/.git\nD:/r/.git\n"), false);
  assert.equal(isLinkedWorktree("D:/r/.git\r\nD:/r/.git\r\n"), false);
  assert.equal(isLinkedWorktree(""), false);
});
