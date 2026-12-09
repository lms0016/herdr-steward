// steward-files: git marks keyed by the path the panel shows. Pure (no "herdr" imports), tested in Node.
//
// The shipped files mod keyed marks by `toplevel + "/" + path` and looked them up with
// `folder + "/" + path`. On Windows the folder a pane reports can be `D:\r` or `d:\r` while
// git prints `D:/r`, so no mark matched. Keys here are relative to the panel's folder instead,
// built from `git rev-parse --show-prefix`, so the folder's spelling never enters the key.

// Output of `git rev-parse --show-toplevel --show-prefix`: the toplevel, then the folder's
// path inside it ("" at the root, otherwise ending in "/").
export function repoPlace(stdout) {
  const [root = "", prefix = ""] = String(stdout).split(/\r?\n/);
  return { root, prefix };
}

// Output of `git status --porcelain=v1 -z` (paths relative to the toplevel), as marks for the
// entries under `prefix`, keyed by their path below it. Reads at most `limit` entries.
export function statusMarks(stdout, prefix, limit) {
  const marks = {};
  for (const entry of String(stdout).split("\0").filter(Boolean).slice(0, limit)) {
    const xy = entry.slice(0, 2), path = entry.slice(3);
    if (!path.startsWith(prefix)) continue;
    marks[path.slice(prefix.length)] = xy === "??" || xy.includes("A") ? "A" : xy.includes("U") ? "U" : xy.includes("D") ? "D" : "M";
  }
  return marks;
}
