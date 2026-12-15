import { test } from "node:test";
import assert from "node:assert/strict";
import { slugOf, destination, groupChoices, sameDir, mergeRepos, pwshArgs, ghCommand } from "../mods/repo-open/rules.js";
import * as issueStart from "../mods/issue-start/naming.js";

test("slugOf reads GitHub remotes in every form, lower-cased", () => {
  assert.equal(slugOf("git@github-im:Intelligent-Memory-Limited/DragonLite.git"), "intelligent-memory-limited/dragonlite");
  assert.equal(slugOf("https://github.com/lms0016/herdr-steward"), "lms0016/herdr-steward");
  assert.equal(slugOf("git@github.com:lms0016/dotfiles.git\n"), "lms0016/dotfiles");
  assert.equal(slugOf("ssh://git@github.com/IMSDSTC/MatterhornL1.git"), "imsdstc/matterhornl1");
  assert.equal(slugOf("git@github-fleet-pull:lms0016/agent-fleet.git"), "lms0016/agent-fleet");
  assert.equal(slugOf("git@github.company.example:lms0016/x.git"), null);
  assert.equal(slugOf("git@192.168.4.10:imframework/common.git"), null);
  assert.equal(slugOf(""), null);
  assert.equal(slugOf(null), null);
});

test("destination routes company repos to IM\\<group> over github-im", () => {
  assert.deepEqual(destination("D:\\Projects", "Intelligent-Memory-Limited", "foo", "SFT-Flash"),
    { path: "D:\\Projects\\IM\\SFT-Flash\\foo", url: "git@github-im:Intelligent-Memory-Limited/foo.git", needsGroup: true });
  assert.deepEqual(destination("D:\\Projects", "IM-AlanLin", "x", null),
    { path: null, url: "git@github-im:IM-AlanLin/x.git", needsGroup: true });
});

test("destination routes IMSDSTC to SDSTC and the rest to SideProjects", () => {
  assert.deepEqual(destination("D:\\Projects", "IMSDSTC", "MatterhornL1", null),
    { path: "D:\\Projects\\SDSTC\\MatterhornL1", url: "git@github.com:IMSDSTC/MatterhornL1.git", needsGroup: false });
  assert.deepEqual(destination("D:\\Projects\\", "lf2nick", "lioncrew-sniper", "QRCA"),
    { path: "D:\\Projects\\SideProjects\\lioncrew-sniper", url: "git@github.com:lf2nick/lioncrew-sniper.git", needsGroup: false });
});

test("groupChoices drops Gitlab, Mail and dot folders and sorts", () => {
  assert.deepEqual(groupChoices(["SFT-Flash", "gitlab", "Mail", ".claude", "FAE", "playground"]), ["FAE", "playground", "SFT-Flash"]);
  assert.deepEqual(groupChoices([]), []);
});

test("sameDir ignores case, slash direction and trailing slashes", () => {
  assert.ok(sameDir("D:\\Projects\\X\\", "d:/projects/x"));
  assert.ok(!sameDir("D:\\Projects\\X", "D:\\Projects\\X2"));
  assert.ok(!sameDir(null, "D:\\Projects"));
});

test("mergeRepos keeps one entry per repo across accounts, newest push wins, newest first", () => {
  const merged = mergeRepos([
    { account: "lms0016", repos: [
      { full_name: "Intelligent-Memory-Limited/DragonLite", owner: { login: "Intelligent-Memory-Limited" }, name: "DragonLite", pushed_at: "2026-01-01T00:00:00Z" },
      { full_name: "lms0016/a", owner: { login: "lms0016" }, name: "a", pushed_at: "2026-03-01T00:00:00Z" },
    ] },
    { account: "IM-AlanLin", repos: [
      { full_name: "Intelligent-Memory-Limited/DragonLite", owner: { login: "Intelligent-Memory-Limited" }, name: "DragonLite", pushed_at: "2026-05-01T00:00:00Z" },
    ] },
  ]);
  assert.deepEqual(merged, [
    { slug: "intelligent-memory-limited/dragonlite", owner: "Intelligent-Memory-Limited", name: "DragonLite", pushedAt: "2026-05-01T00:00:00Z" },
    { slug: "lms0016/a", owner: "lms0016", name: "a", pushedAt: "2026-03-01T00:00:00Z" },
  ]);
});

test("pwshArgs is the same as issue-start's copy", () => {
  const args = ["api", "user/repos?affiliation=owner&per_page=100", "--paginate"];
  assert.deepEqual(pwshArgs("IM-AlanLin", args), issueStart.pwshArgs("IM-AlanLin", args));
});

test("ghCommand is the same as issue-start's copy", () => {
  for (const platform of ["windows", "macos", "linux"]) {
    assert.deepEqual(ghCommand(platform, "IM-AlanLin", ["api", "x"]), issueStart.ghCommand(platform, "IM-AlanLin", ["api", "x"]), platform);
  }
});

test("destination uses forward slashes under a macOS root", () => {
  assert.deepEqual(destination("/Users/a/Projects/", "lms0016", "x"), {
    path: "/Users/a/Projects/SideProjects/x", url: "git@github.com:lms0016/x.git", needsGroup: false,
  });
  assert.equal(destination("/Users/a/Projects", "Intelligent-Memory-Limited", "y", "FAE").path, "/Users/a/Projects/IM/FAE/y");
  assert.equal(destination("/Users/a/Projects", "IMSDSTC", "z").path, "/Users/a/Projects/SDSTC/z");
});

test("destination keeps the other machine's folder and still rebuilds the URL", () => {
  assert.deepEqual(destination("D:\\Projects", "Intelligent-Memory-Limited", "X", null, "IM/SFT-Flash/X"),
    { path: "D:\\Projects\\IM\\SFT-Flash\\X", url: "git@github-im:Intelligent-Memory-Limited/X.git", needsGroup: false });
});
