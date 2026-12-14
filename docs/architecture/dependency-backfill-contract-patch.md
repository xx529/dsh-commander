# 人用依赖编辑器（已开工任务补录依赖）· 契约补丁

> 日期：2026-12-10（Asia/Shanghai）
> 任务：`task_mxgeeytj1f38ef`（high，工作区 `dsh-commander`）
> 基线：master `4c68190`（依赖连线档位标签已上线）
> 依据：`docs/architecture/dependency-backfill-entry-evaluation-2026-12-10.md` §5/§7/§8.4（方案 A：人专用依赖编辑器 + 补投 + 审计）
> 状态：**已实现并验证**。不改状态机、不新增门控不变量、不发版。

> **2026-12-14 补注**：人工改依赖的静默 context 注入 `[task-dependencies-changed]` 由 `docs/architecture/task-dependencies-changed-contract-patch.md` 定义；§5 的 `[task-unblocked]`/`[task-handoff]` 补投行为保持不变。

---

## 1. 范围与权限

| 操作 | 人 | 指挥官 | 说明 |
|---|---|---|---|
| 新增/删除依赖（全量替换） | ✅ 新路由 | ❌ 工具守卫不变 | `commander_task_update(action=set_dependencies)` 仍只允许 `draft/proposed/blocked(round=1)` |
| 改单边档位（done/report） | ✅ `…/dependencies/:depId/unlock` | ❌ | 沿用 0.3.20 路由，不变 |
| 暂停/停止会话 | ✅ `POST …/pause` | ✅ `block` | 补边**不**触发暂停；暂停仍是独立动作 |

只做人的入口，是为了：不动 `handoff-e2e` R1 的 `running/review` 拒绝断言与 `task-update-tools` 单测；
审计 `actor=user` 与指挥官的 `actor=commander` 分明；避免指挥官给自己加隐形刹车（评估 §4.1）。

## 2. 路由

```
POST /commander/tasks/:id/dependencies
body { dependsOn: string[], expectedRevision?: number, reason?: string }
```

- **全量替换** `dependsOn`（空数组/缺省 = 删除全部边）。
- `expectedRevision` 可选；带上时按 CAS 校验，冲突返回 `409 conflict`（客户端读快照 `version` 后带上）。
- `reason` 可选（≤200 字），只进审计文案与 `timeline.reason`。
- 成功响应：`{ ok, task: <taskSummary>, duplicate, before: string[], rev }`；`before` 供客户端 5 秒撤销写回。
- 幂等：与当前 `dependsOn` 完全一致时返回 `duplicate=true`，不写版本、不写 timeline、不补投。
- 错误：未知任务 `404`；终态/校验失败 `400 invalid_request`；pending dispatch 或 CAS 冲突 `409 conflict`。

## 3. 状态白名单

| 状态 | 允许 | 生效点 |
|---|---|---|
| `draft` / `proposed` | ✅ | 立即影响 ready/首派确认 |
| `queued` | ✅ | 下一次派发（本轮已投消息不撤回） |
| `running` | ✅ | 下一次派发（`turn/end→review` 之后） |
| `review` | ✅ | 下一次 `continue/rework` 派发 |
| `blocked`（任意 round） | ✅ | 下一次派发；`recoverTo running` 仍不查门控（既有契约） |
| `done` / `cancelled` / `archived` | ❌ | 终态；返回 400 |
| 本任务有 pending dispatch | ❌ | 409，避免与确认卡竞态 |

## 4. 语义

- **只影响下一次派发**：路由不调用 `stopTaskSessions`，不取消 turn，不改 `primarySessionId`，不写 block。
- 不引入「`running` ⇒ 门控已满足」的假设：`turn/start`、`report`、`recover` 都不查门控；门控仍是派发前条件。
- 看板/抽屉把已开工任务上未放行的边读作「**下一轮等待**」：卡片 chip 加「下一轮」小标 + tooltip，抽屉状态文案改为「下一轮等待验收/报告」，不暗示当前轮被停。
- 不新增人用 `pause` 复合动作；需要立即停仍走独立 `pause`。

## 5. 补投 `[task-handoff]`

写入成功后调 `dependencyNotifier.afterDependenciesBackfilled(taskId)`：

| 任务状态 | 动作 |
|---|---|
| `draft/proposed` | 清 `dependencyNotifiedAt`；若因此 ready 则入队 `[task-unblocked]`（一次一条，沿用既有 pump） |
| `queued/running/blocked/review` | 新上游已有 `acceptNote` 或 `reportSummary` → 立即补投**一条** `[task-handoff]`（内含按 `dependsOn` 顺序的全部未送达材料）；没有材料则不投，等上游下次 accept/report 经 `dependentsOf` 找到新边 |

- **先写边、再投递**：注入里的 `dependsOn=` 与 `commander_task_get` 一致。
- 去重仍用下游任务行的 `handoffSeen`（≤50，Host 重启不重复），不写 `dependencyNotifiedAt`。
- 文案与既有补投一致（不重复派发、不改状态、下次写 prompt 时带上）。

## 6. 审计与撤销

- timeline 事件：`type='set_dependencies'`、`actor='user'`、`deps{added,removed}`、
  `changes=[{field:'dependsOn', before, after}]`、可选 `reason`；文案前缀按状态区分
  「用户补依赖（任务已开工）」/「用户编辑依赖」。
- 字段 label 沿用 `audit.ts` 的「依赖」；客户端详情 timeline 已能渲染依赖 before→after 与增删。
- **可撤销**：客户端成功后 5 秒「撤销」，用同一路由 + 当前 `version` 写回旧数组（第二次独立审计）；过期后仍可再次编辑写回旧值。

## 7. 校验（复用 + 写事务内复检）

- 复用 `validateDependsOn`：≤20、非空、无重复、无自环、目标存在、不得指向 `cancelled` 或「非 done 归档」、全图无环。
- 预检后写入前在 `store.update` 的 mutate 内**再校验一次**（单进程同步执行），消除「预检通过、写时成环」窗口。
- 归一化 `unlock`：只保留仍在 `dependsOn` 里的档位；删除的边档位丢弃。旧数据零迁移。

## 8. 非目标

- 不发版、不安装、不重启 live DSH。
- 不改指挥官 `set_dependencies` 守卫，不开放「指挥官只增不删」（方案 B）。
- 不做「补边即暂停」、不改 `recover` 门控语义、不新增门控不变量。
- 补边对话框不做「同事务选档位」；需要 report 档仍用现有逐边浮层（第二条独立审计）。
