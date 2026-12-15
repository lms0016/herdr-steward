import { test } from "node:test";
import assert from "node:assert/strict";
import { registerHooks } from "node:module";

// spaces.js imports the app's modules; only what SpaceList touches here is real enough to run.
const stub = `
  export const world = { spaces: [], panes: [], exec: null };
  export const spaces = () => world.spaces, panes = () => world.panes, machines = () => [];
  export const exec = (...args) => world.exec(...args);
  export const checking = () => true, shared = () => null, setShared = () => {}, run = () => {}, openOverlay = () => {};
  export const hc = async () => ({ code: 1 }), window = () => null, layoutOptions = () => ({});
  export const watchFolder = () => new Promise(() => {});
  export const div = null, svg = null, v_flex = null, h_flex = null;
`;
registerHooks({
  resolve: (name, context, next) => ["herdr", "gpui-kit", "gpui-base"].includes(name)
    ? { url: "stub:herdr", shortCircuit: true } : next(name, context),
  load: (url, context, next) => url === "stub:herdr" ? { format: "module", source: stub, shortCircuit: true } : next(url, context),
});
const { world } = await import("herdr");
const { SpaceList } = await import("../mods/steward-side/spaces.js");

const KEY = JSON.stringify(["home", "/home/a/.herdr/worktrees/x/fix"]);

test("a remembered worktree keeps its place while git is asked again", async () => {
  globalThis.localStorage = { getItem: (k) => (k === "places.main"
    ? JSON.stringify({ [KEY]: { main: "/m/Projects/OSS/x", linked: true } }) : null), setItem() {} };
  world.spaces = [{ id: "s", name: "fix", machine: "home", folder: "/home/a/.herdr/worktrees/x/fix", tabs: [] }];
  const list = new SpaceList({}, false);
  const at = () => list.placed(world.spaces)[0].rel;
  const cx = { notify() {} };
  assert.equal(at(), "OSS/x");
  world.exec = async () => { throw new Error("unreachable"); };
  await list.check(KEY, cx);
  assert.equal(at(), "OSS/x");
  const fails = [];
  world.exec = () => new Promise((_, no) => fails.push(no));
  const again = list.check(KEY, cx);
  assert.equal(at(), "OSS/x");
  for (const fail of fails) fail(new Error("unreachable"));
  await again;
  world.exec = async () => ({ code: 128, stdout: "", stderr: "fatal: not a git repository" });
  await list.check(KEY, cx);
  assert.equal(at(), null);
});
