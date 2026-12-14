import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { branchName, folderName, issueOfBranch, parseRemote, pwshArgs, ghCommand, firstMessage, parseWorktrees } from "../mods/issue-start/naming.js";

test("branchName maps labels in priority order", () => {
  assert.equal(branchName({ number: 2, title: "Verify scripts/deploy.sh on a real Mac", labels: [{ name: "documentation" }, { name: "blocked" }] }),
    "docs/2-verify-scripts-deploy-sh-on-a-real-mac");
  assert.equal(branchName({ number: 7, title: "X", labels: [{ name: "enhancement" }, { name: "bug" }] }), "fix/7-x");
  assert.equal(branchName({ number: 8, title: "Add thing", labels: [] }), "chore/8-add-thing");
});
test("branchName falls back when the title has no ascii", () => {
  assert.equal(branchName({ number: 3, title: "修正中文標題", labels: [{ name: "bug" }] }), "fix/issue-3");
});
test("folderName matches the shipped worktree mod", () => {
  assert.equal(folderName("docs/2-verify-deploy"), "docs-2-verify-deploy");
  assert.equal(folderName("fix/issue-3"), "fix-issue-3");
});
test("issueOfBranch recognises all three shapes", () => {
  assert.equal(issueOfBranch("feat/12-add-x"), 12);
  assert.equal(issueOfBranch("fix/issue-12"), 12);
  assert.equal(issueOfBranch("issue-12"), 12);
  assert.equal(issueOfBranch("feat/add-12"), null);
  assert.equal(issueOfBranch("develop"), null);
});
test("parseRemote maps owners and the github-im alias", () => {
  assert.deepEqual(parseRemote("git@github.com:lms0016/herdr-steward.git"), { account: "lms0016", slug: "lms0016/herdr-steward" });
  assert.deepEqual(parseRemote("https://github.com/Intelligent-Memory-Limited/x.git"), { account: "IM-AlanLin", slug: "Intelligent-Memory-Limited/x" });
  assert.deepEqual(parseRemote("git@github-im:Intelligent-Memory-Limited/x.git"), { account: "IM-AlanLin", slug: "Intelligent-Memory-Limited/x" });
  assert.deepEqual(parseRemote("git@github-fleet-pull:lms0016/agent-fleet.git"), { account: "lms0016", slug: "lms0016/agent-fleet" });
  assert.equal(parseRemote("git@github.company.example:lms0016/x.git"), null);
  assert.deepEqual(parseRemote("ssh://git@github.com/lms0016/x"), { account: "lms0016", slug: "lms0016/x" });
  // IMSDSTC is a company org, but only the personal account can read it.
  assert.deepEqual(parseRemote("git@github.com:IMSDSTC/MatterhornL2L3.git"), { account: "lms0016", slug: "IMSDSTC/MatterhornL2L3" });
  assert.equal(parseRemote("git@github-im:IMSDSTC/x.git"), null);
  assert.equal(parseRemote("http://192.168.4.10/group/x.git"), null);
  assert.equal(parseRemote("git@github.com:someone-else/x.git"), null);
});
test("pwshArgs fetches the token inside the shell and quotes every argument", () => {
  const [a, b, script] = pwshArgs("lms0016", ["issue", "list", "--search", "it's $x; rm"]);
  assert.deepEqual([a, b], ["-NoProfile", "-Command"]);
  assert.equal(script,
    "$ErrorActionPreference = 'Stop'; $PSStyle.OutputRendering = 'PlainText'; [Console]::OutputEncoding = [Text.Encoding]::UTF8; " +
    "$env:GH_TOKEN = gh auth token -u 'lms0016'; if (-not $env:GH_TOKEN) { exit 1 }; " +
    "& gh 'issue' 'list' '--search' 'it''s $x; rm'; exit $LASTEXITCODE");
});
test("pwshArgs doubles curly single quotes too", () => {
  const [, , script] = pwshArgs("lms0016", ["x’; Write-Output PWNED; ‘", "‚‛"]);
  assert.ok(script.includes("'x’’; Write-Output PWNED; ‘‘'"));
  assert.ok(script.includes("'‚‚‛‛'"));
});
test("firstMessage is the fixed sentence", () => {
  assert.equal(firstMessage(5), "分析 issue #5：先讀 issue 內容和相關程式碼，提出做法，先不要動手改。");
});
test("parseWorktrees reads porcelain blocks", () => {
  const out = "worktree D:/r\nHEAD 1\nbranch refs/heads/develop\n\nworktree C:\\w\\r\\fix-issue-3\nHEAD 2\nbranch refs/heads/fix/issue-3\n\nworktree C:/w/d\nHEAD 3\ndetached\n";
  assert.deepEqual(parseWorktrees(out), [
    { path: "D:/r", branch: "develop" },
    { path: "C:/w/r/fix-issue-3", branch: "fix/issue-3" },
    { path: "C:/w/d", branch: null },
  ]);
});

test("ghCommand uses pwsh on Windows", () => {
  assert.deepEqual(ghCommand("windows", "lms0016", ["issue", "list"]), { cmd: "pwsh", args: pwshArgs("lms0016", ["issue", "list"]) });
});

test("ghCommand passes the account and gh's arguments to sh untouched", () => {
  const { cmd, args } = ghCommand("macos", "lms0016", ["issue", "list", "--search", "it's $x; rm"]);
  assert.equal(cmd, "/bin/sh");
  assert.deepEqual(args.slice(3), ["lms0016", "issue", "list", "--search", "it's $x; rm"]);
  assert.deepEqual(ghCommand("linux", "a", ["x"]), { cmd, args: [...args.slice(0, 3), "a", "x"] });
});

// Runs the real sh script against a stand-in gh, so the token handling is checked without GitHub.
test("ghCommand's sh script sets GH_TOKEN and stops when there is none", { skip: process.platform === "win32" }, () => {
  const fake = 'gh() { if [ "$1 $2" = "auth token" ]; then [ "$4" = good ] && echo tok; else printf "%s|" "$GH_TOKEN" "$@"; fi; }; ';
  const run = (account) => {
    const { args } = ghCommand("macos", account, ["api", "a b", "$HOME"]);
    // `exec gh` needs a program, so swap it for the function before running the script.
    return spawnSync("/bin/sh", ["-c", fake + args[1].replace("exec gh", "gh"), ...args.slice(2)], { encoding: "utf8" });
  };
  const good = run("good");
  assert.equal(good.status, 0);
  assert.equal(good.stdout, "tok|api|a b|$HOME|");
  const bad = run("bad");
  assert.notEqual(bad.status, 0);
  assert.equal(bad.stdout, "");
});
