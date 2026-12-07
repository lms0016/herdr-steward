import { test } from "node:test";
import assert from "node:assert/strict";
import { shotName, parseStatus, locatorText, needsDialog } from "../mods/pinpoint/format.js";

test("shotName pads every field", () => {
  assert.equal(shotName(new Date(2026, 0, 2, 3, 4, 5)), "2026-01-02-030405.png");
});

test("parseStatus reads layout and overlays", () => {
  const s = parseStatus(JSON.stringify({ layout: "main", overlays: ["settings", "toast"] }));
  assert.deepEqual(s, { layout: "main", overlays: ["settings", "toast"] });
});

test("parseStatus leaves out pinpoint itself", () => {
  const s = parseStatus(JSON.stringify({ layout: "main", overlays: ["frame-welcome", "pinpoint"] }));
  assert.deepEqual(s.overlays, ["frame-welcome"]);
});

test("parseStatus survives bad output", () => {
  assert.deepEqual(parseStatus("not json"), { layout: "unknown", overlays: [] });
});

test("locatorText rounds coordinates and includes zoom", () => {
  const t = locatorText({ layout: "main", x: 812.4, y: 63.6, width: 1600, height: 900, zoom: 1.2, overlays: [], shot: "C:\\a b\\s.png" });
  assert.equal(t,
    "[pinpoint] layout=main | at=(812,64) | window=1600x900 | zoom=1.2 | overlays=none\n" +
    "shot=C:\\a b\\s.png");
});

test("locatorText lists overlays", () => {
  const t = locatorText({ layout: "main", x: 0, y: 0, width: 10, height: 10, zoom: 1, overlays: ["settings", "toast"], shot: "s.png" });
  assert.match(t, /overlays=settings,toast/);
});

test("locatorText rounds float noise in zoom", () => {
  const t = locatorText({ layout: "main", x: 0, y: 0, width: 10, height: 10, zoom: 1.2000000476837158, overlays: [], shot: "s.png" });
  assert.match(t, /\| zoom=1\.2 \|/);
});

test("needsDialog is false with nothing else open", () => {
  assert.equal(needsDialog([]), false);
});

test("needsDialog ignores toasts", () => {
  assert.equal(needsDialog(["toast", "toast"]), false);
});

test("needsDialog is true when a dialog is open", () => {
  assert.equal(needsDialog(["frame-settings"]), true);
});
