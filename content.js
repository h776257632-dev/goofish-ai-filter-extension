(() => {
  const VERSION = "0.1.0";

  function cleanText(text, max = 1000) {
    return String(text || "").replace(/\s+/g, " ").trim().slice(0, max);
  }

  function absoluteUrl(url) {
    if (!url) return "";
    try {
      if (url.startsWith("//")) return `https:${url}`;
      return new URL(url, location.href).href;
    } catch {
      return url;
    }
  }

  function getImage(card) {
    const img = card.querySelector("img");
    const candidates = [];
    if (img) {
      candidates.push(img.currentSrc, img.src, img.getAttribute("data-src"), img.getAttribute("data-lazy-src"));
      const srcset = img.getAttribute("srcset");
      if (srcset) candidates.push(srcset.split(",")[0]?.trim()?.split(/\s+/)[0]);
    }
    const bg = getComputedStyle(card).backgroundImage;
    const bgMatch = bg && bg.match(/url\(["']?(.+?)["']?\)/);
    if (bgMatch) candidates.push(bgMatch[1]);
    const image = absoluteUrl(candidates.find(Boolean) || "");
    return {
      image,
      imageIsPlaceholder: /(?:1-1|2-2|tps-1-1|tps-2-2|blank|placeholder)/i.test(image)
    };
  }

  function parsePrice(text) {
    const normalized = cleanText(text, 2000)
      .replace(/¥\s*(\d+)\s*\.\s*(\d+)/g, "¥$1.$2")
      .replace(/￥\s*(\d+)\s*\.\s*(\d+)/g, "￥$1.$2");
    const matches = [...normalized.matchAll(/[¥￥]\s*(\d+(?:\.\d+)?)/g)].map(m => Number(m[1]));
    const price = Number.isFinite(matches[0]) ? matches[0] : null;
    const originalPrice = Number.isFinite(matches[1]) ? matches[1] : null;
    return { price, originalPrice };
  }

  function parseWantCount(text) {
    const m = cleanText(text, 2000).match(/(\d+)\s*人想要/);
    return m ? Number(m[1]) : null;
  }

  function parsePublishTime(text) {
    const t = cleanText(text, 2000);
    const patterns = [
      /\d+\s*分钟前发布/,
      /\d+\s*小时前发布/,
      /今天\s*\d{1,2}:?\d{0,2}\s*发布?/,
      /昨天\s*\d{1,2}:?\d{0,2}\s*发布?/,
      /\d+\s*天前发布/,
      /\d+\s*月\d+\s*日发布/
    ];
    for (const p of patterns) {
      const m = t.match(p);
      if (m) return m[0];
    }
    return "";
  }

  function cssPath(el) {
    if (!el || el.nodeType !== 1) return "";
    if (el.id) return `#${CSS.escape(el.id)}`;
    const parts = [];
    let cur = el;
    while (cur && cur.nodeType === 1 && parts.length < 5) {
      let part = cur.tagName.toLowerCase();
      const href = cur.getAttribute?.("href");
      if (cur.tagName === "A" && href && href.includes("item?id=")) {
        part = `a[href*="item?id="]`;
        parts.unshift(part);
        break;
      }
      const cls = String(cur.className || "")
        .split(/\s+/)
        .filter(Boolean)
        .slice(0, 2)
        .map(c => `.${CSS.escape(c)}`)
        .join("");
      if (cls) part += cls;
      const parent = cur.parentElement;
      if (parent) {
        const siblings = [...parent.children].filter(x => x.tagName === cur.tagName);
        if (siblings.length > 1) part += `:nth-of-type(${siblings.indexOf(cur) + 1})`;
      }
      parts.unshift(part);
      cur = parent;
    }
    return parts.join(" > ");
  }

  function extractSellerCredit(text) {
    const m = cleanText(text, 2000).match(/卖家信用(?:极好|优秀|良好|一般)|信用(?:极好|优秀|良好|一般)/);
    return m ? m[0] : "";
  }

  function extractCards(maxItems = 80) {
    const anchors = [...document.querySelectorAll('a[href*="item?id="], a[href*="/item?id="]')];
    const seen = new Set();
    const cards = [];

    for (const a of anchors) {
      const href = absoluteUrl(a.href || a.getAttribute("href") || "");
      if (!href || seen.has(href)) continue;
      seen.add(href);

      const card = a;
      const text = cleanText(card.innerText || card.textContent || "", 1600);
      if (!text || text.length < 8) continue;

      const { price, originalPrice } = parsePrice(text);
      const { image, imageIsPlaceholder } = getImage(card);
      const rect = card.getBoundingClientRect();
      const title = cleanText(
        card.querySelector('[class*="title"], [class*="Title"], h1, h2, h3')?.innerText ||
        text.split(/[¥￥]/)[0] ||
        text,
        160
      );

      cards.push({
        title,
        price,
        originalPrice,
        wantCount: parseWantCount(text),
        seller: "",
        sellerCredit: extractSellerCredit(text),
        publishTime: parsePublishTime(text),
        href,
        image,
        imageIsPlaceholder,
        text,
        rect: {
          x: Math.round(rect.x),
          y: Math.round(rect.y),
          width: Math.round(rect.width),
          height: Math.round(rect.height)
        },
        selector: 'a[href*="item?id="]',
        selectorCandidates: [
          'a[href*="item?id="]',
          cssPath(card)
        ].filter(Boolean),
        locatorCandidates: {
          css: ['a[href*="item?id="]'],
          playwright: [
            "page.locator('a[href*=\"item?id=\"]')"
          ],
          text: title ? [title] : [],
          xpath: []
        }
      });

      if (cards.length >= maxItems) break;
    }
    return cards;
  }

  function extractSearchControls() {
    const inputs = [...document.querySelectorAll("input, textarea")]
      .filter(el => {
        const r = el.getBoundingClientRect();
        const st = getComputedStyle(el);
        return r.width > 0 && r.height > 0 && st.display !== "none" && st.visibility !== "hidden";
      })
      .map(el => ({
        placeholder: el.getAttribute("placeholder") || "",
        value: el.value || "",
        type: el.getAttribute("type") || el.tagName.toLowerCase(),
        selector: el.getAttribute("placeholder") ? `input[placeholder="${CSS.escape(el.getAttribute("placeholder"))}"]` : cssPath(el)
      }));

    const buttons = [...document.querySelectorAll('button, input[type="submit"], [role="button"]')]
      .filter(el => {
        const r = el.getBoundingClientRect();
        const st = getComputedStyle(el);
        return r.width > 0 && r.height > 0 && st.display !== "none" && st.visibility !== "hidden";
      })
      .map(el => ({
        text: cleanText(el.innerText || el.value || el.getAttribute("aria-label") || "", 80),
        selector: cssPath(el)
      }));

    return { inputs, buttons };
  }

  function extractGoofishItems(options = {}) {
    const maxItems = Number(options.maxItems || 80);
    const itemCards = extractCards(maxItems);
    const controls = extractSearchControls();
    const mainSearchInput = controls.inputs.find(i => i.placeholder || i.value) || {};
    const mainSearchButton = controls.buttons.find(b => b.text.includes("搜索")) || {};

    return {
      extractor: "goofish-ai-filter",
      version: VERSION,
      capturedAt: new Date().toISOString(),
      meta: {
        url: location.href,
        title: document.title,
        language: document.documentElement.lang || navigator.language,
        viewport: { width: innerWidth, height: innerHeight },
        scroll: { x: scrollX, y: scrollY },
        documentSize: { width: document.documentElement.scrollWidth, height: document.documentElement.scrollHeight }
      },
      summaryForAI: {
        pageType: itemCards.length ? "search_result_page" : "unknown",
        detectedSite: "闲鱼/Goofish",
        mainSearchInput,
        mainSearchButton,
        itemCardSelector: itemCards.length ? 'a[href*="item?id="]' : "",
        itemCount: itemCards.length
      },
      inputs: controls.inputs,
      buttons: controls.buttons,
      itemCards
    };
  }

  chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
    if (message?.type === "GOOFISH_EXTRACT_ITEMS") {
      try {
        sendResponse({ ok: true, data: extractGoofishItems(message.options || {}) });
      } catch (error) {
        sendResponse({ ok: false, error: String(error?.message || error) });
      }
      return true;
    }
  });
})();
