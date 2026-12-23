# 看板筛选栏稳定性修复 + 隐藏列条件（2026-12-23，第 6 轮）

> 任务：`task_mxzr6esed1f01a`（第 6 轮）。
> 基线：`master` @ `a13c9eb`（v0.4.14 发布记录）。
> 本轮功能提交：`05f2f2c2ce2a2baf0e5ff936c99f94346b1491d0`。
> 边界：只改筛选区布局/状态呈现；不改筛选逻辑、排序、任务状态与计数语义；未发版/未安装。

## 1. 根因

v0.4.14 折叠栏在输入关键词后变高：

- 折叠时切换按钮不含激活徽标（宽 71px）；输入后出现「已启用 1 项」徽标，按钮涨到约 134px；同时「清空筛选」从隐藏变为显示，操作组再加 64px；
- 顶部一行总宽超限后，操作组被 flex-wrap 挤到第二行；关键词输入框（`flex:1`）此时占满第一行剩余宽度，从 285px 骤变到 511px（760px 截图场景），造成「输入后框变宽、筛选栏变高、右侧操作掉行」；
- 展开时关键词的独立标签行还把顶部头部撑成两行；筛选按钮/关键词/清空/密度的字号、圆角、高度规格不完全一致（密度外框 radius 7、字号 10.5）。
- 工具栏里的「已隐藏 N 列（…）· 恢复」是一条独立旁路提示，未纳入筛选条件与「已启用 N 项」计数。

## 2. 修复

### 2.1 布局宽度稳定

- **徽标槽位常驻**：`.dshc-board-filter-active` 始终渲染；无筛选时 `visibility:hidden` 保留占位；宽屏固定 `width:60px`，窄屏（容器 ≤700px）收为 `width:18px` 数字胶囊（完整「已启用 N 项」文案仍通过视觉隐藏文本提供无障碍名称）。不随输入/徽标出现改变按钮宽度。
- **清空按钮常驻**：不再按 active 条件卸载；无筛选时 disabled，宽度一直保留（宽屏 64px；容器 ≤700px 收为 24px 图标按钮）。
- **关键词输入**：`flex:1 1 100px; min-width:70px`，即只由可用空间决定宽度；当徽标/清空常驻后，输入前后宽度完全一致。
- 操作组只在展开态 ≤600px 时整行；折叠态保持右侧贴边；窄屏密度切换组可换行，但关键词始终在第一行。

### 2.2 展开顶部单行与控件统一规格

- 删除展开态关键词独立 `<span>关键词</span>` 标签行（保留 `aria-label` 与 placeholder），头部在折叠/展开都是同一行高度。
- 统一 `.dshc-board-filter-toggle` / `.dshc-board-filter-input` / `.dshc-board-filter-clear` / `.dshc-board-density`：
  `height:24px; border-radius:6px; font-size:11px; box-sizing:border-box;`；密度内部选项 `height:20px; font-size:11px`，外框 padding 1px，视觉尺寸与输入框/筛选按钮一致。

### 2.3 隐藏列纳入筛选条件

- 工具栏顶部的「已隐藏 N 列（…）· 恢复」独立提示已移除（折叠/展开顶部都不再渲染）。
- 展开筛选面板新增「显示列」条件项（`.dshc-board-filter-columns`，整行网格）：5 个状态列各一个 checkbox，勾选=显示；取消勾选=隐藏该列。隐藏列时出现「全部显示」按钮一键恢复。
- 隐藏列状态计入 `boardFilterActiveCount`：`hiddenColumnCount > 0` 时 +1（与关键词/优先级/工作区/会话/需求/时间并列，总计最多 7 项）。
- 保留既有「清空筛选」语义（清空的是 filter 维度，不恢复已隐藏列）；恢复隐藏列通过「显示列」checkbox 或「全部显示」完成，持久化 key 不变（`dshc:board-hidden:v2`）。

## 3. 改动文件

- `packages/dsh-commander/src/client/BoardPage.tsx`
- `packages/dsh-commander/src/client/board.ts`
- `packages/dsh-commander/src/client/locales.ts`
- `packages/dsh-commander/src/client/styles.ts`
- `packages/dsh-commander/tests/client/board-styles.test.ts`
- `packages/dsh-commander/tests/client/board.test.ts`
- `packages/dsh-commander/tests/client/harness/board-panel.mjs`
- `docs/validation/board-filter-stability-2026-12-23/`

## 4. 验证

```bash
pnpm --filter dsh-commander typecheck   # PASS
pnpm --filter dsh-commander test        # 1226 pass / 0 fail
pnpm --filter dsh-commander build       # PASS（host/client/window）
node packages/dsh-commander/tests/client/harness/board-panel.mjs
# 139/139 PASS
```

新增/更新的断言覆盖：

- 默认折叠、展开/收起、关键词常驻、唯一输入框、空/有筛选计数（含隐藏列 +1）；
- 徽标槽位/清空按钮常驻（无筛选时也占位），样式固定宽度与窄屏紧凑形态；
- 隐藏列作为展开面板的「显示列」条件：checkbox 勾选态、隐藏/恢复、全部显示、localStorage 持久化行为不回归；
- 工具栏 actions 中不再出现旧恢复提示；
- 统一顶部控件高度/圆角/字号/box-sizing。

全量 client harness：除既有基线失败 `interact.mjs` 的 `current-round session row shows workspace and session title`（273/274，与本轮无关）外全部通过；`board-keyword-hide` 58/58、`board-filter-scroll` 42/42、`board-panel` 139/139。

### 4.1 真实布局测量（Chrome，隐藏 3 列 + 关键词空/有）

在隐藏 3 列（待派发、受阻、已验收）的同一页面上，对比「关键词空（已启用 1 项 = 隐藏列）」与「关键词『优化』（已启用 2 项）」：

| 视口 | 空/有筛选后 筛选栏高度 | 关键词框宽（空 → 有） | 关键控件位置 |
|---|---|---|---|
| 1680px | 41 → 41px | 1308 → 1308px | 全部同 y，无换行 |
| 760px | 41 → 41px | 388 → 388px | toggle 136px、clear 64px、density 110px 坐标一致 |
| 420px | 41 → 41px | 130 → 130px | 全部同 y，无换行、无溢出 |
| 320px | 73 → 73px | 178 → 178px | 首行「筛选 + 关键词」不变，操作组同 y=93 换行 |

## 5. 截图

760px：空关键词（隐藏列条件 → 已启用 1 项）→ 输入「优化」（已启用 2 项），布局完全一致：

![760 空关键词](760-before-keyword.png)

![760 输入关键词后](760-after-keyword.png)

760px 展开：顶部单行（筛选/关键词/清空/密度同高），下方「显示列」条件与 checkbox：

![760 展开](760-expanded.png)

420px：折叠态前后一致、单行：

![420 空关键词](420-before-keyword.png)

![420 输入关键词后](420-after-keyword.png)

420px 展开：

![420 展开](420-expanded.png)

320px 折叠（操作组换行，关键词仍可见）：

![320 折叠](320-after-keyword.png)

1680px 折叠：

![1680 折叠](1680-after-keyword.png)

> 截图来自静态导出 DOM 的隐藏列场景（`board-keyword-hide-shot` 生成的 hidden-three，实际 React 状态）；空/有筛选两态通过设置徽标文本、input 值与 checkbox 属性复现展示状态；交互、实际状态与筛选计数由 board-panel harness 139/139 验证。
