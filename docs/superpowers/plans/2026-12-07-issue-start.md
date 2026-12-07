# issue-start Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 按快捷鍵列出聚焦 Space 所屬 repo 的 open issue，選一個就建好 worktree、開 Space、啟動 `claude` 並送出第一句話。

**Architecture:** 三層。`naming.js` 是純函式（分支名、資料夾名、帳號對應、`pwsh` 參數組裝、porcelain 解析），
`flow.js` 是流程（找 repo、列 issue、開始處理），所有副作用經由注入的 `io` 物件（`exec`／`run`／`readTextFile`／`home`），
兩者都不 import `herdr`，用 `node --test` 測。`main.js` 只有 UI：overlay 對話框、過濾、鍵盤，呼叫 `flow.js`。

**Tech Stack:** Herdr mod（ES module、`gpui-kit`／`gpui-base`）、Node 內建 `node:test`、`gh`、`git`、`pwsh`。

**Spec:** `docs/superpowers/specs/2026-12-07-issue-start-design.md`

## Global Constraints

- 只做 Windows、本機 Space；聚焦 Space 的 `machine` 不是 null／`""` 時顯示錯誤。
- 帳號對應：owner `Intelligent-Memory-Limited` 或 host 別名 `github-im` → `IM-AlanLin`；owner `lms0016` → `lms0016`；其他 → 錯誤「這個 repo 不是 GitHub，或帳號對應不到」。
- `gh` 一律經 `pwsh -NoProfile -Command`，在 shell 內 `$env:GH_TOKEN = gh auth token -u <帳號>`；不得用 `gh auth switch`，token 不得出現在任何命令列。
- 分支名 `<type>/<N>-<slug>`；label 對應依序 `bug`→`fix`、`enhancement`→`feat`、`documentation`→`docs`，其他→`chore`；slug 空時 `<type>/issue-N`。
- 第一句話（逐字）：`分析 issue #N：先讀 issue 內容和相關程式碼，提出做法，先不要動手改。`
- 新分支：`git fetch origin` 後從 `origin/develop`，沒有就 `origin/HEAD`；fetch 失敗不建立。git 一律在主 checkout 執行。
- worktree 路徑：`<worktrees.directory>/<repo 資料夾名>/<folderName(branch)>`，`worktrees.directory` 讀 `<appHome>/settings.json`，預設 `~/.herdr/worktrees`。
- 程式碼、註解一律英文。不 clone、不改任何內建 mod 或 layout。
- 快捷鍵 `ctrl-shift-i` → `mod.open:issue-start`，寫在 Admin home 的 `keys.json`（不進 repo）。

## Review Focus

1. **中文 issue 標題**：清單要正確顯示中文（經 `pwsh` 轉一手的編碼），分支退回 `<type>/issue-N`。→ Task 1 slug 測試；Task 4 實機用含中文標題的測試 issue 看。
2. **聚焦的 Space 本身就是 worktree**：要用主 checkout 當 repo，新 worktree 不能建在 worktree 底下。→ Task 2 `findRepo` 測試。
3. **`gh` 未登入該帳號／沒裝**：`exec` reject 或 exit ≠ 0 都要變成對話框裡的錯誤文字，不能卡在 loading。→ Task 2 `listIssues` 測試。
4. **同一 issue 有兩個符合的分支**：不自動選，列出路徑。→ Task 2 `startIssue` 測試。
5. **標題含 `'`、`$`、`;` 等字元**：只出現在 `gh` 的輸出，不進命令列；但 `pwshArgs` 的跳脫要對任何參數成立。→ Task 1 `pwshArgs` 測試。

---

### Task 1: 純函式 `naming.js`

**Files:**
- Create: `mods/issue-start/naming.js`
- Test: `tests/issue-start-naming.test.js`

**Interfaces:**
- Produces:
  - `branchName(issue: {number: number, title: string, labels: {name: string}[]}) -> string`
  - `folderName(branch: string) -> string` — 與內建 `worktree` 同規則：NFC，`/[^\p{L}\p{M}\p{N}._-]+/gu` 換 `-`，去頭尾 `-`；結果空時回 `branch-<FNV-1a 32-bit hex>`（我們產的分支名不會空，此分支只求不崩）。
  - `issueOfBranch(branch: string) -> number | null` — 符合 `^[^/]+/(\d+)-`、`^[^/]+/issue-(\d+)$`、`^issue-(\d+)$` 回編號。
  - `parseRemote(remoteUrl: string) -> {account: "IM-AlanLin" | "lms0016", slug: string} | null` — `slug` 為 `<owner>/<repo>`（去 `.git`）。支援 `https://github.com/<owner>/<repo>`、`git@github.com:<owner>/<repo>`、`git@github-im:<owner>/<repo>`、`ssh://git@github.com/<owner>/<repo>`；host 不是 `github.com`／`github-im` 或 owner 對應不到帳號 → null。
    `gh` 一律帶 `--repo <slug>`：`gh` 靠 cwd 推 repo 時未必認得 SSH host 別名 `github-im`（未驗），明確指定最穩。
  - `pwshArgs(account: string, ghArgs: string[]) -> string[]` — 回 `["-NoProfile", "-Command", <script>]`；script 為 `$env:GH_TOKEN = gh auth token -u '<account>'; & gh <每個參數以單引號包、內部 ' 變 ''>; exit $LASTEXITCODE`。
  - `firstMessage(n: number) -> string`
  - `parseWorktrees(porcelain: string) -> {path: string, branch: string | null}[]` — `branch` 去掉 `refs/heads/`；detached 為 null；path 的 `\` 轉 `/`。

- [ ] **Step 1: 寫失敗測試**

```js
test("branchName maps labels in priority order", () => {
  assert.equal(branchName({ number: 2, title: "Verify scripts/deploy.sh on a real Mac", labels: [{ name: "documentation" }, { name: "blocked" }] }),
    "docs/2-verify-scripts-deploy-sh-on-a-real-mac");
  assert.equal(branchName({ number: 7, title: "X", labels: [{ name: "enhancement" }, { name: "bug" }] }), "fix/7-x");
  assert.equal(branchName({ number: 8, title: "Add thing", labels: [] }), "chore/8-add-thing");
});
test("branchName falls back when the title has no ascii", () => {
  assert.equal(branchName({ number: 3, title: "修正中文標題", labels: [{ name: "bug" }] }), "fix/issue-3");
});
test("folderName matches the shipped worktree mod", () => {
  assert.equal(folderName("docs/2-verify-deploy"), "docs-2-verify-deploy");
  assert.equal(folderName("fix/issue-3"), "fix-issue-3");
});
test("issueOfBranch recognises all three shapes", () => {
  assert.equal(issueOfBranch("feat/12-add-x"), 12);
  assert.equal(issueOfBranch("fix/issue-12"), 12);
  assert.equal(issueOfBranch("issue-12"), 12);
  assert.equal(issueOfBranch("feat/add-12"), null);
  assert.equal(issueOfBranch("develop"), null);
});
test("parseRemote maps owners and the github-im alias", () => {
  assert.deepEqual(parseRemote("git@github.com:lms0016/herdr-steward.git"), { account: "lms0016", slug: "lms0016/herdr-steward" });
  assert.deepEqual(parseRemote("https://github.com/Intelligent-Memory-Limited/x.git"), { account: "IM-AlanLin", slug: "Intelligent-Memory-Limited/x" });
  assert.deepEqual(parseRemote("git@github-im:Intelligent-Memory-Limited/x.git"), { account: "IM-AlanLin", slug: "Intelligent-Memory-Limited/x" });
  assert.deepEqual(parseRemote("ssh://git@github.com/lms0016/x"), { account: "lms0016", slug: "lms0016/x" });
  assert.equal(parseRemote("http://192.168.4.10/group/x.git"), null);
  assert.equal(parseRemote("git@github.com:someone-else/x.git"), null);
});
test("pwshArgs fetches the token inside the shell and quotes every argument", () => {
  const [a, b, script] = pwshArgs("lms0016", ["issue", "list", "--search", "it's $x; rm"]);
  assert.deepEqual([a, b], ["-NoProfile", "-Command"]);
  assert.equal(script, "$env:GH_TOKEN = gh auth token -u 'lms0016'; & gh 'issue' 'list' '--search' 'it''s $x; rm'; exit $LASTEXITCODE");
});
test("firstMessage is the fixed sentence", () => {
  assert.equal(firstMessage(5), "分析 issue #5：先讀 issue 內容和相關程式碼，提出做法，先不要動手改。");
});
test("parseWorktrees reads porcelain blocks", () => {
  const out = "worktree D:/r\nHEAD 1\nbranch refs/heads/develop\n\nworktree C:\\w\\r\\fix-issue-3\nHEAD 2\nbranch refs/heads/fix/issue-3\n\nworktree C:/w/d\nHEAD 3\ndetached\n";
  assert.deepEqual(parseWorktrees(out), [
    { path: "D:/r", branch: "develop" },
    { path: "C:/w/r/fix-issue-3", branch: "fix/issue-3" },
    { path: "C:/w/d", branch: null },
  ]);
});
```

- [ ] **Step 2:** `node --test tests/*.test.js` → 新測試 FAIL（模組不存在）。
- [ ] **Step 3:** 在 `mods/issue-start/naming.js` 實作上列函式；檔頭註明不 import `herdr`，可直接給 Node 載入。
- [ ] **Step 4:** `node --test tests/*.test.js` → 全 PASS（含 pinpoint 既有測試）。
- [ ] **Step 5:** Commit `feat(issue-start): add naming helpers`。

### Task 2: 流程 `flow.js`

**Files:**
- Create: `mods/issue-start/flow.js`
- Test: `tests/issue-start-flow.test.js`

**Interfaces:**
- Consumes: Task 1 全部函式。
- Produces（`io` = `{ exec(cmd, args, {cwd, timeout?}) -> Promise<{code, stdout, stderr}>, run(name, args) -> void, readTextFile(path) -> Promise<string|null>, home: string, appHome: string, spaces: {id, folder, machine}[] }`；`exec` 可能 reject）：
  - `findRepo(io, space: {folder: string|null, machine: string|null}, cwd: string|null) -> Promise<{ok: true, main: string, name: string, account: string, slug: string} | {ok: false, error: string}>`
    - `machine` 非空 → 錯誤；cwd 優先、否則 `space.folder`。
    - `git rev-parse --path-format=absolute --git-common-dir` 取 common dir，`main` = 它的上一層（`/` 正規化），`name` = `main` 最後一段。
    - `git remote get-url origin` → `parseRemote`；null 回 spec 的錯誤文字。
  - `listIssues(io, repo) -> Promise<{ok: true, issues: {number, title, labels}[]} | {ok: false, error: string}>` — `exec("pwsh", pwshArgs(repo.account, ["issue","list","--repo",repo.slug,"--state","open","--limit","100","--json","number,title,labels"]), {cwd: repo.main})`。
  - `startIssue(io, repo, issue) -> Promise<{ok: true} | {ok: false, error: string}>`，依序：
    1. `git worktree list --porcelain` → 找 `issueOfBranch(branch) === issue.number` 的。>1 → 錯誤，訊息含每個 path；=1 → 有 `io.spaces` 的 `folder`（`/` 正規化、不分大小寫）等於該 path → `run("space.select", {id})`；否則 `run("space.new", {folder: path, argv: ["claude"]})`。結束。
    2. `git for-each-ref --format=%(refname:short) refs/heads` → 同規則找本機分支。>1 → 錯誤；=1 → `worktree add <path> <該分支>`。
    3. 都沒有 → `git fetch origin`（timeout 120000），失敗回錯誤；`git rev-parse --verify --quiet origin/develop` 成功用它，否則 `origin/HEAD`；`git worktree add -b <branchName> <path> <base>`（timeout 600000）。
    4. 2、3 成功後 `run("space.new", {folder: path, argv: ["claude"], task: firstMessage(n)})`。第 2 步也送第一句話：分支在但沒有 worktree，視為新開工作。
    - path = `<root>/<repo.name>/<folderName(branch)>`；root 讀 `<appHome>/settings.json` 的 `worktrees.directory`（`~` 展開為 `io.home`、`\`→`/`、去尾 `/`、非絕對路徑回錯誤）。
  - 所有 git 呼叫 `cwd: repo.main`；任一 `exec` reject 或 code ≠ 0 → `{ok:false, error: stderr 或 message}`，且之後的 `run` 不得呼叫。

- [ ] **Step 1: 寫失敗測試**，用一個依 `cmd + args.join(" ")` 子字串回應的 fake `exec`（記錄呼叫順序）與記錄 `run` 呼叫的 fake：
  - `findRepo uses the main checkout when the space is a linked worktree`：common dir `D:/r/.git` → `main === "D:/r"`、`name === "r"`。
  - `findRepo rejects remote machines`：`machine: "mac"` → `ok:false`，且 `exec` 未被呼叫。
  - `findRepo rejects unknown remotes`：origin 為 GitLab 網址 → error 等於 `這個 repo 不是 GitHub，或帳號對應不到`。
  - `listIssues turns a rejection into an error` 與 `listIssues reports gh stderr on non-zero exit`。
  - `startIssue selects the existing space for a known worktree`：porcelain 有 `issue-5`、`io.spaces` 有同 folder → `run` 只呼叫一次 `space.select`，沒有 `fetch`。
  - `startIssue opens claude without a task for a worktree with no space`。
  - `startIssue refuses two matching worktrees`：error 包含兩個 path，`run` 未呼叫。
  - `startIssue reuses a local branch`：for-each-ref 有 `feat/5-old-title` → `worktree add <path> feat/5-old-title`，無 `-b`、無 fetch；`space.new` 帶 `task`。
  - `startIssue branches from origin/develop after fetch`：呼叫順序含 `fetch origin` 在 `worktree add -b docs/5-... ... origin/develop` 之前；`space.new` 的 `task === firstMessage(5)`、`argv` 為 `["claude"]`。
  - `startIssue falls back to origin/HEAD`：`rev-parse --verify --quiet origin/develop` code 1 → base `origin/HEAD`。
  - `startIssue stops when fetch fails`：無 `worktree add`、無 `run`。
  - `startIssue reads worktrees.directory`：settings 為 `{"worktrees":{"directory":"~/wt"}}`、`home` `C:\\Users\\a` → path 以 `C:/Users/a/wt/r/` 開頭；settings 為 null → `C:/Users/a/.herdr/worktrees/r/`。
- [ ] **Step 2:** `node --test tests/*.test.js` → 新測試 FAIL。
- [ ] **Step 3:** 實作 `flow.js`（不 import `herdr`）。
- [ ] **Step 4:** `node --test tests/*.test.js` → 全 PASS。
- [ ] **Step 5:** Commit `feat(issue-start): add repo, issue list and start flow`。

### Task 3: UI `main.js` 與 `mod.json`

**Files:**
- Create: `mods/issue-start/main.js`、`mods/issue-start/mod.json`

**Interfaces:**
- Consumes: Task 2 的 `findRepo`、`listIssues`、`startIssue`；`io` 由 `herdr` 的 `exec`、`run`、`readTextFile`、`home()`、`appHome()`、`spaces()` 組成；聚焦 Space 由 `focused()` 的 `space` 找 `spaces()`，cwd 用 `focused().cwd`。

- [ ] **Step 1:** `mod.json`：`{ "place": "none", "title": "Issues", "overlay": { "kind": "popup", "at": "top", "offset": 40, "width": 640, "height": 0.8 }, "palette": [{ "title": "Start an issue", "command": "mod.open", "args": { "name": "issue-start" }, "words": "issue worktree github" }] }`。
- [ ] **Step 2:** `main.js`：狀態 `loading → list | error → starting → (關閉 | error)`。
  - `init` 裡 `checking()` 為真時不跑 `exec`（避免 `herdr-app check` 去打 GitHub）。
  - 標題列顯示 repo 名與帳號；輸入框過濾 `#N 標題 label`（不分大小寫）；↑/↓ 移動、Enter 開始、Esc `closeOverlay(props().overlay)`；點列也開始。
  - 開始時鎖住輸入（`busy`），成功 `closeOverlay`；失敗顯示 error 並解鎖。錯誤文字可選取複製。
  - 清單空：顯示「沒有 open issue」。
  - 外觀參考內建 `picker`／`worktree`，程式自己寫。
- [ ] **Step 3:** 驗證：`pwsh -File scripts/deploy.ps1; herdr-app check $HOME/.config/herdr-admin/mods/issue-start` → 通過；`herdr-app status` 的 errors 為空。
- [ ] **Step 4:** Commit `feat(issue-start): add issue picker dialog`。

### Task 4: 快捷鍵、文件、實機驗證

**Files:**
- Modify: `README.md`（mod 清單加 issue-start 一段：用途、快捷鍵要自己加、需要 `gh` 登入兩個帳號）
- Home（不進 repo）：`~/.config/herdr-admin/keys.json` 的 `global` 加 `"ctrl-shift-i": "mod.open:issue-start"`

- [ ] **Step 1:** 加快捷鍵；`herdr-app status` 無 `keys.error`。
- [ ] **Step 2:** 在本 repo 開一個測試 issue（標題含中文，label `enhancement`），`herdr-app do mod.open --name issue-start`，`herdr-app shot` 截圖確認清單中文正確。實際選取由使用者做（overlay 無法用 `do` 送按鍵），確認：
  - 新 Space 出現在 herdr-steward 底下，`claude` 收到第一句話；分支 `feat/issue-<N>`、從 `origin/develop` 切出（`git -C <path> merge-base --is-ancestor origin/develop HEAD`）。
  - 再選一次同一 issue → 切到該 Space，沒有新 worktree（`git worktree list` 數量不變）。
- [ ] **Step 3:** 收尾：測試 issue 關閉（`wontfix`、留一行「issue-start 驗證用」），worktree 照使用者意思處理（先列給他看）。
- [ ] **Step 4:** Commit `docs(issue-start): document usage and shortcut`。
