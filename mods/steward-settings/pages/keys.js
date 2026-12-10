// Keys page: every binding in keys.json, marked default / added / changed against
// Herdr's defaults (default-keys.json), with search, rebinding, restore, remove and add.
// Missing defaults are written back when the page opens, unless the snapshot is from
// another Herdr version or another platform (default-keys.<platform>.json). Keys are recorded by pressing them; keys Herdr already binds run
// instead of reaching a mod, so those can't be chosen here (the person's call: no typing).
import { View, div } from "gpui-kit";
import { v_flex, h_flex, InputState, Input, Popup } from "gpui-base";
import { appHome, checking, commands, layouts, readTextFile, theme, updates, window, writeTextFile } from "herdr";
import {
  chordFromEvent, isTerminalKey, parseKeysFile, classify, autoFill,
  findConflict, rebind, addKey, removeKey, restore, serialize, actionLabel,
  sectionChoices, filterChoices, choiceValue, defaultsFile, snapshotProblem, unboundMods,
} from "../keymap.js";
import { DESCRIPTIONS, STEWARD_MODS } from "../descriptions.js";

// The home's own separator: a Windows home has backslashes, a macOS one has none.
const join = (...parts) => {
  const home = appHome().replace(/[\\/]+$/, "");
  return [home, ...parts].join(home.includes("\\") ? "\\" : "/");
};
const KEYS_PATH = () => join("keys.json");
const DEFAULTS_PATH = (platform) => join("mods", "steward-settings", defaultsFile(platform));
const ORDER = (s) => (s === "global" ? 0 : s === "terminal" ? 1 : s.startsWith("layout:") ? 2 : 3);
const describe = (action) => (typeof action === "string" && DESCRIPTIONS[action]) || actionLabel(action);

export default class KeysPage extends View {
  init(_props, cx) {
    this.text = null;         // keys.json as read: the expected text for the next write
    this.newline = true;      // keep the file's trailing newline
    this.map = null;          // parsed keys.json, null when there is none
    this.defaults = [];
    this.error = null;        // keys.json can't be read as JSON: page is read-only
    this.notice = null;       // one line at the top: what happened last
    this.stale = null;        // why the snapshot is not trusted (version, platform, missing)
    this.edit = null;         // { section, key, chord, confirm } while rebinding
    this.adding = null;       // { chord, confirm, list, hi, picked } while the add row is open

    this.search = InputState.new({ placeholder: "Search keys or actions" });
    this.search.on("change", (_e, cx) => cx.notify());
    this.addSection = InputState.new({ value: "global" });
    this.addAction = InputState.new({ placeholder: "action: type to search" });
    for (const s of [this.addSection, this.addAction]) s.on("change", (_e, cx) => { if (this.adding) this.adding.confirm = false; cx.notify(); });
    // Section and action are dropdowns: focusing or typing opens the list, Enter picks.
    for (const [which, s] of [["section", this.addSection], ["action", this.addAction]]) {
      s.on("focus", (_e, cx) => { this.openList(which); cx.notify(); });
      // A pick sets the box, which fires "change": that one must not reopen the list.
      s.on("change", (_e, cx) => { if (this.adding && s.value() !== this.adding.picked) { this.openList(which); cx.notify(); } });
      s.on("submit", (_e, cx) => this.guard(() => this.submitList(which, cx), cx));
    }
    this.recordHandle = cx.focus_handle();
    this.addRecordHandle = cx.focus_handle();

    if (checking()) return;
    cx.spawn(async (cx) => { await this.load(true); cx.notify(); });
  }

  async load(fill) {
    const platform = window()?.platform;
    const [text, defaultsText] = await Promise.all([readTextFile(KEYS_PATH()), readTextFile(DEFAULTS_PATH(platform))]);
    const snapshot = defaultsText ? JSON.parse(defaultsText) : null;
    this.stale = snapshotProblem(snapshot, updates()?.app?.version, platform);
    // Another platform's defaults would mark every key wrongly: compare against nothing instead.
    this.defaults = snapshot?.platform === platform ? snapshot.keys : [];
    const { map, error } = parseKeysFile(text);
    this.text = text;
    this.newline = text == null || text.endsWith("\n");
    this.map = map;
    this.error = error;
    if (!fill || error || this.stale) return;
    const { map: filled, added } = autoFill(map, this.defaults);
    if (added.length === 0) return;
    const failed = await this.write(filled);
    // Not the person's edit that failed: say what didn't happen and how to retry.
    this.notice = failed
      ? `Missing default keys not added (${failed}); keys.json reloaded. Reopen Keys to retry`
      : `Added ${added.length} missing default key${added.length > 1 ? "s" : ""}: ${added.map((d) => d.keys).join(", ")}`;
  }

  // The map edits start from: the file, or Herdr's defaults when there is no file yet.
  base() {
    if (this.map) return this.map;
    const map = {};
    for (const d of this.defaults) (map[d.section] ??= {})[d.keys] = d.action;
    return map;
  }

  // Writes keys.json only if nobody changed it since it was read. On failure reloads the
  // file and returns the error text, for the caller to word; null on success.
  async write(map) {
    const text = serialize(map, this.newline);
    try {
      await writeTextFile(KEYS_PATH(), text, this.text);
      this.text = text;
      this.map = map;
      return null;
    } catch (e) {
      await this.load(false);
      return String(e?.message ?? e);
    }
  }

  save(map, message, cx) {
    this.edit = null;
    this.adding = null;
    cx.spawn(async (cx) => {
      const failed = await this.write(map);
      this.notice = failed ? `Not saved (${failed}); keys.json reloaded` : message;
      cx.notify();
    });
  }

  // Errors thrown in click handlers vanish silently: show them on the page instead.
  guard(fn, cx) {
    try {
      fn();
    } catch (e) {
      this.notice = `Error: ${String(e?.message ?? e)}`;
      cx.notify();
    }
  }

  startEdit(row, cx) {
    this.edit = { section: row.section, key: row.key, chord: null, confirm: false };
    this.recordHandle.focus();
    cx.notify();
  }

  applyEdit(cx) {
    const e = this.edit;
    if (!e) return;
    if (!e.chord) { e.hint = "Press the new key in the box first"; cx.notify(); return; }
    if (e.chord === e.key) { this.edit = null; cx.notify(); return; }
    if (findConflict(this.base(), e.section, e.chord, e.key) && !e.confirm) { e.confirm = true; cx.notify(); return; }
    this.save(rebind(this.base(), e.section, e.key, e.chord), `${e.key} is now ${e.chord}`, cx);
  }

  // "Add key" on a Not bound row: the add row, ready to record a key for that mod.
  startAddFor(name, cx) {
    const action = `mod.open:${name}`;
    this.adding = { chord: null, confirm: false, list: null, hi: 0, picked: "global" };
    if (this.addSection.value() !== "global") this.addSection.set_value("global");
    this.adding.picked = action;
    this.addAction.set_value(action);
    this.adding.list = null;
    this.addRecordHandle.focus();
    cx.notify();
  }

  openList(which) {
    if (!this.adding) return;
    if (this.adding.list !== which) this.adding.hi = 0;
    this.adding.list = which;
  }

  listState(which) {
    return which === "section" ? this.addSection : this.addAction;
  }

  // Everything the list for `which` offers, before filtering by the box's text.
  listChoices(which) {
    if (which === "section") return sectionChoices(this.map, this.defaults, layouts() ?? []).map((name) => ({ name }));
    return (commands() ?? []).map((c) => ({ name: c.name, args: c.args, about: c.about }));
  }

  listItems(which) {
    return filterChoices(this.listChoices(which), this.listState(which).value());
  }

  pick(which, choice, cx) {
    const state = this.listState(which);
    const value = choiceValue(choice);
    this.adding.picked = value;
    this.adding.list = null;
    state.set_value(value);
    if (value.endsWith(":")) state.focus(); // the argument is typed next
    cx.notify();
  }

  // Enter in a dropdown's box: pick the highlighted choice, or add once the list is shut.
  submitList(which, cx) {
    const items = this.adding?.list === which ? this.listItems(which) : [];
    if (items.length > 0) this.pick(which, items[Math.min(this.adding.hi, items.length - 1)], cx);
    else this.applyAdd(cx);
  }

  applyAdd(cx) {
    const section = this.addSection.value().trim();
    const key = this.adding.chord;
    const action = this.addAction.value().trim();
    if (!key) { this.adding.hint = "Press the new key in the box first"; cx.notify(); return; }
    if (!section || !action) return;
    if (findConflict(this.base(), section, key) && !this.adding.confirm) { this.adding.confirm = true; cx.notify(); return; }
    this.addAction.set_value("");
    this.save(addKey(this.base(), section, key, action), `Added ${key}`, cx);
  }

  render(cx) {
    const t = theme();
    const readOnly = Boolean(this.error);
    // Unreadable keys.json: show no rows rather than Herdr's defaults as if they were in effect.
    const { rows } = readOnly ? { rows: [] } : classify(this.map, this.defaults);
    const f = this.search.value().trim().toLowerCase();
    const shown = rows.filter((r) => !f || r.key.includes(f) || JSON.stringify(r.action).toLowerCase().includes(f) || describe(r.action).toLowerCase().includes(f));
    const sections = [...new Set(shown.map((r) => r.section))].sort((a, b) => ORDER(a) - ORDER(b) || a.localeCompare(b));

    const button = (id, label, onClick, color = t.muted) => div().id(id).px(8).h(24).flex().items_center().rounded(6)
      .cursor_pointer().text_size(12).text_color(color).hover((s) => s.bg(t.hover).text_color(t.foreground))
      .on_click((_e, cx) => this.guard(() => onClick(cx), cx)).child(label);
    const box = (state, w) => Input.new(state).h(28).w(w).px(8).rounded(6).border_1().border_color(t.border).bg(t.background).text_size(12.5).text_color(t.foreground);

    const tag = (r) => {
      if (r.kind === "default") return div().text_color(t.dim).child("default");
      if (r.kind === "added") return div().text_color(t.accent).child("added");
      const was = r.kind === "moved" ? r.original.key : actionLabel(r.original.action);
      return div().text_color(t.working).child(`changed (was ${was})`);
    };

    // A box that records the next chord pressed in it. Keys Herdr already binds never arrive.
    const recorder = (id, handle, w, chord, { onChord, onEnter, onEscape }) => div().id(id).track_focus(handle)
      .w(w).h(28).px(8).flex().items_center().rounded(6)
      .border_1().border_color(t.accent).bg(t.background).text_size(12.5).cursor_pointer()
      .text_color(chord ? t.foreground : t.dim)
      .on_click(() => handle.focus())
      .on_key_down((ev, cx) => {
        cx.stop_propagation(); // Escape here cancels the row, not the dialog
        if (ev.key === "escape") { onEscape(cx); return; }
        if (ev.key === "enter") { this.guard(() => onEnter(cx), cx); return; }
        const c = chordFromEvent(ev);
        if (c) onChord(c, cx);
      })
      .child(chord ?? "Press a key…");

    const alreadyUsed = () => div().text_size(11.5).text_color(t.dim)
      .child("Keys Herdr already uses run instead of being recorded: change those in keys.json.");

    const editor = (r) => {
      const e = this.edit;
      const conflict = e.chord ? findConflict(this.base(), r.section, e.chord, r.key) : null;
      return v_flex().gap(6).px(8).py(8).mb(4).rounded(8).bg(t.hover)
        .child(h_flex().gap(8).items_center()
          .child(recorder("ss-record", this.recordHandle, 200, e.chord, {
            onChord: (c, cx) => { this.edit.chord = c; this.edit.confirm = false; cx.notify(); },
            onEnter: (cx) => this.applyEdit(cx),
            onEscape: (cx) => { this.edit = null; cx.notify(); },
          }))
          .child(div().flex_1())
          .child(button("ss-edit-save", e.confirm ? "Replace" : "Save", (cx) => this.applyEdit(cx), t.accent))
          .child(button("ss-edit-cancel", "Cancel", (cx) => { this.edit = null; cx.notify(); })))
        .when(!e.chord && Boolean(e.hint), (el) => el.child(div().text_size(12).text_color(t.blocked).child(e.hint)))
        .when(Boolean(conflict), (el) => el.child(div().text_size(12).text_color(t.working).child(`Replaces ${describe(conflict)}`)))
        .when(Boolean(e.chord) && isTerminalKey(e.chord), (el) => el.child(div().text_size(12).text_color(t.working)
          .child(`Programs in the terminal use ${e.chord}`)))
        .child(alreadyUsed());
    };

    const row = (r) => {
      const editable = !readOnly;
      const editing = this.edit && this.edit.section === r.section && this.edit.key === r.key;
      const line = h_flex().id(`ss-row-${r.section}-${r.key}`).h(30).px(8).gap(10).items_center().rounded(6).hover((s) => s.bg(t.hover))
        .child(div().id(`ss-key-${r.section}-${r.key}`).w(170).flex_none().text_color(t.accent)
          .when(editable, (el) => el.cursor_pointer().on_click((_e, cx) => this.startEdit(r, cx)))
          .child(r.key))
        .child(div().flex_1().min_w(0).truncate().text_color(t.foreground).child(describe(r.action)))
        .child(div().text_size(12).child(tag(r)))
        .when(editable && (r.kind === "moved" || r.kind === "changed"),
          (el) => el.child(button(`ss-restore-${r.section}-${r.key}`, "Restore", (cx) => this.save(restore(this.base(), r), `Restored ${r.original.key}`, cx))))
        .when(editable && r.kind === "added",
          (el) => el.child(button(`ss-remove-${r.section}-${r.key}`, "Remove", (cx) => this.save(removeKey(this.base(), r.section, r.key), `Removed ${r.key}`, cx))));
      return editing ? v_flex().child(line).child(editor(r)) : line;
    };

    // The add row's section and action boxes, with their choices in a list above them.
    const dropdown = (which, w, listW) => {
      const open = this.adding.list === which;
      const items = open ? this.listItems(which) : [];
      const hi = Math.max(0, Math.min(this.adding.hi, items.length - 1));
      const field = div().id(`ss-add-${which}`).flex_none()
        .on_click((_e, cx) => { this.openList(which); cx.notify(); })
        .on_key_down((ev, cx) => {
          if (!open) return;
          if (ev.key === "escape") { cx.stop_propagation(); this.adding.list = null; cx.notify(); }
          if (ev.key === "down" || ev.key === "up") {
            cx.stop_propagation();
            this.adding.hi = Math.max(0, Math.min(items.length - 1, hi + (ev.key === "down" ? 1 : -1)));
            cx.notify();
          }
        })
        .child(box(this.listState(which), w));
      const list = v_flex().id(`ss-add-${which}-list`).w(listW).max_h(260).overflow_y_scrollbar().p(4)
        .rounded(8).border_1().border_color(t.border).bg(t.popover)
        .on_mouse_down_out((_e, cx) => { this.adding.list = null; cx.notify(); })
        .children(items.map((c, i) => h_flex().id(`ss-opt-${which}-${i}`).h(26).px(8).gap(10).flex_none().items_center()
          .rounded(6).cursor_pointer().when(i === hi, (el) => el.bg(t.hover)).hover((s) => s.bg(t.hover))
          .on_click((_e, cx) => this.guard(() => this.pick(which, c, cx), cx))
          .child(div().flex_none().text_size(12.5).text_color(t.foreground).child(c.name))
          .when(Boolean(c.about), (el) => el.child(div().flex_1().min_w(0).truncate().text_size(11.5).text_color(t.dim).child(c.about)))));
      return Popup.new(`ss-add-${which}-popup`, field).anchor("bottom_left")
        .when(items.length > 0, (el) => el.content(list));
    };

    const addRow = () => {
      if (!this.adding) return button("ss-add-open", "+ Add shortcut", (cx) => { this.adding = { chord: null, confirm: false, list: null, hi: 0, picked: null }; cx.notify(); }, t.accent);
      const key = this.adding.chord;
      const conflict = key ? findConflict(this.base(), this.addSection.value().trim(), key) : null;
      return v_flex().gap(6).px(8).py(8).rounded(8).bg(t.hover)
        .child(h_flex().gap(8).items_center()
          .child(dropdown("section", 150, 240))
          .child(recorder("ss-add-record", this.addRecordHandle, 170, this.adding.chord, {
            onChord: (c, cx) => { this.adding.chord = c; this.adding.confirm = false; this.adding.list = null; cx.notify(); },
            onEnter: (cx) => this.applyAdd(cx),
            onEscape: (cx) => { this.adding = null; cx.notify(); },
          }))
          .child(dropdown("action", 260, 460))
          .child(div().flex_1())
          .child(button("ss-add-save", this.adding.confirm ? "Replace" : "Add", (cx) => this.applyAdd(cx), t.accent))
          .child(button("ss-add-cancel", "Cancel", (cx) => { this.adding = null; cx.notify(); })))
        .when(Boolean(conflict), (el) => el.child(div().text_size(12).text_color(t.working).child(`Replaces ${describe(conflict)}`)))
        .when(!key && Boolean(this.adding.hint), (el) => el.child(div().text_size(12).text_color(t.blocked).child(this.adding.hint)))
        .when(Boolean(key) && isTerminalKey(key), (el) => el.child(div().text_size(12).text_color(t.working).child(`Programs in the terminal use ${key}`)))
        .child(alreadyUsed());
    };

    // herdr-steward's own mods with no key at all, and how else each can be opened.
    const unbound = readOnly ? [] : unboundMods(this.base(), Object.keys(STEWARD_MODS));
    const entry = (m) => [m.palette && `palette: ${m.palette}`, m.also].filter(Boolean).join(" · ");
    const notBound = () => v_flex().gap(1).px(8).py(6).rounded(8).border_1().border_color(t.border)
      .child(div().text_size(11.5).font_medium().text_color(t.working).child("Not bound: these mods have no key"))
      .children(unbound.map((name) => {
        const m = STEWARD_MODS[name];
        return h_flex().id(`ss-unbound-${name}`).h(28).gap(10).items_center()
          .child(div().w(130).flex_none().text_color(t.foreground).child(name))
          .child(div().flex_1().min_w(0).truncate().text_size(12).text_color(t.dim).child(m.about))
          .child(div().flex_none().text_size(12).text_color(entry(m) ? t.dim : t.working).child(entry(m) || "Only by a key"))
          .child(button(`ss-unbound-add-${name}`, "Add key", (cx) => this.startAddFor(name, cx), t.accent));
      }));

    return v_flex().size_full().min_h(0).gap(10).text_size(13)
      .child(h_flex().items_center().gap(10)
        .child(div().text_size(15).font_semibold().text_color(t.foreground).child("Keys"))
        .child(div().text_size(12).text_color(t.dim).child(this.map ? "keys.json" : "no keys.json: Herdr's defaults")))
      .when(Boolean(this.error), (el) => el.child(div().text_color(t.blocked).child(`keys.json can't be read: ${this.error}. Fix it by hand; nothing here is saved.`)))
      .when(Boolean(this.stale), (el) => el.child(div().text_color(t.working).child(this.stale)))
      .when(Boolean(this.notice), (el) => el.child(div().text_color(t.done).child(this.notice)))
      .when(unbound.length > 0, (el) => el.child(notBound()))
      .child(box(this.search, 320).h(32))
      .child(v_flex().flex_1().min_h(0).overflow_y_scrollbar().gap(10)
        .children(sections.map((s) => v_flex().gap(1)
          .child(div().text_size(11.5).font_medium().text_color(t.dim).child(s))
          .children(shown.filter((r) => r.section === s).map(row)))))
      .when(!readOnly, (el) => el.child(addRow()));
  }
}
