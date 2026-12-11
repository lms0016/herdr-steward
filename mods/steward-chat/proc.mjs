// Child processes for the steward-chat runner (Node only): find a CLI, run it with the prompt
// on stdin, time it out, kill its whole tree, and read `git status` for the read-only alarm.

import { spawn, spawnSync } from "node:child_process";
import { accessSync, statSync, constants } from "node:fs";
import path from "node:path";

const WIN = process.platform === "win32";
const CMD_META = /([()\][%!^"`<>&|;, *?])/g;

// The member must not think it runs inside Claude Code. `call` (memberCall / scribeCall) may
// name variables to drop (`unsetEnv`, any letter case: Windows names ignore it) and to set (`env`).
export function childEnv(env = process.env, call = null) {
  const drop = new Set((call?.unsetEnv ?? []).map((k) => k.toUpperCase()));
  const out = {};
  for (const [k, v] of Object.entries(env)) {
    if (k === "CLAUDECODE" || k.startsWith("CLAUDE_CODE_")) continue;
    if (drop.has(k.toUpperCase())) continue;
    out[k] = v;
  }
  return { ...out, ...(call?.env ?? {}) };
}

function isFile(p) {
  try {
    return statSync(p).isFile();
  } catch {
    return false;
  }
}

function kindOf(file) {
  const ext = path.extname(file).toLowerCase();
  if (ext === ".js" || ext === ".mjs" || ext === ".cjs") return "node";
  if (WIN && (ext === ".cmd" || ext === ".bat")) return "cmd";
  return "exe";
}

// STEWARD_CHAT_BIN_<NAME> (tests) wins; else PATH: <bin>.exe then <bin>.cmd per folder on Windows, <bin> elsewhere.
export function resolveBin(bin, env = process.env) {
  const override = env[`STEWARD_CHAT_BIN_${bin.toUpperCase()}`];
  if (override) return isFile(override) ? { file: override, kind: kindOf(override) } : null;
  const dirs = String(env.PATH || env.Path || "").split(path.delimiter).filter(Boolean);
  for (const dir of dirs) {
    if (WIN) {
      for (const ext of [".exe", ".cmd"]) {
        const f = path.join(dir, bin + ext);
        if (isFile(f)) return { file: f, kind: kindOf(f) };
      }
    } else {
      const f = path.join(dir, bin);
      try {
        accessSync(f, constants.X_OK);
        if (isFile(f)) return { file: f, kind: "exe" };
      } catch {
        // not here
      }
    }
  }
  return null;
}

// cmd.exe quoting (the cross-spawn scheme): MSVC-quote, then caret-escape cmd's metacharacters.
// A .cmd launcher re-parses %* once more, so arguments are escaped twice.
function cmdArg(arg) {
  let a = String(arg).replace(/(\\*)"/g, '$1$1\\"').replace(/(\\*)$/, "$1$1");
  a = `"${a}"`;
  return a.replace(CMD_META, "^$1").replace(CMD_META, "^$1");
}

export function command(resolved, args) {
  if (resolved.kind === "node") return { cmd: process.execPath, args: [resolved.file, ...args], verbatim: false };
  if (resolved.kind === "cmd") {
    const line = [resolved.file.replace(CMD_META, "^$1"), ...args.map(cmdArg)].join(" ");
    return { cmd: process.env.ComSpec || "cmd.exe", args: ["/d", "/s", "/c", `"${line}"`], verbatim: true };
  }
  return { cmd: resolved.file, args, verbatim: false };
}

// Windows: taskkill the tree. Elsewhere the child leads its own process group (spawned detached).
export function killTree(child) {
  if (!child || child.pid == null) return;
  try {
    if (WIN) spawnSync("taskkill", ["/PID", String(child.pid), "/T", "/F"], { windowsHide: true, stdio: "ignore" });
    else process.kill(-child.pid, "SIGKILL");
  } catch {
    // already gone
  }
}

// Run one command. stdin text goes in and is closed; stdout lines go to onLine (the agy guard),
// which may return a reason to stop: the tree is killed and the reason returned as `guard`.
// Resolves { code, stdout, stderr, timedOut, guard }; never rejects.
export function run(cmd, { cwd, stdin = "", timeoutMs = 0, env = process.env, onLine = null, onSpawn = null } = {}) {
  return new Promise((resolve) => {
    let child;
    try {
      child = spawn(cmd.cmd, cmd.args, {
        cwd,
        env,
        windowsHide: true,
        windowsVerbatimArguments: !!cmd.verbatim,
        detached: !WIN,
        stdio: ["pipe", "pipe", "pipe"],
      });
    } catch (e) {
      resolve({ code: -1, stdout: "", stderr: e.message, timedOut: false, guard: null });
      return;
    }
    if (onSpawn) onSpawn(child);
    let stdout = "";
    let stderr = "";
    let partial = "";
    let timedOut = false;
    let guard = null;
    let settled = false;
    let exitCode = null;
    let grace = null;
    const timer = timeoutMs > 0 ? setTimeout(() => ((timedOut = true), killTree(child)), timeoutMs) : null;
    const finish = (code) => {
      if (settled) return;
      settled = true;
      if (timer) clearTimeout(timer);
      if (grace) clearTimeout(grace);
      resolve({ code, stdout, stderr, timedOut, guard });
    };
    const line = (l) => {
      if (!onLine || guard) return;
      const g = onLine(l);
      if (g) {
        guard = g;
        killTree(child);
      }
    };
    child.stdout.setEncoding("utf8");
    child.stderr.setEncoding("utf8");
    child.stdout.on("data", (d) => {
      stdout += d;
      partial += d;
      const parts = partial.split("\n");
      partial = parts.pop();
      for (const p of parts) line(p);
    });
    child.stderr.on("data", (d) => (stderr += d));
    child.stdin.on("error", () => {});
    child.on("error", (e) => {
      stderr += e.message;
      finish(-1);
    });
    child.on("exit", (code) => {
      exitCode = code;
      // A grandchild may hold the pipes open; do not wait for it forever.
      grace = setTimeout(() => finish(exitCode), 2000);
    });
    child.on("close", (code) => {
      if (partial) line(partial);
      finish(code == null ? exitCode : code);
    });
    child.stdin.end(stdin, "utf8");
  });
}

// The runner's own files, as a pathspec relative to the member folder: the main repo's doc/chat
// when the main repo is the folder or inside it, else the folder's own doc/chat.
export function chatPathspec(folder, mainRepo) {
  if (mainRepo) {
    const rel = path.relative(path.resolve(folder), path.resolve(mainRepo));
    if (!rel) return "doc/chat";
    if (rel !== ".." && !rel.startsWith(".." + path.sep) && !path.isAbsolute(rel)) {
      return rel.split(path.sep).join("/") + "/doc/chat";
    }
  }
  return "doc/chat";
}

// `git status` entries under a folder, except the runner's own files (chatPathspec). null: not a git repo.
// Porcelain paths are relative to the work-tree root, so the folder and the exclusion are given as
// pathspecs (relative to cwd) instead of filtering the output: the folder may be a subfolder.
export function gitStatus(folder, mainRepo = null) {
  const args = ["status", "--porcelain", "-z", "--untracked-files=all", "--", ".", `:(exclude)${chatPathspec(folder, mainRepo)}`];
  const r = spawnSync("git", args, {
    cwd: folder,
    encoding: "utf8",
    windowsHide: true,
  });
  if (r.status !== 0 || r.error) return null;
  const out = [];
  const tokens = r.stdout.split("\0");
  for (let i = 0; i < tokens.length; i++) {
    const t = tokens[i];
    if (t.length < 4) continue;
    const xy = t.slice(0, 2);
    const p = t.slice(3);
    if (/[RC]/.test(xy)) i++; // the original path follows a rename or copy
    out.push(`${xy} ${p}`);
  }
  return out;
}

// Paths whose status differs between two gitStatus results.
export function changedPaths(before, after) {
  if (!before || !after) return [];
  const a = new Set(before);
  const b = new Set(after);
  const diff = [...after.filter((x) => !a.has(x)), ...before.filter((x) => !b.has(x))];
  return [...new Set(diff.map((x) => x.slice(3)))];
}
