// Open GitHub issues for the to-dos of an ended discussion (Node only; runner.mjs `issues`).
// Holds the discussion lock for the whole run. Each to-do is marked pending before gh runs, so a
// crash leaves a pending mark that is reported (check GitHub first), never retried on its own.

import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { entry } from "./record.js";
import { parseRemote, ghCommand, issueArgs, issueNumber } from "./github.js";
import { childEnv, run } from "./proc.mjs";
import { BEAT_MS, readState, writeState, acquire, owns, release } from "./store.mjs";

const GH_MS = 60 * 1000;
const PLATFORM = process.platform === "win32" ? "windows" : process.platform === "darwin" ? "macos" : "linux";
const oneLine = (s) => String(s ?? "").replace(/\s+/g, " ").trim().slice(0, 300);
const folderName = (f) => path.basename(path.resolve(f));

function remoteOf(folder) {
  const r = spawnSync("git", ["remote", "get-url", "origin"], { cwd: folder, encoding: "utf8", windowsHide: true });
  return r.status === 0 ? parseRemote(r.stdout.trim()) : null;
}

// STEWARD_CHAT_BIN_GH (tests): `node <file> <gh args>` in the folder; otherwise gh as the
// account the origin remote maps to. Returns { number, url } | { error, keepPending }.
async function openIssue(folder, title, body) {
  const remote = remoteOf(folder);
  const fake = process.env.STEWARD_CHAT_BIN_GH;
  let cmd;
  if (fake) {
    const repo = remote ? remote.slug : `local/${folderName(folder)}`;
    cmd = { cmd: process.execPath, args: [fake, ...issueArgs(repo, title, body)] };
  } else {
    if (!remote) return { error: `no GitHub remote with a known account in ${folder}` };
    const gc = ghCommand(PLATFORM, remote.account, issueArgs(remote.slug, title, body));
    cmd = { cmd: gc.cmd, args: gc.args };
  }
  const r = await run(cmd, { cwd: folder, timeoutMs: GH_MS, env: childEnv() });
  // A timeout or a success without a URL may still have created the issue: keep it pending.
  if (r.timedOut) return { error: "gh timed out", keepPending: true };
  if (r.code !== 0) return { error: oneLine(r.stderr || r.stdout || `gh exit code ${r.code}`) };
  const number = issueNumber(r.stdout);
  const url = (/https?:\/\/\S+\/issues\/\d+/.exec(r.stdout) || [null])[0];
  if (!number || !url) return { error: `gh printed no issue URL: ${oneLine(r.stdout)}`, keepPending: true };
  return { number, url };
}

// Returns { issues: [{index, number, url}], pending: [index], errors: [{index, error}] },
// or { error: "running" } when another holder's beat is fresh.
export async function openIssues(p, indices) {
  const id = acquire(p);
  if (!id) return { error: "running" };
  const result = { issues: [], pending: [], errors: [] };
  let beat = null;
  try {
    const state = readState(p.state);
    const save = () => writeState(p.state, state);
    state.issues = state.issues || [];
    state.runner = { id, beat: Date.now() };
    save();
    beat = setInterval(() => {
      try {
        state.runner.beat = Date.now();
        save();
      } catch (e) {
        process.stderr.write(`beat failed, retrying: ${e.message}\n`);
      }
    }, BEAT_MS);
    for (const index of indices) {
      const existing = state.issues.find((x) => x.index === index);
      if (existing) {
        if (existing.pending) result.pending.push(index);
        continue;
      }
      const todo = state.todos[index];
      if (!todo) {
        result.errors.push({ index, error: "no such to-do" });
        continue;
      }
      // The to-do names a folder basename; the first member with that folder owns the issue.
      const repo = String(todo.repo || "").toLowerCase();
      const m = state.members.find((x) => folderName(x.folder).toLowerCase() === repo);
      if (!m) {
        result.errors.push({ index, error: `unknown repo: ${todo.repo}` });
        continue;
      }
      // Taken over (our beat went stale): stop before anything reaches GitHub.
      if (!owns(p, id)) {
        result.errors.push({ index, error: "lock lost" });
        break;
      }
      const mark = { index, pending: true };
      state.issues.push(mark);
      save();
      const body = `${todo.detail}\n\nDiscussion record: doc/chat/${p.slug}.md (in ${folderName(state.repo)})`;
      const r = await openIssue(m.folder, todo.title, body);
      if (r.error) {
        if (!r.keepPending) state.issues.splice(state.issues.indexOf(mark), 1);
        save();
        result.errors.push({ index, error: r.error });
        continue;
      }
      state.issues[state.issues.indexOf(mark)] = { index, number: r.number, url: r.url };
      fs.appendFileSync(p.record, entry("issues", m.name, `#${r.number} ${todo.title}\n${r.url}`, new Date()));
      save();
      result.issues.push({ index, number: r.number, url: r.url });
    }
  } finally {
    if (beat) clearInterval(beat);
    release(p, id);
  }
  return result;
}
