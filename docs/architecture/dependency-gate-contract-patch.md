# 依赖边级放行档位（done / report）契约补丁（2026-12-09）

> 本文落实设计 §12/§13 的定稿决策，并取代 `task-state-machine-final.md` §5.6「报告到 review 不解锁下游」
> 与 §6.4「取消/归档投 blocked」的旧口径（C13/C10）。旧数据零迁移。

## 1. 数据

- `TaskRecord.unlock?: Record<dependencyId, 'done' | 'report'>`：**下游任务**上的逐边档位；
  键必须是 `dependsOn` 的子集；缺省键 = `done`。只由人修改，指挥官工具不接受该字段。
- `TaskRecord.reportOutcome?: 'delivered' | 'partial' | 'blocked' | 'no_progress'`：本轮 report 结果；
  新一轮派发清空。
- `TaskRecord.handoffSeen?: string[]`：已补投的 `[task-handoff]` 材料键（≤50），Host 重启去重（F4）。
- Timeline 新增 `type: 'gate'`（actor=user、`changes: [{field:'unlock.<id>', before, after}]`）。

## 2. 门控

```ts
edgeSatisfied(dep, mode):
  上游 cancelled / archived            → true（决策 7）
  上游 done / done→archived            → true（done 满足两档）
  mode === 'report'                    → review && !reportPending && reportOutcome === 'delivered'
                                         （旧数据无 reportOutcome 时：review + reportSummary 视为 delivered）
  其余                                  → false
```

- partial / blocked / no_progress / 待报 都不开 report 闸。
- `gatingMet` / `gatingWaitingFor` 用于 ready、dispatch 守卫与错误文案；`waitingFor` 保持物理口径（画图）。
- `TaskView` 增 `unlock`、`gatingWaitingFor`、`dependencyEdges[]`（taskId/title/status/mode/explicit/state/
  reportPending/unlockableDownstream）、`blockingDownstream`。

## 3. 触发与文案

| 事件 | 行为 |
|---|---|
| 人 accept | done + report 档下游都放行（`[task-unblocked]` 注明已验收） |
| report delivered | report 档下游放行（注明报告档）；done 档继续等验收 |
| report partial | 不开闸；已开工下游仍可收 `[task-handoff]` |
| report blocked | 不开闸；未终结下游收 `[task-dependency-blocked]`（含受阻原因） |
| 上游取消/归档 | 边视为满足；因此 ready 的下游收 `[task-unblocked]`（注明上游已取消） |
| 上游返工（review→queued） | 已开工下游收 `[task-upstream-reopened]`，清下游 `dependencyNotifiedAt` |
| 人改档位 | 清本任务 `dependencyNotifiedAt`；放宽后已满足则立即入队 |
| 去重 | `dependencyNotifiedAt`（unblocked）+ 落库 `handoffSeen`（handoff，F4）；一次只投一条 |

- F1：报告兜底交接文案按上游状态区分——done →「人验收未留说明，沿用报告结论」；
  review →「报告先到，尚未验收」。
- 上游取消/归档不投 blocked，改投 unblocked；`none` 档不存在。

## 4. 人专用接口

`POST /commander/tasks/:id/dependencies/:depId/unlock`
body `{ unlock: 'done' | 'report', expectedRevision?: number, reset?: boolean }`。

- 校验：任务存在、depId ∈ dependsOn、档位枚举、expectedRevision CAS；非法 400，冲突 409。
- `reset: true` 或写 `done` 时删除显式键（恢复默认 done）；写 `report` 落显式键。
- 审计：timeline `gate`（谁/何时/原值/新值；上游已取消时文案注明）。
- 写后广播整行 `task.updated` 并调用 `afterGateChanged`。
- 不注册为模型工具；`commander_task_create/update(set_dependencies)` 传 `unlock` 直接拒绝。

## 5. 看板

- 卡片第 4 行（仅入边）：状态点 + 上游短名 + 档位词；1440 两枚 / 1100 一枚（验收/报告）/
  570 一枚（✓/◐）+ `+N`；全放行压成绿色「依赖已放行 · N」；`+N`/汇总 chip 打开抽屉；
  出边用标题徽标「阻塞 N」。
- 点逐边 chip 弹浮层：当前档位（默认/人设）、两档、放宽二次确认（含可解锁下游数）、
  收紧立即生效 + 5 秒撤销、↺ 恢复默认、打开完整抽屉；Esc/←→/↵；640 以下/粗指针底部面板。
- 抽屉依赖区逐行显示档位/来源/状态并复用同一浮层；连线 report 档虚线 + 空心箭头。

## 6. 冲突清单（C1–C18）

- C1–C5（报告触发、待报徽标、单确认卡、文案、交接说明）：由 §3 的触发/去重/文案落实；report 仍不自动派发。
- C6（无 scheduler 超时）：不新增定时器，靠人验收兜底；`done` 永远满足两档。
- C7（全确认模式）：保留单确认卡；report 只是把「等人验收」换成「等报告」。
- C8（人握最后一关）：done 档仍要人验收；report 档是显式放宽，需人二次确认。
- C9（no_progress/blocked）：blocked 补通知且不开闸；no_progress 不开闸。
- C10/C11（取消/归档/无逃生口）：决策 7 改为视为满足；改档位/取消下游仍是人工逃生口。
- C12（空 summary/queued 来源）：空 summary 拒绝；queued 来源仍按要求拒绝（report 只收 running/blocked/待报）。
- C13（§5.6 冲突）：本文取代；§5.6/§6.3/§6.4 已同步改口径。
- C14–C18（两档 UI/效果图/删除 none）：按 §12/§13 定稿实现，不提供 none。
