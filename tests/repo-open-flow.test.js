import { test } from "node:test";
import assert from "node:assert/strict";
import { findRoot, scan, scanMachine, listRepos, openFolder, openAt, cloneRepo, askClaude } from "../mods/repo-open/flow.js";

const ok = (stdout = "") => ({ code: 0, stdout, stderr: "" });
const fail = (stderr = "boom") => ({ code: 1, stdout: "", stderr });

// rules: [substring of "cmd arg arg", result | Error]; first match wins, unmatched -> ok("").
function fakeIo({ rules = [], spaces = [], platform = "windows", home = "C:\\Users\\a" } = {}) {
  const calls = [];
  const runs = [];
  return {
    calls,
    runs,
    home,
    platform,
    user: "a",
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

test("findRoot uses D:\\Projects when it is a folder", async () => {
  assert.equal(await findRoot(fakeIo({ rules: [["Test-Path", ok("True\r\n")]] })), "D:\\Projects");
});

test("findRoot falls back to <home>\\Projects", async () => {
  assert.equal(await findRoot(fakeIo({ rules: [["Test-Path", ok("False\r\n")]] })), "C:\\Users\\a\\Projects");
  assert.equal(await findRoot(fakeIo({ rules: [["Test-Path", new Error("no pwsh")]] })), "C:\\Users\\a\\Projects");
});

test("scan maps GitHub remotes to clones, skips others, filters groups", async () => {
  const out = JSON.stringify({
    clones: [
      { path: "D:\\Projects\\IM\\QRCA\\DragonLite", url: "git@github-im:Intelligent-Memory-Limited/DragonLite.git" },
      { path: "D:\\Projects\\SideProjects\\dotfiles", url: "https://github.com/lms0016/dotfiles.git" },
      { path: "D:\\Projects\\IM\\Gitlab\\x", url: "git@192.168.4.10:x/x.git" },
      { path: "D:\\Projects\\Scratch\\nothing", url: "" },
    ],
    groups: ["Gitlab", "QRCA", ".claude", "FAE"],
  });
  const io = fakeIo({ rules: [["pwsh", ok(out)]] });
  const r = await scan(io, "D:\\Projects");
  assert.deepEqual(r, {
    ok: true,
    clones: {
      "intelligent-memory-limited/dragonlite": "D:\\Projects\\IM\\QRCA\\DragonLite",
      "lms0016/dotfiles": "D:\\Projects\\SideProjects\\dotfiles",
    },
    groups: ["FAE", "QRCA"],
    repos: [
      { rel: "IM/QRCA/DragonLite", path: "D:\\Projects\\IM\\QRCA\\DragonLite", url: "git@github-im:Intelligent-Memory-Limited/DragonLite.git", slug: "intelligent-memory-limited/dragonlite" },
      { rel: "SideProjects/dotfiles", path: "D:\\Projects\\SideProjects\\dotfiles", url: "https://github.com/lms0016/dotfiles.git", slug: "lms0016/dotfiles" },
      { rel: "IM/Gitlab/x", path: "D:\\Projects\\IM\\Gitlab\\x", url: "git@192.168.4.10:x/x.git", slug: null },
      { rel: "Scratch/nothing", path: "D:\\Projects\\Scratch\\nothing", url: "", slug: null },
    ],
  });
  assert.ok(io.calls[0].line.includes("'D:\\Projects'"));
});

test("scan with one clone (pwsh collapses one-item arrays) still works", async () => {
  const out = JSON.stringify({ clones: { path: "D:\\P\\SideProjects\\a", url: "git@github.com:lms0016/a.git" }, groups: "FAE" });
  const r = await scan(fakeIo({ rules: [["pwsh", ok(out)]] }), "D:\\P");
  assert.deepEqual(r, { ok: true, clones: { "lms0016/a": "D:\\P\\SideProjects\\a" }, groups: ["FAE"],
    repos: [{ rel: "SideProjects/a", path: "D:\\P\\SideProjects\\a", url: "git@github.com:lms0016/a.git", slug: "lms0016/a" }] });
});

test("scan reports a failure", async () => {
  const r = await scan(fakeIo({ rules: [["pwsh", fail("denied")]] }), "D:\\P");
  assert.equal(r.ok, false);
  assert.match(r.error, /denied/);
});

const line = (full, pushed) => JSON.stringify({ full_name: full, name: full.split("/")[1], owner: { login: full.split("/")[0] }, pushed_at: pushed });

test("listRepos merges both accounts", async () => {
  const io = fakeIo({ rules: [
    ["'lms0016'", ok(`${line("lms0016/a", "2026-01-01T00:00:00Z")}\n${line("Intelligent-Memory-Limited/x", "2026-02-01T00:00:00Z")}\n`)],
    ["'IM-AlanLin'", ok(`${line("Intelligent-Memory-Limited/x", "2026-02-01T00:00:00Z")}\n`)],
  ] });
  const r = await listRepos(io);
  assert.deepEqual(r.errors, []);
  assert.deepEqual(r.repos.map((x) => x.slug), ["intelligent-memory-limited/x", "lms0016/a"]);
  assert.ok(io.calls.every((c) => c.line.includes("affiliation=owner,collaborator,organization_member")));
});

test("listRepos keeps the other account's repos when one fails", async () => {
  const io = fakeIo({ rules: [
    ["'lms0016'", ok(`${line("lms0016/a", "2026-01-01T00:00:00Z")}\n`)],
    ["'IM-AlanLin'", fail("HTTP 401\nBad credentials")],
  ] });
  const r = await listRepos(io);
  assert.deepEqual(r.repos.map((x) => x.slug), ["lms0016/a"]);
  assert.deepEqual(r.errors, ["IM-AlanLin: Bad credentials"]);
});

test("openFolder selects a local space already in that folder", () => {
  const io = fakeIo({ spaces: [
    { id: "remote", cwd: "D:\\Projects\\x", machine: "home" },
    { id: "local", cwd: "d:/projects/x/", machine: null },
  ] });
  openFolder(io, "D:\\Projects\\X");
  assert.deepEqual(io.runs, [{ name: "space.select", args: { id: "local" } }]);
});

test("openFolder makes a new space otherwise", () => {
  const io = fakeIo({ spaces: [{ id: "remote", cwd: "D:\\Projects\\x", machine: "home" }] });
  openFolder(io, "D:\\Projects\\x");
  assert.deepEqual(io.runs, [{ name: "space.new", args: { folder: "D:\\Projects\\x", machine: "" } }]);
});

const personal = { slug: "lms0016/a", owner: "lms0016", name: "a" };
const company = { slug: "intelligent-memory-limited/x", owner: "Intelligent-Memory-Limited", name: "x" };

test("cloneRepo refuses a company repo without a group", async () => {
  const io = fakeIo();
  const r = await cloneRepo(io, "D:\\P", company, null);
  assert.equal(r.ok, false);
  assert.equal(io.calls.length, 0);
});

test("cloneRepo refuses when the destination exists", async () => {
  const io = fakeIo({ rules: [["Test-Path", ok("True")]] });
  const r = await cloneRepo(io, "D:\\P", personal, null);
  assert.deepEqual(r, { ok: false, error: "D:\\P\\SideProjects\\a already exists" });
  assert.ok(!io.calls.some((c) => c.line.startsWith("git ")));
  assert.equal(io.runs.length, 0);
});

test("cloneRepo clones over github-im, sets the owner and opens the space", async () => {
  const io = fakeIo({ rules: [["Test-Path", ok("False")]] });
  const r = await cloneRepo(io, "D:\\P", company, "SFT-Flash");
  assert.deepEqual(r, { ok: true, path: "D:\\P\\IM\\SFT-Flash\\x" });
  const clone = io.calls.find((c) => c.line.startsWith("git clone"));
  assert.equal(clone.line, "git clone git@github-im:Intelligent-Memory-Limited/x.git D:\\P\\IM\\SFT-Flash\\x");
  assert.equal(clone.opts.timeout, 600000);
  assert.ok(io.calls.some((c) => c.line === "icacls D:\\P\\IM\\SFT-Flash\\x /setowner a /T /C /Q"));
  const { task, ...args } = io.runs[0].args;
  assert.deepEqual(args, { folder: "D:\\P\\IM\\SFT-Flash\\x", machine: "", argv: ["claude"] });
  for (const said of ["D:\\P\\IM\\SFT-Flash\\x", "repos-tree.md"]) assert.ok(task.includes(said), said);
});

test("cloneRepo reports the last line of a failed clone and opens nothing", async () => {
  const io = fakeIo({ rules: [["Test-Path", ok("False")], ["git clone", fail("Cloning into 'a'...\nfatal: repository not found\n")]] });
  const r = await cloneRepo(io, "D:\\P", personal, null);
  assert.deepEqual(r, { ok: false, error: "fatal: repository not found" });
  assert.equal(io.runs.length, 0);
});

test("cloneRepo still opens the space when icacls fails, with a warning", async () => {
  const io = fakeIo({ rules: [["Test-Path", ok("False")], ["icacls", fail("Access is denied.")]] });
  const r = await cloneRepo(io, "D:\\P", personal, null);
  assert.equal(r.ok, true);
  assert.match(r.warning, /Access is denied/);
  assert.equal(io.runs.length, 1);
});

const mac = (opts = {}) => fakeIo({ platform: "macos", home: "/Users/a", ...opts });

test("findRoot on macOS is <home>/Projects without running anything", async () => {
  const io = mac();
  assert.equal(await findRoot(io), "/Users/a/Projects");
  assert.equal(io.calls.length, 0);
});

test("scan on macOS reads the sh lines into clones and groups", async () => {
  const out = [
    "C\t/Users/a/Projects/SideProjects/herdr-steward\tgit@github.com:lms0016/herdr-steward.git",
    "C\t/Users/a/Projects/IM/FAE/x\tgit@github-im:Intelligent-Memory-Limited/x.git",
    "C\t/Users/a/Projects/OSS/local\t",
    "G\tFAE",
    "G\tMail",
    "",
  ].join("\n");
  const io = mac({ rules: [["/bin/sh", ok(out)]] });
  const s = await scan(io, "/Users/a/Projects");
  assert.deepEqual(s, {
    ok: true,
    clones: {
      "lms0016/herdr-steward": "/Users/a/Projects/SideProjects/herdr-steward",
      "intelligent-memory-limited/x": "/Users/a/Projects/IM/FAE/x",
    },
    groups: ["FAE"],
    repos: [
      { rel: "SideProjects/herdr-steward", path: "/Users/a/Projects/SideProjects/herdr-steward", url: "git@github.com:lms0016/herdr-steward.git", slug: "lms0016/herdr-steward" },
      { rel: "IM/FAE/x", path: "/Users/a/Projects/IM/FAE/x", url: "git@github-im:Intelligent-Memory-Limited/x.git", slug: "intelligent-memory-limited/x" },
      { rel: "OSS/local", path: "/Users/a/Projects/OSS/local", url: "", slug: null },
    ],
  });
  assert.ok(!io.calls.some((c) => c.line.startsWith("pwsh")));
  assert.equal(io.calls[0].line.split(" ").at(-1), "/Users/a/Projects");
});

test("scan's sh script finds real clones and groups", { skip: process.platform === "win32" }, async () => {
  const { mkdtempSync, mkdirSync, writeFileSync } = await import("node:fs");
  const { spawnSync } = await import("node:child_process");
  const { join } = await import("node:path");
  const { tmpdir } = await import("node:os");
  const root = mkdtempSync(join(tmpdir(), "repo-open-"));
  const repo = (p, url) => {
    mkdirSync(join(root, p, ".git"), { recursive: true });
    writeFileSync(join(root, p, ".git", "config"), url ? `[core]\n\tbare = false\n[remote "origin"]\n\turl = ${url}\n` : "[core]\n");
  };
  repo("SideProjects/a", "git@github.com:lms0016/a.git");
  repo("IM/FAE/b", "git@github-im:Intelligent-Memory-Limited/b.git");
  repo("IM/FAE/b/deeper/c", "git@github.com:lms0016/c.git"); // depth 5: past the scan
  repo("OSS/none", null);
  mkdirSync(join(root, "IM", "QRCA"), { recursive: true });
  const io = {
    platform: "macos",
    async exec(cmd, args) {
      const r = spawnSync(cmd, args, { encoding: "utf8" });
      return { code: r.status, stdout: r.stdout, stderr: r.stderr };
    },
  };
  const s = await scan(io, root);
  assert.equal(s.ok, true);
  assert.deepEqual(s.clones, {
    "lms0016/a": join(root, "SideProjects/a"),
    "intelligent-memory-limited/b": join(root, "IM/FAE/b"),
  });
  assert.deepEqual(s.groups, ["FAE", "QRCA"]);
});

test("listRepos on macOS runs gh through sh", async () => {
  const io = mac({ rules: [["sh lms0016", ok('{"full_name":"lms0016/a","name":"a","pushed_at":"2026-01-01","owner":{"login":"lms0016"}}\n')]] });
  const l = await listRepos(io);
  assert.deepEqual(l.repos.map((r) => r.slug), ["lms0016/a"]);
  assert.ok(io.calls.every((c) => c.line.startsWith("/bin/sh -c")));
});

test("cloneRepo on macOS clones to a slash path, skips icacls and opens the space", async () => {
  const io = mac({ rules: [['test -d "$1"', fail("")]] });
  const r = await cloneRepo(io, "/Users/a/Projects", company, "FAE");
  assert.deepEqual(r, { ok: true, path: "/Users/a/Projects/IM/FAE/x" });
  assert.ok(io.calls.some((c) => c.line === "git clone git@github-im:Intelligent-Memory-Limited/x.git /Users/a/Projects/IM/FAE/x"));
  assert.ok(!io.calls.some((c) => c.line.startsWith("icacls") || c.line.startsWith("pwsh")));
  const { task, ...args } = io.runs[0].args;
  assert.deepEqual(args, { folder: "/Users/a/Projects/IM/FAE/x", machine: "", argv: ["claude"] });
  for (const said of ["/Users/a/Projects/IM/FAE/x", "repos-tree.md"]) assert.ok(task.includes(said), said);
});

test("cloneRepo on macOS refuses when the destination exists", async () => {
  const io = mac({ rules: [['test -d "$1"', ok("")]] });
  const r = await cloneRepo(io, "/Users/a/Projects", personal, null);
  assert.deepEqual(r, { ok: false, error: "/Users/a/Projects/SideProjects/a already exists" });
});

test("scanMachine asks a remote Unix machine through sh", async () => {
  const io = fakeIo({ rules: [['printf %s "$HOME"', ok("/home/alan")],
    ["find", ok("C\t/home/alan/Projects/OSS/yazi\tgit@github.com:sxyazi/yazi.git\nG\tFAE\n")]] });
  const r = await scanMachine(io, "home");
  assert.deepEqual(r.repos, [{ rel: "OSS/yazi", path: "/home/alan/Projects/OSS/yazi",
    url: "git@github.com:sxyazi/yazi.git", slug: "sxyazi/yazi" }]);
  assert.equal(r.platform, "linux");
  assert.ok(io.calls.every((c) => c.opts.on === "home"));
});

test("scanMachine falls back to Windows when sh cannot start", async () => {
  const io = fakeIo({ rules: [["sh -c", new Error("cannot start")], ["Test-Path", ok("True")],
    ["ConvertTo-Json", ok(JSON.stringify({ clones: [{ path: "D:\\Projects\\mine", url: "" }], groups: [] }))]] });
  const r = await scanMachine(io, "c3");
  assert.equal(r.root, "D:\\Projects");
  assert.deepEqual(r.repos, [{ rel: "mine", path: "D:\\Projects\\mine", url: "", slug: null }]);
});

test("scanMachine reports an unreachable machine", async () => {
  const io = fakeIo({ rules: [["", new Error("unreachable")]] });
  assert.deepEqual(await scanMachine(io, "c3"), { ok: false, error: "unreachable" });
});

test("the sh scan follows a symlinked root", { skip: process.platform === "win32" }, async () => {
  const { mkdtempSync, mkdirSync, symlinkSync, writeFileSync } = await import("node:fs");
  const { spawnSync } = await import("node:child_process");
  const { join } = await import("node:path");
  const { tmpdir } = await import("node:os");
  const base = mkdtempSync(join(tmpdir(), "repo-open-link-"));
  mkdirSync(join(base, "real/OSS/a/.git"), { recursive: true });
  writeFileSync(join(base, "real/OSS/a/.git/config"), "[core]\n");
  symlinkSync(join(base, "real"), join(base, "link"));
  const io = {
    platform: "linux",
    async exec(cmd, args) {
      const r = spawnSync(cmd, args, { encoding: "utf8" });
      return { code: r.status, stdout: r.stdout, stderr: r.stderr };
    },
  };
  const s = await scan(io, join(base, "link"));
  assert.deepEqual(s.repos, [{ rel: "OSS/a", path: join(base, "link/OSS/a"), url: "", slug: null }]);
});

test("scanMachine scans this computer without `on`", async () => {
  const io = fakeIo({ platform: "macos", home: "/Users/a", rules: [["find", ok("C\t/Users/a/Projects/x\t\n")]] });
  const r = await scanMachine(io, null);
  assert.equal(r.root, "/Users/a/Projects");
  assert.equal(r.repos[0].rel, "x");
  assert.ok(io.calls.every((c) => !("on" in c.opts)));
});

test("openAt opens on the chosen machine", () => {
  const io = fakeIo({ spaces: [{ id: "a", machine: null, cwd: "D:\\Projects\\OSS\\a" }] });
  openAt(io, { machine: null, path: "D:\\Projects\\OSS\\a", rel: "OSS/a" });
  openAt(io, { machine: "home", path: "/home/alan/Projects/OSS/a", rel: "OSS/a" });
  assert.deepEqual(io.runs, [{ name: "space.select", args: { id: "a" } },
    { name: "space.new", args: { folder: "/home/alan/Projects/OSS/a", machine: "home" } }]);
});

test("askClaude starts at the projects root, never in a clone", () => {
  const io = { ...fakeIo(), appHome: "C:/Users/a/.config/herdr-admin" };
  askClaude(io, "D:\\Projects", "https://github.com/sxyazi/yazi");
  const { task, ...args } = io.runs[0].args;
  assert.deepEqual(args, { name: "Ask Claude", folder: "D:\\Projects", machine: "", argv: ["claude"] });
  assert.ok(task.includes("https://github.com/sxyazi/yazi"));
});

test("askClaude hands over a repo another machine has", () => {
  const io = { ...fakeIo(), appHome: "/h" };
  askClaude(io, "D:\\Projects", "", { rel: "OSS/yazi", url: "https://github.com/sxyazi/yazi.git", at: [] });
  const { task } = io.runs[0].args;
  for (const said of ["OSS/yazi", "https://github.com/sxyazi/yazi.git"]) assert.ok(task.includes(said), said);
});

test("cloneRepo puts a repo where another machine has it, without a group", async () => {
  const io = fakeIo({ rules: [["Test-Path", ok("False")]] });
  const r = await cloneRepo(io, "D:\\P", company, null, "IM/QRCA/x");
  assert.deepEqual(r, { ok: true, path: "D:\\P\\IM\\QRCA\\x" });
});
