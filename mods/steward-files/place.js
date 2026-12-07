// steward-files: which folder the panel shows. Pure (no "herdr" imports), tested in Node.
//
// The shipped files mod follows the focused pane's folder. A center tab opened from the menu
// is a mod pane with no folder, so the panel would jump to the space's start folder (often
// home). Instead the space keeps the last folder a terminal gave it. `last` maps space -> folder.
export function folderFor({ space, paneCwd, focusedCwd, spaceFolder }, last) {
  const seen = paneCwd || focusedCwd;
  if (seen) {
    if (space) last.set(space, seen);
    return seen;
  }
  return (space && last.get(space)) || spaceFolder;
}
