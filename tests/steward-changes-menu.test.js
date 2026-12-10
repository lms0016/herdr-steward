import { test } from "node:test";
import assert from "node:assert/strict";
import { menuItems, diffKey, fullPath, viewerTab } from "../mods/steward-changes/change-menu.js";
import { viewerTab as filesViewerTab } from "../mods/steward-files/file-menu.js";

test("menuItems offers the diff and the path", () => {
  assert.deepEqual(menuItems(), [
    { id: "diff", label: "Open diff in center" },
    { id: "copy", label: "Copy path" },
  ]);
});

test("fullPath joins the repo root and the changed path", () => {
  assert.equal(fullPath("D:/P/repo", "src/a b.js"), "D:/P/repo/src/a b.js");
  assert.equal(fullPath("/", "x"), "/x");
});

test("diffKey tells machines, repos and files apart", () => {
  assert.notEqual(diffKey(null, "/r", "a"), diffKey("c1", "/r", "a"));
  assert.notEqual(diffKey(null, "/r", "a"), diffKey(null, "/r", "b"));
  assert.equal(diffKey(null, "/r", "a"), diffKey(null, "/r", "a"));
});

// steward-changes keeps its own copy of viewerTab (Herdr will not load across
// mod folders). Same inputs must give the same answers in both.
test("viewerTab answers the same as steward-files' copy", () => {
  const tabs = [
    { id: "t1", name: "a.js", named: true },
    { id: "t2", name: "zsh", named: false },
    { id: "t3", name: "b.js", named: true },
  ];
  const all = new Set(["t1", "t2", "t3"]);
  const cases = [
    [tabs, { "s1/a.js": "k1" }, "s1", "k1", "a.js", all],
    [tabs, { "s1/a.js": "k1" }, "s1", "k2", "a.js", all],
    [tabs, { "s1/gone": "k9", "s2/x": "k8" }, "s1", "k3", "c.js", all],
    [[], {}, "s1", "k1", "a.js", new Set()],
    // t1 is named like the closed diff tab but holds no steward-diff pane.
    [tabs, { "s1/a.js": "k1", "s1/b.js": "k2" }, "s1", "k1", "a.js", new Set(["t3"])],
  ];
  for (const args of cases) {
    assert.deepEqual(viewerTab(...structuredClone(args)), filesViewerTab(...structuredClone(args)));
  }
});

test("viewerTab does not select a non-diff tab later named like a closed diff tab", () => {
  const tabs = [{ id: "t1", name: "a.js · diff", named: true }];
  const r = viewerTab(tabs, { "s1/a.js · diff": "k1" }, "s1", "k1", "a.js · diff", new Set());
  assert.deepEqual(r, { create: "a.js · diff (2)", known: { "s1/a.js · diff (2)": "k1" } });
});
