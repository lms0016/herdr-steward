<!-- markdownlint-disable MD013 -->
# steward-settings Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 一個自己的多頁設定對話框 `steward-settings`，第一頁 Keys 依來源列出 `keys.json`、
可改鍵／新增／刪除／還原，並自動補回缺少的 Herdr 預設鍵。

**Architecture:** `keymap.js` 是純函式（正規化、分類、配對、自動補鍵、編輯、序列化），
不 import `herdr`，用 `node --test` 測。`default-keys.json` 是由 `scripts/dump-default-keys.ps1`
產生的預設快照。`main.js` 是框架（頁籤＋「Herdr settings →」），`pages/keys.js` 是 Keys 頁的 UI，
負責讀寫檔與錄鍵。入口是 `steward-status` 的齒輪與 palette。

**Tech Stack:** Herdr mod（ES module、`gpui-kit`／`gpui-base`）、`node:test`、PowerShell 7。

**Spec:** `docs/superpowers/specs/2026-12-07-steward-settings-design.md`

## Global Constraints

- 只做 Windows；macOS 不適用。
- 不重寫、不 clone 任何內建 mod 或 layout；左下角齒輪與 `ctrl-,` 不動。
- 分類與比對以原始 `keys.json` 檔案內容為準，不用 `keys()`。
- 快照排除 `ctrl-alt-shift-escape` → `app.reset`。
- 快照版本 ≠ `updates().app.version` 時：頁頂提示 `Default list is from <x>, Herdr is <y>: run scripts/dump-default-keys.ps1`，且不自動補鍵。
- 按鍵正規化：小寫、修飾鍵順序 `ctrl-alt-shift-super-<key>`；`/` 與 `?` 是不同的鍵。
- 存檔用 `writeTextFile(path, text, expected)`，`expected` 是讀到的原文；被拒時重讀並提示，不覆蓋。
- 寫回格式 `JSON.stringify(map, null, 2)`，原檔結尾有換行就保留（Admin 的有）。
- 程式碼、註解、UI 文字一律英文。
- `mod.json` 的 overlay 必須 `"kind": "dialog"` 並給 `width`／`height`（只寫 `place: none` 會變側欄、拿不到焦點，已實測）。
- 已綁定的鍵錄不到（Herdr 先執行），錄鍵 UI 一定要有打字輸入框。

## 資料型別（各 Task 共用）

```ts
type Action = string | { command: string; args?: object };
type KeyMap = Record<string /*section*/, Record<string /*key*/, Action>>;
type Entry = { section: string; keys: string; action: Action };          // default-keys.json 的元素
type Row = {
  section: string; key: string; action: Action;
  kind: "default" | "changed" | "moved" | "added";
  original?: { key: string; action: Action };                          // changed / moved 時
};
```

## Review Focus

1. **沒有 `keys.json`**（`readTextFile` 回 `null`）：Herdr 跑的是預設值；頁面全部顯示「default」，**不自動寫檔**。→ Task 1 `classify(null, …)` 與 `autoFill(null, …)` 測試。
2. **`keys.json` 不是合法 JSON**：顯示錯誤、整頁唯讀、不寫任何東西。→ Task 1 `parseKeysFile` 測試。
3. **存檔時檔案已被別人改過**：`writeTextFile` 拒絕 → 重讀、提示「keys.json changed on disk, reloaded」，使用者的編輯不寫入。→ Task 4 實機步驟。
4. **`send:` 的控制字元與物件形式動作**：存檔後 `\u0017` 仍是跳脫形式、物件動作原樣保留。→ Task 1 `serialize` 測試。
5. **`layout:<name>`、`mod:<name>` 區段**：預設沒有這些區段，裡面每條都是「added」，可刪可改，不會被自動補鍵碰到。→ Task 1 `classify` 測試。

---

### Task 1: `keymap.js` 純邏輯

**Files:**

- Create: `mods/steward-settings/keymap.js`
- Test: `tests/steward-settings-keymap.test.js`

**Interfaces:**

- Produces（全部 export，都不修改輸入，回傳新物件）：
  - `normalizeChord(text: string): string | null`：正規化；格式不合法回 `null`。
  - `chordFromEvent(e: { key: string; modifiers?: { control, alt, shift, platform } }): string | null`：只按修飾鍵時回 `null`。
  - `isTerminalKey(chord: string): boolean`：`ctrl-c ctrl-d ctrl-l ctrl-r ctrl-w ctrl-a ctrl-e ctrl-u ctrl-k ctrl-z ctrl-[`。
  - `parseKeysFile(text: string | null): { map: KeyMap | null; error: string | null }`：`null` → `{ map: null, error: null }`。
  - `classify(map: KeyMap | null, defaults: Entry[]): { rows: Row[]; missing: Entry[] }`：`map` 為 `null` 時 rows 全是 default、missing 空。
  - `autoFill(map: KeyMap | null, defaults: Entry[]): { map: KeyMap | null; added: Entry[] }`：`map` 為 `null` 時原樣回傳、`added` 空。
  - `findConflict(map: KeyMap, section: string, key: string, exceptKey?: string): Action | null`
  - `rebind(map, section, oldKey, newKey): KeyMap`（同動作搬到新鍵，**在原位置換掉鍵名**，讓 `keys.json` 的 diff 只有一行；新鍵原有綁定被移除）
  - `addKey(map, section, key, action): KeyMap`、`removeKey(map, section, key): KeyMap`
  - `restore(map, row: Row): KeyMap`：`moved` → 在原位置把 `row.key` 換回 `original.key`；`changed` → 該鍵改回 `original.action`。
  - `serialize(map: KeyMap, trailingNewline: boolean): string`
  - `actionLabel(action: Action): string`：`tab.new` → `tab new`；`send:` → `type "<text>"`；物件 → `command {args}`。

- [ ] **Step 1: 寫失敗的測試**

測試名稱與斷言（`node:test`＋`assert/strict`，import `../mods/steward-settings/keymap.js`）：

```js
const D = [
  { section: "global", keys: "ctrl-shift-t", action: "tab.new" },
  { section: "global", keys: "ctrl-tab", action: "tab.next" },
  { section: "global", keys: "ctrl-pagedown", action: "tab.next" },
  { section: "global", keys: "ctrl-?", action: "app.help" },
  { section: "terminal", keys: "ctrl-shift-f", action: "terminal.search" },
];
const full = { global: { "ctrl-shift-t": "tab.new", "ctrl-tab": "tab.next", "ctrl-pagedown": "tab.next", "ctrl-?": "app.help" },
               terminal: { "ctrl-shift-f": "terminal.search" } };

test("normalizeChord orders modifiers and lowercases", () => {
  assert.equal(normalizeChord("Shift-Ctrl-T"), "ctrl-shift-t");
  assert.equal(normalizeChord("alt-super-ctrl-f12"), "ctrl-alt-super-f12");
  assert.equal(normalizeChord("ctrl-shift-/"), "ctrl-shift-/");
  assert.equal(normalizeChord("ctrl-"), null);
  assert.equal(normalizeChord("ctrl-shift"), null);
  assert.equal(normalizeChord("hyper-x"), null);
});
test("chordFromEvent builds a chord and ignores bare modifiers", () => {
  assert.equal(chordFromEvent({ key: "u", modifiers: { control: true, shift: true } }), "ctrl-shift-u");
  assert.equal(chordFromEvent({ key: "shift", modifiers: { shift: true } }), null);
});
test("isTerminalKey flags keys programs rely on", () => {
  assert.equal(isTerminalKey("ctrl-w"), true);
  assert.equal(isTerminalKey("ctrl-shift-w"), false);
});
test("parseKeysFile reports invalid JSON and treats a missing file as null", () => {
  assert.deepEqual(parseKeysFile(null), { map: null, error: null });
  assert.equal(parseKeysFile("{ nope").map, null);
  assert.ok(parseKeysFile("{ nope").error);
});
test("classify marks default, changed, added", () => {
  const map = structuredClone(full);
  map.global["ctrl-?"] = "app.palette";
  map.global["ctrl-f12"] = "mod.open:pinpoint";
  const { rows, missing } = classify(map, D);
  const kind = (k) => rows.find((r) => r.key === k).kind;
  assert.equal(kind("ctrl-shift-t"), "default");
  assert.equal(kind("ctrl-?"), "changed");
  assert.deepEqual(rows.find((r) => r.key === "ctrl-?").original, { key: "ctrl-?", action: "app.help" });
  assert.equal(kind("ctrl-f12"), "added");
  assert.deepEqual(missing, []);
});
test("classify pairs a moved default with the user's key", () => {
  const map = structuredClone(full);
  delete map.global["ctrl-shift-t"];
  map.global["ctrl-alt-t"] = "tab.new";
  const { rows, missing } = classify(map, D);
  const r = rows.find((r) => r.key === "ctrl-alt-t");
  assert.equal(r.kind, "moved");
  assert.deepEqual(r.original, { key: "ctrl-shift-t", action: "tab.new" });
  assert.deepEqual(missing, []);
});
test("a missing key of a multi-key default action is still missing", () => {
  const map = structuredClone(full);
  delete map.global["ctrl-pagedown"];
  assert.deepEqual(classify(map, D).missing, [D[2]]);
});
test("layout and mod sections are always added", () => {
  const map = { ...structuredClone(full), "mod:files": { "ctrl-w": "files.close" } };
  assert.equal(classify(map, D).rows.find((r) => r.section === "mod:files").kind, "added");
});
test("classify with no keys.json shows every default", () => {
  const { rows, missing } = classify(null, D);
  assert.equal(rows.length, D.length);
  assert.ok(rows.every((r) => r.kind === "default"));
  assert.deepEqual(missing, []);
});
test("autoFill adds missing defaults but not moved ones", () => {
  const map = structuredClone(full);
  delete map.terminal["ctrl-shift-f"];
  delete map.global["ctrl-shift-t"];
  map.global["ctrl-alt-t"] = "tab.new";
  const { map: out, added } = autoFill(map, D);
  assert.equal(out.terminal["ctrl-shift-f"], "terminal.search");
  assert.equal(out.global["ctrl-shift-t"], undefined);
  assert.deepEqual(added, [D[4]]);
  assert.equal(map.terminal["ctrl-shift-f"], undefined); // input untouched
});
test("autoFill leaves a missing keys.json alone", () => {
  assert.deepEqual(autoFill(null, D), { map: null, added: [] });
});
test("rebind then restore round-trips a default", () => {
  const moved = rebind(full, "global", "ctrl-shift-t", "ctrl-alt-t");
  assert.equal(moved.global["ctrl-alt-t"], "tab.new");
  assert.equal(moved.global["ctrl-shift-t"], undefined);
  const row = classify(moved, D).rows.find((r) => r.key === "ctrl-alt-t");
  assert.equal(Object.keys(moved.global)[0], "ctrl-alt-t"); // renamed in place
  const back = restore(moved, row);
  assert.deepEqual(back, full);
  assert.deepEqual(Object.keys(back.global), Object.keys(full.global)); // one-line diffs
});
test("findConflict reports the action already on a key", () => {
  assert.equal(findConflict(full, "global", "ctrl-tab"), "tab.next");
  assert.equal(findConflict(full, "global", "ctrl-tab", "ctrl-tab"), null);
  assert.equal(findConflict(full, "global", "ctrl-alt-t"), null);
});
test("serialize keeps control-character escapes and object actions", () => {
  const map = { terminal: { "ctrl-backspace": "send:\u0017" },
                global: { "ctrl-shift-r": { command: "layout.resize", args: { id: "sidebar", px: 240 } } } };
  const text = serialize(map, true);
  assert.ok(text.includes('"send:\\u0017"'));
  assert.ok(text.endsWith("}\n"));
  assert.deepEqual(JSON.parse(text), map);
});
test("actionLabel reads like the built-in help", () => {
  assert.equal(actionLabel("tab.new"), "tab new");
  assert.equal(actionLabel("space.select:1"), "space select 1");
  assert.equal(actionLabel("send:\u0017"), 'type "\\u0017"');
});
```

- [ ] **Step 2: 跑測試確認失敗**

Run: `node --test tests/steward-settings-keymap.test.js`
Expected: FAIL（模組不存在）

- [ ] **Step 3: 實作 `mods/steward-settings/keymap.js`**

配對規則（spec「分類規則」）：缺少的預設 D（區段 S、動作 A）與 S 裡「預設沒有的鍵」U 且動作也是 A 者配對；
同一動作多個 D／U 時依出現順序一對一，配剩的 U 是 `added`、剩的 D 是 `missing`。
`changed` 的 `original.key` 等於 `row.key`。動作相等用 `JSON.stringify` 比對（物件動作）。

- [ ] **Step 4: 跑測試確認通過**

Run: `node --test tests/*.test.js`
Expected: 全部 PASS（含既有測試）

- [ ] **Step 5: Commit**

```bash
git add mods/steward-settings/keymap.js tests/steward-settings-keymap.test.js
git commit -m "feat(steward-settings): add keymap classification and edits"
```

### Task 2: 預設快照腳本與 `default-keys.json`

**Files:**

- Create: `scripts/dump-default-keys.ps1`
- Create: `mods/steward-settings/default-keys.json`（腳本產生）

**Interfaces:**

- Produces: `default-keys.json` = `{ "herdr": "<version>", "keys": Entry[] }`，依 `keys()` 回傳順序。

- [ ] **Step 1: 寫 `scripts/dump-default-keys.ps1`**

做法（2026-12-07 驗證過）：在 `[IO.Path]::GetTempPath()` 下建一個暫存 home，裡面 `mods/dump/` 放
`mod.json`（`{ "place": "none" }`）與一個 `init()` 就 `throw new Error("KEYS" + JSON.stringify(keys()))` 的 `main.js`；
`$env:HERDR_APP_HOME` 指向暫存 home 後跑 `herdr-app check <dump 資料夾>`，從輸出取 `KEYS` 之後的 JSON。
版本取 `herdr-app --version` 的第二欄。過濾掉 `ctrl-alt-shift-escape`，寫到 `mods/steward-settings/default-keys.json`
（2 格縮排、結尾換行）。結束時還原 `HERDR_APP_HOME`、刪暫存 home。抓不到 `KEYS` 就 `throw`，不寫檔。

- [ ] **Step 2: 跑腳本**

Run: `pwsh -File scripts/dump-default-keys.ps1`
Expected: 產生 `default-keys.json`；`herdr` 為 `0.1.20`；`keys` 共 68 條；不含 `app.reset`；
含 `global ctrl-? app.help` 與 `terminal ctrl-shift-f terminal.search`；不含 `pinpoint`。
用 `node -e` 讀檔印出這幾項確認。

- [ ] **Step 3: Commit**

```bash
git add scripts/dump-default-keys.ps1 mods/steward-settings/default-keys.json
git commit -m "feat(steward-settings): snapshot Herdr default keys"
```

### Task 3: 設定頁框架

**Files:**

- Create: `mods/steward-settings/mod.json`
- Create: `mods/steward-settings/main.js`
- Create: `mods/steward-settings/pages/keys.js`（本 Task 只放佔位頁，Task 4 填）

**Interfaces:**

- Consumes: 無。
- Produces: `main.js` 的頁面清單 `PAGES = [{ id: "keys", title: "Keys", view: KeysPage }]`；
  頁面是 `View`，以 `{ embedded: true }` props 建立。之後加頁只加一列。

- [ ] **Step 1: `mod.json`**

```json
{
  "place": "none",
  "title": "Steward settings",
  "overlay": { "kind": "dialog", "width": 860, "height": 0.8 },
  "palette": [
    { "title": "Steward settings", "command": "mod.open", "args": { "name": "steward-settings" }, "words": "settings keys shortcuts keybinds" }
  ]
}
```

- [ ] **Step 2: `main.js`**

左欄頁籤（目前一頁）、右側目前頁，左欄底部「Herdr settings →」執行 `run("app.settings")` 後
`closeOverlay(props().overlay)`。Esc 關閉。配色用 `theme()`，風格參考內建 `help` mod。

- [ ] **Step 3: 部署與檢查**

Run: `pwsh -File scripts/deploy.ps1`，再 `herdr-app check $HOME/.config/herdr-admin/mods/steward-settings`
Expected: `check passed`

- [ ] **Step 4: 實機看畫面**

先 `export HERDR_APP_HOME="$HOME/.config/herdr-admin"`，`herdr-app do mod.open --name steward-settings`，
`herdr-app shot <scratchpad>/s.png` 看：置中對話框、左欄 Keys 與 Herdr settings；`status` 沒有錯誤。
點「Herdr settings →」由使用者做（或 `herdr-app do app.settings` 確認指令本身可用）。

- [ ] **Step 5: Commit**

```bash
git add mods/steward-settings/mod.json mods/steward-settings/main.js mods/steward-settings/pages/keys.js
git commit -m "feat(steward-settings): add settings dialog frame"
```

### Task 4: Keys 頁

**Files:**

- Modify: `mods/steward-settings/pages/keys.js`
- Create: `mods/steward-settings/descriptions.js`

**Interfaces:**

- Consumes: Task 1 全部 export；Task 2 的 `default-keys.json`（`readTextFile` 讀 mod 資料夾內的檔，
  路徑用 `appHome()` + `\mods\steward-settings\default-keys.json`）。
- Produces: `descriptions.js` 的 `export const DESCRIPTIONS: Record<string, string>`：

```js
"mod.open:pinpoint": "Click the window to show Claude a spot",
"mod.open:issue-start": "Pick a GitHub issue and start a worktree with an agent",
"mod.open:steward-settings": "These settings",
```

- [ ] **Step 1: 載入與自動補鍵**

打開時：讀 `keys.json`（保留原文當 `expected`、記錄結尾換行）與快照 → `parseKeysFile`。
錯誤 → 頁頂紅字顯示錯誤、整頁唯讀。版本不符 → 頁頂提示（文字見 Global Constraints），不補。
否則 `autoFill`；`added` 非空就立即存檔，頁頂提示「Added N missing default keys」並列出。
`checking()` 為真時不讀寫檔。

- [ ] **Step 2: 列表與搜尋**

依區段分組（`global`、`terminal`、`layout:*`、`mod:*`），每列：按鍵、`DESCRIPTIONS[action] ?? actionLabel(action)`、
類別標籤（`default` 灰、`added` accent、`changed`／`moved` 顯示 `changed (was <key or action>)`）。
搜尋欄比對按鍵、動作原文、說明。

- [ ] **Step 3: 編輯**

- 點按鍵 → 錄製狀態：列上顯示輸入框（placeholder `press a key, or type e.g. ctrl-shift-t`）；
  焦點在列上時 `on_key_down` 用 `chordFromEvent`，打字用 `normalizeChord`，不合法顯示「Not a key: …」。
- 有衝突（`findConflict`）→ 顯示 `Replaces <actionLabel>` 與 Replace／Cancel；`isTerminalKey` → 警告 `Programs in the terminal use <key>` 但可存。
- 確認 → `rebind` → 存檔。
- `moved`／`changed` 列有「Restore」→ `restore` → 存檔。`added` 列有「Remove」→ `removeKey` → 存檔。`default` 列沒有刪除。
- 頁底「Add shortcut」：區段（預設 `global`）、按鍵、動作（文字輸入；以 `commands()` 的 `name` 做前綴提示）→ `addKey` → 存檔。
- 物件形式動作的列唯讀。
- 存檔：`writeTextFile(path, serialize(map, trailingNewline), expected)`；成功後更新 `expected`；
  被拒 → 重讀、提示「keys.json changed on disk, reloaded」。

- [ ] **Step 4: 部署、檢查、跑測試**

Run: `pwsh -File scripts/deploy.ps1`、`herdr-app check …/mods/steward-settings`、`node --test tests/*.test.js`
Expected: check passed；測試全過。

- [ ] **Step 5: 實機驗證（Admin 視窗）**

先備份：`cp ~/.config/herdr-admin/keys.json <scratchpad>/keys.before.json`。

1. 開設定頁截圖：`ctrl-f12`、`ctrl-shift-i` 標 added 並顯示說明；`ctrl-?` 是 default；頁頂沒有「Added」提示
   （Admin 目前不缺預設鍵）。
2. 改 `ctrl-shift-i` → 用打字輸入 `ctrl-alt-i`，存檔；`diff` 備份只差那一行；按 `ctrl-alt-i` 由使用者確認開出 issue-start。
3. 改回 `ctrl-shift-i`；`diff` 備份無差異。
4. 把 `tab.new` 改到 `ctrl-alt-t` → 列顯示「changed (was ctrl-shift-t)」與 Restore；重開設定頁，`ctrl-shift-t` 沒被補回；
   按 Restore 後 `diff` 備份無差異。
5. 存檔衝突：開著設定頁時用 shell 在 `keys.json` 末尾加一個空白，再在頁面改一個鍵 → 看到「changed on disk」，檔案只有那個空白的變動；
   還原備份。

- [ ] **Step 6: Commit**

```bash
git add mods/steward-settings/pages/keys.js mods/steward-settings/descriptions.js
git commit -m "feat(steward-settings): add keys page"
```

### Task 5: 入口與文件

**Files:**

- Modify: `mods/steward-status/main.js`（`render`）
- Modify: `README.md`（「內容」表格）

**Interfaces:**

- Consumes: `mod.open` 名稱 `steward-settings`。

- [ ] **Step 1: 狀態列齒輪**

在 `render` 最右側（agent 計數之後）加一個齒輪：`svg("mods/workspace-chrome/settings.svg")`
（2026-12-07 確認存在），`on_click` → `run("mod.open", { name: "steward-settings" })`，
hover 變色，滑鼠指標 pointer。

- [ ] **Step 2: README**

「內容」表加兩列：`mods/steward-settings/`（自己的設定頁；Keys 頁可查、改快捷鍵並自動補回缺少的預設鍵；從狀態列齒輪或 palette 開）、
`scripts/dump-default-keys.ps1`（Herdr 升級後跑一次，更新預設快捷鍵快照並提交）。

- [ ] **Step 3: 部署、檢查、截圖**

Run: deploy、`herdr-app check` `steward-status` 與 `steward-settings`、`node --test tests/*.test.js`、
`npx markdownlint-cli2 README.md`。截圖量齒輪與狀態列文字垂直置中、高度仍 32px。點齒輪由使用者確認開出設定頁。

- [ ] **Step 4: Commit**

```bash
git add mods/steward-status/main.js README.md
git commit -m "feat(steward-status): open steward-settings from a gear"
```
