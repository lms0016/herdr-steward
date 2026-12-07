# herdr-steward

Herdr 桌面版的個人客製化：mod、layout，以及 Windows 的「Herdr Admin」提權啟動器。
從 `dotfiles` 的 `config/herdr/` 搬出來，歷史一併保留。

## 部署

```powershell
# Windows：預設部署到 Herdr Admin（~/.config/herdr-admin）
pwsh -File scripts/deploy.ps1

# 部署到一般版
pwsh -File scripts/deploy.ps1 -AppHome $HOME\.config\herdr-app
```

```bash
# macOS：部署到 ~/.config/herdr-app，可用 HERDR_APP_HOME 改位置
bash scripts/deploy.sh
```

- 只寫入 repo 裡 `mods/`、`layouts/` 的檔案，內容不同時先備份到 `~/.herdr-steward-backup/`。
- 不會刪除 home 裡的檔案：從 repo 移除的 mod，要自己到 home 刪掉。
- `settings.json`、`keys.json` 不在管理範圍內。

## 內容

| 路徑 | 內容 |
| --- | --- |
| `admin/start-admin.ps1` | 僅 Windows。桌面捷徑「Herdr Admin」的啟動腳本：提權視窗，使用獨立的 core 與設定資料夾 |
| `scripts/deploy.ps1`、`scripts/deploy.sh` | 部署腳本；`mods/`、`layouts/` 不存在時跳過 |
| `mods/pinpoint/` | 在 Herdr 視窗上點一下，把位置與截圖交給 agent（見下方） |
| `tests/` | 不需要 Herdr 就能跑的測試：`node --test tests/*.test.js` |

之前的 `file-viewer`、`diff-viewer` 與 Files、Changes、`main` 的複製版已在 2026-12-07 移除，
要參考時從 git 歷史找。

## pinpoint

寫 mod 時，用來跟 agent 說「這個區塊有問題」或「新的東西想放在這裡」。

1. 開啟：`herdr-app do mod.open --name pinpoint`，或綁快捷鍵（見下方）。
   畫面上方出現「Click the spot to point at. Esc to cancel.」。
2. 點一下要指的位置。點的地方會出現圓圈，接著截圖，右下角跳出「Location copied」。
3. 剪貼簿裡是兩行，直接貼給 agent：

   ```text
   [pinpoint] layout=main | at=(278,74) | window=2560x1392 | zoom=1.2 | overlays=none
   shot=C:\Users\<你>\.config\herdr-admin\data\pinpoint\2026-12-07-110532.png
   ```

   `at` 與 `window` 是視窗 px（已乘上縮放），除以 `zoom` 才是 layout 檔裡的 px。
   哪個區塊、哪個 mod 由 agent 對照當下的 `layouts/<layout>.json` 判斷，pinpoint 自己不判斷。

按 Esc 取消，什麼都不做。

### 快捷鍵

`keys.json` 不在這個 repo 的管理範圍，要自己加到 home 的 `keys.json` 的 `global` 區段：

```json
"ctrl-f12": "mod.open:pinpoint"
```

### 已知限制

- **對話框開著時要用快捷鍵開**（例如 Settings）：這時沒辦法在終端機輸入指令。
  pinpoint 發現有其他 overlay 開著，會改用對話框模式疊在最上面，點對話框裡的位置一樣能指到，
  但**畫面與截圖都會變暗**。不分辨 overlay 類型，所以歡迎頁這類開著時也會變暗。
- 截圖存在 home 的 `data/pinpoint/`，會一直累積，要自己清。
- 只在 Windows 驗過。

## 修改內建 mod 或 layout

先用 `herdr-app do mod.clone`（或 `layout.clone`）產生複製版，把**未修改的**副本放進 repo
當第一個 commit，再開始改。之後要合併官方修正時，拿這個 commit 和新的 clone 比對。
