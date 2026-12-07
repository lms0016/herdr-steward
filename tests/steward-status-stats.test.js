import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { STATS_SCRIPT, MAC_STATS_SCRIPT, statsCommand, parseStats, statsLabels, loadLevel } from "../mods/steward-status/stats.js";

const SAMPLE = '{"cpu":13,"free_kb":22727968,"total_kb":50175132,"gpu":"9, 3478, 4096"}';

test("parseStats reads cpu, ram and gpu", () => {
  const s = parseStats(SAMPLE);
  assert.equal(s.cpu, 13);
  assert.equal(s.ram.total.toFixed(1), "47.9");
  assert.equal(s.ram.used.toFixed(1), "26.2");
  assert.deepEqual({ util: s.gpu.util, used: s.gpu.used.toFixed(1), total: s.gpu.total.toFixed(1) },
    { util: 9, used: "3.4", total: "4.0" });
});

test("parseStats without an NVIDIA gpu", () => {
  assert.equal(parseStats('{"cpu":5,"free_kb":1048576,"total_kb":2097152,"gpu":null}').gpu, null);
});

test("parseStats clamps processor utility above 100 (turbo)", () => {
  assert.equal(parseStats('{"cpu":134,"free_kb":1,"total_kb":2,"gpu":null}').cpu, 100);
});

test("parseStats rejects garbage", () => {
  assert.equal(parseStats("not json"), null);
  assert.equal(parseStats('{"cpu":5}'), null);
  assert.equal(parseStats('{"cpu":5,"free_kb":1,"total_kb":0}'), null);
  assert.equal(parseStats('{"cpu":5,"free_kb":1,"total_kb":2,"gpu":"[N/A], 1, 2"}').gpu, null);
});

test("statsLabels formats every reading", () => {
  assert.deepEqual(statsLabels(parseStats(SAMPLE)).map((l) => l.text),
    ["CPU 13%", "RAM 26.2/47.9G", "GPU 9%", "VRAM 3.4/4.0G"]);
});

test("loadLevel thresholds", () => {
  assert.equal(loadLevel(69.9), "normal");
  assert.equal(loadLevel(70), "warm");
  assert.equal(loadLevel(90), "high");
});

// Runs the real script once: Windows only (pwsh and CIM), and slow on the
// first call after boot.
test("STATS_SCRIPT runs and parses on this machine", { skip: process.platform !== "win32", timeout: 90_000 }, () => {
  const out = execFileSync("pwsh", ["-NoProfile", "-NonInteractive", "-Command", STATS_SCRIPT], { encoding: "utf8", timeout: 90_000 });
  const s = parseStats(out);
  assert.ok(s, out);
  assert.ok(s.cpu >= 0 && s.cpu <= 100);
  assert.ok(s.ram.total > 0 && s.ram.used > 0 && s.ram.used <= s.ram.total);
});

test("statsCommand picks pwsh on Windows, sh on macOS, nothing on Linux", () => {
  assert.equal(statsCommand("windows").cmd, "pwsh");
  assert.equal(statsCommand("windows").args.at(-1), STATS_SCRIPT);
  assert.deepEqual(statsCommand("macos").args, ["-c", MAC_STATS_SCRIPT]);
  assert.equal(statsCommand("linux"), null);
  assert.equal(statsCommand(undefined), null);
});

test("the macOS script gives a reading parseStats accepts", { skip: process.platform !== "darwin" }, () => {
  const s = parseStats(execFileSync("/bin/sh", ["-c", MAC_STATS_SCRIPT], { encoding: "utf8" }));
  assert.ok(s, "parseStats returned null");
  assert.ok(s.cpu >= 0 && s.cpu <= 100);
  assert.ok(s.ram.total > 1 && s.ram.used > 0 && s.ram.used <= s.ram.total);
  assert.equal(s.gpu, null);
});
