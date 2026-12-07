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

目前沒有任何 mod 或 layout。之前的 `file-viewer`、`diff-viewer` 與 Files、Changes、`main`
的複製版已在 2026-12-07 移除，要重新做時從 git 歷史找。

## 修改內建 mod 或 layout

先用 `herdr-app do mod.clone`（或 `layout.clone`）產生複製版，把**未修改的**副本放進 repo
當第一個 commit，再開始改。之後要合併官方修正時，拿這個 commit 和新的 clone 比對。
