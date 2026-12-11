// Fake gh for the runner tests: `node fake-gh.mjs issue create --repo ... --title ... --body ...`.
// STEWARD_CHAT_FAKE_GH_LOG: append one JSON line { argv, cwd } per call; the issue number is the call count.
// STEWARD_CHAT_FAKE_GH_SLEEP: wait that many ms before answering (to overlap two runners).
// STEWARD_CHAT_FAKE_GH_FAIL: when set, print an error and exit 1.

import { appendFileSync, readFileSync, existsSync } from "node:fs";

const log = process.env.STEWARD_CHAT_FAKE_GH_LOG;
appendFileSync(log, JSON.stringify({ argv: process.argv.slice(2), cwd: process.cwd() }) + "\n");
const count = readFileSync(log, "utf8").split("\n").filter(Boolean).length;
const sleep = Number(process.env.STEWARD_CHAT_FAKE_GH_SLEEP || 0);
if (sleep) await new Promise((r) => setTimeout(r, sleep));
if (process.env.STEWARD_CHAT_FAKE_GH_FAIL && existsSync(log)) {
  process.stderr.write("HTTP 404: Not Found\n");
  process.exit(1);
}
process.stdout.write(`https://github.com/fake/repo/issues/${count}\n`);
