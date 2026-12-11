import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { copilotHomePath, prepareCopilotHome } from "../mods/steward-chat/copilot-home.mjs";

function tmp(t) {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), "sc-chome-"));
  t.after(() => fs.rmSync(d, { recursive: true, force: true }));
  return d;
}

test("copilotHomePath defaults to ~/.steward-chat/copilot-home; the env var overrides", () => {
  assert.equal(copilotHomePath({}, "/h"), path.join("/h", ".steward-chat", "copilot-home"));
  assert.equal(copilotHomePath({ STEWARD_CHAT_COPILOT_HOME: "/x" }, "/h"), "/x");
});

test("prepareCopilotHome creates the folder and is idempotent", (t) => {
  const dir = path.join(tmp(t), "a", "home");
  prepareCopilotHome(dir);
  prepareCopilotHome(dir);
  assert.ok(fs.statSync(dir).isDirectory());
});

test("prepareCopilotHome removes hooks/ and trusted-folder keys, keeps the rest", (t) => {
  const dir = tmp(t);
  fs.mkdirSync(path.join(dir, "hooks"));
  fs.writeFileSync(path.join(dir, "hooks", "x.json"), "{}");
  fs.writeFileSync(
    path.join(dir, "config.json"),
    JSON.stringify({ model: "m", trusted_folders: ["D:/a"], trustedFolders: ["D:/b"] }),
  );
  fs.writeFileSync(path.join(dir, "keep.txt"), "k");
  prepareCopilotHome(dir);
  assert.ok(!fs.existsSync(path.join(dir, "hooks")));
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(dir, "config.json"), "utf8")), { model: "m" });
  assert.ok(fs.existsSync(path.join(dir, "keep.txt")));
});

test("prepareCopilotHome leaves a clean config.json untouched and tolerates a broken one", (t) => {
  const dir = tmp(t);
  fs.writeFileSync(path.join(dir, "config.json"), '{"model":"m"}');
  const before = fs.statSync(path.join(dir, "config.json")).mtimeMs;
  prepareCopilotHome(dir);
  assert.equal(fs.statSync(path.join(dir, "config.json")).mtimeMs, before);
  fs.writeFileSync(path.join(dir, "config.json"), "not json");
  assert.doesNotThrow(() => prepareCopilotHome(dir));
});
