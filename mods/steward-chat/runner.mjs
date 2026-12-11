#!/usr/bin/env node
// steward-chat runner: the only writer of a discussion's record (.md) and state (.json).
// One-shot commands print one JSON line and exit 0, or {"error":...} and exit 1.
//
//   new --repo <dir> --topic <t> --members <json> [--rounds 3] [--scribe <name>] [--say <text>]
//   run <state.json>                       the discussion loop (holds the .lock, beats every 5 s)
//   say|decide <state.json> <text>         drop an inbox message
//   pause|resume|end|more|quit <state.json>
//   issues <state.json> <i,j,...>          open GitHub issues for to-dos of an ended discussion
//
// While `run` is alive it prints OSC 7501 agent status to stdout so Herdr can show
// "Needs you" for the tab it was started in.

import fs from "node:fs";
import os from "node:os";
import { copilotHomePath, prepareCopilotHome } from "./copilot-home.mjs";
import path from "node:path";
import { newTurns, addMessage, nextSpeaker, moreRound } from "./turns.js";
import { SOURCES, memberCall, scribeCall, parseReply, structured, premiumDelta, oneLine, withCopilotHome } from "./sources.js";
import { slug as makeSlug, header, entry } from "./record.js";
import { memberNames, defaultScribe } from "./names.js";
import {
  memberPrompt,
  SUMMARY_SCHEMA,
  summaryPrompt,
  conclusionSchema,
  conclusionPrompt,
  renderSummary,
  renderConclusion,
} from "./prompts.js";
import { childEnv, resolveBin, command, run, killTree, gitStatus, changedPaths } from "./proc.mjs";
import { openIssues } from "./issues.mjs";
import { BEAT_MS, pathsOf, randomId, readState, writeState, acquire, owns, release, drop, inbox } from "./store.mjs";

const TICK_MS = Number(process.env.STEWARD_CHAT_TICK_MS) || 1000;
const TURN_MS = Number(process.env.STEWARD_CHAT_TURN_MS) || 15 * 60 * 1000;
const SESSION_RE = /^[A-Za-z0-9-]{1,80}$/;
const INBOX_CMDS = ["say", "decide", "pause", "resume", "end", "more", "quit"];

class Exit extends Error {}

function out(obj) {
  process.stdout.write(JSON.stringify(obj) + "\n");
}

function fail(message) {
  out({ error: message });
  throw new Exit();
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function flags(argv) {
  const f = {};
  for (let i = 0; i < argv.length; i++) {
    if (!argv[i].startsWith("--")) fail(`unexpected argument: ${argv[i]}`);
    if (i + 1 >= argv.length) fail(`missing value for ${argv[i]}`);
    f[argv[i].slice(2)] = argv[++i];
  }
  return f;
}

function isDir(p) {
  try {
    return fs.statSync(p).isDirectory();
  } catch {
    return false;
  }
}

function loadState(statePath) {
  if (!statePath) fail("missing state path");
  const p = pathsOf(statePath);
  try {
    return { p, state: readState(p.state) };
  } catch (e) {
    return fail(`cannot read ${p.state}: ${e.message}`);
  }
}

// ---------------------------------------------------------------- new

function cmdNew(argv) {
  const f = flags(argv);
  if (!f.repo || !isDir(f.repo)) fail(`--repo is not a folder: ${f.repo}`);
  const topic = String(f.topic || "").trim();
  if (!topic) fail("--topic is required");
  let list;
  try {
    list = JSON.parse(f.members || "");
  } catch {
    fail("--members must be a JSON array");
  }
  if (!Array.isArray(list) || list.length === 0) fail("--members must list at least one member");
  const rounds = f.rounds === undefined ? 3 : Number(f.rounds);
  if (!Number.isInteger(rounds) || rounds < 1 || rounds > 50) fail(`--rounds must be a whole number from 1: ${f.rounds}`);

  const repo = path.resolve(f.repo);
  const raw = list.map((m) => {
    if (!m || !isDir(m.folder)) fail(`member folder is not a folder: ${m && m.folder}`);
    if (!Object.prototype.hasOwnProperty.call(SOURCES, m.source)) fail(`unknown source: ${m.source}`);
    const model = m.model ? String(m.model) : null;
    let call;
    try {
      call = memberCall({ source: m.source, model });
    } catch (e) {
      fail(e.message);
    }
    if (!resolveBin(call.bin)) fail(`${call.bin} not found on PATH`);
    return { folder: path.resolve(m.folder), source: m.source, model };
  });
  const names = memberNames(raw);
  const members = raw.map((m, i) => ({ name: names[i], ...m, session: null, seen: 0, failures: 0 }));
  let scribe;
  if (f.scribe !== undefined) {
    if (!names.includes(f.scribe)) fail(`--scribe is not a member: ${f.scribe}`);
    scribe = f.scribe;
  } else {
    scribe = defaultScribe(raw);
  }

  const dir = path.join(repo, "doc", "chat");
  fs.mkdirSync(dir, { recursive: true });
  const taken = fs.readdirSync(dir).map((n) => n.replace(/\.(md|json|inbox|lock)$/i, ""));
  const now = new Date();
  const slug = makeSlug(topic, taken, now);
  let turns = newTurns(names, rounds);
  const state = {
    v: 1,
    id: randomId(),
    title: topic,
    slug,
    repo,
    members,
    scribe,
    turns,
    status: "running",
    stuckReason: null,
    stuckFrom: null,
    speaking: null,
    premium: 0,
    todos: [],
    issues: [],
    runner: { id: null, beat: 0 },
  };
  let record = header(state);
  // The git-status alarm is the only read-only check besides the flags: say when it cannot work.
  for (const m of members) {
    if (!gitStatus(m.folder, repo)) record += entry("note", "runner", `${m.name}: not a git repo, read-only alarm off`, now);
  }
  if (f.say && f.say.trim()) {
    record += entry("owner", "owner", f.say, now);
    state.turns = addMessage(turns, "owner", f.say);
  }
  const p = pathsOf(path.join(dir, `${slug}.json`));
  fs.writeFileSync(p.record, record, { flag: "wx" });
  writeState(p.state, state);
  fs.mkdirSync(p.inbox, { recursive: true });
  out({ state: p.state });
}

// ---------------------------------------------------------------- inbox commands

function cmdDrop(cmd, argv) {
  const { p, state } = loadState(argv[0]);
  const text = argv.slice(1).join(" ").trim();
  if ((cmd === "say" || cmd === "decide") && !text) fail(`${cmd} needs text`);
  if (state.status === "ended") fail("the discussion has ended");
  const name = drop(p, { cmd, text: text || undefined, ts: Date.now() });
  out({ ok: true, inbox: name });
}

// ---------------------------------------------------------------- run

class Runner {
  constructor(p, state, id) {
    this.p = p;
    this.state = state;
    this.id = id;
    this.child = null;
    this.lastSignal = null;
  }

  save() {
    writeState(this.p.state, this.state);
  }

  record() {
    return fs.readFileSync(this.p.record, "utf8");
  }

  append(kind, who, text) {
    fs.appendFileSync(this.p.record, entry(kind, who, text, new Date()));
  }

  note(who, text) {
    this.append("note", who, text);
    this.log(text);
  }

  log(text) {
    const t = new Date().toTimeString().slice(0, 8);
    process.stdout.write(`[${t}] ${oneLine(text)}\n`);
  }

  member(name) {
    return this.state.members.find((m) => m.name === name);
  }

  // OSC 7501 agent status, printed when it changes (and `working` at every member start).
  signal(force = false) {
    const s = this.state;
    let sig;
    if (s.status === "running" || s.status === "concluding") sig = { state: "working" };
    else if (s.status === "paused") sig = { state: "idle" };
    else if (s.status === "waiting") sig = { state: "blocked", msg: `Round ${s.turns.round}/${s.turns.maxRounds} done: your ruling` };
    else if (s.status === "stuck") sig = { state: "blocked", msg: s.stuckReason || "stuck" };
    else sig = { state: "done" };
    const key = JSON.stringify(sig);
    if (!force && key === this.lastSignal) return;
    this.lastSignal = key;
    let seq = `\x1b]7501;state=${sig.state}:app=steward-chat`;
    if (sig.msg) seq += `:kind=question:msg=${Buffer.from(sig.msg, "utf8").toString("base64")}`;
    process.stdout.write(seq + "\x1b\\");
    this.log(`status: ${s.status}${sig.msg ? ` (${sig.msg})` : ""}`);
  }

  // `from`: the status that resume returns to (a failed conclusion resumes concluding).
  stuck(reason, from = "running") {
    this.state.status = "stuck";
    this.state.stuckReason = reason;
    this.state.stuckFrom = from;
  }

  // Apply inbox messages in name order. Returns true on `quit`.
  applyInbox() {
    const s = this.state;
    for (const { file, msg } of inbox(this.p)) {
      const cmd = msg && msg.cmd;
      let quit = false;
      if (cmd === "say" && msg.text) {
        this.append("owner", "owner", msg.text);
        s.turns = addMessage(s.turns, "owner", msg.text);
      } else if (cmd === "pause") {
        if (s.status === "running") s.status = "paused";
      } else if (cmd === "resume") {
        if (s.status === "paused" || s.status === "stuck") {
          s.status = s.status === "stuck" && s.stuckFrom === "concluding" ? "concluding" : "running";
          s.stuckReason = null;
          s.stuckFrom = null;
          for (const m of s.members) m.failures = 0;
        }
      } else if (cmd === "end") {
        s.status = "concluding";
      } else if (cmd === "decide" && msg.text) {
        this.append("decision", "owner", msg.text);
        s.status = "concluding";
      } else if (cmd === "more") {
        if (s.status === "waiting") {
          s.turns = moreRound(s.turns);
          s.status = "running";
        } else {
          this.note("runner", `"One more round" ignored: the discussion is ${s.status}, not waiting for a ruling`);
        }
      } else if (cmd === "quit") {
        quit = true;
      }
      this.save();
      fs.rmSync(file, { force: true });
      this.signal();
      if (quit) return true;
    }
    return false;
  }

  // One CLI call in the member's folder, bracketed by the git-status alarm.
  async invoke(member, rawCall, prompt) {
    let call = rawCall;
    if (call.bin === "copilot") {
      const home = copilotHomePath(process.env, os.homedir());
      try {
        prepareCopilotHome(home);
      } catch (e) {
        return { error: `copilot config folder ${home}: ${oneLine(e.message)}`, changed: [] };
      }
      call = withCopilotHome(call, home);
    }
    const resolved = resolveBin(call.bin);
    if (!resolved) return { error: `${call.bin} not found on PATH`, changed: [] };
    const before = gitStatus(member.folder, this.state.repo);
    const r = await run(command(resolved, call.args), {
      cwd: member.folder,
      stdin: call.stdin(prompt),
      timeoutMs: TURN_MS,
      env: childEnv(process.env, call),
      onLine: call.guard || null,
      onSpawn: (c) => (this.child = c),
    });
    this.child = null;
    const changed = before ? changedPaths(before, gitStatus(member.folder, this.state.repo)) : [];
    if (r.guard) return { error: r.guard, guard: r.guard, changed };
    if (r.timedOut) return { error: `timed out after ${Math.round(TURN_MS / 1000)} s`, changed };
    try {
      return { reply: parseReply(member.source, r.stdout), changed };
    } catch (e) {
      const extra = !String(r.stdout).trim() && String(r.stderr).trim() ? ` (${oneLine(r.stderr)})` : "";
      return { error: e.message + extra, changed };
    }
  }

  // The read-only alarm: files changed or the agy guard fired -> stuck, with the paths in a note.
  alarm(member, res) {
    if (res.changed.length) {
      const reason = `Files changed in ${member.folder} during ${member.name}'s turn: ${res.changed.join(", ")}`;
      this.note(member.name, reason);
      this.stuck(reason);
      return true;
    }
    if (res.guard) {
      this.stuck(`${member.name}: ${res.guard}`);
      return true;
    }
    return false;
  }

  startCall(name) {
    this.state.speaking = name;
    this.save();
    this.lastSignal = null;
    this.signal(true);
    this.log(`${name} is speaking`);
  }

  async turn() {
    const s = this.state;
    const next = nextSpeaker(s.turns);
    if (next.limit) return this.summarize();
    const m = this.member(next.name);
    this.startCall(m.name);
    const text = this.record();
    const first = !m.session;
    const sessionBefore = m.session;
    let res;
    try {
      const call = memberCall(m);
      res = await this.invoke(m, call, memberPrompt(s, m, first ? text : text.slice(m.seen || 0), first));
    } catch (e) {
      res = { error: e.message, changed: [] };
    }
    s.turns = next.turns;
    s.speaking = null;
    if (res.reply) {
      this.append("member", m.name, res.reply.text || "(empty reply)");
      if (res.reply.session && SESSION_RE.test(res.reply.session)) m.session = res.reply.session;
      m.seen = this.record().length;
      const used = premiumDelta(m, sessionBefore, res.reply);
      s.premium += used.add;
      m.premiumSeen = used.seen;
      m.failures = 0;
      s.turns = addMessage(s.turns, m.name, res.reply.text);
    } else {
      m.failures = (m.failures || 0) + 1;
      this.note(m.name, `${m.name} failed: ${res.error}`);
    }
    if (!this.alarm(m, res) && m.failures >= 2) this.stuck(`${m.name} failed twice in a row: ${oneLine(res.error)}`);
    this.save();
    this.signal();
  }

  async scribeRun(schema, prompt, render, kind) {
    const s = this.state;
    const m = this.member(s.scribe) || s.members[0];
    this.startCall(m.name);
    let res;
    let obj = null;
    try {
      res = await this.invoke(m, scribeCall(m, schema), prompt);
      if (res.reply) {
        // A scribe run is a fresh session: its total is all this call's.
        s.premium += res.reply.premium || 0;
        obj = structured(res.reply);
        this.append(kind, m.name, render(obj));
      }
    } catch (e) {
      res = { ...(res || { changed: [] }), error: e.message };
      obj = null;
    }
    s.speaking = null;
    if (!obj) this.note(m.name, `${kind === "summary" ? "Summary" : "Conclusion"} by ${m.name} failed: ${res.error}`);
    const alarmed = this.alarm(m, res);
    return { obj, alarmed, m, error: res.error };
  }

  async summarize() {
    const s = this.state;
    const r = await this.scribeRun(SUMMARY_SCHEMA, summaryPrompt(s, this.record()), renderSummary, "summary");
    if (!r.alarmed) s.status = "waiting";
    this.save();
    this.signal();
  }

  async conclude() {
    const s = this.state;
    const r = await this.scribeRun(conclusionSchema(s), conclusionPrompt(s, this.record()), renderConclusion, "conclusion");
    if (r.obj && !r.alarmed) {
      s.todos = (Array.isArray(r.obj.todos) ? r.obj.todos : []).map((t) => ({
        title: String(t.title ?? ""),
        repo: String(t.repo ?? ""),
        detail: String(t.detail ?? ""),
      }));
      s.status = "ended";
    } else if (!r.alarmed) {
      this.stuck(`Conclusion by ${r.m.name} failed: ${oneLine(r.error)}`, "concluding");
    } else {
      s.stuckFrom = "concluding";
    }
    this.save();
    this.signal();
  }

  checkBinaries() {
    for (const m of this.state.members) {
      let bin = m.source;
      try {
        bin = memberCall(m).bin;
      } catch {
        // an invalid model or session fails the member's turn with its own note
      }
      if (!resolveBin(bin)) this.note(m.name, `${m.name}: ${bin} not found on the runner's PATH`);
    }
  }

  // Lost the lock (another runner took over a stale beat): stop without writing.
  lost() {
    killTree(this.child);
    this.log("lock lost to another runner; exiting");
    out({ error: "lock lost" });
    process.exit(1);
  }

  // A failed write must not crash the runner and orphan the member CLI: log it, retry next beat.
  beat() {
    try {
      if (!owns(this.p, this.id)) return this.lost();
      this.state.runner.beat = Date.now();
      this.save();
    } catch (e) {
      process.stderr.write(`beat failed, retrying: ${e.message}\n`);
    }
  }

  async loop() {
    const s = this.state;
    let beat = null;
    try {
      s.runner = { id: this.id, beat: Date.now() };
      s.speaking = null;
      this.save();
      beat = setInterval(() => this.beat(), BEAT_MS);
      const stop = () => {
        killTree(this.child);
        s.speaking = null;
        try {
          this.save();
        } finally {
          release(this.p, this.id);
          process.exit(130);
        }
      };
      for (const sig of ["SIGINT", "SIGTERM", "SIGHUP"]) process.on(sig, stop);
      this.checkBinaries();
      this.signal(true);
      for (;;) {
        if (!owns(this.p, this.id)) this.lost();
        if (this.applyInbox()) break;
        if (s.status === "ended") break;
        if (s.status === "running") await this.turn();
        else if (s.status === "concluding") await this.conclude();
        else await sleep(TICK_MS);
      }
    } finally {
      if (beat) clearInterval(beat);
      s.speaking = null;
      try {
        this.save();
      } finally {
        release(this.p, this.id);
      }
    }
    out({ status: s.status });
  }
}

async function cmdRun(argv) {
  const { p, state } = loadState(argv[0]);
  if (state.status === "ended") return out({ status: "ended" });
  const id = acquire(p);
  if (!id) fail("running");
  // Re-read under the lock: the previous holder may have written since (or ended it).
  let fresh;
  try {
    fresh = readState(p.state);
  } catch (e) {
    release(p, id);
    throw e;
  }
  if (fresh.status === "ended") {
    release(p, id);
    return out({ status: "ended" });
  }
  await new Runner(p, fresh, id).loop();
}

// ---------------------------------------------------------------- issues

async function cmdIssues(argv) {
  const { p, state } = loadState(argv[0]);
  if (state.status !== "ended") fail("the discussion has not ended");
  const indices = [...new Set(String(argv[1] || "").split(",").filter((x) => x.trim() !== "").map(Number))];
  if (!indices.length || indices.some((i) => !Number.isInteger(i) || i < 0)) fail(`bad to-do indices: ${argv[1]}`);
  const result = await openIssues(p, indices);
  if (result.error) fail(result.error);
  out(result);
}

// ---------------------------------------------------------------- main

async function main(argv) {
  const [cmd, ...rest] = argv;
  if (cmd === "new") return cmdNew(rest);
  if (cmd === "run") return cmdRun(rest);
  if (cmd === "issues") return cmdIssues(rest);
  if (INBOX_CMDS.includes(cmd)) return cmdDrop(cmd, rest);
  fail(`unknown command: ${cmd ?? ""}`);
}

main(process.argv.slice(2)).then(
  () => process.exit(0),
  (e) => {
    if (!(e instanceof Exit)) out({ error: oneLine(e && e.stack ? e.message : e) });
    process.exit(1);
  },
);
