import { test } from "node:test";
import assert from "node:assert/strict";
import { shotName, quotePath, targetOf, captureCommand, outcome, giveBack } from "../mods/snip/rules.js";

test("shotName pads every field", () => {
  assert.equal(shotName(new Date(2026, 0, 2, 3, 4, 5)), "2026-01-02-030405.png");
});

test("quotePath leaves a plain unix path bare", () => {
  assert.equal(quotePath("/Users/alan/.config/herdr-app/data/snip/a.png", "macos"),
    "/Users/alan/.config/herdr-app/data/snip/a.png");
});

test("quotePath single-quotes unix paths with spaces or quotes", () => {
  assert.equal(quotePath("/Users/a b/x.png", "macos"), "'/Users/a b/x.png'");
  assert.equal(quotePath("/Users/o'neil/x.png", "macos"), "'/Users/o'\\''neil/x.png'");
});

test("quotePath double-quotes windows paths only when needed", () => {
  assert.equal(quotePath("C:\\Users\\alan\\x.png", "windows"), "C:\\Users\\alan\\x.png");
  assert.equal(quotePath("C:\\Users\\Alan Lin\\x.png", "windows"), "\"C:\\Users\\Alan Lin\\x.png\"");
});

test("targetOf needs a terminal", () => {
  assert.deepEqual(targetOf({ terminal: null, space: "s1" }, []), { error: "no-terminal" });
  assert.deepEqual(targetOf(null, []), { error: "no-terminal" });
});

test("targetOf refuses a terminal on another machine", () => {
  assert.deepEqual(targetOf({ terminal: "t3", space: "s1" }, [{ id: "s1", machine: "back" }]), { error: "remote" });
});

test("targetOf keeps a local terminal", () => {
  assert.deepEqual(targetOf({ terminal: "t3", space: "s1" }, [{ id: "s1", machine: null }]), { terminal: "t3" });
});

test("captureCommand on macos asks for a box only", () => {
  assert.deepEqual(captureCommand("macos", "/a.png"), { command: "screencapture", args: ["-i", "-s", "/a.png"] });
});

test("captureCommand on windows asks for the box before the slow setup", () => {
  const script = captureCommand("windows", "C:\\a.png").args[3];
  assert.ok(script.indexOf("ms-screenclip:") < script.indexOf("Add-Type"));
});

test("captureCommand on windows runs one Windows PowerShell script", () => {
  const cmd = captureCommand("windows", "C:\\h\\data\\snip\\a.png");
  assert.equal(cmd.command, "powershell.exe");
  assert.deepEqual(cmd.args.slice(0, 3), ["-NoProfile", "-NonInteractive", "-Command"]);
  assert.equal(cmd.args.length, 4);
  assert.match(cmd.args[3], /ms-screenclip:/);
  assert.match(cmd.args[3], /'C:\\h\\data\\snip\\a\.png'/);
});

test("captureCommand on windows doubles every kind of single quote in the path", () => {
  const script = captureCommand("windows", "C:\\o'neil\\b\u2019c.png").args[3];
  assert.match(script, /'C:\\o''neil\\b\u2019\u2019c\.png'/);
});

test("captureCommand on windows keeps double quotes off the command line", () => {
  // exec has to quote the script as one argument; a bare " inside would split it.
  assert.doesNotMatch(captureCommand("windows", "C:\\a.png").args[3], /"/);
});

test("captureCommand has nothing for linux", () => {
  assert.equal(captureCommand("linux", "/a.png"), null);
});

test("outcome: a file wins, exit 0 or 1 without one is a quiet cancel, anything else fails", () => {
  assert.equal(outcome({ code: 0, hasFile: true }), "ok");
  assert.equal(outcome({ code: 1, hasFile: false }), "none");
  assert.equal(outcome({ code: 0, hasFile: false }), "none");
  assert.equal(outcome({ code: -1, hasFile: false }), "fail");
  assert.equal(outcome({ code: 2, hasFile: false }), "fail");
});

test("giveBack returns the borrowed text while the path is still on the clipboard", () => {
  assert.equal(giveBack({ before: "hello", text: "/a.png " }, "/a.png "), "hello");
});

test("giveBack leaves a clipboard the person changed since", () => {
  assert.equal(giveBack({ before: "hello", text: "/a.png " }, "something new"), null);
});

test("giveBack has nothing when nothing was borrowed or there was no text", () => {
  assert.equal(giveBack(null, "/a.png "), null);
  assert.equal(giveBack({ before: undefined, text: "/a.png " }, "/a.png "), null);
  assert.equal(giveBack({ before: null, text: "/a.png " }, "/a.png "), null);
});
