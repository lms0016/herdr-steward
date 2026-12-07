// Keys page: every binding in keys.json, marked default / added / changed against
// Herdr's defaults (default-keys.json), with search, rebinding, restore, remove and add.
// Missing defaults are written back when the page opens, unless the snapshot is from
// another Herdr version. Keys Herdr already binds never reach a mod, so a new key can
// always be typed as well as pressed.
import { View, div } from "gpui-kit";
import { v_flex, h_flex, InputState, Input } from "gpui-base";
import { appHome, checking, commands, readTextFile, theme, updates, writeTextFile } from "herdr";
import {
  normalizeChord, chordFromEvent, isTerminalKey, parseKeysFile, classify, autoFill,
  findConflict, rebind, addKey, removeKey, restore, serialize, actionLabel,
} from "../keymap.js";
import { DESCRIPTIONS } from "../descriptions.js";

const join = (...parts) => [appHome().replace(/[\\/]+$/, ""), ...parts].join("\\");
const KEYS_PATH = () => join("keys.json");
const DEFAULTS_PATH = () => join("mods", "steward-settings", "default-keys.json");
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
    this.stale = null;        // "x.y.z" when the snapshot is from another Herdr version
    this.edit = null;         // { section, key, chord, confirm } while rebinding
    this.adding = null;       // { confirm } while the add row is open

    this.search = InputState.new({ placeholder: "Search keys or actions" });
    this.search.on("change", (_e, cx) => cx.notify());
    this.keyInput = InputState.new({ placeholder: "or type it, e.g. ctrl-shift-t" });
    this.keyInput.on("change", (_e, cx) => this.typed(this.keyInput.value(), cx));
    this.keyInput.on("submit", (_e, cx) => this.guard(() => this.applyEdit(cx), cx));
    this.addSection = InputState.new({ value: "global" });
    this.addKeyInput = InputState.new({ placeholder: "key, e.g. ctrl-alt-p" });
    this.addAction = InputState.new({ placeholder: "action, e.g. mod.open:pinpoint" });
    for (const s of [this.addSection, this.addKeyInput, this.addAction]) s.on("change", (_e, cx) => { if (this.adding) this.adding.confirm = false; cx.notify(); });
    this.recordHandle = cx.focus_handle();

    if (checking()) return;
    cx.spawn(async (cx) => { await this.load(true); cx.notify(); });
  }

  async load(fill) {
    const [text, defaultsText] = await Promise.all([readTextFile(KEYS_PATH()), readTextFile(DEFAULTS_PATH())]);
    const snapshot = defaultsText ? JSON.parse(defaultsText) : { herdr: null, keys: [] };
    this.defaults = snapshot.keys;
    const running = updates()?.app?.version;
    this.stale = snapshot.herdr !== running ? `Default list is from ${snapshot.herdr}, Herdr is ${running}: run scripts/dump-default-keys.ps1` : null;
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
    this.keyInput.set_value("");
    this.recordHandle.focus();
    cx.notify();
  }

  typed(text, cx) {
    if (!this.edit) return;
    this.edit.chord = text.trim() ? normalizeChord(text) ?? `!${text.trim()}` : null;
    this.edit.confirm = false;
    cx.notify();
  }

  applyEdit(cx) {
    const e = this.edit;
    if (!e) return;
    // Read the typed box now rather than trusting its "change" events to have arrived.
    const typed = this.keyInput.value().trim();
    if (typed) e.chord = normalizeChord(typed) ?? `!${typed}`;
    if (!e.chord) { e.hint = "Press a key in the left box, or type one in the right box"; cx.notify(); return; }
    if (e.chord.startsWith("!")) { cx.notify(); return; }
    if (e.chord === e.key) { this.edit = null; cx.notify(); return; }
    if (findConflict(this.base(), e.section, e.chord, e.key) && !e.confirm) { e.confirm = true; cx.notify(); return; }
    this.save(rebind(this.base(), e.section, e.key, e.chord), `${e.key} is now ${e.chord}`, cx);
  }

  applyAdd(cx) {
    const section = this.addSection.value().trim();
    const key = normalizeChord(this.addKeyInput.value());
    const action = this.addAction.value().trim();
    if (!section || !key || !action) return;
    if (findConflict(this.base(), section, key) && !this.adding.confirm) { this.adding.confirm = true; cx.notify(); return; }
    this.addKeyInput.set_value("");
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

    const editor = (r) => {
      const e = this.edit;
      const bad = e.chord?.startsWith("!");
      const conflict = e.chord && !bad ? findConflict(this.base(), r.section, e.chord, r.key) : null;
      return v_flex().gap(6).px(8).py(8).mb(4).rounded(8).bg(t.hover)
        .child(h_flex().gap(8).items_center()
          .child(div().id("ss-record").track_focus(this.recordHandle).w(200).h(28).px(8).flex().items_center().rounded(6)
            .border_1().border_color(t.accent).bg(t.background).text_size(12.5).cursor_pointer()
            .text_color(e.chord && !bad ? t.foreground : t.dim)
            .on_click(() => this.recordHandle.focus())
            .on_key_down((ev, cx) => {
              cx.stop_propagation(); // Escape here cancels the edit, not the dialog
              if (ev.key === "escape") { this.edit = null; cx.notify(); return; }
              if (ev.key === "enter") { this.guard(() => this.applyEdit(cx), cx); return; }
              const chord = chordFromEvent(ev);
              // Clear the typed box first: if set_value fires "change", typed("") must not wipe the chord.
              if (chord) { this.keyInput.set_value(""); this.edit.chord = chord; this.edit.confirm = false; cx.notify(); }
            })
            .child(e.chord && !bad ? e.chord : "Press a key…"))
          .child(box(this.keyInput, 220))
          .child(div().flex_1())
          .child(button("ss-edit-save", e.confirm ? "Replace" : "Save", (cx) => this.applyEdit(cx), t.accent))
          .child(button("ss-edit-cancel", "Cancel", (cx) => { this.edit = null; cx.notify(); })))
        .when(bad, (el) => el.child(div().text_size(12).text_color(t.blocked).child(`Not a key: ${e.chord.slice(1)}`)))
        .when(!e.chord && Boolean(e.hint), (el) => el.child(div().text_size(12).text_color(t.blocked).child(e.hint)))
        .when(Boolean(conflict), (el) => el.child(div().text_size(12).text_color(t.working).child(`Replaces ${describe(conflict)}`)))
        .when(Boolean(e.chord) && !bad && isTerminalKey(e.chord), (el) => el.child(div().text_size(12).text_color(t.working)
          .child(`Programs in the terminal use ${e.chord}`)))
        .child(div().text_size(11.5).text_color(t.dim).child("Keys Herdr already uses run instead of being recorded: type those."));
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

    const addRow = () => {
      if (!this.adding) return button("ss-add-open", "+ Add shortcut", (cx) => { this.adding = { confirm: false }; cx.notify(); }, t.accent);
      const typed = this.addAction.value().trim();
      const hints = typed && !typed.includes(":") ? (commands() ?? []).map((c) => c.name).filter((n) => n.startsWith(typed) && n !== typed).slice(0, 6) : [];
      const key = normalizeChord(this.addKeyInput.value());
      const conflict = key ? findConflict(this.base(), this.addSection.value().trim(), key) : null;
      return v_flex().gap(6).px(8).py(8).rounded(8).bg(t.hover)
        .child(h_flex().gap(8).items_center()
          .child(box(this.addSection, 120)).child(box(this.addKeyInput, 170)).child(box(this.addAction, 240))
          .child(div().flex_1())
          .child(button("ss-add-save", this.adding.confirm ? "Replace" : "Add", (cx) => this.applyAdd(cx), t.accent))
          .child(button("ss-add-cancel", "Cancel", (cx) => { this.adding = null; cx.notify(); })))
        .when(hints.length > 0, (el) => el.child(h_flex().gap(4).children(hints.map((n) =>
          button(`ss-hint-${n}`, n, (cx) => { this.addAction.set_value(n); cx.notify(); })))))
        .when(Boolean(this.addKeyInput.value().trim()) && !key, (el) => el.child(div().text_size(12).text_color(t.blocked).child(`Not a key: ${this.addKeyInput.value().trim()}`)))
        .when(Boolean(conflict), (el) => el.child(div().text_size(12).text_color(t.working).child(`Replaces ${describe(conflict)}`)))
        .when(Boolean(key) && isTerminalKey(key), (el) => el.child(div().text_size(12).text_color(t.working).child(`Programs in the terminal use ${key}`)));
    };

    return v_flex().size_full().min_h(0).gap(10).text_size(13)
      .child(h_flex().items_center().gap(10)
        .child(div().text_size(15).font_semibold().text_color(t.foreground).child("Keys"))
        .child(div().text_size(12).text_color(t.dim).child(this.map ? "keys.json" : "no keys.json: Herdr's defaults")))
      .when(Boolean(this.error), (el) => el.child(div().text_color(t.blocked).child(`keys.json can't be read: ${this.error}. Fix it by hand; nothing here is saved.`)))
      .when(Boolean(this.stale), (el) => el.child(div().text_color(t.working).child(this.stale)))
      .when(Boolean(this.notice), (el) => el.child(div().text_color(t.done).child(this.notice)))
      .child(box(this.search, 320).h(32))
      .child(v_flex().flex_1().min_h(0).overflow_y_scrollbar().gap(10)
        .children(sections.map((s) => v_flex().gap(1)
          .child(div().text_size(11.5).font_medium().text_color(t.dim).child(s))
          .children(shown.filter((r) => r.section === s).map(row)))))
      .when(!readOnly, (el) => el.child(addRow()));
  }
}
