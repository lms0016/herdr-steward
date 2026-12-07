// steward-viewer: how to show a file. Pure (no "herdr" imports), tested in Node.

export const MAX_CHARS = 400000;
// Editor languages for extensions it does not know by name.
const LANG = { ts: "js", tsx: "js", mts: "js", cts: "js", jsx: "js", mjs: "js", toml: "yaml", jsonc: "json", svelte: "html", vue: "html" };

export function viewOf(path) {
  const name = String(path).split(/[\\/]/).pop();
  const dot = name.lastIndexOf(".");
  const ext = dot > 0 ? name.slice(dot + 1).toLowerCase() : "";
  if (ext === "md" || ext === "markdown") return { markdown: true, language: "markdown" };
  return { markdown: false, language: ext ? LANG[ext] ?? ext : "txt" };
}

// readTextFile's result -> the text to show, or why there is none.
export function contentOf(text) {
  if (text === null || text === undefined) return { error: "This file is no longer available" };
  if (text.includes("\0")) return { error: "Binary file · no preview" };
  if (text.length > MAX_CHARS) return { text: text.slice(0, MAX_CHARS) + "\n… (file truncated)" };
  return { text };
}
