// steward-changes right-click menu: its items, and which center tab shows a file's diff.
// Pure functions only (no "herdr" imports), tested in Node.

export function menuItems() {
  return [
    { id: "diff", label: "Open diff in center" },
    { id: "copy", label: "Copy path" },
  ];
}

// Git gives the root with "/" on every platform, and the changed path relative to it.
export const fullPath = (root, path) => `${root.endsWith("/") ? root : root + "/"}${path}`;

// What a diff tab shows: the same file in another repo or machine is another tab.
export const diffKey = (on, root, path) => JSON.stringify(["diff", on ?? null, root, path]);

// A copy of steward-files' viewerTab (Herdr will not load across mod folders); a test keeps
// the two answering alike.
// Which center tab shows `key` in `space`. `run("tab.new")` gives back no id, so tabs are
// remembered by name: known maps "<space>/<tab name>" to the key of the file it shows.
// Only named tabs count (the viewer tabs are always opened with a name).
export function viewerTab(tabs, known, space, key, name) {
  const slot = (tabName) => `${space}/${tabName}`;
  const named = tabs.filter((tab) => tab.named);
  const existing = named.find((tab) => known[slot(tab.name)] === key);
  if (existing) return { select: existing.id, known };

  const taken = new Set(tabs.map((tab) => tab.name));
  let label = name;
  for (let n = 2; taken.has(label); n++) label = `${name} (${n})`;

  // Drop this space's entries whose tab is gone, so the map cannot grow forever.
  const next = Object.fromEntries(Object.entries(known).filter(([entry]) =>
    !entry.startsWith(`${space}/`) || named.some((tab) => slot(tab.name) === entry)));
  next[slot(label)] = key;
  return { create: label, known: next };
}
