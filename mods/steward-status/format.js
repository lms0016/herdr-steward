// Pure helpers for steward-status. No "herdr" or "gpui-*" imports, so Node can
// load this file directly in tests.

// `git status --porcelain=v2 --branch` -> what the status line shows.
export function parseGitStatus(stdout) {
  let oid = "";
  let head = "";
  let ahead = 0;
  let behind = 0;
  let upstream = false;
  let changes = 0;
  for (const line of stdout.split(/\r?\n/)) {
    if (line.startsWith("# branch.oid ")) oid = line.slice(13).trim();
    else if (line.startsWith("# branch.head ")) head = line.slice(14).trim();
    else if (line.startsWith("# branch.upstream ")) upstream = true;
    else if (line.startsWith("# branch.ab ")) {
      const m = line.match(/\+(\d+) -(\d+)/);
      if (m) { ahead = Number(m[1]); behind = Number(m[2]); }
    } else if (/^[12u?] /.test(line)) changes++;
  }
  const branch = head === "(detached)" ? oid.slice(0, 7) : head;
  return { branch, ahead, behind, changes, upstream };
}

export function agentCounts(list) {
  const counts = { working: 0, blocked: 0, done: 0, idle: 0 };
  for (const a of list) if (a.status in counts) counts[a.status]++;
  return counts;
}

// The elevated window runs from its own home (herdr-admin); say so, since the
// two windows look identical otherwise.
export function homeLabel(appHome) {
  const name = appHome.replace(/[\\/]+$/, "").split(/[\\/]/).pop();
  return name === "herdr-admin" ? "ADMIN" : null;
}
