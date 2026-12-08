# 任务卡 A2「三行归属」生产落地验证

> 日期：2026-12-08
> 任务：task_mxdb5dl31268f7（第 3 轮）
> 范围：按第 2 轮 A2 定稿落地到 `packages/dsh-commander/src/client`；只改看板卡片/高亮相关代码。
> **未安装、未重启 DSH**；live 仍是旧构建，需用户自行决定安装/重启时机。

![生产实现 vs A2 原型](shots/compare-production-vs-prototype.png)

---

## 0. 结果摘要

- 需求 / 工作区 / 会话三行独立，每行统一 `ICON + 文本 + 右侧状态`；右侧状态固定 52px（窄列 46 / 42）。
- 会话 icon 改为 terminal prompt；tag / folder / terminal 统一 14 viewBox、1.2 stroke、13px（窄列 12px）。
- 高亮：需求 = 卡面暖色场；会话 = 卡顶 2px 紫线 + 会话行文字转紫；叠加 = 一面 + 一边，无第二圈框。
- 右缘 rail、`data-rel-*`、`data-dep-*`、`data-session-chain/active/dim`、hover 左缘状态条全部从卡片实现中删除；依赖仍只由 `DependencyOverlay` 连线/闭包表达。
- 文本 `flex:1 + ellipsis`，右侧状态不 shrink；需求/工作区/会话行 `title` 提供完整名称/ID（工作区行还给看板内卡数）。
- 静态无关系色、无计数、无线条；会话 `×N` 只在命中会话组时出现。

---

## 1. 改了哪些文件

### 生产代码

| 文件 | 改动 |
|---|---|
| `src/client/BoardPage.tsx` | 卡片 DOM 改为 `.dshc-board-card-identity` 三行；新增 tag/folder/terminal 图标；右侧优先级/空/轮次状态；新增 `boardHighlightGroups`/`boardWorkspaceCounts` 使用；删除 rail JSX、关系轨样式对象、`data-rel-*`/`data-dep-*`/`data-session-*` 属性；DependencyOverlay 改为始终传当前 active task |
| `src/client/board.ts` | 删除 `BoardRelationContext/Edge/Index`、`DEFAULT_BOARD_RELATIONS`、`buildBoardRelationIndex`、`relationGroup`、`boardRelationRail`、`BOARD_RELATION_RAIL_MAX` 与 rail 段类型；新增 `boardHighlightGroups`（直接同需求/同会话）和 `boardWorkspaceCounts` |
| `src/client/styles.ts` | 删除 `.dshc-rel-rail` / `.dshc-rel-seg` / `[data-rel-*]` / hover `::before` 左状态条 / 旧 req/chips/priority/round/workspace-chip 样式；新增三行身份、固定状态列、暖色场、顶边线、暗淡、锚点样式 |
| `src/client/locales.ts` | zh/en 新增 `noRequirement`、`noSession`、`requirementNameHint`、`requirementGroupHint`、`sessionNameHint`、`sessionGroupHint`、`workspaceCountHint`、`sessionCountShort` |
| `src/client/board-colors.ts` | 工作区 tone CSS 作用域从 `.dshc-ws-chip[data-tone]` 改为 `.dshc-board-card-identity-icon[data-tone]`，复用同一 12 色板 |

### 测试 / 工具

| 文件 | 改动 |
|---|---|
| `tests/client/card-layout.test.ts` | 从旧三段（标题/胶囊/底行）改为 A2 三行身份结构断言；锁定 no rail / no chips |
| `tests/client/board-styles.test.ts` | 删除 rail/左状态条/旧胶囊断言；新增 16px 行、52/46/42px 状态列、暖色场、顶边线、暗淡、无 rail 断言 |
| `tests/client/board.test.ts` | 删除合并 BFS/rail 测试；新增直接高亮组 + 工作区计数测试 |
| `tests/client/harness/interact.mjs` | board 高亮断言改为 `data-req-match` / `data-session-match` / `data-overlap` / `data-card-dim`；新增三行结构、tooltip key、无 rail 检查 |
| `tests/client/harness/board-panel.mjs` | 轮次/工作区/三行顺序断言改为 A2 类名 |
| `tests/client/harness/board-a2-shot.mjs` | **新增**：jsdom + 真实 client bundle 生成 rest / 同需求 / 同会话 / 叠加 / 120 卡静止 / 120 卡聚焦 HTML 夹具 |
| `tools/dev/board-a2-prod-shot.mjs` | **新增**：无头 Chrome 加载上述 HTML，强制深色主题截图，输出卡高/列滚动/矩形 |
| `tests/client/harness/README.md` | 未改（旧关系轨 harness 仍作为历史测试工具存在；新 A2 工具见 `board-a2-shot.mjs`） |

> 工作区里 `prototype/task-detail/**` 的未提交改动是先前已有的，不属于本任务；本任务没有触碰它。

---

## 2. 删除的 class / 属性 / 样式

### 删除的 class / 选择器

- 卡片 rail：`.dshc-rel-rail`、`.dshc-rel-seg`、`.dshc-rel-rail` 的 motion / reduced-motion 规则
- 关系属性驱动样式：`.dshc-board-card[data-rel-dim='true']`、`[data-rel-active='true']`、`[data-rel-chain='true'] .dshc-rel-rail`
- 旧身份行：`.dshc-board-card-req`、`.dshc-board-card-req-label`、`.dshc-board-card-req-name`
- 旧 chips：`.dshc-board-card-chips`、`.dshc-board-card-workspace`、`.dshc-ws-chip`、`.dshc-ws-chip-dot`、`.dshc-ws-chip-name`、`:is(.dshc-ws-chip, .dshc-board-priority, .dshc-board-round)`
- 旧状态胶囊：`.dshc-board-priority`、`.dshc-board-round`
- hover 左缘状态条：`.dshc-board-card::before` 及其 hover/focus 规则

### 删除的卡片属性

- `data-rel-chain`、`data-rel-active`、`data-rel-count`、`data-rel-dim`、`data-rel-kinds`
- `data-dep-chain`、`data-dep-active`、`data-dep-dim`
- `data-session-chain`、`data-session-active`、`data-session-dim`
- 卡片级 `title`（共享会话提示），改由三行各自的 `title` 承担

### 删除的导出

- `BoardRelationContext`、`BoardRelationEdge`、`BoardRelationIndex`
- `DEPENDENCY_RELATION` / `SESSION_RELATION` / `REQUIREMENT_RELATION` 及其 `*_RELATION_ID`
- `DEFAULT_BOARD_RELATIONS`、`buildBoardRelationIndex`、`relationGroup`
- `BoardRelationRailSegment`、`BOARD_RELATION_RAIL_MAX`、`boardRelationRail`
- `WorkspaceChip` 组件（卡片不再使用）

---

## 3. 新增的样式常量 / 结构

```css
.dshc-board-card {
  --dshc-board-identity-line: 16px;
  --dshc-board-identity-gap: 2px;
  --dshc-board-status-width: 52px;    /* 1440 */
  --dshc-board-status-width-md: 46px; /* ≤208px */
  --dshc-board-status-width-sm: 42px; /* ≤185px */
  gap: 5px;                           /* 原 6px，三行后收紧 */
}
```

新增 class：

- `.dshc-board-card-identity`
- `.dshc-board-card-identity-row` + `[data-kind='requirement'|'workspace'|'session']`
- `.dshc-board-card-identity-icon` + `.dshc-board-card-identity-icon-svg`
- `.dshc-board-card-identity-text` + `[data-empty='true']`
- `.dshc-board-card-identity-status` + `[data-kind='priority'|'round']`、`[data-priority]`
- `.dshc-board-card-identity-count`

新增卡片属性：

- `data-req-match`、`data-session-match`、`data-overlap`
- `data-card-dim`、`data-anchor`

高亮选择器：

- `.dshc-board-card[data-req-match='true'] { background-image: linear-gradient(... 9% → 4.5%) }`
- `.dshc-board-card[data-session-match='true']::after { top: 0; height: 2px; ... }`
- `.dshc-board-card[data-card-dim='true'] { background-color: mix(...72% + 28%) }`
- `.dshc-board-card[data-card-dim='true'] > *:not(.dshc-board-card-actions) { opacity: .27 }`
- `.dshc-board-card[data-anchor='true'] { border-color + shadow + translateY(-1px) }`

工作区图标 tone 由 `board-colors.ts` 的 `workspaceToneCss` 下发到
`.dshc-board-card-identity-icon[data-tone='0..11']`，沿用原 12 色板。

---

## 4. 量化

### 生产渲染（真实 `lib/client.js` + STYLES）

| 指标 | 生产 | A2 原型 | 说明 |
|---|---:|---:|---|
| 11 张样例平均卡高 | 123.0px（120.5–140.5） | 119.6px | 生产卡片保留既有 10px/12px padding，原型为 9px/10px，约 +3px |
| 120 卡平均卡高 | **122.5px** | 121.0px | +1.5px |
| 120 卡单列滚动高度 | 3140px | 3106px | +34px |
| 120 卡平均屏数（实际列高 736） | **4.27 屏** | 4.39 屏（708 列高） | 生产列高 736，不是同口径 |
| 归一化到原型 708 列高 | 4.44 屏 | 4.39 屏 | +0.05 屏 |
| 1100 窄列平均卡高 | 119.9px（115.5–135.5） | 122.6px | 生产比原型略矮 2.7px |

- 120 卡静止：120 卡，360 个身份行，360 个状态节点，rail=0。
- 120 卡聚焦 S017：需求 12 / 会话 6 / 交集 6；**12 张唯一卡点亮，108 张暗淡**。
- 1100 窄列：三行不折叠；状态列 42px；文本列约 94px；时间隐藏，能力保留。

> 与第 1 轮 A 的 109.7px / 4.0 屏相比，A2 原型为 119.6px / 4.39 屏；生产因保留既有卡片 padding 为 122.5px（120 卡），归一化屏数 4.44，属于可解释的 +0.05 屏差异。

---

## 5. 截图

| 文件 | 内容 |
|---|---|
| `shots/compare-production-vs-prototype.png` | 生产 vs A2 原型同状态卡片对照 |
| `shots/board-rest.png` | 生产默认三行（1440 深色） |
| `shots/board-focus-requirement.png` | 同需求（直接组） |
| `shots/board-focus-session.png` | 同会话（直接组） |
| `shots/board-focus-overlap.png` | 需求 + 会话叠加 |
| `shots/board-focus-overlap-1100.png` | 1100 窄列叠加 |
| `shots/board-stress-rest.png` | 120 卡静止 |
| `shots/board-stress-focus.png` | 120 卡聚焦（12 / 6 / 6，108 暗淡） |

---

## 6. 检查结果

| 命令 | 结果 |
|---|---|
| `pnpm --filter dsh-commander typecheck` | **PASS**（host + client tsc） |
| `pnpm --filter dsh-commander test` | **PASS 865/865** |
| `pnpm --filter dsh-commander build` | **PASS**（host + client + window） |
| `node .../harness/interact.mjs` | **PASS 253/253** |
| `node .../harness/board-panel.mjs` | **PASS 56/56** |
| `node .../harness/board-card.mjs` | **PASS 13/13** |
| `node .../harness/board-motion.mjs` | **PASS 28/28** |
| 全量 `run-harness.mjs` | **17/19 脚本 PASS**；`transcript-scroll.mjs`（`resolveTranscript is not a function`）与 `message-images.mjs`（2 个 transcript 图片断言）失败，属于本轮未触碰的 transcript/window harness；卡片相关脚本全部 PASS |
| `board-a2-shot.mjs` | rest 11 卡 / 120 卡夹具，rail=0；focus 计数 12/6/6，dim=108 |

> 生产 bundle 已构建到 `packages/dsh-commander/lib/client.js`，但 **未安装到 live profile、未重启 DSH**。

---

## 7. 与 A2 原型的偏差与原因

1. **卡高 +3px（11 张夹具）/ +1.5px（120 卡）**：生产保留既有卡片 `padding: 10px 12px`，原型为 `9px 10px 8px`。未改 padding，避免把本次改动扩大为全卡片间距重做。
2. **tooltip 是原生 `title`**：A2 原型是自定义浮层。生产用原生 title 提供完整需求名/工作区名/会话 ID + 组内卡数，不在本轮引入新的 portal/tooltip 组件。
3. **保留 unread 蓝色边框**：待验收未读卡仍有既有蓝色描边；这是既有状态语义，不是关系第二圈框。
4. **保留现有 header 共享会话提示**：本轮没有新增 A2 原型的聚焦条；需求/会话数量由卡片视觉 + 会话 row `×N` + tooltip 表达。
5. **依赖连线不在静态截图出现**：静态 HTML 无布局/无 hover，`DependencyOverlay` 只在聚焦时画闭包；其代码与测试保持（interact 已覆盖 waiting/ready 边）。
6. **工作区 folder 颜色可能和需求琥珀同色相**：工作区 tone 来自既有 12 色板；本次保留工作区色码，形状（folder vs tag）区分语义。

---

## 8. 验收对照

| 要求 | 证据 |
|---|---|
| 三行独立 / ICON+文本+右侧状态 | `board-rest.png`、`compare-production-vs-prototype.png` |
| 右侧：优先级 / 空白 / 轮次 | 三行结构截图；`board-panel` 断言 |
| 会话 icon terminal，三个图标统一 | 截图 + `board-a2-shot` 三行 33/33 |
| 需求/会话高亮、叠加不混 | `board-focus-requirement/session/overlap.png` |
| rail + data-rel-* 删除 | 源码 grep；`card-layout` / `board-styles` / interact 断言 |
| 依赖只走连线 | 卡片无依赖属性；DependencyOverlay 未改；interact 边测试 PASS |
| 文本优先截断 / 状态不缩 | `board-focus-overlap.png`（长文本）×N 可见；CSS 固定状态列 |
| 窄列不折叠 | `board-focus-overlap-1100.png` |
| 120 卡 | `board-stress-rest/focus.png`；122.5px / 4.27 屏（实际列高） |
