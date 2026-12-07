import { test } from "node:test";
import assert from "node:assert/strict";
import { folderFor } from "../mods/steward-files/place.js";

test("folderFor uses the pane's folder and remembers it for the space", () => {
  const last = new Map();
  assert.equal(folderFor({ space: "s1", paneCwd: "/r/a", spaceFolder: "" }, last), "/r/a");
  assert.equal(last.get("s1"), "/r/a");
});

test("folderFor keeps the space's last folder when a viewer pane without one has focus", () => {
  const last = new Map([["s1", "/r/a"]]);
  assert.equal(folderFor({ space: "s1", paneCwd: null, focusedCwd: null, spaceFolder: "/home" }, last), "/r/a");
});

test("folderFor falls back to the space folder when nothing was seen yet", () => {
  assert.equal(folderFor({ space: "s2", paneCwd: null, spaceFolder: "/home" }, new Map()), "/home");
});

test("folderFor does not carry one space's folder into another", () => {
  const last = new Map([["s1", "/r/a"]]);
  assert.equal(folderFor({ space: "s2", paneCwd: null, spaceFolder: "/x" }, last), "/x");
});
