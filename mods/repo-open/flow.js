// The repo-open flow: find the projects root, scan its clones, list GitHub repos, open or
// clone one. Every side effect goes through `io`, so Node tests can drive it with fakes.
// No "herdr" imports.
//
// io = { exec(cmd, args, {timeout?}), run(name, args), home: string, user: string,
//        spaces: {id, folder, machine}[] }

import { slugOf, destination, groupChoices, sameDir, mergeRepos, pwshArgs, quote } from "./rules.js";

const ACCOUNTS = ["lms0016", "IM-AlanLin"];
const REPOS_API = "user/repos?affiliation=owner,collaborator,organization_member&per_page=100";
const fail = (error) => ({ ok: false, error });
const lastLine = (s) => String(s ?? "").trim().split(/\r?\n/).filter(Boolean).at(-1) ?? "";
const list = (v) => (v == null ? [] : Array.isArray(v) ? v : [v]); // ConvertTo-Json collapses one-item arrays

// exec rejects when a program cannot start; a non-zero exit is a failure too.
async function sh(io, cmd, args, timeout) {
  try {
    const r = await io.exec(cmd, args, timeout === undefined ? {} : { timeout });
    if (r.code === 0) return { ok: true, out: r.stdout ?? "" };
    return fail(lastLine(r.stderr || r.stdout) || `${cmd} exited with ${r.code}`);
  } catch (e) {
    return fail(String(e?.message ?? e));
  }
}

const pwsh = (io, script, timeout) =>
  sh(io, "pwsh", ["-NoProfile", "-Command", `[Console]::OutputEncoding = [Text.Encoding]::UTF8; ${script}`], timeout);

async function isFolder(io, path) {
  const r = await pwsh(io, `Test-Path -LiteralPath ${quote(path)}`);
  return r.ok && r.out.trim() === "True";
}

export async function findRoot(io) {
  const r = await pwsh(io, "Test-Path -LiteralPath 'D:\\Projects' -PathType Container");
  return r.ok && r.out.trim() === "True" ? "D:\\Projects" : `${io.home}\\Projects`;
}

// .git folders one to three levels under root (a .git file is a worktree: skipped), their
// origin URL read from .git/config, and the folder names under root\IM.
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

export async function scan(io, root) {
  const r = await pwsh(io, scanScript(root), 120_000);
  if (!r.ok) return r;
  let data;
  try {
    data = JSON.parse(r.out);
  } catch {
    return fail(`The folder scan printed something that is not JSON: ${r.out.slice(0, 200)}`);
  }
  const clones = {};
  for (const c of list(data?.clones)) {
    const slug = slugOf(c?.url);
    if (slug && c.path && !clones[slug]) clones[slug] = c.path;
  }
  return { ok: true, clones, groups: groupChoices(list(data?.groups).map(String)) };
}

export async function listRepos(io) {
  const jq = ".[] | {full_name, name, pushed_at, owner: {login: .owner.login}}";
  const results = await Promise.all(ACCOUNTS.map(async (account) => {
    const r = await sh(io, "pwsh", pwshArgs(account, ["api", REPOS_API, "--paginate", "--jq", jq]), 60_000);
    if (!r.ok) return { account, error: `${account}: ${r.error}` };
    try {
      return { account, repos: r.out.split(/\r?\n/).filter((l) => l.trim()).map((l) => JSON.parse(l)) };
    } catch {
      return { account, error: `${account}: gh printed something that is not JSON` };
    }
  }));
  return {
    repos: mergeRepos(results.filter((x) => x.repos)),
    errors: results.filter((x) => x.error).map((x) => x.error),
  };
}

// A space on this computer already showing that folder is selected; otherwise a new one,
// on this computer even when the focused space is on another machine.
export function openFolder(io, path) {
  const s = io.spaces.find((x) => !x.machine && sameDir(x.folder, path));
  if (s) io.run("space.select", { id: s.id });
  else io.run("space.new", { folder: path, machine: "" });
}

export async function cloneRepo(io, root, repo, group) {
  const d = destination(root, repo.owner, repo.name, group);
  if (!d.path) return fail("Pick a group first.");
  if (await isFolder(io, d.path)) return fail(`${d.path} already exists`);
  // git creates the missing parent folders (SDSTC, SideProjects, a new group) itself.
  const c = await sh(io, "git", ["clone", d.url, d.path], 600_000);
  if (!c.ok) return c;
  // Herdr Admin is elevated, so the clone belongs to Administrators and an ordinary git
  // would call it dubious ownership: give it to the person instead.
  const own = await sh(io, "icacls", [d.path, "/setowner", io.user, "/T", "/C", "/Q"], 120_000);
  openFolder(io, d.path);
  return own.ok ? { ok: true, path: d.path } : { ok: true, path: d.path, warning: `Owner not changed: ${own.error}` };
}
