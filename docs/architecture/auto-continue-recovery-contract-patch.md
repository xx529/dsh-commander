# 自动继续冲突治理：恢复中子态 + 单飞派发 · 契约补丁（方案 B）

- 日期：2026-12-29
- 状态：已定稿（按用户 2026-12-29 决策实施）。来源：`docs/analysis/2026-12-29-auto-continue-dispatch-conflict.md` 方案 B。
- 上游：`task-state-machine-final.md`（九状态）、`auto-review-contract-patch.md`（reportPending）。
- 范围：`packages/dsh-commander`；**不改 DSH 宿主 / 第三方 auto-continue**（方案 C 以后再说）。
- 产品语义：**异常续跑归 auto-continue；commander 只负责正常收尾与人工下一轮**。不自动重派。
- 不变：九状态、五列泳道、`done`/`archived` 仅人可写、`commander_task_report` 的整理职责。

## 1. 问题

同一个 `turn/end` 同时被两方当作"该继续"：commander `running→review(+reportPending)` + `[session-reply] 本轮无文本回复` → 指挥官 LLM 按提示词续派；`dsh-client-auto-continue` 按 reason 排程 3s 后 `agent.followup("继续")`，并可在 next-turn 队列里 prepend 到已排队的续派 brief 之前。两者互不可见（auto-continue 无 pending 查询；commander 只查 task.status）。

## 2. 新增子态 `awaitingAutoContinue`（running 下）

```ts
interface AwaitingAutoContinue {
  since: number            // 本轮可恢复 turn/end 的时间
  sessionId: string
  turn?: number
  reason: 'error' | 'max-tokens' | 'no-visible-output' | 'silent'
  claimedAt?: number       // 观察到 auto-continue 的 inbox source 插入/认领的时间（同轮）
}
```

- 仅 `status === 'running'` 时有效；任何离开 running 的迁移清除。
- **分类**（`turn/end`）：
  - `reason=error`、`max-tokens`、`no-visible-output` → 进入 `awaitingAutoContinue`；
  - `reason=completed` 且**有 assistant 活动但没有可见 text**（仅有推理/工具）→ `silent` → `awaitingAutoContinue`；
  - `completed` 且无 assistant 活动（或可见文本）→ 正常结束 → `running→review + reportPending`（原语义）；
  - `aborted`（人工停止）/ `blocked` / 其它 → 正常结束语义（`running→review`）。
- 进入恢复中 **不** 迁移状态、**不** 写 `reportPending`、**不** 注入 `[session-reply] 本轮无文本回复`；只在 timeline 留一条 `status`「回合异常结束，等待自动继续（同一轮）」。
- `turn/start`（任何新一轮）或 `agent/inbox/spliced` 插入 `source.kind='plugin:dsh-client-auto-continue'` → 记为同轮恢复：`claimedAt` / 清子态，**round 不变**。
- **watchdog**：进入恢复中起计时（默认 120_000ms，可注入覆盖；每会话/task 单定时器，每次新 turn/end 重排）。到点后若 `agent.status==='running'` 或 `agent.inbox.nextTurn/nextStep` 非空则重排；否则 `running→review + reportPending`（timeline「自动继续未接管…」）并投一条 `[task-auto-continue-exhausted]` 通知（背景同步、不自动重派、先问用户）。`session-reconcile` 对 `awaitingAutoContinue` 任务跳过，交由 watchdog。
- `commander_task_report` 规则：没有变化（`awaitingAutoContinue` 的任务仍是 running，report 仍可接收 delivered/partial/blocked）。`review` 仍只在正常结束或 watchdog 后出现。

## 3. `turn/end → review` 的注入

- `createTurnReplyInjector` 对 `classifyTurnEnd(...).recovery !== undefined` 的 turn/end **不注入**（新增 skip reason `awaiting_auto_continue`）。正常结束/aborted/blocked 仍按原逻辑。
- 注入文本仍不含 reason（本补丁不改）；但恢复中的 turn 不再送到 LLM。
- 新增 watchdog 通知 `[task-auto-continue-exhausted]`（source.kind=`commander-task-auto-continue-exhausted`），文案明确「背景同步、不是新指令、不自动续派、先问用户」。

## 4. 派发门禁（A）

`commander_task_dispatch`（firstCall 推荐候选确定后 + finishDispatch 写盘前）对 **attach** 目标检查：

1. `agent.status === 'running'` → `rejected code='session_busy'`；
2. `agent.inbox.nextTurn.length + nextStep.length > 0` → `rejected code='session_queued'`；
3. `mode='new'` 没有目标会话可查，跳过。

「已排程但尚未入队」的 auto-continue 定时器只在插件私有内存、Host 读不到；因此门禁不再读整份
session 事件做 recent-turn/end 检查（避免派发热路径读放大，也避开事件源的形状差异）。此时靠上面
§2 的 `running + awaitingAutoContinue`（不可派发）+ inbox 检查兜底；若 auto-continue 被关闭而任务
已被异常结尾留在 running，由 watchdog 兜底后才会成为 review。

- 门禁只阻止**重派**；`commander_task_steer` 仍只对 running 的 live Agent 生效（不变）。
- 错误文案提示：稍后再派、换会话，或等自动结束后再试。

## 5. 轮次归属 / 单飞 owner

- `queued → running` 只认**本轮 dispatch 的 prompt**：
  - `user/message` 的 `source.rpcId === 本轮 dispatch.requestId`（旧记录 fallback：prompt 文本 === dispatch.brief）→ 才 `queued→running`；
  - 仅 `turn/start` 且在 session 事件里能找到该 turn 的 prompt 并匹配 → 也允许（如事件回放/已有数据）；找不到 prompt（如 auto-continue 的 `source.kind=plugin:…` turn）就**不**翻状态；
  - 读不到任何 session 事件（无事件源）时保留旧 turn/start 兜底（兼容旧测试/宿主）。
  - `backfill()` / `reconcile()` 同样按当前 dispatch prompt 归属；无归属不补 running。
- 单飞：`createDispatchService` 内以 `taskId:nextRound` 做 in-flight 占用（`withDispatchOwner`）。同 task/同 round 的并发确认/派发只有一个能进 `finishDispatch`，其余 `rejected code='dispatch_in_flight'`；owner 在结束后释放。现有 `requestId` 5min LRU / decision 幂等保留。
- 派发 owner 身份 = `task.dispatchId`（本轮 decisionId）+ `round`；`DispatchRecord.requestId` 是对外的 prompt token。
- 确认卡失效：进入 `awaitingAutoContinue`（或观察到 auto-continue 接管）时调用 `dispatchService.invalidateTask(taskId)`，pending 确认被清并广播；旧的确认点击返回 `decision_expired`。
- `queued` 语义收紧：仍表示"本轮 dispatch 已受理，等待**本轮自己的** prompt 开始 turn"；不再由任意 `turn/start` 翻转。

## 6. 接口 / UX

- `TaskView` / detail / taskSummary 加法字段：`awaitingAutoContinue?: { since, sessionId?, turn?, reason?, claimedAt? }`（旧 Host 缺省、Client 不显示）。
- 看板运行时卡徽标：`恢复中`（`board.card.recovering` / hint，中英两份），仅 `running && awaitingAutoContinue !== undefined` 显示。五列/九状态不变。
- `commander_task_get` 不新增字段（status 已能表达 running；避免工具 schema 变动）。提示词新增：收到 `[task-auto-continue-exhausted]` 先问用户、不要自动续派。
- `session-reconcile` 跳过 awaiting 任务；`session-stopped-notice` 的"先问用户"语义保持不变（文案不改）。

## 7. 测试验收

新增：turn/end 分类（error/max-tokens/silent 不 review、不注入；completed 可见 → review）；dispatch 门禁（agent running / inbox 非空 / 刚恢复 —— 拒；idle+空 → 放行）；queued→running 归属（匹配 rpcId → running；auto-continue turn/迟到不匹配 → 保持 queued）；inbox source 认领同轮；watchdog 转 review+notice；单飞并发只成功一个；确认卡失效；九状态/五列/人验收权限不变；`buildInjectionText` 不变。

回归：`typecheck`、`pnpm --filter dsh-commander test`、`build`、`verify-bundle`、client harness（UI 徽标）、`m23-e2e` / 回放。
