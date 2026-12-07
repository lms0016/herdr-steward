// Pure decisions for snip: file names, quoting, which terminal, which program, what happened.

const pad = (n) => String(n).padStart(2, "0");

/** "YYYY-MM-DD-HHMMSS.png" in local time. */
export function shotName(date) {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}-` +
    `${pad(date.getHours())}${pad(date.getMinutes())}${pad(date.getSeconds())}.png`;
}

/** Quote a path the way a file dropped on a terminal would be, so it stays one argument. */
export function quotePath(path, platform) {
  if (platform === "windows") return /[\s&()^;,']/.test(path) ? `"${path}"` : path;
  if (/^[\w.\/@%+=:,~-]+$/.test(path)) return path;
  return `'${path.replace(/'/g, `'\\''`)}'`;
}

/** The terminal to paste into: it must exist and live on this machine. */
export function targetOf(focused, spaces) {
  if (!focused?.terminal) return { error: "no-terminal" };
  const machine = spaces.find((s) => s.id === focused.space)?.machine ?? null;
  if (machine) return { error: "remote" };
  return { terminal: focused.terminal };
}

/** The program that lets the person box part of the screen and saves it to `file`. */
export function captureCommand(platform, file) {
  if (platform === "macos") return { command: "screencapture", args: ["-i", "-s", file] };
  return null;
}

/**
 * What the capture amounted to. Esc made screencapture exit 1 once and 0 once
 * (measured in Herdr, 2026-12-07), so no file after 0 or 1 is a quiet cancel.
 * Missing Screen Recording permission may look the same; the README covers it.
 */
export function outcome({ code, hasFile }) {
  if (hasFile) return "ok";
  if (code === 0 || code === 1) return "none";
  return "fail";
}

/**
 * The text to put back on the clipboard after borrowing it for a paste, or null:
 * nothing borrowed, nothing textual to give back, or the person copied something since.
 */
export function giveBack(borrowed, current) {
  if (!borrowed || borrowed.before === undefined || borrowed.before === null) return null;
  return current === borrowed.text ? borrowed.before : null;
}
