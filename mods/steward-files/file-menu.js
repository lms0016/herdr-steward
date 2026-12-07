// steward-files right-click menu: which items to show, how to reveal a file, and which center
// tab shows a file. Pure functions only (no "herdr" imports), tested in Node.

export function menuItems(platform, on) {
  const items = [
    { id: "open", label: "Open in center" },
    { id: "copy", label: "Copy path" },
  ];
  // Revealing opens the local file manager, so a file on another machine has nothing to reveal.
  if (!on) {
    const label = platform === "macos" ? "Reveal in Finder"
      : platform === "windows" ? "Reveal in File Explorer"
      : "Open containing folder";
    items.push({ id: "reveal", label });
  }
  return items;
}

// The path is always its own argument: no shell, so spaces and any character pass through.
export function revealCommand(platform, path) {
  if (platform === "macos") return { cmd: "open", args: ["-R", path] };
  // explorer.exe only understands backslashes after /select, and the files panel joins with "/".
  if (platform === "windows") return { cmd: "explorer.exe", args: [`/select,${path.replace(/\//g, "\\")}`] };
  const cut = path.lastIndexOf("/");
  return { cmd: "xdg-open", args: [cut > 0 ? path.slice(0, cut) : "/"] };
}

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
