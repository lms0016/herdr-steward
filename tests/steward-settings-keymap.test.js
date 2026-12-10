import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import {
  normalizeChord, chordFromEvent, isTerminalKey, parseKeysFile, classify, autoFill,
  findConflict, rebind, addKey, removeKey, restore, serialize, actionLabel,
  sectionChoices, filterChoices, choiceValue, defaultsFile, snapshotProblem, unboundMods,
} from "../mods/steward-settings/keymap.js";
import { STEWARD_MODS, DESCRIPTIONS } from "../mods/steward-settings/descriptions.js";

const D = [
  { section: "global", keys: "ctrl-shift-t", action: "tab.new" },
  { section: "global", keys: "ctrl-tab", action: "tab.next" },
  { section: "global", keys: "ctrl-pagedown", action: "tab.next" },
  { section: "global", keys: "ctrl-?", action: "app.help" },
  { section: "terminal", keys: "ctrl-shift-f", action: "terminal.search" },
];
const full = {
  global: { "ctrl-shift-t": "tab.new", "ctrl-tab": "tab.next", "ctrl-pagedown": "tab.next", "ctrl-?": "app.help" },
  terminal: { "ctrl-shift-f": "terminal.search" },
};

test("normalizeChord orders modifiers and lowercases", () => {
  assert.equal(normalizeChord("Shift-Ctrl-T"), "ctrl-shift-t");
  assert.equal(normalizeChord("alt-super-ctrl-f12"), "ctrl-alt-super-f12");
  assert.equal(normalizeChord("ctrl-shift-/"), "ctrl-shift-/");
  assert.equal(normalizeChord("ctrl--"), "ctrl--");
  assert.equal(normalizeChord("f2"), "f2");
  assert.equal(normalizeChord("ctrl-"), null);
  assert.equal(normalizeChord("ctrl-shift"), null);
  assert.equal(normalizeChord("hyper-x"), null);
  assert.equal(normalizeChord(""), null);
});

test("normalizeChord rejects key names that can never fire", () => {
  assert.equal(normalizeChord("ctrl+shift+t"), null);
  assert.equal(normalizeChord("ctrl-foo"), null);
  assert.equal(normalizeChord("ctrl-shiftt"), null);
  assert.equal(normalizeChord("ctrl-f25"), null);
  assert.equal(normalizeChord("ctrl-pagedown"), "ctrl-pagedown");
  assert.equal(normalizeChord("ctrl-backspace"), "ctrl-backspace");
  assert.equal(normalizeChord("ctrl-,"), "ctrl-,");
  assert.equal(normalizeChord("alt-]"), "alt-]");
  assert.equal(normalizeChord("ctrl-f24"), "ctrl-f24");
});

test("moving a default onto another default's key is not undone", () => {
  const map = rebind(full, "global", "ctrl-shift-t", "ctrl-?"); // replaces app.help
  const { rows, missing } = classify(map, D);
  assert.deepEqual(missing.map((d) => d.keys), []);
  const r = rows.find((r) => r.key === "ctrl-?");
  assert.equal(r.kind, "changed");
  assert.deepEqual(r.original, { key: "ctrl-?", action: "app.help" });
  assert.deepEqual(r.moved, { key: "ctrl-shift-t", action: "tab.new" });
  assert.deepEqual(autoFill(map, D).added, []);
  assert.deepEqual(restore(map, r), full); // puts both keys back
});

test("chordFromEvent builds a chord and ignores bare modifiers", () => {
  assert.equal(chordFromEvent({ key: "u", modifiers: { control: true, shift: true } }), "ctrl-shift-u");
  assert.equal(chordFromEvent({ key: "F12", modifiers: { control: true } }), "ctrl-f12");
  assert.equal(chordFromEvent({ key: "shift", modifiers: { shift: true } }), null);
});

test("isTerminalKey flags keys programs rely on", () => {
  assert.equal(isTerminalKey("ctrl-w"), true);
  assert.equal(isTerminalKey("ctrl-["), true);
  assert.equal(isTerminalKey("ctrl-shift-w"), false);
});

test("parseKeysFile reports invalid JSON and treats a missing file as null", () => {
  assert.deepEqual(parseKeysFile(null), { map: null, error: null });
  assert.equal(parseKeysFile("{ nope").map, null);
  assert.ok(parseKeysFile("{ nope").error);
  assert.deepEqual(parseKeysFile('{"global":{"f2":"tab.rename"}}'), { map: { global: { f2: "tab.rename" } }, error: null });
});

test("classify marks default, changed, added", () => {
  const map = structuredClone(full);
  map.global["ctrl-?"] = "app.palette";
  map.global["ctrl-f12"] = "mod.open:pinpoint";
  const { rows, missing } = classify(map, D);
  const kind = (k) => rows.find((r) => r.key === k).kind;
  assert.equal(kind("ctrl-shift-t"), "default");
  assert.equal(kind("ctrl-?"), "changed");
  assert.deepEqual(rows.find((r) => r.key === "ctrl-?").original, { key: "ctrl-?", action: "app.help" });
  assert.equal(kind("ctrl-f12"), "added");
  assert.deepEqual(missing, []);
});

test("classify pairs a moved default with the user's key", () => {
  const map = structuredClone(full);
  delete map.global["ctrl-shift-t"];
  map.global["ctrl-alt-t"] = "tab.new";
  const { rows, missing } = classify(map, D);
  const r = rows.find((r) => r.key === "ctrl-alt-t");
  assert.equal(r.kind, "moved");
  assert.deepEqual(r.original, { key: "ctrl-shift-t", action: "tab.new" });
  assert.deepEqual(missing, []);
});

test("a missing key of a multi-key default action is still missing", () => {
  const map = structuredClone(full);
  delete map.global["ctrl-pagedown"];
  assert.deepEqual(classify(map, D).missing, [D[2]]);
});

test("pairing is one to one in file order", () => {
  const map = structuredClone(full);
  delete map.global["ctrl-tab"];
  delete map.global["ctrl-pagedown"];
  map.global["alt-n"] = "tab.next";
  const { rows, missing } = classify(map, D);
  assert.deepEqual(rows.find((r) => r.key === "alt-n").original, { key: "ctrl-tab", action: "tab.next" });
  assert.deepEqual(missing, [D[2]]);
});

test("layout and mod sections are always added", () => {
  const map = { ...structuredClone(full), "mod:files": { "ctrl-w": "files.close" } };
  assert.equal(classify(map, D).rows.find((r) => r.section === "mod:files").kind, "added");
});

test("classify with no keys.json shows every default", () => {
  const { rows, missing } = classify(null, D);
  assert.equal(rows.length, D.length);
  assert.ok(rows.every((r) => r.kind === "default"));
  assert.deepEqual(missing, []);
});

test("autoFill adds missing defaults but not moved ones", () => {
  const map = structuredClone(full);
  delete map.terminal["ctrl-shift-f"];
  delete map.global["ctrl-shift-t"];
  map.global["ctrl-alt-t"] = "tab.new";
  const { map: out, added } = autoFill(map, D);
  assert.equal(out.terminal["ctrl-shift-f"], "terminal.search");
  assert.equal(out.global["ctrl-shift-t"], undefined);
  assert.deepEqual(added, [D[4]]);
  assert.equal(map.terminal["ctrl-shift-f"], undefined); // input untouched
});

test("autoFill creates a missing section", () => {
  const map = structuredClone(full);
  delete map.terminal;
  assert.equal(autoFill(map, D).map.terminal["ctrl-shift-f"], "terminal.search");
});

test("autoFill leaves a missing keys.json alone", () => {
  assert.deepEqual(autoFill(null, D), { map: null, added: [] });
});

test("rebind then restore round-trips a default", () => {
  const moved = rebind(full, "global", "ctrl-shift-t", "ctrl-alt-t");
  assert.equal(moved.global["ctrl-alt-t"], "tab.new");
  assert.equal(moved.global["ctrl-shift-t"], undefined);
  assert.equal(Object.keys(moved.global)[0], "ctrl-alt-t"); // renamed in place
  const row = classify(moved, D).rows.find((r) => r.key === "ctrl-alt-t");
  const back = restore(moved, row);
  assert.deepEqual(back, full);
  assert.deepEqual(Object.keys(back.global), Object.keys(full.global)); // one-line diffs
});

test("rebind onto a bound key replaces that binding", () => {
  const out = rebind(full, "global", "ctrl-shift-t", "ctrl-tab");
  assert.equal(out.global["ctrl-tab"], "tab.new");
  assert.equal(Object.keys(out.global).length, 3);
});

test("restore puts a changed default's action back", () => {
  const map = structuredClone(full);
  map.global["ctrl-?"] = "app.palette";
  const row = classify(map, D).rows.find((r) => r.key === "ctrl-?");
  assert.deepEqual(restore(map, row), full);
});

test("addKey and removeKey edit one section", () => {
  const added = addKey(full, "mod:files", "ctrl-w", "files.close");
  assert.equal(added["mod:files"]["ctrl-w"], "files.close");
  assert.deepEqual(removeKey(added, "mod:files", "ctrl-w")["mod:files"], {});
  assert.equal(full["mod:files"], undefined);
});

test("object actions can be rebound and removed intact", () => {
  const resize = { command: "layout.resize", args: { id: "sidebar", px: 240 } };
  const map = addKey(full, "global", "ctrl-shift-r", resize);
  const moved = rebind(map, "global", "ctrl-shift-r", "ctrl-alt-r");
  assert.deepEqual(moved.global["ctrl-alt-r"], resize);
  assert.equal(moved.global["ctrl-shift-r"], undefined);
  assert.equal(classify(moved, D).rows.find((r) => r.key === "ctrl-alt-r").kind, "added");
  assert.equal(removeKey(moved, "global", "ctrl-alt-r").global["ctrl-alt-r"], undefined);
  assert.deepEqual(map.global["ctrl-shift-r"], resize);
});

test("findConflict reports the action already on a key", () => {
  assert.equal(findConflict(full, "global", "ctrl-tab"), "tab.next");
  assert.equal(findConflict(full, "global", "ctrl-tab", "ctrl-tab"), null);
  assert.equal(findConflict(full, "global", "ctrl-alt-t"), null);
  assert.equal(findConflict(full, "mod:x", "ctrl-tab"), null);
});

test("serialize keeps control-character escapes and object actions", () => {
  const map = {
    terminal: { "ctrl-backspace": "send:\u0017" },
    global: { "ctrl-shift-r": { command: "layout.resize", args: { id: "sidebar", px: 240 } } },
  };
  const text = serialize(map, true);
  assert.ok(text.includes('"send:\\u0017"'));
  assert.ok(text.endsWith("}\n"));
  assert.ok(serialize(map, false).endsWith("}"));
  assert.deepEqual(JSON.parse(text), map);
});

test("actionLabel reads like the built-in help", () => {
  assert.equal(actionLabel("tab.new"), "tab new");
  assert.equal(actionLabel("space.select:1"), "space select 1");
  assert.equal(actionLabel("send:\u0017"), 'type "\\u0017"');
  assert.equal(actionLabel({ command: "layout.resize", args: { px: 240 } }), 'layout.resize {"px":240}');
});

test("edits work without structuredClone, which Herdr's QuickJS lacks", () => {
  const saved = globalThis.structuredClone;
  globalThis.structuredClone = undefined;
  try {
    const moved = rebind(full, "global", "ctrl-shift-t", "ctrl-alt-t");
    assert.equal(moved.global["ctrl-alt-t"], "tab.new");
    assert.equal(addKey(full, "global", "f9", "tab.new").global.f9, "tab.new");
    assert.equal(removeKey(full, "global", "f2").global["ctrl-tab"], "tab.next");
    const missing = { global: { ...full.global } };
    assert.deepEqual(autoFill(missing, D).added, [D[4]]);
  } finally {
    globalThis.structuredClone = saved;
  }
});

test("sectionChoices lists global, terminal, layouts, then sections in use", () => {
  const map = { global: {}, "mod:files": { "ctrl-w": "files.close" }, terminal: {} };
  assert.deepEqual(sectionChoices(map, D, ["main", "terminals"]),
    ["global", "terminal", "layout:main", "layout:terminals", "mod:files"]);
  assert.deepEqual(sectionChoices(null, [], []), ["global", "terminal"]);
});

test("filterChoices shows everything until the text narrows it", () => {
  const all = [{ name: "tab.new" }, { name: "tab.next" }, { name: "pane.split" }];
  assert.equal(filterChoices(all, "").length, 3);
  assert.equal(filterChoices(all, "tab.new").length, 3); // an exact pick still shows the rest
  assert.deepEqual(filterChoices(all, "TAB").map((c) => c.name), ["tab.new", "tab.next"]);
  assert.deepEqual(filterChoices(all, "split").map((c) => c.name), ["pane.split"]);
  assert.deepEqual(filterChoices(all, "zzz"), []);
});

test("choiceValue leaves room for a required argument", () => {
  assert.equal(choiceValue({ name: "tab.new", args: [] }), "tab.new");
  assert.equal(choiceValue({ name: "mod.open", args: [{ name: "name", required: true }] }), "mod.open:");
  assert.equal(choiceValue({ name: "pane.split", args: [{ name: "dir", required: false }] }), "pane.split");
  assert.equal(choiceValue({ name: "global" }), "global");
});

test("each platform has its own snapshot file", () => {
  assert.equal(defaultsFile("windows"), "default-keys.windows.json");
  assert.equal(defaultsFile("macos"), "default-keys.macos.json");
});

test("snapshotProblem trusts only this platform's snapshot for this Herdr", () => {
  const mac = { herdr: "0.1.20", platform: "macos", keys: [] };
  assert.equal(snapshotProblem(mac, "0.1.20", "macos"), null);
  assert.match(snapshotProblem(mac, "0.1.21", "macos"), /from 0\.1\.20, Herdr is 0\.1\.21: run scripts\/dump-default-keys\.sh/);
  assert.match(snapshotProblem(null, "0.1.20", "macos"), /No default key list for macos: run scripts\/dump-default-keys\.sh/);
  assert.match(snapshotProblem(null, "0.1.20", "windows"), /dump-default-keys\.ps1/);
  // A snapshot without a platform (the old single file) is never trusted.
  assert.match(snapshotProblem({ herdr: "0.1.20", keys: [] }, "0.1.20", "macos"), /is for undefined, this is macos/);
  assert.match(snapshotProblem(mac, "0.1.20", "linux"), /No default key list for linux/);
  assert.match(snapshotProblem(mac, "0.1.20", undefined), /No default key list/);
});

// The bug in #24: the Windows list on macOS would have added its ctrl-/alt- keys to keys.json.
test("the committed snapshots are trusted on their own platform only", () => {
  const read = (p) => JSON.parse(readFileSync(new URL(`../mods/steward-settings/${defaultsFile(p)}`, import.meta.url), "utf8"));
  for (const p of ["windows", "macos"]) {
    const s = read(p);
    assert.equal(s.platform, p);
    assert.equal(snapshotProblem(s, s.herdr, p), null, p);
    assert.notEqual(snapshotProblem(s, s.herdr, p === "windows" ? "macos" : "windows"), null, p);
  }
  assert.ok(read("macos").keys.some((k) => k.keys.startsWith("cmd-")));
  assert.ok(!read("windows").keys.some((k) => k.keys.startsWith("cmd-")));
});

test("unboundMods lists mods no section opens, string or object form", () => {
  const mods = ["pinpoint", "snip", "worktree-sweep", "repo-open"];
  const map = {
    global: { "ctrl-f12": "mod.open:pinpoint", "ctrl-x": "mod.open:pinpoint-extra" },
    "layout:steward-main": { "ctrl-y": { command: "mod.open", args: { name: "snip" } } },
  };
  assert.deepEqual(unboundMods(map, mods), ["worktree-sweep", "repo-open"]);
  assert.deepEqual(unboundMods(null, mods), mods);
  assert.deepEqual(unboundMods({ global: { a: "mod.open:snip", b: "mod.open:pinpoint", c: "mod.open:worktree-sweep", d: "mod.open:repo-open" } }, mods), []);
});

test("every overlay mod in the repo is listed in STEWARD_MODS with its palette title", () => {
  const root = new URL("../mods/", import.meta.url);
  const overlay = {};
  for (const name of readdirSync(root)) {
    let m;
    try { m = JSON.parse(readFileSync(new URL(`${name}/mod.json`, root), "utf8")); } catch { continue; }
    if (m.overlay) overlay[name] = m.palette?.[0]?.title ?? null;
  }
  assert.deepEqual(Object.keys(STEWARD_MODS).sort(), Object.keys(overlay).sort());
  for (const [name, title] of Object.entries(overlay)) assert.equal(STEWARD_MODS[name].palette ?? null, title, name);
  for (const [name, m] of Object.entries(STEWARD_MODS)) assert.equal(DESCRIPTIONS[`mod.open:${name}`], m.about);
});
