// Fake claude / agy / copilot for the runner tests.
// Usage: node fake-cli.mjs [<source>] <the source's real argv...>
// Without a leading <source> the source is inferred from argv (the runner passes only the real argv).
//
// STEWARD_CHAT_FAKE_SCRIPT: path of a JSON file { "<source>": [entry...], "scribe": [entry...] }.
//   Member calls pop from their source's queue, scribe calls (a JSON schema is requested) from "scribe".
//   entry: "FAIL" | "text" | { text?, structured?, write?, fixture?, sleep?, child? }
//     FAIL       print the source's error fixture and exit 1
//     write      create that file in the working folder (a member that breaks the read-only rule)
//     fixture    print that fixture file as-is
//     sleep      wait that many ms before answering
//     child      spawn a long-lived grandchild and write its pid to that path
//     premium    copilot: usage.premiumRequests of the result (the real CLI's per-session total)
//     session    copilot: the result's sessionId
// STEWARD_CHAT_FAKE_LOG: append one JSON line per call { source, scribe, argv, cwd, stdin, env, copilotEnv }.
//   env: the CLAUDECODE / CLAUDE_CODE_* names it got; copilotEnv: its COPILOT_ALLOW_* variables.

import { readFileSync, writeFileSync, appendFileSync, existsSync } from "node:fs";
import { spawn } from "node:child_process";
import { join } from "node:path";

const fx = (name) => readFileSync(new URL(name, import.meta.url), "utf8");
const argv = process.argv.slice(2);
let source = argv[0] && !argv[0].startsWith("-") ? argv.shift() : null;
if (!source) {
  source = argv.includes("--input-format") ? "agy" : argv.includes("--available-tools") ? "copilot" : "claude";
}

const stdin = readFileSync(0, "utf8");
const MARKER = "Reply with only a JSON object matching this JSON schema:\n";
let schema = null;
const si = argv.indexOf("--json-schema");
if (si >= 0) schema = JSON.parse(argv[si + 1]);
else if (stdin.includes(MARKER)) schema = JSON.parse(stdin.slice(stdin.indexOf(MARKER) + MARKER.length).trim());

const log = process.env.STEWARD_CHAT_FAKE_LOG;
if (log) {
  const env = Object.keys(process.env).filter((k) => k === "CLAUDECODE" || k.startsWith("CLAUDE_CODE_"));
  const copilotEnv = Object.fromEntries(Object.entries(process.env).filter(([k]) => /^COPILOT_ALLOW_/i.test(k)));
  appendFileSync(log, JSON.stringify({ source, scribe: !!schema, argv, cwd: process.cwd(), stdin, env, copilotEnv, copilotHome: process.env.COPILOT_HOME || null }) + "\n");
}

let entry;
const scriptPath = process.env.STEWARD_CHAT_FAKE_SCRIPT;
if (scriptPath && existsSync(scriptPath)) {
  const script = JSON.parse(readFileSync(scriptPath, "utf8"));
  const key = schema ? "scribe" : source;
  const queue = script[key] || [];
  entry = queue.shift();
  script[key] = queue;
  writeFileSync(scriptPath, JSON.stringify(script));
}
if (entry === undefined) entry = {};
if (typeof entry === "string") entry = entry === "FAIL" ? { fail: true } : { text: entry };

if (entry.write) writeFileSync(join(process.cwd(), entry.write), "written by a fake member\n");
if (entry.child) {
  const c = spawn(process.execPath, ["-e", "setTimeout(() => {}, 60000)"], { stdio: "ignore" });
  writeFileSync(entry.child, String(c.pid));
}
if (entry.sleep) await new Promise((r) => setTimeout(r, entry.sleep));

if (entry.fixture) {
  process.stdout.write(fx(entry.fixture));
  process.exit(0);
}
if (entry.fail) {
  const name = { claude: "claude-error.json", agy: "agy-auth-error.jsonl", copilot: "copilot-error.txt" }[source];
  process.stdout.write(fx(name));
  process.exit(1);
}

function defaultStructured(s) {
  if (s.properties && s.properties.positions) {
    return {
      positions: [{ claim: "fake claim", holders: ["hub"], reasons: "fake reasons", evidence: "fake evidence" }],
      agreed: ["fake agreed"],
    };
  }
  const repoEnum = s.properties?.todos?.items?.properties?.repo?.enum;
  return {
    decided: "fake decided",
    open: "fake open",
    todos: [{ title: "Fake todo", repo: repoEnum ? repoEnum[0] : "hub", detail: "Fake detail" }],
  };
}

const structured = schema ? entry.structured || defaultStructured(schema) : null;
const text = entry.text ?? (structured ? JSON.stringify(structured) : `ok from ${source}`);

if (source === "claude") {
  const j = JSON.parse(fx("claude-ok.json"));
  j.result = text;
  if (structured) j.structured_output = structured;
  process.stdout.write(JSON.stringify(j) + "\n");
} else if (source === "agy") {
  const out = fx("agy-ok.jsonl")
    .split(/\r?\n/)
    .filter(Boolean)
    .map((line) => {
      const j = JSON.parse(line);
      if (j.event === "result") {
        j.result.response = text + "\n";
        if (structured) j.result.structured_output = structured;
      }
      return JSON.stringify(j);
    });
  process.stdout.write(out.join("\n") + "\n");
} else {
  const out = fx("copilot-ok.jsonl")
    .split(/\r?\n/)
    .filter(Boolean)
    .map((line) => {
      const j = JSON.parse(line);
      if (j.type === "assistant.message") j.data.content = structured ? JSON.stringify(structured) : text;
      if (j.type === "result" && entry.premium !== undefined) j.usage.premiumRequests = entry.premium;
      if (j.type === "result" && entry.session) j.sessionId = entry.session;
      return JSON.stringify(j);
    });
  process.stdout.write(out.join("\n") + "\n");
}
