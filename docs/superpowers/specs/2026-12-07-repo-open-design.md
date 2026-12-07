# repo-open：按 Spaces 的 `+` 從自己的 repo 開 Space

## 目的

`steward-main` 側邊欄的 `+` 目前只會開一個空的新 Space，資料夾跟著焦點終端機。
使用者在一般版試用 herdr-essentials 的 `k-spaces` 後，喜歡它把 `+` 換成選單的做法：

- 列出 GitHub 上看得到的 repo，標出哪些已經 clone 在這台
- 點已 clone 的直接開 Space（已有 Space 開在那裡就切過去）
- 點沒 clone 的先 clone 再開
- 「Open a folder…」用資料夾對話框選任意資料夾開 Space
- 「New empty space」保留原本的行為

但 `k-spaces` 的假設和使用者放 repo 的習慣不合，所以照「別人的 mod 只借概念，程式自己寫」，
做一份符合使用者習慣的版本。

### `k-spaces` 不合的地方（已驗證）

1. **只有一個 repo 資料夾、往下掃兩層。** 使用者在 `D:\Projects` 下依「誰的 repo」分層，
   `IM/SFT-Flash/StorageTestAgent` 這類在第三層，掃兩層會漏。
2. **只用一個 `gh` 帳號。** 這台的 keyring 有 `lms0016`（個人）與 `IM-AlanLin`（公司），
   active 是哪個都只看得到一半。
3. **用 GitHub 給的網址 clone。** 公司 repo 要走 SSH 別名 `github-im`
   （`git@github-im:Intelligent-Memory-Limited/<x>.git`），否則拿錯金鑰。

## 使用者的 repo 習慣（clone 目的地規則）

projects 根目錄在這台是 `D:\Projects`。新 clone 的位置依 repo 的**擁有者**（`owner`）決定，
不看是哪個帳號列出來的（兩個帳號都看得到同一個 repo 時才不會分歧；設計者的決定）：

| 擁有者 | 目的地 | clone 網址 |
| --- | --- | --- |
| `Intelligent-Memory-Limited`、`IM-AlanLin` | `<root>\IM\<組>\<name>`，**clone 前讓使用者點組**（使用者裁決） | `git@github-im:<owner>/<name>.git` |
| `IMSDSTC` | `<root>\SDSTC\<name>` | `git@github.com:IMSDSTC/<name>.git` |
| 其他（`lms0016` 自己的、協作的） | `<root>\SideProjects\<name>` | `git@github.com:<owner>/<name>.git` |

清單用哪個帳號的 token 查只影響「看得到哪些 repo」，不影響目的地與網址。

「組」的候選是 `<root>\IM\` 底下現有的子資料夾，排除 `Gitlab`（內網 GitLab 鏡像）與
`Mail`（郵件歸檔，不放 repo）。目前是 `FAE`、`Playground`、`QRCA`、`SFT-DRAM`、`SFT-Flash`、
`SideProjects`。

已驗證（2026-12-07）：

- `gh api user/repos?affiliation=owner,collaborator,organization_member --paginate` 以
  `lms0016` token 得到 `lms0016` 46、`IMSDSTC` 4、其他協作者 5；以 `IM-AlanLin` token 得到
  `Intelligent-Memory-Limited` 25、`IM-AlanLin` 4。`gh repo list` 不含組織與協作 repo，不要用。
- Herdr 的 `exec` 不能帶環境變數，要切帳號得包一層 PowerShell：
  `$env:GH_TOKEN = (gh auth token -u <帳號>); gh api ...`。

## 目標

- 側邊欄三個 `+` 都打開同一個選單（Spaces 標題旁的、機器列上的、「New space there」）。
- 兩個帳號的 repo 合在同一份清單，標出已 clone 的。
- 已 clone 的判斷涵蓋 `<root>` 下三層內的所有 clone，不論是怎麼 clone 的（網址寫 `github.com`
  或 `github-im` 都算同一個 repo）。
- clone 只需要點：選 repo →（公司 repo 再點組）→ Clone。不用打路徑。
- 開 Space 時若已有 Space 開在同一個資料夾，切過去不重開。

## 非目標

- **遠端機器**：只做 Windows 本機（專案 Facts「只做 Windows」）。遠端機器那一列的 `+`
  與「New space there」維持原本的 `space.new { machine }`，不開選單。
- 不刪 repo、不改 remote、不 fetch／pull 已 clone 的 repo。
- 不處理 `IM/Gitlab/` 的內網 GitLab repo（不在 GitHub 清單裡；要開就用「Open a folder…」）。
- 不做 worktree（`issue-start` 與內建 New worktree 已經涵蓋）。
- 不改 `sheet-side` 其他行為：Spaces 列表、Agents 列表、底部列都維持原樣。

## 反目標（做了也算失敗）

- 公司 repo 被用 `github.com` 網址 clone 下來（推不上去，而且要使用者自己發現）。
- clone 到使用者沒選的位置，或在 `<root>` 根目錄底下直接多出一個資料夾。
- 清單只看到一個帳號的 repo，卻沒有任何提示。
- 側邊欄外觀或 32px 對齊被這次的複製改動弄跑。

## 做法比較

| 做法 | 內容 | 取捨 |
| --- | --- | --- |
| A. 獨立 mod，用快捷鍵開 | 側邊欄 `+` 不動，另綁鍵開選單 | 不用維護複製版；但 `+` 還是舊行為 |
| **B. 複製 `sheet-side`，改三個 `+`（使用者選這個）** | `mod.clone` 成 `steward-side`，未修改版當第一個 commit，再把三處 `run("space.new")` 改成開選單；layout 改指向 `steward-side` | 按 `+` 就是新選單；代價是 `sheet-side` 1384 行要自己合併官方更新 |
| C. layout 裡另放一個 `+` 蓋在原本的上面 | 放棄：layout 區塊不能重疊，會破壞側邊欄對齊 | — |

使用者選 B，理由是要直接按 `+`。

## 設計

### 兩個 mod

1. **`steward-side`**：`herdr-app do mod.clone '{"name":"sheet-side","as":"steward-side"}'` 的產物。
   - 第一個 commit 原樣放入（基準，之後合併官方修正用），commit 訊息註明 `sheet-side` 版本。
   - 第二個 commit 只改三處：`main.js` 的 `sheet-new-space` 按鈕、`spaces.js` 機器列的 `+`
     與「New space there」。本機（`machine` 為 null／`""`）改成開 `repo-open` overlay；
     遠端機器維持 `space.new { machine }`。
   - `layouts/steward-main.json` 裡用 `sheet-side` 的**四個**區塊（`part: top`、`spaces`、`agents`、`foot`）
     的 `content.mod` 全部改成 `steward-side`。同一個 mod 的不同 part 要一起換，避免兩份狀態
     不一致（`top` 會呼叫 `rememberWidth`）。
2. **`repo-open`**：新 mod，只當 overlay 用（`openOverlay({ mod: "repo-open", kind: "popup", ... })`），
   畫面內容見下。

### 選單畫面

```text
┌ Open a space ─────────────────────────────┐
│ [ search…                               ] │
│ ● lms0016/herdr-steward      SideProjects │  ← 已 clone：顯示所在位置
│ ● Intelligent-Memory-Limited/DragonLite   │
│                                  IM\QRCA  │
│ ○ lms0016/new-thing                  3d   │  ← 未 clone：顯示最近 push
│ …                                         │
│ ─ Clone lms0016/new-thing to              │  ← 點未 clone 後出現
│   D:\Projects\SideProjects\new-thing [Clone]
│ ───────────────────────────────────────── │
│ 📁 Open a folder…                          │
│ ＋ New empty space                         │
└───────────────────────────────────────────┘
```

點未 clone 的公司 repo 時，Clone 列上方先出現組的按鈕列，點了才出現 Clone：

```text
│ Group: [FAE] [Playground] [QRCA] [SFT-DRAM] [SFT-Flash] [SideProjects] │
│ ─ Clone Intelligent-Memory-Limited/foo to D:\Projects\IM\SFT-Flash\foo [Clone] │
```

### 行為

- **projects 根目錄**：`D:\Projects`（存在的話），否則 `<home>\Projects`。**不提供 Choose**
  （設計者的決定：換了根目錄，目的地規則的 `IM\`、`SDSTC\` 結構就不一定存在，
  與其多一套「缺分類資料夾怎麼辦」的規則，不如不給換；要開別處的資料夾用「Open a folder…」）。
  `SDSTC\`、`SideProjects\` 不存在時 clone 前自動建立；`IM\` 底下沒有任何組可選時，
  公司 repo 顯示錯誤、不 clone。
- **清單來源**：兩個帳號各跑一次 `gh api user/repos ...`（PowerShell 包 `GH_TOKEN`），
  合併、去重（以小寫 `owner/name` 為鍵），每筆記住是哪個帳號看到的（決定目的地與網址）。
  某個帳號失敗時，清單照樣顯示另一個帳號的，頂端顯示一行錯誤（例如「IM-AlanLin: gh failed」）。
- **已 clone 判斷**：掃 `<root>` 下三層內的 `.git` **資料夾**（`.git` 是檔案的是 worktree，略過），
  讀 `.git/config` 的 `origin` 網址，把 `github.com` 與 `github-im` 都正規化成 `owner/name`。
  結果快取在 `shared("repo-open")`，打開選單時先顯示快取、背景重掃。
- **點已 clone**：已有 Space 的資料夾等於該路徑（不分大小寫、斜線方向）→ `space.select`；
  否則 `space.new { folder }`。關閉選單。
- **點未 clone**：依上表算目的地；目的地已存在就顯示錯誤，不 clone。
  Clone 跑 `git clone <網址> <目的地>`（timeout 10 分鐘），成功後 `space.new { folder }`，
  失敗顯示 stderr 最後一行。clone 期間按鈕顯示 Cloning… 且不可再按。
- **clone 後改擁有者**：從 Herdr Admin（提權）建的資料夾擁有者是 `BUILTIN\Administrators`，
  非提權的 git 會報 dubious ownership（global `safe.directory` 已有一筆
  `claude-statusline-setup`，就是踩過這個）。clone 成功後跑
  `icacls <目的地> /setowner <目前使用者> /T /C /Q`；失敗只顯示警告，Space 照開。
  不改 global `safe.directory`（設計者的決定：不動使用者的 git 設定）。
- **`D:\Projects\IM\repositories.txt` 不更新**（設計者的決定）：那是 `im-manager.sh` 的清單，
  目前只收錄一部分 `github-im` repo，且 `im-manager.sh` 有 Generate 選項可以重新掃描產生。
- **Open a folder…**：`pickFolder`，選了就照「點已 clone」的規則開。
- **New empty space**：`space.new`（等同原本的 `+`）。

### 測試

- 純函式（網址正規化、目的地規則、路徑比對、組候選過濾）放獨立模組，用 Node 單元測試，
  沿用 `steward-status` 等現有 mod 的測試方式。
- ⚠️ Herdr 的 QuickJS 沒有 `structuredClone`，click handler 裡的錯誤**完全無聲** ——
  單元測試全綠不代表在 Herdr 裡能動，部署後要在 Admin 視窗實際點過每一條路徑並截圖。
- `herdr-app check` 兩個 mod 都要過；`steward-side` 改完要截圖確認側邊欄外觀沒變。

## 留給實作者決定

- 清單排序（建議：已 clone 在前、各自依最近 push 排）、搜尋比對方式。
- overlay 尺寸、按鈕樣式（跟著 `sheet-side` 的 theme 用法走）。
- 掃描與 `gh` 的平行化、快取格式。
