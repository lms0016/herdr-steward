// The issue-start flow: find the repo, list issues, start one. Every side effect
// goes through `io`, so Node tests can drive it with fakes. No "herdr" imports.
//
// io = { exec(cmd, args, {cwd?, timeout?, on?}), run(name, args), readTextFile(path),
//        home: string, appHome: string, platform: "windows" | "macos" | "linux",
//        spaces: {id, folder, machine}[] }
//
// git runs on the space's machine (exec with `on`); gh runs here with this computer's accounts.

import { branchName, folderName, issueOfBranch, parseRemote, ghCommand, firstMessage, parseWorktrees } from "./naming.js";

const slash = (p) => String(p ?? "").replace(/\\/g, "/").replace(/\/+$/, "");
const fail = (error) => ({ ok: false, error });

// exec rejects when a program cannot start or the machine cannot be reached; a non-zero
// exit is a failure too. `on` is a machine name from spaces(); null runs here.
async function sh(io, cmd, args, cwd, timeout, on) {
  const opts = {};
  if (cwd !== undefined) opts.cwd = cwd;
  if (timeout !== undefined) opts.timeout = timeout;
  if (on) opts.on = on;
  try {
    const r = await io.exec(cmd, args, opts);
    if (r.code === 0) return { ok: true, out: r.stdout, stderr: r.stderr };
    return fail((r.stderr || r.stdout || `${cmd} exited with ${r.code}`).trim());
  } catch (e) {
    return fail(String(e?.message ?? e));
  }
}

// git runs on the repo's machine; gh always runs here, with this computer's accounts.
const git = (io, cwd, args, timeout, on) => sh(io, "git", args, cwd, timeout, on);

export async function findRepo(io, space, cwd) {
  const on = space?.machine || null;
  const dir = cwd || space?.folder;
  if (!dir) return fail("This space has no folder.");
  const run = (d, args) => git(io, d, args, undefined, on);
  const common = await run(dir, ["rev-parse", "--path-format=absolute", "--git-common-dir"]);
  if (!common.ok) return fail(common.error);
  const top = await run(dir, ["rev-parse", "--show-toplevel"]);
  if (!top.ok) return fail(top.error);
  // Same rule as the shipped worktree mod: <main checkout>/.git names the main checkout, also
  // from a linked worktree. Anything else (a submodule's .git/modules/<x>, a hidden .bare)
  // has no main checkout folder, so git runs from this checkout's top level.
  const dirOf = slash(common.out.trim());
  const isGit = dirOf.endsWith("/.git");
  const main = isGit ? dirOf.slice(0, -5) : slash(top.out.trim());
  const parts = (isGit ? main : dirOf).split("/");
  const name = parts.at(-1) === ".bare" ? parts.at(-2) : parts.at(-1);
  const origin = await run(main, ["remote", "get-url", "origin"]);
  const remote = origin.ok ? parseRemote(origin.out) : null;
  if (!remote) return fail("這個 repo 不是 GitHub，或帳號對應不到");
  return { ok: true, main, name, account: remote.account, slug: remote.slug, machine: on };
}

export async function listIssues(io, repo) {
  const args = ["issue", "list", "--repo", repo.slug, "--state", "open", "--limit", "100", "--json", "number,title,labels"];
  const gh = ghCommand(io.platform, repo.account, args);
  // --repo names the repo, so gh needs no folder; a remote repo's folder is not here anyway.
  const r = await sh(io, gh.cmd, gh.args, repo.machine ? undefined : repo.main, 60_000);
  if (!r.ok) return r;
  if (!r.out.trim()) return fail(r.stderr?.trim() || "gh printed nothing.");
  try {
    return { ok: true, issues: JSON.parse(r.out) };
  } catch {
    return fail(`gh returned something that is not JSON: ${r.out.slice(0, 200)}`);
  }
}

// The home folder of the repo's machine. Remotely, ask it the way the shipped worktree mod
// does: sh on macOS and Linux, powershell.exe on Windows.
async function homeOf(io, on) {
  if (!on) return { ok: true, home: io.home };
  const unix = await sh(io, "sh", ["-c", 'printf %s "$HOME"'], undefined, undefined, on);
  if (unix.ok && unix.out.trim()) return { ok: true, home: unix.out.trim() };
  const win = await sh(io, "powershell.exe", ["-NoProfile", "-Command", "[Console]::Write($HOME)"], undefined, undefined, on);
  if (win.ok && win.out.trim()) return { ok: true, home: win.out.trim() };
  return fail(`Could not find the home folder on ${on}.`);
}

// Same directory setting and rules as the shipped worktree mod; ~ is the repo machine's home.
async function worktreeRoot(io, on) {
  const raw = await io.readTextFile(`${slash(io.appHome)}/settings.json`);
  let directory;
  try {
    directory = (raw === null ? {} : JSON.parse(raw))?.worktrees?.directory ?? "~/.herdr/worktrees";
  } catch {
    return fail("settings.json is not valid JSON.");
  }
  if (typeof directory !== "string" || !directory.trim()) return fail("worktrees.directory must be a non-empty path.");
  let path = directory.replace(/\\/g, "/");
  if (path === "~" || path.startsWith("~/")) {
    const h = await homeOf(io, on);
    if (!h.ok) return h;
    path = slash(h.home) + path.slice(1);
  }
  if (!path.startsWith("/") && !/^[A-Za-z]:\//.test(path)) return fail("worktrees.directory must be an absolute path or start with ~/.");
  return { ok: true, root: path.replace(/\/+$/, "") };
}

const same = (a, b) => slash(a).toLowerCase() === slash(b).toLowerCase();
const forIssue = (n) => (branch) => issueOfBranch(branch) === n;

export async function startIssue(io, repo, issue) {
  const n = issue.number;
  const on = repo.machine || null;
  const g = (args, timeout) => git(io, repo.main, args, timeout, on);
  // A space on the repo's machine; space.new without `machine` opens one here.
  const where = on ? { machine: on } : {};

  const listed = await g(["worktree", "list", "--porcelain"]);
  if (!listed.ok) return listed;
  const all = parseWorktrees(listed.out);
  const trees = all.filter((t) => t.branch && forIssue(n)(t.branch));
  if (trees.length > 1) return fail(`Issue #${n} has more than one worktree:\n${trees.map((t) => t.path).join("\n")}`);
  if (trees.length === 1) {
    const path = trees[0].path;
    const space = (io.spaces ?? []).find((s) => (s.machine || null) === on && same(s.folder, path));
    if (space) io.run("space.select", { id: space.id });
    else io.run("space.new", { folder: path, argv: ["claude"], ...where });
    return { ok: true };
  }

  const root = await worktreeRoot(io, on);
  if (!root.ok) return root;

  const refs = await g(["for-each-ref", "--format=%(refname:short)", "refs/heads"]);
  if (!refs.ok) return refs;
  const local = refs.out.split(/\r?\n/).map((s) => s.trim()).filter(forIssue(n));
  if (local.length > 1) return fail(`Issue #${n} has more than one branch:\n${local.join("\n")}`);

  const branch = local.length === 1 ? local[0] : branchName(issue);
  const path = `${root.root}/${repo.name}/${folderName(branch)}`;

  // The folder can still be a worktree after someone switched it to another branch;
  // git would only say "already exists", so name the branch that holds it.
  const holder = all.find((t) => same(t.path, path));
  if (holder) {
    const held = holder.branch ? `It is on '${holder.branch}'.` : "It is on a detached HEAD.";
    return fail(`Issue #${n}'s folder is already a worktree on another branch:\n${holder.path}\n${held} Switch it back to '${branch}' or remove it, then try again.`);
  }

  if (local.length === 1) {
    const add = await g(["worktree", "add", path, branch], 600_000);
    if (!add.ok) return add;
  } else {
    const fetched = await g(["fetch", "origin"], 120_000);
    if (!fetched.ok) return fetched;
    const hasDevelop = await g(["rev-parse", "--verify", "--quiet", "origin/develop"]);
    const base = hasDevelop.ok ? "origin/develop" : "origin/HEAD";
    const add = await g(["worktree", "add", "-b", branch, path, base], 600_000);
    if (!add.ok) return add;
  }

  io.run("space.new", { folder: path, argv: ["claude"], task: firstMessage(n), ...where });
  return { ok: true };
}
