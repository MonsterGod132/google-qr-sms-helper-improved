# Google QR 自动降级短信助手（改进版 v1.2.1）

<p align="center">
  <img src="https://img.shields.io/badge/Manifest-V3-1a73e8?style=flat-square&logo=googlechrome&logoColor=white" alt="Manifest V3" />
  <img src="https://img.shields.io/badge/Version-1.2.1--improved-34a853?style=flat-square" alt="Version 1.2.1 improved" />
  <img src="https://img.shields.io/badge/License-MIT-fbbc04?style=flat-square" alt="MIT License" />
  <img src="https://img.shields.io/badge/Platform-Chrome%20%7C%20Edge%20%7C%20Brave-ea4335?style=flat-square" alt="Platform" />
</p>

把 Google 桌面端强制的跨设备扫码验证（MO-SMS / GMS Constellation）降级成「手机号 + 6 位短信验证码」。

> 修好了原版最常见的两个坑：参数提取失效、UA 伪装污染导致输完手机号又被弹回二维码。带结构化诊断，失败能一眼看出卡在哪。

本版本基于 [havenicec/google-qr-sms-helper](https://github.com/havenicec/google-qr-sms-helper) v1.1.0，合并了社区 fork `lorenzozanee/fix/ua-spoof-only-during-downgrade` 的 UA 修复，并补齐了参数提取容错和诊断能力。

## 相对上游改了什么

| 问题 | 上游 v1.1.0 | 本版 v1.2.0 |
| --- | --- | --- |
| 输完手机号又被弹回二维码 | 安装起就把 `accounts.google.com` 全路径 UA 改成 iPad，污染原生验证流程 | UA 伪装默认关闭，仅在降级链路临时开启；失败自动回滚；面板一键「恢复桌面环境」 |
| `未能从二维码页面提取 SNlM0e / Qzxixc / TL` | 3 条固定正则，页面转义或格式变化即失效 | 先统一解码 HTML/JS 转义，再走多组候选正则；支持从页面 URL、二维码 URL、consent URL 的 query 兜底 |
| 报错信息太少没法排查 | 只有一句笼统错误 | 返回结构化诊断：HTTP 状态、最终 URL、命中规则、脱敏页面摘要、可能原因；面板可一键复制 |
| `TypeError: Failed to fetch` | 原始错误直接抛出 | 15 秒超时 + 状态码检查，区分超时、网络/代理拦截、HTTP 错误 |
| 二维码识别不到就完全没辙 | 只能等 `BarcodeDetector` 识别 | 面板「手动输入 / 高级」可直接粘贴 `g.co/verify/...` 链接 |
| 服务端返回非 `[3,null,4]` | 只能重试 | 显示响应摘要并允许「仍要继续跳转」碰运气 |
| `continue` 参数里 `authuser=1` 处理不对 | 正则只匹配裸 `authuser` | 覆盖 `authuser=任意值`，并先做一次 URL 解码 |
| 面板在新版验证页消失 | 只挂 Cloud Console 和二维码页 | 同时挂 `uplevelingstep` / `v3/signin` / `challenge/iap`，可折叠不挡页面 |

## v1.2.1 更新（相对 v1.2.0）

- 新增 **broad UA 伪装模式**：覆盖 `v3/signin`、`signin`、`challenge` 全部登录验证页，页面加载与 XHR 的 UA 保持一致，解决「输完手机号又被弹回二维码」的新变种。
- 面板新增 **「伪装移动端并刷新页面」** 按钮：登录/验证流程页可直接切换移动端环境再刷新。
- 二维码页识别兜底：除 URL 路径外，按页面文本里的 `g.co/verify` 链接判定；兼容 `/challenge/qrcode`、`/challenge/xdevice/` 等新路径。
- 降级失败时面板自动给出备选按钮（伪装刷新 / 强行跳转 / 手动输入）。
- 重启浏览器后自动恢复 broad 伪装状态（与普通伪装一样持久化）。

## 安装

1. 下载并解压 `google-qr-sms-helper-v1.2.1-improved.zip`，或直接加载本目录。
2. Chrome / Edge / Brave 地址栏输入 `chrome://extensions/`。
3. 打开右上角「开发者模式」。
4. 点「加载已解压的扩展程序」，选中解压后的文件夹。

没有上 Chrome 商店，属于本地加载扩展。

## 使用（关键顺序别错）

1. 浏览器登录目标 Google 账号，打开 <https://console.cloud.google.com/>。
2. 点右上角 Cloud Shell 图标 `[>_]`（或点面板的自动点击按钮），在底部弹窗点 **Verify**。
3. 在二维码页等二维码完全显示，点面板 **「⚡ 一键降级到短信选择框」**。
   - 如果识别不到二维码，展开「手动输入 / 高级」，粘贴 `g.co/verify/...` 链接再点降级。
   - 如果反复被弹回二维码，在登录/验证流程页点 **「伪装移动端并刷新页面」**，刷新后再走降级。
4. 进入验证方式选择页后，选 **Text message (SMS)**，填手机号收 `G-xxxxxx` 验证码。
5. 验证通过后，回 Cloud Shell / Antigravity / Gemini CLI 刷新。

**不要**直接从 Antigravity 等第三方授权页弹出的二维码降级：它们的 `continue` 参数带多层嵌套重定向，会被 Google 弹回扫码页。必须从 Cloud Shell 入口进一次，账号权限会全局解锁。

## 故障排查

- **提示「未能提取二维码会话参数」**：面板点「复制诊断信息」，看 `hints` 和 `matched`。如果 `matched` 全是空且 `excerpt` 是安全拦截页，说明账号/网络被风控，插件解决不了；如果 `excerpt` 是正常的二维码页但规则没命中，说明 Google 改版了，把诊断发到 issue 里可以据此补规则。
- **输手机号后又回二维码**：先点面板「恢复桌面环境」并刷新，再用原生流程试。仍循环通常是接码平台号码被风控，换真实运营商号或手机端验证。
- **「此浏览器或应用可能不安全」**：Google 风控拦截，换浏览器/网络，或关闭扩展后再登录。
- **降级成功后想恢复原生浏览器**：点面板「恢复桌面环境」，然后刷新页面。

## 文件

- `manifest.json` — MV3 配置，权限与注入范围
- `background.js` — 按需 DNR 规则、batchexecute RPC、错误回滚
- `parser.js` — 参数提取与诊断（纯函数，可单测）
- `content.js` — 悬浮面板、二维码识别、URL 清洗
- `ua_spoof.js` — main world 的 navigator 伪装
- `test/harness.js` — Node 下的 mock 测试，不需要浏览器

## 测试

```bash
node test/harness.js
```

## License

MIT（沿用上游许可证）。
