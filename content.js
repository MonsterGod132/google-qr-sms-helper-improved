/*
 * content.js - 悬浮面板 / 二维码识别 / 跳转清洗
 * 改进点：面板可折叠、错误可复制、支持手动粘贴二维码链接、
 *        兼容 Google 新版选择页、提供"仍要继续"兜底。
 */
(function () {
  var host = location.hostname;
  var path = location.pathname;
  var href = location.href;
  var isCloudConsole = host === "console.cloud.google.com";
  var isQrPage = path.indexOf("/challenge/iap/qrcode") !== -1 ||
    path.indexOf("/challenge/qrcode") !== -1 ||
    path.indexOf("qrcode") !== -1;
  // 兜底：页面在 accounts.google.com 且页面文本包含 g.co/verify 链接，视为二维码页
  if (!isQrPage && host === "accounts.google.com") {
    var bodyText = (document.body && document.body.innerText) || "";
    var htmlSrc = document.documentElement.innerHTML || "";
    if (bodyText.indexOf("g.co/verify") !== -1 || htmlSrc.indexOf("g.co/verify") !== -1 ||
        bodyText.indexOf("devicephoneverification") !== -1 || htmlSrc.indexOf("devicephoneverification") !== -1) {
      isQrPage = true;
    }
  }
  var isFlowPage = host === "accounts.google.com" &&
    (path.indexOf("/uplevelingstep/") !== -1 ||
     path.indexOf("/v3/signin/") !== -1 ||
     path.indexOf("/challenge/iap") !== -1 ||
     path.indexOf("/challenge/") !== -1);

  if (!isCloudConsole && !isQrPage && !isFlowPage) return;

  function button(label, css) {
    var b = document.createElement("button");
    b.textContent = label;
    b.style.cssText = "border:none;padding:8px 12px;border-radius:6px;font-weight:600;cursor:pointer;font-size:12px;" + (css || "");
    return b;
  }

  var panel = document.createElement("div");
  panel.setAttribute("data-qrsh", "panel");
  panel.style.cssText = "position:fixed;bottom:20px;right:20px;z-index:2147483000;background:#1a73e8;color:#fff;padding:12px 14px;border-radius:10px;box-shadow:0 4px 16px rgba(0,0,0,.25);font-family:system-ui,-apple-system,sans-serif;font-size:13px;display:flex;flex-direction:column;gap:8px;width:300px;max-width:calc(100vw - 40px);";

  var header = document.createElement("div");
  header.style.cssText = "display:flex;justify-content:space-between;align-items:center;font-weight:600;font-size:13px;cursor:pointer;";
  header.textContent = "Google 验证降级助手 v1.2";

  var foldBtn = document.createElement("span");
  foldBtn.textContent = "−";
  foldBtn.style.cssText = "font-size:16px;line-height:1;";
  header.appendChild(foldBtn);

  var body = document.createElement("div");
  body.style.cssText = "display:flex;flex-direction:column;gap:8px;";

  var statusEl = document.createElement("div");
  statusEl.style.cssText = "font-size:12px;color:#e8f0fe;word-break:break-word;line-height:1.5;max-height:170px;overflow:auto;";

  var mainBtn = button("", "background:#fff;color:#1a73e8;width:100%;");
  var restoreBtn = button("恢复桌面环境", "background:transparent;color:#fff;border:1px solid rgba(255,255,255,.6);display:none;");
  var copyBtn = button("复制诊断信息", "background:transparent;color:#fff;border:1px solid rgba(255,255,255,.6);display:none;");
  var forceBtn = button("仍要继续跳转", "background:#fbbc04;color:#202124;display:none;width:100%;");
  var spoofReloadBtn = button("伪装移动端并刷新页面", "background:#34a853;color:#fff;display:none;width:100%;");

  var advanced = document.createElement("div");
  advanced.style.cssText = "display:none;flex-direction:column;gap:6px;border-top:1px solid rgba(255,255,255,.3);padding-top:8px;";
  if (isQrPage || isFlowPage) {
    var hint = document.createElement("div");
    hint.style.cssText = "font-size:11px;color:#e8f0fe;";
    hint.textContent = "二维码识别失败时，可粘贴 g.co/verify 链接";
    advanced.appendChild(hint);
    var input = document.createElement("input");
    input.type = "text";
    input.placeholder = "https://g.co/verify/...";
    input.style.cssText = "padding:6px 8px;border-radius:5px;border:none;font-size:12px;width:100%;box-sizing:border-box;";
    advanced.appendChild(input);
    var manualBtn = button("用此链接降级", "background:#fff;color:#1a73e8;width:100%;");
    advanced.appendChild(manualBtn);
  }

  var advancedBtn = button("手动输入 / 高级", "background:transparent;color:#e8f0fe;border:1px solid rgba(255,255,255,.35);display:none;");

  panel.appendChild(header);
  panel.appendChild(body);
  body.appendChild(statusEl);
  body.appendChild(mainBtn);
  body.appendChild(forceBtn);
  body.appendChild(spoofReloadBtn);
  body.appendChild(restoreBtn);
  body.appendChild(copyBtn);
  if (isQrPage || isFlowPage) body.appendChild(advancedBtn);
  if (isQrPage || isFlowPage) body.appendChild(advanced);
  document.body.appendChild(panel);

  var collapsed = !isCloudConsole && !isQrPage && !isFlowPage;
  function applyCollapse() {
    body.style.display = collapsed ? "none" : "flex";
    foldBtn.textContent = collapsed ? "+" : "−";
  }
  header.onclick = function () {
    collapsed = !collapsed;
    applyCollapse();
  };
  applyCollapse();

  if (advancedBtn) {
    advancedBtn.onclick = function () {
      var show = advanced.style.display === "none";
      advanced.style.display = show ? "flex" : "none";
      advancedBtn.textContent = show ? "收起高级选项" : "手动输入 / 高级";
    };
    manualBtn.onclick = function () {
      var value = input.value.trim();
      if (!value) {
        setStatus("请先粘贴二维码链接");
        return;
      }
      runDowngrade(value);
    };
  }

  var lastError = null;

  function setStatus(text) {
    statusEl.textContent = text;
  }

  function showError(message, diagnostics) {
    lastError = { message: message, diagnostics: diagnostics || null, url: location.href, time: new Date().toISOString() };
    copyBtn.style.display = "block";
    setStatus("❌ " + message + (diagnostics && diagnostics.hints ? "\n" + diagnostics.hints.join("\n") : ""));
  }

  copyBtn.onclick = async function () {
    try {
      await navigator.clipboard.writeText(JSON.stringify(lastError, null, 2));
      setStatus("✅ 诊断信息已复制，可粘贴到 issue 里反馈");
    } catch (e) {
      setStatus("复制失败，请手动选中上面的文字");
    }
  };

  restoreBtn.onclick = async function () {
    await chrome.runtime.sendMessage({ action: "setSpoof", enabled: false });
    restoreBtn.style.display = "none";
    setStatus("✅ 已恢复原生浏览器环境，请刷新页面后重试验证");
  };

  spoofReloadBtn.onclick = async function () {
    spoofReloadBtn.disabled = true;
    spoofReloadBtn.textContent = "正在伪装并刷新...";
    try {
      await chrome.runtime.sendMessage({ action: "setSpoof", enabled: true, broad: true });
      setStatus("✅ 已开启移动端伪装（覆盖登录页），正在刷新...");
      setTimeout(function () {
        location.reload();
      }, 500);
    } catch (e) {
      setStatus("❌ 伪装失败: " + (e && e.message || e));
      spoofReloadBtn.disabled = false;
      spoofReloadBtn.textContent = "伪装移动端并刷新页面";
    }
  };

  chrome.runtime.sendMessage({ action: "getState" }).then(function (state) {
    if (state && state.spoofEnabled) restoreBtn.style.display = "block";
    if (isFlowPage) {
      setStatus("降级链路进行中：移动端伪装" + (state && state.spoofEnabled ? "已开启" : "已关闭") +
        "。验证完成后可点下方按钮恢复桌面环境。");
    }
  }).catch(function () {});

  if (isCloudConsole) {
    setStatus("第一步：点击右上角终端图标 [>_] 唤出 Verify 弹窗，或点下方按钮自动唤起");
    mainBtn.textContent = "1. 自动点击 Cloud Shell 终端图标";
    mainBtn.onclick = function () {
      var shellBtn = document.querySelector(
        'button[aria-label*="Cloud Shell"], button[mattooltip*="Cloud Shell"], [id*="cloudshell"]'
      );
      if (!shellBtn) {
        setStatus("⚠️ 未找到终端图标，请手动点击右上角 [>_]");
        return;
      }
      shellBtn.click();
      setStatus("✅ 已点击终端图标，等待 Verify 按钮出现...");
      setTimeout(function () {
        var all = Array.prototype.slice.call(document.querySelectorAll("button, a, [role=button]"));
        var verify = all.find(function (b) {
          return (b.textContent || "").trim() === "Verify";
        });
        if (verify) {
          verify.click();
          setStatus("✅ 已自动点击 Verify，请在弹出的二维码页面点降级按钮");
        } else {
          setStatus("⚠️ 没找到 Verify 按钮，请手动点一下");
        }
      }, 2500);
    };
  } else if (isQrPage) {
    setStatus("已检测到二维码验证页，点击按钮降级到短信选择框");
    mainBtn.textContent = "⚡ 一键降级到短信选择框";
    mainBtn.onclick = function () {
      runDowngrade();
    };
  } else if (isFlowPage) {
    // flowPage 上也提供降级按钮，兼容登录流程中出现的二维码
    setStatus("检测到 Google 验证流程页，可尝试降级到短信验证");
    mainBtn.textContent = "⚡ 尝试降级到短信选择框";
    mainBtn.onclick = function () {
      runDowngrade();
    };
  } else {
    mainBtn.style.display = "none";
  }

  async function extractQrUrlFromPage() {
    if ("BarcodeDetector" in window) {
      try {
        var detector = new BarcodeDetector({ formats: ["qr_code"] });
        var media = Array.prototype.slice.call(document.querySelectorAll("img, canvas"));
        for (var i = 0; i < media.length; i++) {
          var el = media[i];
          try {
            if (el.clientWidth > 80 && el.clientHeight > 80) {
              var c = document.createElement("canvas");
              c.width = el.naturalWidth || el.clientWidth || 300;
              c.height = el.naturalHeight || el.clientHeight || 300;
              var ctx = c.getContext("2d");
              ctx.fillStyle = "#fff";
              ctx.fillRect(0, 0, c.width, c.height);
              ctx.drawImage(el, 0, 0, c.width, c.height);
              var codes = await detector.detect(c);
              if (codes && codes.length && codes[0].rawValue) return codes[0].rawValue;
            }
          } catch (e) {}
        }
      } catch (e) {}
    }

    var links = Array.prototype.slice.call(document.querySelectorAll("a[href]"));
    for (var j = 0; j < links.length; j++) {
      var href = links[j].href || "";
      if (href.indexOf("g.co/verify/") !== -1 || href.indexOf("devicephoneverification/begin") !== -1) {
        return href;
      }
    }

    var text = (document.body && document.body.innerText) || "";
    var short = text.match(/g\.co\/verify\/[A-Za-z0-9_-]+/);
    if (short) return "https://" + short[0];

    var html = document.documentElement.innerHTML;
    var m = html.match(/https:\/\/accounts\.google\.com\/devicephoneverification\/begin\?[^"'\s<>]+/);
    if (m) {
      return m[0]
        .replace(/\\u003d/gi, "=")
        .replace(/\\u0026/gi, "&")
        .replace(/&amp;/gi, "&");
    }
    throw new Error("未能在当前页面识别到二维码，请等二维码完全显示，或在「高级」里手动粘贴链接");
  }

  function buildTarget() {
    var params = new URLSearchParams(location.search);
    var cont = params.get("continue") || "";
    try {
      cont = decodeURIComponent(cont);
    } catch (e) {}
    if (cont.indexOf("https://accounts.google.com/uplevelingstep/") === 0) {
      cont = cont.replace(/&idv_xdevice=[^&]*/g, "");
      cont = cont.replace(/([?&])authuser(?:=[^&]*)?(&|$)/g, "$1authuser=0$2");
      return cont + (cont.indexOf("?") === -1 ? "?" : "&") + "idv_xdevice=1";
    }
    var target = location.href;
    // 处理各种 QR 验证页路径
    target = target.replace("/challenge/iap/qrcode", "/challenge/iap");
    target = target.replace("/challenge/qrcode", "/challenge/iap");
    target = target.replace(/\/challenge\/xdevice\/\d+/, "/challenge/iap");
    target = target.replace(/&idv_xdevice=[^&]*/g, "");
    // 确保有 idv_xdevice=1 参数
    if (target.indexOf("idv_xdevice=") === -1) {
      target += (target.indexOf("?") === -1 ? "?" : "&") + "idv_xdevice=1";
    }
    return target;
  }

  function doRedirect() {
    var target = buildTarget();
    setStatus("✅ 正在跳转短信验证页...");
    location.replace(target);
  }

  async function runDowngrade(overrideUrl) {
    try {
      mainBtn.disabled = true;
      mainBtn.textContent = "正在处理...";
      var qrUrl = overrideUrl || await extractQrUrlFromPage();
      setStatus("已拿到二维码，正在后台注入降级状态...");

      var res = await chrome.runtime.sendMessage({
        action: "downgradeQr",
        qrUrl: qrUrl,
        pageUrl: location.href
      });

      if (!res) throw new Error("后台没有返回结果，请重新加载扩展");
      if (!res.ok) {
        showError(res.error || "降级失败", res.diagnostics);
        // RPC 失败时提供备选方案
        spoofReloadBtn.style.display = "block";
        forceBtn.style.display = "block";
        advancedBtn.style.display = "block";
        return;
      }

      chrome.runtime.sendMessage({ action: "getState" }).then(function (state) {
        if (state && state.spoofEnabled) restoreBtn.style.display = "block";
      }).catch(function () {});

      if (!res.fallbackDetected) {
        lastError = {
          message: "服务端未返回 [3,null,4]，Google 可能已调整回退机制",
          response: String(res.ydResp || "").slice(0, 500),
          url: location.href,
          time: new Date().toISOString()
        };
        copyBtn.style.display = "block";
        setStatus("⚠️ " + lastError.message + "\n可以复制诊断信息反馈，或点下方按钮强行跳转碰碰运气。");
        forceBtn.style.display = "block";
        return;
      }

      doRedirect();
    } catch (e) {
      showError(e && e.message || String(e), null);
      spoofReloadBtn.style.display = "block";
      forceBtn.style.display = "block";
    } finally {
      mainBtn.disabled = false;
      if (isQrPage) mainBtn.textContent = "⚡ 重新尝试降级";
    }
  }

  forceBtn.onclick = function () {
    forceBtn.style.display = "none";
    doRedirect();
  };
})();
