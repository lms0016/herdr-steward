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
| `layouts/steward-main.json` | 自己的主 layout：內建 `main` 的複製版，最下面加了狀態列 |
| `mods/steward-status/` | 狀態列：Admin 標記、焦點終端機的 git 分支（worktree 會標 `[worktree]`；已推到 GitHub 的分支點一下開啟網頁）與變更數、repo 的 open issue 數（點一下開 `issue-start`，同 `ctrl-shift-i`）、本機 CPU／RAM／GPU／VRAM（GPU／VRAM 只有裝 NVIDIA 驅動的 Windows 有）、各狀態的 agent 數、Snip 按鈕（同 snip 快捷鍵，焦點在 terminal 時才出現，別台機器的也算）。視窗太窄時 VRAM、GPU、RAM、CPU 依序整項讓位，接著分支名截斷；最右邊的齒輪開 `steward-settings` |
| `mods/steward-settings/` | 自己的設定頁（狀態列齒輪或 `ctrl-shift-p` 搜「Steward settings」）。Keys 頁列出 `keys.json`，標示預設／自己加的／改過的，可改鍵、新增、還原、刪除，打開時自動補回缺少的預設鍵；頂端「Not bound」列出還沒綁鍵的自家 overlay mod 與它們的其他入口，按「Add key」直接錄鍵（新增 overlay mod 要登錄到 `descriptions.js`，測試會檢查）；內建設定從頁面左下「Herdr settings →」進去 |
| `scripts/dump-default-keys.ps1`、`scripts/dump-default-keys.sh` | Herdr 升級後在各平台各跑一次並提交：更新 `mods/steward-settings/default-keys.<windows\|macos>.json`（各平台的預設快捷鍵快照，兩邊的鍵不同）。版本或平台對不上、或沒有當前平台的快照時，Keys 頁會提示且不自動補鍵 |
| `mods/pinpoint/` | 在 Herdr 視窗上點一下，把位置與截圖交給 agent（見下方） |
| `mods/snip/` | 框一塊螢幕，圖片路徑直接貼進正在用的 agent（見下方） |
| `mods/issue-start/` | 列出當下 Space 那個 repo 的 GitHub issue，選一個就建好 worktree 並請 agent 分析（見下方） |
| `mods/steward-side/` | 側邊欄：內建 `sheet-side` 0.1.21 的複製版，改成依資料夾分組，`+` 開 `repo-open`（見下方） |
| `mods/repo-open/` | 按 Spaces 的 `+` 開的選單：列出每台機器上的 repo 與兩個 GitHub 帳號的 repo，選一個、選機器就開；要判斷的事交給 Claude（見下方） |
| `mods/worktree-sweep/` | 找出所有 repo 的 linked worktree（包含已關掉 Space、看不到的），只讓確定安全的一鍵刪掉（見下方） |
| `mods/steward-files/` | 右側 Files 面板（內建 `files` 0.1.20 複製版）：檔案右鍵可開到中間分頁、複製路徑、在 Finder／檔案總管顯示（見下方） |
| `mods/steward-viewer/` | 中間分頁的唯讀檔案檢視器，由 steward-files 的「Open in center」開啟；選一段按 Ask 可直接問 agent（見下方） |
| `mods/steward-changes/` | 右側 Changes 面板（內建 `changes` 0.1.21 複製版）：檔案右鍵可把 diff 開到中間分頁、複製路徑（見下方） |
| `mods/steward-diff/` | 中間分頁的左右對照 diff，由 steward-changes 的「Open diff in center」開啟 |
| `mods/steward-chat/` | 讓 claude、agy、copilot 針對一個做法或跨 repo 介面輪流討論，由你主持；唯讀、不上網，結論可勾選開成 issue（見下方） |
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

## snip

想讓 agent 看螢幕上的某一塊（Herdr 裡、瀏覽器、其他程式都行）時用。

1. 先點一下要問的那個 agent 的 terminal，再按快捷鍵（見下方）、點底部狀態列的「Snip」，
   或執行 `herdr-app do mod.open --name snip`。
2. 出現系統的框選畫面（macOS 是 `screencapture`，Windows 是剪取工具），拖一個框。
   按 Esc 取消，什麼都不做。
3. 圖片路徑會貼進剛剛那個 terminal 的輸入框，**不會送出**；接著打問題再按 Enter。
   Claude Code 會把路徑認成圖片。剪貼簿原本的文字會放回去。

terminal 在別台機器（`hc machine ls` 裡的，包含 SSH 連回這台的）時，截圖仍在這台框、
存到這台的 `data/snip/`，再用 `hc put` 送到那台，貼上的是那台上的路徑。
送過去的檔案放在那台 herdr-core 的資料夾，terminal 移除時一起清掉。

### 快捷鍵

和 pinpoint 一樣，自己加到 home 的 `keys.json` 的 `global` 區段：

```json
"cmd-shift-s": "mod.open:snip"
```

Windows 用 `"ctrl-shift-s": "mod.open:snip"`。

### 已知限制

- macOS 要允許 Herdr 螢幕錄製（系統設定 → 隱私權與安全性 → 螢幕錄製）。
  沒有權限時可能**按了沒反應、也沒提示**：取消和沒權限分不出來，所以兩者都安靜結束。
- 送到別台機器失敗（連不上、terminal 已結束）時跳錯誤通知，不貼任何東西。
- 送到別台機器要一兩秒，這段時間切到別的 space，路徑會貼不進去（檔案已經送到）。
- 截圖存在 home 的 `data/snip/`，會一直累積，要自己清。
- Windows 上剪取工具會把截圖放進剪貼簿，snip 存完檔會把原本的**文字**放回去；
  原本是圖片或檔案的話放不回去。
- Windows 上若剪取工具的主視窗本來就開著，按 Esc 後要等 2 分鐘才算取消（期間不影響其他操作），
  先關掉剪取工具視窗就不會。
- Windows 上剪取工具若開了「自動儲存螢幕擷取畫面」，另外會在「圖片\螢幕擷取畫面」多存一份。

## issue-start

開始處理一個 issue，一步完成。

1. 在要處理的 repo 的 Space 裡按 `ctrl-shift-i`、點狀態列的 issue 數，或用指令面板的「Start an issue」。
   會列出這個 repo 的 open issue，可以打字過濾。
2. 用方向鍵加 Enter 選一個，或直接點。之後會：
   - 從最新的 `origin/develop` 切出分支（沒有 `develop` 就用遠端預設分支），
     名稱由 issue 產生，例如 `docs/2-verify-scripts-deploy-sh-on-a-real-mac`。
     type 依 label：`bug`→`fix`、`enhancement`→`feat`、`documentation`→`docs`，其他→`chore`；
     標題沒有英數字時用 `<type>/issue-N`。
   - 在 `worktrees.directory`（預設 `~/.herdr/worktrees`）建 worktree，開新 Space 跑 `claude`，
     第一句話請它分析這個 issue、先不要改。
3. 同一個 issue 再選一次：已有 worktree 就切過去（沒有 Space 就開一個跑 `claude`，不再送第一句話）。
   分支名符合 `*/N-*`、`*/issue-N`、`issue-N` 都算同一個 issue。
4. 別台機器（含 Admin 的 `local-herdr`）的 Space 也能用：`git` 在那台跑，worktree 建在那台的
   `worktrees.directory`（`~` 是那台的 home），新 Space 也開在那台；`gh` 一律在這台跑，用這台登入的帳號。

### 需要

- `gh` 登入 `lms0016` 與 `IM-AlanLin` 兩個帳號。mod 依 `origin` 的 owner 自己選帳號，不會 `gh auth switch`。
  對不到帳號的 repo（內網 GitLab 等）會顯示錯誤。
- `git` 在 PATH 上；Windows 另外要 `pwsh`，macOS 用系統的 `/bin/sh`。
  別台機器只需要 `git`，不需要 `gh`。

### 快捷鍵

和 pinpoint 一樣，自己加到 home 的 `keys.json` 的 `global` 區段：

```json
"ctrl-shift-i": "mod.open:issue-start"
```

### 已知限制

- macOS 只驗過列出 issue；選 issue 建 worktree 的那段只在 Windows 驗過。

## steward-side

側邊欄的 Spaces 依 repo 在 `Projects` 底下的資料夾排，不依機器分組：

- 標題是最外層資料夾（`IM`、`OSS`、`SideProjects`…），點一下收合。同一標題內照完整路徑排，所以 `SFT-Flash` 的會排在一起。
  不在 `Projects` 底下任何資料夾裡的放最後的 `Other`。沒有開 Space 的資料夾與機器不顯示。
- worktree 縮在自己的 repo 底下。不在這台的 Space 右邊標機器名；同一個 repo 開在兩台以上時，合成一組、每台一行。
- Space 的位置看第一個終端機現在的資料夾，`cd` 到別的 repo 就會移過去。
- 機器正常時不顯示；斷線、要登入、重建過、或登出會停止 agent 時，在最下面多一行。

### 已知限制

- 不能拖曳調整順序。`alt-1`～`alt-9` 與上一個／下一個 Space 照 Herdr 自己的順序（本機在前、其他機器照名稱），不是畫面順序。

## repo-open

按側邊欄 Spaces 旁的 `+`，或指令面板的「Open a repo as a space」：

- 照資料夾列出每台機器 `Projects` 底下三層內的所有 repo，不論是不是 GitHub 上的。每個 repo 後面是有它的機器，
  點哪台就開在哪台；那台已經有 Space 開著就切過去。
- 「Clone here」：這台沒有、但 `lms0016` 或 `IM-AlanLin` 看得到的 repo。按了會先顯示要 clone 到哪裡，再按 Clone。
  完成後開 Space 並啟動 Claude，請它登記到 `repos-tree.md`。別台已經有的放到相同位置，其他依擁有者決定：

  | 擁有者 | 位置 | 網址 |
  | --- | --- | --- |
  | `Intelligent-Memory-Limited`、`IM-AlanLin` | `D:\Projects\IM\<組>\<名稱>`，先點組 | `git@github-im:…` |
  | `IMSDSTC` | `D:\Projects\SDSTC\<名稱>` | `git@github.com:…` |
  | 其他 | `D:\Projects\SideProjects\<名稱>` | `git@github.com:…` |

  組是 `D:\Projects\IM\` 底下現有的資料夾（不含 `Gitlab`、`Mail` 和點開頭的）。
  Windows 上 clone 完會把資料夾擁有者改成自己，免得一般權限的 git 報 dubious ownership。
- 「Ask Claude…」：貼上別人的 repo 網址、描述要開的新專案，或其他要判斷的事。它會在專案根目錄開一個 Claude，
  把搜尋框的文字交給它；它問清楚、做完、登記好後再開新的 Space。對話用的那個 Space 留在 `Other`，自己關掉。
- 「Open a folder…」選這台的任意資料夾；「New empty space」可以選機器。
- 鍵盤：上下選列，Tab 換按鈕，Enter 執行。沒有符合的 repo 時，Enter 就是「Ask Claude…」。

專案根目錄：Windows 是 `D:\Projects`，不存在時改用 `~\Projects`；macOS 與 Linux 是 `~/Projects`，
表格裡的位置改用 `/`。掃描結果快取起來，下次打開先顯示快取，掃完一台更新一台；沒連線的機器按鈕變淡、不能按。

### 已知限制

- 只 clone 到這台。別台要 clone 時，公開 repo 可以用「Ask Claude…」，私人 repo 還不行（#60）。
- `IM/Gitlab/<群組>/<repo>` 在第四層，不會列出來，用「Open a folder…」開。
- 想在同一台把同一個 repo 開第二個 Space：開空的 Space 再 `cd`。

## worktree-sweep

找出被遺忘的 worktree 並清掉。Space 關掉之後 worktree 還在磁碟上，側邊欄卻看不到它，用這個找回來。

用指令面板的「Clean up worktrees」打開。它會掃專案根目錄（規則同 repo-open）底下每個 repo 的
`git worktree list`，列出所有 linked worktree，沒開 Space 的排前面。

每一列依下面三條判斷能不能刪，全部通過才有「Remove」：

1. **分支已併入** `origin/develop`（沒有就比 `origin/HEAD`）。掃描時不 fetch，按「Fetch & recheck」才 fetch 那個 repo。
2. **沒有未提交的改動，被忽略的檔案只有建置產物**：`node_modules`、`__pycache__`、`.pytest_cache`、`.venv`、`obj`、
   `.ruff_cache`、`.testmondata` 在任何一層都算；`bin`、`dist`、`build` 只有同一層有專案檔（`*.csproj`、`*.fsproj`、`*.vbproj`、`*.sln`、
   `package.json`、`pyproject.toml`、`setup.py`）時才算。其他被忽略的檔案（例如 `.superpowers/sdd/`）都會擋下來。
3. **submodule 乾淨**：沒有只存在本地的 commit，裡面也通過第 2 條。

- 刪除用 `git worktree remove`，**分支保留**。刪除前會重新檢查一次，狀態變了就不刪並更新那一列。
- **開著 Space 的不能在這裡刪**，只有「Open」；要刪就用那個 Space 右鍵的 Remove worktree。
- 「Remove all clean」一次刪掉所有能刪的，按兩下才執行（5 秒內）。
- 資料夾已經不在的顯示「Prune N in `<repo>`」，只清 git 的紀錄，不碰檔案。

快捷鍵自己加到 home 的 `keys.json` 的 `global` 區段，例如（Windows 與 macOS 的預設鍵都沒用到 `ctrl-shift-y`）：

```json
"ctrl-shift-y": "mod.open:worktree-sweep"
```

### 已知限制

- 只做這台電腦，遠端機器的 worktree 不列。
- macOS 驗過；Windows 未驗。

## steward-files

右側 Files 面板，是內建 `files` 0.1.20 的複製版，`steward-main` 的 Files 區塊用它。在**檔案**上按右鍵：

- **Open in center**：用 `steward-viewer` 在目前的 Space 開一個分頁：Markdown 會排版（右上角可切 Source），其他檔案是唯讀的語法高亮，每 5 秒重讀一次。
  同一個檔案已經開著就切過去，不重開；不同資料夾的同名檔案會開成 `README.md (2)`。
- **Copy path**：完整路徑進剪貼簿。
- **Reveal in Finder**／**Reveal in File Explorer**：在檔案管理員裡選取它。檔案在遠端機器時沒有這一項。

焦點在檢視分頁時，面板維持這個 Space 上一次終端機的目錄，不會跳回 Space 的起始資料夾
（Herdr 重啟後第一次就直接點進檢視分頁的話例外，點一下終端機就好）。

基準 commit 是 `chore(steward-files): clone files 0.1.20 unmodified`，合併官方修正的方式同下方「修改內建 mod 或 layout」。

## steward-changes

右側 Changes 面板，是內建 `changes` 0.1.21 的複製版，`steward-main` 的 Changes 區塊用它。左鍵照舊在面板裡預覽；在檔案上按右鍵：

- **Open diff in center**：用 `steward-diff` 在目前的 Space 開一個分頁，左右對照顯示這個檔案未提交的改動
  （工作目錄對 `HEAD`，還沒追蹤的檔案整份算新增），長行換行、不水平捲動，每 5 秒重讀一次。
  同一個檔案的 diff 已經開著就切過去，不重開。
- **Copy path**：完整路徑進剪貼簿。

只整行上色，不標出行內改了哪幾個字；沒有 Uncommitted／Branch 切換。
基準 commit 是 `chore(steward-changes): clone changes 0.1.21 unmodified`，
合併官方修正的方式同下方「修改內建 mod 或 layout」。

## steward-viewer 的 Ask

讀檔案時選一段，按標題列的 **Ask**（排版後的 Markdown、Source、程式碼都可以）：

- 跳到**在這個檔案所在資料夾工作的 agent**，把 `<完整路徑>:<起始行>-<結束行>` 貼進它的輸入框，
  不按 Enter，接著打問題就好。只貼位置不貼原文，agent 會自己去讀那幾行。
- 找 agent 的方式：只看檔案所屬的 git 根目錄之內，取資料夾最接近檔案的 agent，所以 worktree 裡的檔案
  會送給在那個 worktree 的 session。同一層有好幾個時，先選有焦點的，再選最近有動靜的。
- 貼上時會暫時借用剪貼簿，約 1 秒後換回原本的內容。
- 沒有 agent 在那個資料夾時不跳走，位置留在剪貼簿（不還原），右下角提示 `No agent in this folder · quote copied`。

## steward-chat

讓幾家 AI CLI（`claude`、`agy`、`copilot`）針對同一件事輪流討論：某個 feature 或 issue 要怎麼做，或兩個 repo 之間的介面怎麼對齊。
成員全程**唯讀、不上網**。每圈依成員順序各講一次，自動接著下一圈，跑滿圈數上限就停下來，由你裁決；
結束時產生結論與待辦，勾選後才開成 issue。討論不動手實作：結論帶回平常的 session 再做。

用指令面板的「Start a discussion」打開開場表單（沒有預設快捷鍵，要綁用 `steward-settings`）。表單欄位：

- **Topic**：討論主題，也是檔名與分頁名（`💬 <主題>`）。
- **Main repo**：紀錄放在這個 repo 底下，預設是目前 Space 的資料夾。
- **Members**：每位成員是「資料夾 ＋ 來源」，可加多位。單一 repo 就是同一個資料夾配不同來源；
  跨 repo 是不同資料夾。顯示名預設是資料夾名，同名時加來源，例如 `hub-claude`。
- **Rounds**：圈數上限，預設 3。
- **Scribe**：寫結論的成員，預設第一個 Claude 成員。
- **Opening message**：開場白（選填）。
- 表單下方列出這個 repo 的**舊討論**，點一下就打開那場的分頁。

只能選這台電腦上的資料夾。按 Start 後會開一個聊天分頁，並在 herdr-core 用獨立的 terminal 啟動主持程式（`runner.mjs`）。

### 聊天分頁

頂端是主題、第幾圈、狀態、每位成員一個標籤（正在講的有 ●），以及 Copilot 已用的 premium request 數。
在輸入框打字按 Enter 或 Send 就是插話，下一位發言者會讀到；訊息裡的 `@名字` 讓被點名的成員插隊成為下一位
（成員發言觸發的插隊每圈最多 2 次）。各狀態的按鈕：

| 狀態 | 按鈕 |
| --- | --- |
| running | Send、Pause、End |
| paused | Send、Resume、End |
| waiting（跑滿圈數，等你裁決） | Decide、One more round、End without ruling；訊息區下方有「Disagreements」整理 |
| stuck（連續失敗或唯讀警報） | Send、Resume、End；停下的原因顯示在底部 |
| ended | 結論與待辦清單；勾選後按「Open N issue(s)」，開在各項指定的 repo |

Decide 要先在輸入框打一句裁決，會以「Owner 裁決」寫進紀錄並接著產生結論；One more round 把上限加 1。
Pause 是講完目前這位才停。

主持程式把狀態回報給 Herdr：waiting 與 stuck 時該分頁顯示「Needs you」並跳通知。
這要靠主持程式的 terminal 掛在聊天分頁底下，所以 Herdr 重開後要把聊天分頁再打開才收得到。

### 需要

- `node` 在 PATH 上（表單會檢查，找不到會顯示錯誤）。
- 已登入的 `claude`、`agy`、`copilot`（只用到的來源要有）。
- **在 Antigravity 的設定裡關掉「用你的資料訓練模型」。** 紀錄裡有 Claude 的輸出，被拿去訓練會違反 Anthropic 的使用政策。
- Copilot 每發言一次耗用一次 premium request，次數顯示在頂端列。額度照用：3 位成員 × 3 圈就是 9 次呼叫。

### 紀錄

放在主 repo 的 `doc/chat/`：

| 檔案 | 內容 |
| --- | --- |
| `<slug>.md` | 給人讀的紀錄：發言、Owner 裁決、分歧整理、結論、開好的 issue 編號 |
| `<slug>.json` | 狀態，只有主持程式寫 |
| `<slug>.inbox/` | 插話與按鈕指令，一則一檔，主持程式讀完處理 |
| `<slug>.lock` | 一場一個主持程式的鎖 |

這些檔案會出現在 repo 的未提交變更裡，要不要 commit 由你決定。

### 唯讀與限制

- 唯讀與離線靠各家 CLI 的旗標保證，旗標在 `mods/steward-chat/sources.js`：claude 只給 `Read,Grep,Glob`、不載入 MCP 與 hooks；
  agy 用 `--sandbox` 加 deny 規則；copilot 只給 `view`、關掉內建 MCP server，並用獨立的設定資料夾（見下）。
- **Copilot 用自己的空設定資料夾**（`~/.steward-chat/copilot-home`，用 `COPILOT_HOME` 指過去，不動 `~/.copilot`）：
  你的 hooks、MCP 設定與資料夾信任都不會套用；資料夾從不被信任，所以 repo 的 hooks 與 workspace MCP 維持關閉，
  內建 MCP 由 `--disable-builtin-mcps` 關掉。登入不存在這個資料夾，照常可用。每次呼叫前會清掉裡面的 `hooks/` 與信任資料夾設定。
  以上對 Copilot CLI 1.0.124 實測過；agy 的 hooks 與 workspace 設定未檢查。
- 每輪前後比對成員資料夾的 `git status`，有變更（或 agy 用了寫入工具）就整場停在 stuck 並列出路徑。
  成員資料夾不是 git repo 時沒有這道警報，開場會在紀錄裡記一筆 `<成員>: not a git repo, read-only alarm off`。
- 一場討論只有一個主持程式（`.lock` 加每 5 秒一次的心跳）。關掉分頁或 Herdr 時討論可繼續跑；
  主持程式不在了（心跳過期 30 秒）時，再打開聊天分頁會自動從狀態檔接著跑。
- 每位成員一輪最多 15 分鐘，逾時記一筆並換下一位；同一位連續失敗兩次就停在 stuck。
- 只做這台電腦的資料夾。

## 修改內建 mod 或 layout

先用 `herdr-app do mod.clone`（或 `layout.clone`）產生複製版，把**未修改的**副本放進 repo
當第一個 commit，再開始改。之後要合併官方修正時，拿這個 commit 和新的 clone 比對。

`steward-side` 的基準 commit 是 `chore(steward-side): clone sheet-side 0.1.21 unmodified`。
Herdr 升級後要合併：重新 `mod.clone` 一份新的 `sheet-side`，和基準 commit 比出官方改了什麼，
套到 `mods/steward-side/`，再提交一個新的未修改基準方便下次比對。
`spaces.js` 的 `placed`、`grouped`、`row`、`notices` 是自己寫的（取代官方的 `ordered` 與依機器分組），官方改到那幾段時要自己對。
