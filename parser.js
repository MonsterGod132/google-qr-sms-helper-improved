/*
 * parser.js - 从 Google 验证页 HTML 中提取 batchexecute 所需参数
 *
 * 设计目标：原版只用 3 条固定正则，Google 稍微改一下 JSON 格式就整包失效。
 * 这里做三件事：
 *   1. 先把 HTML/JS 的各种转义还原成统一形式，再匹配；
 *   2. 每个参数准备多组候选正则 + URL query 兜底；
 *   3. 失败时返回可诊断信息，而不是一句笼统的"提取失败"。
 */
(function (root) {
  "use strict";

  function decodeEntities(input) {
    return String(input == null ? "" : input)
      .replace(/\\u003d/gi, "=")
      .replace(/\\u0026/gi, "&")
      .replace(/\\u003c/gi, "<")
      .replace(/\\u003e/gi, ">")
      .replace(/\\u0022/gi, '"')
      .replace(/\\u0027/gi, "'")
      .replace(/\\x3d/gi, "=")
      .replace(/\\x26/gi, "&")
      .replace(/\\\//g, "/")
      .replace(/&quot;|&#0*34;/gi, '"')
      .replace(/&apos;|&#0*39;|&rsquo;/gi, "'")
      .replace(/&amp;/gi, "&")
      .replace(/&lt;/gi, "<")
      .replace(/&gt;/gi, ">")
      .replace(/&#x([0-9a-f]+);/gi, function (_, hex) {
        return String.fromCharCode(parseInt(hex, 16));
      })
      .replace(/&#(\d+);/g, function (_, dec) {
        return String.fromCharCode(parseInt(dec, 10));
      });
  }

  var PATTERNS = {
    at: [
      /["']SNlM0e["']\s*:\s*["']([^"']{10,})["']/,
      /\bSNlM0e\b\s*[:=]\s*["']([^"']{10,})["']/,
      /\[\s*["']SNlM0e["']\s*,\s*["']([^"']{10,})["']\s*\]/,
      /\b(?:at|AT)\b\s*:\s*["']([A-Za-z0-9_\-]{20,})["']/
    ],
    dsh: [
      /["']Qzxixc["']\s*:\s*["']([^"']{6,})["']/,
      /\bQzxixc\b\s*[:=]\s*["']([^"']{6,})["']/,
      /\[\s*["']Qzxixc["']\s*,\s*["']([^"']{6,})["']\s*\]/,
      /[?&]dsh=([^&"'\s]+)/,
      /\b(?:dsh|DSH)\b\s*:\s*["']([A-Za-z0-9_\-]{8,})["']/
    ],
    tl: [
      /key:\s*["']ds:0["'][^}]*?data:\s*\[\s*["']([^"']{6,})["']/,
      /\b(?:tl|TL)\b\s*[:=]\s*["']([A-Za-z0-9_\-]{6,})["']/,
      /\b(ADG-[A-Za-z0-9_\-]+)/,
      /[?&]tl=([^&"'\s]+)/,
      /AF_initDataCallback[^\n]{0,200}?data:\s*\[\s*["']([A-Za-z0-9_\-]{8,})["']/
    ]
  };

  function firstMatch(source, patterns) {
    for (var i = 0; i < patterns.length; i++) {
      var m = source.match(patterns[i]);
      if (m && m[1]) {
        return { value: m[1], rule: i };
      }
    }
    return null;
  }

  function collectQuery(urls) {
    var out = {};
    (urls || []).forEach(function (u) {
      if (!u) return;
      try {
        var parsed = new URL(String(u));
        parsed.searchParams.forEach(function (v, k) {
          if (!(k in out) && v) out[k] = v;
        });
      } catch (e) {
        /* 非完整 URL，忽略 */
      }
    });
    return out;
  }

  function safeExcerpt(html) {
    var text = decodeEntities(html).slice(0, 400);
    return text.replace(/[A-Za-z0-9_\-]{24,}/g, "<redacted>");
  }

  function extractTokens(html, options) {
    options = options || {};
    var norm = decodeEntities(html);
    var query = collectQuery([options.pageUrl, options.finalUrl, options.qrUrl]);
    var result = { at: "", dsh: "", tl: "", source: {} };

    var at = firstMatch(norm, PATTERNS.at);
    if (!at && query.at) at = { value: query.at, rule: "query" };
    if (at) {
      result.at = at.value;
      result.source.at = "rule-" + at.rule;
    }

    var dsh = firstMatch(norm, PATTERNS.dsh);
    if (!dsh && query.dsh) dsh = { value: query.dsh, rule: "query" };
    if (dsh) {
      result.dsh = dsh.value;
      result.source.dsh = "rule-" + dsh.rule;
    }

    var tl = firstMatch(norm, PATTERNS.tl);
    if (!tl && (query.tl || query.TL)) tl = { value: query.tl || query.TL, rule: "query" };
    if (tl) {
      result.tl = tl.value;
      result.source.tl = "rule-" + tl.rule;
    }

    result.ok = Boolean(result.at && result.dsh && result.tl);
    return result;
  }

  function diagnostics(html, tokens, meta) {
    meta = meta || {};
    var text = String(html || "");
    var lower = text.toLowerCase();
    var hints = [];

    if (/browser or app may not be secure|unusual traffic|couldn't sign you in|verify it's you|before you continue|不安全|异常流量|无法确认|访问被限制/.test(lower)) {
      hints.push("Google 返回了安全拦截页：当前浏览器、网络或账号被风控，插件无法绕过。可换浏览器/网络或先用手机端完成验证。");
    }
    if (!tokens.at) hints.push("未找到 SNlM0e：页面可能不是二维码验证页，或 Google 已改版 batchexecute 参数。");
    if (!tokens.dsh) hints.push("未找到 Qzxixc/dsh：二维码会话参数缺失，请重新唤起 Verify 后再点降级。");
    if (!tokens.tl) hints.push("未找到 TL：请确认二维码已完全加载；必要时从地址栏复制 tl 参数反馈。");
    if (meta.status && meta.status >= 400) hints.push("目标页面返回 HTTP " + meta.status + "，登录态可能已失效。");
    if (hints.length === 0) hints.push("参数齐全但 RPC 未返回预期状态，Google 可能调整了 [3,null,4] 回退机制。");

    return {
      htmlLength: text.length,
      status: meta.status || null,
      finalUrl: meta.finalUrl || "",
      matched: tokens.source || {},
      hints: hints,
      excerpt: safeExcerpt(text)
    };
  }

  var api = {
    decodeEntities: decodeEntities,
    extractTokens: extractTokens,
    diagnostics: diagnostics,
    safeExcerpt: safeExcerpt
  };

  if (typeof module !== "undefined" && module.exports) {
    module.exports = api;
  } else {
    root.QRParser = api;
  }
})(typeof globalThis !== "undefined" ? globalThis : this);
