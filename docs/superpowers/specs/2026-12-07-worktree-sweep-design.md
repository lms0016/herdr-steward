# worktree-sweep：找出並清掉被遺忘的 worktree

## 目的

使用者用 issue-start、Herdr 的「New worktree」或 superpowers 的 worktree skill 建了很多 worktree。
Space 關掉之後 worktree 還留在磁碟上，**側邊欄只列開著的 Space，所以它從此看不見**，
久了就忘記刪，一直累積下去（使用者原話：「有些可能是我關掉了但是我忘記刪除，長久累積下來的」）。

Herdr 內建的「Remove worktree」（Space 右鍵）只能刪**開著 Space 的那一個**，
而且不檢查使用者最在意的兩件事：分支有沒有已經併入，以及被忽略的檔案裡有沒有只存在那裡的東西。

所以這個 mod 做的是**找出來**，再**只讓確定安全的一鍵刪掉**。

## 目標

- 列出這台電腦上所有 repo 的 linked worktree，**有沒有開著 Space 都列**，沒開的排前面。
- 每一列依使用者全域 `CLAUDE.md`「刪除前先確認」的三條規則判斷能不能刪，
  能刪的給 Remove，不能刪的寫出卡在哪。
- 一次刪完所有能刪的（Remove all clean）。

## 非目標

- 遠端機器（`machines()`）上的 worktree。只處理這台電腦。
- 刪分支。分支一律保留（使用者的分支規範：合併後不刪）。
- 自動把被忽略的檔案複製回主 repo。卡住的交給使用者自己處理。
- 定期在背景掃描或主動提醒（見「之後再做」）。

## 反目標（做出來也算失敗的情況）

- **刪掉了只存在那個 worktree 裡的東西。** 寧可誤判成「卡住」，也不能誤判成「可刪」。
- **變成第二個繞過檢查的刪除入口。** 卡住的列在這裡沒有任何刪除按鈕。

## 做法比較

| 做法 | 取捨 | 結果 |
| --- | --- | --- |
| **A. 獨立 overlay mod `worktree-sweep`** | 跟 repo-open、issue-start 同架構（`flow.js` 可用 Node 測試、`main.js` 是對話框）；代價是要記得打開它 | **使用者選這個** |
| B. steward-settings 的一頁 | 不用新入口，但 Settings 是調設定的地方，想清 worktree 時不會想到去那裡找 | 不採用 |
| C. 在 `steward-side` 側邊欄裡灰色顯示 | 最不容易忘；但側邊欄只列開著的 Space，沒開 Space 的 repo 底下的 worktree 照樣看不到，等於沒解決核心問題，還得在背景一直掃 | 不採用 |

## 使用者已決定的部分

### 掃描範圍：專案根目錄下每個 repo（使用者選 B）

不只看 `worktrees.directory`（預設 `~/.herdr/worktrees`），而是從專案根目錄找出每個 clone，
對每個跑 `git worktree list --porcelain`。理由是 worktree 不一定是 Herdr 建的，位置也不一定在那裡。

- 根目錄規則與 clone 掃描**照 repo-open**：Windows 是 `D:\Projects`，不存在時用 `~\Projects`；
  macOS 一律是 `~/Projects`；往下三層找 `.git` **資料夾**（`.git` 是檔案的就是 worktree，本身不算 clone）。
- 只列 linked worktree，主 checkout 不列。
- git 自己記錄、但資料夾已經不在的（`prunable`）也列出來，標成「資料夾已不在」，
  按鈕是「Prune」（`git worktree prune`，只清 git 的紀錄，不碰任何檔案）。
  `prune` 一次清掉整個 repo 的這類紀錄，所以按鈕以 repo 為單位（文字寫`Prune N in <repo>`），
  也**不算進** Remove all clean。**設計者的決定。**

### 能不能刪：三條規則（使用者確認）

每一列依序檢查，**任一條不過就是「卡住」**，並寫出是哪一條、哪些檔案或 submodule：

1. **分支已併入。** 跟 `origin/develop` 比；repo 沒有 `origin/develop` 時，跟 `origin/HEAD` 指向的遠端預設分支比。
   用 `git merge-base --is-ancestor <worktree HEAD> <base>`。
   - **不在掃描時 fetch**（掃幾十個 repo 時每個都 fetch 太慢）。畫面註明「依上次 fetch」，
     每一列有「Fetch 再檢查」：對那個 repo 跑 `git fetch origin`，再重新判斷那個 repo 的所有 worktree。
   - detached HEAD 的 worktree 也用它的 HEAD commit 判斷。
   - **還沒有任何 commit 的 worktree（HEAD 就等於 base）也算已併入、可刪**（使用者選的）：
     刪掉不會損失任何東西，分支保留，要做的時候 issue-start 會從同名分支重建。
2. **沒有未提交的改動，被忽略的檔案只有建置產物。**
   `git status --porcelain --ignored` 的輸出裡，`??` 或任何已追蹤檔的改動都算卡住；
   `!!` 的路徑依下列規則判斷是不是建置產物，其餘都算卡住（使用者選的分法）：
   - **名稱不會誤會的，在任何一層都算**：`node_modules/`、`__pycache__/`、`.pytest_cache/`、`.venv/`、`obj/`、
     `.ruff_cache/`、`.testmondata`（2026-12-08 使用者加入：ruff 與 pytest-testmon 的快取，下次執行會重建）。
   - **容易撞名的，只有同一層有專案檔時才算**：`bin/`、`dist/`、`build/`。
     專案檔是 `*.csproj`、`*.fsproj`、`*.vbproj`、`*.sln`、`package.json`、`pyproject.toml`、`setup.py`。
     例如 `src/App/bin/` 旁邊有 `src/App/App.csproj` 才算；`notes/dist/` 旁邊沒有專案檔，就算卡住。
   - `git status --ignored` 可能只回報一個資料夾（`!! node_modules/`）或資料夾裡個別的檔案，兩種都要能判斷：
     看路徑裡的每一段，只要有一段符合上面的規則，它和它底下的東西就算建置產物。
   卡住時列出那些路徑（最多前幾個加「還有 N 個」），例如 `.superpowers/sdd/…`。
3. **submodule 乾淨。** 每個 submodule 都要通過：
   - 沒有 commit 只存在本地：照內建 worktree mod 的 `submodules()`（`rev-list --all --not --remotes`，
     superproject 釘住的 commit 也算安全）。**設計者的決定**：直接照抄內建的判斷，不另訂一套。
   - 在 submodule 裡也跑一次第 2 條（未提交改動、被忽略的檔案），因為 superproject 的
     `status --ignored` 不會往下看 submodule，而刪除時的 `--force` 會把它們一起刪掉。**設計者的決定。**

另外兩種情況也算卡住：worktree 被 `git worktree lock` 鎖住（顯示鎖的原因），
以及任何一個檢查的 git 指令失敗（顯示錯誤，不當成可刪）。

### 刪除（使用者確認）

- **開著 Space 的 worktree 在這裡不能刪，只有「Open」**（切過去）。**設計者的決定**，理由：
  這個 mod 找的是「被遺忘的」，開著的不算；開著的本來就能用內建 Remove 刪；
  批次刪除也就不會一次關掉好幾個正在跑 agent 的 Space。三條規則照樣顯示結果，只是不給刪除按鈕。
- 沒開 Space、三條都過的列有「Remove」；標題列有「Remove all clean」，一次刪掉這些，刪之前用 `confirm` mod 問一次（列出幾個）。
- 刪除前**重新跑一次該列的三條檢查**；結果跟畫面上的不一樣時不刪，更新那一列並說明（同內建 mod 的「It changed since this opened」）。
- 刪除前重新檢查時也確認它仍然沒有開著 Space（使用者可能剛好開了），開著就不刪。
- 一律 `git worktree remove <path>`（在主 checkout 執行）。有 submodule 時 git 會拒絕，這時才加 `--force`
  （第 3 條已確認 submodule 乾淨）。**不用 `rm -rf`。分支保留。**
- 卡住的列沒有刪除按鈕，只有「Open」：已有 Space 就切過去，沒有就開一個新 Space。
  使用者處理完之後，用內建的 Remove worktree 刪，或回來重新掃描。

### 入口

- 指令面板的「Clean up worktrees」（`mod.json` 的 command）。
- 快捷鍵不在 repo 裡（`keys.json` 不歸 repo 管），README 寫建議的鍵，由使用者自己加。

## 畫面

```text
Clean up worktrees                              /Users/alan/Projects · as of last fetch
[ Remove all clean (3) ]                                                   [ Rescan ]

No space
 ● herdr-steward   fix/24-keys-snapshot-per-platform   2h     merged      [ Remove ]
 ● StorageTestAgent feat/123-foo                        3w     not merged  [ Open ] [ Fetch & recheck ]
     branch not in origin/develop
 ● agent-fleet     docs/x                               5d     ignored files [ Open ]
     .superpowers/sdd/plan-a/ledger.md, …and 2 more
 ○ DragonLite      (folder missing)                                        [ Prune ]
Open as a space
 ● herdr-steward   feat/worktree-sweep                  now    not merged  [ Open ]
```

每一列：repo 名、分支（detached 顯示短 hash）、最後一次 commit 距今多久、狀態、按鈕；
卡住的下面多一行原因。打開時先顯示上次的快取（`shared`），再在背景重新掃描。

## 程式結構

照 repo-open 的分法：

| 檔案 | 內容 |
| --- | --- |
| `mods/worktree-sweep/rules.js` | 純函式：解析 `worktree list --porcelain`、`status --porcelain --ignored`，判斷建置產物、整理三條檢查的結果。沒有 `herdr` import |
| `mods/worktree-sweep/flow.js` | 所有副作用都透過 `io`（`exec`、`run`、`platform`、`home`、`spaces`…），Node 測試用假的 `io` 驅動 |
| `mods/worktree-sweep/main.js` | 對話框 |
| `tests/worktree-sweep-*.test.js` | 單元測試，加上 macOS 上用真的 `git` 建暫存 repo 與 worktree 的整合測試 |

找 clone 的掃描（`findRoot`、`scan` 的 pwsh 與 sh 兩版）**從 repo-open 複製**（mod 不能 import 別的 mod 資料夾），
加一個測試比對兩份行為一致，同 `steward-status/github.js` ↔ `issue-start/naming.js` 的慣例。

平台分流照 PR #22 的慣例：`window()?.platform`，Windows 的檔案操作走 `pwsh`，macOS 走 `/bin/sh`。
這個 mod 主要只跑 `git`，所以平台差異只在找 clone 那一段和路徑分隔符號。

## 之後再做（v1 不做）

- 狀態列提示：有可刪的 worktree 時顯示「3 worktrees to clean」，點一下打開這個對話框。
  理由：A 的代價是要記得打開它，這個提示就是補那一塊。等 v1 用一陣子、確認判斷可靠再加。

## 留給實作者決定的

- 掃描的並行度（一次跑幾個 repo 的 git）。
- 原因列的文字與截斷長度、時間的顯示格式（沿用 repo-open 的 `ago`）。
- 快取的格式。
