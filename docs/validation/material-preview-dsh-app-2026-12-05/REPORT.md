# 材料预览内联读取失败修复（v0.2.41，2026-12-05）

> 版本：**0.2.41**（patch；修复 0.2.40 在真实 DSH Desktop 里所有 `fetch` 预览都失败的问题）。
> 用户实测：点击 `docs/validation/material-preview-2026-12-05/REPORT.md`（8.8 KB Markdown）后弹层显示「读取失败：文件可能已移动或 Host 不可用」，但文件存在、路径正确。

## 1. 根因（一句话）

**0.2.40 的 `previewUrl` 是绝对 `http://127.0.0.1:PORT/...`；DSH Desktop 主窗口 origin 是 `dsh-app://app`，绝对 URL 绕过了自定义协议转发，变成跨源 `fetch`，响应又没有 `Access-Control-Allow-Origin`，被 Chromium 以 CORS 拦截。**

## 2. 证据链

### 2.1 live 状态：文件与 Host 路由都正常

- live Host 进程启动于 **2026-12-05 00:52:13**（`GET /commander/health` 的 `processStartedAt=1796403133901`），即用户已重启，排除「Host 仍是旧进程」。
- `GET /commander/tasks/task_mx95zb1u534fe0` 返回该历史轮材料：

```json
{
  "id": "mat_mx96w3mn1d4bad",
  "kind": "file",
  "path": "/Users/lzx/Documents/GitHub/dsh-commander/docs/validation/material-preview-2026-12-05/REPORT.md",
  "state": "ok",
  "meta": { "mime": "text/markdown", "bytes": 8980 },
  "previewUrl": "http://127.0.0.1:54701/commander/tasks/task_mx95zb1u534fe0/materials/mat_mx96w3mn1d4bad/preview?sig=8BI181Wtqe3HgaaPm4B417Jt7pQ9M6Zv"
}
```

- 直接 `curl` 该绝对 URL：**HTTP 200**，`previewable:true`，返回完整 8980 字节 Markdown。说明 `realpath + stat + 读文件 + HMAC` 全部正常。
- 带浏览器同源头 `Origin: dsh-app://app` 再请求：仍是 **200**，但响应头只有：

```text
HTTP/1.1 200 OK
Content-Type: application/json; charset=utf-8
Cache-Control: no-store
Vary: Accept-Encoding
```

**没有 `Access-Control-Allow-Origin`**。同源请求不需要它；`dsh-app://app` → `http://127.0.0.1` 的跨源 `fetch` 必须要有，因此响应体被浏览器丢弃，客户端进入 `catch`，显示 `materialPreviewFailed`。

### 2.2 Desktop 页面确实是 `dsh-app://app`

从已安装的 `DeepSeek Harness.app/Contents/Resources/app.asar` 的 `lib/main.js` 核对（只读，未改宿主）：

- Renderer 启动参数含 `--standard-schemes=dsh-app --secure-schemes=dsh-app --cors-schemes=dsh-app --fetch-schemes=dsh-app`。
- 主窗口页面为 `dsh-app://app/`；`protocol.handle(SCHEME, …)` 对 `hostname === 'app'` 的请求分两类：
  - `/`、`/index.html`、`/assets/*`、`/favicon.svg`、`/manifest.webmanifest` → 返回前端静态文件；
  - 其它路径 → `forwardWebRequest(request, hostUrl, hostCookie)`。
- `forwardWebRequest` 会校验 `Origin === 'dsh-app://app'`，删除 renderer 的 `origin/cookie`，再用 Host 自己的 cookie 转发到 `http://127.0.0.1:PORT`。

因此：**相对路径 `/commander/...` 走 `dsh-app` 协议转发（同源、带认证）；绝对 `http://127.0.0.1:PORT/...` 根本不经过这个协议处理器。**

### 2.3 为什么上一轮测试没发现

- Host 单测直接调用 `assets.preview(...)`；集成测试用 `fakeWebServer.invoke` 直接调 handler。两者都没有「页面 origin / CORS」这一层。
- Client harness 用 `data:` URL 作为 `previewUrl`，`fetch(data:)` 天然同源可用，掩盖了绝对 http URL 的问题。
- 图片预览一直正常：`<img src="http://127.0.0.1/...">` 是 no-cors 资源，不要求 ACAO；下载是顶层导航，也不要求。只有 JSON `fetch` 会被 CORS 拦。

## 3. 修复

### 3.1 Host：预览 URL 改成同源相对路径

`packages/dsh-commander/src/host/api/material-assets.ts:91`：

```ts
/** 与页面同源的路径。预览必须走相对路径，原因见 previewUrl()。 */
const materialPath = (purpose, taskId, materialId) =>
  `/commander/tasks/${encodeURIComponent(taskId)}/materials/${encodeURIComponent(materialId)}${suffix}?sig=${sig}`

previewUrl(taskId, material) {
  if (material.kind !== 'file' || material.path === undefined || material.state === 'missing') return undefined
  return materialPath('file', taskId, material.id)   // 不再拼 origin
}
```

图片 `imageUrl` 仍保持绝对 URL（`<img>` 不需要 CORS），未改动既有行为。

### 3.2 Client：兼容旧 Host 的绝对 URL，并统一下载链接

`packages/dsh-commander/src/client/material-preview.ts:69` 新增 `materialPreviewRequestUrl()`：

- 相对路径：原样使用；
- `http(s)://…` 绝对 URL：只取 `pathname + search`，强制回到页面同源；
- `data:`/`blob:`：原样保留（harness/未来内联来源）。

`materialDownloadUrl()` 复用同一路径，确保「下载」按钮也不会绕过协议转发。
`Materials.tsx:340/352/357` 的 `fetch` 使用归一化后的 `previewRequestUrl`，不再直接使用 `material.previewUrl`。

## 4. 测试

| 项 | 结果 |
|---|---|
| `tsc -p tsconfig.host.json --noEmit` + `tsconfig.client.json` | **PASS** |
| 全量单测/集成/客户端测试 | **808 / 808 PASS** |
| `build`（host + client + window） | **PASS** |
| 全量 client harness（16 脚本） | **PASS** |
| `interact.mjs` | **253 / 253** |
| 三产物 SHA | client `acce04e38130525cacbd38ba056d4fe59d191c0bdc90f4b4d0020158c01266a1`；window `79b0a0d58895627c91c55bb404369c03b52c02ce5dbc5296199cb00d48a3f4db`；native shell `ae37eb796e27bc6314118d27940bea8e5ede9c67f756085554b6ac7a0e056d46`（未改 native） |

新增/加强的回归测试：

1. **真实 HTTP 路由测试**（`tests/integration/m1-routes.test.ts`）：把 Host 真实注册的 `/commander` handler 挂到 `node:http` 上，用真实 `fetch` 请求详情拿到相对 `previewUrl`，再请求预览（200 + text）和 `&download=1`（200 + attachment）。不是 `fakeWebServer.invoke`。
2. **协议语义断言**：`previewUrl` 必须以 `/` 开头、不含 `http`；用 `new URL(previewUrl, 'dsh-app://app/')` 解析后 protocol=`dsh-app:`、host=`app`。
3. **Client 归一化单测**：绝对 `http://127.0.0.1:54701/.../preview?sig=x` → `/commander/.../preview?sig=x`；`data:` 原样保留；下载 URL 复用归一化路径。
4. **Harness 端到端**：fixture 故意给绝对 `previewUrl`，拦截 `fetch` 断言实际请求是 `/commander/tasks/...`；验证 Markdown 渲染、纯文本 `<pre>`、HTML `iframe sandbox=""`、缺失文件兜底（不发起 fetch）、下载链接同源。

## 5. 五类预览结论

| 类型 | 结论 | 证据 |
|---|---|---|
| Markdown | 可读：弹层渲染标题/列表 | `interact.mjs` Markdown 断言 + 真实 HTTP 路由测试 |
| HTML | 可读：`sandbox=""` iframe + `srcdoc` | `interact.mjs` HTML 断言 |
| 纯文本/代码 | 可读：`<pre>` 可滚动、可复制 | `interact.mjs` 文本断言 |
| 图片（含 SVG） | 保持可读：光栅图走原灯箱，SVG 走文本→data URL | `interact.mjs` 图片灯箱断言 + `tests/unit/materials.test.ts` 图片资产测试 |
| 缺失文件 | 兜底保留：显示「文件已缺失」，不发起 fetch | `interact.mjs` 缺失兜底断言 + Host `preview/download` 文件删除后返回 `undefined` |

下载：真实 HTTP 测试断言 `Content-Disposition: attachment` 与内容；harness 断言下载链接是 `/commander/...&download=1`。

## 6. 发布与 Desktop 安装

| 项 | 值 |
|---|---|
| 功能提交 | `718fa2c`（`fix(materials): 预览改走同源相对路径，修复 dsh-app 下 fetch 被 CORS 拦截`） |
| 版本提交 / 代码 head | `4f26060`（`chore: release v0.2.41`） |
| Tag | annotated `v0.2.41`（tag object `00eb7b2063bdbd6e8b2258deba55df82d4e03d1b`，指向 `4f26060`） |
| Release | https://github.com/xx529/dsh-commander/releases/tag/v0.2.41 |

资产：

| 资产 | 大小 | SHA-256 |
|---|---|---|
| `dsh-commander-0.2.41-release.tgz` | 2,859,095 | `1a9b78afc13022546122fe9f2a2be5c358c9fd1bb3bcb17785ff50656bc37630` |
| `dsh-commander-shell-darwin-arm64` | 5,783,248 | `ae37eb796e27bc6314118d27940bea8e5ede9c67f756085554b6ac7a0e056d46` |
| `dsh-commander-shell-darwin-arm64.sha256` | 99 | 内容同上 |

Tarball 内校验（与仓库构建逐项一致）：

- `package.json` version=`0.2.41`，**无 `scripts.prepare`**；86 files，无 `lib/client.cjs`；
- `lib/client.js` = `acce04e3…266a1`；
- `lib/window.js` = `79b0a0d5…3f4db`；
- `lib/host/api/material-assets.js` 的 `previewUrl` 返回 `materialPath('file', …)`（相对路径）；
- native shell = `ae37eb79…56d46`（native 源码未改，沿用 v0.2.39/0.2.40 产物）。

`git ls-remote`：`refs/tags/v0.2.41^{}` 与 `refs/heads/master` 均为 `4f26060`；快进推送，未 force push。

Desktop profile 安装：

- 旧包备份：`/tmp/dsh-commander-before-0.2.41-20261205-0111/dsh-commander`（0.2.40）。
- `plugin_manager remove_bundle` + `install_bundle` Release tarball；安装 0.2.41，返回 **`restart-required`（`unmanaged-plugin`）**。
- 安装副本核对：`client.js` / `window.js` / native shell 三个 SHA 与仓库、tarball 逐项一致；`lib/host/api/material-assets.js` 已含相对路径。
- **未自动重启 DSH、未排定时任务、未杀进程**；Host 改动需用户手动重启，Client 需硬刷新。

## 7. 用户重启后的验证步骤

1. 重启 DSH（不要只刷新页面；Host 路由代码在进程内）。
2. 硬刷新 Web 页面。
3. 打开 `task_mx95zb1u534fe0` 的任务详情 → 历史轮次「依据与材料」→ 点 `REPORT.md`：应直接看到渲染后的 Markdown 正文，不再出现「读取失败」。
4. 分别点 HTML/纯文本/图片/缺失文件材料，确认五类行为；点「下载」应保存原文件。
5. 如需现场核对请求：在 DevTools Network 里预览请求应为 **`/commander/tasks/.../preview?sig=...`（相对路径）**，不是 `http://127.0.0.1:PORT/...`。
