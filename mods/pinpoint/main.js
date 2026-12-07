// pinpoint: click a spot in the Herdr window to tell an agent "here".
//
// `mod.open` shows it as a frameless window overlay covering the whole window
// (see mod.json). Sizes are a share of the window only below 1, hence 0.9999.
// It waits for one left click, or Esc.
//
// A window overlay draws under dialogs, so clicks on an open dialog go to the
// dialog. When anything else is open, pinpoint reopens itself as a dialog on
// top (it dims the window, screenshot included; the ring matters more).

import { View, div } from "gpui-kit";
import { h_flex } from "gpui-base";
import { props, openOverlay, closeOverlay, checking, exec, notify, theme, appHome, settings } from "herdr";
import { shotName, parseStatus, locatorText, needsDialog } from "./format.js";
import { runSafe } from "./run.js";

const ON_TOP = {
  mod: "pinpoint", kind: "dialog", modal: true, frame: "none",
  width: 0.9999, height: 0.9999, props: { onTop: true },
};

export default class Pinpoint extends View {
  init(_props, cx) {
    this.size = null;
    if (checking()) return;
    this.handle = cx.focus_handle();
    this.handle.focus();
    // The copy on top must not check again, or it would reopen forever.
    if (!props()?.onTop) cx.spawn(async () => {
      const status = parseStatus((await runSafe(exec, "herdr-app", ["status"])).stdout);
      // Esc may have closed pinpoint while status was running.
      if (this.closed || !needsDialog(status.overlays) || this.busy) return;
      openOverlay(ON_TOP);
      this.close();
    });
  }

  zoom() {
    return Number(settings().zoom) || 1;
  }

  // Once closed, pending work must not copy, notify or reopen anything.
  close() {
    if (this.closed) return;
    this.closed = true;
    closeOverlay(props().overlay);
  }

  // Mark the spot, shoot the window with the mark on it, copy the locator, leave.
  onPick(x, y, cx) {
    if (this.busy) return;
    this.busy = true;
    this.mark = { x, y };
    cx.notify();
    // Give the mark a frame to paint before the screenshot.
    cx.timer.after(80, (cx) => cx.spawn(async (cx) => {
      const home = appHome();
      const sep = home.includes("\\") ? "\\" : "/";
      const shot = [home, "data", "pinpoint", shotName(new Date())].join(sep);
      const r = await runSafe(exec, "herdr-app", ["shot", shot]);
      if (this.closed) return;
      if (r.code !== 0) {
        notify({ title: "pinpoint failed", body: (r.stderr || r.stdout).trim().split(/\r?\n/)[0], level: "error" });
        this.close();
        return;
      }
      const status = parseStatus((await runSafe(exec, "herdr-app", ["status"])).stdout);
      if (this.closed) return;
      const size = this.size ?? { width: 0, height: 0 };
      cx.write_to_clipboard(locatorText({
        layout: status.layout, x, y, width: size.width, height: size.height,
        zoom: this.zoom(), overlays: status.overlays, shot,
      }));
      this.close();
      notify({ title: "Location copied", body: shot.split(sep).pop(), level: "success" });
    }));
  }

  render(cx) {
    const t = theme();
    return div()
      .id("root")
      .size_full()
      .relative()
      .when(this.handle, (el) => el.track_focus(this.handle))
      .on_key_down((e, cx) => {
        if (e.key !== "escape") return;
        this.close();
        cx.stop_propagation();
      })
      .on_size_change((size, cx) => { this.size = size; cx.notify(); })
      // Swallow the press and act on the release: closing on the press would
      // let the release land on whatever is underneath (sidebar rows navigate on it).
      // A release without a press here (the button was already down when
      // pinpoint opened) is not a pick.
      .on_mouse_down("left", (_e, cx) => { this.pressed = true; cx.stop_propagation(); })
      .on_mouse_up("left", (e, cx) => {
        cx.stop_propagation();
        if (!this.pressed) return;
        this.onPick(e.position.x, e.position.y, cx);
      })
      .when(this.mark, (el) => el.child(
        // Event positions are window px; element lengths are unzoomed px.
        div().absolute().left(this.mark.x / this.zoom() - 14).top(this.mark.y / this.zoom() - 14).w(28).h(28)
          .rounded(14).border_3().border_color(t.accent),
      ))
      .when(!this.busy, (el) => el.child(
        h_flex().w_full().justify_center().pt(12).child(
          div().px(12).py(6).rounded(6).bg(t.popover).border_1().border_color(t.border)
            .text_size(12).text_color(t.foreground)
            .child("Click the spot to point at. Esc to cancel."),
        ),
      ));
  }
}
