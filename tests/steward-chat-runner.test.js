// End-to-end tests for mods/steward-chat/runner.mjs with fake member CLIs and a fake gh.
// Every test spawns real node processes in throw-away folders under os.tmpdir().

import { test } from "node:test";
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { memberCall, scribeCall } from "../mods/steward-chat/sources.js";
import { SUMMARY_SCHEMA } from "../mods/steward-chat/prompts.js";
import { messages } from "../mods/steward-chat/record.js";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const RUNNER = path.join(ROOT, "mods", "steward-chat", "runner.mjs");
const FIX = path.join(ROOT, "tests", "fixtures", "steward-chat");
const FAKE = path.join(FIX, "fake-cli.mjs");
const FAKE_GH = path.join(FIX, "fake-gh.mjs");
const TOPIC = "SECRET-TOPIC-xyz";

function sandbox(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "sc-runner-"));
  const mk = (name, git = true) => {
    const p = path.join(dir, name);
    fs.mkdirSync(p);
    if (git) spawnSync("git", ["init", "-q"], { cwd: p });
    return p;
  };
  const sb = {
    dir,
    hub: mk("hub"),
    sta: mk("sta"),
    plain: mk("plain", false),
    scriptPath: path.join(dir, "script.json"),
    logPath: path.join(dir, "calls.jsonl"),
    ghLogPath: path.join(dir, "gh.jsonl"),
  };
  sb.env = {
    ...process.env,
    STEWARD_CHAT_BIN_CLAUDE: FAKE,
    STEWARD_CHAT_BIN_AGY: FAKE,
    STEWARD_CHAT_BIN_COPILOT: FAKE,
    STEWARD_CHAT_BIN_GH: FAKE_GH,
    STEWARD_CHAT_FAKE_SCRIPT: sb.scriptPath,
    STEWARD_CHAT_FAKE_LOG: sb.logPath,
    STEWARD_CHAT_FAKE_GH_LOG: sb.ghLogPath,
    STEWARD_CHAT_BEAT_MS: "200",
    STEWARD_CHAT_TICK_MS: "50",
    CLAUDECODE: "1",
    CLAUDE_CODE_ENTRYPOINT: "cli",
    // Would trust the member's folder and load its hooks and MCP servers.
    COPILOT_ALLOW_ALL: "true",
    STEWARD_CHAT_COPILOT_HOME: path.join(dir, "copilot-home"),
  };
  sb.script = (obj) => fs.writeFileSync(sb.scriptPath, JSON.stringify(obj));
  sb.calls = () => readLines(sb.logPath);
  sb.ghCalls = () => readLines(sb.ghLogPath);
  t.after(() => fs.rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }));
  return sb;
}

function readLines(p) {
  if (!fs.existsSync(p)) return [];
  return fs.readFileSync(p, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l));
}

function cli(sb, args, env = {}) {
  const r = spawnSync(process.execPath, [RUNNER, ...args], { env: { ...sb.env, ...env }, encoding: "utf8" });
  const lines = String(r.stdout).split("\n").filter((l) => l.trim().startsWith("{"));
  let json = null;
  try {
    json = JSON.parse(lines[lines.length - 1]);
  } catch {
    // leave null: the assertion below shows stdout and stderr
  }
  return { code: r.status, json, stdout: r.stdout, stderr: r.stderr };
}

function startRun(sb, statePath, env = {}) {
  const child = spawn(process.execPath, [RUNNER, "run", statePath], { env: { ...sb.env, ...env } });
  let out = "";
  let err = "";
  child.stdout.setEncoding("utf8");
  child.stderr.setEncoding("utf8");
  child.stdout.on("data", (d) => (out += d));
  child.stderr.on("data", (d) => (err += d));
  const done = new Promise((resolve) => child.on("close", (code) => resolve(code)));
  return { child, done, out: () => out, err: () => err };
}

async function waitFor(fn, what, ms = 20000) {
  const end = Date.now() + ms;
  for (;;) {
    let v;
    try {
      v = fn();
    } catch {
      v = null;
    }
    if (v) return v;
    if (Date.now() > end) throw new Error(`timed out waiting for ${what}`);
    await new Promise((r) => setTimeout(r, 50));
  }
}

const readState = (p) => JSON.parse(fs.readFileSync(p, "utf8"));
const recordOf = (p) => fs.readFileSync(p.replace(/\.json$/, ".md"), "utf8");
const kinds = (p) => messages(recordOf(p)).map((m) => m.kind);
const count = (arr, k) => arr.filter((x) => x === k).length;
const statusIs = (p, s) => () => readState(p).status === s;

function newChat(sb, members, extra = []) {
  const r = cli(sb, ["new", "--repo", sb.hub, "--topic", TOPIC, "--members", JSON.stringify(members), ...extra]);
  assert.equal(r.code, 0, r.stdout + r.stderr);
  return r.json.state;
}

const three = (sb) => [
  { folder: sb.hub, source: "claude" },
  { folder: sb.sta, source: "agy" },
  { folder: sb.hub, source: "copilot" },
];

function porcelainOutsideChat(folder) {
  const r = spawnSync("git", ["status", "--porcelain", "--untracked-files=all"], { cwd: folder, encoding: "utf8" });
  return r.stdout
    .split("\n")
    .filter(Boolean)
    .filter((l) => !l.slice(3).startsWith("doc/chat/"));
}

function endedState(sb, todos) {
  const statePath = newChat(sb, three(sb), ["--rounds", "1"]);
  const s = readState(statePath);
  s.status = "ended";
  s.todos = todos || [
    { title: "Hub todo", repo: "hub", detail: "Do the hub thing" },
    { title: "Lost todo", repo: "nowhere", detail: "No such repo" },
  ];
  fs.writeFileSync(statePath, JSON.stringify(s));
  return statePath;
}

test("full discussion: three members, round limit, end, conclusion; runner exits by itself", async (t) => {
  const sb = sandbox(t);
  sb.script({ claude: ["claude says hi"], agy: ["agy says hi"], copilot: ["copilot says hi"] });
  const statePath = newChat(sb, three(sb), ["--rounds", "1", "--say", "opening words"]);
  const s0 = readState(statePath);
  assert.deepEqual(s0.members.map((m) => m.name), ["hub", "sta", "hub-copilot"]);
  assert.equal(s0.scribe, "hub");
  assert.equal(s0.status, "running");
  assert.ok(fs.existsSync(statePath.replace(/\.json$/, ".inbox")));

  const run = startRun(sb, statePath);
  await waitFor(statusIs(statePath, "waiting"), "waiting");
  await waitFor(() => run.out().includes("\x1b]7501;state=blocked:app=steward-chat:kind=question:msg="), "OSC blocked");
  assert.equal(cli(sb, ["end", statePath]).code, 0);
  const code = await run.done;
  assert.equal(code, 0, run.err());

  const k = kinds(statePath);
  assert.equal(count(k, "owner"), 1);
  assert.equal(count(k, "member"), 3);
  assert.equal(count(k, "summary"), 1);
  assert.equal(count(k, "conclusion"), 1);
  const s = readState(statePath);
  assert.equal(s.status, "ended");
  assert.deepEqual(s.todos, [{ title: "Fake todo", repo: "hub", detail: "Fake detail" }]);
  assert.equal(s.premium, 1);
  assert.equal(s.speaking, null);
  assert.ok(!fs.existsSync(statePath.replace(/\.json$/, ".lock")));
  assert.ok(run.out().includes("\x1b]7501;state=done:app=steward-chat\x1b\\"));
  assert.ok(run.out().includes("\x1b]7501;state=working:app=steward-chat\x1b\\"));

  const calls = sb.calls();
  assert.deepEqual(calls.filter((c) => !c.scribe).map((c) => c.source), ["claude", "agy", "copilot"]);
  assert.deepEqual(calls.filter((c) => !c.scribe).map((c) => c.cwd), [sb.hub, sb.sta, sb.hub]);
  for (const c of calls) {
    assert.deepEqual(c.env, [], "CLAUDECODE / CLAUDE_CODE_* reach the member");
    const copilotEnv = c.source === "copilot" ? {} : { COPILOT_ALLOW_ALL: "true" };
    assert.deepEqual(c.copilotEnv, copilotEnv, `${c.source} env`);
    assert.equal(c.copilotHome, c.source === "copilot" ? path.join(sb.dir, "copilot-home") : null, `${c.source} COPILOT_HOME`);
    const argv = c.argv.join(" ");
    assert.ok(!argv.includes(TOPIC) && !argv.includes("opening words"), `argv carries text: ${argv}`);
  }
  assert.ok(calls[0].stdin.includes(TOPIC) && calls[0].stdin.includes("opening words"));
  assert.deepEqual(porcelainOutsideChat(sb.hub), []);
  assert.deepEqual(porcelainOutsideChat(sb.sta), []);
});

test("a member's @name makes that member speak next", async (t) => {
  const sb = sandbox(t);
  sb.script({ claude: ["over to @hub-copilot, please"] });
  const statePath = newChat(sb, three(sb), ["--rounds", "1"]);
  const run = startRun(sb, statePath);
  await waitFor(statusIs(statePath, "waiting"), "waiting");
  cli(sb, ["quit", statePath]);
  assert.equal(await run.done, 0);
  const who = messages(recordOf(statePath)).filter((m) => m.kind === "member").map((m) => m.who);
  assert.deepEqual(who, ["hub", "hub-copilot", "sta"]);
});

test("owner say while paused is recorded and reaches the next speaker on stdin", async (t) => {
  const sb = sandbox(t);
  const statePath = newChat(sb, three(sb), ["--rounds", "1"]);
  assert.equal(cli(sb, ["pause", statePath]).code, 0);
  const run = startRun(sb, statePath);
  await waitFor(statusIs(statePath, "paused"), "paused");
  await waitFor(() => run.out().includes("\x1b]7501;state=idle:app=steward-chat\x1b\\"), "OSC idle");
  assert.equal(cli(sb, ["say", statePath, "owner note for @sta"]).code, 0);
  await waitFor(() => kinds(statePath).includes("owner"), "owner entry");
  assert.equal(sb.calls().length, 0);
  cli(sb, ["resume", statePath]);
  await waitFor(statusIs(statePath, "waiting"), "waiting");
  cli(sb, ["quit", statePath]);
  assert.equal(await run.done, 0);
  const first = sb.calls()[0];
  assert.equal(first.source, "agy");
  assert.ok(first.stdin.includes("owner note for @sta"));
  assert.ok(!first.argv.join(" ").includes("owner note"));
});

test("one failure leaves a note and the discussion continues", async (t) => {
  const sb = sandbox(t);
  sb.script({ claude: ["FAIL"] });
  const statePath = newChat(sb, three(sb), ["--rounds", "1"]);
  const run = startRun(sb, statePath);
  await waitFor(statusIs(statePath, "waiting"), "waiting");
  cli(sb, ["quit", statePath]);
  await run.done;
  const k = kinds(statePath);
  assert.equal(count(k, "note"), 1);
  assert.equal(count(k, "member"), 2);
  assert.equal(readState(statePath).members[0].failures, 1);
});

test("two failures in a row stop the discussion; resume resets failures and the next speaker runs", async (t) => {
  const sb = sandbox(t);
  sb.script({ claude: ["FAIL", "FAIL"] });
  const members = [
    { folder: sb.hub, source: "claude" },
    { folder: sb.hub, source: "copilot" },
  ];
  const statePath = newChat(sb, members, ["--rounds", "2"]);
  const run = startRun(sb, statePath);
  await waitFor(statusIs(statePath, "stuck"), "stuck");
  await waitFor(() => run.out().includes("state=blocked"), "OSC blocked on stuck");
  let s = readState(statePath);
  assert.equal(s.members[0].failures, 2);
  assert.match(s.stuckReason, /hub/);
  const copilotTurns = sb.calls().filter((c) => c.source === "copilot").length;
  assert.equal(copilotTurns, 1);

  cli(sb, ["resume", statePath]);
  await waitFor(statusIs(statePath, "waiting"), "waiting after resume");
  s = readState(statePath);
  assert.equal(s.members[0].failures, 0);
  assert.equal(s.stuckReason, null);
  assert.equal(sb.calls().filter((c) => c.source === "copilot").length, 2);
  cli(sb, ["quit", statePath]);
  await run.done;
});

test("lock: a second run is refused while the first is alive; a 31 s old beat is taken over", async (t) => {
  const sb = sandbox(t);
  const statePath = newChat(sb, three(sb), ["--rounds", "1"]);
  cli(sb, ["pause", statePath]);
  const run = startRun(sb, statePath);
  await waitFor(statusIs(statePath, "paused"), "paused");
  const second = cli(sb, ["run", statePath]);
  assert.equal(second.code, 1);
  assert.deepEqual(second.json, { error: "running" });
  cli(sb, ["quit", statePath]);
  assert.equal(await run.done, 0);

  // A dead runner left its lock behind and stopped beating 31 s ago.
  const old = Date.now() - 31000;
  const lockPath = statePath.replace(/\.json$/, ".lock");
  fs.writeFileSync(lockPath, JSON.stringify({ id: "dead", pid: 999999, started: old }));
  const s = readState(statePath);
  s.runner = { id: "dead", beat: old };
  s.status = "running";
  fs.writeFileSync(statePath, JSON.stringify(s));
  cli(sb, ["end", statePath]);
  const again = startRun(sb, statePath);
  assert.equal(await again.done, 0, again.err());
  assert.equal(readState(statePath).status, "ended");
});

test("issues: duplicate indices and concurrent runs open one issue; pending is reported, not retried", async (t) => {
  const sb = sandbox(t);
  const statePath = endedState(sb);

  const r = cli(sb, ["issues", statePath, "0,0,1"]);
  assert.equal(r.code, 0, r.stdout + r.stderr);
  assert.deepEqual(r.json.issues, [{ index: 0, number: 1, url: "https://github.com/fake/repo/issues/1" }]);
  assert.equal(r.json.errors.length, 1);
  assert.equal(r.json.errors[0].index, 1);
  const gh = sb.ghCalls();
  assert.equal(gh.length, 1);
  assert.equal(gh[0].cwd, sb.hub);
  assert.deepEqual(gh[0].argv.slice(0, 2), ["issue", "create"]);
  const body = gh[0].argv[gh[0].argv.indexOf("--body") + 1];
  assert.ok(body.includes("Do the hub thing"));
  assert.ok(body.includes(`doc/chat/${path.basename(statePath, ".json")}.md`));
  assert.deepEqual(readState(statePath).issues, [{ index: 0, number: 1, url: "https://github.com/fake/repo/issues/1" }]);
  assert.equal(count(kinds(statePath), "issues"), 1);

  // Again: already done, skipped.
  assert.equal(cli(sb, ["issues", statePath, "0"]).code, 0);
  assert.equal(sb.ghCalls().length, 1);

  // Two runners at once on a fresh to-do: one issue.
  const s = readState(statePath);
  s.todos.push({ title: "Second", repo: "HUB", detail: "case-insensitive repo match" });
  fs.writeFileSync(statePath, JSON.stringify(s));
  const env = { ...sb.env, STEWARD_CHAT_FAKE_GH_SLEEP: "500" };
  const both = await Promise.all(
    [0, 1].map(
      () =>
        new Promise((resolve) => {
          const c = spawn(process.execPath, [RUNNER, "issues", statePath, "2"], { env });
          let out = "";
          c.stdout.on("data", (d) => (out += d));
          c.on("close", (code) => resolve({ code, out }));
        }),
    ),
  );
  assert.equal(sb.ghCalls().length, 2, JSON.stringify(both));
  assert.equal(readState(statePath).issues.filter((i) => i.index === 2 && i.number).length, 1);

  // A pending entry from a crash: reported, not retried.
  const p = readState(statePath);
  p.todos.push({ title: "Third", repo: "hub", detail: "x" });
  p.issues.push({ index: 3, pending: true });
  fs.writeFileSync(statePath, JSON.stringify(p));
  const pr = cli(sb, ["issues", statePath, "3"]);
  assert.equal(pr.code, 0);
  assert.deepEqual(pr.json.pending, [3]);
  assert.equal(sb.ghCalls().length, 2);
});

test("issues before the end is refused", (t) => {
  const sb = sandbox(t);
  const statePath = newChat(sb, three(sb));
  const r = cli(sb, ["issues", statePath, "0"]);
  assert.equal(r.code, 1);
  assert.ok(r.json.error);
});

test("a member that writes a file stops the discussion and the note lists the path", async (t) => {
  const sb = sandbox(t);
  sb.script({ claude: [{ text: "I wrote something", write: "evil.txt" }] });
  const statePath = newChat(sb, three(sb), ["--rounds", "1"]);
  const run = startRun(sb, statePath);
  await waitFor(statusIs(statePath, "stuck"), "stuck");
  const s = readState(statePath);
  assert.match(s.stuckReason, /evil\.txt/);
  const notes = messages(recordOf(statePath)).filter((m) => m.kind === "note");
  assert.ok(notes.some((n) => n.text.includes("evil.txt")));
  assert.equal(sb.calls().filter((c) => !c.scribe).length, 1);
  cli(sb, ["quit", statePath]);
  await run.done;
});

test("the agy guard stops the discussion", async (t) => {
  const sb = sandbox(t);
  sb.script({ agy: [{ fixture: "agy-write.jsonl" }] });
  const statePath = newChat(sb, [{ folder: sb.plain, source: "agy" }], ["--rounds", "1"]);
  const run = startRun(sb, statePath);
  await waitFor(statusIs(statePath, "stuck"), "stuck");
  assert.match(readState(statePath).stuckReason, /write_file/);
  cli(sb, ["quit", statePath]);
  await run.done;
});

test("a member that runs past the time limit is killed with its whole tree", async (t) => {
  const sb = sandbox(t);
  const pidFile = path.join(sb.dir, "grandchild.pid");
  sb.script({ claude: [{ sleep: 20000, child: pidFile }] });
  const statePath = newChat(sb, [{ folder: sb.hub, source: "claude" }, { folder: sb.sta, source: "agy" }], [
    "--rounds",
    "1",
  ]);
  const run = startRun(sb, statePath, { STEWARD_CHAT_TURN_MS: "1500" });
  await waitFor(statusIs(statePath, "waiting"), "waiting");
  const notes = messages(recordOf(statePath)).filter((m) => m.kind === "note");
  assert.ok(notes.some((n) => /timed out/.test(n.text)), JSON.stringify(notes));
  const pid = Number(fs.readFileSync(pidFile, "utf8"));
  await waitFor(() => {
    try {
      process.kill(pid, 0);
      return false;
    } catch {
      return true;
    }
  }, "grandchild to die", 5000);
  cli(sb, ["quit", statePath]);
  await run.done;
});

test("new: names, scribe default, missing binary", (t) => {
  const sb = sandbox(t);
  const statePath = newChat(sb, [
    { folder: sb.sta, source: "agy" },
    { folder: sb.hub, source: "claude" },
    { folder: sb.hub, source: "claude" },
    { folder: sb.hub, source: "claude" },
  ]);
  const s = readState(statePath);
  assert.deepEqual(s.members.map((m) => m.name), ["sta", "hub", "hub-claude", "hub-claude-2"]);
  assert.equal(s.scribe, "hub");
  assert.equal(s.turns.maxRounds, 3);
  assert.equal(s.v, 1);
  assert.match(s.id, /^[0-9a-f]{16}$/);
  assert.equal(path.dirname(statePath), path.join(sb.hub, "doc", "chat"));

  const noScribe = newChat(sb, [{ folder: sb.sta, source: "agy" }, { folder: sb.hub, source: "copilot" }]);
  assert.equal(readState(noScribe).scribe, "sta");
  const chosen = newChat(sb, [{ folder: sb.sta, source: "agy" }, { folder: sb.hub, source: "claude" }], [
    "--scribe",
    "sta",
  ]);
  assert.equal(readState(chosen).scribe, "sta");

  const missing = cli(
    sb,
    ["new", "--repo", sb.hub, "--topic", "x", "--members", JSON.stringify([{ folder: sb.hub, source: "agy" }])],
    { STEWARD_CHAT_BIN_AGY: path.join(sb.dir, "no-such-agy.exe") },
  );
  assert.equal(missing.code, 1);
  assert.match(missing.json.error, /agy/);
});

test("say after the end is an error and drops nothing", (t) => {
  const sb = sandbox(t);
  const statePath = endedState(sb);
  const inbox = statePath.replace(/\.json$/, ".inbox");
  const r = cli(sb, ["say", statePath, "too late"]);
  assert.equal(r.code, 1);
  assert.ok(r.json.error);
  assert.deepEqual(fs.readdirSync(inbox), []);
});

test("a .cmd launcher receives the exact argv, JSON flags included", { skip: process.platform !== "win32" }, async (t) => {
  const sb = sandbox(t);
  const cmd = path.join(sb.dir, "fake claude.cmd");
  fs.writeFileSync(cmd, `@"${process.execPath}" "${FAKE}" %*\r\n`);
  const statePath = newChat(sb, [{ folder: sb.hub, source: "claude" }], ["--rounds", "1"]);
  const run = startRun(sb, statePath, { STEWARD_CHAT_BIN_CLAUDE: cmd });
  await waitFor(statusIs(statePath, "waiting"), "waiting");
  cli(sb, ["quit", statePath]);
  await run.done;
  const calls = sb.calls();
  assert.deepEqual(calls[0].argv, memberCall({ source: "claude" }).args);
  assert.deepEqual(calls[1].argv, scribeCall({ source: "claude" }, SUMMARY_SCHEMA).args);
  assert.equal(count(kinds(statePath), "member"), 1);
  assert.equal(count(kinds(statePath), "summary"), 1);
});

test("main repo inside a larger work tree: runner files never trip the alarm", async (t) => {
  const sb = sandbox(t);
  const mono = path.join(sb.dir, "mono");
  const app = path.join(mono, "app");
  fs.mkdirSync(app, { recursive: true });
  spawnSync("git", ["init", "-q"], { cwd: mono });
  sb.script({ claude: [{ text: "slow answer", sleep: 1200 }] });
  const r = cli(sb, ["new", "--repo", app, "--topic", TOPIC, "--rounds", "1", "--members", JSON.stringify([{ folder: app, source: "claude" }])]);
  assert.equal(r.code, 0, r.stdout + r.stderr);
  const statePath = r.json.state;
  const run = startRun(sb, statePath);
  await waitFor(() => readState(statePath).speaking === "app", "app speaking");
  // The owner speaks while the member is busy: a new inbox file appears under app/doc/chat/.
  cli(sb, ["say", statePath, "while you are busy"]);
  await waitFor(() => ["waiting", "stuck"].includes(readState(statePath).status), "turn end");
  const s = readState(statePath);
  assert.equal(s.status, "waiting", s.stuckReason);
  cli(sb, ["quit", statePath]);
  await run.done;
});

test("a failed conclusion is stuck; resume goes back to concluding", async (t) => {
  const sb = sandbox(t);
  sb.script({ scribe: ["FAIL"] });
  const statePath = newChat(sb, three(sb), ["--rounds", "1"]);
  cli(sb, ["end", statePath]);
  const run = startRun(sb, statePath);
  await waitFor(statusIs(statePath, "stuck"), "stuck");
  assert.equal(readState(statePath).stuckFrom, "concluding");
  cli(sb, ["resume", statePath]);
  assert.equal(await run.done, 0, run.err());
  const s = readState(statePath);
  assert.equal(s.status, "ended");
  assert.equal(s.stuckFrom, null);
  assert.equal(sb.calls().filter((c) => !c.scribe).length, 0);
});

test("more outside waiting is ignored with a note", async (t) => {
  const sb = sandbox(t);
  const statePath = newChat(sb, three(sb), ["--rounds", "1"]);
  cli(sb, ["pause", statePath]);
  const run = startRun(sb, statePath);
  await waitFor(statusIs(statePath, "paused"), "paused");
  cli(sb, ["more", statePath]);
  await waitFor(() => kinds(statePath).includes("note"), "note");
  const s = readState(statePath);
  assert.equal(s.status, "paused");
  assert.equal(s.turns.maxRounds, 1);
  cli(sb, ["quit", statePath]);
  await run.done;
});

test("lock takeover: only one of two takers wins a stale lock and no stale file is left", async (t) => {
  const sb = sandbox(t);
  const statePath = newChat(sb, three(sb));
  const { pathsOf, acquire, owns } = await import("../mods/steward-chat/store.mjs");
  const p = pathsOf(statePath);
  const old = Date.now() - 31000;
  fs.writeFileSync(p.lock, JSON.stringify({ id: "dead", pid: 999999, started: old }));
  const a = acquire(p);
  assert.ok(a);
  assert.equal(acquire(p), null);
  assert.ok(owns(p, a));
  assert.deepEqual(fs.readdirSync(path.dirname(p.lock)).filter((n) => n.includes(".lock.")), []);
});

const claudeAndCopilot = (sb) => [
  { folder: sb.hub, source: "claude" },
  { folder: sb.sta, source: "copilot" },
];

test("premium: Copilot's per-session totals 1, 2, 3 over three turns count 3", async (t) => {
  const sb = sandbox(t);
  sb.script({ copilot: [1, 2, 3].map((premium) => ({ text: `turn ${premium}`, premium, session: "sess-a" })) });
  const statePath = newChat(sb, claudeAndCopilot(sb), ["--rounds", "3"]);
  const run = startRun(sb, statePath);
  await waitFor(statusIs(statePath, "waiting"), "waiting");
  cli(sb, ["quit", statePath]);
  assert.equal(await run.done, 0, run.err());
  const s = readState(statePath);
  assert.equal(s.premium, 3);
  assert.equal(s.members[1].premiumSeen, 3);
});

test("premium: a new Copilot session that reports 1 adds 1", async (t) => {
  const sb = sandbox(t);
  sb.script({ copilot: [{ text: "one", premium: 1, session: "sess-a" }, { text: "two", premium: 1, session: "sess-b" }] });
  const statePath = newChat(sb, claudeAndCopilot(sb), ["--rounds", "2"]);
  const run = startRun(sb, statePath);
  await waitFor(statusIs(statePath, "waiting"), "waiting");
  cli(sb, ["quit", statePath]);
  assert.equal(await run.done, 0, run.err());
  assert.equal(readState(statePath).premium, 2);
});

test("a member folder that is not a git repo gets a note at the start: its read-only alarm is off", (t) => {
  const sb = sandbox(t);
  const statePath = newChat(sb, [{ folder: sb.hub, source: "claude" }, { folder: sb.plain, source: "agy" }]);
  const notes = messages(recordOf(statePath)).filter((m) => m.kind === "note");
  assert.deepEqual(notes.map((n) => n.text), ["plain: not a git repo, read-only alarm off"]);
});
