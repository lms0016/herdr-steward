# pinpoint：在 Herdr 視窗上點一下，告訴 agent「這裡」

## 目的

寫 mod 時，要跟 agent 說「這個區塊有問題」或「新 mod 想放在這裡」，現在只能用文字描述位置。
pinpoint 讓使用者在 Herdr 視窗上點一個位置，產生一段可以直接貼給 agent 的文字＋一張截圖，
agent 再對照當下的 layout 檔判斷是哪個區塊、哪個 mod、區塊裡的哪裡。

概念來自 kirinchen/herdr-essentials 的 k-pick，**程式完全自己寫，不參考它的原始碼**，由使用者自己維護。

## 目標

- 按一次就進入選點模式，點一下就完成，結果在剪貼簿裡。
- 貼出的內容讓 agent 不必再問就能定位：layout 名稱、點擊座標、視窗大小、開著的 overlay、截圖路徑。
- 截圖上看得到點在哪裡。

## 非目標

- **不在 mod 裡判斷區塊**：不即時框選、不計算 layout 幾何。區塊判讀交給 agent 讀當下的 layout 檔。
  理由：API 不提供區塊座標，自己算等於重寫 Herdr 的排版，改版會無聲框錯
  （0.1.12 → 0.1.20 內建 `main` 的結構已經換過一次）。
- 不指 Herdr 視窗以外的東西（桌面、其他程式）。
- 不處理終端機文字內容的選取。

## 做法比較

| 做法 | 內容 | 取捨 |
| --- | --- | --- |
| **A. 點座標＋截圖（採用）** | 透明 overlay 拿點擊座標，截圖，複製文字 | 程式小、不綁版本；點之前看不到它會被判成哪塊 |
| B. A ＋ 區塊框選 | 自己依 layout JSON 算區塊位置，滑鼠移過去就框 | 最直覺；要維護一份 Herdr 排版邏輯，改版無聲框錯 |
| C. 從清單選區塊 | 列出 layout 樹，選一個 | 區塊身分最準；指不出區塊裡的某個點 |

使用者選 A（2026-12-07）。

## 行為

1. 開啟：`herdr-app do mod.open --name pinpoint`，或使用者自己在 home 的 `keys.json` 綁快捷鍵
   （`keys.json` 不在 repo 管理範圍，部署腳本不碰）。
2. 蓋上一層透明、蓋滿整個視窗的 overlay，上方一行小提示「點一下要指的位置，Esc 取消」。
3. 使用者點一下：
   1. overlay 在點擊位置畫一個醒目的記號（例如紅色圓圈），提示列隱藏。
   2. 執行 `herdr-app shot <路徑>`；截圖會包含 overlay，所以記號直接出現在圖上，不需要另外處理影像。
   3. 執行 `herdr-app status` 取得當下 layout 名稱與開著的 overlay。
   4. 組出文字寫進剪貼簿，關閉 overlay，發一則通知「已複製」。
4. Esc：直接關閉，不做任何事。

剪貼簿文字（格式由實作決定，以下為示意）：

```text
[pinpoint] layout=main | at=(812,64) | window=1600x900 | overlays=none
shot=C:\Users\...\.config\herdr-admin\data\pinpoint\2026-12-07-153012.png
```

## 限制與已知事實

- API 有：overlay 的 `width`/`height` 可給 0–1 的視窗比例、`at` 可給視窗座標、`frame: "none"` 不畫背景；
  滑鼠事件帶視窗座標 `position`；`exec` 可執行 `herdr-app`；`write_to_clipboard` 只能寫文字。
- **未驗**：overlay 能否做到完全透明、蓋滿整個視窗、且不會被拖動或點旁邊就關掉
  （`dialog` 會讓視窗變暗；`window` 會被拖動；`popup` 點旁邊會關）。**實作的第一步就是驗這件事**，
  做不到時回來重新討論，不自行換做法。
- **未驗**：mod 內 `exec("herdr-app", ...)` 時，`shot`／`status` 連到的是不是同一個視窗
  （兩個 home 的情況，看 `HERDR_APP_HOME` 有沒有被子程序繼承）。
- 座標單位：事件的 `position` 是邏輯像素，`shot` 是實體像素（受縮放與 DPI 影響）。
  文字裡的座標用來對照 layout 檔，截圖上的記號用來給人和 agent 目視，兩者不必換算。
- 截圖存在目前 home 的 `data/pinpoint/`，會一直累積；清理不在這次範圍。
- 主要在 Herdr Admin（提權）使用，`exec` 會以管理員身分執行；只執行 `herdr-app` 本身，不執行其他程式、不連網。

## 留給實作決定

- 記號的外觀、提示列的文字與位置。
- 剪貼簿文字的確切格式（要保持一行一個欄位群、可被人和 agent 讀）。
- 截圖檔名。

## 驗證

- `herdr-app check <home>/mods/pinpoint` 通過、`herdr-app status` 無錯誤。
- 在 Admin 版實際點一次：截圖有記號且位置正確、剪貼簿文字欄位齊全、Esc 不留下任何東西。
- 點擊與截圖是否正確需要真實滑鼠，由使用者操作確認。
- **只做 Windows**（2026-12-07 使用者裁決）：等使用者認為 Windows 版都符合需求，才考慮 macOS。
  程式不刻意寫死 Windows，但 macOS 不測、不修。
