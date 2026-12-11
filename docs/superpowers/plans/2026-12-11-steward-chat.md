# steward-chat Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A Herdr mod where Claude, Antigravity (`agy`) and Copilot CLI members, each in a folder, discuss one topic read-only in fixed rounds with `@` jumps, pause at a round limit for the owner's ruling, and end with a conclusion whose checked to-dos become GitHub issues.

**Architecture:** Two halves sharing pure modules. `runner.mjs` is a Node program started with `hc run --bg --keep --no-parent` (hidden from the sidebar, survives Herdr closing); it is the only writer of the record (`.md`) and state (`.json`) and reads commands from an inbox folder. The mod has a start form (overlay, opened from the palette) and a chat view (a mod pane in a tab of the main repo's space, opened with `tab.new`); the chat view polls the state file, renders the record, sends commands by running `node runner.mjs <cmd>`, and calls `notify()` when the runner stops for the owner. Pure logic (turn order, vendor argv and reply parsing, record format, prompts, GitHub account table) lives in ES modules that both Node tests and the runner import, and that the mod imports where it needs them.

**Tech Stack:** Herdr 0.1.21 mod API (`herdr`, `gpui-kit`, `gpui-base`, QuickJS: no `structuredClone`, no `setTimeout`), Node 24 (`node:child_process`, `node:fs`, `node:test`), CLIs `claude` 2.1.x, `agy` 1.5.x, `copilot` 1.0.x, `gh`, `hc`.

**Spec:** `docs/superpowers/specs/2026-12-11-steward-chat-design.md`

## Global Constraints

- Mod folder `mods/steward-chat/`; every file of it (runner included) lives there so `scripts/deploy.*` deploys it unchanged.
- Sources are exactly `claude`, `agy`, `copilot`. No Grok, no Codex, no remote machines.
- Read-only always. Claude: `--tools Read,Grep,Glob,WebFetch,WebSearch --allowedTools Read,Grep,Glob,WebFetch,WebSearch --strict-mcp-config` (no `Skill`). agy: `--sandbox --settings '{"permissions":{"deny":["write_file(*)","command(*)","unsandboxed(*)","mcp(*)","execute_url(*)","download_url(*)"]}}'` plus the output guard. Copilot: `--available-tools view --no-ask-user`.
- Every prompt goes to the CLI on stdin (Claude `-p` with stdin, agy stream-json event, Copilot with no `-p` and piped stdin — verified on C1 2026-12-11). Arguments are only fixed flags, a model name matching `^[A-Za-z0-9][\w.:/@+-]{0,79}$`, and session ids matching `^[A-Za-z0-9-]{1,80}$`.
- Default round limit `3`; `@` jumps triggered by members capped at `2` per round; owner `@` uncapped; one member turn times out after `15` minutes; the same member failing `2` turns in a row stops the discussion (`stuck`); prompts carry at most the last `60000` characters of the record.
- Files under the main repo: `doc/chat/<slug>.md`, `doc/chat/<slug>.json`, `doc/chat/<slug>.inbox/`.
- Output language of every member and of the scribe: Traditional Chinese (zh-TW). UI text in the mod: English (matches the other `steward-*` mods). Code and comments: English.
- Windows and macOS: gh runs through `pwsh` on Windows and `/bin/sh` elsewhere (`steward-status/github.js` convention); `.cmd` launchers on Windows run through `cmd.exe /d /s /c`.
- A mod cannot import another mod's folder: copy `parseRemote`, `pwshArgs`, `ghCommand` (and the private `quote`, `SH_GH`) from `mods/steward-status/github.js` into `mods/steward-chat/github.js`, and test that both copies give the same results.
- Tests: `node --test tests/*.test.js`. During development deploy only to the normal home: `pwsh -File scripts/deploy.ps1 -AppHome $HOME\.config\herdr-app`; `herdr-app check $HOME/.config/herdr-app/mods/steward-chat` must pass.

## Review Focus

- A second runner for the same discussion (chat view reopened, Herdr restarted, two tabs on one discussion): two writers corrupt the state. Expected: at most one runner per discussion → `ensureRunner` test in Task 6, runner lock test in Task 5.
- A CLI missing, not logged in, or out of quota (Copilot premium requests, agy auth): expected the error goes into the record, that member is skipped, the discussion goes on; two in a row → `stuck` and a notification → tests in Task 2 (error parsing) and Task 5.
- A member's reply containing `## ` headings or text that looks like the record's own markers: expected the record still parses into the same messages → test in Task 3.
- A topic in Chinese or with only punctuation, or a slug already used in `doc/chat/`: expected a usable, unique file name → test in Task 3.
- Owner input while the runner is paused, waiting at the limit, or after the end: expected paused/waiting accept and record it for the next speaker, ended rejects with a visible message, nothing is lost → tests in Task 1 and Task 5.

---

### Task 1: Turn order (`turns.js`)

**Files:**
- Create: `mods/steward-chat/turns.js`
- Test: `tests/steward-chat-turns.test.js`

**Interfaces:**
- Produces:
  - `newTurns(names: string[], maxRounds = 3) -> Turns` where `Turns = { names, round: 1, maxRounds, spoken: string[], jumps: string[], memberJumps: 0, paused: false }`.
  - `mentions(text: string, names: string[]) -> string[]`: names written as `@name` (name followed by end, whitespace or punctuation incl. full-width `，。：、；！？`), in order of appearance, deduplicated.
  - `addMessage(t: Turns, from: "owner" | string, text: string) -> Turns`: appends jump targets; for `from !== "owner"` only while `memberJumps < 2` (count each accepted jump). Self-mentions ignored.
  - `nextSpeaker(t: Turns) -> { name: string, turns: Turns } | { limit: true } `: takes the first queued jump (marking it spoken if it hadn't spoken this round), else the first name not yet in `spoken`; when every name has spoken, starts the next round (`round+1`, `spoken=[]`, `memberJumps=0`) unless `round === maxRounds`, in which case `{ limit: true }`.
  - `moreRound(t) -> Turns` (`maxRounds+1`). All functions return new objects (no mutation; no `structuredClone`).

- [ ] **Step 1: Write the failing tests** in `tests/steward-chat-turns.test.js`:
  - `round robin then limit`: names `["a","b","c"]`, max 2 → speakers `a,b,c,a,b,c` then `{limit:true}`.
  - `owner mention jumps`: after `a` spoke, `addMessage(t,"owner","@c 你看")` → next is `c`, then `b`, then round 2 starts with `a` (c not repeated in round 1).
  - `mention of someone who already spoke speaks again`: a,b spoke; `addMessage(t,"b","@a ?")` → next `a`, then `c`.
  - `member jumps capped at 2 per round`: three member messages each mentioning someone → only the first two are queued; owner mention after that still queues; the cap resets in round 2.
  - `several names in order`: `"@c 和 @b"` → `["c","b"]`; `mentions("同意 @hub-claude。", ["hub-claude"])` → `["hub-claude"]`; `"@hub"` does not match `"hub-claude"`; unknown names ignored.
  - `moreRound after limit continues with round max+1`.

- [ ] **Step 2: Run** `node --test tests/steward-chat-turns.test.js` → FAIL (module not found).
- [ ] **Step 3: Implement** the interface above in `mods/steward-chat/turns.js` (plain ES module, no imports).
- [ ] **Step 4: Run** the same command → PASS.
- [ ] **Step 5: Commit** `feat(steward-chat): add turn order with @ jumps`.

### Task 2: Sources (`sources.js`) with recorded fixtures

**Files:**
- Create: `mods/steward-chat/sources.js`
- Create: `tests/fixtures/steward-chat/{claude-ok.json,claude-error.json,agy-ok.jsonl,agy-write.jsonl,agy-auth-error.jsonl,copilot-ok.jsonl,copilot-error.txt}`
- Test: `tests/steward-chat-sources.test.js`

**Interfaces:**
- Produces:
  - `SOURCES = { claude: { label: "Claude" }, agy: { label: "Gemini" }, copilot: { label: "Copilot" } }`.
  - `memberCall(member: { source, model?, session? }) -> { bin: string, args: string[], stdin: (prompt: string) => string, guard?: (line: string) => string | null }`.
  - `scribeCall(member, schema: object) -> same shape` (fresh run, no session; Claude/agy add `--json-schema <JSON>`; Copilot gets the schema appended to the prompt as text).
  - `parseReply(source, stdout: string) -> { text: string, session: string | null, structured: object | null, premium: number }` — throws `Error` with a one-line reason (first 300 chars) on a failed or unreadable run. `premium` is Copilot's `result.usage.premiumRequests` of this run, else 0.
  - `structured(reply) -> object` — `reply.structured`, else the first `{`..last `}` of `reply.text` parsed; throws when not JSON.
- Shapes to parse (verified on C1): Claude — last JSON line, `result`, `session_id`, `is_error`, `structured_output`. agy — line with `event:"result"`: `result.status` (`SUCCESS`), `result.response`, `result.conversation_id`, `result.structured_output`, `result.error`. Copilot — `type:"assistant.message"` → last `data.content`; `type:"result"` → `sessionId`, `exitCode`, `usage.premiumRequests`.
- Resume flags: Claude `--resume <id>`; agy `--conversation <id>`; Copilot `--resume=<id>`.
- agy guard: on a `step_update` tool step that is `DONE` without `tool_info.error` and whose `tool_name` matches `/write|replace|edit|create|delete|remove|rename|run_command|execute|shell/i`, return `"agy used <tool> in a read-only turn"`.

- [ ] **Step 1: Record fixtures** by running each CLI once in the scratchpad with the exact argv from this task (a trivial prompt such as `Reply with exactly: PONG`), saving stdout. For the agy write fixture ask it to create a file; for the error fixtures use an invalid `--model` value. Trim each to the lines the parser needs. Check that no fixture contains a token or the user's email before saving.
- [ ] **Step 2: Write the failing tests**: per source, `memberCall` argv contains the read-only flags from Global Constraints and the resume flag only when `session` is set; `stdin` for agy is one JSON line `{"event":"user","message":{"content":…}}\n`; `parseReply` on each ok fixture returns the reply text and session id; on each error fixture throws; Copilot's `premium` is read; agy guard returns a reason on `agy-write.jsonl` and `null` on `agy-ok.jsonl`; a model name with a space throws; `structured` parses a fenced ```json block.
- [ ] **Step 3: Run** `node --test tests/steward-chat-sources.test.js` → FAIL.
- [ ] **Step 4: Implement** `sources.js`.
- [ ] **Step 5: Run** → PASS.
- [ ] **Step 6: Commit** `feat(steward-chat): add CLI argv and reply parsing for claude, agy, copilot`.

### Task 3: Record and prompts (`record.js`, `prompts.js`)

**Files:**
- Create: `mods/steward-chat/record.js`, `mods/steward-chat/prompts.js`
- Test: `tests/steward-chat-record.test.js`

**Interfaces:**
- Produces (`record.js`):
  - `slug(topic: string, taken: string[], now: Date) -> string`: ASCII letters, digits, `-`, `_` from the topic, collapsed, max 60; none left → `chat-YYYYMMDD-HHMM`; when taken, append `-2`, `-3`…
  - `header(state) -> string` (`# <title>` plus one quote line listing members as `name (Label)`).
  - `entry(kind, who, text, at: Date) -> string` where `kind` is `"member" | "owner" | "decision" | "summary" | "conclusion" | "issues" | "note"`; heading line is `## <marker> <who> · <ISO time>` with markers `🤖` member, `🧑` owner, `⚖️` decision, `🔀` summary, `📋` conclusion, `🔗` issues, `ℹ️` note; body lines starting with `#` or `##` followed by a space are demoted to `###`.
  - `messages(record: string) -> { kind, who, time: "HH:MM", text }[]` — the inverse; only headings matching the marker set count.
- Produces (`prompts.js`):
  - `memberPrompt(state, member, recordSince: string, first: boolean) -> string`: on `first`, the rules (name, folder, member list with folders and labels, read-only, reply in Traditional Chinese, conclusion first then evidence, cite file paths, say "不知道" when unsure, use `@name` only to hand a question to that member); then the record since its last turn (tail 60000) under `<record>`.
  - `SUMMARY_SCHEMA` (`positions: [{claim, holders: string[], reasons, evidence}]`, `agreed: string[]`) and `summaryPrompt(state, record)`.
  - `CONCLUSION_SCHEMA` (`decided: string`, `open: string`, `todos: [{title, repo, detail}]`, `repo` must be one of the members' folder names) and `conclusionPrompt(state, record)`; both say to use only what the record contains.
  - `renderSummary(obj) -> string` and `renderConclusion(obj) -> string` (Markdown bodies for `entry`).

- [ ] **Step 1: Write the failing tests**: round trip `messages(header + entries)` returns the same kinds, names, texts; a member text containing `## 結論` and `# x` stays inside its message; `slug("前端怎麼接 STA 的 job API", [], d)` → `"STA-job-API"`; `slug("怎麼做？", [], d)` → `"chat-20261211-1042"` for that date; taken slug gets `-2`; `memberPrompt` with `first=false` omits the rules and keeps only the last 60000 chars; `renderConclusion` lists to-dos with their repo.
- [ ] **Step 2: Run** `node --test tests/steward-chat-record.test.js` → FAIL.
- [ ] **Step 3: Implement** both modules.
- [ ] **Step 4: Run** → PASS.
- [ ] **Step 5: Commit** `feat(steward-chat): add record format and prompts`.

### Task 4: GitHub issues (`github.js`)

**Files:**
- Create: `mods/steward-chat/github.js` (copy of `parseRemote`, `pwshArgs`, `ghCommand` from `mods/steward-status/github.js`, plus `issueArgs`, `issueNumber`)
- Test: `tests/steward-chat-github.test.js`

**Interfaces:**
- Produces: `parseRemote(url)`, `pwshArgs(account, ghArgs)`, `ghCommand(platform: "windows"|"macos"|"linux", account, ghArgs) -> {cmd, args}` exactly as in `steward-status/github.js` (the runner maps `process.platform` `win32`→`windows`, `darwin`→`macos`); `issueArgs(slug: string, title: string, body: string) -> string[]` = `["issue","create","--repo",slug,"--title",title,"--body",body]`; `issueNumber(stdout) -> number | null` (from the URL gh prints).

- [ ] **Step 1: Write the failing tests**: over the remote URLs listed in `tests/steward-status-github.test.js`, `parseRemote`, `pwshArgs` and `ghCommand` (both platforms) give deep-equal results from both modules (same pattern as that test); `issueArgs` shape; `issueNumber("https://github.com/o/r/issues/12\n") === 12`.
- [ ] **Step 2: Run** → FAIL. **Step 3: Implement.** **Step 4: Run** → PASS.
- [ ] **Step 5: Commit** `feat(steward-chat): add GitHub issue helpers`.

### Task 5: Runner (`runner.mjs`)

**Files:**
- Create: `mods/steward-chat/runner.mjs`
- Test: `tests/steward-chat-runner.test.js`, fake CLIs in `tests/fixtures/steward-chat/fake-cli.mjs`

**Interfaces:**
- Consumes: Tasks 1–4.
- Produces (CLI, all print one JSON line and exit 0, or `{"error":…}` and exit 1):
  - `node runner.mjs new --repo <dir> --topic <t> --members <json> [--rounds 3] [--scribe <name>] [--say <text>]` → `{state}`; members JSON `[{folder, source, model?}]`; names per spec (repo folder name; on collision append `-<source>`). Creates `.md` (header, optional owner opening), `.json`, `.inbox/`. Validates that each source's binary resolves on PATH, else error naming it.
  - `run <state.json>`: the loop (below). Refuses with an error when `state.runner.pid` is alive and is not this process (lock).
  - `say <state> <text>`, `pause <state>`, `resume <state>`, `end <state>`, `decide <state> <text>`, `more <state>`, `issues <state> <indices comma-separated>`, `quit <state>`: each drops one inbox file `{ts}-{rand}.json` written as `.tmp` then renamed; `say` after `status === "ended"` returns an error instead.
- State (`.json`, written atomically, only by `run`): `{ v: 1, title, slug, repo, members: [{name, folder, source, model, session, seen, failures}], scribe, turns, status: "running"|"paused"|"waiting"|"concluding"|"ended"|"stuck", speaking: name|null, premium: number, todos: [], issues: [{index, number, url}], runner: {pid, name, at} }`.
- Loop, every 1 s: take inbox messages in name order and apply (`say` → record `🧑` entry and `addMessage`; `pause`/`resume`; `end` → `concluding`; `decide` → record `⚖️` and `concluding`; `more` → `moreRound`, `running`; `issues` → create issues for those todo indices via gh in the todo's repo folder (`git remote get-url origin` → `parseRemote`), record `🔗`, store numbers; `quit` → exit). If `running`: `nextSpeaker`; `{limit}` → scribe summary call, record `🔀`, `waiting`; else run the member (timeout 15 min, guard for agy), record `🤖` entry or an `ℹ️` error note, update `session`, `seen`, `premium`, `failures` (2 in a row → `stuck`), then `addMessage(turns, name, reply)`. `concluding` → scribe conclusion call, record `📋`, `todos`, `ended`. Write state after every change. Child env: drop `CLAUDECODE` and `CLAUDE_CODE_*`.
- Binary resolution: `STEWARD_CHAT_BIN_<SOURCE>` env override (tests), else PATH lookup of `<bin>.exe`, `<bin>.cmd` on Windows (`.cmd` → `cmd.exe /d /s /c`), `<bin>` elsewhere.

- [ ] **Step 1: Write the fake CLI** `fake-cli.mjs <source>`: reads stdin, prints that source's ok fixture with the reply text replaced by a scripted answer from `STEWARD_CHAT_FAKE_SCRIPT` (JSON array per source, popped in order; an entry `"FAIL"` prints the error fixture and exits 1).
- [ ] **Step 2: Write the failing tests** (temp git repo, `new` + `run` with fakes; `run` exits when `ended` if `STEWARD_CHAT_EXIT_WHEN_DONE=1`):
  - three members, rounds 1, `end` dropped after the limit → record has 3 `🤖`, 1 `🔀`, 1 `📋`; state `ended`; todos from the fake scribe.
  - a member reply `@x` makes x speak next; owner `say` while paused is recorded and seen by the next speaker's stdin.
  - `FAIL` once → `ℹ️` note and the discussion continues; `FAIL` twice for one member → `stuck`.
  - a second `run` on the same state while the first is alive returns the lock error.
  - `say` after `ended` returns an error and drops nothing.
  - prompt goes on stdin; argv never contains the topic or any message text.
  - fixture repo stays clean: `git status --porcelain` outside `doc/chat/` is empty.
- [ ] **Step 3: Run** `node --test tests/steward-chat-runner.test.js` → FAIL.
- [ ] **Step 4: Implement** `runner.mjs`.
- [ ] **Step 5: Run** → PASS; then the whole suite `node --test tests/*.test.js` → PASS.
- [ ] **Step 6: Commit** `feat(steward-chat): add discussion runner`.

### Task 6: Start form and launching (`main.js`, `start-view.js`, `launch.js`, `mod.json`)

**Files:**
- Create: `mods/steward-chat/mod.json`, `mods/steward-chat/main.js`, `mods/steward-chat/start-view.js`, `mods/steward-chat/launch.js`
- Modify: `mods/steward-settings/descriptions.js` (register the new overlay mod; its test requires it)
- Test: `tests/steward-chat-launch.test.js`

**Interfaces:**
- Consumes: runner CLI (Task 5).
- Produces:
  - `mod.json`: `place: "none"`, overlay `{ kind: "dialog", width: 720, height: 0.8 }`, palette entry `{ "title": "Start a discussion", "command": "mod.open", "args": { "name": "steward-chat" }, "words": "discussion chat agents roundtable" }`.
  - `main.js`: default `View` that renders `ChatView` (Task 7) when `props().state` is set, else `StartView`.
  - `launch.js` (all effects through `io = { exec, hc, run, platform, appHome }`): `runnerPath(appHome) -> string` (`<appHome>/mods/steward-chat/runner.mjs`); `createDiscussion(io, form) -> {ok, state} | {ok:false, error}` (runs `node runner.mjs new …`); `ensureRunner(io, state) -> {ok} | {ok:false,error}` — `hc ls --json`; if a live terminal named `sc-<slug>` (truncated to 32) exists do nothing; else `hc run --bg --keep --no-parent --json --name sc-<slug> --cwd <repo> -- node <runner> run <state>`; `openChat(io, {space, title, state}) -> result of run("tab.new", { space, name: "💬 " + title, mod: "steward-chat", props: { state }, focus: true })`; `listDiscussions(io, repo) -> [{title, state, status}]` from `doc/chat/*.json`.
  - Start form fields: topic, main repo (default: focused space's repo), members (rows of: open space's folder picker + source dropdown `claude`/`agy`/`copilot`; add/remove row; at least one), rounds (default 3), scribe (default first Claude member, else first member), opening message; below it, "Earlier discussions in this repo" from `listDiscussions`, click opens it (`ensureRunner` unless `ended`, then `openChat`). A `node --version` failure shows "node is required".
- [ ] **Step 1: Write the failing tests** with a fake `io`: `ensureRunner` does not start a second runner when `hc ls` lists `sc-<slug>` live; starts one with exactly the argv above otherwise; slug of 40 chars gives a 32-char name; `createDiscussion` passes members JSON and rounds; `openChat` calls `tab.new` with the props.
- [ ] **Step 2: Run** → FAIL. **Step 3: Implement** `launch.js`, `start-view.js`, `main.js`, `mod.json`, descriptions entry (`if (checking()) return;` before any exec in `init`).
- [ ] **Step 4: Run** `node --test tests/*.test.js` → PASS; deploy to the normal home; `herdr-app check $HOME/.config/herdr-app/mods/steward-chat` → `check passed`.
- [ ] **Step 5: Commit** `feat(steward-chat): add start form and runner launch`.

### Task 7: Chat view (`chat-view.js`, `watch.js`)

**Files:**
- Create: `mods/steward-chat/chat-view.js`, `mods/steward-chat/watch.js`
- Test: `tests/steward-chat-watch.test.js`

**Interfaces:**
- Consumes: `messages` (Task 3), runner CLI (Task 5), `ensureRunner` (Task 6).
- Produces:
  - `watch.js`: `transition(prev: State|null, next: State) -> { title, body } | null` — a notification when `status` changes into `waiting` ("Discussion paused at round N: your ruling"), `ended` ("Discussion ended: conclusion ready"), `stuck` ("Discussion stuck: <member> failed twice"); else null.
  - Chat view (layout A, spec "畫面"): top bar = title, `Round r / max`, one chip per member (`name@folder`, `●` when speaking), `Copilot: n premium` when any Copilot member; messages colored per member (ansi colors from `theme()`), owner, notes; a "`<name>` is reading the code…" line while speaking; bottom = input (`@` allowed) sending `say`, `Pause`/`Resume`, `End`. `waiting`: the latest `🔀` summary shown as a panel, buttons `Decide` (uses the input text, `decide`), `One more round` (`more`), `End without ruling` (`end`). `ended`: conclusion panel, to-do list with checkboxes and `→ repo`, `Open N issues` (`issues`), issue links after creation, record path. `stuck`: the error and `Resume`.
  - Every 3 s (also while the window is hidden, so the notification still fires): read the `.json` (and the `.md` when its mtime/size changed), `notify(transition(...))` with `action: { name: "tab.select", args: { id: <this tab id> } }`, `cx.notify()`. On init, `ensureRunner` unless `ended`. Every click handler catches and shows errors in the view (Herdr swallows them).
- [ ] **Step 1: Write the failing tests** for `transition`: running→waiting, waiting→concluding (null), concluding→ended, running→stuck, same status → null, prev null with status `ended` → null (opening an old discussion is not news).
- [ ] **Step 2: Run** → FAIL. **Step 3: Implement** `watch.js` and `chat-view.js`.
- [ ] **Step 4: Run** the suite → PASS; deploy to the normal home; `herdr-app check` → passed; `herdr-app status` → no errors; open the start form from the palette and `herdr-app shot` it.
- [ ] **Step 5: Commit** `feat(steward-chat): add chat view and notifications`.

### Task 8: Docs and end-to-end verification

**Files:**
- Modify: `README.md` (mod table row; requirements: `node`, logged-in `claude`/`agy`/`copilot`; **turn off "use my data to train models" in Antigravity settings**; Copilot uses one premium request per turn; records land in the main repo's `doc/chat/`, commit them or not).

- [ ] **Step 1: Update README** as above.
- [ ] **Step 2: Windows E2E on C1 (normal home)**: one repo, three members (one per source), 2 rounds → messages arrive live, premium count shows; type `@` to a member mid-round → it speaks next; close Herdr during a turn, reopen → the discussion went on and no second `sc-*` runner exists (`hc ls`); reach the limit with the window hidden → toast appears; `Decide` → conclusion; check one to-do → issue created in the right repo with the right account; `git status` in each member folder shows nothing outside `doc/chat/`.
- [ ] **Step 3: Cross-repo E2E**: two folders (a frontend and STA), `@` across them once.
- [ ] **Step 4: Add the macOS checks** (same steps, plus `node`, `agy`, `copilot` present) to the open Mac issue #38 as a comment.
- [ ] **Step 5: Commit** `docs(steward-chat): document requirements and usage`, push the branch and open a PR to `develop` (`Refs` the Mac issue).
