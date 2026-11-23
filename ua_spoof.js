/*
 * ua_spoof.js - main world 里对齐 navigator，避免 JS 层看到桌面环境后重新触发二维码
 * 只在插件自己跳转出来、带 idv_xdevice=1 的 uplevelingstep 页面注入。
 */
(function () {
  if (location.hostname !== "accounts.google.com") return;
  if (location.pathname.indexOf("/uplevelingstep/") === -1) return;
  if (!/[?&]idv_xdevice=1(?:&|$)/.test(location.search)) return;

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
