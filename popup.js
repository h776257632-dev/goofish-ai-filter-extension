const fields = [
  "includeKeywords",
  "excludeKeywords",
  "positiveKeywords",
  "minPrice",
  "maxPrice",
  "minScore",
  "publishTime",
  "intervalSeconds",
  "jitterSeconds",
  "maxItemsPerScan",
  "model",
  "siliconflowApiKey",
  "aiEnabled",
  "autoDownload",
  "browserNotification"
];

function el(id) { return document.getElementById(id); }
function setStatus(text) { el("status").textContent = text; }

async function send(type, payload = {}) {
  return await chrome.runtime.sendMessage({ type, ...payload });
}

function readForm() {
  const config = {};
  for (const id of fields) {
    const node = el(id);
    if (!node) continue;
    if (node.type === "checkbox") config[id] = node.checked;
    else if (node.type === "number") config[id] = Number(node.value);
    else config[id] = node.value;
  }
  return config;
}

function fillForm(config) {
  for (const id of fields) {
    const node = el(id);
    if (!node || config[id] === undefined) continue;
    if (node.type === "checkbox") node.checked = Boolean(config[id]);
    else node.value = config[id];
  }
}

function summarizeResult(result) {
  if (!result) return "暂无筛选结果";
  const lines = [];
  lines.push(`扫描商品：${result.totalItems}`);
  lines.push(`粗筛候选：${result.roughCandidates}`);
  lines.push(`命中数量：${result.matchedCount}`);
  if (result.matches?.length) {
    lines.push("\n最高分商品：");
    for (const item of result.matches.slice(0, 5)) {
      lines.push(`- ${item.finalScore}分 | ¥${item.price ?? "?"} | ${item.title || item.text?.slice(0, 40)}`);
    }
  }
  return lines.join("\n");
}

async function refresh() {
  const res = await send("GET_CONFIG");
  if (!res.ok) {
    setStatus(`加载失败：${res.error}`);
    return;
  }
  fillForm(res.config);
  const auto = res.autoState?.running ? `定时筛选：运行中，下次 ${new Date(res.autoState.nextRunAt).toLocaleTimeString()}` : "定时筛选：未运行";
  setStatus(`${auto}\n${summarizeResult(res.lastResult)}${res.lastError ? `\n\n最近错误：${res.lastError}` : ""}`);
}

el("saveBtn").addEventListener("click", async () => {
  const res = await send("SAVE_CONFIG", { config: readForm() });
  setStatus(res.ok ? "配置已保存" : `保存失败：${res.error}`);
});

el("scanBtn").addEventListener("click", async () => {
  await send("SAVE_CONFIG", { config: readForm() });
  setStatus("正在筛选当前页面...");
  const res = await send("SCAN_ONCE");
  if (!res.ok) setStatus(`筛选失败：${res.error}`);
  else setStatus(`筛选完成\n${summarizeResult(res.result)}`);
});

el("startBtn").addEventListener("click", async () => {
  await send("SAVE_CONFIG", { config: readForm() });
  const res = await send("START_AUTO");
  setStatus(res.ok ? "定时筛选已启动" : `启动失败：${res.error}`);
  setTimeout(refresh, 300);
});

el("stopBtn").addEventListener("click", async () => {
  const res = await send("STOP_AUTO");
  setStatus(res.ok ? "定时筛选已停止" : `停止失败：${res.error}`);
  setTimeout(refresh, 300);
});

el("downloadBtn").addEventListener("click", async () => {
  const res = await send("DOWNLOAD_LAST");
  setStatus(res.ok ? "已下载上次结果" : `下载失败：${res.error}`);
});

el("openPromptBtn").addEventListener("click", () => {
  chrome.tabs.create({ url: chrome.runtime.getURL("ai_scoring_prompt.md") });
});

refresh();
