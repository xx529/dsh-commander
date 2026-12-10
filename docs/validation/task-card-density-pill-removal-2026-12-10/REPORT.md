# 任务卡密度 · 去掉顶部混合 pill · 验收记录（2026-12-10 · 第 3 轮）

> 基于 v0.3.25（单卡密度 + 混合 pill）。
> 本轮按用户反馈删除顶部「● 混合」pill；有单卡覆盖时改为**方案 B：顶部按全局基准高亮**。
> 按要求**不发布、不安装**。

## 1. 行为

- **删除 pill**：不再渲染圆点 / 「混合」文案；相关 i18n key、CSS、wrapper、条件分支、`mixedDensity` / `overrideCount` props 一并删除。
- **方案 B**：单卡覆盖不改变顶部选中态。
  - 全局 `detailed` → 顶部「详细」保持 `aria-pressed=true` / `data-active=true`。
  - 全局 `compact` → 顶部「紧凑」保持选中。
  - 卡片本身通过 `data-density` 展示哪些卡被单独切换。
- **其余不变**：
  - 顶部点击仍是「全部切详细 / 全部切紧凑」，并清空全部单卡覆盖。
  - 单卡按钮（详细卡右下操作区、紧凑卡右上 hover）不变。
  - 覆盖表 `dshc:board-density-overrides:v1` 按 taskId 持久化；刷新保留。
  - 切换不影响筛选、排序、列宽、拖动、进详情。
  - 单卡切换仍走 motionSignature → 现有 FLIP；全局切换仍由 resetKey 重测落位。

## 2. 删除项

| 位置 | 删除 |
|---|---|
| `BoardPage.tsx` | `.dshc-board-density-wrap`、`.dshc-board-density-mixed` JSX、`mixedDensity` / `overrideCount` props、`cardOverrideCount` / `mixedDensity` state 计算、`data-mixed` |
| `styles.ts` | `.dshc-board-density-wrap`、`.dshc-board-density-mixed`、`::before` 圆点、`[data-mixed='true']`；`margin-left: auto` 回到 `.dshc-board-density` |
| `locales.ts` | `board.density.mixed`、`board.density.mixedHint`（zh/en） |
| 测试 | 删除 pill 文案/样式断言；新增「有覆盖时顶部 aria-pressed 符合方案 B、且无 pill」断言 |
| 截图夹具 | 不再读取 pill 文案，改为输出 `topDetailedPressed` / `topCompactPressed` / `mixedPillPresent` |

源码中不再有 `dshc-board-density-mixed` 的渲染或样式；只有测试里的「不存在」回归断言保留。

## 3. 改动文件

| 文件 | 改动 |
|---|---|
| `packages/dsh-commander/src/client/BoardPage.tsx` | 移除 pill 分支与混合态 props；顶部按 `density` 直接高亮 |
| `packages/dsh-commander/src/client/styles.ts` | 删除 pill/wrapper 样式，密度控件恢复自身贴右 |
| `packages/dsh-commander/src/client/locales.ts` | 删除 mixed 文案 |
| `packages/dsh-commander/tests/client/board-styles.test.ts` | 删除 pill 样式断言；锁控件贴右、无 pill 选择器 |
| `packages/dsh-commander/tests/client/locales.test.ts` | 删除 mixed 文案断言 |
| `packages/dsh-commander/tests/client/harness/board-density.mjs` | 覆盖时顶部高亮断言（方案 B）、无 pill 断言 |
| `packages/dsh-commander/tests/client/harness/board-density-shot.mjs` | 混合态顶部状态输出 |
| `docs/design/task-card-density-overrides-2026-12-10.md` | 设计改为方案 B，更新前后对比截图 |
| `docs/validation/task-card-density-overrides-2026-12-10/REPORT.md` | 加历史说明，指向本报告 |

未改任务数据模型、Host、筛选/排序、单卡按钮逻辑、覆盖表存储逻辑。

## 4. 命令与结果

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
| `node --test` | **996/996 pass** |
| build | host / client / window 通过；`lib/client.js` 约 1.006MB |
| `board-density.mjs` | **42/42 checks passed** |
| 全量 client harness | **PASS**（27 个脚本） |

### 方案 B 断言

- 全局 detailed + 单卡 compact：顶部 `detailed aria-pressed=true`、`compact=false`，无 pill。
- 全局 compact + 单卡 detailed：顶部 `compact=true`、`detailed=false`，无 pill。
- 顶部点击仍清空覆盖，所有卡统一形态。
- 覆盖表刷新后保留；顶部仍按全局基准高亮。

## 5. 截图

目录：`docs/design/task-card-density-overrides-2026-12-10/`

| 文件 | 内容 |
|---|---|
| `mixed-top-before-after.png` | 顶部控件去掉前 / 后对比：前有「● 混合」且两选项都不高亮；后无 pill、全局「详细」高亮。前图取自 v0.3.25 的 `mixed-top.png`，后图从新 `mixed.png` 裁切 |
| `mixed.png` | 去掉 pill 后的 1440×900 混合态全板（每列 1 张紧凑，共 5 张） |

生成：

```bash
DSH_COMMANDER_HARNESS_MODULES=/tmp/dshc-harness-modules/node_modules \
  node packages/dsh-commander/tests/client/harness/board-density-shot.mjs
node tools/dev/board-density-card-shot.mjs --html packages/dsh-commander/tests/artifacts/board-density/mixed.html \
  --out docs/design/task-card-density-overrides-2026-12-10/mixed.png --width 1440 --height 900
```

## 6. 边界

- 方案 B 下顶部不再提示「存在单卡覆盖」；用户从卡片本身判断哪些卡不同。这是本轮的明确取舍。
- 截图用真实 client bundle + 真实 CSS 的无头 Chrome 渲染，不是 live Desktop 截图。
- 本轮未发布/未安装；live Desktop 仍是 v0.3.25。
