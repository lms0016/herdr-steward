// Unit tests for mods/steward-chat/proc.mjs: the member's environment and the git-status alarm.

import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { childEnv, gitStatus } from "../mods/steward-chat/proc.mjs";
import { memberCall } from "../mods/steward-chat/sources.js";

test("childEnv drops Claude Code markers; a call's unsetEnv and env apply", () => {
  const base = { PATH: "p", CLAUDECODE: "1", CLAUDE_CODE_X: "y", COPILOT_ALLOW_ALL: "true", copilot_allow_all: "1" };
  assert.deepEqual(childEnv(base), { PATH: "p", COPILOT_ALLOW_ALL: "true", copilot_allow_all: "1" });
  const copilot = childEnv(base, memberCall({ source: "copilot" }));
  // Windows names are case-insensitive: every spelling goes.
  assert.deepEqual(copilot, { PATH: "p" });
  assert.deepEqual(childEnv({ A: "1", B: "2" }, { env: { B: "3", C: "4" } }), { A: "1", B: "3", C: "4" });
  const claude = childEnv(base, memberCall({ source: "claude" }));
  assert.deepEqual(claude, { PATH: "p", COPILOT_ALLOW_ALL: "true", copilot_allow_all: "1" });
});

function repo(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "sc-proc-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }));
  spawnSync("git", ["init", "-q"], { cwd: dir });
  const put = (rel) => {
    const f = path.join(dir, ...rel.split("/"));
    fs.mkdirSync(path.dirname(f), { recursive: true });
    fs.writeFileSync(f, "x\n");
  };
  return { dir, put };
}

const paths = (st) => st.map((x) => x.slice(3)).sort();

test("gitStatus: the main repo is the member folder -> its doc/chat is ignored", (t) => {
  const r = repo(t);
  r.put("doc/chat/a.md");
  r.put("src/b.js");
  assert.deepEqual(paths(gitStatus(r.dir, r.dir)), ["src/b.js"]);
});

test("gitStatus: the main repo inside the member folder -> its doc/chat is ignored, the member's is not", (t) => {
  const r = repo(t);
  r.put("apps/hub/doc/chat/a.md");
  r.put("apps/hub/doc/chat/a.inbox/1.json");
  r.put("apps/hub/src/c.js");
  r.put("doc/chat/other.md");
  assert.deepEqual(paths(gitStatus(r.dir, path.join(r.dir, "apps", "hub"))), [
    "apps/hub/src/c.js",
    "doc/chat/other.md",
  ]);
});

test("gitStatus: the main repo outside the member folder -> the member's own doc/chat stays ignored", (t) => {
  const r = repo(t);
  r.put("sub/doc/chat/a.md");
  r.put("sub/d.js");
  const other = fs.mkdtempSync(path.join(os.tmpdir(), "sc-proc-main-"));
  t.after(() => fs.rmSync(other, { recursive: true, force: true }));
  assert.deepEqual(paths(gitStatus(path.join(r.dir, "sub"), other)), ["sub/d.js"]);
  assert.deepEqual(paths(gitStatus(path.join(r.dir, "sub"))), ["sub/d.js"]);
});

test("gitStatus: not a git repo -> null", (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "sc-proc-plain-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  assert.equal(gitStatus(dir, dir), null);
});
