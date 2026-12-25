# 看板任务卡「全状态列统一」契约补丁（2026-12-25 · task_my30jy0e1c01fe）

> 状态：已实现，随 v0.5.13 发布（2026-12-25，基于 v0.5.12 `b68e7f5`）。
> 纯 Client 展示层改动：不改 Host 数据 / 状态机 / 审批 / 权限 / 路由 / DDL / Locale 键语义；不改 v0.5.12 foreign-sessions 的数据源与交互。

## 1. 触发 / 原型

- 用户：「待验收的任务卡的 UI 设计可以优化一下，现在看上去有点不太统一」；确认原型 `prototype/review-card-unified/`（`index.html`，`README.md`，`verify.mjs` 83/83，27 张截图）后补充：
  「可以按照这个设计，工作区chip放顶部这个设计可以统一待派发，运行中，受阻，已验收，工作区的样式还是参考现在的 颜色底，文件夹icon+文本 的样式」。
- 因此最终口径 = 原型统一结构 + **工作区 chip 保留原有颜色底（工作区 tone）+ 文件夹 ICON + 文本**，推广到全部状态列（draft/proposed/queued/running/blocked/review/done）。

## 2. 统一卡片结构（所有状态列共用）

详细卡（`.dshc-board-card`，container `card`，padding 12 / gap 10）：

1. `.dshc-board-card-top`（min-height 22，space-between）：左侧 `.dshc-board-card-top-workspace`（title = workspaceTitle）内仍是原 `.dshc-ws-chip` 按钮（`data-tone` 工作区色，背景 `var(--dshc-ws-bg)`，文字/文件夹 icon `var(--dshc-ws-fg)`，inset 边框 `var(--dshc-ws-bd)`）；尺寸覆盖为 22px 高、10.5px 字（≤208 10px、≤185 9.5px）。右侧 `.dshc-board-card-flags` 承载既有角标：`ownerTag`（显示全部对话时）/ reportPending / verdict / unread / pending / continue / queued（语义与条件均未改）。
2. `.dshc-board-card-head`：只含标题按钮（15px / 650 / line-height 20.4px，两行 clamp = 1.36 × 15；≤208 14.5px、≤185 14px / 1.32）。紧凑卡保留 `ownerTag` 位于 head。
3. `.dshc-board-card-identity`：两行属性网格（`data-kind="requirement"` / `"session"`），每行 16px 高：固定 24px（≤185 22px）`.dshc-board-card-identity-label`（「需求」「会话」）+ 原筛选按钮 `.dshc-board-card-field`（11px / 500，≤208 10.5px、≤185 10.5px）+ 右侧 `.dshc-board-card-identity-status`（priority / round，自然宽度、`margin-left:auto`；priority 带 4px 圆角浅底胶囊 + 1px 8% 描边）。工作区不再在属性网格中。
4. review 专属 `.dshc-round-well`（与关键词 well 同款 8px / 1px 10% 描边 / 3% `label-primary` 浅底）：`round-well-label`（「轮次」）+ 原 `.dshc-round-switch` 三按钮（24px 步进按钮、11.5px/650 标签；≤185 20×22 / 11px，隐藏 label）+ `.dshc-round-state`（当前/历史 胶囊，历史 warn 色）。非 review 列保留原 `.dshc-board-card-identity-status[data-kind="round"]` 在会话行右侧。
5. review 关键词 `.dshc-concl-kw--board`（外框保留）：8px 圆角、1px 10% 描边、3% 浅底、padding 7 9 8、gap 6；新增 `.dshc-concl-kw-head`（「结论关键词」微标题 + `N 个` 计数）+ `.dshc-concl-kw-list`（flex-wrap gap 4/5）。`.dshc-concl-kw-chip` 去掉 `box-shadow: inset 0 0 0 1px ...`（无内描边），淡底 4.5%，tone ICON / positive 34% / risk 34% / warn 24% 轻染 / neutral 继承 / icon→text 4px 均不变。≤208：字号 10/14、padding 2 4 2 7、icon 9；≤185：9.5/14、padding 2 3 2 6、icon 8.5。无关键词（旧记录/待报）：整块（含微标题）不渲染，无空框/占位。点击/高亮/tooltip 行为不变。
6. `.dshc-board-card-foot`（发丝线 1px border-top，padding-top 8）：`flex-wrap: wrap`。`.dshc-board-card-run-group` 也 `flex-wrap: wrap`；when 文本可换行（不再在 ≤208 隐藏时间/分隔符；四档宽度都显示完整时间 / 时长 / 步数 / 能力）。字段顺序不变：时间 → 运行时长/步数 → 能力计数。
7. 操作栏 `.dshc-board-card-actions`（仍 hover/focus 才出现，保持既有零额外常驻高度取舍）：按钮 `.dshc-board-card-icon` 统一 26×26、6px 圆角、图标 14px；≤185 20×24、图标 12px；分隔线 1×14、margin 0 3px。继续派发 composer 打开时仍回文档流、不改其它规则。
8. 紧凑卡（`data-density="compact"`）保持 7/10 padding、gap 3、单行标题：不渲染 top/属性网格/foot/actions；工作区仍在标题下一行，样式不变。

## 3. 兼容与保留

- v0.5.12「运行中列展示非 commander 对话（方案 A）」完整保留：`foreign-sessions.ts` / `ForeignSessionCard.tsx` / 筛选「显示全部对话」/ `ownerTag` / 会话计数 / 点击跳转 / dismiss / markRead / 非 owner 门 / 外部会话卡组件均未改；`ForeignSessionCard` 继续使用 own `.dshc-foreign-*` 布局，只在运行中列任务卡之后渲染。
- 卡片 `data-*`、`role=button`、键盘/鼠标处理、筛选项按钮 `data-filter-field` / `aria-pressed`、轮次 `data-action` / `role` / `aria-label` / 放位保护、发丝线、脚注顺序、能力计数、无障碍标签均保留。
- 原「denied hover-only」全部列未改；操作栏仍非常驻（原型取舍「暂避卡高增加 + 保持现有 hover 交互」）。
- 响应式：≤208 / ≤185 只收字号与控件尺寸，属性行间 gap 5，不隐藏信息；窄卡工作区名可省略并有 title。
- 新增 locale：`board.card.session`（会话/Session）、`board.round.label`（轮次/Round）、`board.round.stateCurrent`（当前/Current）、`board.round.stateHistory`（历史/History）、`board.conclusion.countShort`（{count} 个/{count}）；zh/en 同步。

## 4. 测试 / 文档 / 产物

- `tests/client/board-styles.test.ts`：改为 15px/650 标题、20.4 line、top 22/10.5、badge 22/10/6px、两行 label 栅格、无状态定宽、窄卡不隐藏时间、26×26 操作、footer/run-group wrap、脚注 padding-top 8。
- `tests/client/card-layout.test.ts`：顶行 chip+flags、两行属性网格、round-well 仅 review、旧三行退役。
- `tests/client/conclusion-tone-icon.test.ts`：board well 8px/微标题/list/无 chip 内描边。
- `tests/client/harness/board-conclusion-tags.mjs`：board well/微标题/无内描边/全列顶行/工作区颜色底+文件夹 icon/非 review 无 verdict。
- `tests/client/harness/board-panel.mjs`、`board-round-time.mjs`、`interact.mjs`、`board-unified-card.mjs`（新，15 checks：五列八状态 fixture）。
- `tools/dev/board-unified-shot.mjs` + 真实 Chrome 证据（`docs/validation/board-card-unified-2026-12-25/evidence/unified-shots/`）：暗/亮 × 252/220/196/164，共 8 组 × 8 张卡无横溢/无裁切，footer 时间与能力可见，工作区 chip `background-color` 非透明且含 workspace icon SVG。
- 原型 `prototype/review-card-unified/`：与终稿同步，`node verify.mjs` 83/83、27 张截图重拍（Before/After/对照、暗亮四宽、历史轮、定位、composer、pending、详情、旧记录、长词）。
- 全量测试 **1283/1283**（含 foreign-sessions 单测 9/9、v0.5.12 既有 1274 等）+ client harness **全部 PASS（含 foreign-sessions 35/35、board-unified-card 15/15、board-round-switch 50/50 等）** + typecheck + build + verify-bundle。

## 5. 取舍说明（按原型建议执行）

- **保留 gap 10 与 round-well**：粉层/节奏更统一；卡高较 v0.5.11 约 +118px（252px 宽；详见原型 README 测量）。原型提出的代价已在确认时接受。
- **操作栏仍 hover/focus 才出现**：v0.5.11 现状，不新增常驻行，避免在全列统一后再叠一层高度；键盘 Tab 到按钮仍显示，组件同一套 26×26 规格。
- **工作区 chip 不改成中性底/色点**：用户明确要求保留「颜色底 + 文件夹 icon + 文本」，最终稿不做中性化。
- **只改 Client**：无 Host / DDL / 路由 / 新服务；归属 v0.5.12 的 foreign-sessions 不接触；本轮合并在 b68e7f5 之上以单个实现提交 `0d1f3a2` 保存，随后统一发版 v0.5.13。
