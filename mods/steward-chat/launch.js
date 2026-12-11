// steward-chat launching: create a discussion, open its chat tab, start (or restart) its runner.
// No "herdr" imports: every effect goes through io, so Node tests can fake it.
//   io = { exec, hc, run, platform, appHome, spaces: () => SpaceInfo[], focused: () => {...} | null,
//          readTextFile, now?: () => ms, wait?: (ms) => Promise }

// A runner is alive while its beat is younger than this (global constraint).
export const STALE_MS = 30000;

const now = (io) => (io.now ? io.now() : Date.now());

export function runnerPath(appHome) {
  const home = String(appHome).replace(/[\\/]+$/, "");
  const sep = home.includes("\\") && !home.includes("/") ? "\\" : "/";
  return [home, "mods", "steward-chat", "runner.mjs"].join(sep);
}

// The terminal name of a discussion's runner: unique per discussion, valid for `hc --name`.
export const runnerName = (state) => `sc-${String(state.id).slice(0, 8)}`;

// The runner prints one JSON line; the last non-empty line is the answer.
function lastJson(stdout) {
  const lines = String(stdout ?? "").split(/\r?\n/).filter((l) => l.trim());
  try {
    return lines.length ? JSON.parse(lines[lines.length - 1]) : null;
  } catch {
    return null;
  }
}

// The error a runner or hc printed as JSON, on stdout or stderr: a string, or hc's
// { kind, message, hint } object. Null when neither stream ends in such a line.
function jsonError(r) {
  for (const stream of [r?.stdout, r?.stderr]) {
    const e = lastJson(stream)?.error;
    if (e) return e;
  }
  return null;
}

const errorText = (r, fallback) => {
  const e = jsonError(r);
  if (e) return typeof e === "string" ? e : String(e.message ?? JSON.stringify(e));
  return String(r?.stderr ?? "").trim() || String(r?.stdout ?? "").trim() || fallback;
};

export async function checkNode(io) {
  try {
    const r = await io.exec("node", ["--version"], { timeout: 15000 });
    if (r.code === 0) return { ok: true, version: r.stdout.trim() };
  } catch {
    // not installed: same answer as a failing node
  }
  return { ok: false, error: "node is required" };
}

// form = { repo, topic, members: [{folder, source, model?}], rounds, scribe, say? }
export async function createDiscussion(io, form) {
  const topic = String(form.topic ?? "").trim();
  if (!topic) return { ok: false, error: "A topic is required." };
  if (!form.members?.length) return { ok: false, error: "Add at least one member." };
  const args = [
    runnerPath(io.appHome), "new",
    "--repo", form.repo,
    "--topic", topic,
    "--members", JSON.stringify(form.members),
    "--rounds", String(form.rounds ?? 3),
  ];
  if (form.scribe) args.push("--scribe", form.scribe);
  const say = String(form.say ?? "").trim();
  if (say) args.push("--say", say);
  try {
    const r = await io.exec("node", args, { cwd: form.repo, timeout: 60000 });
    const out = lastJson(r.stdout);
    if (r.code === 0 && out?.state) return { ok: true, state: out.state };
    return { ok: false, error: errorText(r, `runner new exited with ${r.code}`) };
  } catch (e) {
    return { ok: false, error: String(e?.message ?? e) };
  }
}

// where = { space, tab }: the chat tab the runner's terminal is labelled into, so Herdr
// adopts it there and shows its OSC 7501 status ("Needs you") for that tab.
export async function ensureRunner(io, statePath, state, where) {
  if (state.status === "ended") return { ok: true };
  if (now(io) - Number(state.runner?.beat ?? 0) < STALE_MS) return { ok: true };
  // Without both labels Herdr would not adopt the runner into the chat tab.
  if (!where?.space || !where?.tab) return { ok: false, error: "No chat tab to start the runner in." };
  const name = runnerName(state);
  // A terminal that came back from a reboot as a bare shell keeps the name: clear it first.
  for (const cmd of ["kill", "rm"]) {
    try {
      await io.hc([cmd, name]);
    } catch {
      // nothing to clear
    }
  }
  const args = [
    "run", "--bg", "--keep", "--no-parent", "--json",
    "--label", `herdr.space=${where.space}`, "--label", `herdr.tab=${where.tab}`,
    "--name", name, "--cwd", state.repo,
    "--", "node", runnerPath(io.appHome), "run", statePath,
  ];
  try {
    const r = await io.hc(args);
    if (r.code === 0) return { ok: true };
    // Another launcher (the start form, a reopen, a chat view) started it a moment ago:
    // a live terminal holds the runner's name, so the runner is there.
    if (jsonError(r)?.kind === "name_taken") return { ok: true };
    return { ok: false, error: errorText(r, `hc run exited with ${r.code}`) };
  } catch (e) {
    return { ok: false, error: String(e?.message ?? e) };
  }
}

const tabsOf = (io, space) => io.spaces().find((s) => s.id === space)?.tabs ?? [];
const tabIds = (io, space) => new Set(tabsOf(io, space).map((t) => t.id));
export const chatTabName = (title) => "💬 " + title;

// `run("tab.new")` gives back no id: the new tab is the one that wasn't in the space before.
// With focus: true it is also the focused tab, the fallback when the list hasn't caught up.
//
// reuse (only when reopening; a fresh start always opens a new tab):
//   a tab id  -> select that tab if it is still in the space (the form's own failed start);
//   "name"    -> select a tab named like this chat, so a live runner adopted there stays with
//                its chat view. Herdr exposes no tab or pane props, so the name is all there is:
//                two open discussions with the same title in one space are ambiguous here, and
//                the first such tab wins.
export async function openChat(io, { space, title, state, reuse = null }) {
  const tabs = tabsOf(io, space);
  const existing = !reuse ? null
    : reuse === "name" ? tabs.find((t) => t.name === chatTabName(title))
    : tabs.find((t) => t.id === reuse);
  if (existing) {
    io.run("tab.select", { id: existing.id });
    return { ok: true, tab: existing.id };
  }
  const before = tabIds(io, space);
  io.run("tab.new", { space, name: chatTabName(title), mod: "steward-chat", props: { state }, focus: true });
  for (let i = 0; i < 10; i++) {
    const added = [...tabIds(io, space)].find((id) => !before.has(id));
    if (added) return { ok: true, tab: added };
    const f = io.focused?.();
    if (f?.space === space && f.tab && !before.has(f.tab)) return { ok: true, tab: f.tab };
    if (io.wait) await io.wait(100);
  }
  return { ok: false, error: "The chat tab opened, but Herdr did not report its id." };
}

async function readState(io, statePath) {
  try {
    const text = await io.readTextFile(statePath);
    return text ? JSON.parse(text) : null;
  } catch {
    return null;
  }
}

// The start form's Start button: new discussion -> chat tab -> runner in that tab.
// Once the discussion exists, the answer carries `state` even on failure, so a retry
// reopens it instead of creating a second one.
export async function startDiscussion(io, form, space) {
  const made = await createDiscussion(io, form);
  if (!made.ok) return made;
  return { ...(await open(io, made.state, space, null)), state: made.state };
}

// A click on an earlier discussion: chat tab, and the runner unless it ended.
// `tab`: the chat tab a failed start already opened for it; else an open tab of the same name.
export const reopenDiscussion = (io, statePath, space, tab = null) => open(io, statePath, space, tab ?? "name");

async function open(io, statePath, space, reuse) {
  const state = await readState(io, statePath);
  if (!state) return { ok: false, error: `Cannot read ${statePath}` };
  const chat = await openChat(io, { space, title: state.title, state: statePath, reuse });
  if (!chat.ok) return chat;
  const runner = await ensureRunner(io, statePath, state, { space, tab: chat.tab });
  if (!runner.ok) return { ok: false, error: `Runner did not start: ${runner.error}`, state: statePath, tab: chat.tab };
  return { ok: true, state: statePath, tab: chat.tab };
}

// Lists doc/chat/*.json under the repo, newest first. Run through node because the mod API
// cannot list a directory outside the home folder (`herdr` only reads single files, and
// fs/promises reads only under home); the repo path is argv[1], never part of the code.
const LIST_SCRIPT = [
  "const fs = require('fs'), p = require('path');",
  "const d = p.join(process.argv[1], 'doc', 'chat');",
  "let out = [];",
  "try {",
  "  for (const n of fs.readdirSync(d)) {",
  "    if (!n.toLowerCase().endsWith('.json')) continue;",
  "    const f = p.join(d, n);",
  "    try {",
  "      const s = JSON.parse(fs.readFileSync(f, 'utf8'));",
  "      out.push({ title: String(s.title || n), state: f, status: String(s.status || ''), mtime: fs.statSync(f).mtimeMs });",
  "    } catch {}",
  "  }",
  "} catch {}",
  "out.sort((a, b) => b.mtime - a.mtime);",
  "process.stdout.write(JSON.stringify(out));",
].join("\n");

export async function listDiscussions(io, repo) {
  try {
    const r = await io.exec("node", ["-e", LIST_SCRIPT, repo], { timeout: 30000 });
    const list = r.code === 0 ? lastJson(r.stdout) : null;
    if (!Array.isArray(list)) return [];
    return list.map((d) => ({ title: String(d.title), state: String(d.state), status: String(d.status) }));
  } catch {
    return [];
  }
}
