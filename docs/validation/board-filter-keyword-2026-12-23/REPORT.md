# 看板筛选区：关键词常驻 + 移除显示计数（2026-12-23，第 4 轮）

> 任务：`task_mxzr6esed1f01a`（第 4 轮）。
> 基线：`master` @ `41afcc0`（v0.4.13 发布记录）。
> 本轮功能提交：`dc30b934e4049ca3d40484b4566a46c424bc21d3`。
> 边界：只改筛选区工具栏布局与显示统计；不改筛选逻辑、排序、任务状态与计数语义；未发版/未安装。

## 1. 本轮改动

### 1.1 关键词输入常驻折叠态

- 关键词 `<input>` 从「仅展开时可见」改为**始终渲染在头部行**：位于「筛选 ▾」按钮右侧。
- 折叠态通过 CSS 隐藏关键词的标题文字（`data-open='false' .dshc-board-filter-keyword > span { display:none }`），只保留输入框，保持单行紧凑；`aria-label` 与 placeholder 仍可识别。
- 展开态恢复「关键词」标题 + 输入框；整个页面始终只有 **1 个** `.dshc-board-filter-input`，不存在展开面板里的第二份输入或值不同步。
- 折叠态可直接输入关键词筛选；展开/收起、清空都不重置输入值；`filterOpen` / 筛选状态仍在 `BoardPage` 中。

### 1.2 移除「显示 N/N」统计

- 删除筛选栏中的 `.dshc-board-filter-count` 节点（折叠态与展开态都不再渲染）。
- 删除对应 CSS 规则与 `board.filter.summary` 中英文 key，并删除 `BoardFilterBar` 的 `shown` / `total` 入参与调用点传值。
- 看板卡片/列计数、能力计数、隐藏列恢复计数等其它含义的计数未动。

### 1.3 响应式

沿用容器查询：600 / 420 / 240px。

- 关键词 `flex: 1 1 100px; min-width: 90px`，宽屏自动伸长，窄屏可收缩到可用宽度。
- 折叠态 1680 / 760 / 420px 均为 **41px 单行**（420px 关键词约 169px，无横向溢出）。
- 320px：第一行保留「筛选 ▾ + 关键词」（关键词约 187px），操作组（详细/紧凑）换到第二行，总高约 73px；关键词仍可见可用。
- 展开态 760px 约 160px、420px 约 241px；字段网格仍按 4/2 列等宽排列。

## 2. 改动文件

- `packages/dsh-commander/src/client/BoardPage.tsx`
- `packages/dsh-commander/src/client/locales.ts`
- `packages/dsh-commander/src/client/styles.ts`
- `packages/dsh-commander/tests/client/board-styles.test.ts`
- `packages/dsh-commander/tests/client/harness/board-panel.mjs`
- `packages/dsh-commander/tests/client/harness/board-keyword-hide.mjs`
- `packages/dsh-commander/tests/client/harness/board-filter-scroll.mjs`
- `packages/dsh-commander/tests/client/harness/board-filter-shot.mjs`
- `packages/dsh-commander/tests/client/harness/board-keyword-hide-shot.mjs`
- `docs/validation/board-filter-keyword-2026-12-23/`（本报告与截图）

## 3. 验证

```bash
pnpm --filter dsh-commander typecheck   # PASS
pnpm --filter dsh-commander test        # 1224 pass / 0 fail
pnpm --filter dsh-commander build       # PASS（host/client/window）
node packages/dsh-commander/tests/client/harness/board-panel.mjs
# 130/130 PASS
```

新增/更新的 board-panel 断言：

- 折叠态关键词输入常驻且可直接输入，DOM 中只有一个 `.dshc-board-filter-input`；
- 折叠态输入关键词即时筛选，显示「已启用 1 项」；
- 展开后关键词值与筛选结果保留；再次收起仍保留；
- 折叠态清空关键词筛选恢复全部结果；
- 筛选栏在折叠/展开/筛选后均不渲染 `.dshc-board-filter-count`；
- 既有折叠/展开、密度、优先级、工作区、会话、需求、时间等断言继续通过。

全量 client harness：除既有基线失败 `interact.mjs` 的 `current-round session row shows workspace and session title`（273/274，历史多轮已确认与本轮无关）外全部通过；`board-keyword-hide` 58/58、`board-filter-scroll` 42/42。

## 4. 截图

宽屏折叠 / 展开（关键词常驻、无显示计数）：

![宽屏折叠](collapsed-wide-1680.png)

![宽屏展开](expanded-wide-1680.png)

760px 折叠 / 展开：

![760 折叠](collapsed-760.png)

![760 展开](expanded-760.png)

420px 折叠 / 展开：

![420 折叠](collapsed-420.png)

![420 展开](expanded-420.png)

320px 折叠：

![320 折叠](collapsed-320.png)

> 截图来自静态导出 DOM 的折叠/展开两态（设置 `data-open` / `hidden` / `aria-expanded` 复现）；交互切换、关键词输入保值和计数移除由 board-panel harness 130/130 断言验证。
