# viewer-ask：在 steward-viewer 圈一段，直接問負責那個 repo 的 agent

## 為什麼

使用者用 `steward-viewer` 讀 agent 寫的 spec 與 plan（通常在 worktree 裡），讀到某段想問，
現在得自己複製、切到 agent、貼上、補上「這是哪個檔案第幾行」。
這個功能讓他在 viewer 裡選一段文字、按一下，就跳到該負責的 agent，引用已經在輸入框裡，接著打問題就好。

起點是借 kirinchen/herdr-essentials `k-files` 的「Markdown 預覽與編輯」概念，討論後發現：
Markdown 預覽 `steward-viewer` 已經有了；使用者平常只讀不改，編輯不做。真正要的是「讀到一段就問」。
程式全部自己寫，不參考 herdr-essentials 的原始碼。

## 使用者裁決（2026-12-07）

- 不做編輯、存檔。
- 選取後的做法選 **C：貼進 agent 的輸入框**（不按 Enter），使用者接著打問題。
- **只貼位置（檔案路徑與行號），不貼選到的原文。**
  不選「只複製」（要自己切過去）也不選「在 viewer 裡打問題」（回答還是在 agent 那邊）。
- **送給誰看檔案屬於哪裡，不看 viewer 開在哪個 Space。**
  - agent 叫他讀 worktree 裡的 plan／spec → 送給在那個 worktree 的 session。
  - 他自己開主 repo 的檔案看 → 送給在主 repo（`develop`）的 session。
- 這個檔案的位置沒有任何 agent → **只複製到剪貼簿**並提示，不開新 agent。

## 行為

### 選取與觸發

- 排版後的 Markdown（`TextView.markdown`）與 Source／程式碼（`Editor`）兩種畫面都能選。
- Markdown 排版：`.selectable(true)` + `.on_selection_change`，有選取時在 `s.position` 旁邊
  跳出小按鈕「Ask」（popup overlay 或 viewer 內的浮動元素，由實作者決定）。
- Editor：`EditorState.on` 沒有選取變化事件，所以在 viewer 標題列放一顆「Ask」，
  按下時讀 `selected_range()`；沒有選取就不動作（按鈕可以灰掉）。
- 快捷鍵不做（`keys.json` 不在 repo 管理範圍）。

### 引用的內容

只貼位置，不貼原文（使用者裁決）：一行 `<檔案完整路徑>:<起始行>-<結束行>`，後面加一個空格，
讓使用者接著打問題。單行時寫 `:<行>`。

- 理由：Claude Code 對多行貼上會顯示成 `[Pasted text #N +K lines]` 的佔位字，看不到引用；
  一行位置一定看得到，agent 也能自己讀原檔，不會跟檔案內容不同步。
- 行號從原始檔算：Markdown 排版用 `s.range`（原始 Markdown 的 UTF-16 offset），
  Editor 用 `selected_range()`；兩者都是對 viewer 讀到的文字換算成 1 起算的行號。
  選取結尾剛好落在換行之後時，不算進下一行。
- 用完整路徑，不用相對 repo 的路徑（實作時的判斷：agent 不論 cwd 在哪都能直接讀）。
- Markdown 選取拿不到 `s.range` 時不給「Ask」。

### 找 agent

1. 取所有 agent（`agents()`），對每個用 `hc get <address> --json` 讀 `foreground.cwd`。
   ⚠️ **不要用 `panes()` 的 `cwd`**：那是 shell 回報的資料夾，實測（2026-12-07）本 session 被記成
   `/Users/alan`，`foreground.cwd` 才是 Claude 實際所在的 `herdr-steward`。
2. 留下 `foreground.cwd` 是檔案上層資料夾（或相同）的 agent，**取路徑最深的那一層**。
   worktree 在主 repo 底下時，worktree 裡的檔案因此會配給 worktree 的 agent。
   比對路徑時正規化分隔符號與結尾斜線；Windows 不分大小寫。
   **範圍限在檔案所屬的 git 根目錄之內**（檔案所在資料夾跑一次 `git rev-parse --show-toplevel`，
   遠端檔案用 `hc exec --on`）：agent 的 `foreground.cwd` 必須在這個根目錄裡（含根目錄本身）。
   否則開在家目錄的 agent 會是所有檔案的上層，每個問題都送給它。
   worktree 的 toplevel 是 worktree 自己，所以主 repo 的 agent 不會搶到 worktree 的檔案。
   檔案不在 git 裡 → 直接走「找不到」。（實作時的判斷，非使用者裁決。）
3. 最深那層有多個 agent：取 `focused` 的；都沒焦點取 `seq` 最大的。
4. 一個都沒有 → 走「找不到」。
5. 檔案在別台機器（viewer 的 `props().on` 有值）→ 只比對同一台的 agent（`address` 帶 `<machine>/` 前綴），
   `hc get` 帶完整位址。

### 送出

1. 記下目前剪貼簿文字（`cx.read_from_clipboard()`）。
2. 引用寫進剪貼簿。
3. `pane.focus { terminal }`（必要時先 `space.select`／`tab.select` 到 agent 所在處，
   `agents()` 有 `space`、`tab`）。
4. `terminal.paste`（貼到有焦點的 terminal，不按 Enter）。
5. 稍候把原本的剪貼簿文字放回去；原本沒有文字就不還原。
   這段時間使用者複製的東西會被蓋掉，可接受（`k-attach` 也是這樣）。

### 找不到 agent

引用寫進剪貼簿（不還原），viewer 顯示短暫提示：
「No agent in this folder · quote copied」。

## 未驗證、實作第一步先驗

- **session 中途進 worktree 後，`foreground.cwd` 會不會跟著變。** session 直接在 worktree 開的沒問題；
  若是開工後才建 worktree、靠 Bash `cd` 進去工作，Claude 程式本身可能仍在主 repo，就會送錯到 `develop` 的 session。
  驗法：建一個 worktree、讓一個 Claude session 用使用者平常的方式切進去，看 `hc get` 的 `foreground.cwd`。
  不變的話，先回來找替代線索（例如 agent 子程序的 cwd），不要直接往下做。
- **排版 Markdown 開 `.selectable()` 後蓋色塊的舊問題**：`steward-viewer/main.js` 的註解說以前選取時
  會畫出蓋住文字的方塊所以關掉。先開起來看現在的 Herdr 版本還有沒有；還有的話停下來回報。
- `pane.focus` 之後立刻 `terminal.paste` 是否會貼到正確的 terminal（focus 是否同步生效）。

## 非目標

- 編輯、存檔（使用者只讀）。
- 在 viewer 裡打問題、顯示回答。
- 沒有 agent 時開新 agent。
- Files 面板、Changes 面板裡的選取。
- 快捷鍵。

## 留給實作者

「Ask」按鈕與提示的外觀（配色用 `theme()`）、popup 或內嵌、剪貼簿還原的延遲、
`hc get` 對多個 agent 的呼叫方式（逐一或一次 `hc ls` 後只查候選）、純函式（引用格式、行號換算、
路徑比對與挑選）放進可在 Node 測的檔案並寫測試。
