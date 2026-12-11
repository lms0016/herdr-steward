// steward-chat watching: what the chat view polls every few seconds, and what counts as news.
// No "herdr" imports: every effect goes through io, so Node tests can fake it.

import { STALE_MS, chatTabName } from "./launch.js";

export const POLL_MS = 3000;
// An ended discussion changes only through this view's own issues run, which polls at once.
export const ENDED_POLL_MS = 30000;

export const recordPathOf = (statePath) => String(statePath).replace(/\.json$/i, ".md");

// A status change worth telling the owner about, or null. The first read (prev null) is never
// news: opening an old discussion must not announce it. Herdr's own toast and "Needs you"
// come from the runner's OSC 7501 status; the view shows this as a banner only.
export function transition(prev, next) {
  if (!prev || !next || prev.status === next.status) return null;
  const body = String(next.title ?? "");
  if (next.status === "waiting") {
    return { title: `Discussion paused at round ${next.turns?.round ?? "?"}: your ruling`, body };
  }
  if (next.status === "ended") return { title: "Discussion ended: conclusion ready", body };
  if (next.status === "stuck") {
    const reason = String(next.stuckReason ?? "");
    const m = /^(\S+) failed twice/.exec(reason);
    return m ? { title: `Discussion stuck: ${m[1]} failed twice`, body } : { title: "Discussion stuck", body: reason || body };
  }
  return null;
}

// One node process per poll: the state's text, the record's size in bytes, and the record
// itself only when its size differs from argv[3]. The mod API cannot stat a file outside the
// home folder, and paths are argv, never part of the code.
export const POLL_SCRIPT = [
  "const fs = require('fs');",
  "const [json, md, known] = process.argv.slice(1);",
  "const out = { json: fs.readFileSync(json, 'utf8'), size: 0 };",
  "try { out.size = fs.statSync(md).size; } catch {}",
  "if (String(out.size) !== known) {",
  "  try { out.record = fs.readFileSync(md, 'utf8'); } catch { out.record = ''; }",
  "  out.size = Buffer.byteLength(out.record, 'utf8');",
  "}",
  "process.stdout.write(JSON.stringify(out));",
].join("\n");

const lastLine = (s) => String(s ?? "").split(/\r?\n/).filter((l) => l.trim()).pop() ?? "";

// last = the previous answer or null. Any failure keeps last's state and record, with `error`.
export async function poll(io, statePath, last) {
  const kept = { state: last?.state ?? null, record: last?.record ?? null, size: last?.size ?? -1 };
  try {
    const r = await io.exec("node", ["-e", POLL_SCRIPT, statePath, recordPathOf(statePath), String(kept.size)], { timeout: 15000 });
    if (r.code !== 0) return { ...kept, error: String(r.stderr || r.stdout || `exit ${r.code}`).trim() };
    const out = JSON.parse(lastLine(r.stdout));
    const state = JSON.parse(out.json);
    const fresh = typeof out.record === "string";
    return { state, record: fresh ? out.record : kept.record, size: Number(out.size), error: null };
  } catch (e) {
    return { ...kept, error: String(e?.message ?? e) };
  }
}

// The chat tab this view lives in, as { space, tab }. Herdr tells a mod view neither its tab nor
// its space, so: the tab found before while it exists; else the focused tab if it carries this
// chat's name; else the first tab with that name. Null when no tab has the name.
export function findChatTab(spaceList, focused, title, prev) {
  const all = [];
  for (const s of spaceList ?? []) for (const t of s.tabs ?? []) all.push({ space: s.id, tab: t.id, name: t.name });
  if (prev) {
    const still = all.find((x) => x.tab === prev.tab);
    if (still) return { space: still.space, tab: still.tab };
  }
  const name = chatTabName(title);
  const pick = (focused && all.find((x) => x.tab === focused.tab && x.name === name)) || all.find((x) => x.name === name);
  return pick ? { space: pick.space, tab: pick.tab } : null;
}

// Whether a restart is due: the discussion is not over, its beat is stale, and the last attempt
// is at least STALE_MS old (a runner that fails to start is not retried every poll).
export function shouldEnsure(state, now, lastAttempt) {
  if (!state || state.status === "ended") return false;
  if (now - Number(state.runner?.beat ?? 0) < STALE_MS) return false;
  return now - lastAttempt >= STALE_MS;
}

// The runner's beat period (store.mjs BEAT_MS, 5 s) plus 1 s.
export const RECHECK_MS = 6000;

// Whether to restart the runner now. A stale beat seen for the first time may only mean the
// host just woke from sleep and the runner has not beaten yet, so it must still be stale
// RECHECK_MS later. staleSince: when shouldEnsure first held (null: not yet). Returns the next one.
export function ensureStep(state, now, lastAttempt, staleSince) {
  if (!shouldEnsure(state, now, lastAttempt)) return { go: false, staleSince: null };
  if (staleSince == null) return { go: false, staleSince: now };
  if (now - staleSince < RECHECK_MS) return { go: false, staleSince };
  return { go: true, staleSince: null };
}

// Whether this timer tick should poll: every tick unless the discussion has ended, then every
// ENDED_POLL_MS; `force` (after this view's own command) always polls.
export function pollDue(state, now, lastPoll, force) {
  if (force || state?.status !== "ended") return true;
  return now - lastPoll >= ENDED_POLL_MS;
}
