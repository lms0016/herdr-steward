import { test } from "node:test";
import assert from "node:assert/strict";
import { sideBySide, hunkLines, addedLines, limitLines, counts, untab, MAX_LINES, MAX_LINE_CHARS } from "../mods/steward-diff/diff.js";

const line = (number, text, change) => ({ number, text, change });

test("sideBySide pairs removed lines with the added lines that follow them", () => {
  const rows = sideBySide([
    "@@ -10,4 +10,4 @@ fn",
    " keep",
    "-old a",
    "-old b",
    "+new a",
    " tail",
  ]);
  assert.deepEqual(rows, [
    { kind: "hunk", text: "@@ -10,4 +10,4 @@ fn" },
    { kind: "line", left: line(10, "keep", " "), right: line(10, "keep", " ") },
    { kind: "line", left: line(11, "old a", "-"), right: line(11, "new a", "+") },
    { kind: "line", left: line(12, "old b", "-"), right: null },
    { kind: "line", left: line(13, "tail", " "), right: line(12, "tail", " ") },
  ]);
});

test("sideBySide leaves the left side empty for pure additions", () => {
  const rows = sideBySide(["@@ -0,0 +1,2 @@", "+a", "+b"]);
  assert.deepEqual(rows.slice(1), [
    { kind: "line", left: null, right: line(1, "a", "+") },
    { kind: "line", left: null, right: line(2, "b", "+") },
  ]);
});

test("sideBySide starts a new block when a removal follows additions", () => {
  const rows = sideBySide(["@@ -1,2 +1,2 @@", "+x", "-y"]);
  assert.deepEqual(rows.slice(1), [
    { kind: "line", left: null, right: line(1, "x", "+") },
    { kind: "line", left: line(1, "y", "-"), right: null },
  ]);
});

test("sideBySide restarts numbering at each hunk and skips no-newline markers", () => {
  const rows = sideBySide(["@@ -1 +1 @@", "-a", "+b", "\\ No newline at end of file", "@@ -50,1 +60,1 @@", " z"]);
  assert.deepEqual(rows, [
    { kind: "hunk", text: "@@ -1 +1 @@" },
    { kind: "line", left: line(1, "a", "-"), right: line(1, "b", "+") },
    { kind: "hunk", text: "@@ -50,1 +60,1 @@" },
    { kind: "line", left: line(50, "z", " "), right: line(60, "z", " ") },
  ]);
});

test("sideBySide shows an empty line as a space so the row keeps its height", () => {
  const rows = sideBySide(["@@ -1 +1 @@", " "]);
  assert.equal(rows[1].left.text, " ");
});

test("untab pads tabs to the next 4-column stop", () => {
  assert.equal(untab("\tx"), "    x");
  assert.equal(untab("ab\tc"), "ab  c");
  assert.equal(untab("abcd\te"), "abcd    e");
});

test("hunkLines drops the git header and gives null when there is no hunk", () => {
  const out = "diff --git a/f b/f\nindex 1..2 100644\n--- a/f\n+++ b/f\n@@ -1 +1 @@\n-a\n+b\n";
  assert.deepEqual(hunkLines(out), ["@@ -1 +1 @@", "-a", "+b"]);
  assert.equal(hunkLines(""), null);
  assert.equal(hunkLines("diff --git a/f b/f\nBinary files a/f and b/f differ\n"), null);
});

test("addedLines turns a new file into one all-added hunk", () => {
  assert.deepEqual(addedLines("a\nb\n"), ["@@ -0,0 +1,2 @@", "+a", "+b"]);
  assert.deepEqual(addedLines("a"), ["@@ -0,0 +1,1 @@", "+a"]);
  assert.deepEqual(addedLines(""), []);
});

test("limitLines caps the line count and each line's length", () => {
  const many = Array.from({ length: MAX_LINES + 5 }, (_, i) => `+${i}`);
  const limited = limitLines(many);
  assert.equal(limited.lines.length, MAX_LINES);
  assert.equal(limited.cut, true);
  const long = limitLines(["+" + "x".repeat(MAX_LINE_CHARS + 10)]);
  assert.equal(long.cut, false);
  assert.ok(long.lines[0].endsWith("… (line truncated)"));
  assert.equal(long.lines[0].length, MAX_LINE_CHARS + "… (line truncated)".length);
});

test("counts adds up added and removed lines", () => {
  assert.deepEqual(counts(["@@ -1,2 +1,3 @@", " a", "-b", "+c", "+d"]), { add: 2, del: 1 });
});
