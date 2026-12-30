## v0.5.50 — 任务评论通知标题修复（最终版本）

- 修复任务评论上下文卡片仍显示 DSH 默认「收到执行请求」：Client 预览标题桥原先只接纳 `commander-*` source.kind，漏掉 `task-comment`；现显式接纳 `task-comment`，按 Host 固化的 `source.previewTitle` 显示「任务评论 · <任务标题>」。
- 同时包含 v0.5.49 的参数收口：`commander_comment_reply({ reply_to_commentId, text, requestId })`，无 taskId；requestId 仍为持久幂等键。
- review 看板卡/详情 footer 不再有独立「继续派发」按钮，统一用评论；旧 `/continue` 后端与 `[task-continue]` 保留兼容。
- 评论可承载续派/执行任务意图，指挥官推理后走既有 dispatch（仍需人工确认）；评论/回复本身不自动改状态。
- v0.5.49 已发布但未安装 desktop；v0.5.50 为最终发布并安装版本。安装后需手动完全退出并重开 DSH 生效（安装返回 restart-required；本流程不自动重启）。
