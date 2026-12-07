// steward-viewer: where a selection is, and which agent should hear about it.
// Pure (no "herdr" imports) except findAgent, which takes its I/O as `io`; tested in Node.

// UTF-16 offsets into `text` -> 1-based line numbers. A selection that ends right
// after a newline (a triple-clicked line) does not reach into the next line.
export function lineSpan(text, start, end) {
  const lo = Math.max(0, Math.min(start, end));
  let hi = Math.max(start, end);
  if (hi > lo && text[hi - 1] === "\n") hi -= 1;
  const lineAt = (i) => {
    let n = 1;
    for (let k = 0; k < i && k < text.length; k++) if (text[k] === "\n") n++;
    return n;
  };
  const from = lineAt(lo);
  const to = hi > lo ? lineAt(hi - 1) : from;
  return { from, to };
}

// "<file>:<from>-<to> " (or "<file>:<line> "), with a space to type the question after.
export function locationOf(file, text, start, end) {
  const { from, to } = lineSpan(text, start, end);
  return from === to ? `${file}:${from} ` : `${file}:${from}-${to} `;
}

// Forward slashes, no trailing slash (but "/" stays), lower case where the file system ignores case.
function norm(p, platform) {
  let s = String(p ?? "").replace(/\\/g, "/");
  while (s.length > 1 && s.endsWith("/")) s = s.slice(0, -1);
  return platform === "darwin" || platform === "win32" ? s.toLowerCase() : s;
}

export function samePath(a, b, platform) {
  return norm(a, platform) === norm(b, platform);
}

// True when `child` is `parent` or below it; "/r/ab" is not below "/r/a".
export function isInside(child, parent, platform) {
  const c = norm(child, platform), p = norm(parent, platform);
  if (c === p) return true;
  return c.startsWith(p.endsWith("/") ? p : p + "/");
}

// The agent working closest to `file` inside its git root `root`: the deepest cwd wins,
// then the focused one, then the most recently changed (highest seq). Null if none.
export function pickAgent(file, root, candidates, platform) {
  let best = null;
  for (const c of candidates) {
    if (!c.cwd || !isInside(c.cwd, root, platform) || !isInside(file, c.cwd, platform)) continue;
    const depth = norm(c.cwd, platform).length;
    const better = !best
      || depth > best.depth
      || (depth === best.depth && (Boolean(c.focused) > Boolean(best.c.focused)
        || (Boolean(c.focused) === Boolean(best.c.focused) && (c.seq ?? 0) > (best.c.seq ?? 0))));
    if (better) best = { c, depth };
  }
  return best ? best.c.address : null;
}
