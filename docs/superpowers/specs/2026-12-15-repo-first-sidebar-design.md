# 側邊欄改以 repo 為主，`+` 選單可選機器

## 目的

使用者接了四台 machine（`c3`、`c3-admin`、`home`、`local`）之後，側邊欄依機器分組，
沒有開 space 的機器仍佔兩行（標題與「New space there」），同一個 repo 也散在各台底下。

使用者找的是「哪個專案」，機器只是它的屬性。改成：

- 側邊欄依資料夾階層列出**已經開的** space，機器變成標籤。
- 按 `+` 看到完整的 repo 樹，選 repo 再選要開在哪台。

## 裁決與提案

使用者裁決（2026-12-15）：

- 側邊欄只顯示最外層資料夾的標題，`SFT-Flash` 這層不顯示標題，但排序照它。
- 不能拖曳，順序由資料夾決定。
- 遠端第一版不做 clone，只開已經有的 repo。
- 改現有的 `steward-side` 與 `repo-open`，不另寫新側邊欄。
- 貼網址可以 clone 別人的 repo。
- 開新專案時開一個 Claude session 來問，不做表單，因為還包含更新 `repos-tree.md` 等事。
- 從選單 clone 完，開 Claude 更新 `repos-tree.md`。
- 快捷鍵不處理：使用者沒有在用 `alt-1`～`alt-9`。

設計者的提案（使用者要求把「可以請 Claude 幫忙」列入考量後提出，待確認）：
貼網址 clone 與開新專案合成同一個「Ask Claude…」，見「哪些交給 Claude」。

## 非目標

- 選單自己做遠端 clone、在遠端建新專案。
- mod 自己讀寫 vault 的 `repos-tree.md`。選單一律現場掃描，更新由 Claude session 做。
- 讓 `alt-1`～`alt-9`、上一個／下一個 space 照畫面順序。它們維持 Herdr 的順序，寫進 README 的已知限制。
- 掃描第四層以下的 repo（`IM/Gitlab/<群組>/<repo>`）。要開時用「Open a folder…」。
- 改 Agents 列表與左下角的機器選單。

## 反目標（做了也算失敗）

- 某台連不上，造成側邊欄或選單整個不能用。
- 已經認得的 space 在等 git 回答時先掉到「Other」，再跳回正確的資料夾。
- 已開的 space 因為判斷不出資料夾而從側邊欄消失。

## 已驗證的前提（2026-12-15）

| 前提 | 結果 |
| --- | --- |
| 遠端掃描的時間 | `c3`／`c3-admin` 各 43 個、1.2～2.2 秒；`home` 69 個、不到 1 秒 |
| `home` 的根目錄 | `~/Projects` 是 symlink。`find "$HOME/Projects"` 掃到 0 個，結尾加 `/` 才掃得到 |
| `home` 上 git 回的路徑 | `/mount/seagate/Projects/…`，不在 `~/Projects` 底下，所以不能用根目錄字串比對 |
| `c3` 與 `c3-admin` | 同一台、同一份 repo，差別只在權限 |
| space 登記的 `folder` | 不可靠：`cicada` 這個 space 登記的是 `StorageTestAgent` |
| worktree 的位置 | 在 `~/.herdr/worktrees/`，要靠 `--git-common-dir` 找回主 checkout |
| 現有選單的清單 | 只列 GitHub 帳號看得到的 repo，OSS 那類已 clone 的 repo 多數不會出現 |
| space 順序 | Herdr 固定本機在前、其他機器照名稱，`space.move` 只能在同一台內 |
| `alt-1`～`alt-9` | 兩個 Windows home 都綁 `space.select:N`，照 Herdr 的順序，不是畫面順序 |

| 開 space 時帶 Claude 的開場訊息 | 可行，`issue-start` 的 `startIssue` 已經在用 `space.new { argv, task }` |
| 遠端能不能 clone | 公開 repo 走 HTTPS：`c3`、`c3-admin`、`home` 都可以。私人 repo 走 SSH：`c3` 30 秒沒有回應（推測在等 1Password 核准），`home` 被拒（ssh-agent 裡沒有金鑰） |
| 遠端有沒有 Claude | `c3` 有；`home` 用 `hc exec` 找不到 `claude` |
| 在本機 `D:\Projects` 開 Claude | 這個資料夾已經按過信任 |

未驗證：機器斷線時 `spaces()` 還列不列它的 space。

## 做法比較

| 做法 | 取捨 |
| --- | --- |
| **改 `steward-side` 與 `repo-open`，分組邏輯獨立成新檔（使用者選這個）** | 沿用 git 狀態、右鍵選單、clone 流程；合併官方 `sheet-side` 更新時，`grouped` 與 `ordered` 要自己對 |
| 另寫全新側邊欄 | 不必合併官方更新，但現有功能要重寫，官方修正也拿不到 |
| 只藏起沒有 space 的機器 | 改動最小，但 repo 仍散在各台，也不能先選 repo 再選機器 |

## 哪些交給 Claude

原則：**答案固定、常按的由選單直接做；要判斷、要問人、要寫 vault 的交給 Claude。**

| 由選單做 | 交給 Claude |
| --- | --- |
| 列 repo、掃描、開 space、切換 | 開新專案 |
| clone GitHub 清單裡的 repo（位置有固定規則） | clone 清單以外的 repo：放哪裡要判斷 |
| 顯示機器狀態、重新連線 | clone 或建立後更新 `repos-tree.md` |
| | 選單沒做的少見情況，例如 clone 到別台、開第四層的 Gitlab repo |

清單以外的 repo 不由選單 clone 後直接在裡面開 Claude，另一個理由是安全：那是別人的程式，
裡面的 `CLAUDE.md` 或設定可能影響自動開始工作的 Claude。所以 Claude 一律從 `Projects` 根目錄開始。

## 側邊欄

```text
Spaces                                +
IM
  ■ Module-SPD-Tool
  ■ StorageTestAgent        develop ↓10
     ⑂ fix-552-emmc-wear…
  ■ StorageTestHub              develop
SideProjects
  ■ agent-fleet
  ■ herdr-steward
       This computer            develop
       local                    develop
Other
  ■ Projects                         c3
─────────────────────────────────────
home                        needs login
```

### 每個 space 屬於哪裡

1. 位置用第一個終端機的即時資料夾（現有的 `spaceLocations`），沒有才用 `space.folder`。
2. 有 git 資訊時，改用 `--git-common-dir` 所屬的主 checkout 路徑，worktree 因此跟著主 repo。
3. 在路徑中找第一個名為 `Projects` 的資料夾（不分大小寫、斜線方向），後面那段是**相對路徑**，
   例如 `IM/SFT-Flash/StorageTestAgent`。相對路徑的第一段是標題。
4. 找不到 `Projects`，或相對路徑不足兩段（例如 `Projects` 本身），歸到「Other」。

第 1 步就足以算出標題的 space 立即顯示，不等 git；還不是 git repo 的新資料夾也因此有正確位置。
worktree 的路徑裡沒有 `Projects`，一定要等 git，所以（設計者的決定）：

- 每個位置（機器＋資料夾）解析出的主 checkout 路徑存進 `localStorage`，重開 Herdr 或切 layout 後直接沿用。
- git 還沒回答或機器連不上時，用記住的結果；沒有記錄就讓 space 留在它原本的位置。
- 「還不知道」與「git 說不是 repo」要分開存，只有後者才清掉記錄。現有的 `check` 兩者都存 `null`。
- 從沒見過又算不出來的，等 1.5 秒後放「Other」，git 回答後再移過去。這是唯一允許的跳動。

終端機 `cd` 到別的 repo 時，space 跟著換位置，與現在名稱和分支的行為一致。

### 排列與合併

- 標題照名稱排、「Other」固定最後。標題內照相對路徑排，再照機器（本機在前）、Herdr 的順序排。
  比較時不分大小寫。
- 沒有 space 的標題不顯示。標題可收合，狀態存 `localStorage`，換新的鍵，不沿用機器的收合狀態。
- 同一個 repo 的 space 分布在兩台以上時，顯示一行 repo 名稱（不能點選），底下每個 space 一行，
  標機器名；space 另外取過名字時一併顯示。worktree 縮在自己那台底下。
- 只在一台時維持現在的一行。不在本機時，右邊標機器名。同一台開兩次就是兩行。
- 同一個 repo 的判斷用相對路徑（不分大小寫）。不同位置的同名 repo 視為不同。
- 拿掉拖曳，也拿掉 `ordered` 裡自動呼叫的 `space.move`：畫面順序自己算，不再改寫 Herdr 的順序。
- 收成窄欄時不顯示標題文字，標題之間用細線隔開；每個圖示的 tooltip 帶機器名。

### 機器狀態

機器連線正常時不顯示。以下狀況在清單底部各佔一行，並保留現有的處理按鈕：
斷線、需要登入、重建過要重新連線、登出會停止 agent 的警告、layout 還在載入。

## `+` 選單

```text
[ Search, paste a git URL, or describe a new project…      ]

IM/SFT-Flash
  StorageTestAgent   [This computer] [local] [c3] [c3-admin] [home]
OSS
  yazi               [This computer] [local] [c3] [c3-admin] [home]
SideProjects
  herdr-steward      [This computer] [local] [c3] [c3-admin]
  peach              [home]  [Clone here]
Not cloned yet
  lms0016/foo        3d      [Clone here]
──────────────────────────────────────────────────────────
✦ Ask Claude…
📁 Open a folder…
＋ New empty space   [This computer] [local] [c3] [c3-admin] [home]
```

### 清單

- 每台各自掃描 `Projects` 底下三層內的 `.git` 資料夾，平行進行，以相對路徑合併。
  Windows 的根目錄照現有規則（`D:\Projects`，沒有就用 `~\Projects`），其他平台是 `~/Projects/`。
- 掃到的全部列出，包含不在 GitHub 清單裡的（OSS、沒有 remote 的）。掃描結果同時記相對路徑與 `origin`。
- GitHub 清單照舊用兩個帳號查，以 `origin` 對應。任何一台都沒有的，列在最後一段。
- 「Clone here」只在本機沒有這個 repo 時出現：相對路徑與 `origin` 在本機都找不到，
  而且它在 GitHub 清單裡。其他的（例如只有 `home` 有的 OSS）改顯示「Ask Claude」，把 `origin` 與相對路徑帶過去。
- 先顯示上次的快取，掃完一台更新一台。某台失敗時保留它上次的結果並顯示一行錯誤。
- 沒連線的機器不掃，按鈕變淡、不能按。

### 操作

- 點機器按鈕：那台已經有 space 在這個 repo 的主 checkout 就切過去，否則開新的。
  判斷用即時位置，不用 `space.folder`。
- 打字搜尋後按 Enter：開在 This computer；本機沒有這個 repo 時，等同按那一列的「Clone here」或「Ask Claude」。
  沒有符合的 repo 時，反白移到最下面的「Ask Claude…」，按 Enter 就交給 Claude。
  This computer 指目前視窗自己的那一份，在 Admin 視窗就是提權的。
- 貼上的網址對得到已有的 repo 時，直接列出那個 repo。
- Clone 只在本機，流程照現有的。位置與網址（設計者的決定）：
  - 別台已經有的，clone 到**相同的相對路徑**，兩台才會合成同一列。
  - 任何一台都沒有的，照現有的擁有者規則；公司 repo 沒有「Clone here」，改成「Ask Claude」，由 Claude 查 `repos-tree.md` 決定位置，
    判斷不出來才問（2026-12-15 試用後使用者裁決：不要自己選組）。
  - 網址一律照現有規則依擁有者重組，不直接用別台的 `origin`，因為它可能寫著只有那台才有的 SSH 別名。

### Clone 之後

照現有流程開 space，但帶 Claude 的開場訊息：說明剛 clone 了哪個 repo、在哪裡，請它更新
`repos-tree.md`。只點已經有的 repo 時不開 Claude，維持現在的行為。

### Ask Claude…

在本機的 `Projects` 根目錄開一個 space，啟動 Claude 並帶開場訊息，選單隨即關閉。不做表單，
搜尋框的文字原樣帶進訊息。訊息請 Claude：

1. 判斷這是要 clone、開新專案，還是別的事。不清楚的先問，例如名稱、放哪個資料夾、要不要建 GitHub repo。
   別人的 repo 預設放 `OSS`，新專案預設放 `SideProjects`。
2. 照全域規範做，並更新 `repos-tree.md`。
3. 視窗是提權的時候，建立的資料夾要把擁有者改回使用者（與現有 clone 流程相同）。
4. 做完用 `herdr-app do space.new` 在目標資料夾開 space。訊息要寫明目前視窗的 home，
   否則從 Admin 開的 session 會開到一般版去。

Claude 一律在本機跑，要動別台時用 `hc exec --on <機器>`。遠端 clone 目前只有公開 repo 走得通，
私人 repo 要先處理那台的 SSH 金鑰，訊息裡寫明這個限制，免得它反覆嘗試。

這個對話用的 space 會留在「Other」，由使用者自己關掉。

## 使用情景

| 情景 | 結果 |
| --- | --- |
| 開新專案 | 打幾個字說明，按「Ask Claude…」；問清楚、建好、登記好後開新的 space |
| 下載某個 OSS | 貼網址，按「Ask Claude…」；clone 到 `OSS`、登記好後開新的 space |
| clone 自己或公司的 repo | 按「Clone here」，選單直接做完並開 space，裡面的 Claude 負責登記 |
| 自己在終端機 clone 或建資料夾 | 下次按 `+` 就掃得到；要補進 `repos-tree.md` 就按「Ask Claude…」 |
| 用終端機開暫存資料夾 | 出現在「Other」 |
| 關掉某個資料夾底下最後一個 space | 標題一起消失 |
| 在終端機 `cd` 到別的 repo | space 移到那個 repo 的位置 |
| 同一個 repo 在兩台都開著 | 合成一組，各台一行 |
| 某台關機 | 選單裡它的按鈕變淡，側邊欄底部一行顯示狀態，其他照常 |
| 遠端沒有這個 repo | 沒有那台的按鈕；公開 repo 可以請 Claude 代為 clone，私人 repo 要自己先到那台 clone |
| 要開第四層的 Gitlab repo | 本機用「Open a folder…」；遠端請 Claude 開，或先開空的 space 再 `cd` |
| 想在同一台把同一個 repo 開第二次 | 按鈕會切到已開的那個；要第二個就開空的 space 再 `cd` |

## 驗證

- 分組、排序、合併、網址比對、目的地規則、開場訊息寫成不依賴 `herdr` 的純函式，用 Node 測試。
  測試資料包含上面驗到的真實路徑：`/mount/seagate/Projects/…`、`~/.herdr/worktrees/…`、
  大小寫與斜線不同的 Windows 路徑。
- `herdr-app check` 兩個 mod 都要過。
- 在一般版實際點過：開本機、`c3`、`home` 各一個，按「Clone here」，某台斷線，
  「Ask Claude…」各走一次貼網址與開新專案，到新 space 開好為止。
- 合併後同步 Admin，驗兩種方式建立的資料夾擁有者都正確，且「Ask Claude…」的新 space 開在 Admin 視窗。
- macOS 驗掃描、側邊欄與「Ask Claude…」。

## 留給實作者

- overlay 尺寸、按鈕樣式、鍵盤如何移到機器按鈕。
- 快取格式。`worktree-sweep` 若讀到同一份快取或共用規則，要一併確認沒有壞。
- 機器多到一行放不下時的換行方式。
