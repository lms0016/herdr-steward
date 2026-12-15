// What Claude is told when the menu starts it. One line each: the text is typed into a terminal.
// Pure functions only (no "herdr" imports).

const oneLine = (text) => String(text ?? "").replace(/\s*[\r\n]+\s*/g, " ").trim();

export function registerMessage({ slug, path }) {
  return `剛從選單把 ${slug} clone 到 ${path}。請照全域規範把它登記到 repos-tree.md，其他先不要動。`;
}

// entry: a repo from buildTree that this machine doesn't have; rel: where another one has it.
export function askMessage({ text, root, appHome, platform, user, entry }) {
  const said = oneLine(text);
  return [
    said && `使用者從 Herdr 的 + 選單交代：「${said}」。`,
    entry?.rel && `使用者在 Herdr 的 + 選單選了別台才有的 ${entry.rel}，origin 是 ${oneLine(entry.url)}，請 clone 到本機的相同位置。`,
    entry && !entry.rel && `使用者在 Herdr 的 + 選單選了 ${entry.name}，請用 ${oneLine(entry.url)} clone 到本機。位置你決定：先看 repos-tree.md 裡別台放在哪，沒有就跟同類的 repo 放一起，真的判斷不出來才問。`,
    !said && !entry && "使用者從 Herdr 的 + 選單找你，還沒說要做什麼，先問。",
    "請判斷是要 clone、開新專案，還是別的事；名稱、放哪個資料夾、要不要建 GitHub repo，不清楚的先問再動手。",
    `專案根目錄是 ${root}，別人的 repo 預設放 OSS，新專案預設放 SideProjects。照全域規範做，並更新 repos-tree.md。`,
    platform === "windows" && user && `建立或 clone 的資料夾要跑 icacls <資料夾> /setowner ${user} /T /C /Q。`,
    `做完先把環境變數 HERDR_APP_HOME 設成 ${appHome}，再用 herdr-app do space.new --folder <資料夾> 開 space。`,
    "要動別台時用 hc exec --on <機器>；遠端目前只有公開 repo 能用 HTTPS clone，私人 repo 的 SSH 金鑰還不能用，不要反覆嘗試。",
  ].filter(Boolean).join("");
}
