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

// The rendered Markdown's selection to ask about, from its on_selection_change report.
// Clicking Ask clears the selection before the click lands, so a cleared or unmappable
// report keeps the previous range.
export function keepRange(prev, selection) {
  const r = selection?.range;
  return r && r.start !== r.end ? { start: r.start, end: r.end } : prev;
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
  return platform === "macos" || platform === "windows" ? s.toLowerCase() : s;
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

// The agent to hand a question about `file` to, or null.
// io = { agents(): AgentInfo[], hc(args), exec(cmd, args, { cwd, on }) }; hc and exec resolve
// with { code, stdout }. `on`: the file's machine (null for this one).
export async function findAgent(io, file, on, platform) {
  const dir = String(file).replace(/[\\/][^\\/]*$/, "") || "/";
  let root;
  try {
    const r = await io.exec("git", ["rev-parse", "--show-toplevel"], { cwd: dir, on });
    if (r.code !== 0) return null;
    root = r.stdout.trim();
  } catch {
    return null;
  }
  if (!root) return null;
  const here = (a) => (on ? a.address.startsWith(`${on}/`) : !a.address.includes("/"));
  const list = io.agents().filter(here);
  const candidates = [];
  for (const a of list) {
    try {
      const r = await io.hc(["get", a.address, "--json"]);
      if (r.code !== 0) continue;
      const cwd = JSON.parse(r.stdout)?.foreground?.cwd;
      if (cwd) candidates.push({ address: a.address, cwd, focused: a.focused, seq: a.seq });
    } catch {
      // Finished or unreachable: not a candidate.
    }
  }
  const address = pickAgent(file, root, candidates, platform);
  const hit = address && list.find((a) => a.address === address);
  return hit ? { address: hit.address, space: hit.space, tab: hit.tab } : null;
}
