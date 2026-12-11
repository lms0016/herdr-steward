# steward-chat：讓幾家 AI 一起討論一個做法

## 目的

使用者手上有幾家 AI CLI（Claude Code、Antigravity `agy`、GitHub Copilot CLI），想讓它們針對**同一件事**
一起討論，由他主持。要討論的事有兩種：

1. **單一 repo 的做法**：某個 feature 要怎麼做、某個 issue 要怎麼改。幾家模型各自讀同一份程式碼、
   各提方案、互相挑毛病，比只問一家看得更全。
2. **跨 repo 的介面**：例如某個前端用到 StorageTestAgent（STA），兩邊要怎麼溝通。
   每個成員在自己的 repo 裡，只熟自己那一邊，討論是為了把介面對齊。

討論的產出是**結論加上 issue**。實作不在討論裡做：使用者把結論帶回平常的 Claude Code session，
照 superpowers 的流程（brainstorming → writing-plans → 實作）走。討論是「發散與對齊」，
superpowers 是「收斂與實作」。

概念來自 herdr-essentials 的 `k-chat`（使用者試用過，裝在一般版 home 的 `mods/k-chat`、`tools/k-chat`）。
依 repo 的規則，**只借概念，程式自己重寫**，不複製它的程式碼。

## 目標

- 開一場討論：主題、主 repo、成員（資料夾 ＋ 哪一家）、圈數、開場白。
- 成員依固定順序輪流發言，每圈結束輪到使用者；發言裡的 `@名字` 讓被點名的人插隊。
- 使用者在場時即時看到每則發言、可以插話；不在場時討論照跑，停下來時通知他。
- 跑滿圈數仍有分歧時停下來，整理分歧，由使用者裁決。
- 結束時產生結論，使用者勾選待辦開成 `gh issue`，開在負責那項的 repo。
- Windows 與 macOS 都能用（repo 的共通要求）。

## 非目標

- **成員動手改檔、跑指令。** 全程唯讀，沒有任何授權動手的機制（k-chat 的 YOLO 整套不做）。
- **在討論裡使用 superpowers 或其他 skill。** 討論中的 Claude 成員不給 `Skill` 工具。
  理由：superpowers 是一對一互動流程（brainstorming 會停下來等人回答、writing-plans 會寫檔），
  跟一輪一次發言、唯讀的討論衝突；而且三家裡只有 Claude 有它。
- **Grok、Codex。** Grok 使用者決定不支援（它的消費者條款對輸入的授權過寬，見「條款」）；
  Codex 使用者沒有買。
- 主席 agent（見「做法比較」第二張表）。
- 中斷正在發言的成員（`/stop`）。插話一律排隊到下一位發言前。
- 一對一模式（k-chat 的 `--direct`）。
- 遠端機器上的成員（k-chat 支援 `hc exec --on`）。第一版只跑這台電腦上的資料夾。
- 自動判斷「大家已經同意了」。

## 反目標（做出來也算失敗的情況）

- **成員改了任何檔案。** 唯讀要靠各家 CLI 的工具限制保證，不是靠 prompt 拜託。
- **沒人看著時一直燒額度。** 到圈數上限一定停下來等人，不會自己續跑。
- **沒經使用者勾選就開出 issue。** issue 是對外可見的動作。
- **關掉視窗或 Herdr 就讓討論中斷或遺失。**

## 做法比較

### 整體架構（使用者選 A）

| 做法 | 取捨 | 結果 |
| --- | --- | --- |
| **A. 視窗 mod ＋ 獨立主持程式** | 主持程式（node）跑在 herdr-core 的 terminal，負責輪流呼叫 CLI、寫紀錄；mod 只顯示紀錄、把插話放進收件匣。關掉視窗甚至 Herdr，討論照跑，打開再從檔案接上。代價是兩個部分、需要 node | **使用者選這個** |
| B. 只有 mod，討論在 mod 裡跑 | 一個部分、不用 node；但關掉視窗或分頁討論就斷，mod 熱重載會丟掉跑到一半的那輪（`check` 的 "stranded task" 警告就是這個） | 不採用：不符合「有空才看」 |
| C. 只有主持程式，在分頁裡用文字介面 | 不用寫畫面；但輸出和插話混在同一個 terminal，勾待辦只能文字選單 | 不採用：在場時很難用 |

### 誰發言（使用者選乙）

| 做法 | 取捨 | 結果 |
| --- | --- | --- |
| 甲. 主席制（k-chat） | 主席 agent 每輪決定下一個是誰、最後寫結論。跨 repo 時比較聰明；但每輪多一次呼叫，可能點名失準，用量難預估 | 不採用 |
| **乙. 固定輪流 ＋ `@` 點名** | 行為可預測（3 個成員 × 2 圈 ＝ 6 次呼叫），規則少；沒有中途整理分歧的人，跨 repo 的問題要靠 `@` 或等輪到 | **使用者選這個** |

## 使用者已決定的部分

### 成員 ＝ 資料夾 ＋ 哪一家

成員由兩個欄位決定：**資料夾**（它讀哪個 repo）與**來源**（`claude`、`agy`、`copilot`）。
兩種討論都用同一套：單一 repo 是同一個資料夾配不同來源，跨 repo 是不同資料夾。
同一場可以有同一家的兩個成員（例如兩個資料夾各一個 Claude）。

### 發言順序

- 每圈依成員清單順序各講一次，**一圈結束自動接著下一圈**，一路跑到圈數上限才停（使用者選甲，2026-12-11）。
  不在場時也會跑滿上限；代價是額度照用（三家各一位 × 3 圈 ＝ 9 次呼叫，其中 Copilot 3 次），使用者已接受。
- 使用者**隨時**可以插話：訊息排隊，交給下一位發言者（正在講的那位講完後）。沒有「輪到使用者」這一步。
- 畫面上的「暫停／繼續」：暫停時講完目前這位就停，不再呼叫下一位，直到按繼續。
- `@` 插隊規則（**設計者的決定**）：
  - 發言裡的 `@名字`（名字是成員顯示名）讓被點名的成員插隊成為下一位。
  - 被點名者這圈**還沒講**：插隊就算他這圈的發言，之後不再輪到；**已經講過**：多講一次。
  - 一則訊息點了多人：依出現順序依序插隊。
  - **成員發言觸發的插隊每圈最多 2 次**，超過的 `@` 只當作提到、不觸發。避免 A 點 B、B 點 A 無止盡互叫。
  - 使用者插話裡的 `@` 不受上限限制。

### 圈數上限與分歧（使用者確認）

- 預設 3 圈，開場時可改。
- 跑滿上限就**停下來**，不續跑。停下時由「寫結論的成員」多跑一次，產生**分歧整理**：
  每個主張是誰提的、理由、要看到什麼證據才能判斷誰對；已有共識的也列出來。
- 使用者三選一：
  - **裁決**：打一句決定，以「Owner 裁決」寫進紀錄，接著直接產生結論。
  - **再跑一圈**：上限加 1，照常輪流。
  - **結束、不裁決**：分歧原樣寫進結論的「還沒談定」。
- 平常（沒到上限）不自動判斷共識；使用者覺得談完了就按「結束」。

### 結論與 issue

- 按「結束」（或裁決後），由寫結論的成員（**預設 Claude，開場可改**）產生結論：
  **決定**、**還沒談定**、**待辦**三段。待辦每項有：標題、負責的 repo、要做什麼與做到什麼算完成。
- 結論與待辦都寫進紀錄檔。
- 視窗列出待辦，使用者勾選後按「開 N 個 issue」才開。開在該項的 repo，
  gh 帳號沿用現有的 owner→帳號表（`steward-status/github.js` 的 `parseRemote`、`pwshArgs`；
  mod 之間不能 import，要複製一份並加比對測試，照 repo 既有做法）。
- 開好的 issue 編號寫回紀錄檔。

### 全程唯讀，每家怎麼限制（皆 2026-12-11 在 C1 實測過可用）

| 來源 | 一輪的呼叫方式 | 唯讀怎麼保證 | 接續 session |
| --- | --- | --- | --- |
| Claude | `claude -p --output-format json` | `--tools Read,Grep,Glob --strict-mcp-config --settings {"disableAllHooks":true}`（沒有 `Skill`、不能上網、不跑使用者的 hooks；皆實測） | `--resume <session_id>` |
| Antigravity | `agy --input-format stream-json --output-format stream-json`，prompt 由 stdin 以 `{"event":"user","message":{"content":…}}` 送入 | `--sandbox --settings` 加 deny 規則：`write_file(*)`、`command(*)`、`read_url(*)` 等；另外逐行檢查輸出，出現寫入工具就**整場停下** | `--conversation <id>` |
| Copilot | `copilot -p --output-format json --no-ask-user` | `--available-tools view`（實測啟動訊息列出 `edit`、`create` 等皆停用）、`--disable-builtin-mcps`，環境變數拿掉 `COPILOT_ALLOW_ALL`，並用自己的空設定資料夾（`COPILOT_HOME`），見表下說明 | `--resume=<sessionId>`（實測可接續） |

- 回答在哪：Claude 是 JSON 的 `result`；agy 是 `event: "result"` 的 `result.response`；
  Copilot 是 `type: "assistant.message"` 的 `data.content`，session 在 `type: "result"` 的 `sessionId`。
- **Copilot 用自己的空設定資料夾（2026-12-11 實測 1.0.124）**：每次呼叫都設 `COPILOT_HOME=~/.steward-chat/copilot-home`
  （不動 `~/.copilot`，可用 `STEWARD_CHAT_COPILOT_HOME` 覆寫，測試用），資料夾跨輪保留以便 `--resume`。
  使用者 hooks、使用者 MCP 設定與資料夾信任都不會套用；資料夾從不被信任，所以 repo hooks 與 workspace MCP 維持關閉
  （實測：`.github/hooks/` 顯示 "Skipped repository hooks … not trusted"，沒有檔案被寫出），內建 MCP 由 `--disable-builtin-mcps` 關掉。
  登入不存在 `COPILOT_HOME`，實測仍可用。每次呼叫前清掉裡面的 `hooks/` 與 `trusted_folders`／`trustedFolders`。
  agy 的 hooks 與 workspace 設定未檢查。
- Copilot **每輪消耗一次 premium request**（實測兩輪累計 2），視窗頂部要顯示這場已用幾次。
- 結論與分歧整理需要結構化輸出：Claude 有 `--json-schema`、agy 有 `--json-schema`、
  Copilot 沒有，若寫結論的成員選 Copilot，要請它以文字回 JSON 並寬鬆解析。

### 三家評審後的修訂（2026-12-11）

用這個設計的概念，手動讓 Claude（新 session）、Gemini、Copilot 各讀一次設計與計畫、互評兩圈。採納的結果：

- **成員一律不能上網**（使用者選甲）：唯讀不等於只能讀自己的 repo，repo 裡的內容可能誘導成員把本機檔案送出去。
- 每輪前後比對成員資料夾的 `git status`，有變更或 agy 寫入就整場停下（`stuck`）並列出路徑。
- 主持程式是否活著改用心跳判斷（重開機後 `keep` 的 terminal 會以空 shell 回來，名字在、程式不在）；一場一個 `.lock`。
- 開 issue 防重複：處理中先標記，已有編號跳過。
- 討論結束主持程式就退出；開 issue 是單次指令。
- 通知：mod 要分頁顯示過一次才會跑，Herdr 重開後沒點開就收不到；計畫第 0 項先實驗讓主持程式自己回報 agent 狀態（OSC 7501），不行就把限制寫進 README。

### 紀錄放主 repo 的 `doc/chat/`

- 開場選的「主 repo」底下：`doc/chat/<主題 slug>.md`（紀錄）、`.json`（狀態）、`.inbox/`（收件匣）。
- 這些檔案會出現在該 repo 的未提交變更裡，要不要 commit 由使用者決定（使用者已知並接受）。
- 只有主持程式寫 `.md` 與 `.json`；mod 和其他人只往 `.inbox/` 丟一則一檔的訊息（k-chat 的做法），
  這樣視窗關了再開不會丟東西，也不會兩邊同時寫壞狀態。

### 畫面（使用者看過草圖，選 A「單欄聊天室」，畫面不用改）

草圖在 `.superpowers/brainstorm/`（已 gitignore，不進 repo）。文字版：

```text
┌ 💬 前端怎麼接 STA 的 job API   [第 2 / 3 圈] [Claude@hub] [Gemini@sta ●] [Copilot@hub] ┐
│ Claude @ StorageTestHub  10:42                                                         │
│   前端目前每 5 秒輪詢 /jobs/{id}，見 src/api/jobs.ts。建議改成 SSE…                    │
│ Copilot @ StorageTestHub  10:43                                                        │
│   同意 SSE，但 reverse proxy 要關 buffering。@sta 那邊有沒有現成的事件來源？            │
│ 你  10:44                                                                              │
│   STA 跑在測試機上，連線可能斷，要考慮重連。                                            │
│ Gemini @ StorageTestAgent 正在讀程式碼…                                                │
├────────────────────────────────────────────────────────────────────────────────────────┤
│ [ 插話，或用 @ 點名…                                   ] [暫停] [結束]                 │
└────────────────────────────────────────────────────────────────────────────────────────┘
```

- **進行中**：頂部是主題、第幾圈／上限、每個成員一個標籤（正在講的標 ●）；訊息依成員上色；
  最底下是輸入框與「暫停／繼續」「結束」（草圖上的「下一圈」依自動續跑的決定改成暫停）。
  頂部另顯示 Copilot 已用幾次 premium request。
- **跑滿上限、還有分歧**：頂部標「⏸ 3 / 3 圈，等你決定」；訊息區下方一塊「分歧整理」
  （每個主張、誰、理由、要看到的證據、已有共識）；輸入框旁三個按鈕：裁決、再跑一圈、結束不裁決。
- **已結束**：頂部「✓ 已結束」；結論（決定、還沒談定）；待辦清單，每項有勾選框與「→ repo」；
  底部顯示紀錄檔路徑與「開 N 個 issue」。

### 條款（2026-12-11 查過，使用者已讀）

- Anthropic：未修改的 Claude Code 用自己的訂閱登入，官方法律頁明說不受第三方限制；headless 文件把腳本使用列為支援的用法。
  灰色地帶是消費者條款 3.7（自動化存取「除非我們明確允許」）。AUP 禁止未經授權用 Claude 輸出訓練模型。
- Google Antigravity：FAQ 明文允許未修改的 `agy` headless、從別的 harness 呼叫；禁止當 raw model proxy。
- GitHub Copilot：GitHub 條款 Section J 沒有限制自動化或與其他 AI 併用；官方有「以程式執行 Copilot CLI」的文件。
- **操作要求**（寫進 README）：在 Antigravity 設定裡**關掉用你的資料訓練模型**。紀錄裡有 Claude 的輸出，
  若被拿去訓練會踩到 Anthropic AUP。這是不跟別人共用、使用者在場主持的個人使用。

## 設計者的決定（使用者可推翻）

- **檔案位置**：主持程式放在 `mods/steward-chat/` 底下（例如 `runner/`），這樣 `deploy.*` 不用改就會部署到 home。
  純邏輯（輪到誰、`@` 解析、紀錄格式、各家參數與回答解析）放在能用 `node --test` 測的模組，照 `tests/` 既有做法。
- **啟動**：mod 用 `hc run --keep --no-parent` 在 herdr-core 開一個 terminal 跑主持程式，cwd 是主 repo；
  不帶 `herdr.space` 標籤，所以不出現在側邊欄。重開視窗時若狀態檔記錄的主持程式已不在，由 mod 重新啟動它，從檔案接著跑。
- **入口**：`mod.json` 的 palette 加「Start a discussion」開開場表單；不預設綁快捷鍵（要綁用 steward-settings）。
  已有的討論：從主 repo 的 `doc/chat/` 列出，點了就打開那場的視窗。
- **開場表單**：主題、主 repo（預設目前 space 的 repo）、成員（從開著的 space 選資料夾，再選來源；可加多個）、
  圈數（預設 3）、寫結論的成員（預設第一個 Claude 成員）、開場白。
- **成員顯示名**：預設用資料夾名（repo 名），同名時加來源，例如 `hub-claude`、`hub-copilot`。`@` 用這個名字。
- **每輪給成員的內容**：第一次發言時給規則（你是誰、在哪個資料夾、有哪些成員、唯讀、用繁體中文、先結論再依據、引用寫檔案路徑）
  與目前為止的紀錄；之後只給它上次發言後的新紀錄（session 會記得之前的）。紀錄過長時只帶最後一段（k-chat 用 60000 字）。
- **一輪的時限**：15 分鐘，超過就記一筆「逾時」並換下一位。
- **錯誤**：某家 CLI 回錯（沒登入、額度用完、模型不支援）就把錯誤寫進紀錄、跳過這位，不中斷整場；
  同一位連續失敗兩次就停下來等使用者。
- **時間格式**：紀錄裡用 ISO，畫面上顯示 `HH:MM`。
- **紀錄格式不沿用 k-chat**：k-chat 的 `## 🧑 Human`／`## 🤖 Assistant` 是為了相容 porthole，使用者沒有用。
  改成自己的格式：每則發言標成員顯示名與來源，另有「Owner 裁決」、「分歧整理」、「結論」、「issue」幾種區塊。
  紀錄是給人讀的 Markdown；機器要的狀態一律在 `.json`。

## 留給實作者決定

- 寫結論的成員是接續自己的 session，還是開新的。
- 停下來（到上限、結束、連續失敗）時**怎麼通知**使用者：視窗沒開時 mod 不在，`notify()` 用不了。
  可能的做法是讓主持程式的 terminal 回報 agent 狀態（OSC 7501 `blocked`），或在主 repo 的 space 開一個 tab；
  要先驗 Herdr 對沒有 `herdr.space` 標籤的 terminal 會不會發通知。
- 視窗是 overlay（`kind: "window"`）還是在主 repo 的 space 開一個 tab 放 mod pane（k-chat 是後者，tab 名「💬 主題」）。
- `doc/chat/` 的檔名 slug 規則（主題可能是中文）。
- macOS 上要有 `node`、`agy`、`copilot`；目前只在 Windows（C1）驗過。

## 驗證

- `node --test`：輪流與 `@` 插隊、圈數上限、收件匣、各家參數組成與回答解析（用錄下的真實輸出當 fixture）、
  owner→帳號表與 `steward-status` 那份一致。
- `herdr-app check mods/steward-chat` 通過。
- Windows（C1）實機：三家各一個成員、同一 repo 跑滿 2 圈；跨兩個 repo 用 `@` 點名一次；
  關掉 Herdr 再開回來，討論有繼續；跑到上限、裁決、勾 1 個 issue 開出來；檢查成員資料夾沒有任何變更。
- macOS：使用者有空時照同樣步驟驗，待驗事項併入既有的 Mac 待驗 issue（#38）。
