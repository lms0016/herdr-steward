// steward-diff: turn a file's diff into side-by-side rows. Pure (no "herdr" imports), tested in Node.

// The same limits as the shipped changes panel.
export const MAX_LINES = 1500;
export const MAX_LINE_CHARS = 4000;
const TRUNCATED = "… (line truncated)";

// Text draws a tab as nothing: pad each to the next 4-column stop.
export const untab = (text) => text.replace(/[^\t]*\t/g, (s) => s.slice(0, -1).padEnd((s.length - 1) - (s.length - 1) % 4 + 4));

// `git diff` output -> its hunk lines (from the first "@@"), or null when it has none
// (no change left, or a binary file).
export function hunkLines(stdout) {
  const all = String(stdout ?? "").replace(/\n$/, "").split("\n");
  const first = all.findIndex((l) => l.startsWith("@@"));
  return first < 0 ? null : all.slice(first);
}

// A file Git does not track yet: every line is an addition.
export function addedLines(text) {
  if (!text) return [];
  const lines = text.replace(/\n$/, "").split("\n");
  return [`@@ -0,0 +1,${lines.length} @@`, ...lines.map((l) => `+${l}`)];
}

export function limitLines(lines) {
  const cut = lines.length > MAX_LINES;
  return {
    cut,
    lines: lines.slice(0, MAX_LINES).map((l) => l.length > MAX_LINE_CHARS ? l.slice(0, MAX_LINE_CHARS) + TRUNCATED : l),
  };
}

export function counts(lines) {
  let add = 0, del = 0;
  for (const l of lines) {
    if (l.startsWith("@@")) continue;
    if (l[0] === "+") add++;
    else if (l[0] === "-") del++;
  }
  return { add, del };
}

// Rows of { kind: "hunk", text } or { kind: "line", left, right }, where a side is
// { number, text, change } or null. A run of removed lines is paired, row by row, with the
// run of added lines right after it; the longer run leaves the other side empty.
export function sideBySide(lines) {
  const rows = [];
  let old = 0, next = 0, dels = [], adds = [];
  const side = (number, raw, change) => ({ number, text: untab(raw.slice(1)) || " ", change });
  const flush = () => {
    for (let i = 0; i < Math.max(dels.length, adds.length); i++) {
      rows.push({ kind: "line", left: dels[i] ?? null, right: adds[i] ?? null });
    }
    dels = []; adds = [];
  };
  for (const line of lines) {
    const hunk = /^@@ -(\d+)(?:,\d+)? \+(\d+)/.exec(line);
    if (hunk) {
      flush();
      old = +hunk[1]; next = +hunk[2];
      rows.push({ kind: "hunk", text: line });
      continue;
    }
    const kind = line[0];
    if (kind === "-") {
      if (adds.length) flush();
      dels.push(side(old++, line, "-"));
    } else if (kind === "+") {
      adds.push(side(next++, line, "+"));
    } else if (kind === " ") {
      flush();
      rows.push({ kind: "line", left: side(old++, line, " "), right: side(next++, line, " ") });
    }
    // Anything else ("\ No newline at end of file") is not a line of the file.
  }
  flush();
  return rows;
}
