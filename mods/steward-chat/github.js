// GitHub account helpers for steward-chat. A copy of mods/steward-status/github.js:
// Herdr will not load a module from another mod's folder, so the two stay identical.
// tests/steward-chat-github.test.js fails when they drift apart.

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

// The issue body and title go straight into argv (no shell), so only the gh flags are fixed here.
export function issueArgs(slug, title, body) {
  return ["issue", "create", "--repo", slug, "--title", title, "--body", body];
}

// gh prints the new issue's URL on stdout; the number is the last path segment.
export function issueNumber(stdout) {
  const m = /\/issues\/(\d+)\b/.exec(String(stdout ?? ""));
  return m ? Number(m[1]) : null;
}
