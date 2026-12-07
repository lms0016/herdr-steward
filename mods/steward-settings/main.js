// steward-settings: herdr-steward's own settings dialog. Pages on the left, the active page
// on the right, and a link to Herdr's built-in settings, which this dialog does not repeat.
// Add a page: one entry in PAGES, a View under pages/ created with { embedded: true }.
import { View, div } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { props, closeOverlay, run, theme } from "herdr";
import KeysPage from "./pages/keys.js";

const PAGES = [
  { id: "keys", title: "Keys", view: KeysPage },
];

export default class StewardSettings extends View {
  init(_props, cx) {
    this.active = PAGES[0].id;
    // Views must be created outside render: make every page up front.
    this.views = Object.fromEntries(PAGES.map((p) => [p.id, cx.new(p.view, { embedded: true })]));
    this.handle = cx.focus_handle();
  }

  close() {
    closeOverlay(props().overlay);
  }

  render(cx) {
    const t = theme();
    const tab = (p) => {
      const on = p.id === this.active;
      return div().id(`ss-tab-${p.id}`).h(30).px(10).flex().items_center().rounded(7).cursor_pointer()
        .text_color(on ? t.foreground : t.muted).when(on, (el) => el.bg(t.hover))
        .hover((s) => s.bg(t.hover).text_color(t.foreground))
        .on_click((_e, cx) => { this.active = p.id; cx.notify(); })
        .child(p.title);
    };
    return h_flex()
      .id("steward-settings")
      .track_focus(this.handle)
      .on_key_down((e) => { if (e.key === "escape") this.close(); })
      .size_full()
      .min_h(0)
      .bg(t.popover)
      .text_size(13)
      .child(
        v_flex().w(180).flex_none().h_full().p(12).gap(2).border_r_1().border_color(t.border)
          .child(div().px(10).pb(10).text_size(15).font_semibold().text_color(t.foreground).child("Settings"))
          .children(PAGES.map(tab))
          .child(div().flex_1())
          .child(div().id("ss-herdr-settings").h(30).px(10).flex().items_center().rounded(7).cursor_pointer()
            .text_color(t.muted).hover((s) => s.bg(t.hover).text_color(t.foreground))
            .on_click(() => { this.close(); run("app.settings"); })
            .child("Herdr settings →")))
      .child(v_flex().flex_1().min_w(0).h_full().min_h(0).p(18).child(this.views[this.active]));
  }
}
