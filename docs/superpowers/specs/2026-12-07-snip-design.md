# snip：框一塊螢幕，圖片路徑直接貼給 agent

## 目的

使用者想讓 agent 看螢幕上的某一塊（Herdr 裡的區塊、瀏覽器、其他程式都可能），
現在要自己截圖、存檔、找路徑、貼進去。snip 讓他按一個快捷鍵、框一塊，
圖片路徑就出現在正在用的 agent 輸入框裡（不按 Enter），接著打問題就好。
Claude Code 收到圖片路徑會當成圖片附上。

概念來自 kirinchen/herdr-essentials 的 k-lens，**程式自己寫，不參考它的原始碼**。

## 使用者裁決（2026-12-07）

- 只需要框選，**不需要畫記號**（筆、方框、箭頭）。
- 框選交給系統工具，mod 只做「叫工具、拿檔案、貼路徑」這層。
- 不寫 Rust 或其他原生輔助程式：慢的是人在拖框，不是程式。
  Windows 存 PNG 若實測太慢再議（見「留給實作決定」）。
- 名稱 `snip`。

## 做法比較

| 做法 | 內容 | 取捨 |
| --- | --- | --- |
| A. 原樣借用 k-lens | 複製 k-lens ＋ k-float | 能畫記號但用不到；要信任別人的執行檔 |
| B. 照 k-lens 整個重寫 | 自己寫全螢幕置頂的框選視窗 | 等於維護一套跨平台原生視窗程式 |
| **C. 系統工具＋薄 mod（採用）** | `screencapture`、剪取工具 | 程式小、無相依；沒有記號 |

## 行為

1. 開啟：`herdr-app do mod.open --name snip`，或使用者自己在 home 的 `keys.json` 綁快捷鍵
   （`keys.json` 不在 repo 管理範圍，部署腳本不碰）。不改 layout。
2. 開啟當下記住目前聚焦的 terminal（`focused().terminal` 與 `space`）。
   沒有聚焦的 terminal → 通知「先點一下 terminal」，結束。
3. 叫系統框選，存成 `<appHome>/data/snip/<時間戳>.png`：
   - **macOS**：`screencapture -i -s <檔案>`（只允許框選，Esc 取消）。
   - **Windows**：叫出剪取工具的框選模式，框完圖片進剪貼簿；
     用 PowerShell 等剪貼簿出現新圖片後存成 PNG，最多等 60 秒。
4. 結果：
   - **拿到檔案**：路徑照檔案拖放的慣例加引號（macOS 單引號、Windows 有空白等字元時雙引號），
     後面加一個空白；剪貼簿先讀出原內容，寫入路徑，`pane.focus` 回到步驟 2 的 terminal，
     `terminal.paste`，之後把原本的文字放回剪貼簿。不按 Enter。
   - **使用者取消**（Esc）：什麼都不做、不通知。
   - **失敗**（結束碼不是 0／1，或 `exec` 拋例外）：發錯誤通知，
     內容提醒去「系統設定 → 隱私權與安全性 → 螢幕錄製」允許 Herdr。
5. 完成後 mod 自己關掉，不留 overlay。

## 非目標

- 畫記號、放大鏡、自己畫框選畫面。
- 別台機器的 terminal（要 `hc put` 把檔案送過去）。遇到時通知「只支援本機 terminal」，
  真的需要再加。
- 截圖清理：`data/snip/` 會一直累積，和 pinpoint 一樣由使用者自己清。

## 限制與已知事實

- 驗過（2026-12-07，這台 Mac，從 Claude Code 的背景 shell 執行）：
  - `screencapture` 支援 `-i`（互動）、`-s`（只允許框選）。
  - `screencapture -x <檔>` 約 0.15 秒、結束碼 0、產生完整畫面。
  - `screencapture -i -s <檔>` 從背景 shell 執行時**立刻結束、結束碼 0、沒有檔案**，
    沒有出現框選畫面。結束碼和「使用者按 Esc」看起來可能一樣，只能靠有沒有檔案判斷。
  - 更正：先前寫「沒權限時不報錯也不產生檔案」是誤判，當時的失敗原因未查明。
- 驗過（2026-12-07，從 Herdr macOS 版以 `mod.open` 觸發，使用者操作）：
  - `exec` 執行 `screencapture -i -s` **會出現框選畫面**（和背景 shell 不同）。
  - `mod.open` 開出 overlay 後，`focused().terminal` 仍是原本的 terminal（`t18`）。
  - 框選完成：結束碼 0、有檔案。按 Esc：一次結束碼 1、一次結束碼 0，都沒有檔案。
  - 判斷（使用者裁決 2026-12-07）：有檔案 → 成功；結束碼 0 或 1 且沒檔案 → 取消，安靜結束；
    其他結束碼或 `exec` 拋例外 → 失敗通知，帶螢幕錄製權限的位置。
    沒權限可能也是「結束碼 0、沒檔案」而被當成取消，接受這個代價，權限寫在 README。
- **未驗**：
  1. Windows 叫出剪取工具框選的方式（`SnippingTool.exe /clip`、`ms-screenclip:` 等）
     哪個在使用者的 Windows 上可用，以及取消時怎麼判斷（等到逾時才算取消太久，要找更早的訊號）。
     這部分由使用者在 Windows 上實跑，回報時附可直接貼上的指令。
- 執行的程式只有：macOS `screencapture`、Windows `powershell.exe` 與剪取工具。不連網、
  不讀寫 `appHome()/data/snip/` 以外的檔案（剪貼簿除外）。
- Herdr Admin 是提權執行，`exec` 出來的程式也是管理員身分。
- `write_to_clipboard` 只能寫文字：還原剪貼簿只還原文字；原本是圖片的話不還原。

## 留給實作決定

- 時間戳格式、通知文字。
- Windows 存 PNG 若明顯卡頓（例如超過 1 秒），先量再決定要不要換成常駐 PowerShell
  或小型原生程式；換之前回來問。

## 驗證

- `herdr-app check <home>/mods/snip` 通過、`herdr-app status` 無錯誤。
- **macOS（`~/.config/herdr-app`）**：框一塊 → 聚焦的 Claude Code 輸入框出現路徑且沒送出、
  圖片內容正確、剪貼簿原文字已還原；按 Esc 不留任何東西；沒權限時跳出提醒。
- **Windows（Herdr Admin 與一般版）**：同上，由使用者實際操作確認。
- 框選與貼上需要真實滑鼠鍵盤，由使用者操作確認。
