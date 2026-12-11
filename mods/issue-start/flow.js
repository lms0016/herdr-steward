// The issue-start flow: find the repo, list issues, start one. Every side effect
// goes through `io`, so Node tests can drive it with fakes. No "herdr" imports.
//
// io = { exec(cmd, args, {cwd, timeout?}), run(name, args), readTextFile(path),
//        home: string, appHome: string, platform: "windows" | "macos" | "linux",
//        spaces: {id, folder, machine}[] }

import { branchName, folderName, issueOfBranch, parseRemote, ghCommand, firstMessage, parseWorktrees } from "./naming.js";

const slash = (p) => String(p ?? "").replace(/\\/g, "/").replace(/\/+$/, "");
const fail = (error) => ({ ok: false, error });

// exec rejects when a program cannot start; a non-zero exit is a failure too.
async function sh(io, cmd, args, cwd, timeout) {
  try {
    const r = await io.exec(cmd, args, timeout === undefined ? { cwd } : { cwd, timeout });
    if (r.code === 0) return { ok: true, out: r.stdout, stderr: r.stderr };
    return fail((r.stderr || r.stdout || `${cmd} exited with ${r.code}`).trim());
  } catch (e) {
    return fail(String(e?.message ?? e));
  }
}

const git = (io, cwd, args, timeout) => sh(io, "git", args, cwd, timeout);

export async function findRepo(io, space, cwd) {
  if (space?.machine) return fail("issue-start only works on spaces on this computer.");
  const dir = cwd || space?.folder;
  if (!dir) return fail("This space has no folder.");
  const common = await git(io, dir, ["rev-parse", "--path-format=absolute", "--git-common-dir"]);
  if (!common.ok) return fail(common.error);
  const top = await git(io, dir, ["rev-parse", "--show-toplevel"]);
  if (!top.ok) return fail(top.error);
  // Same rule as the shipped worktree mod: <main checkout>/.git names the main checkout, also
  // from a linked worktree. Anything else (a submodule's .git/modules/<x>, a hidden .bare)
  // has no main checkout folder, so git runs from this checkout's top level.
  const dirOf = slash(common.out.trim());
  const isGit = dirOf.endsWith("/.git");
  const main = isGit ? dirOf.slice(0, -5) : slash(top.out.trim());
  const parts = (isGit ? main : dirOf).split("/");
  const name = parts.at(-1) === ".bare" ? parts.at(-2) : parts.at(-1);
  const origin = await git(io, main, ["remote", "get-url", "origin"]);
  const remote = origin.ok ? parseRemote(origin.out) : null;
  if (!remote) return fail("這個 repo 不是 GitHub，或帳號對應不到");
  return { ok: true, main, name, account: remote.account, slug: remote.slug };
}

export async function listIssues(io, repo) {
  const args = ["issue", "list", "--repo", repo.slug, "--state", "open", "--limit", "100", "--json", "number,title,labels"];
  const gh = ghCommand(io.platform, repo.account, args);
  const r = await sh(io, gh.cmd, gh.args, repo.main, 60_000);
  if (!r.ok) return r;
  if (!r.out.trim()) return fail(r.stderr?.trim() || "gh printed nothing.");
  try {
    return { ok: true, issues: JSON.parse(r.out) };
  } catch {
    return fail(`gh returned something that is not JSON: ${r.out.slice(0, 200)}`);
  }
}

// Same directory setting and rules as the shipped worktree mod.
async function worktreeRoot(io) {
  const raw = await io.readTextFile(`${slash(io.appHome)}/settings.json`);
  let directory;
  try {
    directory = (raw === null ? {} : JSON.parse(raw))?.worktrees?.directory ?? "~/.herdr/worktrees";
  } catch {
    return fail("settings.json is not valid JSON.");
  }
  if (typeof directory !== "string" || !directory.trim()) return fail("worktrees.directory must be a non-empty path.");
  let path = directory.replace(/\\/g, "/");
  if (path === "~" || path.startsWith("~/")) path = slash(io.home) + path.slice(1);
  if (!path.startsWith("/") && !/^[A-Za-z]:\//.test(path)) return fail("worktrees.directory must be an absolute path or start with ~/.");
  return { ok: true, root: path.replace(/\/+$/, "") };
}

const same = (a, b) => slash(a).toLowerCase() === slash(b).toLowerCase();
const forIssue = (n) => (branch) => issueOfBranch(branch) === n;

export async function startIssue(io, repo, issue) {
  const n = issue.number;

  const listed = await git(io, repo.main, ["worktree", "list", "--porcelain"]);
  if (!listed.ok) return listed;
  const all = parseWorktrees(listed.out);
  const trees = all.filter((t) => t.branch && forIssue(n)(t.branch));
  if (trees.length > 1) return fail(`Issue #${n} has more than one worktree:\n${trees.map((t) => t.path).join("\n")}`);
  if (trees.length === 1) {
    const path = trees[0].path;
    const space = (io.spaces ?? []).find((s) => !s.machine && same(s.folder, path));
    if (space) io.run("space.select", { id: space.id });
    else io.run("space.new", { folder: path, argv: ["claude"] });
    return { ok: true };
  }

  const root = await worktreeRoot(io);
  if (!root.ok) return root;

  const refs = await git(io, repo.main, ["for-each-ref", "--format=%(refname:short)", "refs/heads"]);
  if (!refs.ok) return refs;
  const local = refs.out.split(/\r?\n/).map((s) => s.trim()).filter(forIssue(n));
  if (local.length > 1) return fail(`Issue #${n} has more than one branch:\n${local.join("\n")}`);

  const branch = local.length === 1 ? local[0] : branchName(issue);
  const path = `${root.root}/${repo.name}/${folderName(branch)}`;

  // The folder can still be a worktree after someone switched it to another branch;
  // git would only say "already exists", so name the branch that holds it.
  const holder = all.find((t) => same(t.path, path));
  if (holder) {
    const on = holder.branch ? `It is on '${holder.branch}'.` : "It is on a detached HEAD.";
    return fail(`Issue #${n}'s folder is already a worktree on another branch:\n${holder.path}\n${on} Switch it back to '${branch}' or remove it, then try again.`);
  }

  if (local.length === 1) {
    const add = await git(io, repo.main, ["worktree", "add", path, branch], 600_000);
    if (!add.ok) return add;
  } else {
    const fetched = await git(io, repo.main, ["fetch", "origin"], 120_000);
    if (!fetched.ok) return fetched;
    const hasDevelop = await git(io, repo.main, ["rev-parse", "--verify", "--quiet", "origin/develop"]);
    const base = hasDevelop.ok ? "origin/develop" : "origin/HEAD";
    const add = await git(io, repo.main, ["worktree", "add", "-b", branch, path, base], 600_000);
    if (!add.ok) return add;
  }

  io.run("space.new", { folder: path, argv: ["claude"], task: firstMessage(n) });
  return { ok: true };
}
