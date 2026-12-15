// The worktree-sweep flow: find every clone under the projects root, list their linked
// worktrees and check each against the three rules. Every side effect goes through `io`,
// so Node tests can drive it with fakes or real git. No "herdr" imports.
//
// io = { exec(cmd, args, {cwd?, timeout?}), run(name, args), platform: "windows" | "macos" | "linux",
//        home: string, spaces: {id, folder, machine}[], root?: string (skips findRoot) }

import { parseWorktreeList, parseStatus, ignoredBlockers, verdict } from "./rules.js";

const fail = (error) => ({ ok: false, error });
const lastLine = (s) => String(s ?? "").trim().split(/\r?\n/).filter(Boolean).at(-1) ?? "";
const list = (v) => (v == null ? [] : Array.isArray(v) ? v : [v]); // ConvertTo-Json collapses one-item arrays
const slash = (p) => String(p ?? "").replace(/\\/g, "/").replace(/\/+$/, "");

// exec rejects when a program cannot start; a non-zero exit is a failure too. `code` is kept
// for the callers that read exit codes (merge-base --is-ancestor).
async function sh(io, cmd, args, opts = {}) {
  try {
    const r = await io.exec(cmd, args, opts);
    if (r.code === 0) return { ok: true, code: 0, out: r.stdout ?? "" };
    return { ok: false, code: r.code, error: lastLine(r.stderr || r.stdout) || `${cmd} exited with ${r.code}` };
  } catch (e) {
    return { ok: false, code: null, error: String(e?.message ?? e) };
  }
}

const git = (io, cwd, args, timeout) => sh(io, "git", args, timeout === undefined ? { cwd } : { cwd, timeout });

// ---- copied from mods/repo-open (flow.js and rules.js): a mod can't import another mod's files.
// tests/worktree-sweep-flow.test.js checks findClones agrees with repo-open's scan.

const quote = (s) => `'${String(s).replace(/['‘’‚‛]/g, (c) => c + c)}'`;
const isWindows = (io) => io.platform === "windows";
const pwsh = (io, script, timeout) =>
  sh(io, "pwsh", ["-NoProfile", "-Command", `[Console]::OutputEncoding = [Text.Encoding]::UTF8; ${script}`], timeout === undefined ? {} : { timeout });
const posix = (io, script, args, timeout) => sh(io, "/bin/sh", ["-c", script, "sh", ...args], timeout === undefined ? {} : { timeout });

export async function findRoot(io) {
  if (!isWindows(io)) return `${String(io.home).replace(/\/+$/, "")}/Projects`;
  const r = await pwsh(io, "Test-Path -LiteralPath 'D:\\Projects' -PathType Container");
  return r.ok && r.out.trim() === "True" ? "D:\\Projects" : `${io.home}\\Projects`;
}

function scanScript(root) {
  return [
    "$ErrorActionPreference = 'SilentlyContinue'",
    `$r = ${quote(root)}`,
    "$clones = foreach ($d in 1..3) { Get-Item -Path ($r + ('\\*' * $d) + '\\.git') -Force | Where-Object PSIsContainer | ForEach-Object {" +
      " $c = Get-Content -LiteralPath (Join-Path $_.FullName 'config') -Raw;" +
      " $u = if ($c -match '(?ms)^\\[remote \"origin\"\\][^\\[]*?^\\s*url\\s*=\\s*(\\S+)') { $Matches[1] } else { '' };" +
      " [pscustomobject]@{ path = $_.Parent.FullName; url = $u } } }",
    "$groups = @(Get-ChildItem -LiteralPath (Join-Path $r 'IM') -Directory | ForEach-Object Name)",
    "[pscustomobject]@{ clones = @($clones); groups = $groups } | ConvertTo-Json -Depth 3 -Compress",
  ].join("; ");
}

const POSIX_SCAN = [
  'find "$1/" -mindepth 2 -maxdepth 4 -name .git -type d -prune -print 2>/dev/null | while IFS= read -r g; do',
  '  printf \'C\\t%s\\t%s\\n\' "${g%/.git}" "$(git config --file "$g/config" --get remote.origin.url)"',
  "done",
  'for d in "$1"/IM/*/; do [ -d "$d" ] || continue; d="${d%/}"; printf \'G\\t%s\\n\' "${d##*/}"; done',
  "exit 0",
].join("\n");

function parsePosixScan(out) {
  const clones = [];
  for (const line of String(out).split("\n")) {
    const [kind, a, b] = line.split("\t");
    if (kind === "C" && a) clones.push({ path: a, url: b ?? "" });
  }
  return { clones };
}

// ---- end of the copy

// Every clone (main checkout) under root, GitHub or not.
export async function findClones(io, root) {
  let data;
  if (isWindows(io)) {
    const r = await pwsh(io, scanScript(root), 120_000);
    if (!r.ok) return fail(r.error);
    try {
      data = JSON.parse(r.out);
    } catch {
      return fail(`The folder scan printed something that is not JSON: ${r.out.slice(0, 200)}`);
    }
  } else {
    const r = await posix(io, POSIX_SCAN, [root], 120_000);
    if (!r.ok) return fail(r.error);
    data = parsePosixScan(r.out);
  }
  const clones = [];
  for (const c of list(data?.clones)) if (c?.path && !clones.includes(c.path)) clones.push(c.path);
  return { ok: true, clones };
}

// The Space on this computer showing `path`: its folder is the worktree or inside it.
function spaceAt(io, path) {
  const p = slash(path).toLowerCase();
  const s = (io.spaces ?? []).find((x) => {
    if (x.machine) return false;
    const f = slash(x.folder).toLowerCase();
    return f === p || f.startsWith(`${p}/`);
  });
  return s ? s.id : null;
}

async function baseOf(io, main) {
  for (const ref of ["origin/develop", "origin/HEAD"]) {
    if ((await git(io, main, ["rev-parse", "--verify", "--quiet", ref])).ok) return ref;
  }
  return null;
}

// The linked worktrees of one clone. Throws when git can't list them.
export async function listWorktrees(io, main) {
  const r = await git(io, main, ["worktree", "list", "--porcelain", "-z"]);
  if (!r.ok) throw new Error(r.error);
  const linked = parseWorktreeList(r.out).slice(1).filter((w) => !w.bare);
  if (linked.length === 0) return [];
  const base = await baseOf(io, main);
  const repo = slash(main).split("/").at(-1);
  const rows = [];
  for (const w of linked) {
    let at = null;
    if (!w.prunable && w.head) {
      const t = await git(io, main, ["log", "-1", "--format=%ct", w.head]);
      const n = Number(t.ok ? t.out.trim() : NaN);
      if (Number.isFinite(n) && n > 0) at = n * 1000;
    }
    rows.push({ main, repo, path: w.path, branch: w.branch, head: w.head, locked: w.locked, prunable: w.prunable,
      space: spaceAt(io, w.path), base, at });
  }
  return rows;
}

const PROJECT_FILES = ["*.csproj", "*.fsproj", "*.vbproj", "*.sln", "package.json", "pyproject.toml", "setup.py"];

// Folders (relative, "/"-separated, "" for the top) holding a tracked project file.
async function projectDirs(io, top) {
  const r = await git(io, top, ["ls-files", "-z", "--", ...PROJECT_FILES.map((f) => `:(glob)**/${f}`)]);
  if (!r.ok) throw new Error(r.error);
  const dirs = new Set();
  for (const f of r.out.split("\0").filter(Boolean)) dirs.add(f.includes("/") ? f.slice(0, f.lastIndexOf("/")) : "");
  return dirs;
}

// Uncommitted changes and ignored files that aren't build output, in one checkout.
async function localState(io, top) {
  // --untracked-files=normal overrides a repo's status.showUntrackedFiles=no, which would hide
  // untracked and ignored files alike and make a worktree with files only there look clean.
  // No optional locks and no fsmonitor, as in Herdr's worktree mod: this only reads.
  const s = await git(io, top, ["--no-optional-locks", "-c", "core.fsmonitor=false", "status", "--porcelain=v1", "-z", "--ignored", "--untracked-files=normal"]);
  if (!s.ok) throw new Error(s.error);
  const { changes, ignored } = parseStatus(s.out);
  const blockers = ignored.length ? ignoredBlockers(ignored, await projectDirs(io, top)) : [];
  return { changes, blockers };
}

// ---- copied from Herdr's shipped worktree mod (modules, submodules), on io.

// The submodule repos git keeps for a checkout (nested ones too, checked out or not):
// { name, dir, pinned }. `pinned` is the commit its parent records ("" if none).
async function modules(io, gitDir, config, out = [], parent = "") {
  const keys = await git(io, gitDir, ["--git-dir", gitDir, "config", ...config, "-z", "--get-regexp", "^submodule\\..*\\.path$"]);
  if (!keys.ok) return out; // no .gitmodules, or no submodules in it
  for (const record of keys.out.split("\0").filter(Boolean)) {
    const at = record.indexOf("\n");
    const name = record.slice("submodule.".length, at - ".path".length);
    const dir = `${gitDir}/modules/${name}`;
    if (!(await git(io, gitDir, ["--git-dir", dir, "rev-parse", "--git-dir"])).ok) continue; // never checked out
    const pinned = await git(io, gitDir, ["--git-dir", gitDir, "rev-parse", `HEAD:${record.slice(at + 1)}`]);
    out.push({ name: parent + name, dir, pinned: pinned.ok ? pinned.out.trim() : "" });
    if ((await git(io, gitDir, ["--git-dir", dir, "cat-file", "-e", "HEAD:.gitmodules"])).ok) {
      await modules(io, dir, ["--blob", "HEAD:.gitmodules"], out, `${parent + name}/`);
    }
  }
  return out;
}

// The worktree's submodules, and the names of those with commits that exist nowhere else:
// not on a remote, and not the commit the parent pins.
async function submodules(io, top) {
  const gitDir = await git(io, top, ["rev-parse", "--absolute-git-dir"]);
  if (!gitDir.ok) throw new Error(gitDir.error);
  const dir = gitDir.out.trim();
  const mods = await modules(io, dir, ["--file", `${slash(top)}/.gitmodules`]);
  const unpushed = [];
  for (const m of mods) {
    const local = await git(io, dir, ["--git-dir", m.dir, "rev-list", "-n1", "--all", "--not", "--remotes", ...(m.pinned ? [m.pinned] : [])]);
    if (!local.ok) throw new Error(local.error || `Couldn't check submodule ${m.name}.`);
    if (local.out.trim()) unpushed.push(m.name);
  }
  return { mods, unpushed };
}

// ---- end of the copy

// Problems inside the submodules: commits on no remote, and rule 2 run in each checked-out one.
async function submoduleProblems(io, top) {
  const { mods, unpushed } = await submodules(io, top);
  const problems = unpushed.map((name) => `Submodule ${name} has commits on no remote`);
  if (mods.length === 0) return { problems, hasSubmodules: false };
  const paths = await git(io, top, ["submodule", "foreach", "--quiet", "--recursive", 'echo "$displaypath"']);
  if (!paths.ok) throw new Error(paths.error);
  for (const p of paths.out.split(/\r?\n/).map((s) => s.trim()).filter(Boolean)) {
    const { changes, blockers } = await localState(io, `${slash(top)}/${p}`);
    const { reasons } = verdict({ merged: true, changes, blockers, submodules: [], locked: null, error: null });
    for (const r of reasons) problems.push(`Submodule ${p}: ${r}`);
  }
  return { problems, hasSubmodules: true };
}

// Whether a row's worktree may be removed, and why not.
export async function checkRow(io, row) {
  if (row.prunable) return { removable: false, reasons: ["Folder missing"] };
  if (!row.base) return { removable: false, reasons: ["No origin/develop or origin/HEAD"] };
  try {
    const m = await git(io, row.main, ["merge-base", "--is-ancestor", row.head, row.base]);
    if (!m.ok && m.code !== 1) return verdict({ error: m.error });
    const { changes, blockers } = await localState(io, row.path);
    const { problems } = await submoduleProblems(io, row.path);
    return verdict({ merged: m.ok, changes, blockers, submodules: problems, locked: row.locked ?? null, error: null });
  } catch (e) {
    return verdict({ error: String(e?.message ?? e) });
  }
}

// Runs fn over items, at most `limit` at a time.
async function pool(items, limit, fn) {
  let next = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (next < items.length) {
      const i = next++;
      await fn(items[i], i);
    }
  });
  await Promise.all(workers);
}

// Rows with no Space first, oldest last commit first within each group.
export function sortRows(rows) {
  return [...rows].sort((a, b) => (a.space ? 1 : 0) - (b.space ? 1 : 0) || (a.at ?? Infinity) - (b.at ?? Infinity));
}

export async function scanAll(io) {
  const root = io.root ?? (await findRoot(io));
  const found = await findClones(io, root);
  if (!found.ok) return { root, rows: [], errors: [`Folder scan: ${found.error}`] };
  const rows = [];
  const errors = [];
  await pool(found.clones, 4, async (main) => {
    try {
      for (const row of await listWorktrees(io, main)) rows.push({ ...row, ...(await checkRow(io, row)) });
    } catch (e) {
      errors.push(`${slash(main).split("/").at(-1)}: ${String(e?.message ?? e)}`);
    }
  });
  return { root, rows: sortRows(rows), errors };
}

const sameDir = (a, b) => slash(a).toLowerCase() === slash(b).toLowerCase();
const sameVerdict = (a, b) => a.removable === b.removable && (a.reasons ?? []).join("\n") === (b.reasons ?? []).join("\n");

// Removes a row's worktree only if it is still what the scan showed: listed, not open as a
// Space, and with the same removable verdict. Otherwise returns the refreshed row instead,
// or `gone: true` when git no longer lists it, so the dialog can drop the row.
// The branch is kept: `git worktree remove` never touches branches.
export async function removeRow(io, row) {
  try {
    const fresh = (await listWorktrees(io, row.main)).find((w) => sameDir(w.path, row.path));
    if (!fresh) return { ...fail("It is no longer a worktree of this repo."), gone: true };
    const refreshed = { ...fresh, ...(await checkRow(io, fresh)) };
    if (fresh.space) return { ok: false, error: "It is open as a space now: use that space's Remove worktree.", row: refreshed };
    if (!row.removable || !refreshed.removable || !sameVerdict(row, refreshed)) {
      return { ok: false, error: "It changed since the scan, so it was not removed.", row: refreshed };
    }
    // git refuses a worktree with submodules unless forced; checkRow already found them clean.
    const { mods } = await submodules(io, row.path);
    const r = await git(io, row.main, ["worktree", "remove", ...(mods.length ? ["--force"] : []), row.path], 600_000);
    return r.ok ? { ok: true } : fail(r.error);
  } catch (e) {
    return fail(String(e?.message ?? e));
  }
}

// Forgets every worktree of this repo whose folder is gone. Deletes no files.
export async function pruneRepo(io, main) {
  const r = await git(io, main, ["worktree", "prune"]);
  return r.ok ? { ok: true } : fail(r.error);
}

export async function fetchRepo(io, main) {
  const r = await git(io, main, ["fetch", "origin"], 120_000);
  return r.ok ? { ok: true } : fail(r.error);
}
