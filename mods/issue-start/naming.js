// Pure helpers for issue-start. No "herdr" or "gpui-*" imports, so Node can
// load this file directly in tests.

// Label -> branch type, first match in this order wins.
const TYPES = [["bug", "fix"], ["enhancement", "feat"], ["documentation", "docs"]];

function typeOf(labels) {
  const names = new Set((labels ?? []).map((l) => l?.name));
  return TYPES.find(([label]) => names.has(label))?.[1] ?? "chore";
}

function titleSlug(title) {
  return String(title ?? "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
}

// <type>/<N>-<slug>, or <type>/issue-N when the title has nothing ascii to use.
export function branchName(issue) {
  const type = typeOf(issue.labels);
  const slug = titleSlug(issue.title);
  return slug ? `${type}/${issue.number}-${slug}` : `${type}/issue-${issue.number}`;
}

// Same folder rule as the shipped worktree mod, so both put checkouts in one place.
export function folderName(branch) {
  const normalized = branch.normalize("NFC");
  const name = normalized.replace(/[^\p{L}\p{M}\p{N}._-]+/gu, "-").replace(/^-+|-+$/g, "");
  if (name) return name;
  let hash = 2166136261;
  for (const ch of normalized) {
    hash ^= ch.codePointAt(0);
    hash = Math.imul(hash, 16777619) >>> 0;
  }
  return `branch-${hash.toString(16)}`;
}

const ISSUE_BRANCH = [/^[^/]+\/(\d+)-/, /^[^/]+\/issue-(\d+)$/, /^issue-(\d+)$/];

// The issue a branch works on, whatever its title or type became since.
export function issueOfBranch(branch) {
  for (const re of ISSUE_BRANCH) {
    const m = re.exec(branch ?? "");
    if (m) return Number(m[1]);
  }
  return null;
}

// IMSDSTC is a company org, but only the personal account can read it.
const ACCOUNTS = { "Intelligent-Memory-Limited": "IM-AlanLin", IMSDSTC: "lms0016", lms0016: "lms0016" };
// github.com, or an SSH alias for it: github-im, github-fleet-pull, ...
const isGitHubHost = (host) => host === "github.com" || /^github-[\w.-]+$/.test(host);

// origin URL -> which gh account reads it and the owner/repo to pass as --repo.
export function parseRemote(remoteUrl) {
  const url = String(remoteUrl ?? "").trim();
  const m = /^(?:https?:\/\/(?:[^@/]+@)?|ssh:\/\/(?:[^@/]+@)?|[^@/]+@)([^/:]+)[:/]([^/]+)\/([^/]+?)(?:\.git)?\/?$/.exec(url);
  if (!m) return null;
  const [, host, owner, repo] = m;
  if (!isGitHubHost(host)) return null;
  const account = ACCOUNTS[owner];
  if (!account) return null;
  if (host === "github-im" && account !== "IM-AlanLin") return null;
  return { account, slug: `${owner}/${repo}` };
}

// PowerShell treats the curly quotes U+2018..U+201B as single quotes too; doubling escapes each.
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

export function firstMessage(n) {
  return `分析 issue #${n}：先讀 issue 內容和相關程式碼，提出做法，先不要動手改。`;
}

// `git worktree list --porcelain` -> [{path, branch}], branch null when detached.
export function parseWorktrees(porcelain) {
  const out = [];
  for (const block of String(porcelain ?? "").split(/\r?\n\r?\n/)) {
    let path = null;
    let branch = null;
    for (const line of block.split(/\r?\n/)) {
      if (line.startsWith("worktree ")) path = line.slice(9).replace(/\\/g, "/");
      else if (line.startsWith("branch ")) branch = line.slice(7).replace(/^refs\/heads\//, "");
    }
    if (path) out.push({ path, branch });
  }
  return out;
}
