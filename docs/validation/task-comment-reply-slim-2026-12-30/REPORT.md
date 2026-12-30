# 评论回复参数收口与 review 续派入口移除（v0.5.49）

> v0.5.49 已发布但未安装 desktop；随后用户补充的「评论卡片仍显示收到执行请求」标题修复合入 v0.5.50（见 `task-comment-title-fix-2026-12-30/REPORT.md`）。v0.5.50 为最终安装版本。

## 改动

- **工具签名**：`commander_comment_reply({ reply_to_commentId, text, requestId })`。删除 `taskId`；`commentId` 按语义改名为 `reply_to_commentId`。`reply_to_commentId` 是「要回复的顶层用户评论 id」，服务遍历 `TaskRecord.comments` 全局唯一定位所属任务；不存在返回 `not_found`，非顶层/非用户评论返回 `invalid_request`，同一 id 命中多个任务返回 `conflict`。
- **权限与幂等**：仍只有当前指挥官会话可调用（`ensureCommanderScope`）；`requestId` 仍是持久幂等键（先全局查已有回复，同一 requestId 重试返回同一结果）；只写回复与时间线投影，不改任务状态/轮次/pendingInstruction，不自动派发。
- **旧参数**：缺少 `reply_to_commentId` 会被 DSH 工具参数校验拒绝（`ToolArgsError: missing required property`）；携带旧 `taskId` 或旧 `commentId` 会在 execute 返回 `invalid_request`。不再兼容旧签名。
- **注入提示**：`[task-comment]` 文案中的调用示例改为 `commander_comment_reply(reply_to_commentId=…, text=…, requestId=…)`。
- **UI 收口**：review 任务卡不再渲染 `data-action="continue"` 独立按钮；详情 footer 不再有「继续派发」按钮/旧 composer；通用「评论」入口保留。旧 `/continue` 后端、`pendingInstruction` 与 `[task-continue]` 处理保留兼容，不删除。
- **语义边界**：评论可承载「请继续派发下一轮 / 执行某任务」的意图，指挥官推理后走既有 `commander_task_dispatch`（仍需人工确认）；评论/回复链路本身仍不自动改状态。
- **未覆盖**：仍无 comment-turn Host 硬门禁；模型被唤醒后自行调用其他工具仍是软约束。未在 live DSH 重启后做人工点击走查。

## 验证

- `pnpm --filter dsh-commander typecheck`：PASS。
- `pnpm --filter dsh-commander test`：**1455/1455 PASS**（新增 review 无独立继续按钮的静态断言；更新工具/服务/harness 测试）。
- `pnpm --filter dsh-commander build`：PASS；`build:native`：PASS；`verify-bundle`：PASS（client 1,349,398 B）。
- 全量客户端 harness：**35 脚本 PASS**（2391 checks）；其中 `interact` 275/275、`board-round-switch` 34/34、`board-drawer-input` 15/15 均覆盖 review 无独立继续派发按钮、评论入口可用。
- 旧 `/continue` 后端回归由既有 `tests/integration/m5-continue.test.ts` 等全量测试覆盖并通过。

## 产物 SHA-256

- `lib/window.js`：`f454cbeca76e13b0c946e02f454560ae35384ddf9d012a3fd33e9e4638e56f12`
- `lib/client.js`：`c1933fc89d0fa03dc48d6ae2796945a09d8e3ee378fbe8f2d35cb15e8e06e716`
- `native/dist/darwin-arm64/dsh-commander-shell`：`ad975b38d4ba39f156f47b21fd44b4b49bac4f5ee725651fecb02b0653fb7e05`（未改）
- `lib/host/index.js`：`e26494b31da422bdaa5bb2a335253d8c1cc9e2e16cf19ea71291fa3d56af9288`（未改）

契约：`docs/architecture/task-comment-contract-patch.md`（v0.5.49 收口）。
