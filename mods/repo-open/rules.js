// repo-open rules: where a repo is cloned, how remotes are read, how lists merge.
// Pure functions only (no "herdr" imports), tested in Node.

// Owners whose repos live under <root>\IM\<group> and go over the github-im SSH alias.
const COMPANY = new Set(["intelligent-memory-limited", "im-alanlin"]);
// Folders under <root>\IM that are not groups: GitLab mirrors, the mail archive, and dot folders.
const NOT_GROUPS = new Set(["gitlab", "mail"]);

// "owner/name" lower-cased from a github.com remote or a github-* SSH alias (github-im,
// github-fleet-pull, ...); null for anything else.
export function slugOf(url) {
  const m = /github(?:\.com|-[\w.-]+)[:/]+([^/\s]+)\/([^/\s]+?)(?:\.git)?\/?$/i.exec(String(url ?? "").trim());
  return m ? `${m[1]}/${m[2]}`.toLowerCase() : null;
}

const trim = (p) => String(p).replace(/[\\/]+$/, "");

// The separator a root's paths use: a Windows root has backslashes, a macOS or Linux one has none.
export const sepOf = (root) => (String(root).includes("\\") ? "\\" : "/");

// Where a repo is cloned and from which URL. Company repos need a group; without one path is null.
// rel: where another machine already has it, under its own root: the same place here, no group.
export function destination(root, owner, name, group, rel) {
  const base = trim(root);
  const s = sepOf(root);
  const o = String(owner).toLowerCase();
  const same = rel ? [base, ...rel.split("/")].join(s) : null;
  if (COMPANY.has(o)) {
    if (same) return { path: same, url: `git@github-im:${owner}/${name}.git`, needsGroup: false };
    return { path: group ? [base, "IM", group, name].join(s) : null, url: `git@github-im:${owner}/${name}.git`, needsGroup: true };
  }
  const folder = o === "imsdstc" ? "SDSTC" : "SideProjects";
  return { path: same ?? [base, folder, name].join(s), url: `git@github.com:${owner}/${name}.git`, needsGroup: false };
}

export function groupChoices(names) {
  return names
    .filter((n) => !String(n).startsWith(".") && !NOT_GROUPS.has(String(n).toLowerCase()))
    .sort((a, b) => a.localeCompare(b, undefined, { sensitivity: "base" }));
}

const norm = (p) => String(p).replace(/\\/g, "/").replace(/\/+$/, "").toLowerCase();
export function sameDir(a, b) {
  if (a == null || b == null) return false;
  return norm(a) === norm(b);
}

// [{account, repos: gh user/repos items}] -> [{slug, owner, name, pushedAt}], one per repo, newest push first.
export function mergeRepos(lists) {
  const by = new Map();
  for (const { repos } of lists) {
    for (const r of repos ?? []) {
      const slug = String(r.full_name ?? "").toLowerCase();
      if (!slug) continue;
      const item = { slug, owner: r.owner?.login ?? slug.split("/")[0], name: r.name, pushedAt: r.pushed_at ?? null };
      const had = by.get(slug);
      if (!had || String(item.pushedAt ?? "") > String(had.pushedAt ?? "")) by.set(slug, item);
    }
  }
  return [...by.values()].sort((a, b) => String(b.pushedAt ?? "").localeCompare(String(a.pushedAt ?? "")));
}

// Copied from mods/issue-start/naming.js (a mod can't import another mod's files);
// tests/repo-open-rules.test.js checks the two copies agree.
const quote = (s) => `'${String(s).replace(/['‘’‚‛]/g, (c) => c + c)}'`;

// exec has no env option: fetch the token inside pwsh so it never appears on a command line.
// Stop on the first error (a missing gh would otherwise exit 0 with empty output), print plain
// UTF-8 text, and refuse to fall back to the active account when the token lookup fails.
export function pwshArgs(account, ghArgs) {
  const script =
    "$ErrorActionPreference = 'Stop'; $PSStyle.OutputRendering = 'PlainText'; [Console]::OutputEncoding = [Text.Encoding]::UTF8; " +
    `$env:GH_TOKEN = gh auth token -u ${quote(account)}; if (-not $env:GH_TOKEN) { exit 1 }; ` +
    `& gh ${ghArgs.map(quote).join(" ")}; exit $LASTEXITCODE`;
  return ["-NoProfile", "-Command", script];
}

// sh does the same: the token comes from gh itself, and the account and gh's arguments arrive
// as "$@", so nothing needs quoting. `&&` stops on a failed lookup, `-n` on an empty token.
const SH_GH = 'GH_TOKEN=$(gh auth token -u "$1") && [ -n "$GH_TOKEN" ] || exit 1; export GH_TOKEN; shift; exec gh "$@"';

// The program and arguments that run gh as `account`: pwsh on Windows, sh on macOS and Linux.
export function ghCommand(platform, account, ghArgs) {
  if (platform === "windows") return { cmd: "pwsh", args: pwshArgs(account, ghArgs) };
  return { cmd: "/bin/sh", args: ["-c", SH_GH, "sh", account, ...ghArgs] };
}

// quote for use in the flow's own pwsh scripts.
export { quote };
