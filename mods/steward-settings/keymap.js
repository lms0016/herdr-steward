// Pure keys.json logic for the Keys page: chord parsing, classifying bindings against
// Herdr's defaults, re-adding missing defaults, and edits. No herdr import, so
// `node --test` can run it. Every function returns new objects and leaves its input alone.

const MODIFIERS = ["ctrl", "alt", "shift", "super"];
const EVENT_MODIFIER_KEYS = ["shift", "control", "ctrl", "alt", "platform", "cmd", "meta", "super", "function", "fn"];
// Keys terminal programs rely on (Herdr AGENTS.md, "Keys").
const TERMINAL_KEYS = new Set(["ctrl-c", "ctrl-d", "ctrl-l", "ctrl-r", "ctrl-w", "ctrl-a", "ctrl-e", "ctrl-u", "ctrl-k", "ctrl-z", "ctrl-["]);

// Named keys a chord may end in; any other key is one printable character.
const NAMED_KEYS = new Set([
  "tab", "enter", "escape", "space", "backspace", "delete", "insert", "home", "end",
  "pageup", "pagedown", "up", "down", "left", "right",
  ...Array.from({ length: 24 }, (_, i) => `f${i + 1}`),
]);
const isKeyName = (k) => NAMED_KEYS.has(k) || (k.length === 1 && /\S/.test(k));

const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
// keys.json is plain JSON, and Herdr's QuickJS has no structuredClone.
const clone = (map) => JSON.parse(JSON.stringify(map ?? {}));

// "Shift-Ctrl-T" -> "ctrl-shift-t"; null when it isn't modifiers plus one key.
export function normalizeChord(text) {
  let s = String(text ?? "").trim().toLowerCase();
  if (!s) return null;
  let key;
  if (s === "-" || s.endsWith("--")) {
    key = "-";
    s = s === "-" ? "" : s.slice(0, -2);
  } else {
    const at = s.lastIndexOf("-");
    key = s.slice(at + 1);
    s = at < 0 ? "" : s.slice(0, at);
  }
  if (!key || !isKeyName(key)) return null;
  const held = new Set();
  for (const part of s ? s.split("-") : []) {
    if (!MODIFIERS.includes(part)) return null;
    held.add(part);
  }
  return [...MODIFIERS.filter((m) => held.has(m)), key].join("-");
}

// A key-down event as a chord; null for a bare modifier press.
export function chordFromEvent(e) {
  const k = String(e?.key ?? "").toLowerCase();
  if (!k || EVENT_MODIFIER_KEYS.includes(k)) return null;
  const m = e.modifiers ?? {};
  return [m.control && "ctrl", m.alt && "alt", m.shift && "shift", m.platform && "super", k].filter(Boolean).join("-");
}

export function isTerminalKey(chord) {
  return TERMINAL_KEYS.has(chord);
}

// keys.json text -> map. A missing file (null) means Herdr runs its defaults.
export function parseKeysFile(text) {
  if (text == null) return { map: null, error: null };
  try {
    const map = JSON.parse(text);
    if (!map || typeof map !== "object" || Array.isArray(map)) return { map: null, error: "keys.json is not an object" };
    return { map, error: null };
  } catch (e) {
    return { map: null, error: String(e?.message ?? e) };
  }
}

const id = (section, key) => `${section}\u0000${key}`;

// Rows for every binding in the file, plus the defaults that are missing and unpaired.
// A missing default pairs with another key in the same section now bound to its action:
// the person moved that default. On a key the defaults don't have that is a "moved" row;
// on another default key (which "Replace" allows) it is a "changed" row with `moved` set.
export function classify(map, defaults) {
  if (map == null) {
    return { rows: defaults.map((d) => ({ section: d.section, key: d.keys, action: d.action, kind: "default" })), missing: [] };
  }
  const byId = new Map(defaults.map((d) => [id(d.section, d.keys), d]));
  const missing = defaults.filter((d) => map[d.section]?.[d.keys] === undefined);
  const paired = new Map(); // id of user key -> default it replaced
  const unpaired = [];
  for (const d of missing) {
    const keys = Object.keys(map[d.section] ?? {});
    const k = keys.find((k) => {
      const own = byId.get(id(d.section, k));
      return !paired.has(id(d.section, k)) && same(map[d.section][k], d.action) && (!own || !same(own.action, d.action));
    });
    if (k === undefined) unpaired.push(d);
    else paired.set(id(d.section, k), d);
  }
  const rows = [];
  for (const [section, bindings] of Object.entries(map)) {
    for (const [key, action] of Object.entries(bindings ?? {})) {
      const d = byId.get(id(section, key));
      const p = paired.get(id(section, key));
      if (d) {
        rows.push(same(d.action, action)
          ? { section, key, action, kind: "default" }
          : { section, key, action, kind: "changed", original: { key, action: d.action },
              ...(p ? { moved: { key: p.keys, action: p.action } } : {}) });
      } else if (p) {
        rows.push({ section, key, action, kind: "moved", original: { key: p.keys, action: p.action } });
      } else {
        rows.push({ section, key, action, kind: "added" });
      }
    }
  }
  return { rows, missing: unpaired };
}

// Herdr's defaults differ per platform (cmd- on macOS, ctrl-/alt- on Windows), so each
// platform has its own snapshot, written by its own dump script.
const DUMP = { windows: "scripts/dump-default-keys.ps1", macos: "scripts/dump-default-keys.sh" };
export const defaultsFile = (platform) => `default-keys.${platform}.json`;

// Why the snapshot can't be trusted for this Herdr, or null when it can. Without a trusted
// snapshot the page still shows keys.json but adds nothing to it.
export function snapshotProblem(snapshot, running, platform) {
  const dump = DUMP[platform];
  if (!dump) return `No default key list for ${platform ?? "this platform"}`;
  if (!snapshot) return `No default key list for ${platform}: run ${dump}`;
  if (snapshot.platform !== platform) return `Default list is for ${snapshot.platform}, this is ${platform}: run ${dump}`;
  if (snapshot.herdr !== running) return `Default list is from ${snapshot.herdr}, Herdr is ${running}: run ${dump}`;
  return null;
}

// Adds the missing, unpaired defaults. A missing keys.json stays missing.
export function autoFill(map, defaults) {
  if (map == null) return { map: null, added: [] };
  const { missing } = classify(map, defaults);
  let out = map;
  for (const d of missing) out = addKey(out, d.section, d.keys, d.action);
  return { map: out, added: missing };
}

// The action already on key in section, ignoring exceptKey (the row being edited).
export function findConflict(map, section, key, exceptKey) {
  if (key === exceptKey) return null;
  return map?.[section]?.[key] ?? null;
}

// Moves oldKey's action to newKey, keeping its place in the file; newKey's old binding goes.
export function rebind(map, section, oldKey, newKey) {
  const out = clone(map);
  const entries = Object.entries(out[section] ?? {});
  out[section] = Object.fromEntries(entries
    .filter(([k]) => k !== newKey || k === oldKey)
    .map(([k, a]) => [k === oldKey ? newKey : k, a]));
  return out;
}

export function addKey(map, section, key, action) {
  const out = clone(map);
  out[section] = { ...(out[section] ?? {}), [key]: action };
  return out;
}

export function removeKey(map, section, key) {
  const out = clone(map);
  if (out[section]) delete out[section][key];
  return out;
}

// Undo a changed or moved default.
export function restore(map, row) {
  if (row.kind === "moved") return rebind(map, row.section, row.key, row.original.key);
  if (row.kind === "changed" && row.moved) {
    // Put the moved default back on its own key (in place), then this key's own action.
    return addKey(rebind(map, row.section, row.key, row.moved.key), row.section, row.key, row.original.action);
  }
  if (row.kind === "changed") return addKey(map, row.section, row.key, row.original.action);
  return clone(map);
}

export function serialize(map, trailingNewline) {
  return JSON.stringify(map, null, 2) + (trailingNewline ? "\n" : "");
}

// Sections the add row offers: global, terminal, one per layout, then any other section
// keys.json or the defaults already use (mod:<name> ones: no API lists installed mods).
export function sectionChoices(map, defaults, layoutNames) {
  return [...new Set([
    "global", "terminal",
    ...layoutNames.map((n) => `layout:${n}`),
    ...Object.keys(map ?? {}),
    ...defaults.map((d) => d.section),
  ])];
}

// Choices ({ name }) matching typed text. Empty text, or text that is exactly one of
// them (just picked), shows them all, so the list stays useful for changing a pick.
export function filterChoices(choices, typed) {
  const f = String(typed ?? "").trim().toLowerCase();
  if (!f || choices.some((c) => c.name.toLowerCase() === f)) return choices;
  return choices.filter((c) => c.name.toLowerCase().includes(f));
}

// What picking a choice writes in the box: a command whose first argument is required
// gets "name:" so the value can be typed straight after it.
export function choiceValue(choice) {
  return choice.args?.[0]?.required ? `${choice.name}:` : choice.name;
}

// "tab.new" -> "tab new", like Herdr's own Keybinds list.
export function actionLabel(action) {
  if (typeof action !== "string") return `${action?.command} ${JSON.stringify(action?.args ?? {})}`;
  if (action.startsWith("send:")) return "type " + JSON.stringify(action.slice(5));
  const at = action.indexOf(":");
  const name = (at < 0 ? action : action.slice(0, at)).replace(/[._]/g, " ");
  return at < 0 ? name : `${name} ${action.slice(at + 1)}`;
}

// The mods (by name) that no section of the map opens, as "mod.open:<name>" or as
// { command: "mod.open", args: { name } }. Order follows `names`.
export function unboundMods(map, names) {
  const opened = new Set();
  for (const section of Object.values(map ?? {})) {
    for (const action of Object.values(section ?? {})) {
      if (typeof action === "string" && action.startsWith("mod.open:")) opened.add(action.slice(9));
      else if (action?.command === "mod.open" && action.args?.name) opened.add(action.args.name);
    }
  }
  return names.filter((n) => !opened.has(n));
}
