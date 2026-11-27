/*
 * ua_spoof.js - main world 里对齐 navigator，避免 JS 层看到桌面环境后重新触发二维码
 * 注入范围：uplevelingstep（降级链路页）以及登录验证页（v3/signin、challenge 等）。
 * 与 background.js 的 DNR 规则配合：DNR 管请求头，这里管页面 JS 读到的 navigator。
 */
(function () {
  if (location.hostname !== "accounts.google.com") return;
  // 在 uplevelingstep（原版路径）和登录验证页面（v3/signin/challenge 等）都生效
  var path = location.pathname;
  var isUplevel = path.indexOf("/uplevelingstep/") !== -1;
  var isChallenge = path.indexOf("/challenge/") !== -1 || path.indexOf("/v3/signin/") !== -1;
  if (!isUplevel && !isChallenge) return;

  var IPAD_MINI_UA = "Mozilla/5.0 (iPad; CPU OS 16_6 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/16.6 Mobile/15E148 Safari/604.1";

  Object.defineProperty(navigator, "userAgent", {
    get: function () { return IPAD_MINI_UA; },
    configurable: true
  });
  Object.defineProperty(navigator, "appVersion", {
    get: function () {
      return "5.0 (iPad; CPU OS 16_6 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/16.6 Mobile/15E148 Safari/604.1";
    },
    configurable: true
  });
  Object.defineProperty(navigator, "platform", { get: function () { return "iPad"; }, configurable: true });
  Object.defineProperty(navigator, "vendor", { get: function () { return "Apple Computer, Inc."; }, configurable: true });
  Object.defineProperty(navigator, "maxTouchPoints", { get: function () { return 5; }, configurable: true });
  Object.defineProperty(navigator, "userAgentData", { get: function () { return undefined; }, configurable: true });
})();
