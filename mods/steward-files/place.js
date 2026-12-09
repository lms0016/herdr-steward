// steward-files: which folder the panel shows. Pure (no "herdr" imports), tested in Node.
//
// The shipped files mod follows the focused pane's folder. A center tab opened from the menu
// is a mod pane with no folder, so the panel would jump to the space's start folder (often
// home). Instead the space keeps the last folder a terminal gave it, with the machine it is on:
// a remote terminal block can sit in a local space. `last` maps space -> { folder, on }.
// `on` is the machine of the focused pane; the result's `on` is the machine of `cwd`.
export function folderFor({ space, paneCwd, focusedCwd, spaceFolder, on }, last) {
  const seen = paneCwd || focusedCwd;
  if (seen) {
    if (space) last.set(space, { folder: seen, on });
    return { cwd: seen, on };
  }
  const kept = space && last.get(space);
  return kept ? { cwd: kept.folder, on: kept.on } : { cwd: spaceFolder, on };
}
