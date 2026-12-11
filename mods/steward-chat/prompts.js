// Prompts sent to the member CLIs and the scribe, plus JSON schemas and renderers.
// Instruction text is Traditional Chinese because members must answer in zh-TW.
// Pure ES module: no Node imports, loads in QuickJS as well as Node.

import { SOURCES } from "./sources.js";

const RECORD_TAIL = 60000;

function label(m) {
  return `${m.name} (${(SOURCES[m.source] || { label: m.source }).label})`;
}

function tail(record) {
  const r = String(record || "");
  return r.length > RECORD_TAIL ? r.slice(-RECORD_TAIL) : r;
}

export function memberPrompt(state, member, recordSince, first) {
  let out = "";
  if (first) {
    const list = state.members.map((m) => `- ${label(m)}：${m.folder}`).join("\n");
    out +=
      `你是多位 AI 成員討論「${state.title}」中的 ${member.name}。你的工作資料夾是 ${member.folder}。\n\n` +
      `成員與各自的資料夾：\n${list}\n\n` +
      "規則：\n" +
      "- 你是唯讀的：只能讀檔與搜尋，不要修改、建立或刪除任何檔案，也不要執行會改動東西的指令。\n" +
      "- 一律使用繁體中文回答。\n" +
      "- 先講結論，再給證據。\n" +
      "- 引用檔案時寫出路徑。\n" +
      "- 不確定時直接說「不知道」，不要猜。\n" +
      "- 只有要把問題交給某位成員時，才用 @name（例如 @sta）；一般提到成員時不要加 @。\n" +
      "- 沒有網路：不要嘗試抓取網頁。\n\n";
  }
  out += `以下是自你上次發言以來的討論紀錄，請接著回應：\n\n<record>\n${tail(recordSince)}\n</record>\n`;
  return out;
}

export const SUMMARY_SCHEMA = {
  type: "object",
  properties: {
    positions: {
      type: "array",
      items: {
        type: "object",
        properties: {
          claim: { type: "string" },
          holders: { type: "array", items: { type: "string" } },
          reasons: { type: "string" },
          evidence: { type: "string" },
        },
        required: ["claim", "holders", "reasons", "evidence"],
      },
    },
    agreed: { type: "array", items: { type: "string" } },
  },
  required: ["positions", "agreed"],
};

export function conclusionSchema(state) {
  const schema = JSON.parse(JSON.stringify(CONCLUSION_SCHEMA));
  if (state && state.members) {
    schema.properties.todos.items.properties.repo.enum = [...new Set(state.members.map((m) => folderName(m.folder)))];
  }
  return schema;
}

export const CONCLUSION_SCHEMA = {
  type: "object",
  properties: {
    decided: { type: "string" },
    open: { type: "string" },
    todos: {
      type: "array",
      items: {
        type: "object",
        properties: {
          title: { type: "string" },
          repo: { type: "string" },
          detail: { type: "string" },
        },
        required: ["title", "repo", "detail"],
      },
    },
  },
  required: ["decided", "open", "todos"],
};

function folderName(folder) {
  const parts = String(folder || "").split(/[\\/]+/).filter(Boolean);
  return parts.length ? parts[parts.length - 1] : "";
}

export function summaryPrompt(state, record) {
  return (
    `你是「${state.title}」這場討論的書記。請把下列討論紀錄整理成各方立場，使用繁體中文。\n` +
    "只能使用紀錄裡有的內容，不要補充紀錄以外的資訊。\n" +
    "輸出 JSON：positions 是立場清單（claim 主張、holders 持此立場的成員名稱、reasons 理由、evidence 證據），" +
    "agreed 是大家已經同意的事。\n\n" +
    `<record>\n${tail(record)}\n</record>\n`
  );
}

export function conclusionPrompt(state, record) {
  const repos = state.members.map((m) => folderName(m.folder)).join("、");
  return (
    `你是「${state.title}」這場討論的書記。請依下列討論紀錄寫出結論，使用繁體中文。\n` +
    "只能使用紀錄裡有的內容，不要補充紀錄以外的資訊；紀錄沒有定論的放進 open。\n" +
    "輸出 JSON：decided 是已決定的事，open 是尚未解決的事，" +
    "todos 是待辦（title 標題、repo 要動的 repo、detail 細節）。\n" +
    `repo 必須是成員資料夾名稱之一：${repos}。\n\n` +
    `<record>\n${tail(record)}\n</record>\n`
  );
}

export function renderSummary(obj) {
  const lines = [];
  for (const p of obj.positions || []) {
    lines.push(`- **${p.claim}**（${(p.holders || []).join(", ")}）`);
    if (p.reasons) lines.push(`  - 理由：${p.reasons}`);
    if (p.evidence) lines.push(`  - 證據：${p.evidence}`);
  }
  const agreed = obj.agreed || [];
  if (agreed.length) {
    lines.push("", "已同意：");
    for (const a of agreed) lines.push(`- ${a}`);
  }
  return lines.join("\n");
}

export function renderConclusion(obj) {
  const lines = ["已決定：", "", obj.decided || "（無）", "", "尚未解決：", "", obj.open || "（無）"];
  const todos = obj.todos || [];
  if (todos.length) {
    lines.push("", "待辦：", "");
    for (const t of todos) {
      lines.push(`- [ ] **${t.title}** (${t.repo})`);
      if (t.detail) lines.push(`  ${t.detail}`);
    }
  }
  return lines.join("\n");
}
