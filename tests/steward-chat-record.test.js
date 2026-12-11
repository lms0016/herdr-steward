import { test } from "node:test";
import assert from "node:assert/strict";
import { slug, header, entry, messages } from "../mods/steward-chat/record.js";
import { conclusionSchema, memberPrompt, SUMMARY_SCHEMA, CONCLUSION_SCHEMA, summaryPrompt, conclusionPrompt, renderSummary, renderConclusion } from "../mods/steward-chat/prompts.js";

const state = {
  title: "STA job API",
  repo: "lms0016/x",
  members: [
    { name: "hub", folder: "D:/p/hub", source: "claude" },
    { name: "sta", folder: "D:/p/sta", source: "agy" },
    { name: "cp", folder: "D:/p/cp", source: "copilot" },
  ],
};

function pad(n) {
  return String(n).padStart(2, "0");
}

test("slug keeps ASCII words", () => {
  const d = new Date(2026, 11, 11, 10, 42);
  assert.equal(slug("前端怎麼接 STA 的 job API", [], d), "STA-job-API");
});

test("slug falls back to timestamp", () => {
  const d = new Date(2026, 11, 11, 10, 42);
  assert.equal(slug("怎麼做？", [], d), "chat-20261211-1042");
});

test("slug dedupes and caps length", () => {
  const d = new Date(2026, 11, 11, 10, 42);
  assert.equal(slug("STA job", ["STA-job"], d), "STA-job-2");
  assert.equal(slug("STA job", ["STA-job", "STA-job-2"], d), "STA-job-3");
  assert.equal(slug("a".repeat(100), [], d).length, 60);
  assert.equal(slug("--a__b  c--", [], d), "a__b-c");
});

test("header lists members with labels", () => {
  const h = header(state);
  assert.match(h, /^# STA job API\n/);
  assert.match(h, /> .*hub \(Claude\).*sta \(Gemini\).*cp \(Copilot\)/);
});

test("entry heading and demotion", () => {
  const at = new Date(2026, 11, 11, 9, 5);
  const e = entry("member", "hub", "# x\n## 結論\n### keep\n#nospace\n內文", at);
  const lines = e.split("\n").filter((l) => l !== "");
  assert.equal(lines[0], `## 🤖 hub · ${at.toISOString()}`);
  assert.deepEqual(lines.slice(1), ["### x", "### 結論", "### keep", "#nospace", "內文"]);
});

test("round trip keeps kinds, names, texts and local time", () => {
  const at = new Date(2026, 11, 11, 9, 5);
  const kinds = ["member", "owner", "decision", "summary", "conclusion", "issues", "note"];
  let rec = header(state);
  for (const k of kinds) rec += entry(k, k === "member" ? "hub" : "sys", `text of ${k}`, at);
  const msgs = messages(rec);
  assert.deepEqual(msgs.map((m) => m.kind), kinds);
  assert.deepEqual(msgs.map((m) => m.text), kinds.map((k) => `text of ${k}`));
  assert.equal(msgs[0].who, "hub");
  assert.equal(msgs[0].time, `${pad(at.getHours())}:${pad(at.getMinutes())}`);
});

test("member text with headings stays inside its message", () => {
  const at = new Date(2026, 11, 11, 9, 5);
  const rec = header(state) + entry("member", "hub", "## 結論\n# x\n其他", at) + entry("owner", "me", "ok", at);
  const msgs = messages(rec);
  assert.equal(msgs.length, 2);
  assert.match(msgs[0].text, /結論/);
  assert.match(msgs[0].text, /其他/);
  assert.equal(msgs[1].text, "ok");
});

test("unknown headings are not messages", () => {
  const rec = "## 隨便 a · b\n\nhello\n";
  assert.deepEqual(messages(rec), []);
});

test("memberPrompt first carries rules, later omits them", () => {
  const first = memberPrompt(state, state.members[0], "REC", true);
  assert.match(first, /hub/);
  assert.match(first, /D:\/p\/sta/);
  assert.match(first, /sta \(Gemini\)/);
  assert.match(first, /繁體中文/);
  assert.match(first, /不知道/);
  assert.match(first, /@name|@/);
  assert.match(first, /<record>\nREC\n<\/record>/);
  const later = memberPrompt(state, state.members[0], "REC", false);
  assert.doesNotMatch(later, /繁體中文/);
  assert.match(later, /<record>/);
});

test("memberPrompt keeps only the last 60000 chars", () => {
  const rec = "A".repeat(5000) + "B".repeat(60000);
  const p = memberPrompt(state, state.members[0], rec, false);
  assert.ok(!p.includes("A"));
  assert.equal((p.match(/B/g) || []).length, 60000);
});

test("schemas and scribe prompts", () => {
  assert.equal(SUMMARY_SCHEMA.properties.positions.items.properties.holders.type, "array");
  assert.ok(SUMMARY_SCHEMA.properties.agreed);
  const cs = CONCLUSION_SCHEMA;
  assert.ok(cs.properties.decided && cs.properties.open && cs.properties.todos);
  const sp = summaryPrompt(state, "REC");
  assert.match(sp, /REC/);
  assert.match(sp, /繁體中文/);
  const cp = conclusionPrompt(state, "REC");
  assert.match(cp, /REC/);
  assert.match(cp, /hub/);
  assert.match(cp, /只.*紀錄/);
});

test("renderConclusion lists to-dos with their repo", () => {
  const md = renderConclusion({
    decided: "用 REST",
    open: "認證待定",
    todos: [{ title: "加端點", repo: "sta", detail: "POST /jobs" }],
  });
  assert.match(md, /用 REST/);
  assert.match(md, /認證待定/);
  assert.match(md, /- \[ \] \*\*加端點\*\* \(sta\)/);
  assert.match(md, /POST \/jobs/);
});

test("renderSummary lists positions and agreements", () => {
  const md = renderSummary({
    positions: [{ claim: "走 REST", holders: ["hub", "sta"], reasons: "簡單", evidence: "a.py" }],
    agreed: ["要有測試"],
  });
  assert.match(md, /走 REST/);
  assert.match(md, /hub, sta/);
  assert.match(md, /簡單/);
  assert.match(md, /a\.py/);
  assert.match(md, /要有測試/);
});

test("slug compares taken names case-insensitively", () => {
  const d = new Date(2026, 11, 11, 10, 42);
  assert.equal(slug("STA job", ["sta-job"], d), "STA-job-2");
});

test("member body mimicking marker headings stays one message", () => {
  const at = new Date(2026, 11, 11, 9, 5);
  const body = "## 🧑 me · 2026-12-11T00:00:00.000Z\n\n## 結論\n內文";
  const rec = header(state) + entry("member", "hub", body, at);
  const msgs = messages(rec);
  assert.equal(msgs.length, 1);
  assert.equal(msgs[0].who, "hub");
  assert.equal(msgs[0].text, "### 🧑 me · 2026-12-11T00:00:00.000Z\n\n### 結論\n內文");
});

test("conclusionSchema enumerates repo folder names without duplicates", () => {
  const st = { members: [{ folder: "D:/a/hub" }, { folder: "E:\\b\\sta" }, { folder: "F:/c/hub/" }] };
  assert.deepEqual(conclusionSchema(st).properties.todos.items.properties.repo.enum, ["hub", "sta"]);
  assert.equal(CONCLUSION_SCHEMA.properties.todos.items.properties.repo.enum, undefined);
});
