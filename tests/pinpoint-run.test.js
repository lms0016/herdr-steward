import { test } from "node:test";
import assert from "node:assert/strict";
import { runSafe } from "../mods/pinpoint/run.js";

test("runSafe passes through a normal result", async () => {
  const r = await runSafe(async () => ({ code: 0, stdout: "ok", stderr: "" }), "herdr-app", ["status"]);
  assert.deepEqual(r, { code: 0, stdout: "ok", stderr: "" });
});

test("runSafe turns a rejection into a failed result", async () => {
  const r = await runSafe(async () => { throw new Error("program not found"); }, "herdr-app", ["shot", "x.png"]);
  assert.equal(r.code, -1);
  assert.equal(r.stdout, "");
  assert.match(r.stderr, /program not found/);
});
