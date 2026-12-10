# 看板运行中卡片实时活动 · 验证记录（2026-12-10）

## 1. 范围

给 `dsh-commander` 看板「运行中」卡片增加当前会话工具活动（Host `runtime.activity` 只读投影 + Client 详细/紧凑两种展示）。契约见 `docs/architecture/board-card-activity-contract-patch.md`。

不改任务数据模型、状态机、派发、7 张表、路由与 SSE 事件名，不引入新后端服务。

## 2. 改动

| 层 | 文件 |
|---|---|
| Host | `src/host/query/tool-activity.ts`（新增：tool/call、tool/result 折叠、参数摘要、失败/停止降级） |
| Host | `src/host/query/task-runtime.ts`（活动字段、增量事件、150ms 合并推送、会话停止收口） |
| Client | `src/client/activity.ts`（新增：视图模型、相对时间/耗时、空态与失败态推导） |
| Client | `src/client/BoardActivity.tsx`（新增：详细卡活动块、紧凑指示、hover 浮层） |
| Client | `src/client/BoardPage.tsx`、`types.ts`、`styles.ts`、`locales.ts`（接入、类型、样式、zh/en 字典） |
| 测试 | `tests/unit/task-activity.test.ts`、`tests/client/activity.test.ts`、`tests/client/harness/board-activity-shot.mjs` |
| 文档 | `docs/architecture/board-card-activity-contract-patch.md` |

## 3. 验证命令与结果

```bash
pnpm --filter dsh-commander typecheck   # 通过
pnpm --filter dsh-commander test        # 985 tests, 985 pass
pnpm --filter dsh-commander build       # host + client + window 产物构建通过
DSH_COMMANDER_HARNESS_MODULES=/tmp/dshc-harness-modules/node_modules \
  node packages/dsh-commander/tests/client/harness/run-harness.mjs
# [harness] PASS（26 个脚本，含 board-activity-shot.mjs）
```

`board-activity-shot.mjs` 断言：详细卡活动块只出现在带 `runtime.activity` 的 running 卡；工具名/摘要/状态/3 行时间线；会话停止与思考中态；hover 浮层 5 条工具且卡片高度不变；紧凑卡单行脉冲点 + 工具名且不渲染详细块；queued 卡无活动块。

## 4. 截图

均由 `board-activity-shot.mjs` 生成自包含 HTML（真实 `lib/client.js` + `STYLES`/`WINDOW_STYLES`，mock 任务数据），再用 `tools/dev/board-a2-prod-shot.mjs` 无头 Chrome 截图：

| 文件 | 内容 |
|---|---|
| `docs/validation/board-activity-2026-12-10/board-full.png` | 1440×1100 全板：运行中列含工具执行中/思考中/会话停止三种状态 |
| `docs/validation/board-activity-2026-12-10/running-detailed.png` | 运行中列特写 |
| `docs/validation/board-activity-2026-12-10/running-hover.png` | hover 浮层展开（5 条工具、成功/失败、耗时、更新时间） |
| `docs/validation/board-activity-2026-12-10/running-hover.png`（特写） | hover 浮层特写 |
| `docs/validation/board-activity-2026-12-10/running-compact.png` | 紧凑密度：单行脉冲点 + 工具名，卡片高度 51px 不变 |

## 5. 边界与未验证项

- 未在 live Desktop 安装本改动：按仓库规则不自动重装/重启 DSH；截图来自 client harness，不是 live 会话。
- live 端到端（真实模型工具调用 → SSE → 看板刷新）需用户重装并重启后走查；Host 事件口径已用 fake session/event 单测覆盖。
- 工具事件按 `callId` 配对；若一轮并行工具超过 `recent` 上限 5 且更早调用的结果晚到，该条结果不回填（卡片仍显示 5 条最近轨迹）。这是看板有界展示的取舍，不影响任务状态。
