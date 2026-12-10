# Keys 頁提示沒綁鍵的 mod

## 為什麼

`worktree-sweep` 在 Windows 一直沒綁鍵，使用者找不到打開它的方法。Keys 頁應該主動指出
「這個 mod 還沒有快捷鍵」，而不是等人去翻 README。

## 做什麼

- Keys 頁頂端多一區「Not bound」：列出 herdr-steward 自己的 overlay mod 中，
  `keys.json` 任何區段都沒綁 `mod.open:<name>` 的那些。全都綁了就不顯示。
- 每列寫出 mod 名、一句說明、**其他入口**（指令面板的標題、側邊欄 `+`），
  沒有其他入口的寫「Only by a key」。
- 每列有「Add key」：打開既有的新增列，section 預填 `global`、action 預填
  `mod.open:<name>`，焦點放在錄鍵框。
- keys.json 讀不了（唯讀）時不顯示。

## 不做

- 不列別人的 mod 或內建 mod（Herdr 沒有列出已裝 mod 的 API，用 `exec` 掃資料夾會帶進噪音）。
- 不加「已有入口、不必提醒」的豁免標記；全部列出，由使用者看入口自己判斷（使用者裁決）。

## 做法（Approaches）

1. **採用**：steward-settings 內維護一份清單（`descriptions.js`，mod 名 → 說明、入口），
   加一個測試：`mods/*/mod.json` 有 `overlay` 的必須在清單裡，清單的 palette 標題要和
   `mod.json` 一致。新 mod 漏登錄會測試失敗。
2. 開頁時 `exec` 列 home 的 `mods/`：涵蓋所有 mod，但要分平台、且會列出不打算綁的內建 mod。未採用。

## 留給實作

- 「哪些 action 算綁了」：字串 `mod.open:<name>`，或物件 `{ command: "mod.open", args: { name } }`。
- 判斷用 `base()`（沒有 keys.json 時就是 Herdr 預設）。
