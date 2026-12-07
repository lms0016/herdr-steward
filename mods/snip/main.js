// snip: box part of the screen and paste the PNG's path into the terminal that
// had focus, without Enter, so the agent there sees the picture.
//
// `mod.open` shows it as a 1x1 frameless overlay (see mod.json); the system's
// own picker does the boxing: macOS `screencapture -i -s`.

import { View, div } from "gpui-kit";
import { props, closeOverlay, checking, exec, notify, focused, spaces, window, appHome, run } from "herdr";
import { mkdir, exists } from "fs/promises";
import { shotName, quotePath, targetOf, captureCommand, outcome } from "./rules.js";
import { runSafe } from "./run.js";

const PERMISSION = "Allow Herdr in System Settings → Privacy & Security → Screen Recording.";
const NO_TARGET = {
  "no-terminal": "Click a terminal first.",
  remote: "snip only works with terminals on this machine.",
};

// One capture at a time, across instances: a second mod.open must not start another picker.
let busy = false;

export default class Snip extends View {
  init(_props, cx) {
    if (checking()) return;
    cx.spawn(async (cx) => {
      try {
        await this.capture(cx);
      } finally {
        this.close();
      }
    });
  }

  close() {
    if (this.closed) return;
    this.closed = true;
    closeOverlay(props().overlay);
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
    if (busy) return;
    busy = true;
    let r, hasFile;
    try {
      await mkdir(dir, { recursive: true });
      r = await runSafe(exec, cmd.command, cmd.args, { timeout: 600000 });
      hasFile = await exists(file);
    } finally {
      busy = false;
    }
    const result = outcome({ code: r.code, hasFile });
    if (result === "none") return;
    if (result === "fail") {
      const why = (r.stderr || r.stdout).trim().split(/\r?\n/)[0] || `exit ${r.code}`;
      notify({ title: "snip failed", body: `${why}\n${PERMISSION}`, level: "error" });
      return;
    }
    await this.paste(cx, target.terminal, quotePath(file, platform) + " ");
  }

  // terminal.paste reads the clipboard: borrow it, then give back the text it held.
  // Resolves after the give-back, so the overlay stays open (and its timer alive) until then.
  paste(cx, terminal, text) {
    const before = cx.read_from_clipboard();
    cx.write_to_clipboard(text);
    run("pane.focus", { terminal });
    run("terminal.paste");
    return new Promise((done) => cx.timer.after(600, (cx) => {
      if (before !== undefined && before !== null && cx.read_from_clipboard() === text) cx.write_to_clipboard(before);
      done();
    }));
  }

  render() {
    return div();
  }
}
