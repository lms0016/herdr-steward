// Where each space belongs in the list: its repo's folder under Projects, which spaces share a
// repo, and what a machine has to say. Pure functions only (no "herdr" imports), tested in Node.

export const OTHER = "Other";
const HERE = "This computer";

const slash = (path) => String(path).replace(/\\/g, "/").replace(/\/+$/, "");

// The part of a path after its first folder named Projects: every machine keeps its repos in the
// same tree, whatever the disk or mount in front of it. Copied to mods/repo-open/tree.js.
export function relOf(path) {
  if (path == null) return null;
  const parts = slash(path).split("/");
  const at = parts.findIndex((p) => p.toLowerCase() === "projects");
  return at < 0 ? null : parts.slice(at + 1).filter(Boolean).join("/") || null;
}

export function headingOf(rel) {
  const at = rel == null ? -1 : rel.indexOf("/");
  return at < 0 ? OTHER : rel.slice(0, at);
}

// git's common folder -> the main checkout. A submodule's is inside the outer repo's .git.
export function mainOf(commonDir) {
  const path = slash(commonDir);
  const inside = path.indexOf("/.git/");
  if (inside >= 0) return path.slice(0, inside);
  return path.replace(/\/\.(?:git|bare)$/, "");
}

// git: { main } in a repo, null when git said there is none, undefined while it hasn't answered.
export function placeOf({ cwd, git, remembered }) {
  const main = git === undefined ? remembered : git?.main;
  if (main) return { rel: relOf(main), known: true };
  const rel = relOf(cwd);
  return { rel, known: git === null || rel !== null };
}

const compare = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
// Folder by folder, so "a/z" comes before "a-b/c".
function comparePaths(a, b) {
  const x = a.toLowerCase().split("/"), y = b.toLowerCase().split("/");
  for (let i = 0; i < Math.min(x.length, y.length); i++) if (x[i] !== y[i]) return compare(x[i], y[i]);
  return x.length - y.length;
}
const compareMachines = (a, b) => (a === b ? 0 : a === null ? -1 : b === null ? 1 : compare(a, b));
const machineOf = (item) => item.w.machine ?? null;

export function arrange(items) {
  const sorted = [...items].sort((a, b) => comparePaths(a.rel ?? a.w.name, b.rel ?? b.w.name)
    || compareMachines(machineOf(a), machineOf(b)) || a.i - b.i);

  // Worktrees go under the first space of their checkout, which is on the same machine (the
  // repo key names it). Without one they stand alone.
  const mains = new Set(sorted.filter((r) => r.g && !r.g.linked).map((r) => r.g.repo));
  const trees = new Map();
  const machines = new Map(); // repo path -> machines it is open on
  for (const item of sorted) {
    if (item.g?.linked && mains.has(item.g.repo)) trees.set(item.g.repo, [...(trees.get(item.g.repo) ?? []), item]);
    if (item.rel === null) continue;
    const key = item.rel.toLowerCase();
    machines.set(key, (machines.get(key) ?? new Set()).add(machineOf(item)));
  }

  const sections = new Map();
  const headed = new Set();
  for (const item of sorted) {
    if (item.g?.linked && mains.has(item.g.repo)) continue;
    const heading = headingOf(item.rel);
    const id = heading === OTHER ? "" : heading.toLowerCase();
    if (!sections.has(id)) sections.set(id, { heading, rows: [] });
    const { rows } = sections.get(id);
    const key = item.rel?.toLowerCase();
    const shared = machines.get(key)?.size > 1;
    const machine = machineOf(item);
    const repo = item.rel?.split("/").at(-1);
    if (shared && !headed.has(key)) {
      headed.add(key);
      rows.push({ kind: "repo", rel: item.rel, name: repo });
    }
    const own = (item.w.named || item.g?.linked) && item.w.name !== repo ? ` · ${item.w.name}` : "";
    rows.push({ kind: "space", item, depth: shared ? 1 : 0, tree: false, label: shared ? `${machine ?? HERE}${own}` : machine });
    if (!item.g || !trees.has(item.g.repo)) continue;
    for (const tree of trees.get(item.g.repo)) rows.push({ kind: "space", item: tree, depth: shared ? 2 : 0, tree: true, label: machine });
    trees.delete(item.g.repo);
  }
  const other = sections.get("");
  sections.delete("");
  return other ? [...sections.values(), other] : [...sections.values()];
}

const REBUILT = /^a different core answers there \("[^"]+"\)$/;

// What a machine's line says, null when it has nothing to say. `machine` is from `hc machine ls`,
// `layout` from machines(), `repair` a reconnect under way.
export function noticeOf(machine, layout, repair) {
  if (repair || (machine?.state === "unreachable" && REBUILT.test(machine.why ?? ""))) return "rebuilt";
  if (machine?.state === "needs_login") return "login";
  if (machine?.state !== "connected") return "offline";
  if (machine.keeps_running_after_logout === false) return "logout";
  return layout === "ready" || layout === "unavailable" ? null : "loading";
}
