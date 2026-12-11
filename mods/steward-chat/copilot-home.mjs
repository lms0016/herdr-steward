// Copilot runs with its own config folder (COPILOT_HOME) that steward-chat owns, so user hooks,
// user MCP config and folder trust from ~/.copilot never apply. Credentials are not kept in
// COPILOT_HOME, so sign-in still works. The folder persists so --resume sessions survive.
import fs from "node:fs";
import path from "node:path";

export function copilotHomePath(env, homedir) {
  return env.STEWARD_CHAT_COPILOT_HOME || path.join(homedir, ".steward-chat", "copilot-home");
}

// Create the folder; keep it free of hooks/ and of trusted folders (a trusted folder would load
// repository hooks and workspace MCP servers). Never touches ~/.copilot.
export function prepareCopilotHome(dir) {
  fs.mkdirSync(dir, { recursive: true });
  fs.rmSync(path.join(dir, "hooks"), { recursive: true, force: true });
  const file = path.join(dir, "config.json");
  let cfg;
  try {
    cfg = JSON.parse(fs.readFileSync(file, "utf8"));
  } catch {
    return; // missing or unreadable: nothing to strip
  }
  if (!cfg || typeof cfg !== "object" || Array.isArray(cfg)) return;
  if (!("trusted_folders" in cfg) && !("trustedFolders" in cfg)) return;
  delete cfg.trusted_folders;
  delete cfg.trustedFolders;
  fs.writeFileSync(file, JSON.stringify(cfg, null, 2));
}
