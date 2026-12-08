// snip: box part of the screen and paste the PNG's path into the terminal that
// had focus, without Enter, so the agent there sees the picture.
//
// `mod.open` shows it as a 1x1 frameless overlay (see mod.json); the system's
// own picker does the boxing: macOS `screencapture -i -s`, Windows the Snipping
// Tool through a pwsh script (see captureCommand in rules.js).

import { View, div } from "gpui-kit";
import { props, closeOverlay, checking, exec, notify, focused, spaces, window, appHome, run } from "herdr";
import { mkdir, exists } from "fs/promises";
import { shotName, quotePath, targetOf, captureCommand, outcome, giveBack } from "./rules.js";
import { runSafe } from "./run.js";

const PERMISSION = "Allow Herdr in System Settings → Privacy & Security → Screen Recording.";
const NO_TARGET = {
  "no-terminal": "Click a terminal first.",
  remote: "snip only works with terminals on this machine.",
};

export default class Snip extends View {
  init(_props, cx) {
    if (checking()) return;
    cx.spawn(async (cx) => {
      try {
        await this.capture(cx);
      } finally {
        this.finish();
      }
    });
  }

  // Our own way out: close the overlay once the work is done.
  finish() {
    if (this.closed) return;
    this.closed = true;
    closeOverlay(props().overlay);
  }

  // Herdr's final call when the overlay goes, by finish() or from outside
  // (mod.open again, layout switch, quit). Pending tasks are cancelled after it,
  // so the clipboard is given back here, not left to paste()'s timer.
  close(cx) {
    this.closed = true;
    const text = giveBack(this.borrowed, cx.read_from_clipboard());
    this.borrowed = null;
    if (text !== null) cx.write_to_clipboard(text);
  }

  async capture(cx) {
    const target = targetOf(focused(), spaces());
    if (target.error) {
      notify({ title: "snip", body: NO_TARGET[target.error], level: "warning" });
      return;
    }
    const platform = window()?.platform ?? "linux";
    const home = appHome().replace(/[\\/]+$/, "");
    const sep = platform === "windows" ? "\\" : "/";
    const dir = [home, "data", "snip"].join(sep);
    const file = [dir, shotName(new Date())].join(sep);
    const cmd = captureCommand(platform, file);
    if (!cmd) {
      notify({ title: "snip", body: `Not supported on ${platform}.`, level: "warning" });
      return;
    }
    await mkdir(dir, { recursive: true });
    const r = await runSafe(exec, cmd.command, cmd.args, { timeout: 600000 });
    const hasFile = await exists(file);
    const result = outcome({ code: r.code, hasFile });
    if (result === "none") return;
    if (result === "fail") {
      const why = (r.stderr || r.stdout).trim().split(/\r?\n/)[0] || `exit ${r.code}`;
      const body = platform === "macos" ? `${why}\n${PERMISSION}` : why;
      notify({ title: "snip failed", body, level: "error" });
      return;
    }
    await this.paste(cx, target.terminal, quotePath(file, platform) + " ");
  }

  // terminal.paste reads the clipboard: borrow it, then give back the text it held.
  // The give-back happens in close(), which runs however the overlay goes.
  paste(cx, terminal, text) {
    this.borrowed = { before: cx.read_from_clipboard(), text };
    cx.write_to_clipboard(text);
    run("pane.focus", { terminal });
    run("terminal.paste");
    return new Promise((done) => cx.timer.after(600, () => done()));
  }

  render() {
    return div();
  }
}
