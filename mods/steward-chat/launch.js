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

const errorText = (r, fallback) =>
  lastJson(r?.stdout)?.error || String(r?.stderr ?? "").trim() || String(r?.stdout ?? "").trim() || fallback;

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
  const name = runnerName(state);
  // A terminal that came back from a reboot as a bare shell keeps the name: clear it first.
  for (const cmd of ["kill", "rm"]) {
    try {
      await io.hc([cmd, name]);
    } catch {
      // nothing to clear
    }
  }
  const labels = where?.space && where?.tab
    ? ["--label", `herdr.space=${where.space}`, "--label", `herdr.tab=${where.tab}`]
    : [];
  const args = [
    "run", "--bg", "--keep", "--no-parent", "--json", ...labels,
    "--name", name, "--cwd", state.repo,
    "--", "node", runnerPath(io.appHome), "run", statePath,
  ];
  try {
    const r = await io.hc(args);
    if (r.code === 0) return { ok: true };
    return { ok: false, error: errorText(r, `hc run exited with ${r.code}`) };
  } catch (e) {
    return { ok: false, error: String(e?.message ?? e) };
  }
}

const tabIds = (io, space) => new Set((io.spaces().find((s) => s.id === space)?.tabs ?? []).map((t) => t.id));

// `run("tab.new")` gives back no id: the new tab is the one that wasn't in the space before.
// With focus: true it is also the focused tab, the fallback when the list hasn't caught up.
export async function openChat(io, { space, title, state }) {
  const before = tabIds(io, space);
  io.run("tab.new", { space, name: "💬 " + title, mod: "steward-chat", props: { state }, focus: true });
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
export async function startDiscussion(io, form, space) {
  const made = await createDiscussion(io, form);
  if (!made.ok) return made;
  return open(io, made.state, space);
}

// A click on an earlier discussion: chat tab, and the runner unless it ended.
export const reopenDiscussion = (io, statePath, space) => open(io, statePath, space);

async function open(io, statePath, space) {
  const state = await readState(io, statePath);
  if (!state) return { ok: false, error: `Cannot read ${statePath}` };
  const chat = await openChat(io, { space, title: state.title, state: statePath });
  if (!chat.ok) return chat;
  const runner = await ensureRunner(io, statePath, state, { space, tab: chat.tab });
  if (!runner.ok) return { ok: false, error: `Runner did not start: ${runner.error}`, state: statePath, tab: chat.tab };
  return { ok: true, state: statePath, tab: chat.tab };
}

// Lists doc/chat/*.json under the repo, newest first. Run through node because a mod's
// fs may only read inside the home folder; the repo path is argv[1], never part of the code.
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
