// Keys page: every shortcut in keys.json by source, with editing (filled in by the next step).
import { View, div } from "gpui-kit";
import { theme } from "herdr";

export default class KeysPage extends View {
  render() {
    return div().text_color(theme().muted).child("Keys");
  }
}
