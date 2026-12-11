import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { SOURCES, memberCall, scribeCall, parseReply, structured, premiumDelta, oneLine } from "../mods/steward-chat/sources.js";

const fx = (name) => readFileSync(new URL(`./fixtures/steward-chat/${name}`, import.meta.url), "utf8");
const has = (args, ...seq) => args.join("\u0000").includes(seq.join("\u0000"));

test("SOURCES labels", () => {
  assert.deepEqual(SOURCES, { claude: { label: "Claude" }, agy: { label: "Gemini" }, copilot: { label: "Copilot" } });
});

test("claude argv is read-only and offline", () => {
  const c = memberCall({ source: "claude" });
  assert.equal(c.bin, "claude");
  assert.ok(has(c.args, "-p", "--output-format", "json"));
  assert.ok(has(c.args, "--tools", "Read,Grep,Glob", "--allowedTools", "Read,Grep,Glob"));
  assert.ok(c.args.includes("--strict-mcp-config"));
  assert.ok(has(c.args, "--settings", '{"disableAllHooks":true}'));
  assert.ok(!c.args.includes("--resume"));
  assert.ok(!c.args.includes("--model"));
  assert.equal(c.stdin("hello"), "hello");
  assert.equal(c.guard, undefined);
});

test("claude model and resume", () => {
  const c = memberCall({ source: "claude", model: "claude-opus-5-5", session: "abc-123" });
  assert.ok(has(c.args, "--model", "claude-opus-5-5"));
  assert.ok(has(c.args, "--resume", "abc-123"));
});

test("claude scribe is fresh and carries the schema", () => {
  const schema = { type: "object" };
  const c = scribeCall({ source: "claude", session: "abc-123" }, schema);
  assert.ok(has(c.args, "--json-schema", JSON.stringify(schema)));
  assert.ok(!c.args.includes("--resume"));
});

test("agy argv is sandboxed with deny rules", () => {
  const c = memberCall({ source: "agy" });
  assert.equal(c.bin, "agy");
  assert.ok(has(c.args, "--input-format", "stream-json", "--output-format", "stream-json"));
  assert.ok(c.args.includes("--sandbox"));
  const i = c.args.indexOf("--settings");
  assert.deepEqual(JSON.parse(c.args[i + 1]), {
    permissions: { deny: ["write_file(*)", "command(*)", "mcp(*)", "execute_url(*)", "download_url(*)", "read_url(*)"] },
  });
  assert.ok(!c.args.includes("--conversation"));
  assert.equal(c.stdin("hi\nthere"), '{"event":"user","message":{"content":"hi\\nthere"}}\n');
  assert.equal(typeof c.guard, "function");
});

test("agy model, resume and scribe", () => {
  const c = memberCall({ source: "agy", model: "gemini-x", session: "s-1" });
  assert.ok(has(c.args, "--model", "gemini-x"));
  assert.ok(has(c.args, "--conversation", "s-1"));
  const s = scribeCall({ source: "agy", session: "s-1" }, { a: 1 });
  assert.ok(has(s.args, "--json-schema", '{"a":1}'));
  assert.ok(!s.args.includes("--conversation"));
});

test("copilot argv is view-only", () => {
  const c = memberCall({ source: "copilot" });
  assert.equal(c.bin, "copilot");
  assert.ok(has(c.args, "--output-format", "json", "--available-tools", "view"));
  assert.ok(c.args.includes("--no-ask-user"));
  assert.ok(!c.args.includes("-p"));
  assert.ok(!c.args.some((a) => a.startsWith("--resume")));
  assert.equal(c.stdin("hello"), "hello");
});

test("copilot runs without built-in MCP servers or folder trust from the environment", () => {
  const c = memberCall({ source: "copilot" });
  assert.ok(c.args.includes("--disable-builtin-mcps"));
  assert.ok(!c.args.includes("--trust-folder"));
  assert.equal(c.env, undefined);
  // COPILOT_ALLOW_ALL=true would trust the folder and load its hooks and MCP servers.
  assert.deepEqual(c.unsetEnv, ["COPILOT_ALLOW_ALL"]);
  for (const source of ["claude", "agy"]) {
    const o = memberCall({ source });
    assert.equal(o.env, undefined);
    assert.equal(o.unsetEnv, undefined);
  }
});

test("copilot resume uses = form; scribe appends schema to prompt", () => {
  const c = memberCall({ source: "copilot", model: "gpt-5", session: "sess-9" });
  assert.ok(c.args.includes("--resume=sess-9"));
  assert.ok(has(c.args, "--model", "gpt-5"));
  const s = scribeCall({ source: "copilot", session: "sess-9" }, { type: "object" });
  assert.ok(!s.args.some((a) => a.startsWith("--resume")));
  assert.ok(!s.args.includes("--json-schema"));
  const text = s.stdin("summarize");
  assert.ok(text.startsWith("summarize"));
  assert.ok(text.includes('{"type":"object"}'));
});

test("invalid model, session and source throw", () => {
  assert.throws(() => memberCall({ source: "claude", model: "bad model" }), /model/);
  assert.throws(() => memberCall({ source: "agy", model: "-x" }), /model/);
  assert.throws(() => memberCall({ source: "claude", session: "a b" }), /session/);
  assert.throws(() => memberCall({ source: "copilot", session: "x;rm" }), /session/);
  assert.throws(() => memberCall({ source: "grok" }), /source/);
});

test("parseReply claude ok", () => {
  const r = parseReply("claude", fx("claude-ok.json"));
  assert.equal(r.text, "PONG");
  assert.match(r.session, /^[0-9a-f-]{36}$/);
  assert.equal(r.structured, null);
  assert.equal(r.premium, 0);
});

test("parseReply claude uses the last JSON line and structured_output", () => {
  const out = `noise\n{"result":"x","session_id":"s1"}\n{"result":"","session_id":"s2","structured_output":{"a":1}}\n`;
  const r = parseReply("claude", out);
  assert.equal(r.session, "s2");
  assert.deepEqual(r.structured, { a: 1 });
});

test("parseReply claude error throws one line", () => {
  assert.throws(() => parseReply("claude", fx("claude-error.json")), (e) => {
    assert.match(e.message, /no-such-model-xyz/);
    assert.ok(!e.message.includes("\n"));
    assert.ok(e.message.length <= 300);
    return true;
  });
  assert.throws(() => parseReply("claude", "not json"), /unreadable|json/i);
  assert.throws(() => parseReply("claude", ""), Error);
});

test("parseReply agy ok", () => {
  const r = parseReply("agy", fx("agy-ok.jsonl"));
  assert.equal(r.text, "PONG");
  assert.equal(r.session, "08237620-04f7-4b0c-bcf9-7e2803277ae2");
  assert.equal(r.structured, null);
  assert.equal(r.premium, 0);
});

test("parseReply agy error throws", () => {
  assert.throws(() => parseReply("agy", fx("agy-auth-error.jsonl")), /invalid model selection/);
  assert.throws(() => parseReply("agy", '{"event":"init"}\n'), Error);
});

test("parseReply copilot ok reads session and premium", () => {
  const r = parseReply("copilot", fx("copilot-ok.jsonl"));
  assert.equal(r.text, "PONG");
  assert.equal(r.session, "2e8bd8e4-b242-419a-9a0b-1f1bb370e25e");
  assert.equal(r.premium, 1);
});

test("parseReply copilot takes the last assistant message", () => {
  const out = [
    '{"type":"assistant.message","data":{"content":"first"}}',
    '{"type":"assistant.message","data":{"content":"second"}}',
    '{"type":"result","sessionId":"s","exitCode":0,"usage":{"premiumRequests":2}}',
  ].join("\n");
  const r = parseReply("copilot", out);
  assert.equal(r.text, "second");
  assert.equal(r.premium, 2);
});

test("parseReply copilot error throws with the session.error message", () => {
  assert.throws(() => parseReply("copilot", fx("copilot-error.txt")), /no-such-model-xyz/);
});

test("parseReply unknown source throws", () => {
  assert.throws(() => parseReply("grok", "{}"), /source/);
});

test("agy guard flags a finished write and ignores the rest", () => {
  const g = memberCall({ source: "agy" }).guard;
  const lines = fx("agy-write.jsonl").split("\n").filter(Boolean);
  const hits = lines.map((l) => g(l)).filter(Boolean);
  assert.deepEqual(hits, ["agy used write_file in a read-only turn"]);
  for (const l of fx("agy-ok.jsonl").split("\n").filter(Boolean)) assert.equal(g(l), null);
});

test("agy guard edge cases", () => {
  const g = memberCall({ source: "agy" }).guard;
  const step = (state, name, extra = {}) =>
    JSON.stringify({ event: "step_update", step_update: { state, step_type: "tool", tool_name: name, tool_info: { name, ...extra } } });
  assert.equal(g(step("ACTIVE", "write_file")), null);
  assert.equal(g(step("DONE", "write_file", { error: "denied" })), null);
  assert.equal(g(step("DONE", "view_file")), null);
  assert.equal(g(step("DONE", "grep_search")), null);
  assert.match(g(step("DONE", "run_command")), /run_command/);
  assert.match(g(step("DONE", "multi_replace_file_content")), /multi_replace_file_content/);
  assert.equal(g("not json"), null);
  assert.equal(g(""), null);
});

test("structured prefers structured_output", () => {
  assert.deepEqual(structured({ text: "x", structured: { a: 1 } }), { a: 1 });
});

test("structured parses a fenced json block", () => {
  const text = "Here:\n```json\n{\"a\": [1, 2], \"b\": \"}\"}\n```\nDone";
  assert.deepEqual(structured({ text, structured: null }), { a: [1, 2], b: "}" });
});

test("structured parses bare JSON and throws otherwise", () => {
  assert.deepEqual(structured({ text: '{"a":1}', structured: null }), { a: 1 });
  assert.throws(() => structured({ text: "no json here", structured: null }), Error);
  assert.throws(() => structured({ text: "{broken", structured: null }), Error);
});

test("premiumDelta: Copilot's count is per session, so only the increase is added", () => {
  const m = { premiumSeen: 0 };
  let d = premiumDelta(m, null, { premium: 1, session: "a" });
  assert.deepEqual(d, { add: 1, seen: 1 });
  d = premiumDelta({ premiumSeen: 1 }, "a", { premium: 2, session: "a" });
  assert.deepEqual(d, { add: 1, seen: 2 });
  d = premiumDelta({ premiumSeen: 2 }, "a", { premium: 3, session: "a" });
  assert.deepEqual(d, { add: 1, seen: 3 });
  // A new session id starts from 0.
  assert.deepEqual(premiumDelta({ premiumSeen: 3 }, "a", { premium: 1, session: "b" }), { add: 1, seen: 1 });
  // Never negative; sources without premium add nothing.
  assert.deepEqual(premiumDelta({ premiumSeen: 3 }, "a", { premium: 2, session: "a" }), { add: 0, seen: 2 });
  assert.deepEqual(premiumDelta({}, "x", { premium: 0, session: "x" }), { add: 0, seen: 0 });
});

test("oneLine strips control characters, so CLI text cannot print terminal sequences", () => {
  const evil = "a\x1b]7501;state=done\x07b\x1b]52;c;ZXZpbA==\x1b\\c\x9b2Jd\x00e\x7f";
  assert.equal(oneLine(evil), "a]7501;state=doneb]52;c;ZXZpbA==\\c2Jde");
  assert.equal(oneLine("  x\r\n\ty  "), "x y");
  assert.equal(oneLine("x".repeat(400)).length, 300);
  assert.equal(oneLine(null), "");
  // Errors built from CLI output go through it too.
  assert.throws(() => parseReply("claude", "\x1b]8;;http://x\x1b\\"), (e) => !/[\x00-\x08\x0b-\x1f\x7f-\x9f]/.test(e.message));
});

test("withCopilotHome sets COPILOT_HOME for copilot only and keeps COPILOT_ALLOW_ALL removed", async () => {
  const { withCopilotHome } = await import("../mods/steward-chat/sources.js");
  const c = withCopilotHome(memberCall({ source: "copilot" }), "/h/ch");
  assert.deepEqual(c.env, { COPILOT_HOME: "/h/ch" });
  assert.deepEqual(c.unsetEnv, ["COPILOT_ALLOW_ALL"]);
  const s = withCopilotHome(scribeCall({ source: "copilot" }, { type: "object" }), "/h/ch");
  assert.equal(s.env.COPILOT_HOME, "/h/ch");
  for (const source of ["claude", "agy"]) {
    const o = withCopilotHome(memberCall({ source }), "/h/ch");
    assert.equal(o.env, undefined);
  }
});
