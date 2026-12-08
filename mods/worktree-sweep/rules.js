// worktree-sweep rules: parse git's output and decide whether a worktree is safe to remove.
// Pure functions only (no "herdr" imports), tested in Node.

// Ignored folders and files that are build output or tool caches wherever they sit.
const ALWAYS = new Set(["node_modules", "__pycache__", ".pytest_cache", ".venv", "obj", ".ruff_cache", ".testmondata"]);
// Ignored folders whose names are common words: build output only beside a project file.
const BESIDE_PROJECT = new Set(["bin", "dist", "build"]);

const records = (z) => String(z ?? "").split("\0");

// `git worktree list --porcelain -z` -> one entry per worktree, the main checkout first.
// Records are NUL-separated fields ended by an empty field, so paths may hold anything.
export function parseWorktreeList(z) {
  const out = [];
  let cur = null;
  for (const field of records(z)) {
    if (field === "") {
      if (cur) out.push(cur);
      cur = null;
      continue;
    }
    const sp = field.indexOf(" ");
    const key = sp < 0 ? field : field.slice(0, sp);
    const value = sp < 0 ? null : field.slice(sp + 1);
    if (key === "worktree") cur = { path: value, head: "", branch: null, locked: null, prunable: false, bare: false };
    else if (!cur) continue;
    else if (key === "HEAD") cur.head = value;
    else if (key === "branch") cur.branch = value.replace(/^refs\/heads\//, "");
    else if (key === "locked") cur.locked = value ?? "";
    else if (key === "prunable") cur.prunable = true;
    else if (key === "bare") cur.bare = true;
  }
  if (cur) out.push(cur);
  return out;
}

// `git status --porcelain=v1 -z --ignored` -> ignored paths ("!!") and every other changed path.
// A rename or copy record is followed by a field holding its source path: that one is skipped.
export function parseStatus(z) {
  const changes = [];
  const ignored = [];
  const fields = records(z);
  for (let i = 0; i < fields.length; i++) {
    const f = fields[i];
    if (f.length < 4) continue;
    const code = f.slice(0, 2);
    const path = f.slice(3);
    if (code === "!!") ignored.push(path);
    else changes.push(path);
    if (code[0] === "R" || code[0] === "C") i++;
  }
  return { changes, ignored };
}

// The ignored paths that are not build output. projectDirs: folders (relative, "/"-separated,
// "" for the top) that hold a project file, where bin/dist/build count as build output too.
export function ignoredBlockers(ignored, projectDirs) {
  return ignored.filter((path) => {
    const parts = String(path).replace(/\\/g, "/").split("/").filter(Boolean);
    const isArtifact = parts.some((name, i) =>
      ALWAYS.has(name) || (BESIDE_PROJECT.has(name) && projectDirs.has(parts.slice(0, i).join("/"))));
    return !isArtifact;
  });
}

const firstFew = (label, items) =>
  `${label}: ${items.slice(0, 3).join(", ")}${items.length > 3 ? `, …and ${items.length - 3} more` : ""}`;

// The checks of one worktree -> whether it may be removed, and why not.
export function verdict(c) {
  if (c.error) return { removable: false, reasons: [c.error] };
  const reasons = [];
  if (c.locked !== null && c.locked !== undefined) reasons.push(c.locked ? `Locked: ${c.locked}` : "Locked");
  if (c.merged === false) reasons.push("Not merged");
  else if (c.merged !== true) reasons.push("Merge state unknown");
  if (c.changes?.length) reasons.push(firstFew("Uncommitted changes", c.changes));
  if (c.blockers?.length) reasons.push(firstFew("Ignored files", c.blockers));
  for (const s of c.submodules ?? []) reasons.push(s);
  return { removable: reasons.length === 0, reasons };
}
