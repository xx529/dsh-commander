# 派发确认上下文 next-step 注入（v0.5.51）

日期：2026-12-30（Asia/Shanghai）
契约：`docs/architecture/dispatch-confirm-next-step-contract-patch.md`

## 根因

- 看板/浮窗确认卡按钮 → `POST /commander/message`（`injection:'dispatch-confirm'`）→ `handleMessagePost` → `deliverer.deliverContextMessage()`。
- 改动前 `deliverContextMessage()` 对所有上下文注入一律调用 `agent.followup()`。DSH 的 `followup` 写入 **next-turn** inbox，因此即使指挥官 live Agent `status === 'running'`，`[dispatch-confirm]` 仍排在 next-turn，必须等当前回合结束、下一轮才被 claim → 确认后的派发延迟一整轮。
- DSH 0.3.0-rc.5（desktop `app.asar` 内 `@deepseek-ai/dsh-agent-loop` 源码）的 Agent 契约：
  - `steer()` = `send(message, 'next-step', true)`：写入 next-step inbox 并唤醒 driver；
  - `followup()` = `send(message, 'next-turn', true)`；
  - `inject()` = `send(message, 'next-step', false)`：next-step 但不唤醒；
  - `inbox.claim(target, turn)`：每个 pre-step 先 claim 全部 next-step，再按 target claim 一条 next-turn；step 后 `turnEnds && inbox.nextStep.length === 0` 才结束 turn，否则继续下一 step。
- 因此用 `inject()` 存在反例：读取 `status=running` 后状态切到 idle 时消息留在 next-step 且没有驱动器 claim → 悬挂。`steer()` 在 idle 时会 `wakeDriver` 开新 turn 并首步 claim，不会丢/挂。

## 实现

| 文件:行 | 改动 |
|---|---|
| `packages/dsh-commander/src/host/session/deliver.ts:57` | `ContextDeliveryOptions` 新增可选 `steerWhileRunning?: boolean`（opt-in；未设置时行为不变）。 |
| `packages/dsh-commander/src/host/session/deliver.ts:252-299` | `deliverContextMessage()`：`canFollowup` / `canSteer = options.steerWhileRunning === true && agent.status === 'running' && typeof agent.steer === 'function'`。`canSteer` 时先 `agent.steer(message)`（同一条 `buildContextMessage()` 产物：`role:'user'`、`<system-reminder>` 包裹、`source.kind='commander-dispatch-confirm'` + protocol/action/decisionId/taskId/target/previewTitle/requestId 全同）；`idle`/状态未知/无 `steer` → 仍 `followup`；无可用 agent → 旧 prompt 兜底。 |
| `packages/dsh-commander/src/host/session/deliver.ts:266-282` | `steer` 抛错：若 `inboxHasMessage(agent, message.id)`（见下）为真 → 视为已入队，不重复 `followup`；否则回退 `agent.followup(message)`。两者都失败 → `DeliverError('prompt_failed')`，不 `markDelivered`（同 requestId 可重试）。 |
| `packages/dsh-commander/src/host/session/deliver.ts:305-311` | `inboxHasMessage()`：按消息 `id` 检查 `agent.inbox.nextStep` / `nextTurn`（只读，旧宿主无 inbox 时返回 false）。 |
| `packages/dsh-commander/src/host/api/routes/handlers.ts:792` | 仅 `injection:'dispatch-confirm'` 的 `deliverContextMessage` 选项加 `steerWhileRunning: true`。其它注入（评论/状态/交接/续派/依赖等）不设置该字段，行为不变。 |

未改：确认卡文本模板/协议解析、`decisionId`/`confirmTarget` 校验、过期/取消/used 重放（仍在 `dispatch/service.ts` 与 `decisionStore`）、任务状态机、评论/续派语义、source 形状、HTTP 响应字段（`queued` 仍为提交时 `isBusy()`，`busy` 为提交后 Host 视角）。

## 行为与竞态

| 场景 | 结果 |
|---|---|
| `agent.status === 'running'` | `agent.steer(message)` 一次；当前回合下一个安全 step claim；不打断工具、不清空/覆盖 inbox、不 cancel。 |
| `status === 'idle'` / 冷会话 / 恢复出的 idle agent | 仍 `agent.followup(message)`（开启新回合），与现状一致。 |
| `status` 缺失 / 宿主无 `steer` | 能力降级 → `followup`（与现状一致）。 |
| `steer` 抛错且未入队 | 回退 `agent.followup(message)`；成功后才 `markDelivered(requestId)`。 |
| `steer` 已写入 inbox 后才抛错 | `inboxHasMessage` 命中 → 视为已送达，不再 `followup`（避免同 id 重复入队/重复注入）。 |
| `steer` 与 `followup` 均失败 | `prompt_failed`（HTTP 502）；未标记送达，同 requestId 重试仍可投递。 |
| 同 requestId 重复 POST | 命中 `deliveredContext` 幂等窗 → 200 accepted，无新增 steer/followup。 |
| 重复 `decisionId` 确认 | 仍由 `decisions.used` + `replayDispatch` 返回同一派发结果（未改）。 |
| 过期/无效 decisionId/取消 | 仍只有 `commander_task_dispatch` 校验（未改入口与语义；注入不消费 decision）。 |

## 测试与验证

### 新增/修改测试

- `packages/dsh-commander/tests/unit/dispatch-confirm-next-step.test.ts`（7 个用例）：
  - running → `steer` 1 次、`followup` 0、无 cancel；消息形状/source 字段完整；同 requestId 幂等。
  - idle → `followup` 1 次、`steer` 0。
  - `status` 缺失 / 无 `steer` → `followup`。
  - `steer` 抛错未入队 → 回退 `followup` 1 次；重试同 requestId 不再投。
  - `steer` 已入 `inbox.nextStep` 后抛错 → 不再 `followup`，重复 requestId 不再投。
  - `steer`+`followup` 都失败 → `prompt_failed`，恢复后同 requestId 可重试成功一次。
  - 不带 `steerWhileRunning` 的其他上下文注入（`commander-task-comment`）在 running 下仍 `followup`。
- `packages/dsh-commander/tests/integration/host.test.ts:486`、`:529`：HTTP `/commander/message` 注入路径的 running → steer（source/previewTitle/幂等/不进消息环）与 steer 抛错回退 followup；原 idle 用例（`:422`）保持通过。
- `packages/dsh-commander/tests/e2e/m1-e2e.mjs:399-456` + probe（`M1E2E_SLOW` 慢速流、`[dispatch-confirm]` 协议信封驱动真实 `commander_task_dispatch`）：新增 **S4**。

### 命令与结果

| 项 | 结果 |
|---|---|
| `pnpm --filter dsh-commander typecheck` | PASS（host+client tsc） |
| `pnpm --filter dsh-commander test` | **1465/1465 PASS**（原 1456 + 新增 9） |
| `pnpm --filter dsh-commander build` | PASS（host tsc + client tsdown/wrap 1,349,459 B + window） |
| `node tools/dev/verify-bundle.mjs packages/dsh-commander/lib/client.js dsh-commander` | PASS（wrapper 校验） |
| `pnpm --filter dsh-commander build:native` | PASS（cargo release；native 未改，SHA 不变） |
| `node packages/dsh-commander/tests/e2e/m1-e2e.mjs` | **67/67 PASS，0 FAIL，0 BLOCKED，3 INFO** |
| e2e S4（running 中确认） | `commanderBusy=true` 时 `POST injection=dispatch-confirm` → 200 accepted、`queued=true`、`busy=true`；任务 `queued`；慢速回合 assistant 与确认后 assistant **`slowTurn=16 doneTurn=16`（同一回合，下一个 step claim；旧代码 followup 会是下一轮）**；确认上下文不进用户消息环。 |

e2e 运行环境：隔离 `DSH_HOME`（`tests/artifacts/m1/e2e/**`）+ `dsh` CLI 垫片 **DSH 0.2.2-rc.2**（本机 `~/.local/bin/dsh`）+ probe stub LLM（真实工具调用）。desktop 当前安装的 DSH 运行时为 **0.3.0-rc.5**（`/Applications/DeepSeek Harness.app/Contents/Resources/app.asar` 内 `@deepseek-ai/dsh-agent-loop` 源码与 `AgentLike` 契约核对一致）；未对 desktop 做人工点击走查（见下）。

### 产物 SHA-256（本次构建）

- `lib/window.js`：`f454cbeca76e13b0c946e02f454560ae35384ddf9d012a3fd33e9e4638e56f12`（未改）
- `lib/client.js`：`d27490c610bcd2a51105e70f30b03c74a603c52c1aa3b4ce3489665a522c9647`（未改）
- `native/dist/darwin-arm64/dsh-commander-shell`：`ad975b38d4ba39f156f47b21fd44b4b49bac4f5ee725651fecb02b0653fb7e05`（未改）
- `lib/host/session/deliver.js`：`92505e2d936bbff766a293ba3b26be118acac504c3236fc767deb31d2a4b5063`
- `lib/host/api/routes/handlers.js`：`0eb1ce37c46458ff9816882bae1c623c4d4a1011652c197c19f4ffe6d982c6a6`

## 未验证点 / 已知限制

- 未在用户手动重启后的 desktop live 会话里人工点确认卡走查；本轮以单测 + 集成 + 隔离真实 DSH e2e 验证。安装为快照式，需用户手动重启 DSH 生效。
- 真实 e2e 跑在 DSH CLI 0.2.2-rc.2；desktop 0.3.0-rc.5 的 `steer`/`status`/claim 语义来自该版本 `app.asar` 源码核对，未再单独起 0.3.0-rc.5 隔离实例做 S4。
- `steer` 成功路径没有「唤醒 driver 之后又抛错」之外的部分入队分支：若宿主在写入 inbox 之前抛错，按回退 `followup` 处理；若 inbox 投影不可读且 steer 实际已入队后抛错，可能尝试 `followup` 再失败（同 id 已 pending）→ `prompt_failed`，但不会重复注入成两条。这是旧宿主缺 `inbox` 投影的极端组合，未在真实宿主复现。
- 未改其他上下文注入的时机（不同步改 `followup`→`steer`）；未在 live 上运行任何写入脚本或重启。
