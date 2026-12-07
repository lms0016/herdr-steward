# pinpoint dialogs Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 其他 overlay 開著時，pinpoint 以 `dialog` 模式重開，疊在最上層，讓點擊能指到對話框。

**Architecture:** 判斷「要不要改對話框模式」是純函式，放 `format.js` 用 Node 測；`main.js` 的 `init` 在不是上層那份時讀一次 `status`，需要就 `openOverlay` 上層規格並關掉自己。

**Tech Stack:** Herdr app 0.1.20 mod API，Node 24 test runner。

**Spec:** `docs/superpowers/specs/2026-12-07-pinpoint-dialogs-design.md`

## Global Constraints

- 程式碼、註解英文；API 以 `~/.config/herdr-admin/herdr.d.ts`、`AGENTS.md` 為準。
- 上層規格固定為 `{ mod: "pinpoint", kind: "dialog", modal: true, frame: "none", width: 0.9999, height: 0.9999, props: { onTop: true } }`。
- 觸發條件：`status.overlays` 去掉 `pinpoint`、`toast` 後非空。不分辨 overlay 類型。
- `status` 失敗時照 `window` 模式繼續，不報錯。
- 只做 Windows；部署 `pwsh -File scripts/deploy.ps1`，`herdr-app check` 必須通過。

## Review Focus

1. **重開迴圈**：上層那份不能再判斷一次而無限重開 → Task 2 以 `props().onTop` 跳過檢查，使用者驗只出現一層。
2. **只有 toast 開著**（剛跳過通知）：不該變暗 → Task 1 測試 `toast only → false`。
3. **`checking()` 期間**：不能跑 `exec`／`openOverlay` → Task 2 放在既有 `checking()` 之後。
4. **重開前使用者已點擊**：`status` 回來前點下去，原本那份已開始處理又被關掉 → Task 2 在 `busy` 時不重開。

---

### Task 1: `needsDialog`

**Files:**

- Modify: `mods/pinpoint/format.js`
- Test: `tests/pinpoint-format.test.js`

**Interfaces:**

- Produces: `needsDialog(overlays: string[]) -> boolean`，`overlays` 是 `parseStatus` 回傳的（已去掉 `pinpoint`）。

- [ ] **Step 1: 寫失敗的測試**

```js
test("needsDialog is false with nothing else open", () => {
  assert.equal(needsDialog([]), false);
});
test("needsDialog ignores toasts", () => {
  assert.equal(needsDialog(["toast", "toast"]), false);
});
test("needsDialog is true when a dialog is open", () => {
  assert.equal(needsDialog(["frame-settings"]), true);
});
```

- [ ] **Step 2:** `node --test tests/*.test.js` → 3 個新測試 FAIL（`needsDialog` 不是函式）
- [ ] **Step 3:** 在 `format.js` 實作並 export
- [ ] **Step 4:** `node --test tests/*.test.js` → 全 PASS
- [ ] **Step 5: Commit**：`feat(pinpoint): decide when to stack above dialogs`

### Task 2: 以對話框模式重開＋README

**Files:**

- Modify: `mods/pinpoint/main.js`
- Modify: `README.md`（「已知限制」第一條改寫：對話框開著時用快捷鍵開，可以指到；截圖會偏暗）

**Interfaces:**

- Consumes: Task 1 `needsDialog`；既有 `runSafe`、`parseStatus`。

- [ ] **Step 1:** `init` 在 `checking()` 之後：若 `!props()?.onTop`，`cx.spawn` 跑 `runSafe(exec, "herdr-app", ["status"])` → `parseStatus` → `needsDialog`；為 true 且 `!this.busy` 時 `openOverlay(上層規格)`、`closeOverlay(props().overlay)`。
- [ ] **Step 2: 部署並檢查**

  Run: `pwsh -File scripts/deploy.ps1; herdr-app check $HOME/.config/herdr-admin/mods/pinpoint; node --test tests/*.test.js`
  Expected: 全部通過，`status` 的 `errors` 為空。

- [ ] **Step 3: 使用者驗（停下來等回報）**：在 Admin 視窗
  1. 沒開對話框時按 `Ctrl+F12`：畫面**不變暗**，點一下照常複製；
  2. 開 Settings 後按 `Ctrl+F12`：畫面變暗，點 Settings 左邊某一項 → 跳「Location copied」、Settings 沒被關掉也沒切頁；
  3. 貼上定位文字：`overlays=frame-settings`，截圖有紅圈。我判讀點在 Settings 的哪一項，請使用者確認。
- [ ] **Step 4:** README 改寫已知限制；markdownlint 不新增錯誤。
- [ ] **Step 5: Commit**：`feat(pinpoint): point at open dialogs`，推送、開 PR 到 `develop`（合併請使用者用 `GH_TOKEN=$(gh auth token -u lms0016) gh pr merge <N> --merge`）。
