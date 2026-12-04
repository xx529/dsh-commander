# 「任务看板」侧栏快捷入口严重回归修复（主区域被切走）· 2026-12-04

> 版本：v0.2.34 → **v0.2.35**（patch）
> 结论：**已修复**。卡片点击不再改变主区域；看板直接渲染在 better-sidebar 右侧栏页签里。
> 关联：v0.2.34 的功能说明见 [`../task-board-sidebar-entry-2026-12-04/REPORT.md`](../task-board-sidebar-entry-2026-12-04/REPORT.md)（其点击流程已作废）。

## 1. 用户现象

- 点击 better-sidebar 开始页的「任务看板」卡片后，看板出现在**主区域（会话/对话区）**；
- 主区域被切到 `commander-board` 主面板，用户找不到回到原会话的入口；
- 期望：看板显示在**右侧栏**（better sidebar 区域内），主会话区保持不变。

## 2. 根因

v0.2.34 的卡片代理页（`packages/dsh-commander/src/client/BoardCardEntry.tsx`）在挂载后执行：

```ts
openBoardFromCard({ openBoard, tabId, ctx })
// 内部：
openBoard()                                  // layout.selectPanel('commander-board') —— 切走主区域
ctx.get('sidebarRight')?.close(tabId)        // 关掉右侧栏临时页签
```

- `openBoard` 来自 `index.tsx` 的 `layout.selectPanel(BOARD_PANEL_ID)`，直接把 DSH 的主面板从当前会话切到 commander 看板；
- 代理页随即关闭右侧栏页签，看板只剩主面板这一处；
- `BoardPage` 虽然声明了 `closeBoard` prop，但组件只解构 `{ store, t, openSession }`，**没有任何“返回对话”按钮**；左侧会话列表的点击也不会重置主面板选择，于是用户没有可见的返回路径。

## 3. 修复

### 3.1 行为

- 卡片点击仍由 better-sidebar/宿主在右侧栏打开一个 `commander-board` 页签；
- 卡片内容组件**直接把 `BoardPage` 渲染在这个页签里**，并带 `data-commander-board-sidebar="true"` 标记；
- **不调用 `layout.selectPanel`**，主区域保留当前会话/当前面板；
- **不自动关闭页签**：用户可以用页签自己的 × 关闭，随时回到会话；
- 重复点击卡片由 `single: true` 聚焦已有页签，不产生第二个。

### 3.2 改动文件

| 文件 | 改动 |
|---|---|
| `packages/dsh-commander/src/client/BoardCardEntry.tsx` | 删除 `useEffect`/`openBoard`/关页签逻辑；页签内容直接渲染 `BoardPage`（`store` + `t` + `openSession`）。 |
| `packages/dsh-commander/src/client/board-card.ts` | 删除 `openBoardFromCard`（切主面板 + 关页签）；保留动态注册/注销与会话判定。 |
| `packages/dsh-commander/src/client/index.tsx` | `createBoardCard({ store, t, openSession })`；不再依赖 `layout`；导出 `createBoardCard` 供 harness 直接渲染。 |
| `packages/dsh-commander/tests/client/board-card.test.ts` | 删除旧点击测试；新增源码护栏：卡片模块不得出现 `.selectPanel(` 或 `ctx.get('sidebarRight')`；必须直接渲染 `<BoardPage>`。 |
| `packages/dsh-commander/tests/client/harness/board-card.mjs` | 新增 jsdom harness：真实 `lib/client.js` + 真实 `BoardPage` 渲染，断言看板在右侧栏内容里、主面板未切换、页签未自动关闭。 |
| `packages/dsh-commander/tests/client/harness/run-harness.mjs` | 纳入 `board-card.mjs`（全量 16 个脚本）。 |

## 4. 已经被切走的临时恢复办法

DSH 的 layout 主面板选择是**瞬态状态**（不持久化）：

- 源码：`@deepseek-ai/dsh-client-ui-layout/src/client/stores.ts:13`（“Transient layout preferences”）、
  `:81`（`panelInfo: { activePanelId: null }`）。
- 因此**刷新 Web GUI 页面（Cmd/Ctrl+R）或重启 DSH** 就会把 `activePanelId` 重置为 `null`，主区域回到当前会话。
- 不需要清 localStorage；也不要继续在 v0.2.34 里点这张卡片（会再次切走）。

升级到 v0.2.35 并重启后，卡片点击不再触碰主区域，因此该问题不会再出现。

## 5. 验证

| 项 | 结果 |
|---|---|
| typecheck | PASS |
| 单测 | **789 / 789 PASS** |
| build / build:client | PASS |
| verify-bundle | PASS（`ok:true`） |
| 新增 `board-card.mjs` | **13 / 13 PASS**：看板在右侧栏页签内渲染、任务行可见、`selectPanel` 调用 0 次、页签 `close` 调用 0 次 |
| 全量 client harness | **PASS**：16 个脚本（smoke 53/53、board-card 13/13、interact 245/245、bubble 6/6 等） |

## 6. 取舍

- 右侧栏默认较窄，看板五列按 180px 最小宽度**横向滚动**；需要更宽时可拖宽右侧栏或全屏右侧栏。
- 看板的详情抽屉仍渲染在右侧栏容器内（宽度受限），这是“不碰主区域”的直接代价。
- 左侧栏原有的「任务看板」主面板入口保持不变；它仍会切换主区域（这是该入口的既有语义），与本次侧栏卡片无关。
