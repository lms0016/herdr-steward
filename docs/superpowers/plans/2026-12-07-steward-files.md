# steward-files Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Right-click a file in the Files panel for Open in center, Copy path and Reveal.

**Architecture:** Pure helpers in `mods/steward-files/file-menu.js` (tested in Node); `main.js` opens itself as a popup with `props.menu` and runs the chosen action.

**Tech Stack:** Herdr 0.1.20 mod API (QuickJS), Node `node --test`.

**Spec:** `docs/superpowers/specs/2026-12-07-steward-files-design.md`

## Global Constraints

- `window()?.platform` is `"windows"`, `"macos"` or another string (Linux).
- QuickJS: no `structuredClone`; errors thrown in click handlers are silent.
- Do not edit the shipped `files` mod; only `mods/steward-files/`.

## Review Focus

- Paths with spaces or non-ASCII: passed as one argument, never through a shell string.
- Windows path from `under(root, path)` mixes `\` and `/`: Reveal must hand `explorer.exe` backslashes only.
- Two files with the same name in one Space (`a/README.md`, `b/README.md`): two tabs, `README.md` and `README.md (2)`.
- A viewer tab the user closed: opening that file again creates a new tab, not a select of a dead id.
- A file on a remote machine (`on` set): no Reveal item; Open passes `on` to `file-viewer`.

---

### Task 1: file-menu helpers

**Files:**

- Create: `mods/steward-files/file-menu.js`
- Test: `tests/steward-files-menu.test.js`

**Interfaces:**

- Produces:
  - `menuItems(platform: string, on: string|null) -> {id: "open"|"copy"|"reveal", label: string}[]`
    labels: `Open in center`, `Copy path`, `Reveal in Finder` (macos) / `Reveal in File Explorer` (windows) / `Open containing folder` (other); no `reveal` when `on`.
  - `revealCommand(platform: string, path: string) -> {cmd: string, args: string[]}`
    macos `open ["-R", path]`; windows `explorer.exe ["/select," + path with "/"→"\\"]`; other `xdg-open [parent folder]`.
  - `viewerTab(tabs: {id, name, named}[], known: Record<string,string>, space: string, key: string, name: string)
    -> {select: string, known} | {create: string, known}` — `known` maps `"<space>/<tab name>"` to key;
    select an existing named tab whose slot maps to key; otherwise create with a free name
    (`name`, `name (2)`, …) and return `known` pruned of this Space's slots with no open tab, plus the new slot.

- [ ] **Step 1:** Write tests: the three platforms' items and labels; no reveal with `on`; `revealCommand` on all three incl. `D:\P\x/a b.md` → `/select,D:\P\x\a b.md`; `viewerTab` select, create with `(2)`, a closed tab's slot pruned and recreated, other Spaces' slots kept.
- [ ] **Step 2:** Run `node --test tests/steward-files-menu.test.js` — Expected: FAIL (module missing).
- [ ] **Step 3:** Implement `file-menu.js` (no `herdr` imports).
- [ ] **Step 4:** Run the same — Expected: PASS; then `node --test tests/*.test.js` all pass.
- [ ] **Step 5:** Commit `feat(steward-files): menu items, reveal command and viewer tab helpers`.

### Task 2: the menu in the panel

**Files:**

- Modify: `mods/steward-files/main.js` (`rows`, `render`, `init`), `layouts/steward-main.json` (Files block `mod`), `README.md`

**Interfaces:**

- Consumes: Task 1's three functions.

- [ ] **Step 1:** File rows get `.on_mouse_down("right", …)` → `openOverlay({ mod: "steward-files", kind: "popup", props: { menu: { file: under(root, path), on, space } } })`; folder rows none.
- [ ] **Step 2:** When `props()?.menu` is set, `init` skips the file browser and `render` draws the items; each item runs in try/catch, shows its error in the popup, else closes it (`closeOverlay(props().overlay)`). Open: `viewerTab` against `spaces()` tabs and `shared("steward-files.viewers")`, then `run("tab.select")` or `run("tab.new", { space, name, mod: "file-viewer", props: { file, on } })`. Reveal: `exec(cmd, args)`, ignore exit code.
- [ ] **Step 3:** Point `steward-main.json`'s `files` block at `steward-files`; `herdr-app check mods/steward-files` passes; deploy.
- [ ] **Step 4:** Ask the person to right-click `AGENTS.md`: all three items work, a second Open selects the same tab, `herdr-app status` has no errors.
- [ ] **Step 5:** README: table row and a short `## steward-files` section; commit `feat(steward-files): right-click menu to open files in the center`.
