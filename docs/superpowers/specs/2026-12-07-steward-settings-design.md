# steward-settings：自己的設定頁（第一頁：快捷鍵）

日期：2026-12-07　狀態：設計待核准

## 為什麼要做

- 使用者記不住有哪些快捷鍵，也想改。現在只能手改 `keys.json`。
- 內建的 Keybinds 清單（`ctrl-shift-/`）只能看、不能改，也分不出哪些是預設、
  哪些是自己加的。我們自己的 mod 只會顯示成 `mod open pinpoint`，看不出用途。
- 使用者之後還會想改其他設定，快捷鍵只是第一個。所以要做成**能持續加頁的設定頁**，
  不是單一的快捷鍵視窗。

## 目標

1. 一個屬於 herdr-steward 的設定頁 mod：`steward-settings`，左側頁籤、右側內容，
   之後加頁只要加一個頁面模組。
2. 第一頁「Keys」：
   - 依區段列出目前所有快捷鍵，可搜尋。
   - 每條標示來源：**預設**、**自己加的**、**改過的預設**。
   - 我們自己 mod 的動作附一句說明（例如 `mod.open:pinpoint` → 點畫面給 Claude 看位置）。
   - 可改鍵、可新增、可刪除自己加的。
   - 缺少的預設鍵自動補回 `keys.json`；使用者把預設搬到別的鍵時不補，顯示成「改過的預設」並可還原。
3. 設定頁裡有「Herdr settings →」連結，開內建設定頁。

## 不做

- **不重寫內建設定頁**（Look、Machines、Alerts、Updates、Privacy）。那些由 Herdr 維護，
  我們只連過去（使用者裁決）。
- 刪除預設鍵：v1 不提供。使用者裁決「遇到時候再說」。預設鍵可以改綁別的鍵，
  但不能整條刪掉（刪了會被自動補回，見下方衝突規則）。
- 不 clone `sheet-side`，左下角齒輪維持開內建設定頁。
- 只做 Windows（專案裁決：Windows 版滿意之前不碰 macOS）。

## 失敗的樣子（即使功能都會動）

- 存檔把使用者的 `keys.json` 弄壞或蓋掉別人同時寫的內容。
- 自動補鍵把使用者刻意改掉的東西又改回來。
- 標示錯誤：把預設標成自己加的，或反過來，使用者因此不信任這頁。

## 已驗證的前提（2026-12-07，Herdr 0.1.20，Windows）

- **預設清單取得方式**：在空的 `HERDR_APP_HOME`（沒有 `keys.json`）放一個 mod，
  `herdr-app check` 它，mod 裡呼叫 `keys()` 拿到的就是預設值，共 69 條。
  驗證方式：結果不含 Admin 自己加的 `pinpoint`。跟一般版 home 的
  `keys.json.pre-essentials.bak` 相比，只多了 `global` 的 `ctrl-alt-shift-escape` → `app.reset`。
- **錄鍵**：mod 拿到焦點後，`on_key_down` 收得到**沒綁定**的鍵（實測 `ctrl-shift-u`）。
  **已綁定**的鍵（實測 `ctrl-shift-t`、`ctrl-shift-/`）會先被 Herdr 執行，mod 收不到。
  所以錄鍵一定要有「打字輸入」的備案。
- **入口不需要 clone**：底部狀態列 `steward-status` 是本 repo 的 mod，
  可以在上面加按鈕。
- **寫檔 API**：`writeTextFile(path, text, expected)` 只有在檔案內容仍等於
  `expected` 時才會寫入；`keys.json` 存檔後立即生效。
- **mod 的 overlay**：`mod.json` 要寫
  `"overlay": { "kind": "dialog", "width": …, "height": … }` 才會是置中的對話框；
  只寫 `"place": "none"` 會變成右側欄，拿不到焦點（實測）。
- `ctrl-shift-/` 在終端機有焦點時，會被送給終端程式（打出 `?`），不會開 Keybinds。
  這是 Herdr 的行為，不在這次範圍內。

## 考慮過的做法

| 做法 | 內容 | 取捨 |
| --- | --- | --- |
| A. 單一快捷鍵視窗 | 只有 Keys 一個對話框 | 最小，但之後加別的設定要另起爐灶 |
| B. A ＋ 接管左下角齒輪 | clone `sheet-side` 換按鈕 | 入口明顯，但為了一顆按鈕要維護整個大 mod |
| **C. 自己的設定頁框架（採用）** | 多頁框架，第一頁 Keys，內建頁用連結 | 使用者確定還會加設定；不重寫內建頁，維護量可控 |

使用者選 C，並裁決不重寫內建頁。

## 設計

### 檔案

```text
mods/steward-settings/
  mod.json            dialog overlay
  main.js             frame: page list on the left, active page on the right,
                      "Herdr settings →" at the bottom
  pages/keys.js       Keys page (view)
  keymap.js           pure logic: classify, auto-fill, validate chord, serialize
  descriptions.js     one-line explanations for our own mods' actions
  default-keys.json   snapshot of Herdr's defaults + the Herdr version it came from
scripts/dump-default-keys.ps1   regenerates default-keys.json (see below)
tests/steward-settings-keymap.test.js
```

`keymap.js` 是純函式，不 import `herdr`，才能用 `node --test` 測
（沿用 `steward-status/format.js` 的做法）。

### 預設快照

- `scripts/dump-default-keys.ps1`：用上面驗證過的方法（暫存空 home ＋ `herdr-app check`）
  產生 `default-keys.json`，內容是
  `{ "herdr": "0.1.20", "keys": [ {section, keys, action}, … ] }`。
  Herdr 升級後由我跑一次並提交。
- 快照**排除** `ctrl-alt-shift-escape` → `app.reset`：Herdr `AGENTS.md` 說它永遠有效、
  不能重綁，是寫死的逃生鍵，不是 `keys.json` 的綁定。否則它會被當成「缺少」寫進檔案。
- 分類與比對以**原始 `keys.json` 檔案內容**為準，不用 `keys()`（`keys()` 是合併後的結果，
  分不出來源）。
- 設定頁啟動時比對 `herdr-app --version` 與快照版本；不一致時在 Keys 頁頂端提示
  「預設清單是 x.y.z 的，請更新」，並**暫停自動補鍵**（避免用舊清單補錯）。

（我的決定：用 repo 內的快照，而不是每次執行時現場產生。現場產生要在 mod 裡帶環境變數
跑 `herdr-app`，`exec` 不支援設定環境變數，得透過 shell 包一層，不好預測。）

### 分類規則（以「區段＋按鍵」為單位比對）

| 狀況 | 標示 |
| --- | --- |
| 使用者有、預設也有、動作相同 | 預設 |
| 使用者有、預設也有、動作不同 | 改過的預設（顯示原本的動作） |
| 預設的按鍵不在了，但同區段同動作綁在一個**預設沒有的**鍵上 | **搬過的預設**：兩者配成一列 |
| 使用者有、預設沒有（且沒被上一列配對走） | 自己加的 |
| 預設有、使用者沒有、也沒被配對 | 缺少 → 走自動補鍵 |

配對：缺少的預設鍵 D（區段 S、動作 A），若 S 裡有使用者加的鍵 U 也綁 A，則 U 與 D 配成一列。
只認預設沒有的鍵：預設裡同一動作常有多個鍵（例如 `tab.next` 有三個），
另一個預設鍵還在不代表使用者搬過。同一動作有多個 D 或多個 U 時，依檔案順序一對一配對，
多出來的照各自的類別處理（交給實作，測試要涵蓋）。

「搬過的預設」顯示方式（使用者核准）：

```text
Ctrl Alt T    tab new    改過的預設（原本 Ctrl ⇧ T）   [還原]
```

### 自動補鍵

- 時機：設定頁打開時（我的決定；使用者沒開設定頁就不會補）。
- 只補「缺少」那一類；「搬過的預設」不補，也不另外列提示。補了的在頁頂提示「已補上 N 條預設鍵」。
  （使用者說「除非衝突」；按鍵本身不存在才算缺少，所以能發生的「衝突」
  只有「動作已經搬到別的鍵」，就是配對那一類。）
- 快照版本不符時不補。

### 編輯

- 改鍵：點某一列的按鍵進入錄製。按下的組合直接填入；也可以在輸入框打字（例如 `ctrl-shift-t`），
  因為已綁定的鍵錄不到。打字輸入要驗證格式：修飾鍵 `ctrl`、`alt`、`shift`、`super` 加一個鍵名。
  錄到的與打字的都正規化成 `ctrl-alt-shift-super-<key>` 順序、小寫（我的決定；
  與預設清單的寫法一致）。`/` 與 `?` 照 Herdr 當成不同的鍵，不做別名合併。
- 衝突：新按鍵在同一區段已綁別的動作時，先顯示「會取代 X」，按確認才取代。
- 新增：選區段、輸入按鍵、輸入動作（`herdr-app commands` 的清單可以用來做提示，交給實作決定）。
- 改預設鍵的按鍵：從 `keys.json` 拿掉原本的鍵、加上新鍵，之後就成為「搬過的預設」。
- 還原：只對「搬過的預設」與「改過的預設」提供。拿掉新鍵或改回原動作，原本的預設鍵
  由自動補鍵（或直接寫入）回來。
- 刪除：只對「自己加的」提供。
- 綁到 `AGENTS.md` 點名的終端程式常用鍵（`ctrl-c`、`ctrl-d`、`ctrl-w` 等）時顯示警告，但不阻止。
- 存檔：讀檔時保留原文字當 `expected`，以 `JSON.stringify(obj, null, 2)` 寫回。
  寫入被拒（檔案被別人改過）時重新讀檔、提示使用者，不覆蓋。
  `send:` 動作裡的控制字元必須保持 `\u0017` 這類跳脫形式（`JSON.stringify` 本來就會這樣寫，測試要涵蓋）。

### 入口

（我的提議，使用者沒有反對，實作前請在計畫裡再確認一次）

- `steward-status` 底部狀態列加一個齒輪，點了開 `steward-settings`。
- 本 repo 不管 `keys.json`；`ctrl-,` 要不要改開 `steward-settings`，等使用者用過再決定，v1 不動。
- palette（`ctrl-shift-p`）能不能列出 mod，交給實作查 `AGENTS.md`。

### 說明文字

`descriptions.js` 是一份 `action → 一句英文說明` 的對照表，只收我們自己的 mod
（`pinpoint`、`issue-start`、之後新增的）。內建動作顯示可讀化的名稱
（沿用內建 help 的 `label()` 規則：`tab.new` → `tab new`）。

## 驗證

- `node --test tests/*.test.js`：分類、自動補鍵（含搬過的預設配對與不補、多鍵動作缺一個時照補、`app.reset` 不在快照、版本不符不補）、
  按鍵格式驗證、序列化保留跳脫字元。
- `herdr-app check` 部署後的 mod。
- Admin 視窗實測（用 `herdr-app do`／`shot`）：開設定頁、看分類、改一個鍵、
  改回原狀、確認 `keys.json` 前後 diff 只有那一行。
- Windows 驗；macOS 不適用（專案只做 Windows）。

## 留給實作決定

- 頁面版型、配色細節（照 `steward-main` 現有風格，截圖量像素）。
- 新增快捷鍵時動作欄位的輸入方式。
- 對話框尺寸。
