# HTML 材料改为 file:// 本地打开（v0.2.43，2026-12-05）

> 用户批注：「打开的有问题，html文件在浏览器打开应该是 file:// 吧」「而且图1 的窗口就不要出现和展示了」。
> 本轮把 HTML 从 Host http 打开页改为**系统默认程序直接打开本地文件路径**（浏览器得到 `file://`），并移除「已在浏览器打开」中间结果弹层。

## 1. 样式为什么崩（已确认根因）

0.2.42 的打开页是 `http://127.0.0.1:PORT/commander/tasks/.../open/gallery.html?sig=…`。`gallery.html` 内是相对路径：

```html
<link rel="stylesheet" href="styles.css">
<link rel="stylesheet" href="gallery.css">
<img src="shots/B-v3-default.png">
<script src="app.js"></script>
```

浏览器把这些相对资源解析成 `…/open/styles.css`、`…/open/gallery.css` 等——**不再带入口 URL 上的 `?sig=`**。而 0.2.42 的 open 路由要求所有请求都带签名：

```ts
const signature = query.get('sig') ?? ''
const asset = await deps.materialAssets.open(taskId, materialId, signature, relativePath)
```

签名空 → `open` 返回 undefined → CSS/JS/图片全部 404；只有 HTML 内联的 `<symbol>`/文字还在，所以截图是「黑色圆点 + 裸文字、布局崩坏」。这不是 CSP sandbox 导致，sandbox 下 CSS/JS/图片本身可加载；而且 `file://` 打开同一组文件时样式/脚本/图片全部正常。实测复现：

```json
{
  "url": "http://127.0.0.1:54701/commander/tasks/t/materials/m/open/gallery.html?sig=…",
  "entry": true,
  "cssWithSig": true,
  "cssWithoutSig": false
}
```

## 2. 新打开通道与依据

先查宿主能力：

- Electron 主窗口的 `setWindowOpenHandler` 只对 `http:`/`https:` 调 `shell.openExternal`，不处理 `file:`；没有暴露 `shell.openPath` 给 renderer。
- 原生壳 `open_external` 只允许 `http://127.0.0.1:` / `http://localhost:`，也不接受 `file:`。
- 因此没有可用的官方「打开本地文件」renderer API。

按用户允许的方案，在 **dsh-commander 自己的 Host** 新增受控能力：

```text
POST /commander/tasks/:taskId/materials/:materialId/open-file
body: { "token": "<HMAC>" }
```

Host 校验 token 与材料后，用 `node:child_process.execFile` **参数数组**调用平台命令：

| 平台 | 命令 | 参数 |
|---|---|---|
| macOS | `open` | `[file]` |
| Windows | `explorer.exe` | `[file]` |
| Linux | `xdg-open` | `[file]` |

- 不拼 shell 字符串、不用 `shell: true`；文件路径是单独 argv。
- `open /abs/path/gallery.html` 会让浏览器以 `file:///abs/path/gallery.html` 打开，相对 CSS/JS/图片全部按文件系统解析，不再经过 Host 路由/CSP sandbox。
- 不用 `window.open`，因此不依赖 popup/协议转发；成功也不显示任何结果窗口。

## 3. 安全边界

- **只接受该任务已记录的材料**：按 taskId/materialId 查 store，客户端不能传任意路径。
- **token 绑定用途/任务/材料**：HMAC(`file-open + taskId + materialId`)，与 preview/image 签名不可互换。
- **realpath 必须仍是记录路径本身**：`statLocalFile(path).realPath !== material.path` 直接拒绝，防 `../`、符号链接替换/逃逸；只接受普通文件。
- **只允许 HTML/HTML**：`isHtmlPath`（`.html/.htm`）才返回 token。
- **大小上限** 50 MiB；缺失/过大不返回 token。
- **不把 file:// 放进 URL**：详情只给相对 POST 路径 + token；body 里没有路径。token 无法用于打开其他文件。
- 命令错误返回 `open_failed`（HTTP 502），Client 显示轻量失败提示；不静默成功。

## 4. 交互

- 点击 `.html/.htm` 卡片：Client 直接 POST `openFileUrl` + token；**不打开结果弹层**，成功什么都不显示。
- 失败：只在材料区下方显示一行轻量提示「无法在浏览器中打开：请下载文件，或复制路径后在浏览器中手动打开。」（6 秒自动消失，`role=status`）。
- 其他类型：md 内联、文本/代码内联、图片灯箱、SVG 放大、缺失兜底、下载均不变。

## 5. 测试

| 项 | 结果 |
|---|---|
| typecheck（host + client） | **PASS** |
| 全量单测/集成/客户端测试 | **810 / 810 PASS** |
| build（host + client + window） | **PASS** |
| 全量 client harness（16 脚本） | **PASS** |
| `interact.mjs` | **255 / 255** |
| 三产物 SHA | client `96b52c51e6b01a120c96516dd609b2e29e93f279091dc40ca727fd5999ae4820`；window `484ea06b7f0a1621a816b59d621dfa2dc52244b1ea14c50f193cda4c0117d828`；native shell `ae37eb796e27bc6314118d27940bea8e5ede9c67f756085554b6ac7a0e056d46`（未改 native） |

新增/加强：

1. Host 单测：`fileOpenPath`/`fileOpenToken` 仅 HTML；token 打开时传真实路径；坏 token、preview sig、跨任务、PDF 材料全部拒绝；记录后替换成符号链接也拒绝；opener 抛错返回 `open_failed`。
2. 平台命令映射单测：macOS/Windows/Linux 的 command+argv；`execFile` 参数数组、无 shell；Windows explorer 数字退出码 1 视为成功；spawn 失败仍报错。
3. 真实 HTTP 集成：详情只给 `/open-file` + token，不含 `file://`/`openUrl`；坏 token 与文件删除后的有效 token 都 404（不触发系统打开）。
4. Harness：HTML 点击 POST `/open-file`、无结果弹层、无确认文案；失败时只出现一行轻量提示。

## 6. 五类行为现状

| 类型 | 现状 |
|---|---|
| HTML / HTM | **系统默认程序打开本地 `file://` 路径**；成功无弹层，失败一行提示 |
| Markdown | 任务详情内联渲染 |
| 纯文本 / 代码 | 内联 `<pre>`，可滚动/复制 |
| 图片 / SVG | 图片灯箱 / data URL 放大 |
| 缺失文件 | 明确兜底，不发起请求 |
| 二进制 / 办公 | 明确提示 + 下载 + 复制路径 |

## 7. 发布与 Desktop 安装

| 项 | 值 |
|---|---|
| 功能提交 | `6ac4a33`（`feat(materials): HTML 改用 file:// 系统打开，移除结果弹层`） |
| 版本提交 / 代码 head | `44a15db`（`chore: release v0.2.43`） |
| Tag | annotated `v0.2.43`（tag object `eb7a9b262c23cf6fd7760b24826128868ea24800`，指向 `44a15db`） |
| Release | https://github.com/xx529/dsh-commander/releases/tag/v0.2.43 |

资产：

| 资产 | 大小 | SHA-256 |
|---|---|---|
| `dsh-commander-0.2.43-release.tgz` | 2,861,209 | `dc367f4889ee29582db1559093ed60b0c82a0354a1d6bb6bb4b7d7fb847c6790` |
| `dsh-commander-shell-darwin-arm64` | 5,783,248 | `ae37eb796e27bc6314118d27940bea8e5ede9c67f756085554b6ac7a0e056d46` |
| `dsh-commander-shell-darwin-arm64.sha256` | 99 | 内容同上 |

Tarball 内校验（与仓库构建逐项一致）：

- `package.json` version=`0.2.43`，**无 `scripts.prepare`**；86 files，无 `lib/client.cjs`；
- `lib/client.js` = `96b52c51…e4820`；
- `lib/window.js` = `484ea06b…7d828`；
- `lib/host/api/material-assets.js` 含 `openCommandForPlatform` / `fileOpenPath` / `open-file`；
- native shell = `ae37eb79…56d46`（native 源码未改，沿用既有产物）。

`git ls-remote`：`refs/tags/v0.2.43^{}` 与 `refs/heads/master` 均为 `44a15db`；快进推送，未 force push。

Desktop profile 安装：

- 旧包备份：`/tmp/dsh-commander-before-0.2.43-20261205-0152/dsh-commander`（0.2.42）。
- `plugin_manager remove_bundle` + `install_bundle` Release tarball；安装 0.2.43，返回 **`restart-required`（`unmanaged-plugin`）**。
- 安装副本核对：三个产物 SHA 与仓库、tarball 一致；Host 已含 file-open 实现。
- **未自动重启 DSH、未排定时任务、未杀进程**；Host 改动需用户手动重启，Client 需硬刷新。

## 8. 用户重启后的验证步骤

1. **必须先手动重启 DSH**（Host 新增 `open-file` 路由与 token；只刷新页面不会生效）。
2. 硬刷新 Web 页面。
3. 打开含 HTML 材料的任务详情，点 `gallery.html` / `index.html`：
   - 系统默认程序（通常是浏览器）打开 `file:///…/gallery.html`；
   - 样式、图片、JS 与直接双击打开一致；
   - **任务详情不再出现任何「已在浏览器中打开」结果窗口**。
4. 若打开失败：材料区下方只出现一行黄色提示「无法在浏览器中打开…」，6 秒后自动消失；下载/复制路径仍可用。
5. 回归：Markdown/纯文本/图片/SVG/缺失文件行为不变；下载仍可用。

补充 `file://` 验证（Chrome headless，同一份 `gallery.html` + `styles.css` + `app.js` + `dot.png`）：

```text
data-color="rgb(1, 2, 3)"   # 外部 CSS 生效
data-js="ran"               # 外部 JS 执行
data-img="ok"               # 相对图片加载
```
