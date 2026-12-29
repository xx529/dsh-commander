# dsh-commander v0.5.40 — 任务卡「本轮 token 用量」= 主会话 + 子 agent + teammate 合计

## 修正

- 任务卡「本轮 token 用量」改为用户口径：**当前主会话（session）本轮 token 用量 + 它的所有子 agent（subagent）与 teammate 本轮 token 用量总和**，包含任意深度的嵌套后代。
- 口径沿用既有本轮 token：`inputTokens + cacheReadTokens + cacheWriteTokens + outputTokens`（reasoning 已含在 output 内），只计当前任务轮（`event.time >= roundStartAt`，优先本轮 `dispatch.createdAt`）；同 `turn + step` 的 attempt→message 样本替换，`llm/retry-started` 后重试样本重新累加；不取会话累计 `tokenUsage` 投影。
- 后代清单来自 `ctx.subagents.listDescendants(rootSessionId)`（任意 depth、按 Session id 去重、排除根自身）；DSH 0.3.0-rc.5 里 teammate 是 Team 开启时的 continuable 后代（teammate ⊆ subagent），按并集每个会话只计一次。
- 安全去重：fork 继承前缀（`sessionQuery.readSession` 的 `inheritedEventCount`，`seq < inheritedEventCount`）不计入；每个会话独立 `lastSeq` 水位防重复事件/重放；同一 attempt 的 stream usage 与最终 message 不重复累计。
- 新增加法字段：`runtime.roundTokensTotal / roundTokensComplete / roundTokensSubagents / roundTokensMissing`；旧字段 `roundTokens` 仍是主会话本轮，旧 Host / 旧 Client 兼容。
- 实时更新：子会话的 usage 事件经既有 `session/event` → `task.updated` 立即刷新合计（不刷新快照也更新）；主会话或后代上的 `subagent/catalog` 触发整棵后代树重枚举并补读新后代完整日志；子会话事件不影响主会话的步数 / 上下文百分比 / 活动 / 运行状态。
- 缺失降级不伪造 0：后代日志读不到或本轮 usage 样本无效 → `roundTokensComplete=false` + `roundTokensMissing`，合计只报已知下限（卡片数值显示 `≥`，tooltip 写缺失数）；`subagents` 服务缺失 / 清单不可枚举 → `complete=false`，tooltip 写「子会话清单不完整」；无任何有效样本 → 不显示 token 指标。
- 卡片 tooltip（zh/en）写明「主会话 + 子 agent + teammate 合计」并保留上下文窗口后缀；旧 Host 只有 `roundTokens` 时继续用旧「本轮已用」文案，不声称合计；不改上下文百分比、轮次标签、指标顺序/布局。
- 测试：typecheck PASS；全量单测/集成/client **1432/1432**（+17）；全量 client harness 42 脚本 / 37 份汇总 / **1391 checks** / 0 FAIL（新增 `board-round-tokens.mjs` 22/22）；Chrome 几何 **720/720**；真实日志复算 7/7。

## 部署

- Host + Client 均改（`lib/host/query/task-runtime.js`、`lib/client.js` 等）：安装 v0.5.40 后请**手动完全退出并重开 DSH**生效（不自动重启）；只硬刷新无法加载新的 Host 字段。
- 发布资产：GitHub Release `v0.5.40`：`dsh-commander-0.5.40-release.tgz`、`dsh-commander-shell-darwin-arm64`、`dsh-commander-shell-darwin-arm64.sha256`。
