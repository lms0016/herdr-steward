# steward-files：Files 面板的右鍵選單

## 為什麼

右側 Files 面板（內建 `files`）點檔案只會在面板裡預覽，面板很窄，讀 Markdown 或長檔很吃力。
使用者想在檔案上按右鍵，把它開到中間的大區塊看。

## 使用者裁決（2026-12-07）

- 右鍵選單三個項目：**Open in center**、**Copy path**、**Reveal in Finder**（Windows 是 File Explorer）。
- 先只做 Files；Changes 面板的「Open diff in center」之後再說。

## 做法

照 repo 規則：`mod.clone` 內建 `files` 0.1.20 成 `steward-files`，未修改版是第一個 commit（`066bce8`），
`steward-main` 的 Files 區塊改用它。

- 檔案列按右鍵 → `openOverlay({ mod: "steward-files", kind: "popup", props: { menu } })`，
  popup 預設開在滑鼠位置、點旁邊自動關。選單由同一個 mod 畫（`props().menu` 存在時），
  因為 mod 不能 import 別的資料夾。
- **Open in center**：`tab.new { space, name, mod: "steward-viewer", props: { file, on } }`。
  `steward-viewer` 是這次新寫的唯讀檢視器：Markdown 排版（右上 Source 切原文）、其他檔案用唯讀 Editor 語法高亮、
  每 5 秒重讀。⚠️ 初版誤以為 `file-viewer` 是 Herdr 內建而直接用它，實際上那是 11-04 舊版留在 Mac home 的 mod
  （`installed.json` 沒有它），使用者裁決「全部重來、不沿用舊程式」，所以重寫。同一個 Space 已開著同一個檔案就切過去，不重開；
  `run` 不回傳 tab id，所以用 `shared` 記「Space/分頁名 → 檔案」對應，分頁名重複時加上「(2)」
  （概念借自 11-04 的舊版 `my-files/open-tab.js`，程式重寫）。
- **Copy path**：完整路徑寫進剪貼簿（`cx.write_to_clipboard`）。
- **Reveal**：macOS `open -R <path>`；Windows `explorer.exe /select,<path>`（斜線轉反斜線）；
  Linux `xdg-open <資料夾>`。檔案在遠端機器（`on` 有值）時不顯示這一項。
- 資料夾列不給選單（三個動作都是針對檔案）。

## 非目標

- Changes 面板、多選、重新命名／刪除等檔案操作。
- 內建 `files` 0.1.12 的「記住的資料夾被刪掉整個面板壞掉」舊坑：0.1.20 是否仍在，這次不處理。

## 留給實作者

選單的樣式、`explorer.exe` 回傳非 0（它常在成功時回 1）時不當成錯誤。
