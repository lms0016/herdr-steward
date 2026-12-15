# 以 repo 為主的側邊欄 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 側邊欄依資料夾列出已開的 space；`+` 選單列出各台的 repo、可選機器，要判斷的事交給 Claude。

**Architecture:** 位置、排序、合併是純函式，放 `steward-side/groups.js` 與 `repo-open/tree.js`，用 Node 測試。
`SpaceList` 只負責問 git、記住結果、畫出 `arrange()` 排好的列。`repo-open/flow.js` 的副作用全部走 `io`，
增加 `on` 參數就能在別台掃描。

**Tech Stack:** Herdr 0.1.21 mod API（QuickJS：沒有 `structuredClone`、`setTimeout`）、`node --test`。

**Spec:** `docs/superpowers/specs/2026-12-15-repo-first-sidebar-design.md`

## Global Constraints

- 程式碼、註解、畫面文字一律英文；給 Claude 的開場訊息用繁體中文（沿用 `issue-start` 的 `firstMessage`）。
- 標題只顯示最外層資料夾；判斷不出來的放 `Other`，固定最後。比較路徑不分大小寫與斜線方向。
- 掃描深度是 `Projects` 底下三層。Windows 根目錄是 `D:\Projects`，沒有就用 `~\Projects`；其他平台是 `~/Projects`。
- 選單只在本機 clone，而且只 clone GitHub 清單裡的 repo。mod 不讀寫 `repos-tree.md`。
- Claude 一律在本機啟動。「Ask Claude…」從 `Projects` 根目錄開始，不在剛下載的資料夾裡開。
- mod 不能 import 別的 mod：共用函式複製一份，並用測試比對兩份。
- 測試：`node --test tests/*.test.js`，目前 401 pass、6 skipped。
- 開發中只部署到一般版 `~/.config/herdr-app`，而且**只複製自己改的 mod 資料夾**，不從 worktree 跑 `deploy.ps1`
  （會蓋掉別的分支部署的東西）。複製前先確認一般版視窗開著。
- 視窗裡的錯誤多半無聲：每次部署後都要看 `herdr-app status` 的 `errors` 與 `herdr-app shot`。

## Review Focus

- space 開在 submodule 裡（git 目錄是 `<repo>/.git/modules/<x>`）：歸到外層 repo，不會冒出奇怪的標題 → Task 1。
- repo 直接放在 `Projects` 底下，沒有中間資料夾：側邊欄與選單都放 `Other`，仍然開得起來 → Task 1、Task 3。
- 某台掃描失敗或掃到一半斷線：保留那台上次的清單並顯示一行錯誤，其他台照常 → Task 3 的測試、Task 5 的畫面。
- 「Ask Claude…」的文字含引號、`&`、換行：原文傳到 Claude，不會被當成指令或截斷 → Task 4。
- 連按兩次「Clone here」或「Ask Claude…」：只 clone 一次、只開一個 session → Task 5。

## 檔案

| 檔案 | 動作 | 責任 |
| --- | --- | --- |
| `mods/steward-side/groups.js` | 新增 | 路徑 → 位置、排序、合併、機器狀態（純函式） |
| `mods/steward-side/spaces.js` | 修改 | 問 git、記住位置、畫列；移除依機器分組與拖曳 |
| `mods/steward-side/main.js` | 修改 | 移除拖曳的滑鼠處理 |
| `mods/repo-open/tree.js` | 新增 | 合併各台掃描與 GitHub 清單、搜尋、找已開的 space（純函式） |
| `mods/repo-open/messages.js` | 新增 | 給 Claude 的兩段開場訊息（純函式） |
| `mods/repo-open/rules.js`、`flow.js` | 修改 | clone 到指定相對路徑、在別台掃描、開 space |
| `mods/repo-open/main.js`、`mod.json` | 修改 | 選單畫面 |
| `mods/worktree-sweep/flow.js` | 修改 | 同步 `POSIX_SCAN` 的 symlink 修正 |

---

### Task 1: 位置與排列的純函式

**Files:**

- Create: `mods/steward-side/groups.js`
- Test: `tests/steward-side-groups.test.js`

**Interfaces:**

- Produces:
  - `OTHER = "Other"`
  - `relOf(path: string|null): string|null`：第一個名為 `Projects` 的資料夾之後的部分，用 `/`、保留大小寫；
    沒有 `Projects` 或後面是空的回 `null`。
  - `headingOf(rel: string|null): string`：兩段以上回第一段，否則回 `OTHER`。
  - `mainOf(commonDir: string): string`：git common dir → 主 checkout 路徑。
  - `placeOf({ cwd, git, remembered }): { rel: string|null, known: boolean }`。`git` 是 `{ main }`（是 repo）、
    `null`（git 說不是）、`undefined`（還不知道）；`remembered` 是上次的主 checkout 路徑或 `undefined`。
  - `arrange(items): { heading: string, rows: Row[] }[]`。
    `item = { w, i, g, rel }`：`w` 是 `SpaceInfo`，`i` 是 Herdr 順序，`g` 是 `{ repo, linked, … } | null`。
    `Row = { kind: "space", item, depth: 0|1|2, tree: boolean, label: string|null } | { kind: "repo", rel, name }`。
  - `noticeOf(machine, layout, repair): null | "rebuilt" | "login" | "offline" | "logout" | "loading"`，依此順序取第一個成立的。

- [ ] **Step 1: 寫路徑的失敗測試**

```js
test("relOf starts after the first Projects folder", () => {
  assert.equal(relOf("D:\\Projects\\IM\\SFT-Flash\\StorageTestAgent"), "IM/SFT-Flash/StorageTestAgent");
  assert.equal(relOf("d:/projects/OSS/yazi/"), "OSS/yazi");
  assert.equal(relOf("/mount/seagate/Projects/SideProjects/agent-fleet"), "SideProjects/agent-fleet");
  assert.equal(relOf("D:\\Projects"), null);
  assert.equal(relOf("C:/Users/Alan/.herdr/worktrees/StorageTestAgent/x"), null);
  assert.equal(relOf(null), null);
});

test("headingOf is the outermost folder, Other when there is none", () => {
  assert.equal(headingOf("IM/SFT-Flash/StorageTestAgent"), "IM");
  assert.equal(headingOf("multi-dut"), "Other");
  assert.equal(headingOf(null), "Other");
});

test("mainOf handles plain, bare and submodule git folders", () => {
  assert.equal(mainOf("D:/Projects/OSS/yazi/.git"), "D:/Projects/OSS/yazi");
  assert.equal(mainOf("/p/app/.bare"), "/p/app");
  assert.equal(mainOf("/p/lib.git"), "/p/lib.git");
  assert.equal(mainOf("D:/Projects/IM/a/.git/modules/b"), "D:/Projects/IM/a");
});

test("placeOf prefers git, then memory, then the folder", () => {
  const wt = "C:/Users/Alan/.herdr/worktrees/StorageTestAgent/x";
  const main = "D:/Projects/IM/SFT-Flash/StorageTestAgent";
  const at = { rel: "IM/SFT-Flash/StorageTestAgent", known: true };
  assert.deepEqual(placeOf({ cwd: wt, git: { main } }), at);
  assert.deepEqual(placeOf({ cwd: wt, git: undefined, remembered: main }), at);
  assert.deepEqual(placeOf({ cwd: wt, git: undefined }), { rel: null, known: false });
  assert.deepEqual(placeOf({ cwd: "D:/Projects/SideProjects/new", git: undefined }), { rel: "SideProjects/new", known: true });
  assert.deepEqual(placeOf({ cwd: "C:/Temp", git: null, remembered: main }), { rel: null, known: true });
});
```

- [ ] **Step 2: 寫排列的失敗測試**

```js
const sp = (i, name, machine, rel, more = {}) => ({
  i, rel, w: { id: `s${i}`, name, named: false, machine, ...more.w },
  g: rel ? { repo: `${machine}|${rel}`, linked: false, ...more.g } : null,
});
// "heading", then one line per row: depth, kind, name, label.
const show = (items) => arrange(items).flatMap((s) => [s.heading, ...s.rows.map((r) =>
  r.kind === "repo" ? `repo ${r.name}` : `${r.depth}${r.tree ? "t" : ""} ${r.item.w.name} ${r.label ?? "-"}`)]);

test("arrange sorts by folder path, hides empty headings, keeps Other last", () => {
  assert.deepEqual(show([
    sp(0, "temp", null, null), sp(1, "cicada", null, "OSS/cicada"),
    sp(2, "StorageTestHub", null, "IM/SFT-Flash/StorageTestHub"),
    sp(3, "Module-SPD-Tool", null, "IM/SFT-DRAM/Module-SPD-Tool"),
  ]), ["IM", "0 Module-SPD-Tool -", "0 StorageTestHub -", "OSS", "0 cicada -", "Other", "0 temp -"]);
});

test("a repo open on two machines gets one line and a child per space", () => {
  assert.deepEqual(show([
    sp(0, "herdr-steward", "local", "sideprojects/herdr-steward"),
    sp(1, "herdr-steward", null, "SideProjects/herdr-steward"),
  ]), ["SideProjects", "repo herdr-steward", "1 herdr-steward This computer", "1 herdr-steward local"]);
});

test("one machine stays one line each, labelled only when remote", () => {
  assert.deepEqual(show([
    sp(0, "peach", "home", "SideProjects/peach"), sp(1, "peach", "home", "SideProjects/peach"),
  ]), ["SideProjects", "0 peach home", "0 peach home"]);
});

test("a custom name is shown beside the machine", () => {
  const rows = show([sp(0, "a", null, "OSS/a"), sp(1, "docs", "c3", "OSS/a", { w: { named: true } })]);
  assert.deepEqual(rows, ["OSS", "repo a", "1 a This computer", "1 docs c3 · docs"]);
});

test("worktrees follow their checkout on the same machine; an orphan stands alone", () => {
  const wt = (i, name, machine, rel) => sp(i, name, machine, rel, { g: { linked: true } });
  assert.deepEqual(show([wt(0, "fix-1", null, "OSS/a"), sp(1, "a", null, "OSS/a")]),
    ["OSS", "0 a -", "0t fix-1 -"]);
  assert.deepEqual(show([wt(0, "fix-1", null, "OSS/a")]), ["OSS", "0 fix-1 -"]);
  assert.deepEqual(show([wt(0, "fix-1", "c3", "OSS/a"), sp(1, "a", "c3", "OSS/a"), sp(2, "a", null, "OSS/a")]),
    ["OSS", "repo a", "1 a This computer", "1 a c3", "2t fix-1 -"]);
});

test("repos with one name in two folders stay apart", () => {
  assert.deepEqual(show([sp(0, "hub", null, "IM/Gitlab/hub"), sp(1, "hub", "c3", "IM/SFT-Flash/hub")]),
    ["IM", "0 hub -", "0 hub c3"]);
});

test("noticeOf is quiet for a healthy machine", () => {
  const up = { state: "connected", keeps_running_after_logout: null };
  assert.equal(noticeOf(up, "ready", null), null);
  assert.equal(noticeOf(up, "loading", null), "loading");
  assert.equal(noticeOf({ ...up, keeps_running_after_logout: false }, "ready", null), "logout");
  assert.equal(noticeOf({ state: "needs_login" }, "unavailable", null), "login");
  assert.equal(noticeOf({ state: "unreachable", why: "timeout" }, "unavailable", null), "offline");
  assert.equal(noticeOf({ state: "unreachable", why: 'a different core answers there ("x")' }, "unavailable", null), "rebuilt");
  assert.equal(noticeOf(undefined, undefined, { machine: {} }), "rebuilt");
});
```

- [ ] **Step 3:** `node --test tests/steward-side-groups.test.js` → FAIL（找不到模組）。
- [ ] **Step 4: 實作 `groups.js`。** 不 import `herdr`。路徑逐段轉小寫後用 `<` 比較，不用 `localeCompare`。
  標題與 repo 名稱的大小寫取排在最前面的那個 space。同一標題內的排序鍵依序是 `rel ?? w.name`、機器（`null` 在前）、`i`。
  有 repo 行時，底下的 space 是 depth 1、它的 worktree 是 depth 2；沒有時兩者都是 0，縮排靠 `tree`。
- [ ] **Step 5:** 同一指令 → PASS；`node --test tests/*.test.js` → 沒有新的失敗。
- [ ] **Step 6: Commit** `feat(steward-side): work out where each space belongs`

---

### Task 2: 側邊欄改用資料夾分組

**Files:**

- Modify: `mods/steward-side/spaces.js`（constructor、`checkNew`、`due`、`check`、`ordered`、`grouped`、`row`、`compact`）
- Modify: `mods/steward-side/main.js`（`spaceList`、`cancelSpaceDrag`）

**Interfaces:**

- Consumes: Task 1 全部。
- Produces: `localStorage` 的 `places.main`（`{ [locationKey]: mainPath }`，最多留最新 300 筆）與 `groups.folded`（標題陣列）。
  `SpaceList.activeAt` 仍是目前 space 在回傳子元素中的位置。

- [ ] **Step 1: 分清楚「不知道」與「不是 repo」。** `check()` 成功時在 info 加 `main: mainOf(repo)` 並寫入 `places.main`；
  只有 git 明說不是 repo 時才刪掉那筆。加 `gitState(key)`：有 info 回 info；`unsure` 或沒查過回 `undefined`；其餘回 `null`。
- [ ] **Step 2: 算位置。** 每個 space 用 `placeOf`。`known` 為 false 時，用這個 space 上一次算出的 `rel`（存 `this.lastRel[id]`）；
  也沒有的話先不顯示，從 `born` 起 1500 ms 後以 `rel: null` 顯示。constructor 的 `shown` 改從空集合開始，
  第一次畫面就算得出來的立即加入。
- [ ] **Step 3: 移除依機器分組與拖曳。** 刪 `ordered` 裡的 `space.move`、`ordering`、`orderingDue`、`pressed`、`over`、
  `cancelSpaceDrag` 與相關滑鼠處理；`row` 改用 `on_click` 呼叫 `space.select`。刪 `newSpace` 與「New space there」。
- [ ] **Step 4: 畫 `arrange()` 的結果。** 標題沿用現有機器標題的高度、字級與收合箭頭，沒有圖示與 `+`。
  depth 每多一層多縮 22 px。depth 0 的 `label` 放在 git 資訊右邊；depth 1 以 `label` 取代名稱。repo 行不能點、沒有 hover。
  `due()` 的 60 秒定期檢查跳過收合標題底下的 space。
- [ ] **Step 5: 窄欄。** 不畫標題與 repo 行，各段之間一條 1 px `t.border` 細線，收合狀態不生效，tooltip 是 `<name> · <machine>`。
- [ ] **Step 6: 機器狀態列。** 在清單最後，`noticeOf` 不是 `null` 的機器各一行，沿用現有的登入指令與 Copy、
  Connect、⚠ 說明；`loading` 顯示 `<name> Loading…`，`offline` 顯示 `machine.state`。`activeAt` 不受這些列影響。
- [ ] **Step 7: 檢查。** `node --test tests/*.test.js` → 沒有新的失敗。複製 `mods/steward-side` 到一般版後：
  - `herdr-app check $HOME/.config/herdr-app/mods/steward-side` → 沒有問題；`herdr-app status` → `errors` 是 `[]`。
  - `herdr-app shot` 展開與窄欄各一張：標題順序正確、沒有空機器、worktree 在主 repo 底下。
  - 重新載入 layout 後立刻截圖：worktree 沒有先出現在 `Other`。
  - 在一個 space 裡 `cd` 到另一個 repo：它移到新位置；`cd` 到暫存資料夾：移到 `Other`。
  - 在 `c3` 或 `home` 開一個本機也開著的 repo：合成一行加兩個子行，點子行會切換。
- [ ] **Step 8: Commit** `feat(steward-side): group spaces by project folder`

---

### Task 3: 掃描每台機器並合成 repo 樹

**Files:**

- Create: `mods/repo-open/tree.js`
- Modify: `mods/repo-open/flow.js`（`sh`、`findRoot`、`scan`、`POSIX_SCAN`）、`mods/worktree-sweep/flow.js`（`POSIX_SCAN`）
- Test: `tests/repo-open-tree.test.js`、`tests/repo-open-flow.test.js`

**Interfaces:**

- Produces:
  - `scanMachine(io, machine: string|null): Promise<{ ok: true, root, platform, repos: Found[], groups } | { ok: false, error }>`，
    `Found = { rel, path, url, slug: string|null }`。`io.exec` 的 options 帶 `on: machine`，本機不帶。
  - `buildTree(machines, gh): { folders: { folder, repos: Entry[] }[], missing: Entry[] }`，
    `machines = { name: string|null, up: boolean, repos: Found[] }[]`，`gh` 是 `mergeRepos` 的結果，還沒載入時是 `null`。
    `Entry = { rel: string|null, name, slug, url, at: { machine, path, up }[], clone: "here"|"ask"|null, repo }`，
    `repo` 是 `gh` 的項目或 `null`。
  - `filterTree(tree, text)`：同樣的形狀。`text` 是 git 網址時比對 `slug` 或完整網址，否則比對 `rel` 與 `slug` 的子字串。
  - `spaceFor(spaces, machine, rel): string|null`，`spaces = { id, machine, cwd }[]`。
  - `relOf`：與 `groups.js` 相同的複製版。
- `scan(io, root)` 保留給既有測試與 `worktree-sweep` 比對，回傳值多一個 `repos`。

- [ ] **Step 1: 寫掃描的失敗測試**（`fakeIo` 的 rules 比對指令字串）

```js
test("scanMachine asks a remote Unix machine through sh", async () => {
  const io = fakeIo({ rules: [['printf %s "$HOME"', ok("/home/alan")],
    ["find", ok("C\t/home/alan/Projects/OSS/yazi\tgit@github.com:sxyazi/yazi.git\nG\tFAE\n")]] });
  const r = await scanMachine(io, "home");
  assert.deepEqual(r.repos, [{ rel: "OSS/yazi", path: "/home/alan/Projects/OSS/yazi",
    url: "git@github.com:sxyazi/yazi.git", slug: "sxyazi/yazi" }]);
  assert.equal(r.platform, "linux");
  assert.ok(io.calls.every((c) => c.opts.on === "home"));
});

test("scanMachine falls back to Windows when sh cannot start", async () => {
  const io = fakeIo({ rules: [["sh -c", new Error("cannot start")], ["Test-Path", ok("True")],
    ["ConvertTo-Json", ok(JSON.stringify({ clones: [{ path: "D:\\Projects\\mine", url: "" }], groups: [] }))]] });
  const r = await scanMachine(io, "c3");
  assert.equal(r.root, "D:\\Projects");
  assert.deepEqual(r.repos, [{ rel: "mine", path: "D:\\Projects\\mine", url: "", slug: null }]);
});

test("scanMachine reports an unreachable machine", async () => {
  const io = fakeIo({ rules: [["", new Error("unreachable")]] });
  assert.deepEqual(await scanMachine(io, "c3"), { ok: false, error: "unreachable" });
});

test("the sh scan follows a symlinked root", { skip: process.platform === "win32" }, async () => {
  // real temp folder: real/OSS/a/.git, link -> real; scan(link) finds <link>/OSS/a
});
```

- [ ] **Step 2: 寫合併與搜尋的失敗測試**

```js
const found = (rel, slug, root = "D:\\Projects") => ({ rel, slug, path: `${root}/${rel}`, url: slug ? `git@github.com:${slug}.git` : "" });
const gh = (slug) => ({ slug, owner: slug.split("/")[0], name: slug.split("/")[1], pushedAt: null });
const here = (repos) => ({ name: null, up: true, repos });
const entry = (tree, name) => [...tree.folders.flatMap((f) => f.repos), ...tree.missing].find((e) => e.name === name);

test("buildTree merges one repo across machines, this computer first", () => {
  const t = buildTree([{ name: "home", up: false, repos: [found("oss/yazi", "sxyazi/yazi")] },
    here([found("OSS/yazi", "sxyazi/yazi")])], []);
  assert.deepEqual(t.folders.map((f) => f.folder), ["OSS"]);
  assert.deepEqual(entry(t, "yazi").at.map((a) => [a.machine, a.up]), [[null, true], ["home", false]]);
  assert.equal(entry(t, "yazi").clone, null);
});

test("buildTree shows the full folder and puts a repo right under Projects in Other, last", () => {
  const t = buildTree([here([found("mine", null), found("IM/SFT-Flash/Hub", null)])], []);
  assert.deepEqual(t.folders.map((f) => f.folder), ["IM/SFT-Flash", "Other"]);
});

test("clone is here for listed repos, ask for others, null without an origin or when already here", () => {
  const home = { name: "home", up: true, repos: [found("SideProjects/peach", "lms0016/peach"),
    found("OSS/yazi", "sxyazi/yazi"), found("OSS/local", null), found("Old/dotfiles", "lms0016/dotfiles")] };
  const t = buildTree([here([found("SideProjects/dotfiles", "lms0016/dotfiles")]), home],
    [gh("lms0016/peach"), gh("lms0016/dotfiles"), gh("lms0016/new")]);
  assert.deepEqual(["peach", "yazi", "local", "new"].map((n) => entry(t, n).clone), ["here", "ask", null, "here"]);
  assert.ok(t.folders.flatMap((f) => f.repos).filter((e) => e.name === "dotfiles").every((e) => e.clone === null));
  assert.deepEqual(t.missing.map((e) => e.name), ["new"]);
});

test("no clone button until the GitHub list is in", () => {
  const t = buildTree([here([]), { name: "home", up: true, repos: [found("SideProjects/peach", "lms0016/peach")] }], null);
  assert.equal(entry(t, "peach").clone, null);
});

test("filterTree matches a pasted URL in any form, and plain text", () => {
  const t = buildTree([here([found("OSS/yazi", "sxyazi/yazi"), found("OSS/fio", "axboe/fio")])], []);
  const names = (s) => filterTree(t, s).folders.flatMap((f) => f.repos.map((e) => e.name));
  assert.deepEqual(names("https://github.com/sxyazi/yazi"), ["yazi"]);
  assert.deepEqual(names("AXBOE/"), ["fio"]);
  assert.deepEqual(names("https://github.com/a/b"), []);
});

test("spaceFor matches the live folder on that machine, never a worktree", () => {
  const s = [{ id: "far", machine: "c3", cwd: "D:\\Projects\\OSS\\a" }, { id: "sub", machine: null, cwd: "d:/projects/oss/a/src" },
    { id: "wt", machine: null, cwd: "D:/Projects/OSS/b/.claude/worktrees/x" }];
  assert.equal(spaceFor(s, null, "OSS/a"), "sub");
  assert.equal(spaceFor(s, "c3", "OSS/a"), "far");
  assert.equal(spaceFor(s, null, "OSS/b"), null);
});

test("relOf is the same as steward-side's copy", () => {
  for (const p of ["D:\\Projects\\a\\b", "/mount/x/Projects/a", "C:/Temp", null]) assert.equal(tree.relOf(p), groups.relOf(p));
});
```

- [ ] **Step 3:** `node --test tests/repo-open-*.test.js` → 新測試 FAIL。
- [ ] **Step 4: 實作。** 遠端平台的判斷照 `issue-start/flow.js` 的 `homeOf`：先 `sh -c 'printf %s "$HOME"'`，
  不行再用 `pwsh`；兩者都不能啟動時回最後一個錯誤。遠端 Unix 的 `platform` 一律記 `"linux"`。
  `rel` 用掃描根目錄去掉前綴得出，不用 `relOf`。兩份 `POSIX_SCAN` 的 `find "$1"` 都改成 `find "$1/"`。
- [ ] **Step 5:** `node --test tests/*.test.js` → PASS。在 `home` 上用 `node --test` 跑 symlink 那個測試也要 PASS（Windows 會跳過）；
  `home` 沒有 Node 時改在 Mac 跑，並在回報寫明。
- [ ] **Step 6: Commit** `feat(repo-open): scan every machine into one repo tree`

---

### Task 4: 開 space、clone 到相同位置、交給 Claude

**Files:**

- Create: `mods/repo-open/messages.js`
- Modify: `mods/repo-open/rules.js`（`destination`）、`mods/repo-open/flow.js`（`openFolder`、`cloneRepo`）
- Test: `tests/repo-open-messages.test.js`、`tests/repo-open-rules.test.js`、`tests/repo-open-flow.test.js`

**Interfaces:**

- Consumes: Task 3 的 `Entry`、`spaceFor`。
- Produces:
  - `destination(root, owner, name, group, rel?)`：有 `rel` 時 `path` 是根目錄加 `rel`，`needsGroup` 是 `false`，`url` 規則不變。
  - `openAt(io, { machine, path, rel }): void`：已開就 `space.select`，否則 `space.new { folder: path, machine: machine ?? "" }`。
  - `openFolder(io, path)`：改比對 `io.spaces[].cwd`。`io.spaces` 的項目改成 `{ id, machine, cwd }`，`io` 多 `appHome`。
  - `cloneRepo(io, root, repo, group, rel?)`：成功後 `space.new { folder, machine: "", argv: ["claude"], task: registerMessage(…) }`。
  - `askClaude(io, root, text, entry?): void`：`space.new { name: "Ask Claude", folder: root, machine: "", argv: ["claude"], task: askMessage(…) }`。
  - `registerMessage({ slug, path }): string`、`askMessage({ text, root, appHome, platform, user, entry }): string`。

- [ ] **Step 1: 寫失敗測試**

```js
test("destination keeps the other machine's folder and still rebuilds the URL", () => {
  assert.deepEqual(destination("D:\\Projects", "Intelligent-Memory-Limited", "X", null, "IM/SFT-Flash/X"),
    { path: "D:\\Projects\\IM\\SFT-Flash\\X", url: "git@github-im:Intelligent-Memory-Limited/X.git", needsGroup: false });
});

test("openAt opens on the chosen machine", () => {
  const io = fakeIo({ spaces: [{ id: "a", machine: null, cwd: "D:\\Projects\\OSS\\a" }] });
  openAt(io, { machine: null, path: "D:\\Projects\\OSS\\a", rel: "OSS/a" });
  openAt(io, { machine: "home", path: "/home/alan/Projects/OSS/a", rel: "OSS/a" });
  assert.deepEqual(io.runs, [{ name: "space.select", args: { id: "a" } },
    { name: "space.new", args: { folder: "/home/alan/Projects/OSS/a", machine: "home" } }]);
});

test("askClaude starts at the projects root, never in a clone", () => {
  const io = { ...fakeIo(), appHome: "C:/Users/a/.config/herdr-admin" };
  askClaude(io, "D:\\Projects", "https://github.com/sxyazi/yazi");
  const { task, ...args } = io.runs[0].args;
  assert.deepEqual(args, { name: "Ask Claude", folder: "D:\\Projects", machine: "", argv: ["claude"] });
  assert.ok(task.includes("https://github.com/sxyazi/yazi"));
});

test("askMessage carries the words unchanged, on one line, with what Claude can't know", () => {
  const m = askMessage({ text: `做一個 "A & B" 工具\n$(whoami)`, root: "D:\\Projects",
    appHome: "C:/Users/a/.config/herdr-admin", platform: "windows", user: "a" });
  assert.ok(m.includes(`做一個 "A & B" 工具 $(whoami)`));
  assert.ok(!m.includes("\n"));
  for (const s of ["repos-tree.md", "OSS", "SideProjects", "HERDR_APP_HOME", "C:/Users/a/.config/herdr-admin",
    "herdr-app do space.new --folder", "icacls", "hc exec --on"]) assert.ok(m.includes(s), s);
  assert.ok(!askMessage({ text: "", root: "/Users/a/Projects", appHome: "/h", platform: "macos", user: "" }).includes("icacls"));
});
```

  另外改既有的 `cloneRepo` 測試：`space.new` 的參數多了 `argv: ["claude"]` 與 `task`，`task` 含 slug、路徑與 `repos-tree.md`。

- [ ] **Step 2:** `node --test tests/repo-open-*.test.js` → 新測試 FAIL。
- [ ] **Step 3: 實作。** `registerMessage` 的內容：

```text
剛從選單把 <slug> clone 到 <path>。請照全域規範把它登記到 repos-tree.md，其他先不要動。
```

  `askMessage` 的內容（換行以空白取代；方括號是條件）：

```text
使用者從 Herdr 的 + 選單交代：「<text>」。[沒有文字時：使用者從 Herdr 的 + 選單找你，還沒說要做什麼，先問。]
[有 entry 時：這個 repo 在別台的 <rel>，origin 是 <url>，請 clone 到本機的相同位置。]
請判斷是要 clone、開新專案，還是別的事；名稱、放哪個資料夾、要不要建 GitHub repo，不清楚的先問再動手。
專案根目錄是 <root>，別人的 repo 預設放 OSS，新專案預設放 SideProjects。照全域規範做，並更新 repos-tree.md。
[windows：建立或 clone 的資料夾要跑 icacls <資料夾> /setowner <user> /T /C /Q。]
做完先把環境變數 HERDR_APP_HOME 設成 <appHome>，再用 herdr-app do space.new --folder <資料夾> 開 space。
要動別台時用 hc exec --on <機器>；遠端目前只有公開 repo 能用 HTTPS clone，私人 repo 的 SSH 金鑰還不能用，不要反覆嘗試。
```

- [ ] **Step 4:** `node --test tests/*.test.js` → PASS。
- [ ] **Step 5: Commit** `feat(repo-open): open on any machine and hand the rest to Claude`

---

### Task 5: 選單畫面

**Files:**

- Modify: `mods/repo-open/main.js`、`mods/repo-open/mod.json`（`width` 560 → 760）

**Interfaces:**

- Consumes: Task 3、Task 4 全部；`machines()` 與 `hc(["machine", "ls", "--json"])`（略過 `temporary`）。
- Produces: `shared("repo-open")` 改成 `{ machines: { [name 或 ""]: { root, repos, groups } } }`。讀到舊格式時當作沒有快取。

- [ ] **Step 1: 載入。** 先用快取畫出樹；本機與每台已連線的機器各自平行 `scanMachine`，完成一台更新一台。
  失敗時保留快取，錯誤列顯示 `<machine>: <error>`。沒連線的機器不掃，用快取、`up: false`。
- [ ] **Step 2: 清單。** 依資料夾分段，列出名稱與按鈕：各機器（本機寫 `This computer`）、`Clone here` 或 `Ask Claude`。
  `up: false` 的按鈕變淡、不能按。最後一段 `Not cloned yet`，右邊顯示最近 push。按鈕放不下就換行。
- [ ] **Step 3: 點擊。** 機器按鈕 → `openAt`。`Clone here` → 有 `rel` 直接顯示 Clone 確認列；沒有的照現有流程，公司 repo 先選組。
  `Ask Claude` → `askClaude(io, root, "", entry)`。開始動作時設 `this.busy`，`busy` 時忽略所有點擊與 Enter；
  失敗時清掉並顯示錯誤。
- [ ] **Step 4: 底部三列。** `Ask Claude…`（帶搜尋框文字）、`Open a folder…`、`New empty space`（每台一個按鈕，`space.new { machine: name ?? "" }`）。
- [ ] **Step 5: 鍵盤。** 上下移動列；Tab／Shift-Tab 在該列的按鈕間移動；Enter 按下反白的按鈕，
  預設依序是 This computer、`Clone here`、`Ask Claude`、第一台可用的機器。沒有符合的 repo 時反白移到 `Ask Claude…`。
  搜尋框提示文字：`Search, paste a git URL, or describe a new project…`。
- [ ] **Step 6: 檢查。** 測試全過；複製 `mods/repo-open`、`mods/worktree-sweep` 到一般版，兩個都 `herdr-app check`、
  `status` 沒有錯誤。接著在一般版實際操作並截圖：
  - 開 `This computer`、`c3`、`home` 各一個；再按一次會切到已開的 space。
  - 本機已 clone 的 OSS（例如 `lazygit`）出現在清單上。
  - 貼 `https://github.com/jesseduffield/lazygit` → 列出已有的；貼沒有的網址 → 反白 `Ask Claude…`。
  - 連按兩次 `Ask Claude…` → 只開一個 space，Claude 收到完整文字。
  - 網路中斷的情況：請使用者關掉 `c3` 的 Herdr core，確認按鈕變淡、其他台正常。
  - clone、建新專案會留下真的資料夾與登記：**先問使用者要用哪個 repo 與名稱試**，不要自己挑。
- [ ] **Step 7: Commit** `feat(repo-open): pick a repo and a machine from one menu`

---

### Task 6: 文件、Mac 驗證、收尾

**Files:**

- Modify: `README.md`（`repo-open` 一節、mod 表格兩列、「修改內建 mod」的合併說明）、`mods/steward-settings/descriptions.js`

- [ ] **Step 1: README。** 寫新的分組規則、選單、哪些交給 Claude。已知限制：不能拖曳；`alt-1`～`alt-9` 與上一個／下一個 space
  照 Herdr 的順序；`IM/Gitlab` 的 repo 不列；遠端不 clone。合併官方更新時，`ordered`／`grouped`／`row` 要自己對。
- [ ] **Step 2: `descriptions.js`。** `repo-open` 的 `about` 改成 `Open a repo on any machine, clone one, or ask Claude`。
- [ ] **Step 3:** `node --test tests/*.test.js` → PASS；markdownlint 對 README 沒有新的錯誤。
- [ ] **Step 4: Commit** `docs: describe the repo-first sidebar and menu`，push，開 PR 到 `develop`。
  PR 內文列出一般版驗過的項目，並分開列未驗的。
- [ ] **Step 5: Mac。** 把待驗項目與指令（掃描、側邊欄展開與窄欄、`Ask Claude…`）補進已開著的 Mac issue #52；它若已關閉才開新的。
- [ ] **Step 6: 合併前問使用者**（這個 repo 沒有 CI）。合併後從主 checkout 部署到 Admin，跑 `check` 與 `status`，
  再驗 `Clone here` 與 `Ask Claude…` 建立的資料夾擁有者是使用者、新 space 開在 Admin 視窗。
