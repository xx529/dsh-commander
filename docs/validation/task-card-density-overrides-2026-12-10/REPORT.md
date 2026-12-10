# 任务卡密度 · 单卡独立切换 · 验收记录（2026-12-10）

> 历史记录：本报告对应 v0.3.25 的「混合 pill」版本。第 3 轮已按用户反馈移除 pill，当前行为见 `docs/validation/task-card-density-pill-removal-2026-12-10/REPORT.md`。

> 基于已发布并安装的 v0.3.24（全局密度切换）。
> 设计说明：[`docs/design/task-card-density-overrides-2026-12-10.md`](../../design/task-card-density-overrides-2026-12-10.md)。
> 本轮按要求**不发布、不安装**，只落源码、构建与隔离验证。

## 1. 行为

- 顶部 `详细 / 紧凑`：全局基准 + 一键重置；点击时把所有卡设成该形态并清空全部单卡覆盖。
- 每张卡都有单卡切换：
  - 详细卡：右下 hover 操作区第一枚（向上双箭头，`折叠为紧凑卡`），后有 1px 分隔线。
  - 紧凑卡：右上角 hover / 键盘聚焦出现（向下双箭头，`展开为详细卡`），不占布局。
- 有效形态 = `overrides[taskId] ?? globalDensity`。
- 存在与全局不同的单卡时：顶部两个选项都不高亮，左侧出现中性 `● 混合` pill；tooltip 给出覆盖数量与重置方式。
- 单卡切回全局值：自动删除该 taskId 的覆盖；顶部混合态消失。
- 切换不影响筛选、排序、列宽、隐藏列、拖动、进详情；按钮点击 `stopPropagation`。

## 2. 状态与持久化

| key | 值 |
|---|---|
| `dshc:board-density:v1` | 全局 `'detailed' \| 'compact'`（沿用） |
| `dshc:board-density-overrides:v1` | `{ [taskId]: 'detailed' \| 'compact' }`，只存与全局不同的卡 |

- 单卡写入覆盖表；顶部全局写入同时清空覆盖表。
- 同文档自定义事件携带完整 `{ density, overrides }`；跨窗口监听两个 storage key 并重读两者。
- 损坏/未知值整表丢弃；`__proto__` / `constructor` / `prototype` 等 key 不接收。
- 混合态只统计当前 `state.tasks` 中真实存在且与全局不同的覆盖，归档卡的旧覆盖不会误显示混合。

## 3. 动效

- 全局切换：`useBoardMotion` 的 `resetKey: density` 变化 → 取消在飞动画、重测当前布局、直接落位。
- 单卡切换：`resetKey` 不变；`motionSignature` 加入每张可见卡的 `taskId:effectiveDensity` → 签名变化触发一次 FLIP 事务：
  - 被切换卡高度变化；
  - 同列下方卡片由现有 FLIP 平滑过渡；
  - 其他列不参与位移。
- 不新增动画实现、不改动效阈值。

## 4. 改动文件

| 文件 | 改动 |
|---|---|
| `packages/dsh-commander/src/client/board.ts` | 覆盖表类型、解析/读写、`boardCardDensity` / `toggleBoardCardDensity`、组合写入与完整事件载荷。 |
| `packages/dsh-commander/src/client/BoardPage.tsx` | 覆盖 state、有效密度、混合态、顶部 pill、单卡按钮、motionSignature。 |
| `packages/dsh-commander/src/client/styles.ts` | 混合 pill、紧凑卡右上 hover 按钮、操作区分隔线。 |
| `packages/dsh-commander/src/client/locales.ts` | 折叠/展开 tooltip、混合 pill 文案（zh/en）。 |
| `packages/dsh-commander/tests/client/board.test.ts` | 覆盖表解析/持久化、有效密度、toggle 回全局。 |
| `packages/dsh-commander/tests/client/board-styles.test.ts` | 混合 pill、单卡按钮 hover-only、分隔线；修正媒体查询切片。 |
| `packages/dsh-commander/tests/client/card-layout.test.ts` | 两种卡片按钮位置、事件、motion 签名/resetKey 结构断言。 |
| `packages/dsh-commander/tests/client/locales.test.ts` | 新文案 zh/en spot check。 |
| `packages/dsh-commander/tests/client/harness/board-density.mjs` | 单卡切换、混合态、全局重置、持久化、主/侧栏同步、键盘可达。 |
| `packages/dsh-commander/tests/client/harness/interact.mjs` | 详细卡操作顺序加 `toggle-density`。 |
| `packages/dsh-commander/tests/client/harness/board-density-shot.mjs` | 新增 `mixed.html`。 |
| `tools/dev/board-density-card-shot.mjs` | 新增 hover 特写/全板截图工具。 |

未改 Host、任务状态机、筛选/排序纯函数、任务数据模型。

## 5. 命令与结果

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
| typecheck | 通过（host + client） |
| `node --test` | **990/990 pass** |
| build | host / client / window 通过；`lib/client.js` 约 1.006MB |
| `board-density.mjs` | **42/42 checks passed** |
| 全量 client harness | **PASS**（27 个脚本） |

### 密度 harness 覆盖

1. 默认详细；详细卡操作区第一枚是 `toggle-density`，`aria-label=折叠为紧凑卡`。
2. 单卡折叠只改该卡；不打开详情；顶部进入混合态（两个选项都不高亮、出现「混合」pill）。
3. 覆盖写入 `dshc:board-density-overrides:v1`；紧凑卡右上按钮 `aria-label=展开为详细卡`，键盘可聚焦。
4. 单卡切回详细：删除覆盖、混合态消失、顶部详细恢复高亮。
5. 顶部「详细」清空覆盖，所有卡统一详细。
6. 全局紧凑后单卡展开 → 只该卡详细；顶部混合；顶部「紧凑」再一键清空覆盖。
7. 重新挂载后全局紧凑与单卡覆盖都保留；顶部仍混合。
8. 主面板与右侧栏页签：全局值与单卡覆盖双向同步。
9. 紧凑卡点击仍打开任务详情。

## 6. 截图

目录：`docs/design/task-card-density-overrides-2026-12-10/`

| 文件 | 内容 | 实测 |
|---|---|---|
| `detailed-card.png` | 详细卡 hover：操作区第一枚向上双箭头 | 卡 252×123；按钮 22×20，opacity 1；target=compact |
| `compact-card.png` | 紧凑卡 hover：右上向下双箭头 | 卡 252×51；按钮 20×18，opacity 1；target=detailed |
| `mixed.png` | 1440×900 全板：每列 1 张紧凑（共 5 张）+ 顶部混合 pill | 覆盖表 5 条；pill 文案「混合」 |
| `mixed-top.png` | 混合态顶部控件特写 | `● 混合` pill + 两个选项都不高亮 + 显示 30/30 |

生成：

```bash
DSH_COMMANDER_HARNESS_MODULES=/tmp/dshc-harness-modules/node_modules \
  node packages/dsh-commander/tests/client/harness/board-density-shot.mjs
node tools/dev/board-density-card-shot.mjs --html packages/dsh-commander/tests/artifacts/board-density/detailed.html \
  --out docs/design/task-card-density-overrides-2026-12-10/detailed-card.png --task task_running_2 --clip 1 --scale 3
node tools/dev/board-density-card-shot.mjs --html packages/dsh-commander/tests/artifacts/board-density/compact.html \
  --out docs/design/task-card-density-overrides-2026-12-10/compact-card.png --task task_running_2 --clip 1 --scale 3
node tools/dev/board-density-card-shot.mjs --html packages/dsh-commander/tests/artifacts/board-density/mixed.html \
  --out docs/design/task-card-density-overrides-2026-12-10/mixed.png --width 1440 --height 900
```

## 7. 边界

- 详细卡按钮放在右下既有 hover 操作区而不是右上：右上已被未读/待确认徽标占用，放右上会压徽标或缩标题；右下操作区零布局成本。紧凑卡右上空闲，用右上角。
- 单卡按钮 hover-only；键盘通过 Tab 可达（`:focus-within` 显示）。
- 截图用真实 client bundle + 真实 CSS 的无头 Chrome 渲染，不是 live Desktop 截图；本轮未发布/未安装。
- v0.3.24 基线的运行中活动指示器仍在紧凑卡工作区行右侧；密度按钮在右上/操作区，两者不重叠。
