import { test } from "node:test";
import assert from "node:assert/strict";
import { lineSpan, locationOf, samePath, isInside, pickAgent } from "../mods/steward-viewer/ask.js";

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
  assert.equal(samePath("C:\\r\\", "c:/r", "win32"), true);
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

test("pickAgent matches across letter case on darwin and win32", () => {
  const mac = one("t1", "/Users/a/projects/r");
  assert.equal(
    pickAgent("/Users/a/Projects/r/a.md", "/Users/a/Projects/r", mac, "darwin"),
    "t1");
  const win = one("t2", "C:\\r\\");
  assert.equal(pickAgent("C:\\R\\a.md", "c:/r", win, "win32"), "t2");
  assert.equal(pickAgent("/R/a.md", "/R", one("t3", "/r"), "linux"), null);
});
