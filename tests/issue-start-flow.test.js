import { test } from "node:test";
import assert from "node:assert/strict";
import { findRepo, listIssues, startIssue } from "../mods/issue-start/flow.js";
import { firstMessage } from "../mods/issue-start/naming.js";

const ok = (stdout = "") => ({ code: 0, stdout, stderr: "" });
const fail = (stderr = "boom") => ({ code: 1, stdout: "", stderr });

// rules: [substring of "cmd arg arg", result | Error]; first match wins, unmatched -> ok("").
function fakeIo({ rules = [], settings = null, spaces = [], platform = "windows" } = {}) {
  const calls = [];
  const runs = [];
  return {
    calls,
    runs,
    home: "C:\\Users\\a",
    platform,
    appHome: "C:/Users/a/.config/herdr-admin",
    spaces,
    async exec(cmd, args = [], opts = {}) {
      const line = [cmd, ...args].join(" ");
      calls.push({ line, opts });
      const hit = rules.find(([needle]) => line.includes(needle));
      if (!hit) return ok("");
      if (hit[1] instanceof Error) throw hit[1];
      return hit[1];
    },
    run(name, args) { runs.push({ name, args }); },
    async readTextFile() { return settings; },
  };
}

const repo = { main: "D:/r", name: "r", account: "lms0016", slug: "lms0016/r" };
const issue = { number: 5, title: "Add thing", labels: [{ name: "documentation" }] };
const wt = (...pairs) => pairs.map(([p, b]) => `worktree ${p}\nHEAD 1\nbranch refs/heads/${b}\n`).join("\n");

test("findRepo uses the main checkout when the space is a linked worktree", async () => {
  const io = fakeIo({ rules: [["--git-common-dir", ok("D:/r/.git\n")], ["remote get-url origin", ok("git@github.com:lms0016/r.git\n")]] });
  const r = await findRepo(io, { folder: "C:/w/r/x", machine: null }, null);
  assert.deepEqual(r, { ok: true, main: "D:/r", name: "r", account: "lms0016", slug: "lms0016/r", machine: null });
  assert.equal(io.calls[0].opts.cwd, "C:/w/r/x");
});

test("findRepo prefers the terminal cwd over the space folder", async () => {
  const io = fakeIo({ rules: [["--git-common-dir", ok("D:/r/.git\n")], ["remote get-url origin", ok("git@github.com:lms0016/r.git\n")]] });
  await findRepo(io, { folder: "C:/elsewhere", machine: null }, "D:\\r\\src");
  assert.equal(io.calls[0].opts.cwd, "D:\\r\\src");
});

test("findRepo runs git on the space's machine and remembers it", async () => {
  const io = fakeIo({ rules: [["--git-common-dir", ok("/home/a/r/.git\n")], ["remote get-url origin", ok("git@github-fleet-pull:lms0016/r.git\n")]] });
  const r = await findRepo(io, { folder: "/home/a/r", machine: "home" }, null);
  assert.deepEqual(r, { ok: true, main: "/home/a/r", name: "r", account: "lms0016", slug: "lms0016/r", machine: "home" });
  assert.ok(io.calls.every((c) => c.opts.on === "home"));
});

test("findRepo runs git here for a space on this computer", async () => {
  const io = fakeIo({ rules: [["--git-common-dir", ok("D:/r/.git\n")], ["remote get-url origin", ok("git@github.com:lms0016/r.git\n")]] });
  await findRepo(io, { folder: "D:/r", machine: null }, null);
  assert.ok(io.calls.every((c) => !("on" in c.opts)));
});

test("listIssues for a remote repo runs gh here, with no folder", async () => {
  const io = fakeIo({ rules: [["pwsh", ok("[]")]] });
  const r = await listIssues(io, { ...repo, main: "/home/a/r", machine: "home" });
  assert.equal(r.ok, true);
  assert.equal(io.calls[0].opts.on, undefined);
  assert.equal(io.calls[0].opts.cwd, undefined);
});

const remote = { main: "/home/a/r", name: "r", account: "lms0016", slug: "lms0016/r", machine: "home" };

test("startIssue on a remote machine makes the worktree there, under its home", async () => {
  const io = fakeIo({ rules: [["sh -c", ok("/home/a")], ["rev-parse --verify", ok("abc")]] });
  assert.deepEqual(await startIssue(io, remote, issue), { ok: true });
  const add = io.calls.find((c) => c.line.includes("worktree add"));
  assert.match(add.line, / \/home\/a\/\.herdr\/worktrees\/r\/docs-5-add-thing origin\/develop$/);
  assert.ok(io.calls.every((c) => c.opts.on === "home"));
  assert.deepEqual(io.runs, [{ name: "space.new", args: { folder: "/home/a/.herdr/worktrees/r/docs-5-add-thing", argv: ["claude"], task: firstMessage(5), machine: "home" } }]);
});

test("startIssue asks a remote Windows machine for its home with powershell.exe", async () => {
  const io = fakeIo({ rules: [["sh -c", new Error("sh not found")], ["powershell.exe", ok("C:\\Users\\b")], ["rev-parse --verify", ok("abc")]] });
  await startIssue(io, { ...remote, main: "C:/Users/b/r", machine: "local-herdr" }, issue);
  assert.equal(io.runs[0].args.folder, "C:/Users/b/.herdr/worktrees/r/docs-5-add-thing");
  assert.equal(io.runs[0].args.machine, "local-herdr");
});

test("startIssue stops when the remote home cannot be found", async () => {
  const io = fakeIo({ rules: [["sh -c", fail()], ["powershell.exe", fail()]] });
  const r = await startIssue(io, remote, issue);
  assert.deepEqual(r, { ok: false, error: "Could not find the home folder on home." });
  assert.deepEqual(io.runs, []);
});

test("startIssue selects the space on the repo's machine, not a same-named folder here", async () => {
  const io = fakeIo({
    rules: [["worktree list", ok(wt(["/home/a/r", "develop"], ["/w/r/issue-5", "issue-5"]))]],
    spaces: [{ id: "here", folder: "/w/r/issue-5", machine: null }, { id: "there", folder: "/w/r/issue-5", machine: "home" }],
  });
  await startIssue(io, remote, issue);
  assert.deepEqual(io.runs, [{ name: "space.select", args: { id: "there" } }]);
});

test("findRepo rejects unknown remotes", async () => {
  const io = fakeIo({ rules: [["--git-common-dir", ok("D:/r/.git\n")], ["remote get-url origin", ok("http://192.168.4.10/g/r.git\n")]] });
  const r = await findRepo(io, { folder: "D:/r", machine: null }, null);
  assert.deepEqual(r, { ok: false, error: "這個 repo 不是 GitHub，或帳號對應不到" });
});

test("listIssues passes --repo through pwsh and parses the json", async () => {
  const io = fakeIo({ rules: [["pwsh", ok('[{"number":2,"title":"T","labels":[]}]')]] });
  const r = await listIssues(io, repo);
  assert.deepEqual(r, { ok: true, issues: [{ number: 2, title: "T", labels: [] }] });
  assert.match(io.calls[0].line, /'--repo' 'lms0016\/r'/);
  assert.doesNotMatch(io.calls[0].line, /auth switch/);
});

test("listIssues on macOS runs gh through sh as the repo's account", async () => {
  const io = fakeIo({ platform: "macos", rules: [["/bin/sh", ok('[{"number":2,"title":"T","labels":[]}]')]] });
  const r = await listIssues(io, repo);
  assert.equal(r.ok, true);
  assert.equal(io.calls[0].line.split(" ")[0], "/bin/sh");
  assert.match(io.calls[0].line, / sh lms0016 issue list --repo lms0016\/r /);
  assert.ok(!io.calls.some((c) => c.line.startsWith("pwsh")));
});

test("findRepo uses the submodule itself, not the superproject", async () => {
  const io = fakeIo({ rules: [
    ["--git-common-dir", ok("D:/s/.git/modules/child")],
    ["--show-toplevel", ok("D:/s/child")],
    ["remote get-url origin", ok("git@github.com:lms0016/child.git")],
  ] });
  const r = await findRepo(io, { folder: "D:/s/child", machine: null }, null);
  assert.deepEqual(r, { ok: true, main: "D:/s/child", name: "child", account: "lms0016", slug: "lms0016/child", machine: null });
  assert.equal(io.calls.find((c) => c.line.includes("remote get-url")).opts.cwd, "D:/s/child");
});

test("listIssues shows stderr when gh prints nothing", async () => {
  const io = fakeIo({ rules: [["pwsh", { code: 0, stdout: "", stderr: "gh: The term 'gh' is not recognized" }]] });
  const r = await listIssues(io, repo);
  assert.equal(r.ok, false);
  assert.match(r.error, /not recognized/);
});

test("listIssues turns a rejection into an error", async () => {
  const io = fakeIo({ rules: [["pwsh", new Error("pwsh not found")]] });
  const r = await listIssues(io, repo);
  assert.equal(r.ok, false);
  assert.match(r.error, /pwsh not found/);
});

test("listIssues reports gh stderr on non-zero exit", async () => {
  const io = fakeIo({ rules: [["pwsh", fail("not logged in")]] });
  assert.deepEqual(await listIssues(io, repo), { ok: false, error: "not logged in" });
});

test("startIssue selects the existing space for a known worktree", async () => {
  const io = fakeIo({
    rules: [["worktree list", ok(wt(["D:/r", "develop"], ["C:/w/r/issue-5", "issue-5"]))]],
    spaces: [{ id: "s9", folder: "c:\\w\\r\\issue-5", machine: null }],
  });
  assert.deepEqual(await startIssue(io, repo, issue), { ok: true });
  assert.deepEqual(io.runs, [{ name: "space.select", args: { id: "s9" } }]);
  assert.ok(!io.calls.some((c) => c.line.includes("fetch")));
});

test("startIssue opens claude without a task for a worktree with no space", async () => {
  const io = fakeIo({ rules: [["worktree list", ok(wt(["D:/r", "develop"], ["C:/w/r/docs-5-x", "docs/5-x"]))]] });
  await startIssue(io, repo, issue);
  assert.deepEqual(io.runs, [{ name: "space.new", args: { folder: "C:/w/r/docs-5-x", argv: ["claude"] } }]);
});

test("startIssue refuses two matching worktrees", async () => {
  const io = fakeIo({ rules: [["worktree list", ok(wt(["C:/w/a", "issue-5"], ["C:/w/b", "fix/5-y"]))]] });
  const r = await startIssue(io, repo, issue);
  assert.equal(r.ok, false);
  assert.match(r.error, /C:\/w\/a/);
  assert.match(r.error, /C:\/w\/b/);
  assert.equal(io.runs.length, 0);
});

test("startIssue reuses a local branch", async () => {
  const io = fakeIo({ rules: [["worktree list", ok(wt(["D:/r", "develop"]))], ["for-each-ref", ok("develop\nfeat/5-old-title\n")]] });
  await startIssue(io, repo, issue);
  const add = io.calls.find((c) => c.line.includes("worktree add"));
  assert.ok(add.line.endsWith("worktree add C:/Users/a/.herdr/worktrees/r/feat-5-old-title feat/5-old-title"));
  assert.ok(!io.calls.some((c) => c.line.includes("fetch")));
  assert.equal(io.runs[0].args.task, firstMessage(5));
});

test("startIssue branches from origin/develop after fetch", async () => {
  const io = fakeIo({ rules: [["worktree list", ok(wt(["D:/r", "develop"]))]] });
  await startIssue(io, repo, issue);
  const lines = io.calls.map((c) => c.line);
  const fetchAt = lines.findIndex((l) => l.includes("fetch origin"));
  const addAt = lines.findIndex((l) => l.includes("worktree add -b docs/5-add-thing C:/Users/a/.herdr/worktrees/r/docs-5-add-thing origin/develop"));
  assert.ok(fetchAt >= 0 && addAt > fetchAt);
  assert.ok(io.calls.every((c) => c.opts.cwd === "D:/r"));
  assert.deepEqual(io.runs, [{ name: "space.new", args: { folder: "C:/Users/a/.herdr/worktrees/r/docs-5-add-thing", argv: ["claude"], task: firstMessage(5) } }]);
});

test("startIssue falls back to origin/HEAD", async () => {
  const io = fakeIo({ rules: [["worktree list", ok(wt(["D:/r", "main"]))], ["--verify --quiet origin/develop", fail("")]] });
  await startIssue(io, repo, issue);
  assert.ok(io.calls.some((c) => c.line.endsWith("origin/HEAD") && c.line.includes("worktree add -b")));
});

test("startIssue stops when fetch fails", async () => {
  const io = fakeIo({ rules: [["worktree list", ok(wt(["D:/r", "develop"]))], ["fetch origin", fail("no network")]] });
  const r = await startIssue(io, repo, issue);
  assert.deepEqual(r, { ok: false, error: "no network" });
  assert.ok(!io.calls.some((c) => c.line.includes("worktree add")));
  assert.equal(io.runs.length, 0);
});

test("startIssue opens no space when worktree add fails", async () => {
  const io = fakeIo({ rules: [["worktree list", ok(wt(["D:/r", "develop"]))], ["worktree add", fail("already exists")]] });
  const r = await startIssue(io, repo, issue);
  assert.equal(r.ok, false);
  assert.equal(io.runs.length, 0);
});

test("startIssue names the branch holding the folder of a local branch", async () => {
  const io = fakeIo({
    rules: [
      ["worktree list", ok(wt(["D:/r", "develop"], ["c:/users/a/.herdr/worktrees/r/feat-5-old-title", "merge-train/1"]))],
      ["for-each-ref", ok("develop\nfeat/5-old-title\n")],
    ],
  });
  const r = await startIssue(io, repo, issue);
  assert.equal(r.ok, false);
  assert.match(r.error, /c:\/users\/a\/\.herdr\/worktrees\/r\/feat-5-old-title/);
  assert.match(r.error, /'merge-train\/1'/);
  assert.match(r.error, /'feat\/5-old-title'/);
  assert.ok(!io.calls.some((c) => c.line.includes("worktree add")));
  assert.equal(io.runs.length, 0);
});

test("startIssue names the branch holding the folder of a new branch, before fetching", async () => {
  const io = fakeIo({ rules: [["worktree list", ok(wt(["D:/r", "develop"], ["C:/Users/a/.herdr/worktrees/r/docs-5-add-thing", "other"]))]] });
  const r = await startIssue(io, repo, issue);
  assert.equal(r.ok, false);
  assert.match(r.error, /'other'/);
  assert.match(r.error, /'docs\/5-add-thing'/);
  assert.ok(!io.calls.some((c) => c.line.includes("fetch") || c.line.includes("worktree add")));
  assert.equal(io.runs.length, 0);
});

test("startIssue reports a detached worktree holding the folder", async () => {
  const porcelain = `${wt(["D:/r", "develop"])}\nworktree C:/Users/a/.herdr/worktrees/r/docs-5-add-thing\nHEAD 1\ndetached\n`;
  const io = fakeIo({ rules: [["worktree list", ok(porcelain)]] });
  const r = await startIssue(io, repo, issue);
  assert.equal(r.ok, false);
  assert.match(r.error, /detached HEAD/);
  assert.equal(io.runs.length, 0);
});

test("startIssue reads worktrees.directory", async () => {
  const io = fakeIo({ rules: [["worktree list", ok(wt(["D:/r", "develop"]))]], settings: '{"worktrees":{"directory":"~/wt"}}' });
  await startIssue(io, repo, issue);
  assert.match(io.runs[0].args.folder, /^C:\/Users\/a\/wt\/r\//);
});

test("startIssue rejects a relative worktrees.directory", async () => {
  const io = fakeIo({ rules: [["worktree list", ok(wt(["D:/r", "develop"]))]], settings: '{"worktrees":{"directory":"wt"}}' });
  const r = await startIssue(io, repo, issue);
  assert.equal(r.ok, false);
  assert.equal(io.runs.length, 0);
});
