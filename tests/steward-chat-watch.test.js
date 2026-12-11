// Tests for mods/steward-chat/watch.js: status transitions, polling, finding the chat tab.

import { test } from "node:test";
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { transition, poll, POLL_SCRIPT, recordPathOf, findChatTab, shouldEnsure, ensureStep, RECHECK_MS, pollDue, ENDED_POLL_MS } from "../mods/steward-chat/watch.js";
import { STALE_MS, chatTabName } from "../mods/steward-chat/launch.js";

const NOW = 1_800_000_000_000;
const STATE_PATH = "D:\\work\\hub\\doc\\chat\\topic.json";

function state(over = {}) {
  return {
    title: "Topic",
    status: "running",
    turns: { round: 3, maxRounds: 3 },
    stuckReason: null,
    runner: { id: null, beat: 0 },
    ...over,
  };
}

// ---------------------------------------------------------------- transition

test("transition: running -> waiting asks for a ruling at the current round", () => {
  const n = transition(state(), state({ status: "waiting", turns: { round: 2, maxRounds: 2 } }));
  assert.equal(n.title, "Discussion paused at round 2: your ruling");
  assert.equal(n.body, "Topic");
});

test("transition: waiting -> concluding is not news", () => {
  assert.equal(transition(state({ status: "waiting" }), state({ status: "concluding" })), null);
});

test("transition: concluding -> ended says the conclusion is ready", () => {
  const n = transition(state({ status: "concluding" }), state({ status: "ended" }));
  assert.equal(n.title, "Discussion ended: conclusion ready");
  assert.equal(n.body, "Topic");
});

test("transition: running -> stuck names the member that failed twice", () => {
  const n = transition(state(), state({ status: "stuck", stuckReason: "hub-agy failed twice in a row: timed out" }));
  assert.equal(n.title, "Discussion stuck: hub-agy failed twice");
});

test("transition: stuck for another reason still reports it", () => {
  const n = transition(state(), state({ status: "stuck", stuckReason: "Files changed in D:\\x during hub's turn: a.txt" }));
  assert.equal(n.title, "Discussion stuck");
  assert.match(n.body, /Files changed/);
});

test("transition: the same status is not news", () => {
  assert.equal(transition(state({ status: "waiting" }), state({ status: "waiting" })), null);
  assert.equal(transition(state(), state()), null);
});

test("transition: opening an old discussion is not news", () => {
  assert.equal(transition(null, state({ status: "ended" })), null);
  assert.equal(transition(null, state({ status: "waiting" })), null);
});

test("transition: into paused or running is not news", () => {
  assert.equal(transition(state(), state({ status: "paused" })), null);
  assert.equal(transition(state({ status: "paused" }), state()), null);
});

// ---------------------------------------------------------------- paths

test("recordPathOf swaps .json for .md", () => {
  assert.equal(recordPathOf(STATE_PATH), "D:\\work\\hub\\doc\\chat\\topic.md");
  assert.equal(recordPathOf("/a/b/x.JSON"), "/a/b/x.md");
});

// ---------------------------------------------------------------- poll

function fakeExec(answers) {
  const calls = [];
  return {
    calls,
    async exec(cmd, args, opts) {
      calls.push([cmd, args, opts]);
      const a = answers.shift();
      if (a instanceof Error) throw a;
      return a;
    },
  };
}

const answer = (obj) => ({ code: 0, stdout: JSON.stringify(obj) + "\n", stderr: "" });

test("poll: first read takes the state and the record, passing -1 as the known size", async () => {
  const io = fakeExec([answer({ json: JSON.stringify(state()), size: 12, record: "# Topic\n" })]);
  const r = await poll(io, STATE_PATH, null);
  assert.deepEqual(r.state, state());
  assert.equal(r.record, "# Topic\n");
  assert.equal(r.size, 12);
  assert.equal(r.error, null);
  const [cmd, args] = io.calls[0];
  assert.equal(cmd, "node");
  assert.deepEqual(args, ["-e", POLL_SCRIPT, STATE_PATH, "D:\\work\\hub\\doc\\chat\\topic.md", "-1"]);
});

test("poll: an unchanged size keeps the record it had", async () => {
  const last = { state: state(), record: "# Topic\n", size: 12, error: null };
  const io = fakeExec([answer({ json: JSON.stringify(state({ status: "paused" })), size: 12 })]);
  const r = await poll(io, STATE_PATH, last);
  assert.equal(r.state.status, "paused");
  assert.equal(r.record, "# Topic\n");
  assert.equal(io.calls[0][1][4], "12");
});

test("poll: a failed or half-written read keeps the last good state", async () => {
  const last = { state: state(), record: "# Topic\n", size: 12, error: null };
  for (const bad of [new Error("spawn failed"), { code: 1, stdout: "", stderr: "boom" }, answer({ json: "{\"title\":", size: 12 })]) {
    const r = await poll(fakeExec([bad]), STATE_PATH, last);
    assert.deepEqual(r.state, last.state);
    assert.equal(r.record, last.record);
    assert.equal(r.size, 12);
    assert.ok(r.error);
  }
});

test("POLL_SCRIPT reads the state and only re-reads the record when its size changed", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "sc-watch-"));
  try {
    const json = path.join(dir, "t.json");
    const md = path.join(dir, "t.md");
    fs.writeFileSync(json, JSON.stringify(state()));
    fs.writeFileSync(md, "# T\n");
    const io = {
      exec: (cmd, args) =>
        new Promise((done) => execFile(process.execPath, args, (err, stdout, stderr) => done({ code: err ? 1 : 0, stdout, stderr }))),
    };
    const first = await poll(io, json, null);
    assert.equal(first.record, "# T\n");
    assert.equal(first.size, 4);
    const second = await poll(io, json, { ...first, record: "kept" });
    assert.equal(second.record, "kept");
    fs.appendFileSync(md, "\n## more\n");
    const third = await poll(io, json, second);
    assert.equal(third.record, "# T\n\n## more\n");
    fs.rmSync(md);
    const gone = await poll(io, json, third);
    assert.equal(gone.record, "");
    assert.equal(gone.error, null);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

// ---------------------------------------------------------------- chat tab

const SPACES = [
  { id: "s1", tabs: [{ id: "t1", name: "1" }, { id: "t2", name: chatTabName("Topic") }] },
  { id: "s2", tabs: [{ id: "t3", name: chatTabName("Topic") }, { id: "t4", name: "other" }] },
];

test("findChatTab keeps the tab it found while it exists", () => {
  assert.deepEqual(findChatTab(SPACES, null, "Topic", { space: "s2", tab: "t4" }), { space: "s2", tab: "t4" });
});

test("findChatTab prefers the focused tab when it carries the chat's name", () => {
  assert.deepEqual(findChatTab(SPACES, { space: "s2", tab: "t3" }, "Topic", null), { space: "s2", tab: "t3" });
});

test("findChatTab falls back to the first tab with the chat's name", () => {
  assert.deepEqual(findChatTab(SPACES, { space: "s1", tab: "t1" }, "Topic", { space: "s1", tab: "gone" }), { space: "s1", tab: "t2" });
});

test("findChatTab gives null when no tab carries the name", () => {
  assert.equal(findChatTab(SPACES, null, "Other", null), null);
});

// ---------------------------------------------------------------- shouldEnsure

test("shouldEnsure: only a stale, unended discussion, at most once per STALE_MS", () => {
  const stale = state({ runner: { beat: NOW - STALE_MS } });
  assert.equal(shouldEnsure(stale, NOW, 0), true);
  assert.equal(shouldEnsure(stale, NOW, NOW - 1000), false);
  assert.equal(shouldEnsure(stale, NOW, NOW - STALE_MS), true);
  assert.equal(shouldEnsure(state({ runner: { beat: NOW - 1000 } }), NOW, 0), false);
  assert.equal(shouldEnsure(state({ status: "ended" }), NOW, 0), false);
  assert.equal(shouldEnsure(null, NOW, 0), false);
});

// ---------------------------------------------------------------- pollDue

test("pollDue: every tick while live, every ENDED_POLL_MS once ended, always when forced", () => {
  assert.equal(pollDue(state(), NOW, NOW - 1000, false), true);
  assert.equal(pollDue(null, NOW, NOW - 1000, false), true);
  assert.equal(pollDue(state({ status: "ended" }), NOW, NOW - 3000, false), false);
  assert.equal(pollDue(state({ status: "ended" }), NOW, NOW - ENDED_POLL_MS, false), true);
  assert.equal(pollDue(state({ status: "ended" }), NOW, NOW - 3000, true), true);
});

test("shouldEnsure: a just-opened view (lastAttempt = its start) waits STALE_MS, even with beat 0", () => {
  const fresh = state({ runner: { id: null, beat: 0 } });
  assert.equal(shouldEnsure(fresh, NOW, NOW), false);
  assert.equal(shouldEnsure(fresh, NOW + STALE_MS - 1, NOW), false);
  assert.equal(shouldEnsure(fresh, NOW + STALE_MS, NOW), true);
});

// ---------------------------------------------------------------- ensureStep

test("ensureStep: a stale beat restarts only when it is still stale RECHECK_MS later", () => {
  assert.equal(RECHECK_MS, 6000);
  const stale = state({ runner: { beat: NOW - STALE_MS } });
  // First sighting (e.g. the first poll after the host slept): wait, do not restart.
  let s = ensureStep(stale, NOW, 0, null);
  assert.deepEqual(s, { go: false, staleSince: NOW });
  // Polled again too soon: still waiting.
  s = ensureStep(stale, NOW + 3000, 0, s.staleSince);
  assert.deepEqual(s, { go: false, staleSince: NOW });
  // Still stale RECHECK_MS later: restart.
  s = ensureStep(stale, NOW + RECHECK_MS, 0, s.staleSince);
  assert.deepEqual(s, { go: true, staleSince: null });
});

test("ensureStep: a runner that beats again (it slept with the host) is left alone", () => {
  const stale = state({ runner: { beat: NOW - STALE_MS - 60000 } });
  const s = ensureStep(stale, NOW, 0, null);
  assert.equal(s.go, false);
  const alive = state({ runner: { beat: NOW + 4000 } });
  assert.deepEqual(ensureStep(alive, NOW + RECHECK_MS, 0, s.staleSince), { go: false, staleSince: null });
});

test("ensureStep: keeps the just-opened grace and ignores ended discussions", () => {
  const fresh = state({ runner: { id: null, beat: 0 } });
  assert.deepEqual(ensureStep(fresh, NOW + STALE_MS - 1, NOW, null), { go: false, staleSince: null });
  const first = ensureStep(fresh, NOW + STALE_MS, NOW, null);
  assert.deepEqual(first, { go: false, staleSince: NOW + STALE_MS });
  assert.equal(ensureStep(fresh, NOW + STALE_MS + RECHECK_MS, NOW, first.staleSince).go, true);
  assert.deepEqual(ensureStep(state({ status: "ended" }), NOW, 0, NOW - RECHECK_MS), { go: false, staleSince: null });
});
