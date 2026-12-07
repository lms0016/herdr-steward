import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, mkdirSync, writeFileSync, rmSync, existsSync } from "node:fs";
import { join, basename } from "node:path";
import { tmpdir } from "node:os";
import { findClones, listWorktrees, checkRow, scanAll } from "../mods/worktree-sweep/flow.js";
import * as repoOpen from "../mods/repo-open/flow.js";

const ok = (stdout = "") => ({ code: 0, stdout, stderr: "" });
const fail = (stderr = "boom", code = 1) => ({ code, stdout: "", stderr });

// rules: [substring of "cmd arg arg", result | Error]; first match wins, unmatched -> ok("").
function fakeIo({ rules = [], spaces = [], platform = "macos", home = "/Users/a" } = {}) {
  const calls = [];
  const runs = [];
  return {
    calls,
    runs,
    platform,
    home,
    spaces,
    async exec(cmd, args = [], opts = {}) {
      const line = [cmd, ...args].join(" ");
      calls.push({ line, opts });
      const hit = rules.find(([needle]) => line.includes(needle));
      if (!hit) return ok("");
      if (hit[1] instanceof Error) throw hit[1];
      return hit[1];
    },
    run(name, args) { runs.push({ name, args }); },
  };
}

// Same shape as `git worktree list --porcelain -z`: each field ends with NUL, each record with one more.
const list = (...records) => records.map((r) => [...r, "", ""].join("\0")).join("");

test("listWorktrees drops the main checkout and finds the open space across slash styles", async () => {
  const io = fakeIo({ platform: "windows", spaces: [{ id: "s1", folder: "d:\\Projects\\IM\\x-wt\\src", machine: null }], rules: [
    ["worktree list", ok(list(
      ["worktree D:/Projects/IM/x", "HEAD a", "branch refs/heads/develop"],
      ["worktree D:/Projects/IM/x-wt", "HEAD b", "branch refs/heads/feat/1"],
    ))],
    ["--verify --quiet origin/develop", ok("abc\n")],
    ["log -1", ok("1700000000\n")],
  ] });
  const rows = await listWorktrees(io, "D:/Projects/IM/x");
  assert.equal(rows.length, 1);
  assert.equal(rows[0].path, "D:/Projects/IM/x-wt");
  assert.equal(rows[0].repo, "x");
  assert.equal(rows[0].space, "s1");
  assert.equal(rows[0].base, "origin/develop");
  assert.equal(rows[0].at, 1700000000000);
});

test("listWorktrees ignores spaces on other machines and in sibling folders", async () => {
  const io = fakeIo({ spaces: [
    { id: "remote", folder: "/p/x-wt", machine: "c1" },
    { id: "sibling", folder: "/p/x-wt2", machine: null },
  ], rules: [
    ["worktree list", ok(list(["worktree /p/x", "HEAD a", "branch refs/heads/main"], ["worktree /p/x-wt", "HEAD b", "detached"]))],
  ] });
  const rows = await listWorktrees(io, "/p/x");
  assert.equal(rows[0].space, null);
});

test("listWorktrees falls back to origin/HEAD, then to no base", async () => {
  const records = ok(list(["worktree /p/x", "HEAD a", "branch refs/heads/main"], ["worktree /p/w", "HEAD b", "branch refs/heads/f"]));
  const withHead = fakeIo({ rules: [["worktree list", records], ["origin/develop", fail("")]] });
  assert.equal((await listWorktrees(withHead, "/p/x"))[0].base, "origin/HEAD");
  const none = fakeIo({ rules: [["worktree list", records], ["--verify --quiet", fail("")]] });
  assert.equal((await listWorktrees(none, "/p/x"))[0].base, null);
});

test("checkRow with no base is blocked with the error", async () => {
  const io = fakeIo({ rules: [] });
  const r = await checkRow(io, { main: "/m", path: "/w", head: "b", base: null, locked: null, prunable: false });
  assert.deepEqual(r, { removable: false, reasons: ["No origin/develop or origin/HEAD"] });
});

test("checkRow treats a failing git status as blocked", async () => {
  const io = fakeIo({ rules: [["merge-base", ok("")], ["status", fail("fatal: not a git repository")]] });
  const r = await checkRow(io, { main: "/m", path: "/w", head: "b", base: "origin/develop", locked: null, prunable: false });
  assert.equal(r.removable, false);
  assert.match(r.reasons[0], /not a git repository/);
});

test("checkRow treats an unexpected merge-base failure as blocked", async () => {
  const io = fakeIo({ rules: [["merge-base", fail("fatal: bad object b", 128)]] });
  const r = await checkRow(io, { main: "/m", path: "/w", head: "b", base: "origin/develop", locked: null, prunable: false });
  assert.deepEqual(r, { removable: false, reasons: ["fatal: bad object b"] });
});

test("checkRow on a prunable row runs nothing in the folder", async () => {
  const io = fakeIo();
  assert.deepEqual(await checkRow(io, { main: "/m", path: "/gone", prunable: true }), { removable: false, reasons: ["Folder missing"] });
  assert.equal(io.calls.length, 0);
});

// The copied scan must agree with repo-open's: one sh output through both.
test("findClones finds the same folders as repo-open's scan", async () => {
  const out = "C\t/p/SideProjects/a\tgit@github.com:lms0016/a.git\nC\t/p/OSS/local\t\nG\tFAE\n";
  const io = fakeIo({ platform: "macos", rules: [["/bin/sh", ok(out)]] });
  const mine = await findClones(io, "/p");
  const theirs = await repoOpen.scan(io, "/p");
  assert.deepEqual(mine, { ok: true, clones: ["/p/SideProjects/a", "/p/OSS/local"] });
  assert.ok(Object.values(theirs.clones).every((p) => mine.clones.includes(p)));
});

test("findClones reads the Windows scan's JSON too", async () => {
  const out = JSON.stringify({ clones: [{ path: "D:\\Projects\\IM\\FAE\\x", url: "" }], groups: [] });
  const io = fakeIo({ platform: "windows", rules: [["pwsh", ok(out)]] });
  assert.deepEqual(await findClones(io, "D:\\Projects"), { ok: true, clones: ["D:\\Projects\\IM\\FAE\\x"] });
});

// ---- real git ----------------------------------------------------------------------------

const realIo = (root) => ({
  platform: "macos",
  home: "/nowhere",
  root,
  spaces: [],
  run() {},
  async exec(cmd, args = [], opts = {}) {
    const r = spawnSync(cmd, args, { cwd: opts.cwd, encoding: "utf8" });
    if (r.error) throw r.error;
    return { code: r.status, stdout: r.stdout, stderr: r.stderr };
  },
});

function fixture() {
  const base = mkdtempSync(join(tmpdir(), "worktree-sweep-"));
  const root = join(base, "Projects");
  const wts = join(base, "wts");
  const repo = join(root, "SideProjects", "r");
  mkdirSync(repo, { recursive: true });
  mkdirSync(wts);
  const g = (cwd, ...args) => execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@t", ...args], { cwd, encoding: "utf8" });
  g(base, "init", "-q", "--bare", "-b", "develop", "origin.git");
  g(repo, "init", "-q", "-b", "develop");
  writeFileSync(join(repo, ".gitignore"), ".superpowers/\nnode_modules/\n");
  g(repo, "add", ".gitignore");
  g(repo, "commit", "-q", "-m", "init");
  g(repo, "remote", "add", "origin", join(base, "origin.git"));
  g(repo, "push", "-q", "origin", "develop");
  const add = (name, branch) => { g(repo, "worktree", "add", "-q", "-b", branch, join(wts, name), "develop"); return join(wts, name); };
  add("wt-merged", "feat/merged");
  const ahead = add("wt-ahead", "feat/ahead");
  writeFileSync(join(ahead, "a.txt"), "a");
  g(ahead, "add", "a.txt");
  g(ahead, "commit", "-q", "-m", "ahead");
  const sdd = add("wt-sdd", "feat/sdd");
  mkdirSync(join(sdd, ".superpowers", "sdd"), { recursive: true });
  writeFileSync(join(sdd, ".superpowers", "sdd", "l.md"), "ledger");
  const nm = add("wt-nm", "feat/nm");
  mkdirSync(join(nm, "node_modules"));
  writeFileSync(join(nm, "node_modules", "x"), "x");
  add("with space", "feat/space");
  rmSync(add("wt-gone", "feat/gone"), { recursive: true, force: true });
  return { base, root, repo, wts, g };
}

test("scanAll finds and judges real worktrees", { skip: process.platform === "win32" }, async () => {
  const f = fixture();
  try {
    const r = await scanAll(realIo(f.root));
    assert.deepEqual(r.errors, []);
    const byName = (name) => {
      const row = r.rows.find((x) => basename(x.path) === name);
      assert.ok(row, `no row for ${name}`);
      return { removable: row.removable, reasons: row.reasons };
    };
    assert.equal(r.rows.length, 6);
    assert.deepEqual(byName("wt-merged"), { removable: true, reasons: [] });
    assert.deepEqual(byName("wt-ahead").reasons, ["Not merged"]);
    assert.match(byName("wt-sdd").reasons[0], /^Ignored files: \.superpowers\//);
    assert.equal(byName("wt-nm").removable, true);
    assert.equal(byName("with space").removable, true);
    assert.deepEqual(byName("wt-gone").reasons, ["Folder missing"]);
    assert.ok(existsSync(join(f.wts, "wt-merged")));
  } finally {
    rmSync(f.base, { recursive: true, force: true });
  }
});
