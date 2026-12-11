// CLI argv builders and reply parsers for the steward-chat members.
// Pure ES module: no Node imports, loads in QuickJS as well as Node.
// Every member is read-only and offline; see the flags below.
// Copilot runs with its own empty config folder (COPILOT_HOME, ~/.steward-chat/copilot-home,
// see withCopilotHome): user hooks, user MCP config and folder trust never apply, repository
// hooks and workspace MCP stay off because the folder is never trusted, and built-in MCP is
// off via --disable-builtin-mcps. Verified for Copilot CLI 1.0.124 (2026-12-11). Not checked:
// agy's hooks and workspace config.

export const SOURCES = {
  claude: { label: "Claude" },
  agy: { label: "Gemini" },
  copilot: { label: "Copilot" },
};

const MODEL_RE = /^[A-Za-z0-9][\w.:/@+-]{0,79}$/;
const SESSION_RE = /^[A-Za-z0-9-]{1,80}$/;

const CLAUDE_TOOLS = "Read,Grep,Glob";
const CLAUDE_SETTINGS = '{"disableAllHooks":true}';
const AGY_SETTINGS = JSON.stringify({
  permissions: {
    deny: ["write_file(*)", "command(*)", "mcp(*)", "execute_url(*)", "download_url(*)", "read_url(*)"],
  },
});
// A finished agy tool step with one of these names changed or ran something.
const AGY_WRITE_RE = /write|replace|edit|create|delete|remove|rename|run_command|execute|shell/i;

function check(member) {
  const m = member || {};
  if (!Object.prototype.hasOwnProperty.call(SOURCES, m.source)) throw new Error(`unknown source: ${m.source}`);
  if (m.model != null && !MODEL_RE.test(m.model)) throw new Error(`invalid model name: ${m.model}`);
  if (m.session != null && !SESSION_RE.test(m.session)) throw new Error(`invalid session id: ${m.session}`);
  return m;
}

function agyGuard(line) {
  let j;
  try {
    j = JSON.parse(line);
  } catch {
    return null;
  }
  const s = j && j.event === "step_update" ? j.step_update : null;
  if (!s || s.step_type !== "tool" || s.state !== "DONE") return null;
  if (s.tool_info && s.tool_info.error) return null;
  const tool = String(s.tool_name || (s.tool_info && s.tool_info.name) || "");
  return AGY_WRITE_RE.test(tool) ? `agy used ${tool} in a read-only turn` : null;
}

function build(member, schema) {
  const m = check(member);
  // A scribe run is always fresh: no session.
  const session = schema ? null : m.session;
  if (m.source === "claude") {
    const args = [
      "-p", "--output-format", "json",
      "--tools", CLAUDE_TOOLS, "--allowedTools", CLAUDE_TOOLS,
      "--strict-mcp-config", "--settings", CLAUDE_SETTINGS,
    ];
    if (m.model) args.push("--model", m.model);
    if (session) args.push("--resume", session);
    if (schema) args.push("--json-schema", JSON.stringify(schema));
    return { bin: "claude", args, stdin: (p) => p };
  }
  if (m.source === "agy") {
    const args = [
      "--input-format", "stream-json", "--output-format", "stream-json",
      "--sandbox", "--settings", AGY_SETTINGS,
    ];
    if (m.model) args.push("--model", m.model);
    if (session) args.push("--conversation", session);
    if (schema) args.push("--json-schema", JSON.stringify(schema));
    return {
      bin: "agy",
      args,
      stdin: (p) => JSON.stringify({ event: "user", message: { content: p } }) + "\n",
      guard: agyGuard,
    };
  }
  const args = ["--output-format", "json", "--available-tools", "view", "--no-ask-user", "--disable-builtin-mcps"];
  if (m.model) args.push("--model", m.model);
  if (session) args.push(`--resume=${session}`);
  const tail = schema
    ? "\n\nReply with only a JSON object matching this JSON schema:\n" + JSON.stringify(schema)
    : "";
  // COPILOT_ALLOW_ALL=true would trust the folder and load its hooks and MCP servers, so it is
  // removed. Hooks and trust come from COPILOT_HOME, which the runner points at an empty folder.
  // COPILOT_ALLOW_PROCESS_SPAWN=0 is no option: it also stops Copilot's sign-in (1.0.124).
  return { bin: "copilot", args, stdin: (p) => p + tail, unsetEnv: ["COPILOT_ALLOW_ALL"] };
}

// Copilot's config folder; other members are returned unchanged.
export function withCopilotHome(call, home) {
  if (call.bin !== "copilot") return call;
  return { ...call, env: { ...(call.env || {}), COPILOT_HOME: home } };
}

export function memberCall(member) {
  return build(member, null);
}

export function scribeCall(member, schema) {
  return build(member, schema || {});
}

// One short line of CLI text for notes and the runner's terminal. Control characters go, so
// output cannot print its own escape sequences (OSC 7501, OSC 52, OSC 8) into that terminal.
// eslint-disable-next-line no-control-regex
const CONTROL_RE = /[\x00-\x08\x0b-\x1f\x7f-\x9f]/g;

export function oneLine(s) {
  return String(s == null ? "" : s).replace(/\s+/g, " ").replace(CONTROL_RE, "").trim().slice(0, 300);
}

function jsonLines(stdout) {
  const out = [];
  for (const line of String(stdout || "").split(/\r?\n/)) {
    const t = line.trim();
    if (!t || t[0] !== "{") continue;
    try {
      out.push(JSON.parse(t));
    } catch {
      // skip non-JSON noise
    }
  }
  return out;
}

export function parseReply(source, stdout) {
  const lines = jsonLines(stdout);
  if (source === "claude") {
    const j = lines[lines.length - 1];
    if (!j) throw new Error(oneLine(`claude: unreadable output: ${stdout}`));
    if (j.is_error) throw new Error(oneLine(`claude: ${j.result || j.subtype || "error"}`));
    return {
      text: String(j.result == null ? "" : j.result),
      session: j.session_id || null,
      structured: j.structured_output || null,
      premium: 0,
    };
  }
  if (source === "agy") {
    const e = lines.filter((x) => x.event === "result").pop();
    if (!e || !e.result) throw new Error(oneLine(`agy: no result event: ${stdout}`));
    const r = e.result;
    if (r.status !== "SUCCESS") throw new Error(oneLine(`agy: ${r.error || r.status}`));
    return {
      text: String(r.response == null ? "" : r.response).replace(/\s+$/, ""),
      session: r.conversation_id || null,
      structured: r.structured_output || null,
      premium: 0,
    };
  }
  if (source === "copilot") {
    const msgs = lines.filter((x) => x.type === "assistant.message" && x.data && typeof x.data.content === "string");
    const res = lines.filter((x) => x.type === "result").pop();
    const err = lines.filter((x) => x.type === "session.error").pop();
    if (err && (!res || res.exitCode !== 0 || !msgs.length)) {
      throw new Error(oneLine(`copilot: ${err.data && err.data.message}`));
    }
    if (!res) throw new Error(oneLine(`copilot: no result event: ${stdout}`));
    if (res.exitCode !== 0) throw new Error(oneLine(`copilot: exit code ${res.exitCode}`));
    if (!msgs.length) throw new Error("copilot: no assistant message");
    const premium = res.usage && Number(res.usage.premiumRequests);
    return {
      text: msgs[msgs.length - 1].data.content,
      session: res.sessionId || null,
      structured: null,
      premium: premium > 0 ? premium : 0,
    };
  }
  throw new Error(`unknown source: ${source}`);
}

export function structured(reply) {
  if (reply.structured) return reply.structured;
  const t = String(reply.text || "");
  const a = t.indexOf("{");
  const b = t.lastIndexOf("}");
  if (a < 0 || b <= a) throw new Error(oneLine(`reply is not JSON: ${t}`));
  try {
    return JSON.parse(t.slice(a, b + 1));
  } catch (e) {
    throw new Error(oneLine(`reply is not JSON: ${e.message}`));
  }
}

// Copilot's premiumRequests is the total of its session so far, and a resumed member keeps one
// session. Returns what this call added and the total to remember (member.premiumSeen).
// A call without a session before it, or one that answers with another session, starts at 0.
export function premiumDelta(member, sessionBefore, reply) {
  const value = Number(reply && reply.premium) || 0;
  const fresh = !sessionBefore || !reply || reply.session !== sessionBefore;
  const base = fresh ? 0 : Number(member && member.premiumSeen) || 0;
  return { add: Math.max(0, value - base), seen: value };
}
