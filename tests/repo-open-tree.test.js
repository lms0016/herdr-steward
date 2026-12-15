import { test } from "node:test";
import assert from "node:assert/strict";
import * as groups from "../mods/steward-side/groups.js";
import * as tree from "../mods/repo-open/tree.js";
const { buildTree, filterTree, spaceFor } = tree;

const found = (rel, slug, root = "D:\\Projects") => ({ rel, slug, path: `${root}/${rel}`, url: slug ? `git@github.com:${slug}.git` : "" });
const gh = (slug) => ({ slug, owner: slug.split("/")[0], name: slug.split("/")[1], pushedAt: null });
const here = (repos) => ({ name: null, up: true, repos });
const entry = (tree, name) => [...tree.folders.flatMap((f) => f.repos), ...tree.missing].find((e) => e.name === name);

test("buildTree merges one repo across machines, this computer first", () => {
  const t = buildTree([{ name: "home", up: false, repos: [found("oss/yazi", "sxyazi/yazi")] },
    here([found("OSS/yazi", "sxyazi/yazi")])], []);
  assert.deepEqual(t.folders.map((f) => f.folder), ["OSS"]);
  assert.deepEqual(entry(t, "yazi").at.map((a) => [a.machine, a.up]), [[null, true], ["home", false]]);
  assert.equal(entry(t, "yazi").clone, null);
});

test("buildTree shows the full folder and puts a repo right under Projects in Other, last", () => {
  const t = buildTree([here([found("mine", null), found("IM/SFT-Flash/Hub", null)])], []);
  assert.deepEqual(t.folders.map((f) => f.folder), ["IM/SFT-Flash", "Other"]);
});

test("clone is here for listed repos, ask for others, null without an origin or when already here", () => {
  const home = { name: "home", up: true, repos: [found("SideProjects/peach", "lms0016/peach"),
    found("OSS/yazi", "sxyazi/yazi"), found("OSS/local", null), found("Old/dotfiles", "lms0016/dotfiles")] };
  const t = buildTree([here([found("SideProjects/dotfiles", "lms0016/dotfiles")]), home],
    [gh("lms0016/peach"), gh("lms0016/dotfiles"), gh("lms0016/new")]);
  assert.deepEqual(["peach", "yazi", "local", "new"].map((n) => entry(t, n).clone), ["here", "ask", null, "here"]);
  assert.ok(t.folders.flatMap((f) => f.repos).filter((e) => e.name === "dotfiles").every((e) => e.clone === null));
  assert.deepEqual(t.missing.map((e) => e.name), ["new"]);
});

test("no clone button until the GitHub list is in", () => {
  const t = buildTree([here([]), { name: "home", up: true, repos: [found("SideProjects/peach", "lms0016/peach")] }], null);
  assert.equal(entry(t, "peach").clone, null);
});

test("filterTree matches a pasted URL in any form, and plain text", () => {
  const t = buildTree([here([found("OSS/yazi", "sxyazi/yazi"), found("OSS/fio", "axboe/fio")])], []);
  const names = (s) => filterTree(t, s).folders.flatMap((f) => f.repos.map((e) => e.name));
  assert.deepEqual(names("https://github.com/sxyazi/yazi"), ["yazi"]);
  assert.deepEqual(names("AXBOE/"), ["fio"]);
  assert.deepEqual(names("https://github.com/a/b"), []);
});

test("spaceFor matches the live folder on that machine, never a worktree", () => {
  const s = [{ id: "far", machine: "c3", cwd: "D:\\Projects\\OSS\\a" }, { id: "sub", machine: null, cwd: "d:/projects/oss/a/src" },
    { id: "wt", machine: null, cwd: "D:/Projects/OSS/b/.claude/worktrees/x" }];
  assert.equal(spaceFor(s, null, "OSS/a"), "sub");
  assert.equal(spaceFor(s, "c3", "OSS/a"), "far");
  assert.equal(spaceFor(s, null, "OSS/b"), null);
});

test("relOf is the same as steward-side's copy", () => {
  for (const p of ["D:\\Projects\\a\\b", "/mount/x/Projects/a", "C:/Temp", null]) assert.equal(tree.relOf(p), groups.relOf(p));
});
test("spaceFor leaves out worktrees kept in the repo's own folder", () => {
  const s = [{ id: "wt", machine: null, cwd: "D:/Projects/IM/SFT-Flash/StorageTestHub/.worktrees/agent-backup-hub" }];
  assert.equal(spaceFor(s, null, "IM/SFT-Flash/StorageTestHub"), null);
});

test("restore finds the highlighted row and button again after rows arrive", () => {
  const row = (key, ...labels) => ({ key, buttons: labels.map((label) => ({ label })) });
  const rows = [row("oss/a", "This computer", "c3"), row("new/b", "Clone here"), row("empty", "This computer")];
  assert.deepEqual(tree.restore(rows, { key: "oss/a", label: "c3" }), { at: 0, col: 1 });
  assert.deepEqual(tree.restore(rows, { key: "empty", label: null }), { at: 2, col: null });
  assert.deepEqual(tree.restore(rows, { key: "gone", label: "c3" }), { at: 0, col: null });
});

test("a company repo no machine has is Claude's to place, others clone here", () => {
  const t = buildTree([here([])], [gh("lms0016/a"), { slug: "intelligent-memory-limited/b", owner: "Intelligent-Memory-Limited", name: "B", pushedAt: null }]);
  assert.deepEqual(t.missing.map((e) => [e.name, e.clone, e.url]),
    [["a", "here", "git@github.com:lms0016/a.git"], ["B", "ask", "git@github-im:Intelligent-Memory-Limited/B.git"]]);
});
