import { test } from "node:test";
import assert from "node:assert/strict";
import { findRoot, scan, listRepos, openFolder, cloneRepo } from "../mods/repo-open/flow.js";

const ok = (stdout = "") => ({ code: 0, stdout, stderr: "" });
const fail = (stderr = "boom") => ({ code: 1, stdout: "", stderr });

// rules: [substring of "cmd arg arg", result | Error]; first match wins, unmatched -> ok("").
function fakeIo({ rules = [], spaces = [] } = {}) {
  const calls = [];
  const runs = [];
  return {
    calls,
    runs,
    home: "C:\\Users\\a",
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
  });
  assert.ok(io.calls[0].line.includes("'D:\\Projects'"));
});

test("scan with one clone (pwsh collapses one-item arrays) still works", async () => {
  const out = JSON.stringify({ clones: { path: "D:\\P\\SideProjects\\a", url: "git@github.com:lms0016/a.git" }, groups: "FAE" });
  const r = await scan(fakeIo({ rules: [["pwsh", ok(out)]] }), "D:\\P");
  assert.deepEqual(r, { ok: true, clones: { "lms0016/a": "D:\\P\\SideProjects\\a" }, groups: ["FAE"] });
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
    { id: "remote", folder: "D:\\Projects\\x", machine: "home" },
    { id: "local", folder: "d:/projects/x/", machine: null },
  ] });
  openFolder(io, "D:\\Projects\\X");
  assert.deepEqual(io.runs, [{ name: "space.select", args: { id: "local" } }]);
});

test("openFolder makes a new space otherwise", () => {
  const io = fakeIo({ spaces: [{ id: "remote", folder: "D:\\Projects\\x", machine: "home" }] });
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
  assert.deepEqual(io.runs, [{ name: "space.new", args: { folder: "D:\\P\\IM\\SFT-Flash\\x", machine: "" } }]);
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
