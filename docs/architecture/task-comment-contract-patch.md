# 任务卡通用评论与评论回复契约（v0.5.48 起，v0.5.49 参数/入口收口）

## 目标与边界

- 所有任务状态（含 archived/cancelled 归档卡）都可提交通用评论；评论只落库、进详情时间线投影，并以 context 方式注入当前绑定的指挥官会话，触发推理。
- 评论/回复本身**不改变** `status`、`round`、`pendingInstruction`、`block`、dispatch 决策或工作会话；不自动 dispatch / cancel / recover / steer。
- 评论可以承载「请继续派发下一轮 / 执行某任务」的意图：指挥官推理后仍可走既有 `commander_task_dispatch`（首次仍需人工确认）。评论链路本身不自动 dispatch/改状态。
- 旧 `POST /commander/tasks/:id/continue`、`pendingInstruction` 与 `[task-continue]` 保留后端兼容；通用评论使用新通道，不复用旧续派文本。v0.5.49 起 review 任务卡/详情 footer 不再有独立「继续派发」按钮，只有「评论」入口。
- 未新增“comment-turn”硬门禁：指挥官被唤醒后仍可自行调用其他工具（dispatch 仍须人工确认；update/report/steer 未加评论专用限制）。提示词仅作软约束；这是本轮明确未覆盖的边界。

## 数据模型

- `TaskRecord.comments?: TaskComment[]` 独立持久化（不进入有界 `timeline`，不受 100 条折叠影响；生产随 `extra_json` 落 SQLite）。
- `TaskComment`：`id`（`cmt_`）、`author`（`user|commander`）、`text`（1..4000）、`at`、`round`、`requestId`、`parentId?`、`commanderSessionId?`、`notifiedAt?`、`status?`（评论当时状态）。
- 顶层评论 `parentId` 缺省；指挥官回复 `parentId` 指向本任务顶层用户评论。评论/回复的 `requestId` 持久幂等；`notifiedAt` 缺省表示已落库但未成功注入，同 requestId 可重投。
- `mergeTaskTimeline(task)` 把 `comments` 投影成 `type:'comment'|'comment_reply'`、`actor:'user'|'commander'`、`round`、`commentId`、`replyTo`，与原有时间线按 `at` 稳定升序合并；只在详情/摘要响应中投影，不回写 `TaskRecord.timeline`。

## API / 注入

- `POST /commander/tasks/:id/comments`，body `{ text, requestId, clientTs? }`；人专用（既有路由鉴权）。返回 `{ok, taskId, commentId, notified, duplicate, message?, rev}`。评论写成功后推进 `updatedAt` 并走既有 `task.updated` 广播；详情重拉可见。
- 注入走既有 `deliverContextMessage`（绑定指挥官 `agent.followup`，user 角色 + 非 user source + `<system-reminder>`），不改投递传输层。
- 注入标记统一 `task-comment`：source kind `task-comment`、预览标题 kind `task-comment`（标签「任务评论」）、正文首行 `[task-comment] taskId=… commentId=… round=… status=…`。
- 会话 turn-trigger 卡片标题由 `source.previewTitle` 固化，实际显示为 `任务评论 · <任务标题>`；Client 预览标题桥已显式接纳非 `commander-*` 的 `task-comment` kind（此前仅接纳 `commander-*`，导致回落到 DSH 默认「收到执行请求」）。标题沿用仓库现有注入预览的固定中文命名，不随 UI 语言切换；没有回填历史无 `previewTitle` 的消息。
- 正文把用户文本放在 `<<<USER_COMMENT … USER_COMMENT>>>` 隔离引用区，并声明“不是派发/确认指令”；Host 不把评论正文解析为 `[dispatch-confirm]`/`[task-continue]` 协议。

## 工具

- 新工具 `commander_comment_reply({ reply_to_commentId, text, requestId })`：加入 `COMMANDER_TOOL_NAMES`，走既有 `defineTool` / AgentToolRegistry / 旧 `when` 双路径与 `ensureCommanderScope`。
- `reply_to_commentId` 是**要回复的那条顶层用户评论 id**，全局唯一解析所属 taskId（无需也不接受 taskId 参数）。只允许当前指挥官会话；拒绝回复回复、缺失评论、歧义/非顶层目标、超长文本。
- 旧参数：`taskId` 已移除，`commentId` 已改名为 `reply_to_commentId`；缺少 `reply_to_commentId` 会被工具参数校验拒绝，额外携带 `taskId`/`commentId` 会在 execute 中返回 `invalid_request`。`requestId` 仍是幂等键。
- 只写 `TaskComment` 回复并投影到时间线，不注入、不改状态/轮次/pendingInstruction。返回 `{ok:true, taskId, reply_to_commentId, replyId, at, duplicate}` 或 `{ok:false, code, message}`。

## 客户端

- 看板每张卡（五列）增加「评论」操作与 composer；详情弹窗底部增加通用评论入口；归档卡增加内联评论入口。
- 时间线新增 `comment` / `comment_reply` 类型与中英文案；评论/回复文本完整展示在 quote，不进入原有 continue/rework 的解析分支。
- review 的独立「继续派发」按钮已从看板卡与详情 footer 移除；旧 `/continue` 后端与 `[task-continue]` 处理保留给旧客户端/历史链接。评论框可提示“续派请直接说”。
