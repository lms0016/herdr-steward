import { test } from "node:test";
import assert from "node:assert/strict";
import { viewOf, contentOf, MAX_CHARS } from "../mods/steward-viewer/view.js";

test("viewOf renders Markdown and shows everything else as code with its language", () => {
  assert.deepEqual(viewOf("/r/README.md"), { markdown: true, language: "markdown" });
  assert.deepEqual(viewOf("/r/notes.MARKDOWN"), { markdown: true, language: "markdown" });
  assert.deepEqual(viewOf("D:\\r\\a.tsx"), { markdown: false, language: "js" });
  assert.deepEqual(viewOf("/r/x.py"), { markdown: false, language: "py" });
  assert.deepEqual(viewOf("/r/Makefile"), { markdown: false, language: "txt" });
  assert.deepEqual(viewOf("/r/.v1.d/file"), { markdown: false, language: "txt" });
});

test("contentOf explains a missing or binary file instead of showing it", () => {
  assert.deepEqual(contentOf(null), { error: "This file is no longer available" });
  assert.deepEqual(contentOf("a\0b"), { error: "Binary file · no preview" });
});

test("contentOf cuts a very large file and says so", () => {
  const big = "x".repeat(MAX_CHARS + 10);
  const r = contentOf(big);
  assert.equal(r.text.length, MAX_CHARS + "\n… (file truncated)".length);
  assert.ok(r.text.endsWith("… (file truncated)"));
  assert.deepEqual(contentOf("hi"), { text: "hi" });
});
