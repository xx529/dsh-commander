# 任务卡密度切换 · 验收记录（2026-12-10）

> 范围：`dsh-commander` Client 看板。目标是在筛选栏右侧加「详细 / 紧凑」切换，
> 紧凑卡只显示标题 + 工作区；不改任务数据模型、筛选与排序逻辑。
> 设计说明：[`docs/design/task-card-density-2026-12-10.md`](../../design/task-card-density-2026-12-10.md)。

## 1. 改动文件（本任务）

| 文件 | 改动 |
|---|---|
| `packages/dsh-commander/src/client/board.ts` | `BoardDensity` 类型、`BOARD_DENSITY_STORAGE_KEY`、`BOARD_DENSITY_EVENT`、`normalizeBoardDensity` / `readStoredBoardDensity` / `storeBoardDensity`。 |
| `packages/dsh-commander/src/client/BoardPage.tsx` | 密度 state、同文档自定义事件 + 跨窗口 storage 同步、筛选栏 segmented control、紧凑卡条件渲染（标题 + 工作区）。 |
| `packages/dsh-commander/src/client/styles.ts` | 密度分段控件、紧凑卡 51px 两行、单行标题省略、列体间距 5px。 |
| `packages/dsh-commander/src/client/useBoardMotion.ts` | `resetKey`：密度切换时取消在飞动画并重测落位，避免旧卡高被当成 FLIP 起点。 |
| `packages/dsh-commander/src/client/locales.ts` | zh/en 密度文案与 tooltip。 |
| `packages/dsh-commander/tests/client/board.test.ts` | 密度归一化 / 存储往返。 |
| `packages/dsh-commander/tests/client/board-styles.test.ts` | 分段控件贴右、紧凑卡尺寸与单行省略。 |
| `packages/dsh-commander/tests/client/card-layout.test.ts` | 工作区 chip 被两种密度共用后的源码结构断言。 |
| `packages/dsh-commander/tests/client/locales.test.ts` | 密度 key 的 zh/en spot check。 |
| `packages/dsh-commander/tests/client/harness/board-density.mjs` | 新增 jsdom harness：默认详细、切紧凑、筛选/排序不变、持久化、主面板与侧栏同步、点卡进详情。 |
| `packages/dsh-commander/tests/client/harness/board-density-shot.mjs` | 新增截图夹具：30 张卡 → 详细 / 紧凑 / 侧栏紧凑三份 HTML。 |
| `packages/dsh-commander/tests/client/harness/run-harness.mjs` | 把 `board-density.mjs` 纳入全量 harness。 |

未改 Host、任务状态机、`filterBoardTasks` / `groupBoardTasks` / 排序函数；未改任务数据字段。

## 2. 命令与结果

```bash
pnpm --filter dsh-commander typecheck
pnpm --filter dsh-commander test
pnpm --filter dsh-commander build
DSH_COMMANDER_HARNESS_MODULES=/tmp/dshc-harness-modules/node_modules \
  node packages/dsh-commander/tests/client/harness/board-density.mjs
DSH_COMMANDER_HARNESS_MODULES=/tmp/dshc-harness-modules/node_modules \
  node packages/dsh-commander/tests/client/harness/run-harness.mjs
```

| 步骤 | 结果 |
|---|---|
| typecheck | 通过（host + client 两个 tsconfig） |
| `node --test` | **985/985 pass**（含并发工作树中的运行中活动测试） |
| build | host / client / window 产物构建通过；`lib/client.js` 996,171 bytes（sha256 `25b797cb…c56850`） |
| `board-density.mjs` | **23/23 checks passed** |
| 全量 client harness | **PASS**（27 个脚本；含新增 `board-density.mjs`，也含并发的 `board-activity`） |

### 密度 harness 覆盖

1. 默认 `detailed`，分段控件两段、详细段 `aria-pressed=true`。
2. 工作区 chip 先筛到 4 张；切紧凑后仍是 4 张，列内顺序与筛选 select 值不变。
3. 紧凑卡每张只有标题 + 工作区：身份行/底行/依赖条/徽标/操作按钮都不渲染；标题 `title` 保留全称。
4. `localStorage['dshc:board-density:v1'] === 'compact'`；卸载重挂后仍是紧凑。
5. 主面板与右侧栏页签同时挂载：任一侧切换，另一侧通过 `dshc:board-density-changed` 同步。
6. 紧凑卡点击仍打开任务详情，并可通过遮罩关闭。
7. 密度切换时 `useBoardMotion` 走 `resetKey` 重测落位，不把旧卡高当成 FLIP 起点；`board-motion.mjs` 28/28。

## 3. 截图与几何实测

截图目录：`docs/design/task-card-density-2026-12-10/`

| 形态 | 视口 | 卡宽 | 卡高 | 结论 |
|---|---|---|---|---|
| 详细卡 | 1440×900 | 252px | 121–144px（均值 123.2） | 列内容 794–805px > 可视 733px，需滚动 |
| 紧凑卡 | 1440×900 | 252px | **51px（全部一致）** | 30 张全部一屏放下（列内容 = 可视 733px） |
| 侧栏紧凑卡 | 560×900 | 162px | **51px（全部一致）** | 长工作区名完整显示，标题单行省略 |

截图生成：

```bash
DSH_COMMANDER_HARNESS_MODULES=/tmp/dshc-harness-modules/node_modules \
  node packages/dsh-commander/tests/client/harness/board-density-shot.mjs
node tools/dev/board-a2-prod-shot.mjs --html packages/dsh-commander/tests/artifacts/board-density/detailed.html \
  --out docs/design/task-card-density-2026-12-10/detailed.png --width 1440 --height 900
node tools/dev/board-a2-prod-shot.mjs --html packages/dsh-commander/tests/artifacts/board-density/compact.html \
  --out docs/design/task-card-density-2026-12-10/compact.png --width 1440 --height 900
node tools/dev/board-a2-prod-shot.mjs --html packages/dsh-commander/tests/artifacts/board-density/compact-sidebar.html \
  --out docs/design/task-card-density-2026-12-10/compact-sidebar.png --width 560 --height 900
```

## 4. 边界与取舍

- 紧凑卡按「只留两项」砍掉：优先级、需求、会话、轮次、运行时长/步数、时间、能力、依赖 chip、受阻原因、动作徽标、hover 操作图标。状态由泳道列头表达；未读/待确认仍用原有描边，不占内容位。
- 卡片跨列拖拽本来就不存在（状态机约束）；列宽拖拽、双击复位、隐藏列后的宽度重分配保留。
- 密度偏好只写 `localStorage`，不写 Host、不进入任务数据。
- 验收环境为隔离 harness + 无头 Chrome，不替代用户 live Desktop 走查；安装/重启由用户自行执行。
- 同一工作树还存在另一组未提交的「运行中活动」改动（`BoardActivity.tsx` / `activity.ts` / `host/query/tool-activity.ts` 等），不属于本任务；本任务截图夹具不注入 `runtime.activity`，因此截图保持「标题 + 工作区」两项。两组改动共用 `data-density` / `dshc-board-card-compact-workspace`，已在 CSS 中让工作区 chip 与活动指示器按同一 flex 行自适应，避免长工作区名被静态预留宽度截断。
