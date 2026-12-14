import { test } from "node:test";
import assert from "node:assert/strict";
import * as status from "../mods/steward-status/github.js";
import * as issueStart from "../mods/issue-start/naming.js";

// steward-status keeps its own copy of these (Herdr will not load across mod
// folders). Same inputs must give the same answers in both.
const REMOTES = [
  "git@github.com:lms0016/herdr-steward.git",
  "https://github.com/lms0016/herdr-steward",
  "git@github-im:Intelligent-Memory-Limited/StorageTestAgent.git",
  "git@github-fleet-pull:lms0016/agent-fleet.git",
  "git@github.com:Intelligent-Memory-Limited/StorageTestAgent.git",
  "git@github-im:lms0016/x.git",
  "git@github.com:IMSDSTC/MatterhornL2L3.git",
  "git@github.com:someone-else/repo.git",
  "git@192.168.4.10:team/repo.git",
  "",
];

test("parseRemote matches issue-start for every remote shape", () => {
  for (const url of REMOTES) assert.deepEqual(status.parseRemote(url), issueStart.parseRemote(url), url);
});

test("ghCommand matches issue-start", () => {
  for (const platform of ["windows", "macos", "linux"]) {
    assert.deepEqual(status.ghCommand(platform, "lms0016", ["repo", "view"]), issueStart.ghCommand(platform, "lms0016", ["repo", "view"]), platform);
  }
});

test("pwshArgs matches issue-start", () => {
  const args = ["repo", "view", "o/r", "--json", "issues"];
  assert.deepEqual(status.pwshArgs("lms0016", args), issueStart.pwshArgs("lms0016", args));
  assert.deepEqual(status.pwshArgs("it’s", ["a'b"]), issueStart.pwshArgs("it’s", ["a'b"]));
});
