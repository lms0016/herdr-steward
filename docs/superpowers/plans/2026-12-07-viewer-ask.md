# viewer-ask Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use
> superpowers:subagent-driven-development (recommended) or
> superpowers:executing-plans to implement this plan task-by-task.
> Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 在 `steward-viewer` 選一段文字按「Ask」，把 `<路徑>:<行>` 貼進負責那個資料夾的 agent 輸入框（不按
Enter）；找不到 agent 就只複製。

**Architecture:** 純邏輯（行號換算、位置字串、路徑比對、挑 agent）放在不 import `herdr` 的
`mods/steward-viewer/ask.js`，
用 `node --test` 測。查詢流程 `findAgent(io, …)` 也在 `ask.js`，靠注入的
`io`（`hc`、`exec`、`agents`）測。
`main.js` 只負責選取、按鈕、聚焦、借剪貼簿貼上。

**Tech Stack:** Herdr app mod API（`herdr`、`gpui-kit`、`gpui-base`），Node 內建 test
runner。

**Spec:** `docs/superpowers/specs/2026-12-07-viewer-ask-design.md`

## Global Constraints

- 程式碼、註解一律英文；API 以 `~/.config/herdr-app/AGENTS.md`、`herdr.d.ts`、`gpui-kit.d.ts`
  為準。
- 不參考 kirinchen/herdr-essentials 的原始碼。
- 在 repo 的 `mods/steward-viewer/` 改；macOS 用 `bash scripts/deploy.sh` 部署到
  `~/.config/herdr-app`，
  `herdr-app check ~/.config/herdr-app/mods/steward-viewer`
  必須通過，`herdr-app status` 沒有 steward-viewer 的錯誤。
- 引用只有一行：`<完整路徑>:<起始行>-<結束行>` 加一個空格（單行 `:<行>`），不含原文。
- agent 的資料夾只用 `hc get <address> --json` 的 `foreground.cwd`；**不用 `panes()` 的
  `cwd`**。
- 範圍限在檔案的 git 根目錄（`git rev-parse --show-toplevel`）之內；不在 git 裡 → 找不到。
- 找不到時：引用寫進剪貼簿（不還原），`notify` 標題 `No agent in this folder · quote copied`。
- 不做編輯、快捷鍵、開新 agent；不動 home 的 `keys.json`。
- 真實點擊、選取無法自動化：凡是「選一段、按 Ask」的驗證都請使用者操作並回報。

## Review Focus

1. **路徑大小寫不同**：macOS 檔案系統不分大小寫，這台同時有 `/Users/alan/Projects` 與
   `/Users/alan/projects` 兩種寫法；
   `git rev-parse` 回的、`foreground.cwd`、viewer 的 `file` 可能大小寫不一致。比對要在
   macOS、Windows 都不分大小寫。
   → Task 2 測試 `pickAgent matches across letter case on darwin and win32`。
2. **字首相同但不是上層**：`/r/app` 不是 `/r/app2/x.md` 的上層。→ Task 2 測試
   `pickAgent does not treat a name prefix as a parent`。
3. **選取結尾剛好在換行後**（三擊選整行常見）：不能多算一行。→ Task 2 測試
   `lineSpan ignores a trailing newline`。
4. **`hc get` 對某個 agent 失敗**（剛結束、別台離線）：不能讓整個 Ask 失敗，跳過那個 agent。→ Task 3 測試
   `findAgent skips agents hc cannot describe`。
5. **別台機器的檔案**：只能配給同一台的 agent，`git` 要在那台跑。→ Task 3 測試
   `findAgent on a remote machine only looks at that machine`。

---

### Task 1: 驗證兩個前提（不寫產品程式）

設計「未驗證」的前兩項在這裡驗；第三項（`pane.focus` 後立刻 `terminal.paste`）在 Task 4 Step 5
實機驗。任何一項不成立：**停下來回報，不往下做。**

**Files:** 無（只寫驗證結果到回報）

- [ ] **Step 1: session 中途進 worktree 後的 `foreground.cwd`**

在本 repo 建一個暫時 worktree，讓一個 Claude session 用使用者平常的方式（superpowers
`using-git-worktrees`：
`EnterWorktree`，沒有就 `git worktree add` + 之後 Bash 都 `cd` 進去）切進去，然後：

Run: `hc ls --json` 找出該 session 的位址 `tN`，再 `hc get tN --json`
Expected: `foreground.cwd` 是 worktree 路徑。若仍是主 repo → 停，回報並附 `hc get` 輸出。
驗完 `git worktree remove` 掉暫時 worktree（分支保留）。

- [ ] **Step 2: 排版 Markdown 的 `.selectable(true)` 是否還會蓋色塊**

暫時在 `main.js` 的 `TextView.markdown("viewer-markdown", …)` 加
`.selectable(true)`，部署，用 viewer 開一份 spec，
請使用者選一段、截圖回報（或 `herdr-app shot`）。
Expected: 選取高亮正常、沒有蓋住文字的方塊。有 → 停，回報。不 commit 這個暫時改動（Task 4 會正式加）。

- [ ] **Step 3: 記錄結果**

把兩項結果寫進回報（驗過／未驗分開）。

---

### Task 2: 純邏輯 `ask.js`

**Files:**

- Create: `mods/steward-viewer/ask.js`
- Test: `tests/steward-viewer-ask.test.js`

**Interfaces:**

- Produces:
  - `lineSpan(text, start, end) -> { from, to }`（全為 number）：
    UTF-16 offset → 1 起算行號；`end` 前一個字元是 `\n` 且 `end > start` 時不算進下一行。
  - `locationOf(file, text, start, end) -> string`：
    `"<file>:<from>-<to> "`，`from === to` 時 `"<file>:<from> "`（結尾一個空格）。
  - `samePath(a, b, platform) -> boolean`、
    `isInside(child, parent, platform) -> boolean`：
    分隔符號統一為 `/`、去結尾斜線；`platform` 為 `"darwin"`／`"win32"` 時不分大小寫；`isInside` 含相等。
  - `pickAgent(file, root, candidates, platform) -> string | null`，
    `candidates: { address, cwd, focused, seq }[]`：
    留 `cwd` 在 `root` 內且為 `file` 上層的，取最深（normalized 長度最大）；同深度先 `focused` 再 `seq`
    最大；回 `address`。

- [ ] **Step 1: Write the failing tests**

```js
test("lineSpan counts lines from 1 and ignores a trailing newline", () => {
  const t = "a\nbb\nccc\n";
  assert.deepEqual(lineSpan(t, 0, 1), { from: 1, to: 1 });
  assert.deepEqual(lineSpan(t, 2, 7), { from: 2, to: 3 });
  // "bb\n", as a triple-click selects it
  assert.deepEqual(lineSpan(t, 2, 5), { from: 2, to: 2 });
});
test("locationOf writes one line with a trailing space", () => {
  assert.equal(locationOf("/r/a.md", "a\nb\nc", 0, 3), "/r/a.md:1-2 ");
  assert.equal(locationOf("/r/a.md", "a\nb", 2, 3), "/r/a.md:2 ");
});
const one = (address, cwd, focused = false) =>
  [{ address, cwd, focused, seq: 1 }];
test("pickAgent does not treat a name prefix as a parent", () => {
  const c = one("t1", "/r/app");
  assert.equal(pickAgent("/r/app2/x.md", "/r/app2", c, "linux"), null);
});
test("pickAgent prefers the deepest folder, then focus, then seq", () => {
  const c = [
    { address: "t1", cwd: "/r", focused: true, seq: 9 },
    { address: "t2", cwd: "/r/.worktrees/x", focused: false, seq: 1 },
    { address: "t3", cwd: "/r/.worktrees/x", focused: false, seq: 5 },
  ];
  const f = "/r/.worktrees/x/docs/p.md", root = "/r/.worktrees/x";
  assert.equal(pickAgent(f, root, c, "linux"), "t3");
  c[1].focused = true;
  assert.equal(pickAgent(f, root, c, "linux"), "t2");
});
test("pickAgent ignores agents outside the git root, e.g. in home", () => {
  const c = one("t1", "/home/u", true);
  assert.equal(pickAgent("/home/u/r/a.md", "/home/u/r", c, "linux"), null);
});
test("pickAgent matches across letter case on darwin and win32", () => {
  const mac = one("t1", "/Users/a/projects/r");
  assert.equal(
    pickAgent("/Users/a/Projects/r/a.md", "/Users/a/Projects/r", mac, "darwin"),
    "t1");
  const win = one("t2", "C:\\r\\");
  assert.equal(pickAgent("C:\\R\\a.md", "c:/r", win, "win32"), "t2");
  assert.equal(pickAgent("/R/a.md", "/R", one("t3", "/r"), "linux"), null);
});
```

- [ ] **Step 2: Run to verify they fail**

Run: `node --test tests/steward-viewer-ask.test.js`
Expected: FAIL（`ask.js` 不存在）

- [ ] **Step 3: Implement the five functions in
      `mods/steward-viewer/ask.js`**（檔頭註解標明 pure、不 import `herdr`）

- [ ] **Step 4: Run to verify they pass**

Run: `node --test tests/*.test.js`
Expected: 全部 PASS

- [ ] **Step 5: Commit**

```bash
git add mods/steward-viewer/ask.js tests/steward-viewer-ask.test.js
git commit -m "feat(steward-viewer): locate a selection and pick its agent"
```

---

### Task 3: 查詢流程 `findAgent`

**Files:**

- Modify: `mods/steward-viewer/ask.js`
- Test: `tests/steward-viewer-ask.test.js`

**Interfaces:**

- Consumes: `pickAgent`（Task 2）
- Produces:
  `findAgent(io, file, on, platform) -> Promise<{ address, space, tab } | null>`
  - `io.agents()` 回 `AgentInfo[]`；`io.hc(args)` 與
    `io.exec(cmd, args, { cwd, on })`
    都回 `Promise<{ code, stdout }>`。
  - 步驟：`exec("git", ["rev-parse", "--show-toplevel"], { cwd, on })`，
    `cwd` 是 file 的資料夾；非 0 或 reject → `null`。
    候選 = `agents()` 中位址屬於同一台的（`on` 為 null：位址沒有 `/`；否則以 `<on>/` 開頭）。
    每個候選 `hc(["get", address, "--json"])`，取 `foreground.cwd`，失敗或沒有就跳過。
    `pickAgent` 選出位址後回傳該 agent 的 `{ address, space, tab }`。

- [ ] **Step 1: Write the failing tests**（fake `io`，記錄呼叫）

```js
test("findAgent returns the agent working in the file's worktree", async () => {
  // git root /r/.wt/x; t1 cwd /r, t2 cwd /r/.wt/x -> t2 with its space and tab
});
test("findAgent returns null when the file is not in git", async () => {
  // exec code 128 -> null; hc never called
});
test("findAgent skips agents hc cannot describe", async () => {
  // t1: hc rejects; t2: code 0 with a matching cwd -> t2
});
test("findAgent on a remote machine only looks at that machine", async () => {
  // on = "vps": exec gets { on: "vps" }; agents "t1" (local, cwd matches)
  // and "vps/t4" -> "vps/t4"; hc called only with "vps/t4"
});
```

每個測試的斷言寫成具體值：回傳物件 `deepEqual`、`hc` 呼叫清單 `deepEqual`。

- [ ] **Step 2: Run to verify they fail** —
      `node --test tests/steward-viewer-ask.test.js`，Expected: FAIL（`findAgent`
      未定義）

- [ ] **Step 3: Implement `findAgent`**；資料夾取 `file` 去掉最後一段（`/` 或 `\`）。

- [ ] **Step 4: Run** `node --test tests/*.test.js`，Expected: 全部 PASS

- [ ] **Step 5: Commit**

```bash
git add mods/steward-viewer/ask.js tests/steward-viewer-ask.test.js
git commit -m "feat(steward-viewer): find the agent working where a file lives"
```

---

### Task 4: viewer 的選取、Ask 按鈕與送出

**Files:**

- Modify: `mods/steward-viewer/main.js`
- Modify: `README.md`（`steward-viewer` 那一列與說明加上 Ask）

**Interfaces:**

- Consumes: `locationOf`、`findAgent`（Task 2、3）；`herdr` 的
  `agents`、`hc`、`exec`、`run`、`notify`、`window`。

- [ ] **Step 1: Markdown 選取**

`TextView.markdown(...)` 加
`.selectable(true).on_selection_change((s, cx) => …)`：存
`{ start, end, position }`
（`s.range` 沒有 → 清掉，不顯示 Ask）；選取清掉時也清掉。有選取時在 `position` 附近畫一顆「Ask」（viewer 內絕對定位或
popup，自選）。
更新檔頭與那行 `Not .selectable()` 註解，寫明 Task 1 已驗證。

- [ ] **Step 2: Editor 的 Ask**

標題列（Source 按鈕旁）加「Ask」，在顯示 Editor 時出現；按下讀
`this.state.selected_range()`，`start === end` 時不動作。

- [ ] **Step 3: `ask(start, end, cx)`**

1. `loc = locationOf(this.file, this.text, start, end)`
2. `target = await findAgent(io, this.file, this.on, window()?.platform)`，
   `io = { agents, hc, exec }`
3. 沒有 → `cx.write_to_clipboard(loc)`，
   `notify({ title: "No agent in this folder · quote copied", level: "info" })`
4. 有 → 存 `prev = cx.read_from_clipboard()`；寫入
   `loc`；`run("space.select", { id: target.space })`、
   `run("tab.select", { id: target.tab })`、
   `run("pane.focus", { terminal: target.address })`、`run("terminal.paste")`；
   約 1 秒後若 `prev !== undefined` 寫回 `prev`。
5. 清掉選取狀態。

- [ ] **Step 4: 測試與部署**

Run: `node --test tests/*.test.js` → 全部 PASS
Run: `bash scripts/deploy.sh` 然後
`herdr-app check ~/.config/herdr-app/mods/steward-viewer` →
通過；`herdr-app status` → 沒有 steward-viewer 錯誤。

- [ ] **Step 5: 請使用者實機驗證**（給可直接照做的步驟，各自回報看到什麼）

1. 在有 agent 的 repo，用 Files 右鍵 Open in center 開一份 `.md`，選兩三行按 Ask → 跳到該
   agent，輸入框出現 `<路徑>:<a>-<b>`（後面帶一個空格），沒按 Enter；剪貼簿恢復成原本的內容。
2. 按 Source，在 Editor 選幾行，按標題列 Ask → 同上。
3. 開一個 worktree 裡的檔案（有 session 在那個 worktree）→ 送到 worktree 的 session，不是主 repo 的。
4. 開一個沒有 agent 的 repo 的檔案 → 出現 `No agent in this folder · quote copied`，貼上得到位置。

- [ ] **Step 6: Commit**

```bash
git add mods/steward-viewer/main.js README.md
git commit -m "feat(steward-viewer): ask the agent about a selected passage"
```
