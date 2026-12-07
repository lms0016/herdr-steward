// Pure keys.json logic for the Keys page: chord parsing, classifying bindings against
// Herdr's defaults, re-adding missing defaults, and edits. No herdr import, so
// `node --test` can run it. Every function returns new objects and leaves its input alone.

const MODIFIERS = ["ctrl", "alt", "shift", "super"];
const EVENT_MODIFIER_KEYS = ["shift", "control", "ctrl", "alt", "platform", "cmd", "meta", "super", "function", "fn"];
// Keys terminal programs rely on (Herdr AGENTS.md, "Keys").
const TERMINAL_KEYS = new Set(["ctrl-c", "ctrl-d", "ctrl-l", "ctrl-r", "ctrl-w", "ctrl-a", "ctrl-e", "ctrl-u", "ctrl-k", "ctrl-z", "ctrl-["]);

const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const clone = (map) => structuredClone(map ?? {});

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
  if (!key || MODIFIERS.includes(key)) return null;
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
// A missing default pairs with a key the defaults don't have, in the same section and
// with the same action: the person moved that default (kind "moved").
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
    const k = keys.find((k) => !byId.has(id(d.section, k)) && !paired.has(id(d.section, k)) && same(map[d.section][k], d.action));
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
          : { section, key, action, kind: "changed", original: { key, action: d.action } });
      } else if (p) {
        rows.push({ section, key, action, kind: "moved", original: { key: p.keys, action: p.action } });
      } else {
        rows.push({ section, key, action, kind: "added" });
      }
    }
  }
  return { rows, missing: unpaired };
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
  if (row.kind === "changed") return addKey(map, row.section, row.key, row.original.action);
  return clone(map);
}

export function serialize(map, trailingNewline) {
  return JSON.stringify(map, null, 2) + (trailingNewline ? "\n" : "");
}

// "tab.new" -> "tab new", like Herdr's own Keybinds list.
export function actionLabel(action) {
  if (typeof action !== "string") return `${action?.command} ${JSON.stringify(action?.args ?? {})}`;
  if (action.startsWith("send:")) return "type " + JSON.stringify(action.slice(5));
  const at = action.indexOf(":");
  const name = (at < 0 ? action : action.slice(0, at)).replace(/[._]/g, " ");
  return at < 0 ? name : `${name} ${action.slice(at + 1)}`;
}
