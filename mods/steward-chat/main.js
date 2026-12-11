// steward-chat: a read-only discussion between several coding agents.
// Opened from the palette it is the start form (an overlay); opened as a tab with
// props { state } it shows that discussion.

import { View } from "gpui-kit";
import { props } from "herdr";
import StartView from "./start-view.js";
import ChatView from "./chat-view.js";

export default class StewardChat extends View {
  init(_props, cx) {
    const p = props() ?? {};
    // Views must be created outside render.
    this.view = p.state ? cx.new(ChatView, { state: p.state }) : cx.new(StartView, { overlay: p.overlay ?? null });
  }

  render() {
    return this.view;
  }
}
