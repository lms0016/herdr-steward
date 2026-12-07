# issue-start：從 issue 清單一鍵開始處理

## 目的

使用者目前開始處理一個 issue 要三個手動步驟：

1. 在主視窗問 agent「有哪些 issue」
2. 對該 repo 的 Space 按右鍵 → New worktree，取名 `issue-N`
3. 在新 worktree Space 開 agent，打字請它分析 issue #N

issue-start 把三步縮成一步：按快捷鍵 → 看到當下 Space 那個 repo 的 open issue 清單 → 選一個 →
worktree、Space、agent 與第一句話一次就位。

## 目標

- 不必先問 agent 就看得到 issue 清單（Herdr 自己跑 `gh`）。
- 選一個 issue 之後不再需要任何輸入。
- 分支名一開始就符合使用者的分支規範（`<type>/<slug>`）。
- 同一個 issue 再選一次，切到既有的 worktree Space，不重建。

## 非目標

- **不改 layout、不 clone 內建 mod**（使用者選了做法 A）。之後若要掛到 Space 右鍵選單或右側面板，另案處理。
- 不建立、編輯、關閉 issue；只讀清單。
- 不支援遠端機器的 Space（只做 Windows、本機）。聚焦的 Space 在別台機器時顯示錯誤即可。
- 不刪 worktree（內建 Remove worktree 已經能做）。

## 做法比較

| 做法 | 內容 | 取捨 |
| --- | --- | --- |
| **A. 快捷鍵／指令面板跳出清單（採用）** | 獨立 mod，overlay 對話框 | 不 clone，Herdr 更新不受影響；要記得按快捷鍵 |
| B. Space 右鍵 → Issues… | clone `main` ＋ `sheet-side` 加選單項目 | 最貼近現有手勢；每次 Herdr 更新側欄要合併官方修正 |
| C. 右側常駐 Issues 面板 | clone `main` ＋ `sheet-tabs` 加面板 | 一直看得到；工作量最大 |

採用 A：三者核心邏輯（列 issue、選帳號、建 worktree、開 agent）相同，先用 A 驗證流程，
用順了再決定要不要升級成 B 或 C，把 clone 的維護成本往後延。

## 使用者已決定的部分

- **觸發**：快捷鍵，加上指令面板項目（`mod.json` 的 `palette`）。
- **repo**：當下聚焦的 Space 所在的 git repo（等同在那個 Space 按右鍵）。
- **分支名**：`<type>/<N>-<slug>`，例如 `docs/2-verify-deploy-sh-on-a-real-mac`。
  - type 由 label 對應：`bug`→`fix`、`enhancement`→`feat`、`documentation`→`docs`，其他或沒有 label→`chore`。
    多個 label 符合時依上列順序取第一個。
  - slug 由標題產生：小寫、非 `[a-z0-9]` 連續字元換成單一 `-`、去頭尾 `-`。
  - 標題產生不出 slug（例如全中文）時用 `<type>/issue-N`。
- **agent**：`claude`。第一句話：「分析 issue #N：先讀 issue 內容和相關程式碼，提出做法，先不要動手改。」
- **已存在時**：該 issue 已有 worktree → 切到對應 Space，不重建、不再送第一句話。
  沒有 Space 就為它開一個，裡面跑 `claude` 但不帶第一句話。（我的裁決：沿用處理中的工作，
  要不要重新分析由使用者自己說。）

## 行為

1. 開啟時讀 `focused()` 的 Space，用與內建 `worktree` 相同的方式找出 repo 根目錄
   （Space 第一個有 `cwd` 的 terminal，否則 Space 的 `folder`；`git rev-parse --show-toplevel`）。
   如果 Space 本身就是 linked worktree，用主 checkout（`git rev-parse --git-common-dir` 的上一層）當 repo。
2. 讀 `git remote get-url origin`，決定 `gh` 帳號：
   - owner 是 `Intelligent-Memory-Limited` 或 host 別名 `github-im` → `IM-AlanLin`
   - owner 是 `lms0016` → `lms0016`
   - 其他（含非 GitHub）→ 顯示「這個 repo 不是 GitHub，或帳號對應不到」，不列清單。
3. 指定帳號：`exec` 沒有 `env` 參數，所以每次 `gh` 呼叫都包在一個 `pwsh` 裡，
   在 shell **內部**取 token：
   `pwsh -NoProfile -Command '$env:GH_TOKEN = gh auth token -u <帳號>; gh issue list ...'`。
   token 不出現在任何命令列上（2026-12-07 在本 repo 驗過可列出 #2）。
   **不用 `gh auth switch`**（全域狀態，會影響其他 session）。帳號名來自上一步的固定對應，不含使用者輸入，
   但組 `-Command` 字串時其餘參數仍要正確跳脫。（我的裁決）
4. 列清單：`gh issue list --state open --limit 100 --json number,title,labels`，在 repo 目錄執行。
   對話框顯示 `#N 標題 [labels]`，可輸入文字過濾，方向鍵＋Enter 或滑鼠點選，Esc 關閉。
5. 選定後：
   - 算出分支名（見上）與 worktree 路徑 `<worktrees.directory>/<repo>/<分支名的資料夾形式>`，
     規則與內建 `worktree` 相同（讀 `settings.json` 的 `worktrees.directory`，預設 `~/.herdr/worktrees`；
     資料夾名把分支裡的 `/` 等字元換成 `-`），使兩邊建的 worktree 放在同一處。
   - **依 issue 編號判斷是否已存在**（我的裁決）：`git worktree list --porcelain` 裡分支名符合
     `<任意>/N-<任意>`、`<任意>/issue-N` 或 `issue-N` 的 worktree 就算這個 issue 的。
     理由：標題或 label 改了會算出不同分支名；使用者手動建的 `issue-N` 也要認得。
     恰好一個 → 走「已存在」路徑；超過一個 → 對話框列出這幾個路徑並顯示錯誤，不自動選。
   - 本機分支（非 worktree）也用同樣規則找：恰好一個 → `git worktree add <path> <該分支>`。
   - 都沒有 → 先 `git fetch origin`，再 `git worktree add -b <branch> <path> origin/develop`；
     沒有 `origin/develop` 就用 `origin/HEAD`。git 指令一律在主 checkout 執行。
     fetch 失敗就顯示錯誤、不建立。（我的裁決，依使用者的分支規範「主題分支從 `develop` 切出」；
     不用 HEAD，因為主 checkout 可能停在別的功能分支，本機 `develop` 也常落後遠端。）
   - `run("space.new", { folder: path, argv: ["claude"], task: <第一句話> })`。Space 不命名，
     讓內建側欄照常把它歸在 repo 底下。
6. 任何一步失敗：對話框內顯示錯誤文字（`gh`／`git` 的 stderr），不關閉、不留半套狀態以外的東西
   （`git worktree add` 失敗就不開 Space）。

## 限制

- `gh` 必須已登入對應帳號。沒登入時顯示 `gh` 的錯誤，請使用者用 `! gh auth login` 處理。
- `exec` 需要能找到 `gh.exe` 與 `git.exe`（PATH）。
- 快捷鍵寫在 home 的 `keys.json`，不在 repo（照 AGENTS.md 規則），部署時要告訴使用者。

## 留給實作者

- mod 名稱暫定 `issue-start`；overlay 尺寸、對話框外觀參考內建 `worktree`／`picker`，但程式自己寫。
- 快捷鍵選一個沒被占用的（查兩個 home 的 `keys.json`），交付時告訴使用者。
- 純函式（分支名產生、帳號對應、資料夾名）抽到獨立檔，用 node 測試，比照 pinpoint 的 `format.js`。
- 驗證：`herdr-app check`，加上在 Admin home 實際跑一次（本 repo 的 #2 或建一個測試 issue）。
- 部署到 Admin home（`deploy.ps1` 預設，pinpoint 也在那裡）；一般版 home 等使用者要時再裝。（我的裁決）
