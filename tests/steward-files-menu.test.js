import { test } from "node:test";
import assert from "node:assert/strict";
import { menuItems, revealCommand, revealError, localPath, viewerTab } from "../mods/steward-files/file-menu.js";

test("menuItems labels Reveal per platform", () => {
  assert.deepEqual(menuItems("macos", null).map((i) => i.label), ["Open in center", "Copy path", "Reveal in Finder"]);
  assert.deepEqual(menuItems("windows", null).map((i) => i.label), ["Open in center", "Copy path", "Reveal in File Explorer"]);
  assert.deepEqual(menuItems("linux", null).map((i) => i.label), ["Open in center", "Copy path", "Open containing folder"]);
  assert.deepEqual(menuItems("macos", null).map((i) => i.id), ["open", "copy", "reveal"]);
});

test("menuItems has no Reveal for a file on another machine", () => {
  assert.deepEqual(menuItems("macos", "c1").map((i) => i.id), ["open", "copy"]);
});

test("revealCommand per platform keeps the path as one argument", () => {
  assert.deepEqual(revealCommand("macos", "/Users/a/x y/ü.md"), { cmd: "open", args: ["-R", "/Users/a/x y/ü.md"] });
  assert.deepEqual(revealCommand("windows", "D:\\P\\x/a b.md"), { cmd: "explorer.exe", args: ["/select,D:\\P\\x\\a b.md"] });
  assert.deepEqual(revealCommand("linux", "/home/a/x y/f.md"), { cmd: "xdg-open", args: ["/home/a/x y"] });
});

test("revealCommand on Windows with WSL opens the file through the distribution's share", () => {
  assert.deepEqual(revealCommand("windows", "/home/a/x y/f.md", "Ubuntu-24.04"),
    { cmd: "explorer.exe", args: ["/select,\\\\wsl.localhost\\Ubuntu-24.04\\home\\a\\x y\\f.md"] });
});

test("revealError ignores explorer's exit code but reports other platforms' failures", () => {
  assert.equal(revealError("windows", { code: 1, stderr: "" }), null);
  assert.equal(revealError("macos", { code: 0, stderr: "" }), null);
  assert.equal(revealError("macos", { code: 1, stderr: "The file /x does not exist.\n" }), "The file /x does not exist.");
  assert.equal(revealError("linux", { code: 4, stderr: "" }), "Reveal failed (exit code 4)");
});

test("localPath uses backslashes only for a local Windows file outside WSL", () => {
  assert.equal(localPath("windows", undefined, null, "D:\\P\\r/mods/a.js"), "D:\\P\\r\\mods\\a.js");
  assert.equal(localPath("windows", undefined, null, "C:/w/r/mods/a.js"), "C:\\w\\r\\mods\\a.js");
  assert.equal(localPath("windows", "Ubuntu-24.04", null, "/home/a/r/a.js"), "/home/a/r/a.js");
  assert.equal(localPath("windows", undefined, "c1", "/srv/r/a.js"), "/srv/r/a.js");
  assert.equal(localPath("macos", undefined, null, "/Users/a/r/a.js"), "/Users/a/r/a.js");
});

const viewers = (...ids) => new Set(ids);

test("viewerTab selects the tab already showing the file", () => {
  const tabs = [{ id: "t1", name: "AGENTS.md", named: true }];
  const known = { "s1/AGENTS.md": "k1" };
  assert.deepEqual(viewerTab(tabs, known, "s1", "k1", "AGENTS.md", viewers("t1")), { select: "t1", known });
});

test("viewerTab creates a free name for a second file with the same name", () => {
  const tabs = [{ id: "t1", name: "README.md", named: true }];
  const r = viewerTab(tabs, { "s1/README.md": "a" }, "s1", "b", "README.md", viewers("t1"));
  assert.deepEqual(r, { create: "README.md (2)", known: { "s1/README.md": "a", "s1/README.md (2)": "b" } });
});

test("viewerTab forgets closed tabs of this space and keeps other spaces", () => {
  const known = { "s1/AGENTS.md": "k1", "s2/x.md": "k2" };
  const r = viewerTab([], known, "s1", "k1", "AGENTS.md", viewers());
  assert.deepEqual(r, { create: "AGENTS.md", known: { "s2/x.md": "k2", "s1/AGENTS.md": "k1" } });
});

test("viewerTab does not take over an unnamed tab or a terminal with the same name", () => {
  const tabs = [{ id: "t1", name: "AGENTS.md", named: false }];
  const r = viewerTab(tabs, { "s1/AGENTS.md": "k1" }, "s1", "k1", "AGENTS.md", viewers());
  assert.equal(r.create, "AGENTS.md (2)");
});

test("viewerTab does not select a non-viewer tab later named like a closed viewer tab", () => {
  // The viewer tab "AGENTS.md" was closed; a terminal tab was then renamed to "AGENTS.md".
  const tabs = [{ id: "t9", name: "AGENTS.md", named: true }];
  const r = viewerTab(tabs, { "s1/AGENTS.md": "k1" }, "s1", "k1", "AGENTS.md", viewers());
  assert.deepEqual(r, { create: "AGENTS.md (2)", known: { "s1/AGENTS.md (2)": "k1" } });
});
