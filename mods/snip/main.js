// snip probe (throwaway): checks, from inside Herdr, whether screencapture -i
// shows its box picker, what focused() reports under mod.open, and what Esc returns.
import { View, div } from "gpui-kit";
import { props, closeOverlay, checking, exec, notify, focused, appHome } from "herdr";
import { mkdir, exists } from "fs/promises";

export default class SnipProbe extends View {
  init(_props, cx) {
    if (checking()) return;
    cx.spawn(async () => {
      const f = focused();
      const dir = appHome().replace(/[\\/]+$/, "") + "/data/snip";
      const file = `${dir}/probe-${Date.now()}.png`;
      let line;
      try {
        await mkdir(dir, { recursive: true });
        const t = Date.now();
        const r = await exec("screencapture", ["-i", "-s", file], { timeout: 600000 });
        const has = await exists(file);
        line = `terminal=${f?.terminal ?? "null"} code=${r.code} file=${has ? "yes" : "no"} ms=${Date.now() - t} err=${(r.stderr || "").trim().slice(0, 80)}`;
      } catch (e) {
        line = `terminal=${f?.terminal ?? "null"} threw=${String(e?.message ?? e).slice(0, 120)}`;
      }
      notify({ title: "snip probe", body: line, level: "info", timeout: 30000 });
      closeOverlay(props().overlay);
    });
  }

  render() {
    return div();
  }
}
