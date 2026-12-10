# 已开工任务的人用依赖编辑器（方案 A）· 验证报告

> 日期：2026-12-10（Asia/Shanghai）
> 任务：`task_mxgeeytj1f38ef`（high，工作区 `dsh-commander`）
> 基线：master `4c68190`（依赖连线档位标签已推送）
> 实现提交：`72911b4` `feat(deps): 已开工任务的人用依赖编辑器（补/删边 + 补投 + 审计）`
> 收尾提交：`3b1d2e8` `fix(client): 已开工任务的依赖浮层也显示「下一轮等待」`
> 依据：`docs/architecture/dependency-backfill-entry-evaluation-2026-12-10.md` §5/§7/§8.4；
> 契约：`docs/architecture/dependency-backfill-contract-patch.md`
> 未发版、未安装、未重启 live DSH；版本仍 `0.3.21`。

---

## 1. 交付内容

| # | 要求 | 实现 |
|---|---|---|
| 1 | 人用 API + 看板入口，可对 `draft/proposed/queued/running/review/blocked(任意 round)` 编辑依赖；终态与 pending dispatch 拒绝 | 新路由 `POST /commander/tasks/:id/dependencies`（全量替换 + CAS），抽屉「编辑依赖」编辑器（添加/移除/原因/保存） |
| 2 | 只给人用，指挥官 `set_dependencies` 守卫不动 | 工具守卫原样；`handoff-e2e` R1 running/review 拒绝断言、`task-update-tools` queued 拒绝用例继续通过 |
| 3 | 补边只影响下一次派发，不打断当前会话；chip 文案「下一轮等待」 | 路由不调 `stopTaskSessions`/不改状态；卡片 chip 加「下一轮」小标 + tooltip；抽屉状态与提示改「下一轮等待」，并显式写「当前轮不受影响」 |
| 4 | 补边后新上游已有材料且下游已开工 → 立即补投一条 `[task-handoff]` | 新 `afterDependenciesBackfilled(taskId)`：draft/proposed 走 ready 入队；started 调 `deliverHandoffFor`，材料去重仍用 `handoffSeen` |
| 5 | 审计：谁/何时/补前补后/可撤销 | timeline `type='set_dependencies'`、`actor='user'`、`deps{added,removed}`、`changes[{dependsOn,before,after}]`、可选 `reason`；客户端 5 秒撤销（同一路由写回旧数组，二次审计） |
| 6 | 防环（≤5、无自环）、不新增门控不变量 | 复用 `validateDependsOn` + 写事务内复检；未改状态机/门控 |

## 2. 改动文件

实现（13）：

- `packages/dsh-commander/src/host/api/routes/handlers.ts` — 新增 `handleTaskDependenciesSet`
- `packages/dsh-commander/src/host/api/server.ts` — 路由注册 + `ApiDeps.dependencyNotifier` 类型
- `packages/dsh-commander/src/host/tasks/dependencies.ts` — `DEPENDENCY_EDITABLE_STATUSES` / `dependencyEditable`
- `packages/dsh-commander/src/host/tasks/notifications.ts` — `afterDependenciesBackfilled` + `deliverHandoffFor` 抽取
- `packages/dsh-commander/src/host/tasks/audit.ts` — 依赖审计支持 `reason`
- `packages/dsh-commander/src/client/state.ts` — `setTaskDependencies` HTTP
- `packages/dsh-commander/src/client/store.ts` — store 方法
- `packages/dsh-commander/src/client/TaskModal.tsx` — 依赖编辑器 + 下一轮文案
- `packages/dsh-commander/src/client/BoardPage.tsx` — 保存/撤销接线 + chip「下一轮」
- `packages/dsh-commander/src/client/DependencyGatePopover.tsx` — chip 浮层状态文案同步「下一轮等待」（收尾提交）
- `packages/dsh-commander/src/client/board.ts` — `isStartedTaskStatus` / `edgeWaitsNextRound`
- `packages/dsh-commander/src/client/styles.ts` — 编辑器与 chip 样式
- `packages/dsh-commander/src/client/locales.ts` — zh/en 新 key
- `docs/architecture/dependency-backfill-contract-patch.md` — 契约补丁

测试（5）：

- `packages/dsh-commander/tests/integration/task-dependencies-set.test.ts`（新增 6 例）
- `packages/dsh-commander/tests/client/board.test.ts`（下一轮判定）
- `packages/dsh-commander/tests/client/harness/board-dependency-gate.mjs`（31 → 43 checks，覆盖编辑器）
- `packages/dsh-commander/tests/client/harness/message-images.mjs`（两条异步断言改有界等待；全量复跑时序问题，不是产品回归）
- `packages/dsh-commander/tests/client/harness/README.md`（计数与实测记录）

## 3. 验证结果

| 项 | 命令 | 结果 |
|---|---|---|
| typecheck | `pnpm --filter dsh-commander typecheck`（host + client 分跑） | PASS |
| 单测/集成 | `pnpm --filter dsh-commander test` | **958/958 PASS**（基线 951 + 新增 7） |
| 构建 | `pnpm --filter dsh-commander build` | PASS（host/client/window） |
| 原生壳 | `pnpm --filter dsh-commander build:native` | PASS |
| Client harness | `run-harness.mjs`（24 脚本） | **PASS，784 checks**；含 `board-dependency-gate 43/43`、`board-edge-label 18/18` |
| M2/M3 e2e | `tests/e2e/m23-e2e.mjs` | **29/29 PASS，0 FAIL，2 INFO** |
| handoff e2e | `tests/e2e/handoff-e2e.mjs` | **48/48 PASS**（R1 running/review 拒绝断言原样通过） |

新增集成用例覆盖：

1. `review` 可补：状态保持 `review`、`dependsOn` 写入、timeline `actor=user`/`before→after`/`deps`/`reason`、补投恰好一条 `[task-handoff]`、`handoffSeen` 落库、重复提交幂等；
2. `blocked round≥2` 可补；新上游只有 `reportSummary` 时补投文案为「报告先到，尚未验收」；
3. 终态 `done/cancelled/archived` 400；`draft/proposed/queued/running` 均可；
4. pending dispatch 409 且不写依赖；
5. ≤5/自环/重复/cancelled 目标/成环/未知任务/CAS 冲突；
6. 删边（放宽）清 `dependencyNotifiedAt`、审计记 removed。

构建产物 SHA-256（0.3.21 + 本轮源码，未发版）：

```
e432ab4388fc40d16783c6f3ecde3410b859cf0ea98cdd4d8650955b88e3ac28  lib/client.js
c0825a61f86141d5cf9a9fa54703d974e693752932f223f0eb05670e8b2d7edc  lib/window.js
d642ed5c4da92dae97a54f2ecb1e800fe6c818fffdea7b693772b8e6466a760a  lib/host/index.js
07ac6104de6ca8a05ca9925329189126f856c86b08f08f8f0a6bcb6d5370aed0  native/dist/darwin-arm64/dsh-commander-shell
```

最终复核在 `3b1d2e8`（Host 源码与 `72911b4` 相同）上重跑：typecheck PASS、958/958 单测、build、
build:native、24 脚本 784 checks harness、m23 29/29、handoff 48/48。

## 4. 语义默认（评估 §8.4 未拍板处，按任务口径实现）

| # | 拍板点 | 本轮取值 |
|---|---|---|
| Q1 | 是否现在做入口 | 做方案 A（本卡） |
| Q2 | 权限 | **只人**；指挥官 `set_dependencies` 守卫不变 |
| Q3 | `running` 是否允许补 | 允许；不打断、下一轮生效 |
| Q4 | `review` 是否允许补 | 允许 |
| Q5 | `blocked round≥2` | 放开（任意 round） |
| Q6 | 默认档位 | 沿用 `done`（验收后）；不在补边事务内写 `report` |
| Q7 | 补后是否立即补投 | 是（新上游已有 `acceptNote`/`reportSummary` 时） |
| Q8 | 是否发 `[task-dependencies-changed]` | 本轮不做（v1 边界） |
| Q9 | 是否允许人从已开工任务删边 | 允许（同一编辑器） |
| Q10 | 是否「补边即暂停」 | 不做；暂停仍独立 |

## 5. 需要用户拍板 / 后续可选项

1. **是否发版**：本轮按要求不发版；改动已在 master `72911b4`，需发版 + 安装 + 用户手动重启后 live 才可见。只动已有 client 文件时硬刷新即可，但 Host 新增路由/文件需要重装 + 重启。
2. **live 走查**：隔离 e2e/harness 已覆盖语义与 UI 装配；真实 Desktop 的编辑器暗色主题、窄抽屉滚动仍需重装后人工走查一次。
3. **方案 B**（指挥官只增不删）：未做；若真实往返频繁再评估。会改 `handoff-e2e` R1 断言。
4. **`[task-dependencies-changed]`**：未做；如果希望指挥官在下次派发前主动知道「B 被补了 A」，再单开。
5. **同事务选档位**：未做；补边后要 `report` 档仍走逐边浮层（两条独立审计）。

## 6. 边界

- 只改 `packages/dsh-commander` 与本轮新增契约文档；未改 `docs/architecture/dependency-gate-*`、`docs/design/dependency-gate-*`、`docs/validation/gate-*`、`tests/artifacts/**` 等未跟踪文件，未删除/未提交。
- e2e 只写隔离 `DSH_HOME` 与 `tests/artifacts/**`；未碰 live。
- 未改状态机、门控谓词、`turn/start`/`report`/`recover` 语义；未新增门控不变量。
