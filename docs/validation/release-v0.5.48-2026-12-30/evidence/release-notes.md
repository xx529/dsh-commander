## v0.5.48 — 任务卡通用评论与评论回复工具

- 五列任务卡、详情弹窗、cancelled/archived 归档卡均可评论；评论独立保存在 `TaskRecord.comments`，不随有界 timeline 折叠。
- 评论经 `[task-comment]` context 注入当前指挥官（source kind / 预览标题 / 文本标记统一 `task-comment`）；评论/回复进入详情时间线投影，SSE 刷新可见。
- 新增第 11 个工具 `commander_comment_reply({taskId,commentId,text,requestId})`：仅当前指挥官可调用，只能回复本任务顶层用户评论，持久幂等，不改任务状态/轮次/pendingInstruction。
- 旧 `/continue` 与 review「继续派发」保留兼容。
- 边界：评论链路本身不自动派发/取消/recover/steer；未新增 comment-turn 硬门禁，模型自行调用其他工具仍受既有规则约束，dispatch 仍需人工确认。
- 安装后需要手动完全退出并重开 DSH 生效（安装返回 restart-required；本流程不自动重启）。
