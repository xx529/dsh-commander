# 任务评论通知标题修复（v0.5.50）

## 根因

- Host 投递 `task-comment` 时已写入 `source.kind='task-comment'` 与 `source.previewTitle='任务评论 · <任务标题>'`（`src/host/tasks/comments.ts`）。
- DSH Chat 对 turn-trigger 卡片标题使用封闭的 `source.kind` switch，未知 kind 回落默认「收到执行请求」；插件侧靠 `src/client/injection-titles.ts` 的预览标题桥按 `data-chat-node-key` 改写 DOM。
- `collectInjectionTitles()` 原先只接纳 `kind.startsWith('commander-')` 的节点。按用户批注统一后的 `task-comment` 不带 `commander-` 前缀，被过滤掉，因此实际卡片仍显示 DSH 默认「收到执行请求」，正文为 `<system-reminder>[task-comment] ...`。
- 结论：不是 Host 没写 previewTitle，也不是 Host/source 不一致；是 Client 标题桥的 kind 白名单漏了 `task-comment`。

## 修复

- `src/client/injection-titles.ts`：`collectInjectionTitles()` 显式接纳 `task-comment`（以及既有 `commander-*`）。实际标题仍来自 Host 固化 `source.previewTitle`，即「任务评论 · <任务标题>」；不改宿主源码/系统配置。
- 保持 `[task-comment]` 正文标记、source kind `task-comment`、预览标题 kind `task-comment` 三者一致。标题沿用仓库现有注入预览的固定中文命名（不随 UI 语言切换）；历史没有 `previewTitle` 的旧消息不回填。
- 未覆盖：无 `previewTitle` 的旧消息仍显示 DSH 默认；真实重启后人工截图未执行，本轮用单测 + 真实 bundle harness 验证。

## 验证

- `injection-titles` 单测：`task-comment` 被 `collectInjectionTitles` 收集；`titleInjectionCards` 把「收到执行请求」改成「任务评论 · 续派联调」。
- 真实 bundle harness `injection-titles.mjs` 新增评论卡：标题为「任务评论 · 联调」，且不为「收到执行请求」。
- typecheck PASS；全量单测/集成/client **1456/1456 PASS**；build/build:native/verify-bundle PASS（client 1,349,459 B）；全量 client harness **35 脚本 / 2392 checks PASS**。
- 本轮同时保留：`commander_comment_reply({ reply_to_commentId, text, requestId })`（无 taskId）、`requestId` 幂等、review 无独立继续派发按钮、旧 `/continue` 后端兼容。

## 产物 SHA-256

- `lib/window.js`：`f454cbeca76e13b0c946e02f454560ae35384ddf9d012a3fd33e9e4638e56f12`
- `lib/client.js`：`d27490c610bcd2a51105e70f30b03c74a603c52c1aa3b4ce3489665a522c9647`
- `native/dist/darwin-arm64/dsh-commander-shell`：`ad975b38d4ba39f156f47b21fd44b4b49bac4f5ee725651fecb02b0653fb7e05`（未改）
- `lib/host/index.js`：`e26494b31da422bdaa5bb2a335253d8c1cc9e2e16cf19ea71291fa3d56af9288`（未改）

## 版本关系

- v0.5.49：参数收口 + review 独立续派 UI 移除；已发布但未安装 desktop。
- v0.5.50：在 v0.5.49 基础上加入本标题修复；最终发布并安装到 desktop。
