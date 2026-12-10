# 任务板工作区筛选多选（2026-12-11）

## 结论

任务板顶部「工作区」由单选下拉改为多选复选框下拉，主面板与右侧栏 panel 共用同一个
`BoardPage`，行为一致。筛选语义为**选中集合并集**，与优先级 / 会话 / 需求 / 关键词 /
时间范围继续按现有 AND 叠加；「清空筛选」会一并清空工作区选择，整列隐藏等旁路状态不受影响。

## 方案与取舍

- **筛选状态**：`BoardFilter.workspaceId: string` → `BoardFilter.workspaceIds: string[]`。
  这是 **Client 视图状态**，不进任务数据、不进 Host 契约；多选必须用集合，否则无法表达
  「同时选中 N 个工作区」。其余筛选维度类型与语义未改。
- **触发摘要**：0 个 =「全部工作区」；1 个 = 工作区名；N 个 =「N 个工作区」，
  `title` 为完整名单（hover 可见）。
- **「全部工作区」入口**：下拉首行，未选时勾选；点击恒为清空所有工作区单选项。
- **卡片工作区联动**：沿用「点=筛选，再点=取消」的交互；多选状态下点击卡片工作区
  **替换为单个**（`['ws_2']`），而不是追加进集合；集合恰好只剩该工作区时再点则清空。
- **持久化 / URL**：沿用现有筛选行为——`BoardPage` 内 `useState`，不写 URL / localStorage。
  刷新或重开面板回到「全部工作区」，与其它筛选完全一致。
- **缺失工作区**：已选中但当前没有可见卡的工作区仍会追加在下拉末尾（用 id 兜底），
  可继续取消勾选；不因筛选结果收缩而丢失选项。
- **键盘**：触发按钮 Enter/Space 打开；打开后焦点落在首项；↑/↓ 在选项间移动；
  空格勾选/取消；Esc 关闭并把焦点还给触发按钮。空格显式 `preventDefault`，避免
  真实浏览器里原生 checkbox 再翻转一次。
- **点击外部**：打开期间监听 `pointerdown`，点击下拉外部关闭（不常驻 document 监听）。

## 改动文件

- `packages/dsh-commander/src/client/board.ts`：`workspaceIds` 状态、并集匹配、
  `boardWorkspaceFilterOptions` / `boardWorkspaceFilterSummary` /
  `toggleBoardWorkspaceSelection`、卡片点击「替换为单个」。
- `packages/dsh-commander/src/client/BoardPage.tsx`：`BoardWorkspaceMultiSelect` 组件、
  卡片 active 态改为 `workspaceIds.includes`、选项保留缺失工作区。
- `packages/dsh-commander/src/client/styles.ts`：触发按钮、浮层、checkbox 行样式与 focus 态。
- `packages/dsh-commander/src/client/locales.ts`：`board.filter.workspaceMany`、
  `board.filter.workspaceSelection`（zh/en 两份）。
- `packages/dsh-commander/tests/client/board.test.ts`：多选并集、全不选、AND 叠加、
  摘要、选项保留、勾选 helper、卡片替换为单个。
- `packages/dsh-commander/tests/client/harness/board-panel.mjs`：壳内 panel 形态的多选交互、
  摘要 / hover 名单、键盘、卡片联动、清空、隐藏列旁路状态。
- `packages/dsh-commander/tests/client/harness/board-keyword-hide.mjs`：主面板 bundle 的
  多选并集 × 关键词 AND、摘要 / 名单。
- `packages/dsh-commander/tests/client/harness/board-density.mjs`、`board-keyword-hide-shot.mjs`：
  旧单选断言改为读取触发摘要；截图脚本增加多选状态。

## 测试结果（2026-12-11）

```text
pnpm --filter dsh-commander typecheck            PASS
pnpm --filter dsh-commander test                 PASS  1024/1024
node .../harness/board-panel.mjs                 PASS  110/110
node .../harness/board-keyword-hide.mjs          PASS  58/58
node .../harness/board-density.mjs               PASS  43/43
node .../harness/run-harness.mjs                 全量 27 脚本 PASS
```

覆盖到交付标准：

| 要求 | 覆盖 |
|---|---|
| 选多个 / 并集 | 单测 `workspace multi-select filters on the union...`；panel harness 勾选 ws_1 + ws_2 |
| 全不选 / 全部工作区 | 单测空数组；panel harness 点击「全部工作区」 |
| 与其它筛选叠加 | 单测 priority / time / session / requirement / keyword；panel + keyword harness |
| 卡片联动 | 单测替换为单个 / 再点取消；panel harness 点卡片工作区 |
| 键盘 | panel harness ↑/↓、空格、Esc + 焦点返回 |
| 清空筛选 | panel harness 清空后工作区选择一并清空 |
| 已隐藏列不受影响 | panel harness 隐藏 done 列 → 筛选 → 清空 → 列仍隐藏，再手动恢复 |
| 主面板 / panel 一致 | 同一 `BoardPage`；`board-keyword-hide.mjs`（client bundle）+ `board-panel.mjs`（window bundle）分别验证 |

## 截图

- `tests/artifacts/board-workspace-filter/workspace-multi.png`
  —— 选中 2 个工作区，摘要「2 个工作区」。
- `tests/artifacts/board-workspace-filter/workspace-multi-open.png`
  —— 下拉展开，每行 checkbox，两个工作区均勾选。
- `tests/artifacts/board-workspace-filter/keyword-and-workspace.png`
  —— 工作区单选 + 关键词 AND（仅 1 张卡）。

截图由 `board-keyword-hide-shot.mjs` 生成静态 HTML，再用
`tools/dev/board-a2-prod-shot.mjs`（无头 Chrome，深色 1440×900）渲染：

```bash
DSH_COMMANDER_HARNESS_MODULES=/tmp/dshc-harness-modules/node_modules \
  node packages/dsh-commander/tests/client/harness/board-keyword-hide-shot.mjs \
  packages/dsh-commander/lib/client.js
node tools/dev/board-a2-prod-shot.mjs \
  --html packages/dsh-commander/tests/artifacts/board-keyword-hide/workspace-multi.html \
  --out tests/artifacts/board-workspace-filter/workspace-multi.png \
  --width 1440 --height 900 --dark 1
```

## 人工验证步骤

1. 构建并安装/重启后打开任务板（主面板或右侧栏「任务板」页签，二者行为应一致）。
2. 点「工作区」下拉：应看到「全部工作区」+ 每个工作区前的 checkbox；默认勾选「全部工作区」。
3. 勾选 1 个工作区：触发摘要为该工作区名；再勾 1 个：摘要「2 个工作区」，hover 显示名单。
4. 同时设置优先级 / 会话 / 需求 / 关键词：结果应为交集（工作区内部并集）。
5. 点「全部工作区」：工作区勾选清空，其它筛选保留；点「清空筛选」：全部清空。
6. 多选状态下点任意卡片的工作区名：应替换为只选该工作区；再点一次取消。
7. 用键盘打开下拉：↑/↓ 移动、空格勾选、Esc 关闭且焦点回到触发按钮。
8. 先隐藏一列，再设置工作区筛选并「清空筛选」：已隐藏列与「已隐藏 N 列」入口应保持。
