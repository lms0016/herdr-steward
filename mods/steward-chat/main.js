// steward-chat: a read-only discussion between several coding agents.
// Opened from the palette it is the start form (an overlay); opened as a tab with
// props { state } it shows that discussion.

import { View, div } from "gpui-kit";
import { v_flex } from "gpui-base";
import { props, theme } from "herdr";
import StartView from "./start-view.js";

// Stand-in until the chat view lands: shows which discussion this tab holds.
class PendingChatView extends View {
  init(p) {
    this.state = p?.state ?? "";
  }

  render() {
    const t = theme();
    return v_flex().size_full().p(18).gap(6).bg(t.background).text_size(13)
      .child(div().text_color(t.foreground).child("Discussion"))
      .child(div().selectable().text_size(12).text_color(t.muted).child(this.state));
  }
}

export default class StewardChat extends View {
  init(_props, cx) {
    const p = props() ?? {};
    // Views must be created outside render.
    this.view = p.state ? cx.new(PendingChatView, { state: p.state }) : cx.new(StartView, { overlay: p.overlay ?? null });
  }

  render() {
    return this.view;
  }
}
