# 混档-下游卡报告 DOWNSTREAM-MIXED（2026-12-10 01:05 +08:00）

本卡 task_mxgdhdoyc1faf2（high，工作区 dsh-commander）是「一下游依赖两上游、一条边报告后、一条边验收后」档位测试的下游卡。

## 1. 被放行时上游 A 与 B 的 status

| 上游 | 任务 id | status | 验收 | 当前 updatedAt |
|---|---|---|---|---|
| A | task_mxgdh9fb4b76ae | **done** | acceptedBy=user，acceptanceCount=3 | 2026-12-10 01:02:31 +08:00 |
| B | task_mxgdh9fwbbc0e6 | **done** | acceptedBy=user，acceptanceCount=3 | 2026-12-10 01:02:14 +08:00 |

两条均**已取到**（不是「未取到」）。

取数方式：本会话未注册 `commander_task_get` / `commander_task_report` 工具，改用本机 commander 只读接口 `GET /commander/state` 与 `GET /commander/tasks/:id`（127.0.0.1:63944，HTTP 200）取得。全程只读，未据此改动任何任务状态。

放行时点核对：本卡 dispatch decision 创建于 2026-12-10 01:03:32，晚于 A、B 的验收更新时间（01:02:31 / 01:02:14），说明**放行时两条上游都已是 done**。当前本卡 status=running、waitingFor=[]、gatingWaitingFor=[]，即依赖门控已全部放行。

（写本文件时的快照里本卡 `ready=false`，是因为 `isReady` 只对 draft/proposed 为真；本卡已在运行，并不代表门控未满足。）

## 2. 当前时间

2026-12-10 01:05（+08:00 / Asia/Shanghai），即写本文件时刻。

## 3. 两条边的实际档位（本轮关键）

| 上游 | 边 mode | explicit | 边 state | 含义 |
|---|---|---|---|---|
| A task_mxgdh9fb4b76ae → 本卡 | `done` | `false` | `done` | **默认「验收后」**（未被显式改写） |
| B task_mxgdh9fwbbc0e6 → 本卡 | `report` | `true` | `done` | **显式设置「报告后」**（浮层里改过） |

取自同一 `GET /commander/state` 快照的下游 `dependencyEdges`。两条边在放行时 `state` 都是 `done`（上游已 done 时任何档位都判满足），所以本轮**无法用边的 state 区分档位效果**——这正是本轮与「两条都验收后」的关键区别：实际配置是「A=验收后/默认、B=报告后/显式」，而非两条都验收后。

> 观察（如实记录，不改结论）：两条上游的交接说明与实际档位**相反**——A 说明写自己的边「将设为报告后」，实际是默认「验收后」；B 说明写自己的边「保持默认验收后」，实际被改成「报告后」（explicit=true）。本会话只能读现状，无法判定改写发生的时点与原因。

## 4. 结论

- 本轮观察到：A、B 在放行前都已被人验收（done）→ 本卡 `gatingWaitingFor=[]`、已派发运行（status=running）。即「两条上游都 done → 放行」，对任何档位组合都成立，属最宽松的一格。
- **未观测到（不得写成已验证）**：因为两条上游在放行前都已被验收，「B 只报告（review）未验收、A 已验收时本卡是否已放行」这个混合档中间态本轮没有出现；因此「只有一条边（报告后）满足时是否仍被挡」本轮**未观测到**，需要新开一对上游（一条边设报告后、另一条保持验收后，并在一条只 review 未验收、另一条已验收的时点观察）才能验证。
- 本轮实际档位（A=验收后、B=报告后）与任务 goal 里写的预期配置（A=报告后、B=验收后）也相反，所以连「B 未验收则本卡被挡」这一条预期行为本轮也没有被执行到，同样不能据此下结论。

## 上游交接说明（原文引用）

> 【A，task_mxgdh9fb4b76ae】「混合档位 A 完成：写 docs/validation/gate-mixed-2026-12-10/UPSTREAM-A.md，含 2026-12-10 01:00、3 条要点（A 是混合档位测试上游之一；对应边设为报告后；下游还要等 B 被验收）与一行结论。只新增该文件。本会话无 commander_task_report，由指挥官侧整理。」

> 【B，task_mxgdh9fwbbc0e6】「混合档位 B 完成：写 docs/validation/gate-mixed-2026-12-10/UPSTREAM-B.md，含 2026-12-10 01:01（+08:00）、3 条要点（B 是混合档位测试上游之一；对应边保持默认验收后；下游要等 B 被验收才放行）与结论「A 报告后仍被挡、B 报告后也仍被挡，只有 B 验收后下游放行」。只新增该文件。本会话无 commander_task_report，由指挥官侧整理。」

## 说明

本会话没有 commander 工具（`commander_task_get` / `commander_task_report` 均不可用），交付汇报由指挥官侧整理。本轮只新增本文件，未改动上游文件、未动插件源码、未跑构建、未验收或派发其它卡。
