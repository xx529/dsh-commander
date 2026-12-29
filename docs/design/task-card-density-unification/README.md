# 任务卡「详细 / 紧凑」统一 · 设计稿（待确认，不实现）

> **⚠️ 第 2 轮已按用户批注返工：最新设计见 [`round2/README.md`](round2/README.md)（紧凑保留指标胶囊行；密度按钮改挂标题行右端、状态徽标对齐恢复）。** 本文件与同级 `shots/`、`evidence/` 是第 1 轮原稿，仅保留供对照；凡与 round2 冲突以 round2 为准。

> 日期：2026-12-29 · 状态：**设计稿，等用户确认**；本轮未改生产源码 / 测试 / CHANGELOG / 版本，未 commit / push，未重装或重启 DSH。
> 基线快照：2026-12-29 21:45–22:00 的工作树（master `a36aa55` + token 合计改动；该改动随后提交为 `0532c1c` / v0.5.40）。`lib/client.js` 是 21:22 的现有产物，没有为设计稿重新构建（**只读**）。
> 并发说明：22:01 后另有任务在改 `styles.ts` / `BoardPage.tsx`（v0.5.41 计时胶囊固定宽度 WIP），只影响**详细卡指标带里的时间胶囊**，不影响顶行 / 标题 / 锚点 / 紧凑结构，未纳入本稿快照；实现本方案时以届时最新源码为准。
> 参考截图已核对：旧的两张（749×535 详细、790×296 紧凑）与快照时的当前 UI 有差异（1440 下卡宽 252、详细 198–325px、紧凑 51px）；本稿所有数字以该快照的真实渲染为准。

## 0. 结论先行（推荐方案）

1. **紧凑不是另一套列表卡，而是同一张详细卡「收起正文」**：只留 **顶行（工作区 chip + 状态徽标）** 和 **同一个规格的标题**；指标带、需求、会话、待验收面板、依赖、Timeline、活动、受阻原因、footer、hover 操作条全部**不渲染**（不是占位隐藏）。
2. **密度按钮统一锚定在卡片外框右上角**：`26×26`，距外框上/右各 `6px`（CSS `top:6px; right:6px` 相对 padding box；含 1px 边框实测距外框 7px）。详细与紧凑是**同一个按钮 class / 同一 DOM 节点 / 同一坐标**；点击后图标翻转，指针原地不动。详细卡原来页脚 hover 操作条里的第一枚按钮移除（操作条只保留任务动作）。
3. **详细卡相对现状只改两处**：密度按钮搬家 + 顶行右侧留槽位。其余内容、顺序、字号、内边距、各状态不变。
4. **实测收益**（1440 宽、卡宽 252）：按钮中心位移从现状 `Δx +85.0 / Δy −244.0 px` 变成 `Δx 0 / Δy 0`；紧凑卡从 51px 变为 **74–94px**，仍只有详细卡（198–325px）的 **约 29–48%** 高。
5. 注：现状左侧 3px 色轨是**工作区 tone**（`--dshc-ws-rail`，`board-colors.ts`），不是状态色；本稿沿用不改。状态色仍在列头圆点/计数与 `--dshc-col-*` 上，卡内不新增状态词。

## 1. 先看效果图

| # | 内容 | 文件 |
|---|---|---|
| 01 | **紧凑态整板（after）**：1440×900 暗色，5 列 8 卡，覆盖 待派发 / 运行中（含排队中）/ 受阻 / 待验收（2 张，1 张未读）/ 已验收 | [`shots/01-compact-after-1440-dark.png`](shots/01-compact-after-1440-dark.png) |
| 02 | **详细态整板（after）**：同一组数据；相对现状只移动了密度按钮 + 顶行留槽位 | [`shots/02-detailed-after-1440-dark.png`](shots/02-detailed-after-1440-dark.png) |
| 03 | **关键交互**：同一张 running 卡，详细 ⇄ 紧凑；红框 + 实测坐标/尺寸；现状按钮位移 vs 提案不动 | [`shots/03-toggle-anchor.png`](shots/03-toggle-anchor.png) |
| 04 | **紧凑结构**：详细卡逐行标注「保留 / 收起」+ 容器 token 复用 + 各状态说明 | [`shots/04-compact-anatomy.png`](shots/04-compact-anatomy.png) |
| 05 | **紧凑 before / after 同屏**：为什么不再是「两个设计」 | [`shots/05-before-after-compact.png`](shots/05-before-after-compact.png) |
| 06 | **窄列 / 1024 / 明暗**：1024 暗/亮、卡宽 164→208→169→252 的紧凑与详细宽度带 | [`shots/06-responsive-theme.png`](shots/06-responsive-theme.png) |

交互原型（浏览器直接打开）：[`prototype/index.html`](prototype/index.html) — 悬停卡片右上角 → 点按钮切换详细/紧凑（同一按钮节点，位置不变）；也支持顶部「详细 / 紧凑」全部切换。仅为静态原型，不是生产实现。

原始证据：`evidence/raw/`（before/after 1440/1024/明暗原图、单卡 hover 图、2× 卡图、宽度带）、`evidence/geometry.json`（逐卡 rect / anchor / 各段位置）、`evidence/before-*.html` / `after-*.html`（可复现的静态 DOM）。

## 2. 现状基线（实读 BoardPage.tsx / styles.ts / board-colors.ts / locales.ts）

- 详细卡：`padding 12px`、`gap 6px`、标题 `15 / 600 / 20`、chip 高 `22`（11px 字）、圆角 `10`、1px `border-l1`、3px 工作区色轨、`card-fill` 底。组成：顶行（chip + 徽标）→ 标题 → 指标带 → 需求/会话 →（待验收面板 / 依赖 / Timeline / 活动）→ footer（时间/轮次/能力计数）→ footer 上的 hover 操作条。
- 紧凑卡（现状）：`padding 7px 10px`、`gap 3px`、标题 `12.5 / 16` 且单行省略、chip 高 `16`（9.5px 字）、**没有顶行/徽标**、列内 `gap 5px`；只保留「标题 + 小 chip（+ 一行运行活动）」→ **51px**。是独立的一套紧凑字号/间距，所以看起来像另一套列表卡。
- 现状按钮位置不固定：
  - 详细：页脚 hover 操作条第 1 枚，`22×20`，相对卡片 `left 96.4–188.4 / top 167–295`（随该卡动作数量变化；示例 running 为 `left 142.4 / top 247`）；
  - 紧凑：卡片右上浮钮，`20×18`，`left 228.4 / top 4`（`top:3; right:3`），用实底遮住标题末尾约 10px。
- 切换同一张 running 卡时按钮中心位移：`Δx +85.0 / Δy −244.0 px`（实测）。这就是「操作不丝滑」的来源。

## 3. 推荐规则

### 3.1 紧凑保留（KEEP）

| 层 | 内容 | 说明 |
|---|---|---|
| 顶行 | 工作区 chip（folder icon + 名称 + 同色主题底） | 与详细卡**完全同一个组件**：22px 高、11px 字、同一 `board-colors` tone；可点击筛选，tooltip 同现状 |
| 顶行 | 状态徽标：未读 / 待报 / 待确认 / 继续派发 / 排队中 / 恢复中（及「显示全部对话」时的 commander 标记） | 与详细卡同一个 flags 组；紧凑不再只有 owner tag |
| 标题 | `15 / 600 / 20`，最多 2 行 clamp（`text-wrap:balance` 继承），省略处 hover 显示全文 tooltip | 与详细卡**同一字号/行高/截断规则**，不再用 12.5/16 单行 |
| 容器 / 状态 | 圆角 10、1px `--dsw-alias-border-l1`、`--dsw-alias-card-fill` 底、3px 工作区色轨、hover 抬升/边界提亮/阴影、`:focus-visible` 2px 环、`data-unread` 描边、`data-pending-dispatch` 内描边 | 全部沿用详细卡现有规则，不新增颜色 |

### 3.2 紧凑收起（HIDE —— 不渲染）

- 指标带：时间 / 步数 / 本轮 tokens / 上下文 % / 优先级 / 待验收结论徽章
- 身份行：需求、会话（含「未绑定会话」）
- 待验收面板：轮次切换、轮次时间、结论词 chip（含历史轮）
- 依赖条、Timeline 进度徽章、受阻原因行、运行活动行、继续派发 pending 行、继续派发 composer
- footer：时间 / 轮次 / 能力计数
- footer 上的 hover 任务操作条（打开会话 / 继续派发 / 暂停 / 取消 / 验收 / 归档）——与现状紧凑一致，要操作先展开或打开详情
- 现状紧凑里那一行 `BoardActivityCompact`（运行活动）也去掉，保证所有状态骨架一致
- **不再有紧凑专属字号 / 内边距 / 列间距**：删除现在的 `[data-density='compact']` 12.5/16 标题、9.5px chip、7px 上内边距、5px 列间距规则。

### 3.3 详细态只统一什么

- 只改：① 密度按钮从页脚 hover 操作条第 1 枚移到统一右上锚点（并删掉它后面的分隔线）；② 顶行右侧为按钮留槽位（1440 `padding-right:24px`，≤208 容器 `16px`）。
- 不改：标题、指标带、身份行、待验收面板、依赖、Timeline、活动、footer、各任务动作、顺序、字号、内边距、圆角、色轨。
- 顶行角标因此会比现在少 24px 可用宽度（右对齐时整体左移）；1440 下不影响本组 8 卡的单行布局，1024/164 下按现有规则换行。

### 3.4 容器语言 / token 复用

`--dsw-alias-card-fill`（底）、`--dsw-alias-border-l1`（1px 边）、`--dsw-alias-border-selected`（focus 环）、`--dsw-alias-interactive-bg-hover`（按钮 hover）、`--dsw-alias-label-*`、`--dshc-col-*`（列头状态）、`--dshc-ws-*`（工作区 chip）、8 个 `WORKSPACE_TONES` / `--dshc-ws-rail`（左轨，12 套）、`--dshc-board-title-line` 等。**无新增颜色 token**，明暗自动跟随 `prefers-color-scheme` 的现有 token 定义。

## 4. 密度按钮：统一锚点与交互

```
卡片外框 252 × H（1440 实测 252.4）
┌────────────────────────────────┐
│ [工作区 chip]   [徽标…]    (⌃) │ ← 26×26 锚点：右 6 / 上 6（距外框 7，含 1px 边框）
│ 标题 15/600/20（2 行）          │
│ …详细正文（紧凑不渲染）…        │
└────────────────────────────────┘
```

| 项 | 规格 |
|---|---|
| 锚点 | 相对卡片外框：`right 6px · top 6px · 26×26 · radius 6`（CSS `position:absolute; top:6px; right:6px` 相对卡片 padding box，含 1px 边框实测距外框 **7.0 / 7.0**） |
| 图标 | 沿用现有双箭头 14px / stroke 1.8：详细 → 向上双箭头（点后收起）；紧凑 → 向下双箭头（点后展开）。**图标表达「点完会变成什么」** |
| 文案 / aria | `title` + `aria-label`：详细态「折叠为紧凑卡」，紧凑态「展开为详细卡」；加 `aria-expanded`（详细 true / 紧凑 false）；详细态可加 `aria-controls` 指向正文容器。建议同步改 `board.density.compactHint` 的旧描述（「只显示任务标题和工作区」不再准确） |
| 热区 | 26×26（现状 22×20 / 20×18 更大，≥ WCAG 2.5.8 的 24 下限）。触屏 `@media (hover:none)` 常显；如需更大可加透明 `::after`（不覆盖标题文字） |
| hover / 常态 | 常态 `opacity:0; pointer-events:none`；`.dshc-board-card:hover` / `:focus-within` → `opacity:1`；按钮自身 `:hover` → `--dsw-alias-interactive-bg-hover` 底 + label 主色；`:focus-visible` → 2px `border-selected` 外环（offset 1） |
| 键盘 | 原生 `<button>`，Tab 可到；Enter/Space 切换（`stopPropagation`，不打开详情/不触发筛选）；**按钮节点不重建**，切完焦点仍在它身上 → 再按一次可切回。紧凑正文不渲染，无隐藏区的 Tab 停靠点 |
| 不跳动 | 按钮绝对定位；顶行右槽位在两种密度都预留。hover / 点击 / 切换后坐标不变（仅 hover 时卡片整体 translateY(−1px)，相对卡片坐标不变） |
| 与顶部开关的关系 | 顶部「详细 / 紧凑」全局基准与 `dshc:board-density-overrides:v1` 单卡覆盖逻辑**不变**；单卡按钮仍只改这一张 |
| 动效 | 沿用现有 FLIP；卡片顶边不变，按钮位置不动。`prefers-reduced-motion` 下无过渡 |

**关键实测**：before 详细 / after 详细 / after 紧凑 的按钮 rect（相对 252.4px 卡）：`left 142.4 / top 247.0 / 22×20` → `right 7.0 / top 7.0 / 26×26` → `right 7.0 / top 7.0 / 26×26`；8 张卡 × 2 密度 × 1440/1024 全部 `right 7.0 / top 7.0 / 26×26`（见 `evidence/geometry.json`）。

## 5. 各状态是否一致

**同一骨架**：所有状态（待派发 / 运行中 / 排队中 / 受阻 / 待验收 / 已验收）紧凑态都只有「顶行 + 标题」。状态之间的差异只来自**现有**徽标、描边与所在列：

| 状态 | 紧凑可见的状态差异 | 被收起的特有内容 |
|---|---|---|
| 待派发 | 待确认徽标（如有）+ 未读/待确认描边 | 需求、未绑定会话、优先级、指标带、footer |
| 运行中 / 排队中 | 排队中徽标；列头青色点/计数 | 时间/步数/tokens/上下文、Timeline、活动行、footer |
| 受阻 | 列头红点/计数；卡内无新增状态词 | 受阻原因、指标带、身份行、footer |
| 待验收 | **未读徽标 + 未读描边** | 轮次切换、结论词、结论徽章、上下文%、footer |
| 已验收 | 列头绿点/计数 | 指标带、身份行、footer |

左轨仍是工作区色（不是状态色）。状态色只在列头 / `--dshc-col-*`，避免和现有工作区色轨混用。

## 6. 窄宽 / 1024 / 1440 / 明暗 / 密度

| 视口 / 卡宽 | 详细高（同组 8 卡） | 紧凑高 | 行为 |
|---|---|---|---|
| 1440（5 列 → 卡宽 252） | 198–325 | **74–94** | 标题 15/20 最多 2 行；槽位 24；chip 22/11px；徽标单行；列间距 8（两密度一致） |
| 1024（5 列 → 卡宽 169） | 215–351 | **92–118** | `@container (max-width:208px)` 标题 14/19；chip 仍 22/11px；`padding-right` 24→**16**（否则工作区名会被提前截断）；徽标换行同现状（review 卡 top row 48px）；无横向溢出 |
| 164–208（极窄） | 实测 164 宽约 330+ | 约 110–118 | 164 下工作区名会省略（`dsh-comman…`，与现状同规则）、徽标换到第二行；不隐藏任何信息（按现有 container-query 行为） |
| 明暗 | — | — | 全部走现有 `--dsw-alias-*` / `--dshc-col-*` / `--dshc-ws-*`；暗色见 01/02，亮色 1024 对照见 06；颜色切换不影响布局/锚点 |
| 密度 | — | — | 全局开关 / 单卡 override 语义不变；混合密度下同一锚点规则成立 |

## 7. 取舍与风险

- **高度代价**：紧凑 51 → 74–94px（+45%～+84%）；换来与详细同一标题（15/600/20）、同一 chip、同一内边距。仍只有详细的约 29–48%。如果更看重密度，可把紧凑标题改 1 行（约 74px 封顶），但 1024 窄列会更早截断。
- **隐藏信息**：紧凑里看不到优先级、待验收结论、受阻原因、当前活动、能力计数；点开详情或展开即可。若希望紧凑保留「待验收结论」或「优先级」，需要第三条摘要行，会牺牲少量统一性。
- **操作可达性**：紧凑不提供 hover 任务操作条（与现状一致）；验收/取消等需先展开或打开详情。是否要保留快捷动作请拍板。
- **槽位成本**：详细顶行右侧少 24px（1440）/16px（1024 以下）。1024 下若不收槽位，`dsh-commander` 会被截成 `dsh-comma…`；已用窄列断点修好（chip 125→125，完整）。164 极窄仍会省略，和现状一致。
- **既有肌肉记忆**：详细卡密度按钮从页脚操作条搬到右上；hover 才出现（与现状显隐逻辑一致）。实现时需更新对应测试（`card-layout` / `board-metrics` 等以旧按钮位置/紧凑字号为断言的用例）。
- **未覆盖 / 待实现验证**：FLIP 动画观感、触屏 `hover:none` 真机、读屏实测、400% 缩放、`pendingContinue` / 继续派发 composer 打开时的切换、更多徽标组合（4/5 个）、全局切换与单卡覆盖混合、RTL。静态原型只证明视觉/锚点/结构；**没有改生产代码**。

## 8. 需要你拍板（≤3）

1. **紧凑只留「顶行 + 标题」**（推荐）可以吗？还是必须保留 优先级 / 待验收结论 / 受阻原因 / 当前活动 之一（需要新增摘要行）？
2. **详细卡的密度按钮从页脚 hover 操作条搬到右上角**（hover/focus 才出现，26×26），接受吗？
3. **紧凑高度 51 → 74–94px** 可以接受吗？如果想更矮，是否接受把紧凑标题改成 1 行（约 74px 上限）？

## 9. 文件与复现

```
docs/design/task-card-density-unification/
├── README.md                          ← 本设计说明
├── shots/01..06 *.png                 ← 交付效果图（1440 宽设计稿/整板）
├── prototype/index.html               ← 可交互原型（直接打开）
├── prototype/proposal.css             ← 隔离的提案样式（不在生产构建）
├── prototype/sheets/03..06.html       ← 说明图 HTML 源（自包含，嵌入 base64 图）
├── evidence/geometry.json             ← 逐卡 rect / anchor / 段落几何
├── evidence/raw/                      ← 原始截图（before/after、hover、2×、宽度带）
├── evidence/before-*.html / after-*.html
└── scripts/                           ← 复现脚本
```

复现（只读生产 `lib/client.js` 与 TS 源；不跑 pnpm build，不写 `lib/`）：

```bash
cd docs/design/task-card-density-unification
export DSH_COMMANDER_HARNESS_MODULES=/tmp/dshc-harness-modules/node_modules
DSH_DENSITY=detailed node scripts/fixture.mjs evidence/before-detailed.html
DSH_DENSITY=compact  node scripts/fixture.mjs evidence/before-compact.html
node scripts/transform.mjs          # before-detailed.html → after-detailed/after-compact.html（注入 proposal.css）
node scripts/capture.mjs            # 看板 + hover 单卡 + geometry.json
node scripts/capture-widths.mjs     # 卡宽 164/208/169/252 宽度带
node scripts/build-sheets.mjs       # 生成 03–06 说明图 HTML
node scripts/shot-sheets.mjs        # 截图到 shots/
node scripts/make-prototype.mjs     # 生成 prototype/index.html
```

说明：before 来自真实 `lib/client.js` + 当前 `STYLES`；after 是同一份真实 DOM 的隔离静态改造（只搬按钮、紧凑去掉正文 + 覆盖 `proposal.css`）。`shot` 全部是 Chrome headless、临时 profile、DPR 1、`prefers-color-scheme` 模拟；`geometry.json` 的坐标是 `getBoundingClientRect()` 相对卡片外框的结果（四舍五入到 0.1px）。
