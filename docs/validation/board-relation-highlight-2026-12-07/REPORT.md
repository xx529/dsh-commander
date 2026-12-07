# 看板关联外框统一虚线 + 整组高亮验收（2026-12-07）

> 范围：只改 dsh-commander 插件 Client（关系图抽象、卡片外框、悬停/聚焦高亮）。
> Host / 路由 / 存储 / SSE / 任务数据模型未改；未重装 profile、未重启 DSH。

## 1. 结论

- 依赖与共享会话的外框线型统一为 `dashed`，颜色保留：依赖蓝（`--dshc-board-accent`）、共享会话紫（`--dshc-session-accent`）。
- 悬停 / 键盘聚焦任一任务卡，从该卡出发沿合并关系图 BFS 求连通分量：
  - 组内卡全部亮起（每张按自己参与的关系画虚线外框，命中两种关系时画两圈）；
  - 组外卡淡出到 `opacity: .3`；
  - 移出 / 失焦恢复。
- 关系图可注册：新增关系只需加一条 `BoardRelationEdge`（id + accent + neighbors），邻接、传递高亮、淡化、颜色全部自动参与，不改高亮逻辑。
- 现有 board-motion 悬停约定不变：只有真正 `:hover` 的那张卡轻微抬升，其余组内卡只高亮、不放大。

## 2. 共享会话判定口径

- 高亮只认任务当前绑定的 **`primarySessionId`**（`TaskView` 直接字段，Host `buildTaskView` 已下发）。
- 同一非空 `primarySessionId` 下至少 **2 张可见卡**（`boardVisibleTasks`：排除 cancelled/archived/未知状态）才建立会话边。
- 快照 `workSessions` 仍只用于悬停提示里的会话标题/`+M`，**不参与高亮**；避免「另一张卡在回收站或旧轮次」把整板误淡化。
- 缺省 / 空串 `primarySessionId` 的卡只参与依赖等其它关系。

## 3. 实现

| 文件 | 改动 |
|---|---|
| `packages/dsh-commander/src/client/board.ts` | 新增 `BoardRelationEdge` / `BoardRelationContext` / `buildBoardRelationIndex` / `relationGroup`；注册 `DEPENDENCY_RELATION`（`dependsOn` 无向边）与 `SESSION_RELATION`（`primarySessionId` 分组）；一次构建合并双向邻接表、`relationsByTask`、`accentById` |
| `packages/dsh-commander/src/client/BoardPage.tsx` | 关系索引 memo；悬停/抽屉卡 BFS 求整组；`data-rel-chain/active/secondary/dim/kinds`；组内卡按关系注册表写 `--dshc-rel-ring*`；保留 `data-dep-*` / `data-session-*` 兼容属性 |
| `packages/dsh-commander/src/client/styles.ts` | `[data-rel-chain]` / `[data-rel-active]` 统一 1px/1.5px `dashed` outline；双关系用 `::after` 画第二圈虚线；`[data-rel-dim]` 淡出；动效目标槽隐藏 `::after` |
| `packages/dsh-commander/tests/client/board.test.ts` | 依赖+会话传递、新增关系只注册即可参与、可见性/回收站/workSessions 口径 |
| `packages/dsh-commander/tests/client/board-styles.test.ts` | 两种关系同为 dashed、颜色变量分离、双圈第二圈、淡出选择器 |
| `packages/dsh-commander/tests/client/harness/interact.mjs` | 聚焦 q（q←p 依赖、p~r 同会话）高亮 q/p/r、组外 3 张淡出；鼠标悬停同一组；移出恢复；双关系两圈颜色 |

刻意没有做：没有改 Host、任务状态机、派发确认、SSE、存储；没有新增接口；没有把关系图判定散落到卡片/样式里。

## 4. 行为证据（jsdom harness）

fixture：`task_p` 依赖 `task_q`；`task_p` 与 `task_r` 共享 `sess_1`；`task_a/task_b/task_d` 无关。

- 聚焦 `task_q`（关系链 A→B、B~C 中的 B 侧）：
  - `task_q` `data-rel-active=true`、`data-rel-kinds=dependency`；
  - `task_p` `data-rel-chain=true`、`data-rel-kinds=dependency session`；
  - `task_r` `data-rel-chain=true`、`data-rel-kinds=session`；
  - 其余 3 张 `data-rel-dim=true`。
- `task_p` 同时命中两种关系：`data-rel-secondary=true`，内联样式含 `--dshc-rel-ring: var(--dshc-board-accent)` 与 `--dshc-rel-ring-2: var(--dshc-session-accent)`。
- 鼠标 `mouseover` / `mouseout` 与键盘 focus / blur 得到同一组、同一恢复结果。
- 依赖连线覆盖层仍只在悬停卡参与依赖关系时绘制；共享会话不画线。

## 5. 验证结果

| 项 | 结果 |
|---|---|
| `pnpm --filter dsh-commander typecheck` | PASS |
| `pnpm --filter dsh-commander test` | 846/846 PASS |
| `pnpm --filter dsh-commander build` | PASS（host + client + window） |
| `run-harness.mjs` 全量 | PASS，合计 612 checks |
| `interact.mjs` | 250/250 PASS（新增 5 条关系图断言） |
| `board-motion.mjs` | 28/28 PASS，p50 2.060ms / p95 2.620ms（不回归） |
| 构建产物 SHA-256 | `lib/client.js` `1967749014b22e611dafcbe49fbf7450c18c84e01a4335b70ae0d0e604b4a592`；`lib/window.js` `4b619034542419aab3d780f194643708b9a04374c26093492c13225844970036` |

## 6. 已知边界

1. 一张卡同时参与两种关系时画两圈（outline + `::after`）；超过两种关系只参与连通高亮，不再无限叠框（CSS 只剩这两个圈层）。若将来需要 3+ 圈，再改为独立 ring 元素。
2. harness 的 jsdom 无真实主题/布局，虚线像素与深浅主题观感仍需 live 硬刷新走查；本轮未安装、未重启，live 验证由用户决定时机。
3. `interact.mjs` 运行结束有一条既有 React `act(...)` 测试环境警告（来自 CommanderOverlay 的异步更新，不是看板逻辑报错）；harness 退出码 0，无应用 `console.error`。
4. 共享会话高亮口径仍是 `primarySessionId`；若产品要求「任一轮会话共享即关联」，需另定语义后扩一条关系边（数据已在 Host 记录里，不必新增接口）。
