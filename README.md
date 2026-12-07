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

部署後按 `Ctrl+Shift+L`（macOS 是 `Cmd+Shift+L`）切到 `my-main`。

- 只寫入 repo 裡 `mods/`、`layouts/` 的檔案，內容不同時先備份到 `~/.herdr-steward-backup/`。
- 不會刪除 home 裡的檔案：從 repo 移除的 mod，要自己到 home 刪掉。
- `settings.json`、`keys.json` 不在管理範圍內。

## 內容

| 路徑 | 內容 |
| --- | --- |
| `admin/start-admin.ps1` | 僅 Windows。桌面捷徑「Herdr Admin」的啟動腳本：提權視窗，使用獨立的 core 與設定資料夾 |
| `mods/file-viewer/` | 在視窗中間的 tab 閱讀檔案；Markdown 可切換排版預覽與原始碼，要框選複製請用原始碼 |
| `mods/diff-viewer/` | 在視窗中間的 tab 左右對照單一檔案的未提交變更，或它相對 base 分支的變更，長行會換行 |
| `mods/my-files/`、`mods/my-changes/` | 內建 Files、Changes 的複製版，點檔案會開到中間 |
| `layouts/my-main.json` | 內建 `main` 的複製版，右側面板改用上面兩個 mod |

## 跟上官方更新

複製版不會跟著 Herdr 更新，各複製版的 `mod.json` 有記錄來源版本（`cloned_from`）。
要合併官方修正時，用 `herdr-app do mod.clone` 產生新版副本，再對照
`git log -- mods/my-files` 第一個 commit（未修改的原版）與目前版本的差異。
