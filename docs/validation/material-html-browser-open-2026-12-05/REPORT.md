# HTML 材料改为浏览器打开（v0.2.42，2026-12-05）

> 用户批注：「html 还是不行，如果是 html 的话就打开浏览器来打开吧，不要内联了」。
> 本轮把 `.html/.htm` 从内联 iframe 改为「Host 签名打开页 → 系统浏览器」，其他材料类型行为不变。

## 1. 打开的通道与依据

先确认了 DSH Desktop 实际提供的能力（只读宿主代码，未改宿主）：

| 通道 | 依据 | 本轮用法 |
|---|---|---|
| Electron 主窗口 `shell.openExternal` | `DeepSeek Harness.app/Contents/Resources/app.asar` 的 `lib/main.js`：主窗口 `setWindowOpenHandler` 对 `http:`/`https:` 调 `shell.openExternal(url)` 后返回 `{action:'deny'}` | Desktop 主窗口（`dsh-app://app`）用 `window.open(绝对 http URL)` 触发，落到系统浏览器 |
| 原生壳 `open_external` | `packages/dsh-commander/native/tauri/src/main.rs:1274`：只允许 `http://127.0.0.1:` / `http://localhost:`，然后 `open`/`start`/`xdg-open` | 原生壳窗口有 `__TAURI__` 时走 `bridge.openExternal(openUrl)` |
| 普通浏览器新标签 | 浏览器原生 `window.open` | Web 页面协议为 `http:`/`https:` 时打开同源相对路径，兼容远程访问 |

没有发现 DSH 提供「按本地文件路径打开系统浏览器」的官方 API；`shell.openExternal` 只接受 http(s)，`open_external` 也只允许 loopback http。因此选用上述三条已验证通道，而不是猜一个不存在的 file:// 能力。

为什么 HTML 需要**绝对 openUrl**、而其他材料预览继续用相对 previewUrl：

- 内联 `fetch` 必须同源（`dsh-app://app` 相对路径经 `forwardWebRequest` 转发，避免 0.2.40 的 CORS 问题）；
- 浏览器打开是顶层导航：`dsh-app` 下相对路径会落到自定义协议，Electron 不会交给系统浏览器；`http(s)` 绝对地址才会触发 `shell.openExternal`。

## 2. HTML 打开页与安全

新增签名路由：

```text
GET /commander/tasks/:taskId/materials/:materialId/open/<相对路径>?sig=<HMAC>
```

- **签名**：purpose=`open`，覆盖 `open + taskId + materialId`；与 image、preview/download 的签名不可互换（测试锁定 preview sig 打不开 open 路由）。
- **入口限制**：只服务 `kind=file`、路径为 `.html/.htm`、`state` 非 missing/too_large 的材料。
- **同目录资源**：允许 HTML 引用的 CSS/JS/JSON/map/图片/字体/文本/XML/CSV；`realpath` 后必须仍在 HTML 所在目录内，拒绝 `../`、编码穿越和符号链接逃逸。
- **大小上限**：入口 50 MiB（沿用材料上限），单个静态资源 16 MiB；超过返回 404。
- **CSP sandbox**：HTML/SVG 响应带 `sandbox allow-scripts allow-forms allow-modals allow-popups allow-top-navigation-by-user-activation`，不给 `allow-same-origin`。Chrome headless 实测：外部 CSS、外部 JS、图片正常加载与执行；页面脚本 `fetch('/api')` 被 CORS 拒绝（`TypeError`），拿不到 Host origin 的 cookie/API。
- **其他头**：`X-Content-Type-Options: nosniff`、`Referrer-Policy: no-referrer`、`Cache-Control: no-store`、`Content-Disposition: inline`。
- **URL 不泄漏可构造性**：浏览器只拿到 HMAC 签名 URL，不能凭 taskId/materialId 自行拼出；URL 作用域限于该材料目录的安全扩展名。

## 3. 交互

- 点击 `.html/.htm` 卡：在 click 的 user gesture 内同步调用 `openMaterialHtml`（避免弹窗拦截），随后打开预览弹层显示结果。
- 成功：弹层显示「已在浏览器中打开」+ 路径 + 下载 + 复制路径，**不再渲染 iframe**。
- 失败（无 openUrl / Tauri 调用失败 / 浏览器 popup 被拦）：弹层显示「无法在浏览器中打开」+ 下载 + 复制路径；缺失/过大分别显示对应兜底。
- 其他类型：Markdown 内联、纯文本/代码内联、图片灯箱、SVG 放大、缺失兜底均未改。

## 4. 测试

| 项 | 结果 |
|---|---|
| typecheck（host + client） | **PASS** |
| 全量单测/集成/客户端测试 | **810 / 810 PASS** |
| build（host + client + window） | **PASS** |
| 全量 client harness（16 脚本） | **PASS** |
| `interact.mjs` | **255 / 255** |
| 三产物 SHA | client `b4645b862a2aa9205784ef61849179c77cfbc824e0d9706486bd5a9f4e43ec04`；window `ee0982098e02adb8a18d49ce1b9f478157facb90e4d588102e4c0bff5b29aaba`；native shell `ae37eb796e27bc6314118d27940bea8e5ede9c67f756085554b6ac7a0e056d46`（未改 native） |

新增/加强：

1. Host 单测：`openUrl` 仅 HTML 有、绝对 loopback；`open` 读入口 HTML/CSS；preview sig 与 open sig 不可互换；越界路径、非白名单资源、缺失文件均拒绝。
2. 真实 `node:http` 集成测试：详情返回 HTML `openUrl`，真实 HTTP 取入口 HTML（`text/html` + CSP sandbox）与同目录 CSS（`text/css`）；编码穿越 404；preview sig 打 open 404。真实 HTTP 适配器同时修正了状态码回写（此前 404 会显示成 200）。
3. Client 单测：`htmlOpenTarget` 覆盖 dsh-app→系统浏览器、原生壳→open_external、普通浏览器→同源新标签、无绝对 URL→不可用。
4. Harness：HTML 卡点击后断言 `.dshc-d-pv-html` 不存在、显示「已在浏览器打开」、`window.open` 收到同源 `/commander/.../open/index.html?sig=...`；`window.open` 返回 null 时断言明确失败提示且无 iframe。
5. 其他类型回归：Markdown/文本/图片/缺失/下载断言继续通过。

## 5. 五类行为现状

| 类型 | 现状 |
|---|---|
| HTML / HTM | **系统浏览器打开**（dsh-app→Electron shell.openExternal；原生壳→open_external；普通浏览器→同源新标签）；不内联 |
| Markdown | 任务详情内联渲染（聊天区同款） |
| 纯文本/代码 | 内联 `<pre>`，可滚动/复制 |
| 图片 / SVG | 图片灯箱 / data URL 放大 |
| 缺失文件 | 明确兜底，不发起请求 |
| 二进制/办公 | 明确提示 + 下载 + 复制路径 |

## 6. 发布与 Desktop 安装

| 项 | 值 |
|---|---|
| 功能提交 | `f7a69d0`（`feat(materials): HTML 材料改为系统浏览器打开，新增签名静态打开页`） |
| 版本提交 / 代码 head | `218cd0b`（`chore: release v0.2.42`） |
| Tag | annotated `v0.2.42`（tag object `fde74fd3086ecadc48d67802400b5adb3e423040`，指向 `218cd0b`） |
| Release | https://github.com/xx529/dsh-commander/releases/tag/v0.2.42 |

资产：

| 资产 | 大小 | SHA-256 |
|---|---|---|
| `dsh-commander-0.2.42-release.tgz` | 2,862,207 | `bfa766f225af8bd37f11333399cd1c3732b97af0d232bd4a2e3dade633bd4213` |
| `dsh-commander-shell-darwin-arm64` | 5,783,248 | `ae37eb796e27bc6314118d27940bea8e5ede9c67f756085554b6ac7a0e056d46` |
| `dsh-commander-shell-darwin-arm64.sha256` | 99 | 内容同上 |

Tarball 内校验（与仓库构建逐项一致）：

- `package.json` version=`0.2.42`，**无 `scripts.prepare`**；86 files，无 `lib/client.cjs`；
- `lib/client.js` = `b4645b86…3ec04`；
- `lib/window.js` = `ee098209…9aaba`；
- `lib/host/api/material-assets.js` 含 `openPathOf` / `openUrl`（相对 `/open/<basename>` + 绝对 openUrl）；
- native shell = `ae37eb79…56d46`（native 源码未改，沿用既有产物）。

`git ls-remote`：`refs/tags/v0.2.42^{}` 与 `refs/heads/master` 均为 `218cd0b`；快进推送，未 force push。

Desktop profile 安装：

- 旧包备份：`/tmp/dsh-commander-before-0.2.42-20261205-0132/dsh-commander`（0.2.41）。
- `plugin_manager remove_bundle` + `install_bundle` Release tarball；安装 0.2.42，返回 **`restart-required`（`unmanaged-plugin`）**。
- 安装副本核对：三个产物 SHA 与仓库、tarball 一致；Host 已含 open 路由实现。
- **未自动重启 DSH、未排定时任务、未杀进程**；Host 改动需用户手动重启，Client 需硬刷新。

## 7. 用户重启后的验证步骤

1. **先硬刷新页面**：新 Client 已把 HTML 点击改为浏览器打开；若 Host 仍是 0.2.41，会因没有 `openUrl` 显示「无法在浏览器中打开」兜底。
2. **手动重启 DSH**：Host 切到 0.2.42，开始返回 HTML `openUrl`。
3. 打开含 HTML 材料的任务详情，点 `index.html`/`gallery.html`：
   - 系统默认浏览器应打开该页；页面内 CSS/图片/JS 正常；
   - 任务详情弹层显示「已在浏览器中打开」，**没有内联 iframe**；
   - 弹层保留下载/复制路径。
4. 若浏览器未弹出：弹层应显示「无法在浏览器中打开」+ 下载 + 复制路径（不是静默失败）。
5. 回归：Markdown/纯文本/图片/SVG/缺失文件行为不变；下载仍可用。
