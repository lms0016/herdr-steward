import { test } from "node:test";
import assert from "node:assert/strict";
import { askMessage, registerMessage } from "../mods/repo-open/messages.js";

test("askMessage carries the words unchanged, on one line, with what Claude can't know", () => {
  const m = askMessage({ text: `做一個 "A & B" 工具\n$(whoami)`, root: "D:\\Projects",
    appHome: "C:/Users/a/.config/herdr-admin", platform: "windows", user: "a" });
  assert.ok(m.includes(`做一個 "A & B" 工具 $(whoami)`));
  assert.ok(!m.includes("\n"));
  for (const s of ["repos-tree.md", "OSS", "SideProjects", "HERDR_APP_HOME", "C:/Users/a/.config/herdr-admin",
    "herdr-app do space.new --folder", "icacls", "hc exec --on"]) assert.ok(m.includes(s), s);
  assert.ok(!askMessage({ text: "", root: "/Users/a/Projects", appHome: "/h", platform: "macos", user: "" }).includes("icacls"));
});

test("askMessage with nothing typed has Claude ask", () => {
  assert.match(askMessage({ text: "  ", root: "/p", appHome: "/h", platform: "macos", user: "" }), /還沒說要做什麼/);
});

test("registerMessage names the repo and its folder", () => {
  const m = registerMessage({ slug: "lms0016/a", path: "D:\\Projects\\SideProjects\\a" });
  for (const said of ["lms0016/a", "D:\\Projects\\SideProjects\\a", "repos-tree.md"]) assert.ok(m.includes(said), said);
});

test("askMessage leaves the owner command out without a user name", () => {
  assert.ok(!askMessage({ text: "x", root: "D:\\Projects", appHome: "/h", platform: "windows", user: "" }).includes("icacls"));
});

test("askMessage for a repo no machine has tells Claude to find its place", () => {
  const m = askMessage({ text: "", root: "/p", appHome: "/h", platform: "macos", user: "",
    entry: { rel: null, name: "B", url: "git@github-im:Intelligent-Memory-Limited/B.git" } });
  assert.ok(m.includes("git@github-im:Intelligent-Memory-Limited/B.git"));
  assert.match(m, /repos-tree\.md 裡別台放在哪/);
  assert.ok(!m.includes("null"));
});
