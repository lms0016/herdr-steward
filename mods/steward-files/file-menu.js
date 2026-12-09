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

// The path the menu hands out (copy, open, reveal). The panel joins folders with "/", and a
// Windows folder may come with either separator, so a local Windows file gets backslashes only.
// Under WSL (`wsl`: the distribution name) and on other machines the path stays as it is.
export function localPath(platform, wsl, on, path) {
  return platform === "windows" && !wsl && !on ? path.replace(/\//g, "\\") : path;
}

// The path is always its own argument: no shell, so spaces and any character pass through.
// `wsl`: on Windows, the WSL distribution Herdr uses; its Linux paths open through its share.
export function revealCommand(platform, path, wsl) {
  if (platform === "macos") return { cmd: "open", args: ["-R", path] };
  // explorer.exe only understands backslashes after /select.
  if (platform === "windows") {
    const target = wsl && path.startsWith("/") ? `//wsl.localhost/${wsl}${path}` : path;
    return { cmd: "explorer.exe", args: [`/select,${target.replace(/\//g, "\\")}`] };
  }
  const cut = path.lastIndexOf("/");
  return { cmd: "xdg-open", args: [cut > 0 ? path.slice(0, cut) : "/"] };
}

// What to tell the person after the reveal command ran, or null when it worked.
// explorer.exe exits 1 even when it worked, so on Windows only a failure to start counts.
export function revealError(platform, result) {
  if (platform === "windows" || result.code === 0) return null;
  return result.stderr?.trim() || `Reveal failed (exit code ${result.code})`;
}

// Which center tab shows `key` in `space`. `run("tab.new")` gives back no id, so tabs are
// remembered by name: known maps "<space>/<tab name>" to the key of the file it shows.
// Only named tabs holding a steward-viewer pane count (`viewers`: their ids), so another tab
// renamed like a closed viewer tab is not taken for it.
export function viewerTab(tabs, known, space, key, name, viewers) {
  const slot = (tabName) => `${space}/${tabName}`;
  const shown = tabs.filter((tab) => tab.named && viewers.has(tab.id));
  const existing = shown.find((tab) => known[slot(tab.name)] === key);
  if (existing) return { select: existing.id, known };

  const taken = new Set(tabs.map((tab) => tab.name));
  let label = name;
  for (let n = 2; taken.has(label); n++) label = `${name} (${n})`;

  // Drop this space's entries whose viewer tab is gone, so the map cannot grow forever.
  const next = Object.fromEntries(Object.entries(known).filter(([entry]) =>
    !entry.startsWith(`${space}/`) || shown.some((tab) => slot(tab.name) === entry)));
  next[slot(label)] = key;
  return { create: label, known: next };
}
