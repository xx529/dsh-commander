# 验收只属于人 + 交接说明解耦（P1+P2）契约补丁

> 日期：2026-12-09
> 状态：**已实施**
> 上游依据：`docs/architecture/dependency-gate-acceptance-review-v2-2026-12-09.md` §6–§7（P1–P2）、`docs/design/dependency-gate-ui-2026-12-09.md` §12（C1–C18，本轮只落 C1/C2/C3/C13/C14 中与 P1–P2 相关的部分）
> 取代：`accept-handoff-contract.md` §3（指挥官验收工具）、§4（`commander.allowCommanderAccept`），以及 `task-state-machine-final.md` §6.3「accept 后才触发 `[task-unblocked]`」的隐含假设
> 范围：只做 P1（移除指挥官验收能力）+ P2（交接说明解耦）。**不引入边级 `unlock` 档位、不动看板 UI、不改 `dependsOn` 语义**——那些是下一张卡（P3+）。

---

## 0. 一句话

1. **验收只属于人**：删除模型工具 `commander_task_accept` 与设置项 `commander.allowCommanderAccept`；`review→done` 只接受 `user_accept`；人专用路由 `POST /commander/tasks/:id/accept` 行为不变。
2. **交接说明不再挂在 accept 上**：上游的 `acceptNote`（优先）或 `reportSummary`（兜底）按 `dependsOn` 汇总；未终结后继按状态分流投递——可派发的走 `[task-unblocked]`，已开工的走新的 `[task-handoff]` 补投。
3. **`dependsOn` 语义不动**：仍然只有 `done`（或 done→archived）才算满足；本轮不改变派发守卫与 `ready` 判定。下一张卡才把 `report` 档接入门控。

---

## 1. P1：移除指挥官验收能力

| 层 | 文件 | 改动 |
|---|---|---|
| 工具 | `src/host/tools/index.ts` | `COMMANDER_TOOL_NAMES` 10 → 9；删除 `commander_task_accept` 的 schema/render/execute；不再 import `performAccept` |
| 配置 | `src/host/schema.ts` | `CommanderConfig` 删除 `allowCommanderAccept`；旧配置里残留该键在读取时忽略，无需迁移 |
| 配置 API | `src/host/api/validation.ts`、`src/host/api/routes/handlers.ts` | `PUT /commander/config` 的 `commander` 段不再接受该字段（传了按未知字段 `invalid_request`）；`GET /commander/config` 不再回显 |
| 状态机 | `src/host/tasks/state-machine.ts` | `TransitionActor` 删除 `commander_accept`；`review>done` actor 白名单 = `['user_accept']` |
| 人验收 | `src/host/tasks/actions.ts` | `performAccept` 只由人路由调用；固定写 `actor='user_accept'`、`acceptedBy='user'`，保留 `acceptNote` 与幂等语义 |
| 人路由 | `src/host/api/routes/handlers.ts` | `POST /commander/tasks/:id/accept` **保留、行为不变**：可选 `note`（≤1000），`review→done`，重复 accept 返回 `duplicate=true` 且不覆盖旧 `acceptNote` |
| Prompt | `src/host/session/prompt.ts` | 4a/4g 改为「验收只能由人」；删除 4k；4h 增加 `[task-handoff]` 处理；不得用 `commander_task_update` 绕过 |
| Client | `src/client/SettingsSection.tsx`、`types.ts`、`locales.ts` | 删除「验收权限」卡片、验收开关、`saveCommander` 与 `settings.accept.*` 文案；指挥官模块不再有可保存字段（绑定动作各自即时提交） |
| 测试 | `tests/**` | 删除 `commander-accept-tool.test.ts`；工具清单断言 10 → 9（并断言不含 `commander_task_accept`）；状态机 actor 断言收窄；settings v4 源码/harness 改为「没有验收开关」 |

**兼容**：

- 历史任务记录里的 `acceptedBy='commander'`、`acceptNote` 继续原样展示（看板抽屉「指挥官验收」标识保留历史含义）。
- 旧 profile 若存了 `commander.allowCommanderAccept`，Host 读取时忽略，不做迁移、不报错。

---

## 2. P2：交接说明解耦

### 2.1 交接材料

```ts
interface HandoffNote {
  taskId: string       // 上游任务
  title: string
  source: 'accept' | 'report'
  text: string
  at: number
  round?: number
}
```

- 来源（每个上游按 `dependsOn` 顺序取一份）：
  1. `acceptNote`（人验收时写，优先）；
  2. 没有 `acceptNote` 时退回 `reportSummary`（指挥官整理报告时写，**比 acceptNote 更早可用**）。
- 空文本忽略；同一上游 `acceptNote` 与 `reportSummary` 同时存在时只用 `acceptNote`。

### 2.2 未终结后继的投递矩阵

未终结 = `status ∉ {done, cancelled, archived}`。

| 后继状态 | 投递 | 内容 | 写 `dependencyNotifiedAt` |
|---|---|---|---|
| `draft` / `proposed` 且 `ready` | `[task-unblocked]`（沿用一次一条 + 单确认卡门控） | 派发指令 + **全部上游交接材料** | 是（投递成功） |
| `draft` / `proposed` 但尚未 `ready` | 不立即投 | 第一次 ready 时的 `[task-unblocked]` 动态汇总当时全部上游交接材料 | 否 |
| `queued` / `running` / `blocked` / `review` | `[task-handoff]` 补投（信息型） | 新增的交接材料；明确不重复派发、不改状态 | 否 |

- 已开工下游的补投**不经过** `pump` 的单确认卡门控：它不是派发提醒，不会顶掉待确认卡。
- 补投去重：内存键 `dependentId + upstreamId + at + source`；同一份材料只投一次，上游产生新材料（再次验收/报告，`at` 变化）时再补投，且只带新增材料。
- `[task-unblocked]` 文案不再写死「已验收通过」，按触发来源分句：`accept` → 上游已验收；`report` → 上游报告已整理（留给下一卡接入）；backfill/改依赖 → 依赖已全部满足。
- `[task-handoff]` 的 source：`kind='commander-task-handoff'`、`summary='上游交接说明可补投'`。

### 2.3 触发接口

```ts
DependencyNotifier.afterHandoff(taskId: string, trigger?: 'accept' | 'report'): Promise<void>
```

- 本卡：`performAccept` 首次成功 → `afterHandoff(taskId, 'accept')`。
- 下一卡（边级 `report` 档）：`commander_task_report` 清掉 `reportPending` 后 → `afterHandoff(taskId, 'report')`；该触发与 `[task-upstream-reopened]`、按档过滤的 blocked 提醒一起实现。
- 兼容：`afterHandoff` 缺省按 `accept` 处理；`afterTasksChanged` / `backfill` / `afterDispatchSettled` / `afterDependencyInvalidated` 语义不变。

### 2.4 文案示例

`[task-handoff]`：

```text
[task-handoff] taskId=<B> status=running
上游交接材料已更新；该下游已经开始，不要重复派发，也不要自行改它的状态。
交接说明（请原文写进下游任务下一次的 prompt）：
- 上游「A」（taskId=<A>）验收时留下的交接说明，第 1 轮：
<acceptNote.text>
请在下一次给该任务写 prompt（新的首派或续派）时把交接说明原文写进去；已开始的工作会话不会被撤回。
---
dependsOn=<A>
```

`[task-unblocked]` 在原有派发指令前插入同一段「交接说明」；没有交接材料时保持原样。

---

## 3. 与 v2 冲突清单（C1–C18）的对应

| 条目 | 本轮处理 |
|---|---|
| C1 解锁提醒只在 accept 后触发 | 通知接口改为通用 `afterHandoff(taskId, trigger)`；accept 触发已落地，report 触发留给下一卡（当时 `dependsOn` 语义不允许 report 解锁，提前接线会是死代码） |
| C2 文案写死「已验收通过」 | `[task-unblocked]` 按 trigger 分句；交接说明逐条标注「验收」/「报告先到，尚未验收」 |
| C3 只挑 draft/proposed 后继 | **本轮改写**：未终结后继通用通知——可派发的走 `[task-unblocked]`，已开工的走 `[task-handoff]` |
| C13 report 到 review 不解锁下游 / 契约冲突 | 本卡不改门控，只更新 `task-state-machine-final.md` §6.3/§6.4 的提醒语义；`report` 档解锁在下一卡按 v2 §5 落地 |
| C14 `acceptNote` 因下游提前开工而丢失 | **本轮修复**：`[task-handoff]` 补投 + `reportSummary` 兜底 |
| C4–C12、C15–C18 | 属于边级档位/返工提醒/看板/审计，留给下一卡 |

---

## 4. 下一张卡的接缝（不在本卡实现）

- `TaskRecord.unlock?: Record<depId, 'done'|'report'>`、`dependencyEdges[]` / `gatingWaitingFor`；
- `report` 档门控（`isReady` 改用门控谓词）与 `report` 成功后的 `afterHandoff(taskId, 'report')`；
- 看板依赖 chip/浮层、人专用改档位路由、`[task-upstream-reopened]`、按档过滤的 `[task-dependency-blocked]`；
- 这些都会复用本卡的交接材料汇总与 `[task-handoff]` 补投，不需要再改 `accept` 路径。

---

## 5. 验证

| 项 | 命令 |
|---|---|
| 类型 | `pnpm --filter dsh-commander typecheck` |
| 单测/集成 | `pnpm --filter dsh-commander test` |
| Client harness | `DSH_COMMANDER_HARNESS_MODULES=<scratch> node packages/dsh-commander/tests/client/harness/run-harness.mjs` |
| Host e2e | `node packages/dsh-commander/tests/e2e/m1-e2e.mjs`、`node packages/dsh-commander/tests/e2e/m23-e2e.mjs` |

结果记录见 `docs/validation/dependency-gate-p1p2-2026-12-09/REPORT.md`。
