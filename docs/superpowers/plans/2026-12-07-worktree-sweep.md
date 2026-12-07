# worktree-sweep Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A Herdr overlay mod that lists every linked worktree of every repo under the projects root, says which ones are safe to delete under the three rules, and removes only those.

**Architecture:** Same split as `mods/repo-open`: `rules.js` (pure parsing and verdicts), `flow.js` (all side effects through an `io` object, driven by fakes and by real `git` in Node tests), `main.js` (the dialog). Clone discovery is copied from `mods/repo-open/flow.js` because a mod cannot import another mod's files.

**Tech Stack:** Herdr 0.1.20 mod API (`herdr`, `gpui-kit`, `gpui-base`), QuickJS (no `structuredClone`), Node `node:test` for tests, `git`.

**Spec:** `docs/superpowers/specs/2026-12-07-worktree-sweep-design.md`

## Global Constraints

- Mod folder `mods/worktree-sweep/`; palette entry title `Clean up worktrees`, command `mod.open` with `{ "name": "worktree-sweep" }`.
- Platform from `window()?.platform` passed in as `io.platform`; Windows file work in `pwsh`, macOS/Linux in `/bin/sh` with paths as `"$1"` (PR #22 convention). Everything else is plain `git`.
- Projects root: Windows `D:\Projects`, else `~\Projects`; macOS/Linux `~/Projects` (copied from repo-open).
- Merge base: `origin/develop` if it exists, else `origin/HEAD`. No fetch during a scan; the header says `as of last fetch`.
- Always-artifact names (any depth): `node_modules`, `__pycache__`, `.pytest_cache`, `.venv`, `obj`.
- Artifact only beside a project file in the same folder: `bin`, `dist`, `build`. Project files: `*.csproj`, `*.fsproj`, `*.vbproj`, `*.sln`, `package.json`, `pyproject.toml`, `setup.py`.
- Delete only with `git worktree remove <path>` run in the main checkout, adding `--force` only when the worktree has submodules. Never `rm -rf`, never delete a branch.
- A worktree with an open Space never gets Remove, only Open. Remove all clean covers only removable rows. Prune is per repo and not in Remove all clean.
- Before any remove, re-run that row's checks and the open-Space check; if anything differs, do not remove and refresh the row.
- No `structuredClone`; errors thrown in click handlers are silent in Herdr, so every handler catches and shows the error in the dialog.
- Code and comments in English.

**Deviation from the spec, decided here:** the spec says Remove all clean asks through the `confirm` mod. That mod can only run an app command (`props.command`), not call back into this mod, so the confirmation is inline instead: the first click turns the button into `Remove N worktrees? Click again`, a second click within 5 s runs it (same pattern as the shipped worktree mod's "Enter again removes it anyway").

## Review Focus

- Paths with spaces or non-ASCII in a worktree path: parsed from `worktree list --porcelain -z`, removed with the exact path → test in Task 1 and Task 3.
- Windows: git prints `D:/Projects/x` while `spaces()` folders are `D:\Projects\x` (any case): open-Space matching must still see the Space → test in Task 2.
- A Space opened in a subfolder of a worktree counts as that worktree's Space → test in Task 2.
- A repo with neither `origin/develop` nor `origin/HEAD`, or any failing git command: the row is blocked with the error, never removable → test in Task 2.
- A worktree whose state changed between scan and click (new file, Space opened): not removed, row refreshed with the new reason → test in Task 3.

---

### Task 1: Pure rules (`rules.js`)

**Files:**

- Create: `mods/worktree-sweep/rules.js`
- Test: `tests/worktree-sweep-rules.test.js`

**Interfaces:**

- Produces:
  - `parseWorktreeList(z: string) -> Array<{ path: string, head: string, branch: string|null, locked: string|null, prunable: boolean, bare: boolean }>` — input is `git worktree list --porcelain -z`; `branch` without `refs/heads/`; `locked` is `""` for a lock without reason, the reason text otherwise, `null` when unlocked. The first record is the main checkout; callers drop it.
  - `parseStatus(z: string) -> { changes: string[], ignored: string[] }` — input is `git status --porcelain=v1 -z --ignored`; `ignored` are the `!!` paths (folder paths keep their trailing `/`), `changes` every other path. Rename records carry a second NUL-separated path: skip it.
  - `ignoredBlockers(ignored: string[], projectDirs: Set<string>) -> string[]` — the ignored paths that are not build artifacts under the Global Constraints rules. `projectDirs` holds folder paths relative to the worktree, `/`-separated, `""` for the top. A path is an artifact if any of its segments is an always-artifact name, or is `bin`/`dist`/`build` and the folder holding that segment is in `projectDirs`.
  - `verdict(c: { merged: boolean|null, changes: string[], blockers: string[], submodules: string[], locked: string|null, error: string|null }) -> { removable: boolean, reasons: string[] }` — reasons in this order and wording: error → `c.error`; locked → `Locked` or `Locked: <reason>`; `merged === false` → `Branch not in <base>` is added by the caller, so here use `Not merged`; `merged === null` → `Merge state unknown`; changes → `Uncommitted changes: <first 3>` plus `, …and N more`; blockers → `Ignored files: <first 3>` plus `, …and N more`; each submodule problem string as given. `removable` is true only when `reasons` is empty.

- [ ] **Step 1: Write the failing tests**

```js
test("parseWorktreeList reads branch, detached, locked and prunable records", () => {
  const z = [
    "worktree /p/main", "HEAD aaa", "branch refs/heads/develop", "",
    "worktree /p/wt a", "HEAD bbb", "branch refs/heads/feat/1-x", "locked", "",
    "worktree /p/wt-ü", "HEAD ccc", "detached", "locked moved to usb", "",
    "worktree /gone", "HEAD ddd", "branch refs/heads/fix/2", "prunable gitdir file points to non-existent location", "",
  ].join("\0");
  const r = parseWorktreeList(z);
  assert.deepEqual(r.map((w) => [w.path, w.branch, w.locked, w.prunable]), [
    ["/p/main", "develop", null, false],
    ["/p/wt a", "feat/1-x", "", false],
    ["/p/wt-ü", null, "moved to usb", false],
    ["/gone", "fix/2", null, true],
  ]);
});

test("parseStatus splits ignored from changes and skips rename sources", () => {
  const z = ["!! node_modules/", " M a.js", "R  new.js", "old.js", "?? notes.md", "!! .superpowers/sdd/x.md", ""].join("\0");
  assert.deepEqual(parseStatus(z), { changes: ["a.js", "new.js", "notes.md"], ignored: ["node_modules/", ".superpowers/sdd/x.md"] });
});

test("ignoredBlockers keeps always-artifacts at any depth", () => {
  assert.deepEqual(ignoredBlockers(["node_modules/", "a/b/__pycache__/x.pyc", "src/App/obj/", ".venv/"], new Set()), []);
});

test("ignoredBlockers counts bin, dist and build only beside a project file", () => {
  const dirs = new Set(["", "src/App"]);
  assert.deepEqual(
    ignoredBlockers(["build/", "src/App/bin/Debug/a.dll", "notes/dist/", "docs/build/x.html", ".superpowers/sdd/l.md"], dirs),
    ["notes/dist/", "docs/build/x.html", ".superpowers/sdd/l.md"],
  );
});

test("verdict is removable only with no reasons, in the fixed order", () => {
  const clean = { merged: true, changes: [], blockers: [], submodules: [], locked: null, error: null };
  assert.deepEqual(verdict(clean), { removable: true, reasons: [] });
  assert.deepEqual(verdict({ ...clean, merged: false, locked: "", blockers: ["a", "b", "c", "d"] }).reasons,
    ["Locked", "Not merged", "Ignored files: a, b, c, …and 1 more"]);
  assert.deepEqual(verdict({ ...clean, merged: null }).reasons, ["Merge state unknown"]);
  assert.deepEqual(verdict({ ...clean, error: "fatal: x" }), { removable: false, reasons: ["fatal: x"] });
});
```

- [ ] **Step 2: Run and see them fail**

Run: `node --test tests/worktree-sweep-rules.test.js`
Expected: FAIL, `rules.js` does not exist.

- [ ] **Step 3: Implement the four functions in `mods/worktree-sweep/rules.js`**

No `herdr` or `gpui-*` imports. Normalize `\` to `/` in parsed paths only where comparing; keep `path` as git printed it.

- [ ] **Step 4: Run and see them pass**

Run: `node --test tests/worktree-sweep-rules.test.js`
Expected: all pass.

- [ ] **Step 5: Commit**

```bash
git add mods/worktree-sweep/rules.js tests/worktree-sweep-rules.test.js
git commit -m "feat(worktree-sweep): parse worktrees and status, judge build artifacts"
```

### Task 2: Scan and check (`flow.js`)

**Files:**

- Create: `mods/worktree-sweep/flow.js`
- Test: `tests/worktree-sweep-flow.test.js`

**Interfaces:**

- Consumes: Task 1 exports.
- `io = { exec(cmd, args, { cwd?, timeout? }), run(name, args), platform, home, spaces: { id, folder, machine }[] }`.
- Produces:
  - `findRoot(io) -> Promise<string>` and `findClones(io, root) -> Promise<{ ok: true, clones: string[] } | { ok: false, error }>` — copied from `mods/repo-open/flow.js` (`findRoot`, `scanScript`, `POSIX_SCAN`, `parsePosixScan`); `clones` are the main checkout paths (no URL filtering: every repo counts, GitHub or not). Keep the copied code in one clearly marked block.
  - `listWorktrees(io, main: string) -> Promise<Row[]>` where `Row = { main, repo: string, path, branch, head, locked, prunable, space: string|null, base: string|null, at: number|null }` — linked worktrees only; `repo` is the main checkout's folder name; `space` is the id of a Space on this computer (`!machine`) whose folder is the worktree path or inside it (compare with `/` separators, case-insensitive); `base` is `origin/develop` or `origin/HEAD` (`git rev-parse --verify --quiet`), null when neither; `at` is the HEAD commit time in ms from `git log -1 --format=%ct <head>`.
  - `checkRow(io, row: Row) -> Promise<{ removable, reasons }>` — prunable rows return `{ removable: false, reasons: ["Folder missing"] }` without running git in the folder. Otherwise gathers the `verdict` input: `merged` from `git merge-base --is-ancestor <head> <base>` in `main` (exit 0 true, 1 false, else error; no base → `error: "No origin/develop or origin/HEAD"`); `parseStatus` of `git status --porcelain=v1 -z --ignored` in the worktree; `projectDirs` from `git ls-files -z -- ':(glob)**/*.csproj' ':(glob)**/*.fsproj' ':(glob)**/*.vbproj' ':(glob)**/*.sln' ':(glob)**/package.json' ':(glob)**/pyproject.toml' ':(glob)**/setup.py'` (the dirname of each, `""` at the top); submodule problems from the shipped worktree mod's `modules`/`submodules` logic copied (each unpushed one → `Submodule <name> has commits on no remote`), plus for each checked-out submodule (paths from `git submodule foreach --quiet --recursive 'echo "$displaypath"'`) the same status + `ignoredBlockers` check, its problems prefixed with `Submodule <displaypath>:` and a space.
  - `scanAll(io) -> Promise<{ root, rows: Array<Row & { removable, reasons }>, errors: string[] }>` — findRoot, findClones, then listWorktrees and checkRow for every clone, at most 4 repos at a time; a repo whose `worktree list` fails adds `"<repo>: <error>"` to `errors` and contributes no rows. Rows sorted: no Space first, then by `at` oldest first.

- [ ] **Step 1: Write the failing tests (fake io)**

Use the `fakeIo` pattern from `tests/repo-open-flow.test.js` (rules matched by substring of the command line).

```js
test("listWorktrees drops the main checkout and finds the open space across slash styles", async () => {
  const io = fakeIo({ platform: "windows", spaces: [{ id: "s1", folder: "d:\\Projects\\IM\\x-wt\\src", machine: null }], rules: [
    ["worktree list", ok(["worktree D:/Projects/IM/x", "HEAD a", "branch refs/heads/develop", "", "worktree D:/Projects/IM/x-wt", "HEAD b", "branch refs/heads/feat/1", ""].join("\0"))],
    ["--verify --quiet origin/develop", ok("abc\n")],
    ["log -1", ok("1700000000\n")],
  ] });
  const rows = await listWorktrees(io, "D:/Projects/IM/x");
  assert.equal(rows.length, 1);
  assert.equal(rows[0].space, "s1");
  assert.equal(rows[0].base, "origin/develop");
  assert.equal(rows[0].at, 1700000000000);
});

test("checkRow with no base is blocked with the error", async () => {
  const io = fakeIo({ rules: [] });
  const r = await checkRow(io, { main: "/m", path: "/w", head: "b", base: null, locked: null, prunable: false });
  assert.deepEqual(r, { removable: false, reasons: ["No origin/develop or origin/HEAD"] });
});

test("checkRow treats a failing git status as blocked", async () => {
  const io = fakeIo({ rules: [["merge-base", ok("")], ["status", fail("fatal: not a git repository")]] });
  const r = await checkRow(io, { main: "/m", path: "/w", head: "b", base: "origin/develop", locked: null, prunable: false });
  assert.equal(r.removable, false);
  assert.match(r.reasons[0], /not a git repository/);
});

test("checkRow on a prunable row runs nothing in the folder", async () => {
  const io = fakeIo();
  assert.deepEqual(await checkRow(io, { main: "/m", path: "/gone", prunable: true }), { removable: false, reasons: ["Folder missing"] });
  assert.equal(io.calls.length, 0);
});

// The copied scan must agree with repo-open's: one sh output through both.
test("findClones finds the same folders as repo-open's scan", async () => {
  const out = "C\t/p/SideProjects/a\tgit@github.com:lms0016/a.git\nC\t/p/OSS/local\t\nG\tFAE\n";
  const io = fakeIo({ platform: "macos", rules: [["/bin/sh", ok(out)]] });
  const mine = await findClones(io, "/p");
  const theirs = await repoOpen.scan(io, "/p");
  assert.deepEqual(mine, { ok: true, clones: ["/p/SideProjects/a", "/p/OSS/local"] });
  assert.ok(Object.values(theirs.clones).every((p) => mine.clones.includes(p)));
});
```

- [ ] **Step 2: Write the failing integration test (real git, skipped on win32)**

`tests/worktree-sweep-flow.test.js`, test `scanAll finds and judges real worktrees`: in a temp root, create `SideProjects/r` with `git init -b develop`, one commit, a bare `origin` repo pushed to so `origin/develop` exists; add worktrees `wt-merged` (branch at develop), `wt-ahead` (one extra commit), `wt-sdd` (merged, with an ignored `.superpowers/sdd/l.md` via `.gitignore` committed on develop containing `.superpowers/` and `node_modules/`), `wt-nm` (merged, with only an ignored `node_modules/x`); a worktree with a space in its folder name; then `git worktree add` one more and delete its folder (prunable). Call `scanAll` with a real-exec io (`platform: "macos"`, `home` = temp parent so `findRoot` gives the temp root — pass a root override if `findRoot` cannot point there; add `io.root` as an optional override read by `scanAll`). Assert:

```js
assert.deepEqual(byName("wt-merged"), { removable: true, reasons: [] });
assert.deepEqual(byName("wt-ahead").reasons, ["Not merged"]);
assert.match(byName("wt-sdd").reasons[0], /^Ignored files: \.superpowers\//);
assert.equal(byName("wt-nm").removable, true);
assert.equal(byName("with space").removable, true);
assert.deepEqual(byName("wt-gone").reasons, ["Folder missing"]);
```

- [ ] **Step 3: Run both and see them fail**

Run: `node --test tests/worktree-sweep-flow.test.js`
Expected: FAIL, `flow.js` does not exist.

- [ ] **Step 4: Implement `flow.js` with the signatures above**

Add the optional `io.root` (string) override to `scanAll`: when set, skip `findRoot`.

- [ ] **Step 5: Run the whole suite**

Run: `node --test tests/*.test.js`
Expected: all pass (the 130 existing plus the new ones).

- [ ] **Step 6: Commit**

```bash
git add mods/worktree-sweep/flow.js tests/worktree-sweep-flow.test.js
git commit -m "feat(worktree-sweep): scan every repo's worktrees and check the three rules"
```

### Task 3: Remove, prune, fetch (`flow.js`)

**Files:**

- Modify: `mods/worktree-sweep/flow.js`
- Test: `tests/worktree-sweep-flow.test.js`

**Interfaces:**

- Consumes: `listWorktrees`, `checkRow` from Task 2.
- Produces:
  - `removeRow(io, row) -> Promise<{ ok: true } | { ok: false, error: string, row?: Row & { removable, reasons } }>` — re-lists that repo's worktrees and re-checks the row; refuses (returning the refreshed row) if the worktree is gone from the list, now has a Space, or its fresh verdict differs from `row.reasons`/`row.removable`; otherwise runs `git worktree remove [--force] <path>` in `row.main` (`--force` only when `modules` found any submodule), timeout 600000.
  - `pruneRepo(io, main) -> Promise<{ ok, error? }>` — `git worktree prune` in `main`.
  - `fetchRepo(io, main) -> Promise<{ ok, error? }>` — `git fetch origin` in `main`, timeout 120000.

- [ ] **Step 1: Write the failing tests**

```js
test("removeRow refuses when a space opened since the scan", async () => { /* fake io: worktree list has the path, spaces has a Space at it → ok:false, error matches /open as a space/, no "worktree remove" call */ });
test("removeRow refuses when the fresh check differs", async () => { /* status now returns "?? new.txt" → ok:false, row.reasons includes "Uncommitted changes: new.txt" */ });
test("removeRow removes with the exact path and no --force", async () => { /* path "/p/wt a" → call line "git worktree remove /p/wt a", cwd main */ });
```

Extend the Task 2 integration test: after the scan, `removeRow` on `wt-merged` and on `with space` succeeds and their folders are gone, the branches still exist (`git branch --list`); `removeRow` on `wt-ahead` returns `ok: false`; `pruneRepo` then makes the next `listWorktrees` drop `wt-gone`.

- [ ] **Step 2: Run and see them fail**

Run: `node --test tests/worktree-sweep-flow.test.js`
Expected: FAIL on the new tests.

- [ ] **Step 3: Implement the three functions**

- [ ] **Step 4: Run the whole suite**

Run: `node --test tests/*.test.js`
Expected: all pass.

- [ ] **Step 5: Commit**

```bash
git add mods/worktree-sweep/flow.js tests/worktree-sweep-flow.test.js
git commit -m "feat(worktree-sweep): remove clean worktrees, prune and fetch per repo"
```

### Task 4: The dialog, entry point and docs

**Files:**

- Create: `mods/worktree-sweep/main.js`, `mods/worktree-sweep/mod.json`
- Modify: `README.md` (files table row and a `## worktree-sweep` section in the style of `## repo-open`), `AGENTS.md` only if a new rule came up

**Interfaces:**

- Consumes: `scanAll`, `removeRow`, `pruneRepo`, `fetchRepo` (Tasks 2–3); `exec`, `run`, `home`, `spaces`, `window`, `shared`, `setShared`, `checking`, `props`, `closeOverlay`, `theme` from `herdr`.

- [ ] **Step 1: `mod.json`**

```json
{
  "place": "none",
  "title": "Clean up worktrees",
  "overlay": { "kind": "popup", "at": "top", "offset": 40, "width": 760, "height": 0.8 },
  "palette": [
    { "title": "Clean up worktrees", "command": "mod.open", "args": { "name": "worktree-sweep" }, "words": "worktree clean remove prune branch" }
  ]
}
```

- [ ] **Step 2: `main.js`** — the layout in the spec's 畫面 sketch. On open: show the cached rows from `shared("worktree-sweep")` at once, then `scanAll` in `cx.spawn` and replace them; skip all exec when `checking()`. Header: title, root and `as of last fetch`, `Rescan`, and `Remove all clean (N)` with the inline two-click confirmation from Global Constraints. Groups `No space` and `Open as a space`. Per row: repo, branch (or short head), `ago(at)` copied from repo-open, a status word (`merged`, the first reason, or `folder missing`), buttons: `Remove` only when `removable && !space`; `Open` when not prunable (`space.select` if `space`, else `space.new { folder: path, machine: "" }`); `Fetch & recheck` when a reason is `Not merged` or `Merge state unknown` (runs `fetchRepo` then re-checks that repo's rows); one `Prune N in <repo>` per repo with prunable rows. Reasons on a second dimmed line. While an action runs, its button shows a busy label and other actions of that row are disabled. Every handler wraps its body in try/catch and puts the message in a red line under the header.

- [ ] **Step 3: Check and deploy**

Run: `herdr-app check mods/worktree-sweep && bash scripts/deploy.sh`
Expected: `check passed: mods/worktree-sweep`, deploy ends with `[OK] Herdr mods and layouts are up to date`.

- [ ] **Step 4: Verify in the running app**

Create two throwaway worktrees of this repo (`git worktree add ~/.herdr/worktrees/herdr-steward/sweep-test-a develop -b chore/sweep-test-a` and a `-b chore/sweep-test-b` one with an uncommitted file), then `herdr-app do mod.open '{"name":"worktree-sweep"}'`, wait, `herdr-app shot`. Expected in the screenshot: `sweep-test-a` under `No space` with `Remove`; `sweep-test-b` with `Uncommitted changes: …` and no `Remove`; `herdr-app status` has no errors. Ask the person to click `Remove` on `sweep-test-a` (no accessibility permission here) and confirm the folder is gone and `git branch --list chore/sweep-test-a` still prints it. Afterwards remove `sweep-test-b` with `git worktree remove --force` and delete both test branches (they are this session's own throwaway branches).

- [ ] **Step 5: Commit**

```bash
git add mods/worktree-sweep/main.js mods/worktree-sweep/mod.json README.md
git commit -m "feat(worktree-sweep): dialog to find and remove forgotten worktrees"
```
