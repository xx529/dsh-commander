# 壳内消息图片渲染修复

> 任务：`task_mx4h4h46fcdce3` · 日期：2026-12-02 · 工作区：`dsh-commander`
> 范围：只修壳内 panel 窗口的消息图片渲染（本地路径 / 相对路径 / 附件 / http(s) / 坏图 / 灯箱），不改壳卡与跨窗口通道。

## 1. 现状定位（修复前）

壳内 panel 窗口（原生壳 WKWebView，加载 Host 内联的 `lib/window.js`）与 DSH 主窗口是两套渲染：

- 主窗口：`MarkdownText`（`@deepseek-ai/dsh-client-ui-primitives`，app.asar 内实现为 `Bp/fK`）→ 图片节点 `aK/lK`：
  - http(s) 直接用；本地路径经 `fileImages.resolve(path)` 换 Gateway URL；
  - `<img loading=lazy decoding=async referrerPolicy=no-referrer>`；
  - 失败退化成 `span.imageAlt`；
  - 点击打开灯箱 `Jb`（遮罩/关闭/Escape）。
- 壳内：`WindowMarkdown`（`src/client/window-markdown.tsx`）只实现标题/列表/表格/代码/链接，**没有 image 分支**；`![alt](path)` 被当成 `!` + 本地链接，只显示 alt 文本。
- 会话窗：`GET /commander/session-transcript` 只拼接 `content` 里的 `type:'text'` 块，**直接丢弃 `type:'image'` 附件块**。
- 本地路径在 WKWebView 里也不能直接 `file://` 加载；必须由 Host 读字节。

## 2. 改动

### Host

| 文件 | 改动 |
|---|---|
| `packages/dsh-commander/src/host/api/session-images.ts`（新增） | 会话图片资产：本地路径按会话 cwd 解析；`file://`/相对/绝对路径统一处理；只接受 png/jpg/webp/gif 且 ≤8MiB；绝对路径必须在 cwd 内或确实出现在该会话消息文本里；输出 HMAC 签名 URL；`session-image` 校验签名后读字节；附件只认该会话事件里出现过的 `ImageAttachmentRef`，经 DSH `ctx.attachments.readImage` 校验读取。 |
| `packages/dsh-commander/src/host/api/server.ts` | 新增 `POST /commander/image-url`、`GET /commander/session-image`、`GET /commander/session-attachment`；图片响应带 `nosniff` / `CSP sandbox` / 短缓存。 |
| `packages/dsh-commander/src/host/api/routes/handlers.ts` | `session-transcript` 增加 `images[]`（attachmentId/mediaType/bytes/width/height/name/url）；纯图片消息（text 为空）不再被丢弃；文本行为不变。 |
| `packages/dsh-commander/src/host/index.ts` | 组合根创建 `sessionImages` 并注入 API。 |

### Client（壳窗口页）

| 文件 | 改动 |
|---|---|
| `packages/dsh-commander/src/client/window-image.tsx`（新增） | `WindowImage`：http(s)/data:image/blob 直接加载；其余非 URL 一律当作本地/相对路径，`POST /commander/image-url` 换签名 URL（带缓存 + 并发去重）；loading 占位；失败占位（alt + 「图片加载失败」）；`<img>` 与主窗口同款 `loading=lazy decoding=async referrerPolicy=no-referrer`；点击打开灯箱。`WindowImageLightbox`：遮罩/关闭按钮/Escape 关闭，`createPortal` 到 body。`WindowImageGallery`：会话附件缩略图。 |
| `packages/dsh-commander/src/client/window-markdown.tsx` | 新增 markdown 图片 `![alt](src)`、指向本地图片的普通链接、反引号本地图片路径、裸绝对/相对路径；均走 `WindowImage`；`WindowMarkdown` 新增 `sessionId` 用于相对路径解析。 |
| `packages/dsh-commander/src/client/WindowApp.tsx` | 对话卡片与会话窗传入 `sessionId`；会话窗渲染 `images[]` 附件画廊；纯图片消息不渲染空文本。 |
| `packages/dsh-commander/src/client/window-styles.ts` | 图片自适应宽度/限高 240px、附件缩略图 168×96、加载/失败占位、灯箱样式。 |

对齐方式：壳页没有 DSH 浏览器模块表，无法直接 import `MarkdownText`；实现按主窗口 `aK/lK/Jb` 的同一行为口径补齐（直接 URL、路径解析、失败退化为 alt、点击灯箱、lazy/async/no-referrer），没有另造一套宿主侧文件服务。

## 3. 验证

```text
pnpm --filter dsh-commander typecheck      PASS
pnpm --filter dsh-commander test           PASS（571/571）
pnpm --filter dsh-commander build          PASS（window 666.19 kB）
harness run-harness.mjs                    PASS（新增 message-images 15/15）
```

新增测试：

- `tests/unit/session-images.test.ts`（5）：相对路径、cwd 外绝对路径拒绝/消息白名单放行、签名篡改、附件归属、无 cwd。
- `tests/integration/session-images.test.ts`（1）：transcript 附件元数据 + 签名 URL；`image-url` 签名；`session-image`/`session-attachment` 字节与响应头；坏路径 404。
- `tests/client/harness/message-images.mjs`（15）：http 图直出、相对路径换签名 URL、坏图占位、图片后文字保留、点击灯箱/Escape、会话附件画廊、附件 URL、纯图片消息、会话坏图。

修复前后截图（同一套假 Host、同一份消息；旧 bundle 取 live 安装的 0.2.7 `window.js`，新 bundle 为本轮构建）：

| 截图 | 说明 | sha256 |
|---|---|---|
| `before-chat.png` | 修复前：`!远程`/`!本地` 只剩文本，无图 | `22bfbc01aaebb651c1aa44d4adc5238a0c6443baf8b0719ef6b8e6c5302210da` |
| `after-chat.png` | 修复后：REMOTE HTTP / LOCAL ABS / LOCAL REL 三张图渲染 | `3aa6963da5b3d0d68e9ec526bb558a208e097ff437b973eb6e928b8e23c91b7e` |
| `after-chat-bottom.png` | 滚动到底：坏图占位 + 「图片之后的文字必须仍然可见」 | `5f477410f101ce5442e50f12b10848835918f1309b17f9198b86926d5d2f8983` |
| `after-session.png` | 会话窗：用户附件缩略图 + assistant markdown 图 + 坏图 | `40322ec9f5b161e58a4a9fbd28e26c927957bd09dd4bf67ccede2d109d5f4b82` |
| `after-lightbox.png` | 点击图片打开灯箱 | `64f5a5ff8608d26f240d95a4aa9e2155af2dac78a7c4f7435dbe052f07e7e385` |

复现入口：`tools/dev/shell-image-demo.mjs`（假 Host + 真实 `lib/window.js`；`OLD_BUNDLE`/`NEW_BUNDLE` 指向前后 bundle）。

## 4. 安全与边界

- 不接收客户端任意路径直读：`POST /commander/image-url` 先做 cwd/消息白名单校验，再发 HMAC 签名 URL；`GET /commander/session-image` 只认签名。
- 绝对路径在会话 cwd 外时，必须在该会话消息文本里出现过；避免 `/etc/...` 被本机其他进程借接口读取。
- 只读图片格式（png/jpg/webp/gif）、≤8MiB；附件读取前先确认该 `attachmentId` 属于该会话事件。
- 坏图/404/超大图只影响该图片占位，不抛异常、不阻塞同消息其它 markdown。

## 5. 剩余风险 / 未覆盖

- 远程 http(s) 图是否被 WKWebView 的 ATS/混合内容策略拦截，取决于壳运行环境；本轮只确保生成正确 `<img src>`，未在真实壳进程里逐一验证所有远端站点。
- 未支持 reference-style 图片（`![alt][id]`）、HTML `<img>`、SVG 本地图；与主窗口默认行为一致的部分优先。
- 本地路径含空格只支持 markdown `<...>` 写法；裸路径按空白切分。
- 失败结果在客户端进程内缓存，文件后来生成需重开窗口/刷新；未做自动重试。
- 会话窗附件图使用固定 168×96 缩略图（contain），高长图会留黑边。

## 6. 发布与重装（v0.2.8）

- 修复提交：`59b234b`；发布提交：`4033064`（`chore: release v0.2.8`）。
- tag：`v0.2.8` → `403306446e889a6ee9b82dad7c8db8e787bdffcb`。
- GitHub Release：`https://github.com/xx529/dsh-commander/releases/tag/v0.2.8`
  - `dsh-commander-0.2.8-release.tgz`（2669993 B，SHA `0eb7f9fabe014781af099fda7b36a7d3b027dcce0586d9ff935dadba5835c3ee`；已从 package.json 移除 `scripts.prepare`）
  - `dsh-commander-shell-darwin-arm64`（SHA `35d1ef9f1d18a89f7109a73c3fa0b9621d5b32d0e62cc8c3bcb0c2e8d0cf6f88`，与 v0.2.7 相同，本轮未改 Rust）
  - `.sha256`
- 安装：`plugin_manager remove_bundle dsh-commander` → `install_bundle <Release tarball>`；安装版本 `0.2.8`，结果 `restart-required`（unmanaged-plugin）。
- 安装副本与仓库构建逐项一致：
  - `lib/window.js`：`4c3dc85453f66d737e3bb362545ae2909c4d97939451cf5b84f1f39aa6c47f98`
  - `lib/client.js`：`4535927f60435a30c1843a44b6d297c26d833a13989eb3522b0e1e3ef5b9cf45`（本轮未改 DSH 页内半）
  - native shell：`35d1ef9f1d18a89f7109a73c3fa0b9621d5b32d0e62cc8c3bcb0c2e8d0cf6f88`
- 旧安装备份：`/tmp/dsh-commander-before-release-20261202-004605/dsh-commander`（0.2.7）。
- 重启：`launchctl submit -l com.dsh.commander.messageimages.restart.20261202`，90s 后执行（脚本从 `/tmp/dshc-restart-messageimages.sh` 运行，避开 launchd 对 Documents 的 TCC 限制）；日志/健康快照在 `/tmp/dshc-restart-messageimages/`（`restart-smoke.log`、`health-after-restart.json`、`after-port.txt`）。重启会短暂关闭当前 DSH 窗口。
