import { test } from "node:test";
import assert from "node:assert/strict";
import { folderFor } from "../mods/steward-files/place.js";

test("folderFor uses the pane's folder and remembers it for the space", () => {
  const last = new Map();
  assert.deepEqual(folderFor({ space: "s1", paneCwd: "/r/a", spaceFolder: "", on: null }, last), { cwd: "/r/a", on: null });
  assert.deepEqual(last.get("s1"), { folder: "/r/a", on: null });
});

test("folderFor keeps the space's last folder when a viewer pane without one has focus", () => {
  const last = new Map([["s1", { folder: "/r/a", on: null }]]);
  assert.deepEqual(folderFor({ space: "s1", paneCwd: null, focusedCwd: null, spaceFolder: "/home", on: null }, last), { cwd: "/r/a", on: null });
});

test("folderFor keeps the machine of the last folder, not the focused pane's", () => {
  const last = new Map();
  // A remote terminal block in a local space gave the folder...
  folderFor({ space: "s1", paneCwd: null, focusedCwd: "/srv/x", spaceFolder: "/home", on: "c1" }, last);
  // ...then a local viewer tab takes focus: the folder still lives on c1.
  assert.deepEqual(folderFor({ space: "s1", paneCwd: null, focusedCwd: null, spaceFolder: "/home", on: null }, last), { cwd: "/srv/x", on: "c1" });
});

test("folderFor falls back to the space folder when nothing was seen yet", () => {
  assert.deepEqual(folderFor({ space: "s2", paneCwd: null, spaceFolder: "/home", on: "m" }, new Map()), { cwd: "/home", on: "m" });
});

test("folderFor does not carry one space's folder into another", () => {
  const last = new Map([["s1", { folder: "/r/a", on: null }]]);
  assert.deepEqual(folderFor({ space: "s2", paneCwd: null, spaceFolder: "/x", on: null }, last), { cwd: "/x", on: null });
});
