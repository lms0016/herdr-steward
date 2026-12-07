import { test } from "node:test";
import assert from "node:assert/strict";
import { lineSpan, locationOf, samePath, isInside, pickAgent, findAgent, keepRange } from "../mods/steward-viewer/ask.js";

test("lineSpan counts lines from 1 and ignores a trailing newline", () => {
  const t = "a\nbb\nccc\n";
  assert.deepEqual(lineSpan(t, 0, 1), { from: 1, to: 1 });
  assert.deepEqual(lineSpan(t, 2, 7), { from: 2, to: 3 });
  // "bb\n", as a triple-click selects it
  assert.deepEqual(lineSpan(t, 2, 5), { from: 2, to: 2 });
});

test("locationOf writes one line with a trailing space", () => {
  assert.equal(locationOf("/r/a.md", "a\nb\nc", 0, 3), "/r/a.md:1-2 ");
  assert.equal(locationOf("/r/a.md", "a\nb", 2, 3), "/r/a.md:2 ");
});

test("samePath and isInside normalize separators and trailing slashes", () => {
  assert.equal(samePath("C:\\r\\", "c:/r", "windows"), true);
  assert.equal(samePath("/R", "/r", "linux"), false);
  assert.equal(isInside("/r/a/b", "/r/a/", "linux"), true);
  assert.equal(isInside("/r/a", "/r/a", "linux"), true);
  assert.equal(isInside("/r/ab", "/r/a", "linux"), false);
});

const one = (address, cwd, focused = false) =>
  [{ address, cwd, focused, seq: 1 }];

test("pickAgent does not treat a name prefix as a parent", () => {
  const c = one("t1", "/r/app");
  assert.equal(pickAgent("/r/app2/x.md", "/r/app2", c, "linux"), null);
});

test("pickAgent prefers the deepest folder, then focus, then seq", () => {
  const c = [
    { address: "t1", cwd: "/r", focused: true, seq: 9 },
    { address: "t2", cwd: "/r/.worktrees/x", focused: false, seq: 1 },
    { address: "t3", cwd: "/r/.worktrees/x", focused: false, seq: 5 },
  ];
  const f = "/r/.worktrees/x/docs/p.md", root = "/r/.worktrees/x";
  assert.equal(pickAgent(f, root, c, "linux"), "t3");
  c[1].focused = true;
  assert.equal(pickAgent(f, root, c, "linux"), "t2");
});

test("pickAgent ignores agents outside the git root, e.g. in home", () => {
  const c = one("t1", "/home/u", true);
  assert.equal(pickAgent("/home/u/r/a.md", "/home/u/r", c, "linux"), null);
});

test("pickAgent matches across letter case on macos and windows", () => {
  const mac = one("t1", "/Users/a/projects/r");
  assert.equal(
    pickAgent("/Users/a/Projects/r/a.md", "/Users/a/Projects/r", mac, "macos"),
    "t1");
  const win = one("t2", "C:\\r\\");
  assert.equal(pickAgent("C:\\R\\a.md", "c:/r", win, "windows"), "t2");
  assert.equal(pickAgent("/R/a.md", "/R", one("t3", "/r"), "linux"), null);
});

// A fake io: git root per folder, hc results per address, and a log of calls.
function fakeIo({ root, agents, cwd, gitCode = 0 }) {
  const calls = { exec: [], hc: [] };
  return {
    calls,
    agents: () => agents,
    exec: async (cmd, args, opts) => {
      calls.exec.push([cmd, args, opts]);
      return { code: gitCode, stdout: gitCode === 0 ? root + "\n" : "" };
    },
    hc: async (args) => {
      calls.hc.push(args);
      const c = cwd[args[1]];
      if (c instanceof Error) throw c;
      return { code: 0, stdout: JSON.stringify({ foreground: { cwd: c } }) };
    },
  };
}
const ag = (address, space, tab) => ({ address, space, tab, focused: false, seq: 1 });

test("findAgent returns the agent working in the file's worktree", async () => {
  const io = fakeIo({
    root: "/r/.wt/x",
    agents: [ag("t1", "s1", "a"), ag("t2", "s2", "b")],
    cwd: { t1: "/r", t2: "/r/.wt/x" },
  });
  const r = await findAgent(io, "/r/.wt/x/docs/p.md", null, "linux");
  assert.deepEqual(r, { address: "t2", space: "s2", tab: "b" });
  assert.deepEqual(io.calls.exec,
    [["git", ["rev-parse", "--show-toplevel"], { cwd: "/r/.wt/x/docs", on: null }]]);
});

test("findAgent returns null when the file is not in git", async () => {
  const io = fakeIo({ root: "", gitCode: 128, agents: [ag("t1", "s", "t")], cwd: { t1: "/r" } });
  assert.equal(await findAgent(io, "/r/a.md", null, "linux"), null);
  assert.deepEqual(io.calls.hc, []);
});

test("findAgent skips agents hc cannot describe", async () => {
  const io = fakeIo({
    root: "/r",
    agents: [ag("t1", "s", "a"), ag("t2", "s", "b")],
    cwd: { t1: new Error("gone"), t2: "/r" },
  });
  assert.deepEqual(await findAgent(io, "/r/a.md", null, "linux"),
    { address: "t2", space: "s", tab: "b" });
});

test("findAgent on a remote machine only looks at that machine", async () => {
  const io = fakeIo({
    root: "/srv/r",
    agents: [ag("t1", "s", "a"), ag("vps/t4", "vps/s", "vps/b")],
    cwd: { t1: "/srv/r", "vps/t4": "/srv/r" },
  });
  assert.deepEqual(await findAgent(io, "/srv/r/a.md", "vps", "linux"),
    { address: "vps/t4", space: "vps/s", tab: "vps/b" });
  assert.equal(io.calls.exec[0][2].on, "vps");
  assert.deepEqual(io.calls.hc, [["get", "vps/t4", "--json"]]);
});

test("keepRange keeps the last selection when a click elsewhere clears it", () => {
  const prev = { start: 3, end: 9 };
  assert.deepEqual(keepRange(null, { range: { start: 1, end: 4 }, text: "x" }), { start: 1, end: 4 });
  assert.deepEqual(keepRange(prev, null), prev);                       // cleared by the Ask click
  assert.deepEqual(keepRange(prev, { text: "x" }), prev);              // no source range
  assert.deepEqual(keepRange(prev, { range: { start: 5, end: 5 } }), prev);
});
