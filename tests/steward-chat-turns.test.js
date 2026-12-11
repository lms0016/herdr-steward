import { test } from "node:test";
import assert from "node:assert/strict";
import { newTurns, mentions, addMessage, nextSpeaker, moreRound } from "../mods/steward-chat/turns.js";

function drain(t) {
  const out = [];
  for (;;) {
    const r = nextSpeaker(t);
    if (r.limit) return { out, t, limit: true };
    out.push(r.name);
    t = r.turns;
  }
}

function step(t) {
  const r = nextSpeaker(t);
  return [r.name, r.turns];
}

test("round robin then limit", () => {
  const { out, limit } = drain(newTurns(["a", "b", "c"], 2));
  assert.deepEqual(out, ["a", "b", "c", "a", "b", "c"]);
  assert.equal(limit, true);
});

test("newTurns shape", () => {
  assert.deepEqual(newTurns(["a", "b"]), { names: ["a", "b"], round: 1, maxRounds: 3, spoken: [], jumps: [], memberJumps: 0, paused: false });
});

test("owner mention jumps", () => {
  let t = newTurns(["a", "b", "c"], 3);
  let name;
  [name, t] = step(t);
  assert.equal(name, "a");
  t = addMessage(t, "owner", "@c 你看");
  [name, t] = step(t);
  assert.equal(name, "c");
  [name, t] = step(t);
  assert.equal(name, "b");
  [name, t] = step(t);
  assert.equal(name, "a");
  assert.equal(t.round, 2);
});

test("mention of someone who already spoke speaks again", () => {
  let t = newTurns(["a", "b", "c"], 3);
  let name;
  [name, t] = step(t);
  [name, t] = step(t);
  t = addMessage(t, "b", "@a ?");
  [name, t] = step(t);
  assert.equal(name, "a");
  [name, t] = step(t);
  assert.equal(name, "c");
});

test("member jumps capped at 2 per round", () => {
  let t = newTurns(["a", "b", "c", "d"], 3);
  t = addMessage(t, "a", "@b");
  t = addMessage(t, "b", "@c");
  t = addMessage(t, "c", "@d");
  assert.deepEqual(t.jumps, ["b", "c"]);
  assert.equal(t.memberJumps, 2);
  t = addMessage(t, "owner", "@d 請說");
  assert.deepEqual(t.jumps, ["b", "c", "d"]);
  // drain round 1 (a never spoken yet, so it goes last), then round 2 resets the cap
  let name;
  for (let i = 0; i < 4; i++) [name, t] = step(t);
  [name, t] = step(t);
  assert.equal(t.round, 2);
  assert.equal(t.memberJumps, 0);
  t = addMessage(t, "a", "@b");
  assert.deepEqual(t.jumps, ["b"]);
});

test("several names in order", () => {
  const names = ["a", "b", "c", "hub", "hub-claude"];
  assert.deepEqual(mentions("@c 和 @b", names), ["c", "b"]);
  assert.deepEqual(mentions("同意 @hub-claude。", names), ["hub-claude"]);
  assert.deepEqual(mentions("@hub", ["hub-claude"]), []);
  assert.deepEqual(mentions("@zzz @a @a，", names), ["a"]);
  assert.deepEqual(mentions("@a，@b：@c！", names), ["a", "b", "c"]);
});

test("self mentions ignored and inputs not mutated", () => {
  const t = newTurns(["a", "b"]);
  const t2 = addMessage(t, "a", "@a @b");
  assert.deepEqual(t2.jumps, ["b"]);
  assert.deepEqual(t.jumps, []);
  assert.equal(t.memberJumps, 0);
});

test("moreRound after limit continues with round max+1", () => {
  const { t, limit } = drain(newTurns(["a", "b"], 1));
  assert.equal(limit, true);
  const t2 = moreRound(t);
  assert.equal(t2.maxRounds, 2);
  assert.equal(t.maxRounds, 1);
  const r = nextSpeaker(t2);
  assert.equal(r.name, "a");
  assert.equal(r.turns.round, 2);
});
