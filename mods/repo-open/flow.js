// The repo-open flow: find the projects root, scan its clones, list GitHub repos, open or
// clone one. Every side effect goes through `io`, so Node tests can drive it with fakes.
// No "herdr" imports.
//
// io = { exec(cmd, args, {timeout?}), run(name, args), home: string, user: string,
//        platform: "windows" | "macos" | "linux", appHome: string,
//        spaces: {id, cwd, machine}[] }  cwd: where the space's first terminal is now
//
// Windows does its file work in pwsh; macOS and Linux in sh, with paths passed as "$1".

import { slugOf, destination, groupChoices, sameDir, mergeRepos, ghCommand, quote } from "./rules.js";
import { askMessage, registerMessage } from "./messages.js";
import { spaceFor } from "./tree.js";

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

const isWindows = (io) => io.platform === "windows";
const posix = (io, script, args, timeout) => sh(io, "/bin/sh", ["-c", script, "sh", ...args], timeout);

async function isFolder(io, path) {
  if (!isWindows(io)) return (await posix(io, 'test -d "$1"', [path])).ok;
  const r = await pwsh(io, `Test-Path -LiteralPath ${quote(path)}`);
  return r.ok && r.out.trim() === "True";
}

export async function findRoot(io) {
  if (!isWindows(io)) return `${String(io.home).replace(/\/+$/, "")}/Projects`;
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

// The same scan in sh, one line per finding: "C<tab>path<tab>url" for a clone, "G<tab>name"
// for a group. -prune keeps find out of each .git folder; the last line makes a root without
// an IM folder still a success. The slash after "$1" makes find follow a root that is a symlink.
const POSIX_SCAN = [
  'find "$1/" -mindepth 2 -maxdepth 4 -name .git -type d -prune -print 2>/dev/null | while IFS= read -r g; do',
  '  printf \'C\\t%s\\t%s\\n\' "${g%/.git}" "$(git config --file "$g/config" --get remote.origin.url)"',
  "done",
  'for d in "$1"/IM/*/; do [ -d "$d" ] || continue; d="${d%/}"; printf \'G\\t%s\\n\' "${d##*/}"; done',
  "exit 0",
].join("\n");

function parsePosixScan(out) {
  const clones = [];
  const groups = [];
  for (const line of String(out).split("\n")) {
    const [kind, a, b] = line.split("\t");
    if (kind === "C" && a) clones.push({ path: a, url: b ?? "" });
    else if (kind === "G" && a) groups.push(a);
  }
  return { clones, groups };
}

export async function scan(io, root) {
  if (!isWindows(io)) {
    const r = await posix(io, POSIX_SCAN, [root], 120_000);
    return r.ok ? collect(root, parsePosixScan(r.out)) : r;
  }
  const r = await pwsh(io, scanScript(root), 120_000);
  if (!r.ok) return r;
  let data;
  try {
    data = JSON.parse(r.out);
  } catch {
    return fail(`The folder scan printed something that is not JSON: ${r.out.slice(0, 200)}`);
  }
  return collect(root, data);
}

function collect(root, data) {
  const clones = {};
  const repos = [];
  const top = String(root).replace(/[\\/]+$/, "").length;
  for (const c of list(data?.clones)) {
    const slug = slugOf(c?.url);
    if (c?.path) repos.push({ rel: c.path.slice(top).replace(/\\/g, "/").replace(/^\/+/, ""), path: c.path, url: c.url ?? "", slug });
    if (slug && c.path && !clones[slug]) clones[slug] = c.path;
  }
  return { ok: true, clones, groups: groupChoices(list(data?.groups).map(String)), repos };
}

// The same io on another machine, with its platform and home. /bin/sh only starts on macOS and
// Linux (a Windows machine may have Git's sh on its PATH), pwsh answers on Windows.
async function ioOn(io, machine) {
  if (!machine) return { ok: true, io };
  const exec = (cmd, args, options) => io.exec(cmd, args, { ...options, on: machine });
  const unix = await sh({ exec }, "/bin/sh", ["-c", 'printf %s "$HOME"']);
  if (unix.ok && unix.out.trim()) return { ok: true, io: { ...io, exec, platform: "linux", home: unix.out.trim() } };
  const win = await pwsh({ exec }, "[Console]::Write($HOME)");
  return win.ok ? { ok: true, io: { ...io, exec, platform: "windows", home: win.out.trim() } } : win;
}

// One machine's projects root and the clones under it; null is this computer.
export async function scanMachine(io, machine) {
  const there = await ioOn(io, machine);
  if (!there.ok) return there;
  const root = await findRoot(there.io);
  const r = await scan(there.io, root);
  return r.ok ? { ok: true, root, platform: there.io.platform, repos: r.repos, groups: r.groups } : r;
}

export async function listRepos(io) {
  const jq = ".[] | {full_name, name, pushed_at, owner: {login: .owner.login}}";
  const results = await Promise.all(ACCOUNTS.map(async (account) => {
    const gh = ghCommand(io.platform, account, ["api", REPOS_API, "--paginate", "--jq", jq]);
    const r = await sh(io, gh.cmd, gh.args, 60_000);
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
  const s = io.spaces.find((x) => !x.machine && sameDir(x.cwd, path));
  if (s) io.run("space.select", { id: s.id });
  else io.run("space.new", { folder: path, machine: "" });
}

// A repo of the tree on one of its machines (null: this computer).
export function openAt(io, { machine, path, rel }) {
  const id = spaceFor(io.spaces, machine, rel);
  if (id) io.run("space.select", { id });
  else io.run("space.new", { folder: path, machine: machine ?? "" });
}

// Claude for what needs judgement: it starts at the projects root, never inside a repo someone
// else wrote, whose CLAUDE.md or settings could steer it.
export function askClaude(io, root, text, entry) {
  io.run("space.new", { name: "Ask Claude", folder: root, machine: "", argv: ["claude"],
    task: askMessage({ text, root, appHome: io.appHome, platform: io.platform, user: io.user, entry }) });
}

export async function cloneRepo(io, root, repo, group, rel) {
  const d = destination(root, repo.owner, repo.name, group, rel);
  if (!d.path) return fail("Pick a group first.");
  if (await isFolder(io, d.path)) return fail(`${d.path} already exists`);
  // git creates the missing parent folders (SDSTC, SideProjects, a new group) itself.
  const c = await sh(io, "git", ["clone", d.url, d.path], 600_000);
  if (!c.ok) return c;
  // Claude starts in the new space to add the repo to the list of repos.
  const open = () => io.run("space.new", { folder: d.path, machine: "", argv: ["claude"],
    task: registerMessage({ slug: `${repo.owner}/${repo.name}`, path: d.path }) });
  if (!isWindows(io)) {
    open();
    return { ok: true, path: d.path };
  }
  // Herdr Admin is elevated, so the clone belongs to Administrators and an ordinary git
  // would call it dubious ownership: give it to the person instead.
  const own = await sh(io, "icacls", [d.path, "/setowner", io.user, "/T", "/C", "/Q"], 120_000);
  open();
  return own.ok ? { ok: true, path: d.path } : { ok: true, path: d.path, warning: `Owner not changed: ${own.error}` };
}
