/*
 * background.js - 按需 UA 伪装 + Google 内部 RPC 降级
 * 改进点（相对上游 v1.1.0）：
 *   - UA 伪装默认关闭，只在降级链路临时开启，失败自动回滚
 *   - 请求带超时与状态码检查，失败给出可读原因而不是 "Failed to fetch"
 *   - 参数提取走 parser.js 的多策略 + URL 兜底
 *   - 返回结构化诊断信息，便于排查 Google 改版
 */
importScripts("parser.js");

const IPAD_MINI_UA = "Mozilla/5.0 (iPad; CPU OS 16_6 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/16.6 Mobile/15E148 Safari/604.1";
const IPHONE_UA = "Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1";
const CLIENT_HINT_HEADERS = [
  "Sec-CH-UA", "Sec-CH-UA-Mobile", "Sec-CH-UA-Platform",
  "Sec-CH-UA-Platform-Version", "Sec-CH-UA-Model",
  "Sec-CH-UA-Full-Version-List", "Sec-CH-UA-Arch", "Sec-CH-UA-Bitness"
];

// 统一规则：覆盖所有请求类型（页面加载 + XHR），保证请求头与页面 JS 看到的 UA 完全一致
function uaRule(id, priority, ua, urlFilter) {
  return {
    id,
    priority,
    action: {
      type: "modifyHeaders",
      requestHeaders: [
        { header: "User-Agent", operation: "set", value: ua },
        ...CLIENT_HINT_HEADERS.map(header => ({ header, operation: "remove" }))
      ]
    },
    condition: {
      urlFilter,
      resourceTypes: ["main_frame", "sub_frame", "xmlhttprequest", "other"]
    }
  };
}

// 只在降级链路内伪装移动端；其他 accounts.google.com 页面保持原生环境
function buildRules(broad) {
  var rules = [
    uaRule(1, 1, IPAD_MINI_UA, "||accounts.google.com/uplevelingstep/*"),
    uaRule(2, 1, IPAD_MINI_UA, "||accounts.google.com/_/IdvUplevelingUi/*"),
    uaRule(3, 10, IPHONE_UA, "||accounts.google.com/devicephoneverification/*")
  ];
  // broad 模式：覆盖登录验证页（/v3/signin、/signin、/challenge），
  // 页面加载与 XHR 保持一致的移动端 UA，避免 Google 检测到不一致后弹回二维码
  if (broad) {
    rules.push(
      uaRule(4, 1, IPAD_MINI_UA, "||accounts.google.com/v3/signin/*"),
      uaRule(5, 1, IPAD_MINI_UA, "||accounts.google.com/signin/*"),
      uaRule(6, 1, IPAD_MINI_UA, "||accounts.google.com/challenge/*")
    );
  }
  return rules;
}

const RULE_IDS = [1, 2, 3, 4, 5, 6];

async function applySpoof(enabled, broad) {
  await chrome.storage.local.set({ spoofEnabled: Boolean(enabled), spoofBroad: Boolean(broad) });
  await chrome.declarativeNetRequest.updateDynamicRules({
    removeRuleIds: RULE_IDS,
    addRules: enabled ? buildRules(Boolean(broad)) : []
  });
}

async function restoreSpoofState() {
  try {
    const { spoofEnabled, spoofBroad } = await chrome.storage.local.get(["spoofEnabled", "spoofBroad"]);
    await applySpoof(Boolean(spoofEnabled), Boolean(spoofBroad));
  } catch (e) {
    /* 权限异常时静默降级为不伪装 */
  }
}

chrome.runtime.onInstalled.addListener(restoreSpoofState);
chrome.runtime.onStartup.addListener(restoreSpoofState);
restoreSpoofState();

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (msg.action === "downgradeQr") {
    handleDowngrade(msg.qrUrl, msg.pageUrl)
      .then(sendResponse)
      .catch(err => sendResponse({ ok: false, error: String(err && err.message || err) }));
    return true;
  }
  if (msg.action === "setSpoof") {
    applySpoof(Boolean(msg.enabled), Boolean(msg.broad))
      .then(() => sendResponse({ ok: true }))
      .catch(err => sendResponse({ ok: false, error: String(err) }));
    return true;
  }
  if (msg.action === "getState") {
    chrome.storage.local.get(["spoofEnabled", "spoofBroad"])
      .then(({ spoofEnabled, spoofBroad }) => sendResponse({
        ok: true,
        spoofEnabled: Boolean(spoofEnabled),
        spoofBroad: Boolean(spoofBroad)
      }))
      .catch(() => sendResponse({ ok: true, spoofEnabled: false, spoofBroad: false }));
    return true;
  }
});

async function fetchText(url, init, label) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 15000);
  try {
    const resp = await fetch(url, Object.assign({ credentials: "include", signal: controller.signal }, init || {}));
    const text = await resp.text();
    if (!resp.ok) {
      const err = new Error(label + " 返回 HTTP " + resp.status);
      err.diagnostics = {
        status: resp.status,
        finalUrl: resp.url || url,
        excerpt: QRParser.safeExcerpt(text)
      };
      throw err;
    }
    return { text, url: resp.url || url, status: resp.status };
  } catch (e) {
    if (e && e.name === "AbortError") {
      throw new Error(label + " 请求超时（15 秒），请检查网络或代理设置");
    }
    if (e instanceof TypeError && !e.diagnostics) {
      throw new Error(label + " 网络请求失败：可能是代理拦截、无网络或扩展缺少 host 权限");
    }
    throw e;
  } finally {
    clearTimeout(timer);
  }
}

async function callRpc(rpcid, payload, sourcePath, tokens) {
  const url = "https://accounts.google.com/devicephoneverification/_/DevicePhoneVerificationUi/data/batchexecute" +
    "?rpcids=" + rpcid +
    "&source-path=" + sourcePath +
    "&hl=en&tl=" + encodeURIComponent(tokens.tl) +
    "&rt=c";
  const body = new URLSearchParams({
    "f.req": JSON.stringify([[[rpcid, JSON.stringify(payload), null, "generic"]]]),
    "at": tokens.at
  });
  const r = await fetchText(url, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded;charset=UTF-8" },
    body: body.toString()
  }, "RPC " + rpcid);
  return r.text;
}

async function handleDowngrade(qrUrl, pageUrl) {
  // 模拟手机发起请求时必须先带 iPhone UA
  await applySpoof(true);

  try {
    let targetUrl = qrUrl;
    if (/g\.co\/verify\//.test(targetUrl)) {
      const short = await fetchText(targetUrl, {}, "短链解析");
      const m = short.text.match(/devicephoneverification\/begin\?[^"'\s<>]+/) ||
        (short.url.match(/devicephoneverification\/begin\?[^"'\s<>]*/) || []);
      if (m && m[0]) {
        targetUrl = "https://accounts.google.com/" + m[0]
          .replace(/\\u003d/gi, "=")
          .replace(/\\u0026/gi, "&")
          .replace(/&quot;.*$/, "");
      } else {
        targetUrl = short.url;
      }
    }

    const init = await fetchText(targetUrl, {}, "二维码页");
    const tokens = QRParser.extractTokens(init.text, {
      pageUrl: pageUrl,
      finalUrl: init.url,
      qrUrl: qrUrl
    });

    if (!tokens.ok) {
      const diag = QRParser.diagnostics(init.text, tokens, {
        status: init.status,
        finalUrl: init.url
      });
      await applySpoof(false);
      return {
        ok: false,
        error: "未能提取二维码会话参数（" +
          ["at", "dsh", "tl"].filter(k => !tokens[k]).join(" / ") + " 缺失）",
        diagnostics: diag
      };
    }

    await callRpc(
      "MypxBd",
      [tokens.tl, tokens.dsh, false, null, null, false, null, null, "browser"],
      "%2Fdevicephoneverification%2Finitiate",
      tokens
    );

    const consentUrl = "https://accounts.google.com/devicephoneverification/consent" +
      "?flow=browser&plt&dsh=" + encodeURIComponent(tokens.dsh) +
      "&hl=en&tl=" + encodeURIComponent(tokens.tl);
    const consent = await fetchText(consentUrl, {}, "consent 页面");
    const uuidMatch = consent.text.match(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i);
    if (!uuidMatch) {
      await applySpoof(false);
      return {
        ok: false,
        error: "未能从 consent 页面提取 UUID（Google 页面可能已改版）",
        diagnostics: QRParser.diagnostics(consent.text, { source: {}, ok: true }, {
          status: consent.status,
          finalUrl: consent.url
        })
      };
    }
    const rid = uuidMatch[0];

    const ydResp = await callRpc(
      "YDtwf",
      [null, rid, tokens.dsh, 7, null, tokens.tl, false],
      "%2Fdevicephoneverification%2Fmodacintro",
      tokens
    );

    const fallbackDetected = /\[\s*3\s*,\s*null\s*,\s*4\s*\]/.test(ydResp);
    return {
      ok: true,
      rid,
      fallbackDetected,
      ydResp,
      tokens: { at: "<redacted>", dsh: tokens.dsh, tl: tokens.tl, source: tokens.source },
      diagnostics: fallbackDetected ? null : QRParser.diagnostics(ydResp, { source: {}, ok: true }, { finalUrl: consent.url })
    };
  } catch (err) {
    await applySpoof(false);
    return {
      ok: false,
      error: String(err && err.message || err),
      diagnostics: err && err.diagnostics || null
    };
  }
}
