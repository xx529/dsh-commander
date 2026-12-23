# 看板筛选区可折叠（2026-12-23，第 2 轮）

> 任务：`task_mxzr6esed1f01a`。工作区 `/Users/lzx/Documents/GitHub/dsh-commander`。
> 基线：`master` @ `9967b2d`（上一轮响应式筛选区）。
> 本轮功能提交：`55c199500467cdc25cd094360109c7388f61e3e3`。
> 边界：只改筛选区折叠交互与样式；不改筛选逻辑、排序、任务状态与计数语义；未发版/未安装。

## 1. 交互方案

- **默认折叠**：看板顶部筛选区只显示一行紧凑头部：
  - 「筛选」按钮（筛选图标 + 文本 + 展开/收起 chevron）；
  - 有生效筛选时显示徽标「已启用 N 项」；
  - 「清空筛选」（有筛选时显示，折叠且无筛选时隐藏）；
  - 详细/紧凑密度切换、`显示 N/N` 计数常驻。
- 点击「筛选」按钮展开完整筛选面板：关键词、优先级、工作区多选、会话、需求、时间字段/时间范围/自定义日期；再次点击收起。
- **不折叠任何筛选能力**：所有控件始终挂载在 DOM，折叠态仅通过 `hidden` 隐藏（关键词 + 字段网格），展开后状态原样保留。
- **状态保留**：筛选条件、关键词、密度、计数、排序不因折叠/展开重置；`filterOpen` 放在 `BoardPage`，切到回收站再回来保持当前展开状态；**不持久化到 localStorage**，刷新后默认折叠。
- 键盘/无障碍：`aria-expanded`、`aria-controls` 指向字段面板（React `useId` 保证多实例唯一），按钮可聚焦；`title` 随状态切换「展开筛选 / 收起筛选」。

## 2. 断点与窄屏行为

沿用上一轮容器查询（`container-name: board-filters`）：

| 宽度 | 折叠态 | 展开态 |
|---|---|---|
| 1680px | 头部单行，高约 41px | 头部 + 6 列等宽字段网格 |
| 760px | 头部单行，高约 41px | 头部 + 4 列字段网格（约 160px 高） |
| 420px | 头部单行，高约 41px，无横向溢出 | 头部 + 2 列字段网格（约 241px 高） |
| 320px | 紧凑入口，操作组可换行 | 2 列字段网格，无横向溢出 |

折叠态操作组只在展开时强制占满一行（`data-open='true'`），折叠时保持右侧贴边，因此 420px 仍是一行；折叠且无筛选时隐藏禁用的清空按钮。

## 3. 改动文件

- `packages/dsh-commander/src/client/BoardPage.tsx`
- `packages/dsh-commander/src/client/board.ts`（新增 `boardFilterActiveCount`）
- `packages/dsh-commander/src/client/locales.ts`
- `packages/dsh-commander/src/client/styles.ts`
- `packages/dsh-commander/tests/client/board.test.ts`
- `packages/dsh-commander/tests/client/board-styles.test.ts`
- `packages/dsh-commander/tests/client/harness/board-panel.mjs`
- `docs/validation/board-filter-collapse-2026-12-23/`（报告与截图）

## 4. 验证

```bash
pnpm --filter dsh-commander typecheck   # PASS
pnpm --filter dsh-commander test        # 1224 pass / 0 fail
pnpm --filter dsh-commander build       # PASS（host/client/window）
node packages/dsh-commander/tests/client/harness/board-panel.mjs
# 124/124 PASS
```

新增 board-panel 断言覆盖：

- 默认折叠（`aria-expanded=false`、`data-open=false`、字段网格与关键词隐藏）；
- 折叠入口与筛选面板的 `aria-controls` 关联；
- 点击展开、再次折叠；
- 折叠后筛选仍生效（high 条件保持 1 张卡）、徽标「已启用 1 项」；
- 折叠/展开保留优先级条件、密度选择、显示计数；
- 折叠态可直接清空筛选，清空后恢复 6 张卡并移除徽标；
- 展开后关键词/优先级/工作区/会话/需求/时间等全部控件仍可访问。

全量 client harness：除既有基线失败 `interact.mjs` 的 `current-round session row shows workspace and session title`（273/274，历史已确认与本轮无关）外全部通过。

## 5. 截图

宽屏折叠 / 展开：

![宽屏折叠](collapsed-wide-1680.png)

![宽屏展开](expanded-wide-1680.png)

760px 折叠 / 展开：

![760 折叠](collapsed-760.png)

![760 展开](expanded-760.png)

420px 折叠 / 展开：

![420 折叠](collapsed-420.png)

![420 展开](expanded-420.png)

> 截图为静态导出 DOM 的折叠/展开两态（通过设置 `data-open` / `hidden` / `aria-expanded` 复现），交互切换与状态保留由 board-panel harness 验证。折叠态高度：1680/760/420 均为 41px，展开态 760px 约 160px、420px 约 241px。
