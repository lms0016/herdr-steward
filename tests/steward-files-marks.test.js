import { test } from "node:test";
import assert from "node:assert/strict";
import { repoPlace, statusMarks } from "../mods/steward-files/marks.js";

const z = (...entries) => entries.map(e => e + "\0").join("");

test("repoPlace reads the toplevel and the folder's prefix", () => {
  assert.deepEqual(repoPlace("D:/r\nmods/steward-files/\n"), { root: "D:/r", prefix: "mods/steward-files/" });
});

test("repoPlace gives an empty prefix at the repo root", () => {
  assert.deepEqual(repoPlace("D:/r\n\n"), { root: "D:/r", prefix: "" });
  assert.deepEqual(repoPlace("/r\n"), { root: "/r", prefix: "" });
});

test("repoPlace accepts CRLF output", () => {
  assert.deepEqual(repoPlace("D:/r\r\nmods/\r\n"), { root: "D:/r", prefix: "mods/" });
});

test("statusMarks keys marks by the path the panel shows, whatever the folder's spelling", () => {
  // The panel's folder can be D:\r, d:\r or D:/r; the keys never include it.
  const marks = statusMarks(z(" M README.md", "?? new.txt", "A  a/b.js", " D gone.md", "UU both.js"), "", 5000);
  assert.deepEqual(marks, { "README.md": "M", "new.txt": "A", "a/b.js": "A", "gone.md": "D", "both.js": "U" });
});

test("statusMarks keeps only entries under the folder and strips its prefix", () => {
  const marks = statusMarks(z(" M README.md", " M mods/x/main.js", "?? mods/x/sub/n.txt", " M mods/xy/other.js"), "mods/x/", 5000);
  assert.deepEqual(marks, { "main.js": "M", "sub/n.txt": "A" });
});

test("statusMarks keeps spaces and non-ASCII names as git wrote them", () => {
  assert.deepEqual(statusMarks(z("?? my file.txt", " M 文件.md"), "", 5000), { "my file.txt": "A", "文件.md": "M" });
});

test("statusMarks reads at most the given number of entries", () => {
  assert.deepEqual(statusMarks(z(" M a", " M b", " M c"), "", 2), { a: "M", b: "M" });
});
