// Tests for mods/steward-chat/launch.js and names.js with a fake io and a fixed clock.

import { test } from "node:test";
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  STALE_MS,
  runnerName,
  runnerPath,
  checkNode,
  createDiscussion,
  ensureRunner,
  openChat,
  listDiscussions,
  startDiscussion,
  reopenDiscussion,
} from "../mods/steward-chat/launch.js";
import { memberNames, defaultScribe, folderName } from "../mods/steward-chat/names.js";

const NOW = 1_800_000_000_000;
const APP = "C:\\Users\\me\\.config\\herdr-app";
const RUNNER = "C:\\Users\\me\\.config\\herdr-app\\mods\\steward-chat\\runner.mjs";
const STATE_PATH = "D:\\work\\hub\\doc\\chat\\2026-12-11-topic.json";

function state(over = {}) {
  return {
    v: 1,
    id: "0123456789abcdef",
    title: "Topic",
    repo: "D:\\work\\hub",
    status: "running",
    runner: { id: null, beat: 0 },
    ...over,
  };
}

// A fake io recording every call. `exec` and `hc` answer from queues (default: code 0, "").
function fakeIo(over = {}) {
  const calls = [];
  const execQueue = over.execQueue ?? [];
  const hcQueue = over.hcQueue ?? [];
  let spaceList = over.spaces ?? [{ id: "s1", machine: null, folder: "D:\\work\\hub", tabs: [{ id: "tab1" }] }];
  const io = {
    platform: "windows",
    appHome: APP,
    now: () => NOW,
    wait: async () => {},
    calls,
    async exec(command, args, options) {
      calls.push(["exec", command, args, options]);
      const next = execQueue.shift();
      if (next instanceof Error) throw next;
      return next ?? { code: 0, stdout: "", stderr: "" };
    },
    async hc(args) {
      calls.push(["hc", args]);
      const next = hcQueue.shift();
      if (next instanceof Error) throw next;
      return next ?? { code: 0, stdout: "", stderr: "" };
    },
    run(name, args) {
      calls.push(["run", name, args]);
      if (name === "tab.new" && over.newTab !== null) {
        const id = over.newTab ?? "tab9";
        spaceList = spaceList.map((s) => (s.id === args.space ? { ...s, tabs: [...s.tabs, { id }] } : s));
      }
      return null;
    },
    spaces: () => spaceList,
    focused: () => over.focused ?? null,
    async readTextFile(p) {
      calls.push(["read", p]);
      return over.files?.[p] ?? null;
    },
  };
  return io;
}

const ok = (obj) => ({ code: 0, stdout: JSON.stringify(obj) + "\n", stderr: "" });

// ---------------------------------------------------------------- names

test("folderName takes the last segment of either separator", () => {
  assert.equal(folderName("D:\\work\\hub"), "hub");
  assert.equal(folderName("/Users/me/hub/"), "hub");
  assert.equal(folderName(""), "");
});

test("memberNames: folder, then folder-source, then a number", () => {
  const list = [
    { folder: "D:\\x\\sta", source: "claude" },
    { folder: "D:\\x\\hub", source: "claude" },
    { folder: "D:\\y\\hub", source: "claude" },
    { folder: "D:\\z\\hub", source: "claude" },
    { folder: "D:\\z\\hub", source: "agy" },
  ];
  assert.deepEqual(memberNames(list), ["sta", "hub", "hub-claude", "hub-claude-2", "hub-agy"]);
});

test("defaultScribe: first claude member, else first member", () => {
  assert.equal(defaultScribe([{ folder: "/a/x", source: "agy" }, { folder: "/a/y", source: "claude" }]), "y");
  assert.equal(defaultScribe([{ folder: "/a/x", source: "agy" }, { folder: "/a/y", source: "copilot" }]), "x");
  assert.equal(defaultScribe([]), null);
});

// ---------------------------------------------------------------- paths

test("runnerPath follows the app home's separator", () => {
  assert.equal(runnerPath(APP), RUNNER);
  assert.equal(runnerPath("/Users/me/.config/herdr-app/"), "/Users/me/.config/herdr-app/mods/steward-chat/runner.mjs");
});

test("runnerName is sc- and the first 8 characters of the id", () => {
  assert.equal(runnerName(state()), "sc-01234567");
});

// ---------------------------------------------------------------- ensureRunner

const WHERE = { space: "s1", tab: "tab9" };

test("ensureRunner does nothing while the beat is 10 s old", async () => {
  const io = fakeIo();
  const r = await ensureRunner(io, STATE_PATH, state({ runner: { id: "r", beat: NOW - 10_000 } }), WHERE);
  assert.equal(r.ok, true);
  assert.deepEqual(io.calls, []);
});

test("ensureRunner does nothing for an ended discussion, even with a stale beat", async () => {
  const io = fakeIo();
  const r = await ensureRunner(io, STATE_PATH, state({ status: "ended", runner: { id: null, beat: 0 } }), WHERE);
  assert.equal(r.ok, true);
  assert.deepEqual(io.calls, []);
});

test("ensureRunner restarts a runner whose beat is 31 s old", async () => {
  const io = fakeIo();
  const r = await ensureRunner(io, STATE_PATH, state({ runner: { id: "r", beat: NOW - 31_000 } }), WHERE);
  assert.equal(r.ok, true);
  assert.deepEqual(io.calls, [
    ["hc", ["kill", "sc-01234567"]],
    ["hc", ["rm", "sc-01234567"]],
    ["hc", [
      "run", "--bg", "--keep", "--no-parent", "--json",
      "--label", "herdr.space=s1", "--label", "herdr.tab=tab9",
      "--name", "sc-01234567", "--cwd", "D:\\work\\hub",
      "--", "node", RUNNER, "run", STATE_PATH,
    ]],
  ]);
  assert.ok(STALE_MS === 30_000);
});

test("ensureRunner ignores kill and rm failures", async () => {
  const io = fakeIo({ hcQueue: [new Error("no such terminal"), { code: 1, stdout: "", stderr: "not found" }] });
  const r = await ensureRunner(io, STATE_PATH, state(), WHERE);
  assert.equal(r.ok, true);
  assert.equal(io.calls.length, 3);
  assert.equal(io.calls[2][1][0], "run");
});

test("ensureRunner reports a failing hc run", async () => {
  const io = fakeIo({ hcQueue: [ok({}), ok({}), { code: 2, stdout: "", stderr: "name taken" }] });
  const r = await ensureRunner(io, STATE_PATH, state(), WHERE);
  assert.equal(r.ok, false);
  assert.match(r.error, /name taken/);
});

// ---------------------------------------------------------------- createDiscussion

test("createDiscussion passes members JSON, rounds, scribe and the opening message", async () => {
  const io = fakeIo({ execQueue: [ok({ state: STATE_PATH })] });
  const members = [
    { folder: "D:\\work\\hub", source: "claude" },
    { folder: "D:\\work\\sta", source: "copilot" },
  ];
  const r = await createDiscussion(io, { repo: "D:\\work\\hub", topic: " Topic ", members, rounds: 4, scribe: "hub", say: "go" });
  assert.deepEqual(r, { ok: true, state: STATE_PATH });
  const [kind, command, args, options] = io.calls[0];
  assert.equal(kind, "exec");
  assert.equal(command, "node");
  assert.deepEqual(args, [
    RUNNER, "new",
    "--repo", "D:\\work\\hub",
    "--topic", "Topic",
    "--members", JSON.stringify(members),
    "--rounds", "4",
    "--scribe", "hub",
    "--say", "go",
  ]);
  assert.equal(options.cwd, "D:\\work\\hub");
});

test("createDiscussion leaves out an empty opening message", async () => {
  const io = fakeIo({ execQueue: [ok({ state: STATE_PATH })] });
  await createDiscussion(io, { repo: "D:\\r", topic: "T", members: [{ folder: "D:\\r", source: "agy" }], rounds: 3, scribe: "r", say: "  " });
  const args = io.calls[0][2];
  assert.equal(args.includes("--say"), false);
  assert.deepEqual(args.slice(-4), ["--rounds", "3", "--scribe", "r"]);
});

test("createDiscussion reports the runner's error", async () => {
  const io = fakeIo({ execQueue: [{ code: 1, stdout: '{"error":"agy not found on PATH"}\n', stderr: "" }] });
  const r = await createDiscussion(io, { repo: "D:\\r", topic: "T", members: [{ folder: "D:\\r", source: "agy" }], rounds: 3, scribe: "r" });
  assert.deepEqual(r, { ok: false, error: "agy not found on PATH" });
});

test("createDiscussion refuses an empty topic or no members without running node", async () => {
  const io = fakeIo();
  assert.equal((await createDiscussion(io, { repo: "D:\\r", topic: " ", members: [{ folder: "D:\\r", source: "claude" }] })).ok, false);
  assert.equal((await createDiscussion(io, { repo: "D:\\r", topic: "T", members: [] })).ok, false);
  assert.deepEqual(io.calls, []);
});

// ---------------------------------------------------------------- openChat

test("openChat opens a steward-chat tab with the state and returns its id", async () => {
  const io = fakeIo();
  const r = await openChat(io, { space: "s1", title: "Topic", state: STATE_PATH });
  assert.deepEqual(io.calls, [
    ["run", "tab.new", { space: "s1", name: "💬 Topic", mod: "steward-chat", props: { state: STATE_PATH }, focus: true }],
  ]);
  assert.deepEqual(r, { ok: true, tab: "tab9" });
});

test("openChat falls back to the focused tab when no new tab shows up", async () => {
  const io = fakeIo({ newTab: null, focused: { space: "s1", tab: "tab7" } });
  const r = await openChat(io, { space: "s1", title: "Topic", state: STATE_PATH });
  assert.deepEqual(r, { ok: true, tab: "tab7" });
});

test("openChat reports when the tab cannot be found", async () => {
  const io = fakeIo({ newTab: null, focused: { space: "s1", tab: "tab1" } });
  const r = await openChat(io, { space: "s1", title: "Topic", state: STATE_PATH });
  assert.equal(r.ok, false);
});

// ---------------------------------------------------------------- whole flows

test("startDiscussion creates, opens the chat tab, then starts the runner labelled with it", async () => {
  const s = state();
  const io = fakeIo({ execQueue: [ok({ state: STATE_PATH })], files: { [STATE_PATH]: JSON.stringify(s) } });
  const form = { repo: "D:\\work\\hub", topic: "Topic", members: [{ folder: "D:\\work\\hub", source: "claude" }], rounds: 3, scribe: "hub" };
  const r = await startDiscussion(io, form, "s1");
  assert.deepEqual(r, { ok: true, state: STATE_PATH, tab: "tab9" });
  assert.deepEqual(io.calls.map((c) => c[0] === "hc" ? `hc ${c[1][0]}` : c[0] === "run" ? `run ${c[1]}` : c[0]),
    ["exec", "read", "run tab.new", "hc kill", "hc rm", "hc run"]);
  assert.ok(io.calls.at(-1)[1].includes("herdr.tab=tab9"));
});

test("reopenDiscussion of an ended discussion opens the tab and starts nothing", async () => {
  const io = fakeIo({ files: { [STATE_PATH]: JSON.stringify(state({ status: "ended" })) } });
  const r = await reopenDiscussion(io, STATE_PATH, "s1");
  assert.equal(r.ok, true);
  assert.deepEqual(io.calls.map((c) => c[0]), ["read", "run"]);
});

test("reopenDiscussion restarts a stale runner in the new tab", async () => {
  const io = fakeIo({ files: { [STATE_PATH]: JSON.stringify(state({ status: "paused" })) } });
  const r = await reopenDiscussion(io, STATE_PATH, "s1");
  assert.equal(r.ok, true);
  assert.deepEqual(io.calls.map((c) => c[0]), ["read", "run", "hc", "hc", "hc"]);
});

test("reopenDiscussion reports an unreadable state", async () => {
  const io = fakeIo();
  const r = await reopenDiscussion(io, STATE_PATH, "s1");
  assert.equal(r.ok, false);
  assert.deepEqual(io.calls.map((c) => c[0]), ["read"]);
});

// ---------------------------------------------------------------- checkNode

test("checkNode: a failing or missing node means node is required", async () => {
  assert.deepEqual(await checkNode(fakeIo({ execQueue: [{ code: 0, stdout: "v24.1.0\n", stderr: "" }] })), { ok: true, version: "v24.1.0" });
  assert.deepEqual(await checkNode(fakeIo({ execQueue: [new Error("program not found")] })), { ok: false, error: "node is required" });
  assert.deepEqual(await checkNode(fakeIo({ execQueue: [{ code: 1, stdout: "", stderr: "" }] })), { ok: false, error: "node is required" });
});

// ---------------------------------------------------------------- listDiscussions

test("listDiscussions parses the lister's output and tolerates garbage", async () => {
  const list = [{ title: "A", state: "D:\\r\\doc\\chat\\a.json", status: "ended", mtime: 2 }];
  const io = fakeIo({ execQueue: [ok(list), { code: 0, stdout: "not json", stderr: "" }] });
  assert.deepEqual(await listDiscussions(io, "D:\\r"), [{ title: "A", state: "D:\\r\\doc\\chat\\a.json", status: "ended" }]);
  assert.equal(io.calls[0][1], "node");
  assert.equal(io.calls[0][2].at(-1), "D:\\r");
  assert.deepEqual(await listDiscussions(io, "D:\\r"), []);
});

test("listDiscussions really reads doc/chat/*.json, newest first", async () => {
  const repo = fs.mkdtempSync(path.join(os.tmpdir(), "sc-launch-"));
  const dir = path.join(repo, "doc", "chat");
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, "old.json"), JSON.stringify({ title: "Old", status: "ended" }));
  fs.writeFileSync(path.join(dir, "new.json"), JSON.stringify({ title: "New", status: "running" }));
  fs.writeFileSync(path.join(dir, "broken.json"), "{");
  fs.writeFileSync(path.join(dir, "new.md"), "# x");
  fs.utimesSync(path.join(dir, "old.json"), new Date(1000), new Date(1000));
  const realIo = {
    exec: (command, args) => new Promise((resolve) => execFile(command === "node" ? process.execPath : command, args,
      (err, stdout, stderr) => resolve({ code: err ? (err.code ?? 1) : 0, stdout, stderr }))),
  };
  try {
    const list = await listDiscussions(realIo, repo);
    assert.deepEqual(list, [
      { title: "New", state: path.join(dir, "new.json"), status: "running" },
      { title: "Old", state: path.join(dir, "old.json"), status: "ended" },
    ]);
    assert.deepEqual(await listDiscussions(realIo, path.join(repo, "missing")), []);
  } finally {
    fs.rmSync(repo, { recursive: true, force: true });
  }
});

// ---------------------------------------------------------------- fix round 1

test("ensureRunner refuses to start without both labels", async () => {
  for (const where of [undefined, { space: "s1" }, { tab: "tab9" }]) {
    const io = fakeIo();
    const r = await ensureRunner(io, STATE_PATH, state(), where);
    assert.equal(r.ok, false);
    assert.deepEqual(io.calls, []);
  }
});

test("openChat with reuse 'name' selects an existing chat tab of the same name", async () => {
  const io = fakeIo({ spaces: [{ id: "s1", machine: null, folder: "D:\\work\\hub", tabs: [{ id: "tab1", name: "1" }, { id: "tab5", name: "💬 Topic" }] }] });
  const r = await openChat(io, { space: "s1", title: "Topic", state: STATE_PATH, reuse: "name" });
  assert.deepEqual(r, { ok: true, tab: "tab5" });
  assert.deepEqual(io.calls, [["run", "tab.select", { id: "tab5" }]]);
});

test("reopenDiscussion of a live discussion selects its tab and starts nothing", async () => {
  const io = fakeIo({
    spaces: [{ id: "s1", machine: null, folder: "D:\\work\\hub", tabs: [{ id: "tab5", name: "💬 Topic" }] }],
    files: { [STATE_PATH]: JSON.stringify(state({ runner: { id: "r", beat: NOW - 2000 } })) },
  });
  const r = await reopenDiscussion(io, STATE_PATH, "s1");
  assert.deepEqual(r, { ok: true, state: STATE_PATH, tab: "tab5" });
  assert.deepEqual(io.calls.map((c) => c[0] === "run" ? `run ${c[1]}` : c[0]), ["read", "run tab.select"]);
});

test("startDiscussion keeps the state path when the runner fails, so a retry can reopen it", async () => {
  const io = fakeIo({
    execQueue: [ok({ state: STATE_PATH })],
    hcQueue: [ok({}), ok({}), { code: 1, stdout: "", stderr: "boom" }],
    files: { [STATE_PATH]: JSON.stringify(state()) },
  });
  const r = await startDiscussion(io, { repo: "D:\\work\\hub", topic: "Topic", members: [{ folder: "D:\\work\\hub", source: "claude" }], rounds: 3, scribe: "hub" }, "s1");
  assert.equal(r.ok, false);
  assert.equal(r.state, STATE_PATH);
  assert.match(r.error, /boom/);
});

test("startDiscussion keeps the state path when the chat tab cannot be found", async () => {
  const io = fakeIo({ newTab: null, execQueue: [ok({ state: STATE_PATH })], files: { [STATE_PATH]: JSON.stringify(state()) } });
  const r = await startDiscussion(io, { repo: "D:\\work\\hub", topic: "Topic", members: [{ folder: "D:\\work\\hub", source: "claude" }], rounds: 3, scribe: "hub" }, "s1");
  assert.equal(r.ok, false);
  assert.equal(r.state, STATE_PATH);
});

// ---------------------------------------------------------------- fix round 2

const SAME_TITLE = [{ id: "s1", machine: null, folder: "D:\\work\\hub", tabs: [{ id: "tab5", name: "💬 Topic" }] }];

test("openChat without reuse opens a new tab even when one has the same name", async () => {
  const io = fakeIo({ spaces: SAME_TITLE });
  const r = await openChat(io, { space: "s1", title: "Topic", state: STATE_PATH });
  assert.deepEqual(r, { ok: true, tab: "tab9" });
  assert.equal(io.calls[0][1], "tab.new");
});

test("a fresh start never takes over an open chat tab with the same title", async () => {
  const io = fakeIo({ spaces: SAME_TITLE, execQueue: [ok({ state: STATE_PATH })], files: { [STATE_PATH]: JSON.stringify(state()) } });
  const form = { repo: "D:\\work\\hub", topic: "Topic", members: [{ folder: "D:\\work\\hub", source: "claude" }], rounds: 3, scribe: "hub" };
  const r = await startDiscussion(io, form, "s1");
  assert.deepEqual(r, { ok: true, state: STATE_PATH, tab: "tab9" });
  assert.equal(io.calls.some((c) => c[0] === "run" && c[1] === "tab.select"), false);
  const run = io.calls.at(-1)[1];
  assert.ok(run.includes("herdr.tab=tab9"));
  assert.equal(run.includes("herdr.tab=tab5"), false);
});

test("reopenDiscussion with a known tab id selects that tab, not a same-named one", async () => {
  const io = fakeIo({
    spaces: [{ id: "s1", machine: null, folder: "D:\\work\\hub", tabs: [{ id: "tab5", name: "💬 Topic" }, { id: "tab6", name: "💬 Topic" }] }],
    files: { [STATE_PATH]: JSON.stringify(state({ runner: { id: "r", beat: NOW - 2000 } })) },
  });
  const r = await reopenDiscussion(io, STATE_PATH, "s1", "tab6");
  assert.deepEqual(r, { ok: true, state: STATE_PATH, tab: "tab6" });
  assert.deepEqual(io.calls.filter((c) => c[0] === "run"), [["run", "tab.select", { id: "tab6" }]]);
});

test("reopenDiscussion with a tab id that is gone opens a new tab", async () => {
  const io = fakeIo({ spaces: SAME_TITLE, files: { [STATE_PATH]: JSON.stringify(state({ status: "ended" })) } });
  const r = await reopenDiscussion(io, STATE_PATH, "s1", "tab-gone");
  assert.deepEqual(r, { ok: true, state: STATE_PATH, tab: "tab9" });
});

// ---------------------------------------------------------------- one launcher per discussion

const hcError = (kind, message) => JSON.stringify({ error: { hint: "pick another name, or kill the one holding it", kind, message } });

test("ensureRunner: name_taken means another launcher's runner is live, so ok", async () => {
  for (const r of [
    { code: 1, stdout: hcError("name_taken", "a live terminal is already named \"sc-01234567\"") + "\n", stderr: "" },
    { code: 1, stdout: "", stderr: hcError("name_taken", "a live terminal is already named \"sc-01234567\"") + "\n" },
  ]) {
    const io = fakeIo({ hcQueue: [ok({}), ok({}), r] });
    assert.deepEqual(await ensureRunner(io, STATE_PATH, state(), WHERE), { ok: true });
  }
});

test("ensureRunner shows only the message of an hc error object", async () => {
  for (const r of [
    { code: 1, stdout: hcError("bad_cwd", "no such folder") + "\n", stderr: "" },
    { code: 1, stdout: "", stderr: hcError("bad_cwd", "no such folder") + "\n" },
  ]) {
    const io = fakeIo({ hcQueue: [ok({}), ok({}), r] });
    assert.deepEqual(await ensureRunner(io, STATE_PATH, state(), WHERE), { ok: false, error: "no such folder" });
  }
});
