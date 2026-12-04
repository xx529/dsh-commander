# 任务材料点击直接预览（2026-12-05）

> 版本：**0.2.40**（patch；任务详情「依据与材料」的文件卡从「只给路径」改为按类型直接预览）。
> 用户反馈（截图）：「任务明细中，这些文件我需要点击就可以预览，根据不同文件类型来预览，而不是给我一个链接还要我自己打开」。

## 1. 问题与结论

现状：任务详情轮次区的材料卡点击 `.md/.html/.pdf` 等本地文件时，只打开 `MaterialFileSheet`，内容只有「路径 + 复制路径 + 关闭」；用户仍要自己去系统里打开。

结论：材料记录里已有 Host 校验过的绝对 `path`，缺的是「Host 只读预览接口 + Client 按扩展名渲染」。本轮补上两半：

- Host：`GET /commander/tasks/:id/materials/:id/preview?sig=…` 返回截断后的文本 JSON；`&download=1` 返回附件字节。
- Client：文件卡点击打开 `MaterialPreviewDialog`，按类型渲染 Markdown / HTML iframe / SVG 图片 / 文本代码；二进制与超大文件显示明确兜底 + 路径/下载/复制。

## 2. 支持类型与渲染方式

| 类型 | 扩展名（示例） | 预览方式 |
|---|---|---|
| Markdown | `.md` `.markdown` `.mdx` | Web 壳 `MarkdownText`（与聊天区同一渲染器；`omitHtml` 禁止原始 HTML） |
| HTML | `.html` `.htm` | `iframe sandbox="" srcDoc=…`：脚本/弹窗/表单全部禁用，可滚动；相对资源不加载 |
| 图片（光栅） | `.png` `.jpg` `.jpeg` `.webp` `.gif` | 沿用既有图片灯箱（签名 `imageUrl`，可上一张/下一张） |
| 图片（SVG） | `.svg` | Host 读文本 → 客户端转 `data:image/svg+xml` 放进 `<img>`；点击放大，`<img>` 上下文不执行脚本 |
| 文本/代码 | `.txt` `.json` `.ts` `.tsx` `.js` `.css` `.yaml` `.yml` `.toml` `.xml` `.csv` `.sh` `.py` `.go` `.rs` … | 等宽 `<pre>` 可滚动；「复制内容」与「复制路径」 |
| 无扩展名常见文本 | `README` `Dockerfile` `Makefile` `.env` `.gitignore` 等 | 同文本 |
| 二进制/办公/压缩 | `.pdf` `.zip` `.xlsx` `.docx` … | 明确提示无法预览（带类型），提供下载 + 复制路径 |
| 缺失/过大 | `state=missing/too_large` | 明确提示；过大不读内容，不提供下载 |

## 3. Host 读取与安全策略

- **签名 URL**：`/commander/tasks/:taskId/materials/:materialId/preview?sig=<HMAC>`；签名覆盖 `purpose + taskId + materialId`，图片与文档用途分离，不能跨用途/跨任务复用；Client 不能传任意路径。
- **服务对象**：只服务该任务 `reportMaterials` 与 `acceptanceHistory[].materials` 中 `kind=file` 且 `path` 存在的材料；`kind=image` 仍走原图片路由。
- **只读 + 重新校验**：每次请求 `realpath + stat`，只读普通文件；文件被移动/删除返回 404，Client 显示读取失败兜底。
- **大小限制**：
  - 文本预览最多读 **256 KiB**（`REPORT_PREVIEW_TEXT_MAX_BYTES`），只读上限 +1 字节判断截断；UI 提示「内容较大，仅显示开头部分」，可下载完整文件。
  - 下载最多 **50 MiB**（`REPORT_PREVIEW_DOWNLOAD_MAX_BYTES`，与材料记录上限一致）；超过返回 413 并提示复制路径。
  - 超过 50 MiB 的材料在报告阶段即标 `too_large`，预览不读取内容。
- **二进制判定**：扩展名/MIME 白名单之外一律不预览；白名单内但内容前 8 KiB 含 NUL 的也按二进制兜底，避免乱码。
- **响应头**：下载附件带 `X-Content-Type-Options: nosniff`、`Content-Security-Policy: sandbox; default-src 'none'`、`Content-Disposition: attachment`；预览 JSON 为 `no-store`。
- **HTML/SVG 隔离**：HTML 用空 `sandbox` 的 `srcDoc`（无 scripts/forms/popups/same-origin）；SVG 只进 `<img>` data URL，不挂进文档 DOM。
- **兼容原生壳**：窗口页 IIFE 没有 Web 壳 `MarkdownText` seed，`tsdown.window.config.ts` 用 alias 把 `@deepseek-ai/dsh-client-ui-primitives` 换成零依赖的 `WindowMarkdown`；主 Web bundle 仍走 seed，样式与聊天区一致。

## 4. 改动清单

| 层 | 文件 | 内容 |
|---|---|---|
| Host | `src/host/materials.ts` | 文本扩展名/MIME 白名单、`previewKindOfPath`、MIME 表补齐 |
| Host | `src/host/api/material-assets.ts` | `previewUrl / preview / download`，签名分用途，截断与二进制兜底 |
| Host | `src/host/api/server.ts` | 预览/下载路由（download=1） |
| Host | `src/host/api/routes/handlers.ts` | 详情材料投影补 `previewUrl` |
| Host | `src/host/config.ts` | 256 KiB 文本上限、50 MiB 下载上限 |
| Client | `src/client/material-preview.ts`（新） | 按扩展名/MIME 选渲染器、兜底判断、下载 URL、SVG data URL |
| Client | `src/client/Materials.tsx` | `MaterialPreviewDialog`：加载/渲染/兜底/截断提示/复制/下载/关闭/放大 |
| Client | `src/client/styles.ts` | `.dshc-d-pv-*` 深色预览弹层、Markdown 排版、HTML iframe、移动端 |
| Client | `src/client/locales.ts` | 中英预览文案（10 个新 key，旧 hint 改写） |
| Client | `tsdown.window.config.ts` + `window-primitives.tsx`（新） | 原生壳 Markdown 适配，避免 IIFE 引用不存在的 seed |
| 测试 | `tests/unit/materials.test.ts`、`tests/integration/m1-routes.test.ts`、`tests/client/material-preview.test.ts`、harness `interact.mjs` | 分支/截断/二进制/签名/路由/渲染器/harness |

## 5. 验证结果

| 项 | 结果 |
|---|---|
| `tsc -p tsconfig.host.json --noEmit` + `tsconfig.client.json` | **PASS** |
| 全量单测/集成/客户端测试 | **805 / 805 PASS** |
| `build`（host + client + window） | **PASS** |
| 全量 client harness（16 脚本） | **PASS**；`interact.mjs` **247/247**（含 PDF 兜底弹层、Markdown 实际渲染、弹层关闭） |
| 新增用例 | 渲染器映射（md/html/图片/文本/不支持）、缺失/过大/无 URL 兜底、下载 URL、SVG data URL；Host 文本/截断/二进制/下载/坏签名；预览路由 JSON + 附件 |
| 三产物 SHA | `client.js 34dec9062437cf8c6b0df90fa1ea0c52f1c8dbe38c7c3056fea26076b515f643`；`window.js ba64bc122f55caa3e914a9837e588c48c7dff4ccc4a5619cc50a5a6ca2ecc0aa`；native shell `ae37eb796e27bc6314118d27940bea8e5ede9c67f756085554b6ac7a0e056d46`（native 源码本轮未改，沿用 v0.2.39 发布产物） |

## 6. 验证步骤（手动）

1. 重装 0.2.40 后**手动重启** DSH（Host 改动，快照安装只重启不生效）；Web 端硬刷新。
2. 打开任一含本地材料（README.md / index.html / 截图 / PDF）的任务详情 →「依据与材料」。
3. 点 Markdown 卡：弹层内应渲染标题/列表/代码块/链接；点 HTML 卡：iframe 显示页面且脚本不执行；点 SVG 卡：显示图片，点击放大；点文本卡：等宽内容可滚动并可复制。
4. 点 PDF/ZIP 卡：显示「PDF 文件无法直接预览」+ 路径 + 复制 + 下载；点下载应保存文件。
5. 用 >256 KiB 的文本验证截断提示；把材料文件删掉后重开预览应显示读取失败兜底。
6. 关闭：右上角 ×、底部「关闭」、Esc、点遮罩均可返回任务详情。


## 7. 发布与 Desktop 安装

| 项 | 值 |
|---|---|
| 功能提交 | `989be9b`（`feat(materials): 任务材料点击按类型直接预览（md/html/图片/文本）`） |
| 版本提交 / 代码 head | `a2147af`（`chore: release v0.2.40`） |
| Tag | annotated `v0.2.40`（tag object `2dec997890a7b33c0cd39f1d0e11e6bf3e3f0adc`，指向 `a2147af`） |
| Release | https://github.com/xx529/dsh-commander/releases/tag/v0.2.40 |

资产：

| 资产 | 大小 | SHA-256 |
|---|---|---|
| `dsh-commander-0.2.40-release.tgz` | 2,858,734 | `a547c24fde2bd8b68e31914fce92f806cd05af69e2b6a8f44df7304a3eec0822` |
| `dsh-commander-shell-darwin-arm64` | 5,783,248 | `ae37eb796e27bc6314118d27940bea8e5ede9c67f756085554b6ac7a0e056d46` |
| `dsh-commander-shell-darwin-arm64.sha256` | 99 | 内容同上 |

Tarball 内校验（与仓库构建逐项一致）：

- `package.json` version=`0.2.40`，**无 `scripts.prepare`**；86 files，无 `lib/client.cjs`；
- `lib/client.js` = `34dec906…5f643`；
- `lib/window.js` = `ba64bc12…c0aa`；
- `lib/host/api/material-assets.js` 含 `previewUrl/readTextHead`；
- native shell = `ae37eb79…56d46`（native 源码未改，沿用 v0.2.39 产物，未使用本地临时重建的 1c5c6e67）。

`git ls-remote`：`refs/tags/v0.2.40^{}` 与 `refs/heads/master` 均为 `a2147af`；快进推送，未 force push。

Desktop profile 安装：

- 旧包备份：`/tmp/dsh-commander-before-0.2.40-20261205-0017/dsh-commander`（0.2.39）。
- `plugin_manager remove_bundle` + `install_bundle` Release tarball；安装 0.2.40，返回 **`restart-required`（`unmanaged-plugin`）**。
- 安装副本核对：`client.js` / `window.js` / native shell 三个 SHA 与仓库、tarball 逐项一致。
- **未自动重启 DSH、未排定时任务、未杀进程**；Host 改动需用户手动重启，Client 需硬刷新。
