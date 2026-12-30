# 任务卡通用评论与评论回复工具（v0.5.48）

> v0.5.49 更新：`commander_comment_reply` 参数已收口为 `{ reply_to_commentId, text, requestId }`（去掉 taskId，commentId 改名 reply_to_commentId）；review 的独立「继续派发」UI 已移除。本文保留 v0.5.48 当时实现与验证记录；新边界见 v0.5.49 验证/发布报告。

## 范围与实现

- `TaskRecord.comments` 独立保存评论/回复，不进入有界 `timeline`；`mergeTaskTimeline` 将评论投影为 `comment` / `comment_reply`，保留刷新与重开后的内容。
- `POST /commander/tasks/:id/comments`：人专用评论；`requestId` 持久幂等，注入失败保留评论并返回 `notified:false`，同 requestId 可重投。
- 注入复用 `deliverContextMessage`（绑定指挥官的 `agent.followup` + 非 user source + `<system-reminder>`）。source kind / 预览标题 / 正文标记均为 `task-comment`；正文放在隔离引用区，不当 `[dispatch-confirm]` 或 `[task-continue]` 协议解析。
- 新工具 `commander_comment_reply({ taskId, commentId, text, requestId })`（v0.5.49 起改为 `{ reply_to_commentId, text, requestId }`）：仅当前指挥官会话可调用；`commentId` 必须属于 `taskId` 且是顶层用户评论；只写回复与时间线投影，不改状态/轮次/pendingInstruction；持久幂等。
- 客户端：五列任务卡均有「评论」操作与 composer；详情弹窗底部有通用评论入口；cancelled/archived 归档卡有内联评论入口；时间线新增评论/回复类型及中英文案。旧 review「继续派发」与 `/continue` 保留兼容。
- 边界：评论链路本身不自动派发/取消/recover/steer；未新增 comment-turn 硬门禁，被唤醒模型自行调用其他工具仍受既有规则约束（dispatch 仍需人工确认）。该未覆盖项已在契约文档写明。

契约：`docs/architecture/task-comment-contract-patch.md`。

## 验证结果

- `pnpm --filter dsh-commander typecheck`：PASS。
- `pnpm --filter dsh-commander test`：**1454/1454 PASS**（新增 `task-comments.test.ts`、`comment-reply-tool.test.ts`、`integration/task-comments.test.ts`）。
- `pnpm --filter dsh-commander build`：PASS（host / client / window）。
- `node tools/dev/verify-bundle.mjs packages/dsh-commander/lib/client.js dsh-commander`：PASS（client 1,352,772 bytes）。
- `pnpm --filter dsh-commander build:native`：PASS（仅有既有 Rust 未使用项 warning）。
- 全量客户端 harness：**35 脚本 PASS**（2408 checks；需 `DSH_COMMANDER_HARNESS_MODULES` 指向含 react/react-dom/jsdom 的目录）。

## 产物 SHA-256

- `lib/window.js`：`106c0f6b206e1087aa080bf0bd68e873bf17320cfbd5a1450e37ff758a6f736c`
- `lib/client.js`：`7c1f282618dd7dadf46a748d08054ae0747cc75c689c4f33a62fd33c0a44449f`
- `native/dist/darwin-arm64/dsh-commander-shell`：`ad975b38d4ba39f156f47b21fd44b4b49bac4f5ee725651fecb02b0653fb7e05`

## 未覆盖 / 后续

- 未实现 comment-turn Host 硬门禁；评论注入后的模型自主工具调用仍是软约束。若需绝对“只推理、不动作”，需另做 turn/tool hook 验证与门禁实现。
- 未在 live DSH 做人工点击走查；本轮用单测/集成/客户端 harness 与构建校验。
