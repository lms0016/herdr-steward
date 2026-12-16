import { test } from "node:test";
import assert from "node:assert/strict";
import { relOf, headingOf, mainOf, placeOf, arrange, noticeOf } from "../mods/steward-side/groups.js";

test("relOf starts after the first Projects folder", () => {
  assert.equal(relOf("D:\\Projects\\IM\\SFT-Flash\\StorageTestAgent"), "IM/SFT-Flash/StorageTestAgent");
  assert.equal(relOf("d:/projects/OSS/yazi/"), "OSS/yazi");
  assert.equal(relOf("/mount/seagate/Projects/SideProjects/agent-fleet"), "SideProjects/agent-fleet");
  assert.equal(relOf("D:\\Projects"), null);
  assert.equal(relOf("C:/Users/Alan/.herdr/worktrees/StorageTestAgent/x"), null);
  assert.equal(relOf(null), null);
});

test("headingOf is the outermost folder, Other when there is none", () => {
  assert.equal(headingOf("IM/SFT-Flash/StorageTestAgent"), "IM");
  assert.equal(headingOf("multi-dut"), "Other");
  assert.equal(headingOf(null), "Other");
});

test("mainOf handles plain, bare and submodule git folders", () => {
  assert.equal(mainOf("D:/Projects/OSS/yazi/.git"), "D:/Projects/OSS/yazi");
  assert.equal(mainOf("/p/app/.bare"), "/p/app");
  assert.equal(mainOf("/p/lib.git"), "/p/lib.git");
  assert.equal(mainOf("D:/Projects/IM/a/.git/modules/b"), "D:/Projects/IM/a");
});

test("placeOf prefers git, then memory, then the folder", () => {
  const wt = "C:/Users/Alan/.herdr/worktrees/StorageTestAgent/x";
  const main = "D:/Projects/IM/SFT-Flash/StorageTestAgent";
  const at = { rel: "IM/SFT-Flash/StorageTestAgent", known: true };
  assert.deepEqual(placeOf({ cwd: wt, git: { main } }), at);
  assert.deepEqual(placeOf({ cwd: wt, git: undefined, remembered: main }), at);
  assert.deepEqual(placeOf({ cwd: wt, git: undefined }), { rel: null, known: false });
  assert.deepEqual(placeOf({ cwd: "D:/Projects/SideProjects/new", git: undefined }), { rel: "SideProjects/new", known: true });
  assert.deepEqual(placeOf({ cwd: "C:/Temp", git: null, remembered: main }), { rel: null, known: true });
});

const sp = (i, name, machine, rel, more = {}) => ({
  i, rel, w: { id: `s${i}`, name, named: false, machine, ...more.w },
  g: rel ? { repo: `${machine}|${rel}`, linked: false, ...more.g } : null,
});
// "heading", then one line per row: depth, kind, name, label.
const show = (items) => arrange(items).flatMap((s) => [s.heading, ...s.rows.map((r) =>
  r.kind === "repo" ? `repo ${r.name}` : `${r.depth}${r.tree ? "t" : ""} ${r.item.w.name} ${r.label ?? "-"}`)]);

test("arrange sorts by folder path, hides empty headings, keeps Other last", () => {
  assert.deepEqual(show([
    sp(0, "temp", null, null), sp(1, "cicada", null, "OSS/cicada"),
    sp(2, "StorageTestHub", null, "IM/SFT-Flash/StorageTestHub"),
    sp(3, "Module-SPD-Tool", null, "IM/SFT-DRAM/Module-SPD-Tool"),
  ]), ["IM", "0 Module-SPD-Tool -", "0 StorageTestHub -", "OSS", "0 cicada -", "Other", "0 temp -"]);
});

test("a repo open on two machines gets one line and a child per space", () => {
  assert.deepEqual(show([
    sp(0, "herdr-steward", "local", "sideprojects/herdr-steward"),
    sp(1, "herdr-steward", null, "SideProjects/herdr-steward"),
  ]), ["SideProjects", "repo herdr-steward", "1 herdr-steward This computer", "1 herdr-steward local"]);
});

test("one machine stays one line each, labelled only when remote", () => {
  assert.deepEqual(show([
    sp(0, "peach", "home", "SideProjects/peach"), sp(1, "peach", "home", "SideProjects/peach"),
  ]), ["SideProjects", "0 peach home", "0 peach home"]);
});

test("a custom name is shown beside the machine", () => {
  const rows = show([sp(0, "a", null, "OSS/a"), sp(1, "docs", "c3", "OSS/a", { w: { named: true } })]);
  assert.deepEqual(rows, ["OSS", "repo a", "1 a This computer", "1 docs c3 · docs"]);
});

test("worktrees follow their checkout on the same machine; an orphan stands alone", () => {
  const wt = (i, name, machine, rel) => sp(i, name, machine, rel, { g: { linked: true } });
  assert.deepEqual(show([wt(0, "fix-1", null, "OSS/a"), sp(1, "a", null, "OSS/a")]),
    ["OSS", "0 a -", "0t fix-1 -"]);
  assert.deepEqual(show([wt(0, "fix-1", null, "OSS/a")]), ["OSS", "0 fix-1 -"]);
  assert.deepEqual(show([wt(0, "fix-1", "c3", "OSS/a"), sp(1, "a", "c3", "OSS/a"), sp(2, "a", null, "OSS/a")]),
    ["OSS", "repo a", "1 a This computer", "1 a c3", "2t fix-1 c3"]);
});

test("repos with one name in two folders stay apart", () => {
  assert.deepEqual(show([sp(0, "hub", null, "IM/Gitlab/hub"), sp(1, "hub", "c3", "IM/SFT-Flash/hub")]),
    ["IM", "0 hub -", "0 hub c3"]);
});

test("noticeOf is quiet for a healthy machine", () => {
  const up = { state: "connected", keeps_running_after_logout: null };
  assert.equal(noticeOf(up, "ready", null), null);
  assert.equal(noticeOf(up, "loading", null), "loading");
  assert.equal(noticeOf({ ...up, keeps_running_after_logout: false }, "ready", null), "logout");
  assert.equal(noticeOf({ state: "needs_login" }, "unavailable", null), "login");
  assert.equal(noticeOf({ state: "unreachable", why: "timeout" }, "unavailable", null), "offline");
  assert.equal(noticeOf({ state: "unreachable", why: 'a different core answers there ("x")' }, "unavailable", null), "rebuilt");
  assert.equal(noticeOf(undefined, undefined, { machine: {} }), "rebuilt");
});

test("a lone worktree beside another machine's checkout keeps its own name", () => {
  assert.deepEqual(show([sp(0, "a", null, "OSS/a"), sp(1, "fix-1", "c3", "OSS/a", { g: { linked: true } })]),
    ["OSS", "repo a", "1 a This computer", "1 fix-1 c3 · fix-1"]);
});

test("a worktree on another machine says which; one on this computer doesn't", () => {
  const items = (machine) => [sp(0, "a", machine, "OSS/a"), sp(1, "fix-1", machine, "OSS/a", { g: { linked: true } })];
  const label = (list) => arrange(list)[0].rows.find((r) => r.tree).label;
  assert.equal(label(items("home")), "home");
  assert.equal(label(items(null)), null);
});
