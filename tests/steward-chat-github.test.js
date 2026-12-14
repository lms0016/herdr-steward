import { test } from "node:test";
import assert from "node:assert/strict";
import * as chat from "../mods/steward-chat/github.js";
import * as status from "../mods/steward-status/github.js";

// steward-chat keeps its own copy of these (Herdr will not load across mod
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

test("parseRemote matches steward-status for every remote shape", () => {
  for (const url of REMOTES) assert.deepEqual(chat.parseRemote(url), status.parseRemote(url), url);
});

test("ghCommand matches steward-status", () => {
  for (const platform of ["windows", "macos", "linux"]) {
    assert.deepEqual(chat.ghCommand(platform, "lms0016", ["repo", "view"]), status.ghCommand(platform, "lms0016", ["repo", "view"]), platform);
  }
});

test("pwshArgs matches steward-status", () => {
  const args = ["repo", "view", "o/r", "--json", "issues"];
  assert.deepEqual(chat.pwshArgs("lms0016", args), status.pwshArgs("lms0016", args));
  assert.deepEqual(chat.pwshArgs("it’s", ["a'b"]), status.pwshArgs("it’s", ["a'b"]));
});

test("issueArgs builds gh issue create with the repo, title and body", () => {
  assert.deepEqual(chat.issueArgs("o/r", "Fix login", "Steps:\n1. open"), [
    "issue",
    "create",
    "--repo",
    "o/r",
    "--title",
    "Fix login",
    "--body",
    "Steps:\n1. open",
  ]);
});

test("issueNumber reads the number from the URL gh prints", () => {
  assert.equal(chat.issueNumber("https://github.com/o/r/issues/12\n"), 12);
});

test("issueNumber returns null when no issue URL is printed", () => {
  assert.equal(chat.issueNumber(""), null);
  assert.equal(chat.issueNumber("error: could not create issue\n"), null);
  assert.equal(chat.issueNumber("https://github.com/o/r/pull/12\n"), null);
});
