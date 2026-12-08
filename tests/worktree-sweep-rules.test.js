import { test } from "node:test";
import assert from "node:assert/strict";
import { parseWorktreeList, parseStatus, ignoredBlockers, verdict } from "../mods/worktree-sweep/rules.js";

test("parseWorktreeList reads branch, detached, locked and prunable records", () => {
  const z = [
    "worktree /p/main", "HEAD aaa", "branch refs/heads/develop", "",
    "worktree /p/wt a", "HEAD bbb", "branch refs/heads/feat/1-x", "locked", "",
    "worktree /p/wt-ü", "HEAD ccc", "detached", "locked moved to usb", "",
    "worktree /gone", "HEAD ddd", "branch refs/heads/fix/2", "prunable gitdir file points to non-existent location", "",
  ].join("\0");
  const r = parseWorktreeList(z);
  assert.deepEqual(r.map((w) => [w.path, w.branch, w.locked, w.prunable]), [
    ["/p/main", "develop", null, false],
    ["/p/wt a", "feat/1-x", "", false],
    ["/p/wt-ü", null, "moved to usb", false],
    ["/gone", "fix/2", null, true],
  ]);
  assert.deepEqual(r.map((w) => w.head), ["aaa", "bbb", "ccc", "ddd"]);
});

test("parseWorktreeList marks a bare main checkout", () => {
  const r = parseWorktreeList(["worktree /p/.bare", "bare", ""].join("\0"));
  assert.deepEqual(r.map((w) => [w.path, w.bare]), [["/p/.bare", true]]);
});

test("parseStatus splits ignored from changes and skips rename sources", () => {
  const z = ["!! node_modules/", " M a.js", "R  new.js", "old.js", "?? notes.md", "!! .superpowers/sdd/x.md", ""].join("\0");
  assert.deepEqual(parseStatus(z), { changes: ["a.js", "new.js", "notes.md"], ignored: ["node_modules/", ".superpowers/sdd/x.md"] });
});

test("parseStatus of a clean worktree is empty", () => {
  assert.deepEqual(parseStatus(""), { changes: [], ignored: [] });
});

test("ignoredBlockers keeps always-artifacts at any depth", () => {
  assert.deepEqual(ignoredBlockers(["node_modules/", "a/b/__pycache__/x.pyc", "src/App/obj/", ".venv/", ".pytest_cache/"], new Set()), []);
});

test("ignoredBlockers treats ruff and testmon caches as artifacts, a sqlite file beside them is not", () => {
  assert.deepEqual(
    ignoredBlockers([".ruff_cache/", "api/.ruff_cache/", "api/.testmondata", "api/testadapter.db"], new Set()),
    ["api/testadapter.db"],
  );
});

test("ignoredBlockers counts bin, dist and build only beside a project file", () => {
  const dirs = new Set(["", "src/App"]);
  assert.deepEqual(
    ignoredBlockers(["build/", "src/App/bin/Debug/a.dll", "notes/dist/", "docs/build/x.html", ".superpowers/sdd/l.md"], dirs),
    ["notes/dist/", "docs/build/x.html", ".superpowers/sdd/l.md"],
  );
});

test("ignoredBlockers does not treat names that only contain an artifact name as artifacts", () => {
  assert.deepEqual(ignoredBlockers(["my_node_modules/", "objects/x", "rebuild/"], new Set([""])), ["my_node_modules/", "objects/x", "rebuild/"]);
});

test("verdict is removable only with no reasons, in the fixed order", () => {
  const clean = { merged: true, changes: [], blockers: [], submodules: [], locked: null, error: null };
  assert.deepEqual(verdict(clean), { removable: true, reasons: [] });
  assert.deepEqual(verdict({ ...clean, merged: false, locked: "", blockers: ["a", "b", "c", "d"] }).reasons,
    ["Locked", "Not merged", "Ignored files: a, b, c, …and 1 more"]);
  assert.deepEqual(verdict({ ...clean, merged: null }).reasons, ["Merge state unknown"]);
  assert.deepEqual(verdict({ ...clean, error: "fatal: x" }), { removable: false, reasons: ["fatal: x"] });
});

test("verdict lists changes, a lock reason and submodule problems", () => {
  const clean = { merged: true, changes: [], blockers: [], submodules: [], locked: null, error: null };
  assert.deepEqual(verdict({ ...clean, locked: "usb", changes: ["x"], submodules: ["Submodule lib has commits on no remote"] }).reasons,
    ["Locked: usb", "Uncommitted changes: x", "Submodule lib has commits on no remote"]);
});
