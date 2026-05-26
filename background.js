const DEFAULT_CONFIG = {
  includeKeywords: "3070,RTX3070,RTX 3070",
  excludeKeywords: "3070Ti,3070 Ti,笔记本,电竞本,整机,拆机,矿,矿卡,红灯,vga,故障,暗病,花屏,维修,修过,进水,不退,售出不退",
  positiveKeywords: "功能正常,无修,没修,个人,自用,非矿,箱说,顺丰,包邮,自提,信用极好,信用优秀",
  minPrice: 1000,
  maxPrice: 1500,
  publishTime: "3天内",
  minScore: 70,
  intervalSeconds: 60,
  jitterSeconds: 10,
  maxItemsPerScan: 60,
  aiEnabled: false,
  siliconflowApiKey: "",
  model: "Qwen/Qwen3-8B",
  autoDownload: true,
  browserNotification: true,
  promptText: ""
};

async function getConfig() {
  const stored = await chrome.storage.local.get(["config", "promptText", "lastResult"]);
  return { ...DEFAULT_CONFIG, ...(stored.config || {}), promptText: stored.promptText || "" };
}

function splitWords(value) {
  return String(value || "")
    .split(/[，,\n]/)
    .map(x => x.trim())
    .filter(Boolean);
}

function hasAny(text, words) {
  const lower = String(text || "").toLowerCase();
  return words.some(w => lower.includes(String(w).toLowerCase()));
}

function publishTimePass(publishTime, limit) {
  if (!limit || limit === "不限") return true;
  const t = String(publishTime || "");
  if (!t) return true;
  if (limit === "1小时内") return /分钟前发布|1\s*小时前发布/.test(t);
  if (limit === "3小时内") {
    const h = t.match(/(\d+)\s*小时前发布/);
    return /分钟前发布/.test(t) || (h && Number(h[1]) <= 3);
  }
  if (limit === "今天") return /分钟前发布|小时前发布|今天/.test(t);
  if (limit === "3天内") {
    const d = t.match(/(\d+)\s*天前发布/);
    return /分钟前发布|小时前发布|今天|昨天/.test(t) || (d && Number(d[1]) <= 3);
  }
  return true;
}

function localScore(item, config) {
  const text = `${item.title || ""} ${item.text || ""} ${item.sellerCredit || ""}`;
  const include = splitWords(config.includeKeywords);
  const exclude = splitWords(config.excludeKeywords);
  const positive = splitWords(config.positiveKeywords);
  const reasons = [];
  const riskKeywords = exclude.filter(w => hasAny(text, [w]));
  const positiveKeywords = positive.filter(w => hasAny(text, [w]));

  let score = 0;

  if (!include.length || hasAny(text, include)) {
    score += 28;
    reasons.push("名称/正文匹配筛选名称");
  } else {
    reasons.push("名称/正文未匹配筛选名称");
  }

  const price = Number(item.price);
  if (Number.isFinite(price)) {
    if (price >= Number(config.minPrice || 0) && price <= Number(config.maxPrice || Number.MAX_SAFE_INTEGER)) {
      score += 25;
      reasons.push("价格在配置区间内");
    } else {
      score -= 20;
      reasons.push("价格不在配置区间内");
    }
  } else {
    score -= 8;
    reasons.push("未识别到价格");
  }

  if (publishTimePass(item.publishTime, config.publishTime)) {
    score += 8;
    if (item.publishTime) reasons.push(`发布时间符合要求：${item.publishTime}`);
  } else {
    score -= 10;
    reasons.push(`发布时间不符合要求：${item.publishTime || "未知"}`);
  }

  if (item.sellerCredit && /极好|优秀/.test(item.sellerCredit)) {
    score += 10;
    reasons.push(`卖家信用：${item.sellerCredit}`);
  }

  if (positiveKeywords.length) {
    score += Math.min(18, positiveKeywords.length * 4);
    reasons.push(`正向词：${positiveKeywords.join("、")}`);
  }

  if (riskKeywords.length) {
    score -= Math.min(55, riskKeywords.length * 14);
    reasons.push(`风险词：${riskKeywords.join("、")}`);
  }

  if (item.imageIsPlaceholder) {
    score -= 6;
    reasons.push("图片疑似占位图");
  }

  if (Number(item.wantCount) >= 20) {
    score += 3;
    reasons.push("想要人数较多，建议尽快人工查看");
  }

  score = Math.max(0, Math.min(100, Math.round(score)));
  return {
    score,
    decision: score >= Number(config.minScore || 70) ? "keep" : score >= 50 ? "review" : "skip",
    reasons,
    riskKeywords,
    positiveKeywords,
    normalizedTitle: item.title || ""
  };
}

async function loadDefaultPrompt() {
  try {
    const url = chrome.runtime.getURL("ai_scoring_prompt.md");
    return await (await fetch(url)).text();
  } catch {
    return "你是二手商品筛选助手。请只返回 JSON。";
  }
}

function extractJsonObject(text) {
  if (!text) return null;
  try { return JSON.parse(text); } catch {}
  const match = String(text).match(/\{[\s\S]*\}/);
  if (!match) return null;
  try { return JSON.parse(match[0]); } catch { return null; }
}

async function aiScoreItem(item, config, localResult) {
  if (!config.aiEnabled || !config.siliconflowApiKey) return localResult;

  const prompt = config.promptText || await loadDefaultPrompt();
  const body = {
    model: config.model || "Qwen/Qwen3-8B",
    messages: [
      { role: "system", content: prompt },
      {
        role: "user",
        content: JSON.stringify({
          rules: {
            includeKeywords: splitWords(config.includeKeywords),
            excludeKeywords: splitWords(config.excludeKeywords),
            positiveKeywords: splitWords(config.positiveKeywords),
            minPrice: Number(config.minPrice),
            maxPrice: Number(config.maxPrice),
            publishTime: config.publishTime,
            minScore: Number(config.minScore)
          },
          localScore: localResult,
          item
        }, null, 2)
      }
    ],
    temperature: 0.2,
    stream: false
  };

  try {
    const response = await fetch("https://api.siliconflow.cn/v1/chat/completions", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Authorization": `Bearer ${config.siliconflowApiKey}`
      },
      body: JSON.stringify(body)
    });
    if (!response.ok) throw new Error(`AI HTTP ${response.status}`);
    const data = await response.json();
    const content = data?.choices?.[0]?.message?.content || "";
    const parsed = extractJsonObject(content);
    if (!parsed || typeof parsed.score !== "number") throw new Error("AI 返回不是有效 JSON 评分");
    return {
      ...localResult,
      ...parsed,
      score: Math.max(0, Math.min(100, Math.round(Number(parsed.score)))),
      aiUsed: true
    };
  } catch (error) {
    return {
      ...localResult,
      aiUsed: false,
      aiError: String(error?.message || error),
      reasons: [...(localResult.reasons || []), `AI 打分失败，已使用本地规则：${String(error?.message || error)}`]
    };
  }
}

async function ensureContentScript(tabId) {
  try {
    await chrome.tabs.sendMessage(tabId, { type: "GOOFISH_EXTRACT_ITEMS", options: { maxItems: 1 } });
    return;
  } catch {}
  await chrome.scripting.executeScript({ target: { tabId }, files: ["content.js"] });
}

async function extractFromTab(tabId, config) {
  await ensureContentScript(tabId);
  const response = await chrome.tabs.sendMessage(tabId, {
    type: "GOOFISH_EXTRACT_ITEMS",
    options: { maxItems: Number(config.maxItemsPerScan || 60) }
  });
  if (!response?.ok) throw new Error(response?.error || "页面提取失败");
  return response.data;
}

async function downloadJson(filename, payload) {
  const json = JSON.stringify(payload, null, 2);
  const url = `data:application/json;charset=utf-8,${encodeURIComponent(json)}`;
  await chrome.downloads.download({ url, filename, saveAs: false });
}

async function notify(title, message) {
  try {
    await chrome.notifications.create({
      type: "basic",
      iconUrl: chrome.runtime.getURL("icon128.png"),
      title,
      message
    });
  } catch {
    // Some browsers require a real icon. Ignore notification errors.
  }
}

async function runScan(tabId, source = "manual") {
  const config = await getConfig();
  const pageData = await extractFromTab(tabId, config);
  const items = pageData.itemCards || [];
  const include = splitWords(config.includeKeywords);
  const exclude = splitWords(config.excludeKeywords);

  const roughCandidates = items.filter(item => {
    const text = `${item.title || ""} ${item.text || ""}`;
    if (include.length && !hasAny(text, include)) return false;
    const price = Number(item.price);
    if (Number.isFinite(price)) {
      if (price < Number(config.minPrice || 0)) return false;
      if (price > Number(config.maxPrice || Number.MAX_SAFE_INTEGER)) return false;
    }
    if (!publishTimePass(item.publishTime, config.publishTime)) return false;
    // Do not hard exclude risk keywords here; let scoring explain the reason.
    return true;
  });

  const scored = [];
  for (const item of roughCandidates) {
    const local = localScore(item, config);
    const ai = await aiScoreItem(item, config, local);
    scored.push({ ...item, scoreResult: ai, finalScore: ai.score });
  }

  const matches = scored
    .filter(item => Number(item.finalScore) >= Number(config.minScore || 70))
    .sort((a, b) => Number(b.finalScore) - Number(a.finalScore));

  const result = {
    version: "0.1.0",
    source,
    scannedAt: new Date().toISOString(),
    page: pageData.meta,
    configSnapshot: {
      includeKeywords: splitWords(config.includeKeywords),
      excludeKeywords: splitWords(config.excludeKeywords),
      positiveKeywords: splitWords(config.positiveKeywords),
      minPrice: Number(config.minPrice),
      maxPrice: Number(config.maxPrice),
      publishTime: config.publishTime,
      minScore: Number(config.minScore),
      aiEnabled: Boolean(config.aiEnabled),
      model: config.model
    },
    totalItems: items.length,
    roughCandidates: roughCandidates.length,
    matchedCount: matches.length,
    matches,
    scored
  };

  await chrome.storage.local.set({ lastResult: result });

  if (matches.length > 0) {
    if (config.browserNotification) {
      await notify("闲鱼筛选命中", `发现 ${matches.length} 个符合条件的商品，最高分 ${matches[0].finalScore}`);
    }
    if (config.autoDownload) {
      const stamp = new Date().toISOString().replace(/[:.]/g, "-");
      await downloadJson(`goofish_matches_${stamp}.json`, result);
    }
  }

  return result;
}

async function scheduleNext(tabId) {
  const { autoState } = await chrome.storage.local.get("autoState");
  if (!autoState?.running) return;
  const config = await getConfig();
  const base = Math.max(30, Number(config.intervalSeconds || 60));
  const jitter = Math.max(0, Number(config.jitterSeconds || 0));
  const delta = jitter ? Math.floor((Math.random() * 2 - 1) * jitter) : 0;
  const delaySeconds = Math.max(20, base + delta);
  await chrome.storage.local.set({ autoState: { running: true, tabId, nextRunAt: Date.now() + delaySeconds * 1000 } });
  await chrome.alarms.create("GOOFISH_AUTO_SCAN", { when: Date.now() + delaySeconds * 1000 });
}

chrome.alarms.onAlarm.addListener(async alarm => {
  if (alarm.name !== "GOOFISH_AUTO_SCAN") return;
  const { autoState } = await chrome.storage.local.get("autoState");
  if (!autoState?.running || !autoState.tabId) return;
  try {
    await runScan(autoState.tabId, "auto");
  } catch (error) {
    await chrome.storage.local.set({ lastError: String(error?.message || error) });
  } finally {
    await scheduleNext(autoState.tabId);
  }
});

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  (async () => {
    if (message?.type === "SAVE_CONFIG") {
      await chrome.storage.local.set({ config: { ...DEFAULT_CONFIG, ...(message.config || {}) } });
      sendResponse({ ok: true });
      return;
    }

    if (message?.type === "GET_CONFIG") {
      const config = await getConfig();
      const { autoState, lastResult, lastError } = await chrome.storage.local.get(["autoState", "lastResult", "lastError"]);
      sendResponse({ ok: true, config, autoState: autoState || { running: false }, lastResult, lastError });
      return;
    }

    if (message?.type === "SCAN_ONCE") {
      const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
      if (!tab?.id) throw new Error("未找到当前标签页");
      const result = await runScan(tab.id, "manual");
      sendResponse({ ok: true, result });
      return;
    }

    if (message?.type === "START_AUTO") {
      const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
      if (!tab?.id) throw new Error("未找到当前标签页");
      await chrome.storage.local.set({ autoState: { running: true, tabId: tab.id, nextRunAt: Date.now() } });
      await scheduleNext(tab.id);
      sendResponse({ ok: true });
      return;
    }

    if (message?.type === "STOP_AUTO") {
      await chrome.alarms.clear("GOOFISH_AUTO_SCAN");
      await chrome.storage.local.set({ autoState: { running: false } });
      sendResponse({ ok: true });
      return;
    }

    if (message?.type === "DOWNLOAD_LAST") {
      const { lastResult } = await chrome.storage.local.get("lastResult");
      if (!lastResult) throw new Error("暂无筛选结果");
      const stamp = new Date().toISOString().replace(/[:.]/g, "-");
      await downloadJson(`goofish_last_result_${stamp}.json`, lastResult);
      sendResponse({ ok: true });
      return;
    }

    throw new Error(`未知消息：${message?.type}`);
  })().catch(error => sendResponse({ ok: false, error: String(error?.message || error) }));
  return true;
});
