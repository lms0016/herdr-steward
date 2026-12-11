// Member naming for a discussion, shared by the runner (Node) and the start form (QuickJS).
// Pure functions, no imports.

// Last path segment, for either separator; trailing separators are ignored.
export function folderName(folder) {
  const parts = String(folder || "").split(/[\\/]+/).filter(Boolean);
  return parts.length ? parts[parts.length - 1] : "";
}

// Folder name; taken -> <folder>-<source>; still taken -> append -2, -3...
export function memberNames(list) {
  const used = [];
  return list.map((m) => {
    const base = folderName(m.folder);
    let name = base;
    if (used.includes(name)) name = `${base}-${m.source}`;
    for (let n = 2; used.includes(name); n++) name = `${base}-${m.source}-${n}`;
    used.push(name);
    return name;
  });
}

// The scribe when nobody picks one: the first Claude member, else the first member.
export function defaultScribe(list) {
  if (!list.length) return null;
  const names = memberNames(list);
  const i = list.findIndex((m) => m.source === "claude");
  return names[i < 0 ? 0 : i];
}
