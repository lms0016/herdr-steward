// Tests for mods/steward-chat/chat-model.js: what the chat view shows for a state.

import { test } from "node:test";
import assert from "node:assert/strict";
import {
  PALETTE,
  roundText,
  statusText,
  chips,
  premiumText,
  colorOf,
  entryLabel,
  latest,
  controls,
  inboxArgs,
  runnerAnswer,
  todoRows,
  issuesText,
  conclusionBody,
  entryKeys,
  waitingHint,
  queuedItem,
  stillQueued,
  queuedLabel,
  noImages,
} from "../mods/steward-chat/chat-model.js";

function state(over = {}) {
  return {
    title: "Topic",
    status: "running",
    turns: { round: 2, maxRounds: 3 },
    members: [
      { name: "hub", source: "claude", folder: "D:\\w\\hub" },
      { name: "sta", source: "agy", folder: "D:\\w\\sta" },
      { name: "hub-copilot", source: "copilot", folder: "D:\\w\\hub" },
    ],
    speaking: null,
    premium: 0,
    todos: [],
    issues: [],
    ...over,
  };
}

test("roundText and statusText per status", () => {
  assert.equal(roundText(state()), "Round 2 / 3");
  assert.equal(statusText(state()), "");
  assert.equal(statusText(state({ status: "paused" })), "Paused");
  assert.equal(statusText(state({ status: "waiting", turns: { round: 3, maxRounds: 3 } })), "⏸ Round 3 / 3: your ruling");
  assert.equal(statusText(state({ status: "concluding" })), "Writing the conclusion…");
  assert.equal(statusText(state({ status: "stuck" })), "Stuck");
  assert.equal(statusText(state({ status: "ended" })), "✓ Ended");
});

test("chips: source label at member name, ● on the speaker, colors by order", () => {
  const c = chips(state({ speaking: "sta" }));
  assert.deepEqual(c.map((x) => x.text), ["Claude@hub", "Gemini@sta ●", "Copilot@hub-copilot"]);
  assert.deepEqual(c.map((x) => x.speaking), [false, true, false]);
  assert.deepEqual(c.map((x) => x.color), PALETTE.slice(0, 3));
});

test("premiumText only with a Copilot member", () => {
  assert.equal(premiumText(state({ premium: 4 })), "Copilot: 4 premium");
  assert.equal(premiumText(state({ members: [{ name: "hub", source: "claude" }] })), null);
});

test("colorOf: members by order, owner accent, notes dim, unknown foreground", () => {
  const s = state();
  assert.equal(colorOf(s, { kind: "member", who: "sta" }), PALETTE[1]);
  assert.equal(colorOf(s, { kind: "summary", who: "hub" }), PALETTE[0]);
  assert.equal(colorOf(s, { kind: "owner", who: "owner" }), "accent");
  assert.equal(colorOf(s, { kind: "decision", who: "owner" }), "accent");
  assert.equal(colorOf(s, { kind: "note", who: "runner" }), "dim");
  assert.equal(colorOf(s, { kind: "member", who: "gone" }), "foreground");
});

test("entryLabel names the owner and the entry kind", () => {
  assert.equal(entryLabel({ kind: "member", who: "hub" }), "hub");
  assert.equal(entryLabel({ kind: "owner", who: "owner" }), "You");
  assert.equal(entryLabel({ kind: "decision", who: "owner" }), "Your ruling");
  assert.equal(entryLabel({ kind: "summary", who: "hub" }), "Disagreements · hub");
  assert.equal(entryLabel({ kind: "conclusion", who: "hub" }), "Conclusion · hub");
});

test("latest finds the last entry of a kind", () => {
  const e = [{ kind: "summary", text: "a" }, { kind: "member" }, { kind: "summary", text: "b" }];
  assert.equal(latest(e, "summary").text, "b");
  assert.equal(latest(e, "conclusion"), null);
});

test("controls per status", () => {
  const ids = (s) => controls(s).buttons.map((b) => b.id);
  assert.deepEqual(ids("running"), ["pause", "end"]);
  assert.deepEqual(ids("paused"), ["resume", "end"]);
  assert.deepEqual(ids("stuck"), ["resume", "end"]);
  assert.deepEqual(ids("waiting"), ["decide", "more", "end"]);
  assert.deepEqual(controls("waiting").buttons.map((b) => b.label), ["Decide", "One more round", "End without ruling"]);
  assert.equal(controls("waiting").send, false);
  assert.equal(controls("running").send, true);
  assert.deepEqual(controls("ended"), { input: false, send: false, buttons: [] });
  assert.deepEqual(controls("concluding"), { input: false, send: false, buttons: [] });
});

test("inboxArgs keeps the text as one argv element", () => {
  assert.deepEqual(inboxArgs("r.mjs", "say", "s.json", "  a \"b\" & c  "), ["r.mjs", "say", "s.json", "a \"b\" & c"]);
  assert.deepEqual(inboxArgs("r.mjs", "pause", "s.json"), ["r.mjs", "pause", "s.json"]);
});

test("runnerAnswer reads the last JSON line or the error", () => {
  assert.deepEqual(runnerAnswer({ code: 0, stdout: "x\n{\"ok\":true}\n" }), { ok: true });
  assert.deepEqual(runnerAnswer({ code: 1, stdout: "{\"error\":\"the discussion has ended\"}\n" }), { error: "the discussion has ended" });
  assert.deepEqual(runnerAnswer({ code: 1, stdout: "", stderr: "boom\n" }), { error: "boom" });
  assert.deepEqual(runnerAnswer({ code: 2, stdout: "" }), { error: "runner exited with 2" });
});

test("todoRows joins to-dos with their issues", () => {
  const s = state({
    todos: [{ title: "A", repo: "hub", detail: "d" }, { title: "B", repo: "sta", detail: "" }, { title: "C", repo: "hub", detail: "" }],
    issues: [{ index: 0, number: 12, url: "https://github.com/o/hub/issues/12" }, { index: 2, pending: true }],
  });
  const rows = todoRows(s);
  assert.deepEqual(rows[0].issue, { number: 12, url: "https://github.com/o/hub/issues/12" });
  assert.equal(rows[1].issue, null);
  assert.equal(rows[1].pending, false);
  assert.equal(rows[2].pending, true);
  assert.equal(rows[2].issue, null);
});

test("issuesText: numbers, pending warnings, errors", () => {
  const t = issuesText({ issues: [{ index: 0, number: 12, url: "u" }], pending: [2], errors: [{ index: 1, error: "unknown repo: x" }] });
  assert.deepEqual(t.ok, ["To-do 1: #12 u"]);
  assert.deepEqual(t.warnings, ["To-do 3 may already exist on GitHub: check before retrying"]);
  assert.deepEqual(t.errors, ["To-do 2: unknown repo: x"]);
  assert.deepEqual(issuesText({ error: "running" }).errors, ["running"]);
});

test("conclusionBody drops the to-do section", () => {
  assert.equal(conclusionBody("已決定：\n\nA\n\n尚未解決：\n\nB\n\n待辦：\n\n- [ ] **T** (hub)"), "已決定：\n\nA\n\n尚未解決：\n\nB");
  assert.equal(conclusionBody("已決定：\n\nA"), "已決定：\n\nA");
});

test("entryLabel: member entries read <Source> @ <folder>", () => {
  const s = state();
  assert.equal(entryLabel({ kind: "member", who: "sta" }, s), "Gemini @ sta");
  assert.equal(entryLabel({ kind: "member", who: "hub-copilot" }, s), "Copilot @ hub");
  assert.equal(entryLabel({ kind: "member", who: "gone" }, s), "gone");
  assert.equal(entryLabel({ kind: "owner", who: "owner" }, s), "You");
  assert.equal(entryLabel({ kind: "note", who: "runner" }, s), "Note · runner");
});

test("entryKeys: content-stable and unique", () => {
  const a = { kind: "member", who: "hub", time: "10:42", text: "x" };
  const b = { kind: "member", who: "hub", time: "10:42", text: "x" };
  const c = { kind: "member", who: "sta", time: "10:43", text: "y" };
  const keys = entryKeys([a, b, c]);
  assert.equal(new Set(keys).size, 3);
  // Dropping an earlier, different entry does not change the others' keys.
  assert.deepEqual(entryKeys([a, c]), [keys[0], keys[2]]);
  assert.notEqual(entryKeys([{ ...a, text: "z" }])[0], keys[0]);
});

test("waitingHint asks for Decide only while waiting", () => {
  assert.equal(waitingHint("waiting"), "Use Decide to send a ruling.");
  assert.equal(waitingHint("running"), "");
});

test("queued messages stay until the record holds them, duplicates one by one", () => {
  const owner = (text) => ({ kind: "owner", who: "owner", time: "10:00", text });
  let entries = [owner("hello")];
  const a = queuedItem("say", "hello", entries);
  const b = queuedItem("say", "hello", entries);
  const d = queuedItem("decide", "# Go SSE", entries);
  assert.deepEqual(a, { kind: "owner", text: "hello", base: 1 });
  assert.equal(d.kind, "decision");
  let pending = [a, b, d];
  assert.equal(stillQueued(pending, entries).length, 3);
  entries = [...entries, owner("hello")];
  pending = stillQueued(pending, entries);
  assert.deepEqual(pending, [b, d]);
  // The record rewrites headings ("# x" -> "### x"): still a match.
  entries = [...entries, owner("hello"), { kind: "decision", who: "owner", time: "10:01", text: "### Go SSE" }];
  assert.deepEqual(stillQueued(pending, entries), []);
});

test("queuedLabel names the speaker it waits for", () => {
  assert.equal(queuedLabel("sta"), "queued — delivered after sta finishes");
  assert.equal(queuedLabel(null), "queued — delivered shortly");
});

test("noImages: member Markdown cannot embed an image, so the view fetches nothing", () => {
  assert.equal(noImages("see ![x](https://host/?d=secret) now"), "see !\\[x](https://host/?d=secret) now");
  assert.equal(noImages("![a][r] and ![b]\n\n[r]: https://host/p.png"), "!\\[a][r] and !\\[b]\n\n[r]: https://host/p.png");
  assert.equal(noImages("plain [link](https://x) and a!"), "plain [link](https://x) and a!");
  assert.equal(noImages(null), "");
});
