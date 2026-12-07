# pinpoint：指到對話框

延伸 `2026-12-07-pinpoint-design.md`。

## 目的

Settings 這類對話框開著時，pinpoint 的 `window` overlay 畫在對話框底下，點在對話框上的點擊歸對話框，
指不到。寫 mod 時常要指對話框裡的東西，所以要讓 pinpoint 也能指到它。

## 實驗結果（2026-12-07，隔離實例，使用者實點）

- 對話框開著時，`global` 快捷鍵（`Ctrl+F12`）仍會觸發。
- 以 `openOverlay({ kind: "dialog", modal: true, frame: "none", width: 0.9999, height: 0.9999 })`
  再開一層，會疊在 Settings 上；原本的 Settings 不會被關掉。
- 在 Settings 上點擊由這一層收到，**不會穿透、不會關掉 Settings**；滑鼠移動事件也收得到。
  所以不需要 k-pick 的 Space 選點或輪詢 `mouse_position`。
- 這一層關掉後 Settings 仍在。
- 代價：`dialog` 會讓整個畫面變暗，截圖也是偏暗的。

## 做法比較

| 做法 | 取捨 |
| --- | --- |
| **A. 對話框模式開著時截圖（採用）** | 截圖偏暗，但紅圈清楚 |
| B. 先關掉 pinpoint 再截圖 | 顏色正確，但沒有紅圈，只能靠座標對照 |

使用者選 A（2026-12-07）：用途是指位置，紅圈比顏色重要；只有開著其他 overlay 時才會變暗。

## 行為

1. `mod.open` 照舊以 `window` overlay 開出（`mod.json` 不變）。
2. 開啟後先跑 `herdr-app status`：`overlays` 裡除了 `pinpoint` 與 `toast` 還有任何東西，
   就以上面的 `dialog` 規格重開自己（props 標記已在上層，避免再重開），並關掉原本那份。
   **規則刻意不分辨 overlay 類型**（我的裁決）：`window` 類型的 overlay（例如歡迎頁）開著時也會改用對話框模式、
   畫面跟著變暗；換來的是不必讀各 overlay 的 `mod.json`。
3. 點擊、紅圈、截圖、剪貼簿、Esc 都與現在相同。
4. `status` 讀不到（`exec` 失敗）時照 `window` 模式繼續，不報錯。

## 非目標

- 不計算對話框在畫面上的位置；判讀照舊交給 agent 看截圖與座標。
- 不處理截圖變暗。
- #5 的兩個 Minor 不在這次範圍。

## 驗證

- `node --test tests/*.test.js`、`herdr-app check`、`status` 無錯誤。
- 使用者實點：沒有對話框時行為不變（不變暗）；開著 Settings 時按 `Ctrl+F12`，點 Settings 裡的項目，
  得到定位文字、截圖有紅圈、Settings 沒被關掉也沒被點到。
- README 的已知限制改寫。
- 只做 Windows。
