// steward-chat chat view: the text and choices the view shows for a state, as pure functions.
// No "herdr" imports, so Node tests can check them.

import { SOURCES } from "./sources.js";
import { folderName } from "./names.js";

// Member colors, by member order: theme ansi names, so light and dark themes both work.
export const PALETTE = ["ansi4", "ansi2", "ansi5", "ansi6", "ansi3", "ansi1"];

export const roundText = (state) => `Round ${state?.turns?.round ?? 1} / ${state?.turns?.maxRounds ?? "?"}`;

// The status part of the top bar; "" while running (the round says it all).
export function statusText(state) {
  switch (state?.status) {
    case "paused": return "Paused";
    case "waiting": return `⏸ ${roundText(state)}: your ruling`;
    case "concluding": return "Writing the conclusion…";
    case "stuck": return "Stuck";
    case "ended": return "✓ Ended";
    default: return "";
  }
}

// One chip per member: "<Source>@<name>" (the name is what `@` takes), ● while speaking.
export function chips(state) {
  return (state?.members ?? []).map((m, i) => {
    const label = SOURCES[m.source]?.label ?? m.source;
    const speaking = state.speaking === m.name;
    return { name: m.name, text: `${label}@${m.name}${speaking ? " ●" : ""}`, speaking, color: PALETTE[i % PALETTE.length] };
  });
}

export function premiumText(state) {
  if (!(state?.members ?? []).some((m) => m.source === "copilot")) return null;
  return `Copilot: ${Number(state.premium ?? 0)} premium`;
}

// The theme color name for an entry's author: members by order, the owner and notes by role.
export function colorOf(state, entry) {
  if (entry.kind === "owner" || entry.kind === "decision") return "accent";
  if (entry.kind === "note") return "dim";
  const i = (state?.members ?? []).findIndex((m) => m.name === entry.who);
  return i < 0 ? "foreground" : PALETTE[i % PALETTE.length];
}

// Member entries read "<Source> @ <folder>" (as in the spec's sketch); others by role.
export function entryLabel(entry, state) {
  switch (entry.kind) {
    case "owner": return "You";
    case "decision": return "Your ruling";
    case "summary": return `Disagreements · ${entry.who}`;
    case "conclusion": return `Conclusion · ${entry.who}`;
    case "issues": return `Issue · ${entry.who}`;
    case "note": return `Note · ${entry.who}`;
    default: {
      const m = (state?.members ?? []).find((x) => x.name === entry.who);
      return m ? `${SOURCES[m.source]?.label ?? m.source} @ ${folderName(m.folder)}` : entry.who;
    }
  }
}

export function latest(entries, kind) {
  for (let i = entries.length - 1; i >= 0; i--) if (entries[i].kind === kind) return entries[i];
  return null;
}

// What the bottom bar offers. `input`: the text field; `send`: Enter and Send drop a `say`.
// Buttons carry the runner command they run; Decide sends the input text.
export function controls(status) {
  const end = { id: "end", label: "End", cmd: "end" };
  switch (status) {
    case "running": return { input: true, send: true, buttons: [{ id: "pause", label: "Pause", cmd: "pause" }, end] };
    case "paused": return { input: true, send: true, buttons: [{ id: "resume", label: "Resume", cmd: "resume" }, end] };
    case "stuck": return { input: true, send: true, buttons: [{ id: "resume", label: "Resume", cmd: "resume" }, end] };
    case "waiting":
      return {
        input: true,
        send: false,
        buttons: [
          { id: "decide", label: "Decide", cmd: "decide", text: true },
          { id: "more", label: "One more round", cmd: "more" },
          { id: "end", label: "End without ruling", cmd: "end" },
        ],
      };
    default: return { input: false, send: false, buttons: [] };
  }
}

// The runner's argv for an inbox command; text is its own argv element, never spliced.
export function inboxArgs(runner, cmd, statePath, text) {
  const args = [runner, cmd, statePath];
  const t = String(text ?? "").trim();
  if (t) args.push(t);
  return args;
}

// The runner's one-line JSON answer, or { error } from stderr or the exit code.
export function runnerAnswer(r) {
  const line = String(r?.stdout ?? "").split(/\r?\n/).filter((l) => l.trim()).pop();
  let out = null;
  try {
    out = line ? JSON.parse(line) : null;
  } catch {
    out = null;
  }
  if (r?.code === 0 && out && !out.error) return out;
  return { error: out?.error || String(r?.stderr ?? "").trim() || line || `runner exited with ${r?.code}` };
}

// To-dos with what became of them: an issue { number, url }, pending (may exist), or neither.
export function todoRows(state) {
  const issues = state?.issues ?? [];
  return (state?.todos ?? []).map((t, index) => {
    const mark = issues.find((x) => x.index === index) ?? null;
    return {
      index,
      title: t.title,
      repo: t.repo,
      detail: t.detail,
      issue: mark && !mark.pending ? { number: mark.number, url: mark.url } : null,
      pending: Boolean(mark?.pending),
    };
  });
}

export const PENDING_WARNING = "may already exist on GitHub: check before retrying";

// The `issues` answer as lines for the view.
export function issuesText(result) {
  if (result?.error) return { ok: [], warnings: [], errors: [result.error] };
  const ok = (result?.issues ?? []).map((x) => `To-do ${x.index + 1}: #${x.number} ${x.url}`);
  const warnings = (result?.pending ?? []).map((i) => `To-do ${i + 1} ${PENDING_WARNING}`);
  const errors = (result?.errors ?? []).map((x) => `To-do ${x.index + 1}: ${x.error}`);
  return { ok, warnings, errors };
}

// The conclusion without its to-do section: the view lists the to-dos itself, with checkboxes
// that work (the record's "- [ ]" items are only text).
export function conclusionBody(text) {
  const lines = String(text ?? "").split("\n");
  const at = lines.findIndex((l) => l.trim() === "待辦：");
  return (at < 0 ? lines : lines.slice(0, at)).join("\n").trim();
}

// A short hash of a text (djb2, base 36): element ids that change when the text changes.
export function textHash(text) {
  let h = 5381;
  const s = String(text ?? "");
  for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) | 0;
  return (h >>> 0).toString(36);
}

// Element ids for entries, built from their content, so one entry keeps its id when another
// moves in or out of the list (a panel taking the latest summary, say). Repeats get -2, -3.
export function entryKeys(entries) {
  const seen = new Map();
  return entries.map((e) => {
    const base = `${e.kind}-${e.who}-${e.time}-${textHash(e.text)}`;
    const n = (seen.get(base) ?? 0) + 1;
    seen.set(base, n);
    return n === 1 ? base : `${base}-${n}`;
  });
}

// Enter while waiting never sends a ruling: it says which button does.
export const waitingHint = (status) => (status === "waiting" ? "Use Decide to send a ruling." : "");

// ---------------------------------------------------------------- queued owner messages
// The runner reads its inbox only between turns, so a `say` or `decide` reaches the record
// after the current speaker finishes. Until then the view lists it as queued.

// The record trims text and turns "#"/"##" headings into "###": compare without either.
const plain = (text) => String(text ?? "").replace(/^#+\s*/gm, "").replace(/\s+/g, " ").trim();

const matches = (entries, kind, text) => entries.filter((e) => e.kind === kind && plain(e.text) === plain(text)).length;

// A just-sent command as a queued item: `base` counts the same messages already in the record.
export function queuedItem(cmd, text, entries) {
  const kind = cmd === "decide" ? "decision" : "owner";
  return { kind, text: String(text ?? "").trim(), base: matches(entries, kind, text) };
}

// The items the record does not hold yet. The n-th queued copy of one text needs base + n matches.
export function stillQueued(pending, entries) {
  const seen = new Map();
  return pending.filter((p) => {
    const key = `${p.kind}\n${plain(p.text)}`;
    const n = (seen.get(key) ?? 0) + 1;
    seen.set(key, n);
    return matches(entries, p.kind, p.text) < p.base + n;
  });
}

export const queuedLabel = (speaking) =>
  speaking ? `queued — delivered after ${speaking} finishes` : "queued — delivered shortly";

// Member text is Markdown from a CLI the repo can steer: an image (`![x](https://host/?d=…)`,
// or the reference form `![x][r]`) could make the view fetch a URL. Escaping `![` keeps it text.
export const noImages = (text) => String(text ?? "").replace(/!\[/g, "!\\[");
