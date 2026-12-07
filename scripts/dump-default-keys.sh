#!/usr/bin/env bash
# Writes Herdr's default key bindings on macOS to
# mods/steward-settings/default-keys.macos.json (the Windows list comes from
# dump-default-keys.ps1). Run it after a Herdr upgrade and commit the result.
#
# How: a throwaway Herdr home with one mod whose init throws the key list.
# `herdr-app check` runs init and prints the error, so the defaults are read
# without touching the real home's keys.json.

set -euo pipefail

REPO_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
TARGET="$REPO_DIR/mods/steward-settings/default-keys.macos.json"
TEMP_HOME="$(mktemp -d "${TMPDIR:-/tmp}/herdr-default-keys-XXXXXX")"
trap 'rm -rf "$TEMP_HOME"' EXIT

MOD_DIR="$TEMP_HOME/mods/dump"
mkdir -p "$MOD_DIR"
printf '%s\n' '{ "place": "none" }' > "$MOD_DIR/mod.json"
cat > "$MOD_DIR/main.js" <<'EOF'
import { View, div } from "gpui-kit";
import { keys, updates } from "herdr";
export default class Dump extends View {
  init() { throw new Error("KEYS" + JSON.stringify({ herdr: updates().app.version, keys: keys() }) + "KEYS"); }
  render() { return div(); }
}
EOF

output="$(HERDR_APP_HOME="$TEMP_HOME" herdr-app check "$MOD_DIR" 2>&1 || true)"

# Same filtering and formatting as the Windows script, so both files diff cleanly.
printf '%s' "$output" | node -e '
let s = "";
process.stdin.on("data", (d) => (s += d)).on("end", () => {
  const m = /KEYS(\{.*?\})KEYS/s.exec(s);
  if (!m) { console.error("herdr-app check did not print the key list:\n" + s); process.exit(1); }
  const dump = JSON.parse(m[1]);
  if (!dump.herdr) { console.error("no Herdr version in the dump"); process.exit(1); }
  const keys = dump.keys.filter((k) => k.keys !== "ctrl-alt-shift-escape");
  const out = { herdr: dump.herdr, platform: "macos", keys };
  require("fs").writeFileSync(process.argv[1], JSON.stringify(out, null, 2) + "\n");
  console.log(`Wrote ${keys.length} default keys for Herdr ${dump.herdr} to ${process.argv[1]}`);
});
' "$TARGET"
