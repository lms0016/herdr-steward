// Markdown discussion record: write entries, read them back.
// Pure ES module: no Node imports, loads in QuickJS as well as Node.
// Times are written as ISO (UTC) and shown as local HH:MM.

import { SOURCES } from "./sources.js";

const MARKERS = {
  member: "🤖",
  owner: "🧑",
  decision: "⚖️",
  summary: "🔀",
  conclusion: "📋",
  issues: "🔗",
  note: "ℹ️",
};
const KIND_BY_MARKER = Object.fromEntries(Object.entries(MARKERS).map(([k, m]) => [m, k]));
const HEADING_RE = /^## (🤖|🧑|⚖️|🔀|📋|🔗|ℹ️) (.+?) · (\S+)\s*$/;
const MAX_SLUG = 60;

function pad(n) {
  return String(n).padStart(2, "0");
}

export function slug(topic, taken, now) {
  let s = String(topic || "")
    .replace(/[^A-Za-z0-9_-]+/g, "-")
    .replace(/-{2,}/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, MAX_SLUG)
    .replace(/-+$/g, "");
  if (!s) {
    s = `chat-${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}-${pad(now.getHours())}${pad(now.getMinutes())}`;
  }
  // Compare case-insensitively: Windows and macOS file systems treat names that differ in case as one file.
  const used = (taken || []).map((t) => String(t).toLowerCase());
  if (!used.includes(s.toLowerCase())) return s;
  for (let n = 2; ; n++) {
    const c = `${s}-${n}`;
    if (!used.includes(c.toLowerCase())) return c;
  }
}

export function header(state) {
  const who = state.members
    .map((m) => `${m.name} (${(SOURCES[m.source] || { label: m.source }).label})`)
    .join("、");
  return `# ${state.title}\n\n> 成員：${who}\n`;
}

export function entry(kind, who, text, at) {
  const marker = MARKERS[kind];
  if (!marker) throw new Error(`unknown entry kind: ${kind}`);
  const body = String(text)
    .split("\n")
    .map((l) => (/^#{1,2} /.test(l) ? `###${l.replace(/^#+/, "")}` : l))
    .join("\n")
    .trim();
  return `\n## ${marker} ${who} · ${at.toISOString()}\n\n${body}\n`;
}

export function messages(record) {
  const out = [];
  let cur = null;
  for (const line of String(record).split("\n")) {
    const m = HEADING_RE.exec(line);
    if (m) {
      if (cur) out.push(cur);
      const d = new Date(m[3]);
      const time = Number.isNaN(d.getTime()) ? "" : `${pad(d.getHours())}:${pad(d.getMinutes())}`;
      cur = { kind: KIND_BY_MARKER[m[1]], who: m[2], time, lines: [] };
    } else if (cur) {
      cur.lines.push(line);
    }
  }
  if (cur) out.push(cur);
  return out.map((c) => ({ kind: c.kind, who: c.who, time: c.time, text: c.lines.join("\n").trim() }));
}
