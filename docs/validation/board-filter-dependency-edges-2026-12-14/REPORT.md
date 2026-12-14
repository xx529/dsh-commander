# 看板筛选后依赖连线同步修复 · 验证记录

- 日期：2026-12-14（Asia/Shanghai）
- 任务：`task_mxmpsn6kcd545f`
- 范围：只改 Client 看板依赖连线渲染层与相关测试/文档；不改依赖数据、任务状态或 Host 契约。
- 结论：筛选/搜索/隐藏列/布局变化后，依赖连线只按当前实际渲染（DOM 可见）的卡片集合重算；任一端不可见即整条边隐藏；恢复筛选、滚动、缩放与列恢复后保持对齐。

## 根因

原实现（`BoardDependencies.tsx` `DependencyOverlay` + `BoardPage.tsx`）：

1. 连线图从 snapshot 过滤后的 `tasks` 推导（`dependencyClosure` 还会把不在集合内的 `dependsOn` id 也收进链），而矩形只靠绘制瞬间查一次 DOM；可见卡片集合、密度/布局变化并不都进入 `layoutKey`（只有 `filteredTasks.length`），筛选/搜索/隐藏列/密度切换时缺少稳定的可见集合重算触发。
2. 卡片被筛选移出 DOM 不会触发 `mouseleave`；旧实现只在列隐藏时清悬停态，筛选隐藏悬停卡后 `hoveredTaskId` 仍残留，后续恢复或布局变化会按过期锚点继续画链。
3. 列容器滚动监听在挂载时只绑定当时的 `.dshc-board-column-body`；隐藏列再恢复后新建的列 body 不会重新绑定，滚动后连线坐标可能停留在旧位置，指向空白处。

## 修复方式

- `packages/dsh-commander/src/client/board.ts`
  - `dependencyClosure()` 只连当前任务集合里实际存在的节点（隐藏/缺失 id 不再参与连通分量）。
  - 新增纯函数 `visibleDependencyEdges(tasks, activeTaskId, visibleTaskIds)`：以当前可见卡片集合为准，两端任一不可见/锚点不可见/空结果/单卡无依赖 → 不返回该边。
- `packages/dsh-commander/src/client/BoardDependencies.tsx`
  - `DependencyOverlay.draw()` 先收集 DOM 实际渲染卡片的 id/矩形，`activeTaskId` 不在可见集合就清空连线；边由 `visibleDependencyEdges` 生成，端点都从本次 DOM 矩形取坐标；标签/避让仍使用全板渲染卡片内容框。
  - 重算触发补全：`MutationObserver` 观察卡片列表增删（筛选/搜索/分页/隐藏列）、`ResizeObserver` 观察容器与每张卡片尺寸、wrap 捕获阶段滚动监听 + 当前列 body 直接监听（`layoutKey` 变化时重绑）、窗口 resize、动画结束事件。
- `packages/dsh-commander/src/client/BoardPage.tsx`
  - 新增可见渲染卡集合 `renderedCardIds`（过滤筛选/隐藏列/终态）并纳入 `layoutKey`，同时把 `density` 纳入布局签名；覆盖层传入 `visibleBoardTasks`。
  - 过滤后若 `hoveredTaskId`/`hoveredDependencyEdge` 指向已隐藏任务，立即清空，避免恢复筛选时凭空复现旧链。
- 测试：
  - `packages/dsh-commander/tests/client/board.test.ts`：`visibleDependencyEdges` 可见集合/单端隐藏/锚点隐藏/空结果/单卡片/隐藏节点不串联；`dependencyClosure` 忽略不在集合内的依赖。
  - `packages/dsh-commander/tests/client/harness/board-filter-edges.mjs`（新增，注册进 `run-harness.mjs`）：15 项断言覆盖扇出、筛选隐藏单个依赖、隐藏锚点、空结果、单卡片、恢复筛选、密度切换位移、隐藏列恢复后滚动容器对齐。
  - `packages/dsh-commander/tests/client/harness/README.md`：登记新 harness。

## 验证结果

| 命令 | 结果 |
|---|---|
| `pnpm --filter dsh-commander typecheck` | 通过（Host + Client） |
| `pnpm --filter dsh-commander test` | **1117/1117 通过**（新增 2 个纯函数测试） |
| `node .../harness/board-filter-edges.mjs`（真实 `lib/client.js` + jsdom） | **15/15 通过** |
| `board-edge-label.mjs` / `board-keyword-hide.mjs` / `board-dependency-gate.mjs` 回归 | 18/18、58/58、43/43 通过 |

未安装、未重启、未 push。
