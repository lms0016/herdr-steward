# steward-changes：Changes 面板右鍵開 diff 到中間

## 為什麼

右側 Changes 面板（內建 `changes`）點檔案會在面板下半部顯示 unified diff，面板很窄，
長行被截斷、要水平捲動。使用者想在檔案上按右鍵，把 diff 開到中間的大區塊看（issue #30）。

## 使用者裁決（2026-12-09）

- 右鍵選單兩個項目：**Open diff in center**、**Copy path**。不加「Open file in center」。
- diff 分頁 **v1 不做 Ask**。
- 改過的行**只整行上色**（紅底／綠底），不標行內改了哪幾個字。
- 沿用 2026-11-04 舊裁決：**左右對照＋長行換行**（水平捲動會把右欄推出畫面）；
  **不做 Uncommitted／Branch 切換**。舊程式不沿用，重寫。

## 做法

照 repo 規則：`mod.clone` 內建 `changes` 0.1.21 成 `steward-changes`，未修改版是第一個 commit
（`3a569c4`），`steward-main` 的 Changes 區塊改用它。

### steward-changes（右鍵選單）

- 檔案列按右鍵 → `openOverlay({ mod: "steward-changes", kind: "popup", props: { menu } })`，
  選單由同一個 mod 畫（`props().menu` 存在時），做法與 `steward-files` 相同。左鍵行為不變。
- **Open diff in center**：`tab.new { space, name, mod: "steward-diff", props: { root, path, on } }`。
  同一個 Space 已開著同一個檔案的 diff 就切過去。分頁對應沿用 `viewerTab`
  （mod 不能 import 別的資料夾，複製一份到 `steward-changes/change-menu.js`，測試比對兩份行為一致），
  `shared` 用自己的鍵 `steward-changes.diffs`。
- **Copy path**：完整路徑（`<root>/<path>`）寫進剪貼簿。

### steward-diff（中間分頁，新寫）

- 取 diff 的規則與內建 `changes` 一致：有 HEAD 就 `git diff HEAD -- <path>`；
  未追蹤或還沒有 commit 時新加的檔，讀整份當成全部新增。上限 1500 行、每行 4000 字元。
  檔案已不在變更清單（`git diff` 沒輸出）時顯示「No changes」。
- 每 5 秒重讀（視窗在前景時）；內容沒變就不重排，捲動位置保留。
- 左右對照：連續的 `-` 行與其後連續的 `+` 行逐列配對，多出來的那一邊空白；
  context 行兩邊都顯示；hunk 標頭獨立一列。配對是純函式 `sideBySide(lines)`（`diff.js`），Node 測試。
- 用 `gpui-kit` 的 `list()`（列高不一、量實際高度）畫，文字自動換行、不做水平捲動。
- 標題列顯示 `<path>` 與 `+N −M`。

## 非目標

- 行內差異標示、Ask、編輯、Stage／Revert 單一檔案、Uncommitted／Branch 切換。

## 留給實作者

- 斷行前把 tab 展開成空白（內建 `changes` 的 `untab`），否則 tab 不佔寬度。
- Windows 中間分頁的 `Ctrl+W` 要在 `keys.json` 的 `mod:<name>` 區段綁，那不在 repo。
