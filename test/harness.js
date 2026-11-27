/*
 * Node 下的轻量测试：不需要浏览器，覆盖参数提取与 DNR 规则状态机。
 * 运行：node test/harness.js
 */
const fs = require("fs");
const vm = require("vm");
const path = require("path");

const root = path.resolve(__dirname, "..");
const QRParser = require(path.join(root, "parser.js"));

let passed = 0;
let failed = 0;

function check(name, condition, detail) {
  if (condition) {
    passed++;
    console.log("PASS  " + name);
  } else {
    failed++;
    console.log("FAIL  " + name + (detail ? "  -> " + detail : ""));
  }
}

async function tick() {
  await new Promise(resolve => setTimeout(resolve, 0));
}

function sendMessage(listeners, msg) {
  return new Promise(resolve => listeners.message(msg, {}, resolve));
}

function loadBackground(initialSpoof, fetchImpl, initialBroad) {
  let rules = [];
  const stored = { spoofEnabled: Boolean(initialSpoof), spoofBroad: Boolean(initialBroad) };
  const listeners = {};

  const chromeMock = {
    storage: {
      local: {
        get: async key => {
          const keys = Array.isArray(key) ? key : [key];
          const out = {};
          for (const k of keys) out[k] = stored[k];
          return out;
        },
        set: async obj => { Object.assign(stored, obj); }
      }
    },
    declarativeNetRequest: {
      updateDynamicRules: async ({ removeRuleIds, addRules }) => {
        rules = rules.filter(r => !removeRuleIds.includes(r.id));
        rules = rules.concat(addRules || []);
      }
    },
    runtime: {
      onInstalled: { addListener() {} },
      onStartup: { addListener() {} },
      onMessage: { addListener(fn) { listeners.message = fn; } }
    }
  };

  const context = {
    chrome: chromeMock,
    console,
    setTimeout,
    clearTimeout,
    AbortController,
    URL,
    URLSearchParams,
    Promise,
    JSON,
    Date,
    fetch: fetchImpl || (async () => { throw new TypeError("unexpected fetch"); }),
    importScripts() { context.QRParser = QRParser; }
  };

  vm.createContext(context);
  vm.runInContext(fs.readFileSync(path.join(root, "background.js"), "utf8"), context);

  return {
    listeners,
    stored,
    getRules: () => rules
  };
}

(async () => {
  console.log("== parser.js ==");

  const classic = [
    '{"SNlM0e":"AT_1234567890abcdef","Qzxixc":"DSH_abc123"}',
    "AF_initDataCallback({key:'ds:0',data:['ADG-TL123456']});"
  ].join("\n");
  const t1 = QRParser.extractTokens(classic);
  check("原版格式：at/dsh/tl 全部命中", t1.ok, JSON.stringify(t1));
  check("原版格式：TL 来自 ds:0", t1.source.tl === "rule-0", t1.source.tl);

  const escaped = "{\\u0022SNlM0e\\u0022:\\u0022AT_1234567890abcdef\\u0022,\\u0022Qzxixc\\u0022:\\u0022DSH_abc123\\u0022}\\ntl=\\u0027ADG-TL123456\\u0027";
  const t2 = QRParser.extractTokens(escaped);
  check("转义格式：解码后仍能提取", t2.ok, JSON.stringify(t2));

  const singleQuote = "{'SNlM0e': 'AT_1234567890abcdef', 'Qzxixc': 'DSH_abc123', tl: 'ADG-TL123456'}";
  const t3 = QRParser.extractTokens(singleQuote);
  check("单引号格式：仍能提取", t3.ok, JSON.stringify(t3));

  const plain = "<html><body>QR code</body></html>";
  const t4 = QRParser.extractTokens(plain, {
    qrUrl: "https://g.co/verify/abc?at=AT_1234567890abcdef&dsh=DSH_abc123&tl=ADG-TL123456"
  });
  check("URL query 兜底：三项都补齐", t4.ok, JSON.stringify(t4));

  const mixed = '{"SNlM0e":"AT_1234567890abcdef"}';
  const t5 = QRParser.extractTokens(mixed, {
    pageUrl: "https://accounts.google.com/v3/signin/challenge/iap/qrcode?continue=x&dsh=DSH_abc123&tl=ADG-TL123456"
  });
  check("混合来源：页面 HTML 提供 at，URL 提供 dsh/tl", t5.ok, JSON.stringify(t5));

  const blocked = "<html><body>This browser or app may not be secure</body></html>";
  const t6 = QRParser.extractTokens(blocked);
  const diag6 = QRParser.diagnostics(blocked, t6, { status: 200 });
  check("安全拦截页：给出风控提示", diag6.hints.some(h => h.indexOf("风控") !== -1), JSON.stringify(diag6.hints));
  check("诊断摘要：长令牌被脱敏", QRParser.safeExcerpt("token=ABCDEFGHIJKLMNOPQRSTUVWXYZ1234567890").indexOf("<redacted>") !== -1);

  console.log("\n== background.js DNR 状态机 ==");

  const bg = loadBackground(false);
  await tick();
  check("默认不伪装：0 条规则", bg.getRules().length === 0, String(bg.getRules().length));

  await sendMessage(bg.listeners, { action: "setSpoof", enabled: true });
  check("开启伪装：3 条规则", bg.getRules().length === 3, String(bg.getRules().length));
  const r1 = bg.getRules().find(r => r.id === 1);
  const r3 = bg.getRules().find(r => r.id === 3);
  check("规则 1 使用 iPad Mini UA", r1 && r1.action.requestHeaders[0].value.indexOf("iPad; CPU OS 16_6") !== -1);
  check("规则 1 只覆盖 uplevelingstep", r1 && r1.condition.urlFilter === "||accounts.google.com/uplevelingstep/*", r1 && r1.condition.urlFilter);
  check("规则 3 使用 iPhone UA", r3 && r3.action.requestHeaders[0].value.indexOf("iPhone") !== -1);
  check("Client Hints 头被移除", r1 && r1.action.requestHeaders.some(h => h.header === "Sec-CH-UA-Mobile" && h.operation === "remove"));

  const state = await sendMessage(bg.listeners, { action: "getState" });
  check("状态查询：返回 spoofEnabled=true", state.spoofEnabled === true, JSON.stringify(state));

  await sendMessage(bg.listeners, { action: "setSpoof", enabled: false });
  check("关闭伪装：规则清空", bg.getRules().length === 0, String(bg.getRules().length));

  await sendMessage(bg.listeners, { action: "setSpoof", enabled: true, broad: true });
  check("broad 伪装：6 条规则", bg.getRules().length === 6, String(bg.getRules().length));
  const r4 = bg.getRules().find(r => r.id === 4);
  const r6 = bg.getRules().find(r => r.id === 6);
  check("规则 4 覆盖 v3/signin", r4 && r4.condition.urlFilter === "||accounts.google.com/v3/signin/*", r4 && r4.condition.urlFilter);
  check("规则 6 覆盖 challenge", r6 && r6.condition.urlFilter === "||accounts.google.com/challenge/*", r6 && r6.condition.urlFilter);
  check("broad 规则覆盖全部请求类型", r4 && r4.condition.resourceTypes.length === 4, JSON.stringify(r4 && r4.condition.resourceTypes));
  const state2 = await sendMessage(bg.listeners, { action: "getState" });
  check("状态查询：返回 spoofBroad=true", state2.spoofBroad === true, JSON.stringify(state2));

  await sendMessage(bg.listeners, { action: "setSpoof", enabled: false });
  check("关闭 broad 伪装：规则清空", bg.getRules().length === 0, String(bg.getRules().length));

  const bg3 = loadBackground(true, null, true);
  await tick();
  check("重启后恢复 broad 伪装：6 条规则", bg3.getRules().length === 6, String(bg3.getRules().length));

  const bg2 = loadBackground(false);
  await tick();
  const failRes = await sendMessage(bg2.listeners, {
    action: "downgradeQr",
    qrUrl: "https://g.co/verify/abc",
    pageUrl: "https://console.cloud.google.com/"
  });
  check("降级失败：返回结构化错误", failRes.ok === false && Boolean(failRes.error), JSON.stringify(failRes));
  check("降级失败：UA 伪装自动回滚", bg2.getRules().length === 0, String(bg2.getRules().length));
  check("降级失败：持久化状态回滚", bg2.stored.spoofEnabled === false, String(bg2.stored.spoofEnabled));

  console.log("\n" + passed + " passed, " + failed + " failed");
  process.exit(failed ? 1 : 0);
})();
