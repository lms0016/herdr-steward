// pinpoint: click a spot in the Herdr window to tell an agent "here".
//
// `mod.open` shows it as a frameless window overlay covering the whole window
// (see mod.json). Sizes are a share of the window only below 1, hence 0.9999.
// It waits for one left click, or Esc.

import { View, div } from "gpui-kit";
import { h_flex } from "gpui-base";
import { props, closeOverlay, checking, exec, notify, theme } from "herdr";

export default class Pinpoint extends View {
  init(_props, cx) {
    this.size = null;
    if (checking()) return;
    this.handle = cx.focus_handle();
    this.handle.focus();
  }

  close() {
    closeOverlay(props().overlay);
  }

  // Task 1 probe: report the click and which window `herdr-app status` reaches.
  onPick(x, y, cx) {
    cx.spawn(async (cx) => {
      const r = await exec("herdr-app", ["status"]);
      let layout = "unknown";
      try { layout = JSON.parse(r.stdout).layout; } catch {}
      notify({ title: "pinpoint probe", body: `at=(${Math.round(x)},${Math.round(y)}) layout=${layout} size=${JSON.stringify(this.size)}` });
      this.close();
    });
  }

  render(cx) {
    const t = theme();
    return div()
      .id("root")
      .size_full()
      .when(this.handle, (el) => el.track_focus(this.handle))
      .on_key_down((e, cx) => {
        if (e.key !== "escape") return;
        this.close();
        cx.stop_propagation();
      })
      .on_size_change((size, cx) => { this.size = size; cx.notify(); })
      // Swallow the press and act on the release: closing on the press would
      // let the release land on whatever is underneath (sidebar rows navigate on it).
      .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
      .on_mouse_up("left", (e, cx) => {
        cx.stop_propagation();
        this.onPick(e.position.x, e.position.y, cx);
      })
      .child(
        h_flex().w_full().justify_center().pt(12).child(
          div().px(12).py(6).rounded(6).bg(t.popover).border_1().border_color(t.border)
            .text_size(12).text_color(t.foreground)
            .child("Click the spot to point at. Esc to cancel."),
        ),
      );
  }
}
