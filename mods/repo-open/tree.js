// The repo tree behind the menu: every machine's clones and the GitHub list in one, the search
// over it, and the space already showing a repo. Pure functions only (no "herdr" imports).

import { destination, slugOf } from "./rules.js";

const OTHER = "Other";
const slash = (path) => String(path).replace(/\\/g, "/").replace(/\/+$/, "");

// Copied from mods/steward-side/groups.js (a mod can't import another mod's files);
// tests/repo-open-tree.test.js checks the two copies agree.
export function relOf(path) {
  if (path == null) return null;
  const parts = slash(path).split("/");
  const at = parts.findIndex((p) => p.toLowerCase() === "projects");
  return at < 0 ? null : parts.slice(at + 1).filter(Boolean).join("/") || null;
}

const compare = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
const compareText = (a, b) => compare(a.toLowerCase(), b.toLowerCase());
const originOf = (repo) => repo.slug ?? (repo.url || null);

// machines: [{ name (null: this computer), up, repos: [{ rel, path, url, slug }] }];
// gh: the GitHub list, null while it loads.
export function buildTree(machines, gh) {
  const sorted = [...machines].sort((a, b) => (a.name === null ? -1 : b.name === null ? 1 : compare(a.name, b.name)));
  const listed = new Map((gh ?? []).map((repo) => [repo.slug, repo]));
  const here = new Set((sorted.find((m) => m.name === null)?.repos ?? []).map(originOf).filter(Boolean));

  const entries = new Map();
  const cloned = new Set();
  for (const { name: machine, up, repos } of sorted) {
    for (const repo of repos) {
      const key = repo.rel.toLowerCase();
      const entry = entries.get(key) ?? { rel: repo.rel, name: repo.rel.split("/").at(-1), slug: null, url: "", at: [], clone: null, repo: null };
      entry.slug ??= repo.slug;
      entry.url ||= repo.url;
      entry.at.push({ machine, path: repo.path, up });
      entries.set(key, entry);
      if (repo.slug) cloned.add(repo.slug);
    }
  }

  const folders = new Map();
  for (const entry of entries.values()) {
    entry.repo = listed.get(entry.slug) ?? null;
    const origin = originOf(entry);
    // Nothing to clone from, already here (maybe in another folder), or too early to tell which.
    if (gh && origin && !here.has(origin) && entry.at[0].machine !== null) entry.clone = entry.repo ? "here" : "ask";
    const at = entry.rel.lastIndexOf("/");
    const folder = at < 0 ? OTHER : entry.rel.slice(0, at);
    const key = at < 0 ? "" : folder.toLowerCase();
    if (!folders.has(key)) folders.set(key, { folder, repos: [] });
    folders.get(key).repos.push(entry);
  }
  const other = folders.get("");
  folders.delete("");
  const list = [...folders.values()].sort((a, b) => compareText(a.folder, b.folder));
  if (other) list.push(other);
  for (const { repos } of list) repos.sort((a, b) => compareText(a.name, b.name));
  const missing = (gh ?? []).filter((repo) => !cloned.has(repo.slug))
    .map((repo) => {
      const { path, url } = destination("", repo.owner, repo.name);
      return { rel: null, name: repo.name, slug: repo.slug, url, at: [], clone: path ? "here" : "ask", repo };
    });
  return { folders: list, missing };
}

const isUrl = (text) => /^(?:[a-z+]+:\/\/|[\w.-]+@[\w.-]+:)/i.test(text);

export function filterTree(tree, text) {
  const wanted = String(text ?? "").trim();
  if (!wanted) return tree;
  const slug = isUrl(wanted) ? slugOf(wanted) : null;
  const lower = wanted.toLowerCase();
  const match = isUrl(wanted) ? (e) => (slug ? e.slug === slug : e.url.toLowerCase() === lower)
    : (e) => Boolean(e.rel?.toLowerCase().includes(lower) || e.slug?.includes(lower));
  return {
    folders: tree.folders.map(({ folder, repos }) => ({ folder, repos: repos.filter(match) })).filter((f) => f.repos.length),
    missing: tree.missing.filter(match),
  };
}

// The space on `machine` showing the repo's main checkout: its terminal is at the top of it, or
// somewhere inside. Worktrees kept in .worktrees or .claude/worktrees are inside too, but are
// another checkout.
export function spaceFor(spaces, machine, rel) {
  const want = rel.toLowerCase();
  const mine = spaces.filter((s) => (s.machine ?? null) === machine)
    .map((s) => ({ id: s.id, at: relOf(s.cwd)?.toLowerCase() ?? "" }));
  return (mine.find((s) => s.at === want)
    ?? mine.find((s) => s.at.startsWith(`${want}/`) && !/\/\.(claude\/)?worktrees\//.test(s.at)))?.id ?? null;
}

// Where the highlight goes once rows have arrived: the same row and button, else the first row.
export function restore(rows, { key, label }) {
  const at = rows.findIndex((r) => r.key === key);
  if (at < 0) return { at: 0, col: null };
  const col = rows[at].buttons.findIndex((b) => b.label === label);
  return { at, col: col < 0 ? null : col };
}
