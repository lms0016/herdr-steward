# herdr-steward

Herdr 桌面版個人客製化的**唯一來源**。裝 mod、改 layout、改介面都在這個 repo 做，
再用 `scripts/deploy.*` 部署到 Herdr 的 home；不要直接在 home 裡改了就算數。

## 動手前

1. **讀目標 home 的 `AGENTS.md`**（例如 `~/.config/herdr-admin/AGENTS.md`）。
   它每次啟動由 Herdr 依當前版本重寫，API、指令、規則以它為準，不要憑記憶。
   mod 的型別看同一個資料夾的 `herdr.d.ts`、`gpui-kit.d.ts`。
2. **確認要部署到哪個 home。** 這台有兩個獨立的 home：

   | 入口 | home |
   | --- | --- |
   | 桌面捷徑 `Herdr Admin`（提權） | `~/.config/herdr-admin`，`deploy.ps1` 的預設 |
   | 開始選單 `Herdr` | `~/.config/herdr-app` |

   macOS 沒有 Admin 版，只有 `~/.config/herdr-app`，用 `bash scripts/deploy.sh` 部署。
   mod 要分平台時看 `window()?.platform`；Windows 走 `pwsh`，macOS 走 `/bin/sh`。

   `herdr-app status`、`shot`、`do` 依 `$HERDR_APP_HOME` 決定連哪個視窗，沒設就連一般版。
   Admin 視窗裡開的 shell **不會**自動帶這個變數，操作 Admin 前先
   `export HERDR_APP_HOME="$HOME/.config/herdr-admin"`（PowerShell 用 `$env:HERDR_APP_HOME`）。

## 流程

1. 在 repo 的 `mods/<name>/` 或 `layouts/` 改。
2. **開發中只部署到一般版**：`pwsh -File scripts/deploy.ps1 -AppHome $HOME\.config\herdr-app`。
   Admin 是使用者日常在用的視窗，點畫面、切 layout、開關 overlay 都在一般版做，
   `herdr-app do`／`shot` 不設 `HERDR_APP_HOME` 就是連一般版。
3. `herdr-app check <home>/mods/<name>` 必須通過；再看 `herdr-app status` 有沒有錯誤，
   需要時用 `herdr-app shot` 看畫面。
4. **PR 合併進 `develop` 後，同步到 Admin**：在主 checkout（`develop`、已 pull）跑
   `pwsh -File scripts/deploy.ps1`，再設 `HERDR_APP_HOME` 對 Admin 跑 `check` 與 `status`。
   不要從主題分支或 worktree 部署到 Admin。跟權限有關的行為（例如 `icacls`）只有這一步驗得到。
5. 對 repo 路徑跑 `check` 會產生 `gpui-kit.d.ts` 與 `jsconfig.json`，已被 `.gitignore` 排除。

## 規則

- **Herdr 內建的 mod 與 layout 不改。** 要改先 `herdr-app do mod.clone` / `layout.clone`，
  把**未修改的複製版**原樣放進 repo 當第一個 commit，再改。這個 commit 是之後合併官方修正的基準。
- **裝別人的 mod 或 layout**：照 `AGENTS.md` 的「Layouts and mods other people made」流程，
  但複製進 repo 的 `mods/`、`layouts/`，不是 home。寫入前先告訴使用者它會不會連網、
  跑程式（`exec`、`hc`）、讀自己資料夾以外的檔案。
- **`keys.json`、`settings.json` 不在管理範圍**，部署腳本不碰。要改就直接改 home，
  並告訴使用者這份改動沒有進 repo。Windows 的兩個 home 鍵位保持一致，改一邊就照改另一邊。
- 部署腳本只新增與覆寫，不刪除。從 repo 移除 mod 時，要另外列出 home 裡要刪的資料夾，
  給使用者確認。
