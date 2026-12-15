// herdr-steward's own overlay mods: what each does and how else it can be opened.
// The Keys page lists the ones with no key. A test checks this against mods/*/mod.json,
// so a new overlay mod must be added here (palette: its mod.json palette title, or null).
export const STEWARD_MODS = {
  "issue-start": { about: "Pick a GitHub issue and start a worktree with an agent", palette: "Start an issue", also: "status bar issue count" },
  "pinpoint": { about: "Click the window to show Claude a spot", palette: null },
  "repo-open": { about: "Open a repo on any machine, clone one, or ask Claude", palette: "Open a repo as a space", also: "sidebar +" },
  "snip": { about: "Select a screen region and copy it as an image", palette: null, also: "status bar Snip" },
  "steward-chat": { about: "Start a read-only discussion between coding agents", palette: "Start a discussion" },
  "steward-settings": { about: "These settings", palette: "Steward settings", also: "status bar gear" },
  "worktree-sweep": { about: "Find forgotten worktrees and remove the safe ones", palette: "Clean up worktrees" },
};

// One-line explanations for actions that open herdr-steward's own mods.
// Built-in actions are shown with actionLabel() instead.
export const DESCRIPTIONS = Object.fromEntries(
  Object.entries(STEWARD_MODS).map(([name, m]) => [`mod.open:${name}`, m.about]),
);
