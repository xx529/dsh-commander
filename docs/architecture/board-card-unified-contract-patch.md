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

## 6. 第 3 轮 UI 微调（v0.5.14 · 2026-12-26，用户实装反馈）

> 只改 Client 展示层；保留 v0.5.13 全列统一结构、全部行为与 v0.5.12 foreign-sessions。新增 `docs/validation/board-card-unified-2026-12-26/REPORT.md`。

### 6.1 工作区 chip 放大 + 左侧 icon 留内边距

- 详细卡顶行 `.dshc-board-card-top .dshc-ws-chip`：高度 **22→26px**（≤208 24px）；padding **0 8px 0 0 → 0 10px 0 8px**（≤208 `0 9px 0 8px`，≤185 `0 8px 0 7px`）；gap 6px（≤208 5px）；字号 **10.5→11.5px**（≤208 11px，≤185 10.5px）；icon slot 16→18px（≤208 16px），svg 13→14px（≤208 13px，≤185 12px）。仍是工作区颜色底（`--dshc-ws-bg` / `--dshc-ws-fg` / `--dshc-ws-bd`）+ 文件夹 icon + 文本；紧凑卡不变。
- 顶行布局：`.dshc-board-card-top` 改 `flex-wrap: wrap`（row-gap 4）；`.dshc-board-card-top-workspace` 改 `flex: 0 1 auto; max-width: 100%`；flags 组 `flex: 0 1 auto; margin-left:auto; min-width:0; max-width:100%`。chip 先用自然宽度，**不再为角标让出空间而被截断**；只有 chip 本身超过整行才 ellipsis。workspace 名在 252/220/196/164 四档均完整显示（dsh-commander / Research 实测 textClipped=false）。

### 6.2 顶行右侧角标统一壳 + 整齐换行

- 所有顶行 flags 子项（verdict / 未读 / 待确认 / 继续派发 / 待报 / 排队中 / owner）共用：
  `height:24px`（≤208 22px）、`border-radius:6px`、`padding:0 8px`（≤208 0 7px，≤185 0 6px）、`gap:4px`（≤208 3px）、`font-size:10.5px`（≤208 10px，≤185 9.5px）、`font-weight:650`、`border:1px solid color-mix(in srgb, currentColor 34%, transparent)`、`background: color-mix(in srgb, currentColor 13%, transparent)`、`svg 11px`（≤208 10px，≤185 9.5px）。颜色 tone 仍来自各既有规则（不改语义）；`dshc-concl-verdict` 基础值同步为 24px / padding 0 8 / 10.5px / 650。
- 排布规则：**角标组整体不拆**。1–3 个角标在四档宽度都单行；角标组若放不下，整组换到顶行下一行（`margin-left:auto` 右对齐），不再单个掉行。4 个角标在 ≤185 用 2×2 网格；5 个用 3+2 网格（`data-flag-count` 驱动，见 BoardPage `flagCount`）。JS 仅新增 `flagCount` / `data-flag-count` 属性，不改语义、不丢信息。

### 6.3 关键词微标题/计数移除

- BoardPage 删除 `.dshc-concl-kw-head` / `.dshc-concl-kw-title` / `.dshc-concl-kw-count` / `.dshc-concl-kw-list`；`conclusionTags.map` 的 chips 直接位于 `.dshc-concl-kw.dshc-concl-kw--board`（仍 `role=group`、aria-label 带 count）。CSS 删除四个类；`.dshc-concl-kw--board` 回到基础 flex-wrap，padding **7 9 8 → 6 8**（≤185 6 7），保留 8px 圆角 / 1px 10% 描边 / 3% 浅底；chip 4.5% 淡底 / tone ICON / 文字轻染 / 4px gap / ≤5 直列 / 无 tooltip 不变；旧记录/待报仍不渲染空框。`board.conclusion.countShort` locale 保留（旧 bundle 兼容；新看板不再调用）。

### 6.4 需求/会话文字标签 → 既有 ICON

- 属性行不再渲染「需求」「会话」汉字 label；改用原 `BoardIdentityIcon name="requirement"`（书签/标签形）与 `name="session"`（会话气泡形）于 16px `.dshc-board-card-identity-icon` slot（与工作区 icon 栅格一致；≤185 svg 12px）。icon 外层 `role="img"` + `aria-label={t('board.card.requirement')}` / `t('board.card.session')`，保留可访问名称；文本、priority、round 状态均不变，五列统一。
- 删除 `.dshc-board-card-identity-label` 与其 `--dshc-board-identity-label-width` 变量；文本起点回到 icon 槽 16 + 6 gap。

### 6.5 验证

- 单测 1283/1283（更新 board-styles / card-layout / conclusion-tone-icon）。
- client harness 全 PASS：`board-unified-card` **19/19**（9 卡：3 角标 review + 4 角标 review；ICON aria-label；无微标题；data-flag-count；统一壳/网格 CSS）、`board-conclusion-tags` 84/84、`foreign-sessions` 35/35、`board-round-switch` 50/50 等；`board-panel` / `interact` 等原有断言通过。
- 真实 Chrome（`tools/dev/board-unified-shot.mjs --assert 1`）：暗/亮 × 252/220/196/164，9 卡 × 8 组，**72/72** geometry checks；before（v0.5.13）同 fixture 有 orphan 与 chip pad 0；after 无孤立角标（3 角标单行；4 角标 252/220 单行、196/164 2×2），chip textClipped/chipClipped=false、iconLeftGap≥6、无横向溢出；对比图 `docs/validation/board-card-unified-2026-12-26/evidence/compare-shots/compare-{dark,light}-{252,220,196,164}.png`。
- 版本 0.5.14，Release/资产 SHA/安装见 `docs/validation/board-card-unified-2026-12-26/REPORT.md`。


## 7. 紧凑密度恢复（v0.5.18 · 2026-12-26 · task_my39hpv46d9a59）

> 用户：「现在任务卡改了之后，行间距和边距比之前宽了，我还是希望像之前那样紧凑一点，这样我在一个界面能看到更多的任务卡」。
> 仅 Client `src/client/styles.ts`（+ 测试 / 截图脚本）；不改 Host / 状态机 / 审批 / 权限 / DDL / 路由 / DSH 宿主；**保留第 6 节全部结构与信息**（工作区 chip 颜色底 + 文件夹 icon + 文本、顶行角标统一壳、需求/会话 ICON、标题、round-well/关键词 well、tone ICON、发丝线 footer、hover 操作栏、composer、轮次切换与定位、旧记录降级、v0.5.12 foreign-sessions）。数值基线见 `docs/validation/task-card-density-compact-2026-12-26/REPORT.md`。

### 7.1 数值（v0.5.17 → v0.5.18；v0.5.11 参考）

| 项 | v0.5.17 | v0.5.18 | v0.5.11 参考 |
|---|---:|---:|---:|
| `.dshc-board-card` gap / padding | 10 / 12 | **3 / 8px 10px** | 5 / 10px 12px |
| 标题 font-weight / font-size / line-height | 650 / 15 / 20.4 | **600 / 13.5 / 18** | 600 / 13.5 / 18 |
| `--dshc-board-identity-gap` | 4 | **2**（行高 16、icon 16、x-gap 6 不变） | 2 |
| 顶行 min-height / gap | 26 / 4 8 | **24 / 3 6** | —（旧卡有 3 行身份） |
| 工作区 chip（252）高 / padding / font / icon | 26 / `0 10 0 8` / 11.5 / 18 | **24 / `0 9 0 7` / 10.5 / 16** | 16 / `0 6 0 0` / 10 / —（在身份行） |
| 工作区 chip（≤208；220/196/164） | 24 / `0 9 0 8`（≤185 `0 8 0 7`）/ 11（≤185 10.5） | **22 / `0 8 0 7`（≤185 `0 7 0 6`）/ 10 / 16** | — |
| 顶行角标统一壳 高 / padding / gap / font / icon | 24 / `0 8` / 4 / 10.5 / 11 | **22 / `0 7` / 3 / 10 / 10** | —（旧角标非统一壳） |
| 角标（≤208；220/196/164） | 22 / `0 7` / 3 / 10 / 10 | **20 / `0 6` / 3 / 9.5 / 9.5** | — |
| verdict | 24 / `0 8` / font 10.5 / icon 11 | **22 / `0 7` / 10 / 10** | — |
| round-well min-height / padding / gap | 34 / `4 4 4 10` / 6 | **24 / `1 4 1 8` / 4** | 无（待验收轮次切换 v0.5.13 新增） |
| round 切换 / 步进 / 标签 高；label font | 24 / 24 / 24；11.5 | **20 / 20 / 20；10.5** | — |
| 关键词 well padding | 6 8（≤185 6 7） | **3 6（≤185 3 5）** | 4 7 |
| 关键词 chip padding / font / line-height | `2 5 2 8` / 10.5 / 15 | **`1 4 1 7` / 10 / 14** | —（v0.5.10 旧 chip） |
| tone icon / icon 右间距 | 10 / 4 | **9 / 3**（≤208/185 8.5） | — |
| footer gap / padding-top；`data-round-time` row-gap | 4 8 / 8；3 | **3 6 / 5；2** | 8 / 6；— |
| 操作栏 right / bottom；按钮；分隔线 | 8 / 6；26×26；1×14 margin 0 3 | **7 / 4；22×20；1×12 margin 0 2**（≤185 20×20） | —（v0.5.13 新增） |
| activity 行 / margin | 24 / 1 | **22 / 0** | —（activity 更早已有） |
| Timeline badge padding；deps gap/margin；round-hint padding/line-height；continue-pending padding/gap | 6 8；2/2；6 8/15；4 6/5 | **4 7；1/0；4 7/14；2 6/4** | — |

### 7.2 分列 / foreign-sessions

- **五列统一收紧**：所有详细卡共享 `.dshc-board-card` 基类及同一条 `@container card` 响应式；没有按列分叉尺寸。
- **foreign-sessions 会话卡**：`ForeignSessionCard` 使用 `data-density="compact"`，沿用既有的紧凑卡规则（padding 7 10 / gap 3 / 单行 12.5px 标题，约 51px）；本轮未改其 CSS / 数据源 / 交互。它不受详细卡基类新值影响（compact 规则覆盖）。
- **紧凑模式**（用户手动切「紧凑」）仍为 51px 规格（7/10 / gap3），本轮未改。

### 7.3 验证（v0.5.18）

- `board-unified-card` fixture 扩为 **10 卡**：新增 `t-timeline`（running + workTimeline 100% / 8 阶段全完成 + `read_image` activity），以复现用户截图中的高信息量运行中卡；断言更新到 v0.5.18 数值（chip 24/22、flags 22/20、title 13.5/600、card gap3/padding 8 10、well 3 6、round-step 20 等）。
- `board-styles` / `conclusion-tone-icon` / `board-conclusion-tags` / `board-round-time` 中旧数值断言同步更新；新增「各宽标准卡 ≤124px」「733px 列体同屏 ≥5 张」「Timeline100% / 全部 8 个阶段已完成 / read_image / 200ms 仍在」「when/cap/run/steps visible」等断言。
- 真实 Chrome `tools/dev/board-unified-shot.mjs --assert 1`（暗/亮 × 252/220/196/164，10 卡）：**104/104 checks**；同 fixture v0.5.17 before 72/104（32 项不符：chip 26/24、flags 24/22、title 15/650、card gap10/padding12、标准卡 157.5–161.4px、同屏 4 张等）。同脚本另存 v0.5.11 基线（50/104：旧版没有顶行/统一角标/ICON 等新特性，只用于卡高对照）。
- 单测 **1286/1286**、typecheck、build、build:native、verify-bundle、全量 client harness 全 PASS。

### 7.4 结论

- 典型详细卡（252）**161.4 → 123px（−38.4px / −23.8%）**，与 v0.5.11 的 123px 持平；733px 列体 / gap 8 口径下 **4 → 5 张**（v0.5.11 为 5）。
- 重卡同幅下降：review 276.4→177（−36.0%，同屏 2→4）、review-four 309.7→223.8（−27.7%，2→3）、Timeline 276.8→197（−28.8%，2→3）、legacy 189.4→123（−35.1%，3→5）。
- 220/196/164 标准卡 121 / 119.9 / 119.9px，同屏均为 5 张（before 4 张）。v0.5.11 在 ≤220 曾隐藏 footer 的绝对时间，本轮**不隐藏**（`whenVisible=true`）；这正是窄宽下比旧卡略高（如 running 136.9 vs 旧 123）的来源，属于保留信息的代价而非回归。


## 8. 运行中卡计时 + 步数移至右上角（v0.5.19 · 2026-12-26 · task_my4jz1lj77ecc8）

> 用户：「dsh-commander 运行中的时间计时和步数，我想换到右上角的地方展示」＋运行中卡截图（顶行 chip 右侧空白，footer「今日 23:01 · ⏱ 3:36 · 20 步」）。
> 只改 Client `BoardPage.tsx` / `styles.ts`（+ tests / shot 脚本 / docs）；不改 Host、状态机、审批、权限、DDL、路由、DSH 宿主；v0.5.18 的紧凑密度、foreign-sessions、手动紧凑卡不动。

### 8.1 语义

- 只有 **`showsRun`**（`task.status === 'running' && task.runtime !== undefined && task.runtime.round === taskRoundOf(task)`）的详细卡出现 runtime 角标；queued / draft / proposed / blocked / review / done 一律没有；紧凑卡（`data-density=compact`）不渲染 top/flags，仍无 runtime 角标。
- 只移动 **计时 + 步数**：`<BoardRunStat>` 从 footer 的 run-group 移到 `.dshc-board-card-top .dshc-board-card-flags` 末尾。footer 保留 `<span className="dshc-board-card-run-group">` 内的起始时间（review 的 `data-round-time` 时间区间分支仍在）与 `.dshc-board-card-cap` 能力计数；运行中 footer 删除 `data-when-sep` 与 `<BoardRunStat>`。
- `flagCount = cardBadges.length + (ownerTag===null?0:1) + (runStat===null?0:1)`；top flags 只在 `ownerTag / cardBadges / runStat` 全空时为 null。`data-flag-count` 因此含 runtime（running=1，running+owner=2）。原 v0.5.14 的整组换行、4 个 ≤185 2×2、5 个 3+2 规则沿用；新增 3 个 ≤185 3 列 grid（gap 2）以防 owner+2 角标在 164 宽 2+1 orphan。

### 8.2 DOM / CSS

- 外层 `span.dshc-board-badge.dshc-board-card-run-badge`（直接子项 → 吃 `flags > *` 统一壳）；内层 `span.dshc-board-card-run[data-running]` 仍为**纯时长**（interact 正则保留），加 `span.dshc-board-card-run-sep`（·）与 `span.dshc-board-card-steps`（N 步）。
- 外层 `title = board.card.runStat`（「已运行 … · … 步」）；1s tick 与 `data-running` 逻辑未改。CSS：`run-badge` color=label-secondary；sep=label-tertiary；steps=inherit；`.dshc-board-card-run` tabular-nums 保留、color 改 inherit。删除 `.dshc-board-card-sep`。
- 规格：252 与统一壳完全相同（22px / 圆角6 / padding 0 7 / gap3 / 10px 650 / icon10）；≤208 高20、字号9.5、圆角6、padding 0 6/gap3/icon9.5 仍与其它角标一致，**runtime 例外**为 padding 0 3 / gap2 / icon9（宽 75.2 vs 83.7）→ 220 宽 `dsh-commander` chip(117.2)+gap5+runtime(75.2)=197.4 ≤ 内容区198，仍同行。196/164 整组换行（top 45）。不隐藏字符。
- 信息可见性：四宽 `whenVisible`/`capVisible` 全 true；running/timeline `runVisible`/`stepsVisible` true 且 `runInTop`/`stepsInTop` true、`runInFoot`/`stepsInFoot` false；chip `textClipped=false`/`chipClipped=false`；无 `overflowX`/`childOut`。

### 8.3 验证

- 真实 Chrome（10 卡 fixture，暗/亮 × 252/220/196/164）：after **136/136**；before v0.5.18 112/136（差的 24 = 8 组×3 条 runtime 断言）。`board-unified-card` 19→**24/24**（run/steps 顶行统一壳、`data-flag-count=1`、footer when+cap 无 run/steps、非 running 无 runtime、Timeline+activity 保留、owner+runtime count=2）；`board-round-time` 42/42；`board-styles`/`card-layout` 更新。
- 卡高：252/220 不变（running 123/121，timeline 197/217）；196/164 running 136.9→142.9、timeline 231.8→237.8 / 229.8→235.8（+6，footer 2→1 行，top 1→2 行）；其它 8 张卡高全不变；733px 列体同屏数全部不变（标准5、timeline3、review 4/3/3/3、review-four 3/3/2/2）。
- owner 模式（showAllSessions）：running flags=[2] 四宽无 orphan、无 overflow、chip 不截断；review 3→4、4→5 按既有网格；legacy 3 角标因新增 grid 不再 orphan。长工作区 `companion-life-ui`：252 同行，220/196/164 整组换行，chip 不截断。
- 单测 **1286/1286**、typecheck、build、build:native（复用 v0.5.18 cargo 缓存；在线 crates 首次 504）、verify-bundle、全量 harness 全 PASS。
