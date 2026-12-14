# 看板筛选/列内滚动依赖连线残留 · 第 2 轮验证记录

- 日期：2026-12-14（Asia/Shanghai）
- 任务：`task_mxmpsn6kcd545f`
- 范围：只改 Client 看板依赖连线渲染层（`BoardDependencies.tsx` / `board.ts`）与测试/验证夹具；不改依赖数据、任务状态、Host 契约或 SQLite。
- 结论：上一轮修复保留；本轮补上「被列滚动/列容器裁剪但仍在 DOM 的卡片」判断后，用户截图场景（待派发 2 张 → 待验收 10/筛选后 6、已验收 15/筛选后 6，列内真实滚动、多维筛选、多扇出跨列）不再出现悬空线。

## 1. 线上版本核对

| 项 | 值 |
|---|---|
| live 已安装版本 | `dsh-commander 0.4.0` |
| live `lib/client.js` SHA-256 | `d666e5f6c15163961f1a472c1a8ef371ca9b787f33bfef9de495fe960da6473a` |
| 仓库 0.4.0（HEAD，含 `c5115aa`）构建 `lib/client.js` SHA-256 | 同上（逐字节一致） |
| 旧 bundle 特性检查 | 包含 `visibleDependencyEdges`（`c5115aa` 的上一轮修复代码） |

结论：用户线上加载的**确实是含 `c5115aa` 的 0.4.0 新 bundle**；问题不是旧 bundle / 缓存未刷新，而是上一轮修复未覆盖「列内滚动被裁剪」场景。本轮修复需重新发版/安装新 bundle 后生效（纯 Client 改动；安装后硬刷新页面即可，若按仓库流程覆盖安装则按安装结果决定是否重启）。

## 2. 残留根因

上一轮把 DOM 里存在 `[data-task-id]` 的卡片都当作「当前可见卡片」。但看板每个列体 `.dshc-board-column-body` 是可滚动裁剪容器（`overflow-y: auto`），待验收列 10 张卡只有部分在列可视区内：

- 被滚出列滚动区的卡片**仍在 DOM 中**，`getBoundingClientRect()` 仍返回矩形坐标（位于列可视区之外/列底下方）；
- 上一轮 `boxes` / `visibleIds` 因此仍包含这些卡片，`visibleDependencyEdges` 也认为两端可见，于是从待派发卡画出的虚线终点落向被裁剪卡片所在位置；SVG 覆盖层只在 columns-wrap 边缘裁剪，看起来就是延伸到列底部/屏幕空白处或没有卡片的位置；
- 列内的滚动/筛选后重排、容器高度变化（筛选栏展开）、列宽变化、卡片动效结束等场景也需要在裁剪区变化后按新矩形重算，上一轮监听没有覆盖列体尺寸与 WAAPI 动效结束。

## 3. 修复方式

- `packages/dsh-commander/src/client/board.ts`
  - 新增纯函数 `isBoardCardVisibleInClips(box, clips, tolerance=0.5)`：卡片矩形必须完整落在所有裁剪框内（部分被裁也视为不可见，避免线端落在被裁边缘）；零尺寸/非有限矩形不可见；四边全 0 的未布局占位裁剪框不参与裁剪（兼容无布局单测/jsdom 夹具）。
- `packages/dsh-commander/src/client/BoardDependencies.tsx`
  - `DependencyOverlay.draw()` 收集卡片到 `columns-wrap` 之间 `.dshc-board-column-body` 与 `.dshc-board-columns` 的裁剪矩形（换算成覆盖层坐标），只有完整未被裁剪的卡片进入 `visibleIds` / `boxes`；任一端不可见由 `visibleDependencyEdges` 整条隐藏；锚点卡被裁剪时清空连线。
  - 标签避让仍量全部已渲染卡片内容（含部分可见卡），避免标签压到卡片可见部分。
  - 重算触发补齐：保留 `MutationObserver`（卡片增删）、`ResizeObserver`（wrap/卡片），新增观察 `.dshc-board-columns` 与各 `.dshc-board-column-body` 的尺寸变化；scroll 事件继续在当前/捕获容器监听；新增观察看板根节点 `data-motion-active`（WAAPI 动效结束不派发 `animationend`，结束后按最终矩形重算）并监听 `transitionend`；`layoutKey`/`renderedCardIds` 保持包含筛选结果、隐藏列、密度、列宽。
  - 上一轮修复（`visibleDependencyEdges`、筛选清悬停、滚动容器重绑等）保留。

## 4. 测试与验证证据

### 4.1 新增/更新的自动化测试

- `packages/dsh-commander/tests/client/board.test.ts`：新增 `isBoardCardVisibleInClips` 单测（列内滚出/部分裁剪/横向裁剪/子像素容差/未布局裁剪框/零尺寸/NaN）。
- `packages/dsh-commander/tests/client/harness/board-filter-scroll.mjs`（新增，已注册进 `run-harness.mjs` 与 `harness/README.md`）：复现用户截图的夹具（待派发 2、待验收 10/筛选 6、已验收 15/筛选 6，多扇出跨列 reverse 依赖），覆盖列内滚到底/中间/恢复顶部、工作区/需求/优先级/时间筛选、隐藏列恢复、容器高度/列宽变化、卡片动效结束；每条边断言「两端卡片实际完整可见 + 连线坐标对齐卡片矩形」。
- `packages/dsh-commander/tests/client/harness/board-filter-scroll-live.mjs` + `tools/dev/board-filter-scroll-probe.mjs`（新增浏览器夹具/探针）：真实 `lib/client.js` + 真实 CSS 布局 + 无头 Chrome，列内真实滚动，验证并截图。

### 4.2 实测结果

| 命令/场景 | 结果 |
|---|---|
| `pnpm --filter dsh-commander typecheck` | 通过（Host + Client） |
| `pnpm --filter dsh-commander test` | **1158/1158 通过** |
| `pnpm --filter dsh-commander build` | 通过（host/client/window） |
| `node .../harness/board-filter-scroll.mjs`（新 bundle） | **42/42 通过** |
| 同一 harness 跑旧 0.4.0 bundle（HEAD，仅回退本轮两文件构建） | **21/42**：旧实现把被列裁掉的 `r_6` 连线也画出来（`r_6->p_1`、`r_6->p_2` 等悬空线断言失败），证明新增测试能在旧代码上失败 |
| `node tools/dev/board-filter-scroll-probe.mjs`（真实 Chrome） | **15/15 通过**；真实列滚动 `scrollHeight=1298 > clientHeight=733`；未筛选顶部/中间/底部、工作区筛选 6/6 顶部/底部、清空筛选恢复全部无悬空线 |
| 回归 harness | `board-filter-edges 15/15`、`board-edge-label 18/18`、`board-keyword-hide 58/58`、`board-dependency-gate 43/43`、`smoke 58/58`、`board-card 14/14`、`board-density 43/43`、`board-motion 28`、`board-drawer-input 14/14`、`board-activity-shot`、`settings-v4 47/47`、`board-panel 110/110`、`window-ball 7/7`、`hover-trigger 8/8` 等通过 |

全量 `run-harness.mjs` 中另有两项**与本次改动无关的既存失败**：

- `interact.mjs`：`269/270`，失败断言 `current-round session row shows workspace and session title`；用未修改的线上 0.4.0 bundle 复跑同样失败（`269/270`），确认不是本轮引入。
- `counts.mjs`：在 `backdropFilter.includes('blur')` 处报 `TypeError`（当前 `/tmp` jsdom 版本不提供 `backdropFilter` 计算样式）；本轮未改 `window-styles.ts` / `window.js` 逻辑。

### 4.3 浏览器截图（真实 CSS 布局）

目录：`docs/validation/board-filter-dependency-edges-round2-2026-12-14/`

- `01-unfiltered-top.png`：未筛选，待验收 10 张列内顶部；只连可见 r_1..r_5，被列底裁掉的 r_6 不画线
- `02-unfiltered-middle.png`：待验收列滚到中间；只连窗口内卡片
- `03-unfiltered-bottom.png`：滚到底部；只连可见的 r_6（r_1..r_5 被裁不残留）
- `04-filtered-6-6-top.png`：工作区筛选后待验收 6 / 已验收 6，顶部无悬空线
- `05-filtered-6-6-bottom.png`：筛选 6/6 后滚到底，r_6 进入可视区并接回连线
- `06-restored.png`：清空筛选恢复 2/10/15，连线恢复且对齐

完整探针报告与截图另见 `packages/dsh-commander/tests/artifacts/board-filter-scroll/`（由脚本生成，不入库）。

## 5. 改动文件

- `packages/dsh-commander/src/client/board.ts`
- `packages/dsh-commander/src/client/BoardDependencies.tsx`
- `packages/dsh-commander/tests/client/board.test.ts`
- `packages/dsh-commander/tests/client/harness/board-filter-scroll.mjs`
- `packages/dsh-commander/tests/client/harness/board-filter-scroll-live.mjs`
- `packages/dsh-commander/tests/client/harness/run-harness.mjs`
- `packages/dsh-commander/tests/client/harness/README.md`
- `tools/dev/board-filter-scroll-probe.mjs`
- `docs/validation/board-filter-dependency-edges-round2-2026-12-14/REPORT.md` + 6 张截图

未安装到 live、未重启、未 push。
