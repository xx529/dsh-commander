# 任务卡「详细 / 紧凑」统一 · 第 2 轮返工设计稿（待确认，不实现）

> 日期：2026-12-29 · 状态：**第 2 轮设计稿，等用户确认**；纯设计任务：未改生产源码 / 测试 / CHANGELOG / 版本，未 commit / push，未重装或重启 DSH。
> 设计基线：**已发布 v0.5.41**（tag `v0.5.41` / 已安装 release `lib/client.js`，SHA `abba85c2c586dc7322e422d84a051cf70fffa27111fc95b5389a211e52bb9d3d`）。**不纳入**当前工作树里并发的 v0.5.42 看板头部 WIP，不写共享 `lib/`。
> 第 1 轮原稿与效果图保留在上一级目录（[`../README.md`](../README.md)、`../shots/`、`../evidence/`），本目录是**最新提案**。本轮按用户两条批注返工，v1 的旧规则与本目录冲突时以本目录为准。

## 0. 结论先行（两条批注怎么解决）

1. **紧凑模式保留「胶囊那一行」**：详细卡标题下的**指标胶囊行**（`.dshc-card-metrics`：时间 / 步数 / 本轮 tokens / 上下文 % / 优先级 / 待验收结论徽章）现在在紧凑态也出现 —— 同一组节点、同一 token、同一容器查询、同一换行规则。紧凑 = **顶行（工作区 chip + 状态徽标）+ 标题 + 指标胶囊行**；需求、会话/未绑定会话、待验收轮次与结论词面板、依赖条、Timeline、受阻原因、运行活动、footer、hover 操作条、继续派发 composer 仍然收起（不渲染）。
   - 1440 实测：详细 198–325px（均值 232.4）；**紧凑 101–121px（均值 118.5）**，为详细的 **约 37–61%（均值 51%）**。相对 v1 无胶囊行的 74–94px，**每卡 +27px**（= 指标行 21px + gap 6px）；相对现状紧凑 51px 为 ×2.0–2.4。
   - 1024 实测：详细 215–351；紧凑 **118–144**。
2. **右上角状态 chip 恢复基线对齐**：v1 在顶行右侧留 24px 槽位，把「未读 / 待报 / 待确认 / 排队中」等徽标右缘从 **13px 推到 37px**。v2 把密度按钮**从顶行撤下、改挂标题行右端**：
   - 顶行 `padding-right` 归零，状态徽标右缘回到 **13.0px**（= 1px 边框 + 12px 内边距），与无按钮基线像素级相同（4 个状态样例实测 13.0 → 13.0，v1 为 37.0）。
   - 密度按钮外框 **26×26**，锚在 `.dshc-board-card-head` 内 `top:-3px; right:0` → 相对卡片外框 **right 13.0 / top 38.0 @1440**（1440 下 8 张卡 × 2 密度全部一致，**逐卡详细⇄紧凑 Δ = 0**）；
   - **按钮右缘与状态徽标右缘共用同一条 13px 右对齐线**；顶行不再为按钮让位，标题行 `padding-right:30px`（26 按钮 + 4 间距）为按钮让位。
   - 1024：right 仍 13；顶行为单行时 top 38，带徽标换行（48px 顶行）时为 **64**；详细与紧凑逐卡相同。≤208：标题 14/19；按钮尺寸/right 不变。
3. **代价（已实测，见 §5）**：标题区让出 30px（1440：226→196px；1024：143→113px）。1440 下只有 1/8 卡（t-review-2）标题多折一行（245→265px）；1024 下部分两行标题会多截断几个字（如 running 卡“为会话及子代理合计” → “为会话及…”）。状态徽标对齐已完全恢复。

## 1. 第 2 轮效果图（最新，先看这些）

| # | 内容 | 文件 |
|---|---|---|
| 01 | 紧凑整板（after，v2，1440×900 暗色）：8 卡 5 列；待派发 / 运行中（含排队中）/ 受阻 / 待验收（未读 + 待报）/ 已验收，全部带指标胶囊行 | [`shots/01-compact-after-1440-dark.png`](shots/01-compact-after-1440-dark.png) |
| 02 | 详细整板（after，v2，1440×900 暗色）：按钮在标题行右端；状态徽标恢复贴右 | [`shots/02-detailed-after-1440-dark.png`](shots/02-detailed-after-1440-dark.png) |
| 03 | 密度按钮统一锚点 before/after：现状页脚 vs 标题行右端；红框 + 精确坐标/尺寸；Δ 0 | [`shots/03-toggle-anchor.png`](shots/03-toggle-anchor.png) |
| 04 | 紧凑结构（revised）：**保留 ① 顶行 / ② 标题 / ③ 指标胶囊行**；④–⑦ 收起；容器 token | [`shots/04-compact-anatomy.png`](shots/04-compact-anatomy.png) |
| 05 | 紧凑 before / after 同屏（revised）：51px 旧紧凑 → 101–121px 新紧凑 | [`shots/05-before-after-compact.png`](shots/05-before-after-compact.png) |
| 06 | 窄列 / 1024 / 明暗（revised）：1024 暗亮 + 164/208/169/252 宽度带（紧凑 & 详细） | [`shots/06-responsive-theme.png`](shots/06-responsive-theme.png) |
| **07** | **第 2 轮新增：状态徽标对齐修复** — 同一张待验收「未读」卡的 基线 / v1 被挤偏 / v2 三版 2× 放大对照；未读 / 待报 / 待确认 / 排队中 4 样例「无按钮基线 vs v2」+ 红框 & 13px 对齐线 | [`shots/07-chip-alignment.png`](shots/07-chip-alignment.png) |

交互原型（浏览器直接打开）：[`prototype/index.html`](prototype/index.html) — 悬停卡片 → 标题行右端按钮 → 点击切换；紧凑保留 顶行 + 标题 + 指标胶囊行；顶行状态徽标位置不动。
原始证据：[`evidence/geometry.json`](evidence/geometry.json)（逐卡 rect / anchor / flags / 段落几何）、[`evidence/alignment.json`](evidence/alignment.json)（三版 flags inset 对照）、`evidence/raw/`（before/after 1440/1024/明暗原图、单卡 hover、2× 卡图、宽度带、对齐裁切）。`evidence/before-*.html` / `after-*.html` 为可复现静态 DOM。

## 2. 最终规则（v2）

### 2.1 紧凑保留（KEEP · 3 层）

| 层 | 内容 | 说明 |
|---|---|---|
| ① 顶行 | 工作区 chip + 状态徽标（未读 / 待报 / 待确认 / 继续派发 / 排队中 / 恢复中；及显示全部对话时的 commander 标记） | 与详细卡完全同一组件：22px chip / 11px 字 / 同一 `board-colors` tone / 可点击筛选；徽标右缘 13px（与基线一致） |
| ② 标题 | `15 / 600 / 20`，最多 2 行（`text-wrap:balance` 继承）；右侧为密度按钮 26×26 锚点（`padding-right:30px`） | 与详细卡同一字号/行高/截断规则；hover 全文 tooltip 沿用 |
| ③ 指标胶囊行 | **`.dshc-card-metrics`**：时间 / 步数 / 本轮 tokens / 上下文 % / 优先级 / 待验收结论徽章 | **第 2 轮新增保留**。与详细同一组节点、同一 v0.5.41 样式（含 `dshc-duration-slot` 固定宽计时槽）、同一容器查询与换行；不写紧凑版 |
| 容器 / 状态 | 圆角 10、1px `border-l1`、`card-fill` 底、3px 工作区色轨、hover 抬升/阴影、`:focus-visible` 2px 环、未读描边、待确认内描边 | 全部沿用详细卡；左轨仍是工作区 tone（不是状态色） |

### 2.2 紧凑收起（HIDE · 不渲染）

需求行、会话行（含未绑定会话）、待验收面板（轮次切换 + 结论词；**结论徽章在指标行里，保留**）、依赖条、Timeline 进度徽章、受阻原因、运行活动行、footer（时间 / 轮次 / 能力计数）、hover 任务操作条（预览会话 / 继续派发 / 暂停 / 取消 / 验收 / 归档）、继续派发 pending 行与 composer。旧的紧凑专属字号（12.5/16 标题、9.5px chip、7px 上内边距、5px 列间距）继续作废；两种密度用同一 12px 内边距 / 6px 节奏 / 8px 列间距。

### 2.3 详细态相对 v0.5.41 只改什么

- 密度按钮从「页脚 hover 操作条第 1 枚」移到**标题行右端锚点**；页脚操作条删掉分隔线，只剩任务动作（预览 / 暂停 / 取消 …）。其余详细内容、顺序、字号、内边距、各状态不变。
- `.dshc-board-card-head` 增加 `padding-right:30px` → 标题文本区 226→196px @1440（143→113 @1024）。实测仅 1/8 卡（t-review-2）在 1440 多折一行：245→265px；1024 该卡本来 2 行，高度不变；其余 7 张高度不变。
- **顶行 padding-right 恢复 0**（v1 的 24/16px 槽位撤销）。**状态徽标右缘 13 / top 13 与无按钮基线完全一致**。
- 顶部「详细 / 紧凑」全局开关与 `dshc:board-density-overrides:v1` 单卡覆盖语义不变。

## 3. 密度按钮与右上区域的几何（核心）

```
卡片（1440 实测宽 252.4）
┌────────────────────────────────┐
│ [工作区 chip]      [未读/待报…] │ ← 顶行 padding-right 0；徽标右缘距外框 13 (=1 边框+12 内边距)
│ 标题 15/600/20 …        (⌃)   │ ← 锚点：head 内 absolute top:-3px; right:0; 26×26
│ [33:35][132][19.3M][25%][P2]   │     → 外框 right 13 · top 38（与徽标同一条 13px 右对齐线）
│ …详细正文（紧凑不渲染）…        │
└────────────────────────────────┘
```

| 项 | 规则 / 实测 |
|---|---|
| 按钮锚点 | `.dshc-board-card-head`（`position:relative; padding-right:30px`）内绝对定位：`top:-3px; right:0; width:26px; height:26px; border-radius:6px`。相对卡片外框：**right 13.0 / top 38.0 @1440**（= 1 边框 + 12 内边距；head top = 13 + 顶行 22 + gap 6 = 41，41−3=38）。中心与标题第一行中线对齐 |
| 顶行 / 状态徽标 | `padding-right: 0`（v1 的 24/16 槽位删除）。状态徽标 rect 的右缘 inset = **13.0px**、top = 13.0px，等于 v0.5.41 无按钮基线；4 个样例（未读 36px、待报 36px、待确认 46px、排队中 46px 宽）全部 13.0px |
| v1 反例（已废弃） | 顶行 padding-right 24 → 徽标右缘 **37.0px**（比基线右移 24px，空出一段白）；按钮 top:6/right:6 → 相对外框 right7/top7。**v2 删除** |
| 按钮外观 / 文案 | 26×26 / 圆角 6 / 图标 14×14（双箭头 stroke 1.8）。详细 → 向上双箭头（点后收起），紧凑 → 向下双箭头（点后展开）。`title` + `aria-label`「折叠为紧凑卡 / 展开为详细卡」；`aria-expanded`（详细 true / 紧凑 false），可加 `aria-controls` |
| hover / focus / 触屏 | 常态 `opacity:0; pointer-events:none`；卡片 `:hover` / `:focus-within` 显示（顶行徽标不移动，因不在同一槽位）；按钮 `:hover` → `--dsw-alias-interactive-bg-hover`；`:focus-visible` 2px `border-selected` 环（offset 1）；`@media (hover:none)` 常显 |
| 键盘 | 原生 button，位于标题之后（Tab：卡 → 工作区 chip → 标题 → 密度按钮 → 指标里的 verdict 按钮 → …）。Enter/Space 切换并 `stopPropagation`；**按钮节点不重建**，焦点留在按钮上，可再次切换。紧凑不渲染正文，无隐藏 Tab 停靠点 |
| 切换不跳 | 详细与紧凑共用同一顶行与同一标题行（同字号/同 clamp）。同一张卡：8 张 × 2 密度 @1440 全部 `right 13.0 / top 38.0 / 26×26`，Δ=0。1024：right 13 不变，top = 38（顶行 22px）或 **64**（徽标换行 → 48px 顶行）；**详细与紧凑逐卡相同**（见 §4） |
| 宽度响应 | 顶行不再给按钮让位，徽标始终 13px。`@container (max-width:208px)` 标题 15→14/19（既有规则）；按钮不动（仍 26×26、right 13、top 依赖顶行是否换行）。164 时工作区名按现状截断（`dsh-comman…`），徽标换行同现状 |
| 与顶部开关关系 | 不变；单卡按钮仍只切这一张（overrides 只存差异） |

**v1→v2 的几何变化**：删除 `.dshc-board-card-top { padding-right:24px }` 与 ≤208 的 16px；删除卡片绝对锚点 `top:6/right:6`；新增 `.dshc-board-card-head { padding-right:30px }` 与 head 内锚点。**按钮仍在「右上区域」**（标题行右端），不与状态徽标争顶行。

## 4. 高度 / 响应式实测（v0.5.41 基线，Chrome 1440×900 / 1024×768，DPR1）

| 场景 | 详细（8 卡） | 紧凑（8 卡） | 备注 |
|---|---|---|---|
| 1440 · 卡宽 252.4 | 198–325（均值 232.4） | **101–121**（均值 118.5） | 紧凑/详细 逐卡 37–61%（均值 51%）；v1 紧凑 74–94，v2 **+27px/卡**（指标行 21 + gap 6） |
| 1024 · 卡宽 169.2 | 215–351（均值 259.9） | **118–144**（均值 133.8） | 标题 14/19；≤208 槽位无（v1 的 16px 撤销）；4/8 卡顶行 48px → 锚点 top 64，其余 38 |
| 1440 锚点 | 全部 right13 / top38 / 26×26 | 同左 | 8 卡×2 密度 Δ0；两密度逐卡相同 |
| 1024 锚点 | right13 / top 38 或 64 | 同左（逐卡相同） | top38：proposed-1/running/blocked/done；top64：proposed-2/queued/review-1/review-2 |
| 状态徽标右缘 | 13.0（4 个带徽标样例） | 13.0 | v1 为 37.0；基线 13.0 |
| 明暗 | — | — | 全部走 `--dsw-alias-*` / `--dshc-col-*` / `--dshc-ws-*`，无新增字面色；亮 1024/1440 见 06 与 raw |

- 状态一致性：所有状态同一条骨架（顶行 + 标题 + 指标行）。差异只来自现有徽标 / 描边 / 列头与指标内容（待验收多一枚结论徽章；待派发待确认、排队中、未读、待报等仍是同一 flags 组）。左轨 = 工作区 tone，不是状态色。
- 本组数据新增「待验收 · 待报」样例（`reportPending`，t-review-2）；未读样例 t-review-1。101px 的 t-blocked 是组内唯一单行标题；其余 2 行 → 121px。

## 5. 取舍与风险

- **高度代价**：保留胶囊行后紧凑 101–121px（v1 74–94 → +27px/卡；现状 51 → 约 ×2.0–2.4）。相对详细仍只有约 37–61%（均值 51%），但比 v1 的「约 29–48%」更高。若想回收高度，可把紧凑标题限制为 1 行（所有卡约 101px 封顶）——见 §6。
- **标题宽度代价（本轮对齐修复的关键取舍）**：按钮挂标题行右端 → 标题区 −30px（1440 226→196；1024 143→113）。1440 只有 t-review-2 多折一行（245→265）；1024 下受影响更多，2 行标题会多截断约 2–3 个汉字（如 running 卡「…为会话及子代理合计」→「…为会话及…」）。若把按钮换回顶行，则状态徽标会被挤偏（即本轮批注的问题），故选择保状态徽标对齐。
- **1024 顶行换行**：带徽标的 4 张卡顶行 48px（基线即如此），标题行与按钮随之下移到 top 64 —— 详细/紧凑逐卡一致，不跳；且 right 13 不变。
- **隐藏信息**：紧凑保留指标行后，时间/步数/tokens/上下文/优先级/验收结论可见；仍看不到需求、会话、轮次切换、结论词、受阻原因、当前活动、能力计数与 footer；快捷操作仍需展开或打开详情（与 v1 相同）。
- **v1 遗留清理**：所有 v1 的「顶行槽位」「锚点 right7/top7」「紧凑标题 74–94 / 只留标题+chip」描述已作废；`README`（上一级）保留原稿供对照。
- **未覆盖**：FLIP 动画观感、触屏 `hover:none` 真机、读屏实测、400% 缩放、继续派发 composer 打开时切换、更多徽标组合（4/5 个）、全局/单卡覆盖混合。静态原型只证明视觉/锚点/结构；**未改生产代码**。

## 6. 仍需用户拍板（≤3）

1. 密度按钮改挂**标题行右端**，标题文本区 −30px：接受 1024 下个别 2 行标题多截断几个字、以及 1440 下 t-review-2 多折一行（245→265）吗？（这是让状态徽标回到 13px 基线的代价）
2. 紧凑保留指标行后高 101–121px（v1 74–94，现状 51）可接受吗？若要更矮，是否接受把紧凑标题限制为 **1 行**（约 101px 封顶，代价是长标题在紧凑态更早省略）？
3. 紧凑=顶行+标题+指标行、其余按 §2.2 收起，是否确认？若还要在紧凑里保留需求/会话/验收轮次中的任何一项，请指出（会增加高度并破坏三行骨架的统一）。

## 7. 文件与复现

```
docs/design/task-card-density-unification/round2/
├── README.md                     ← 本设计说明（最新）
├── shots/01..07 *.png            ← 第 2 轮效果图（1440 宽）
├── prototype/index.html          ← 可交互原型（直接打开）
├── prototype/proposal.css        ← 隔离提案样式（v2）
├── prototype/sheets/03..07.html  ← 说明图 HTML 源（自包含 base64）
├── evidence/geometry.json        ← 逐卡 rect / anchor / flags / 段落几何（v2 实测）
├── evidence/alignment.json       ← 基线 / v1 / v2 的 flags 右缘对照
├── evidence/raw/                 ← before/after 原图、hover、2× 卡图、宽度带、对齐裁切
├── evidence/before-*.html / after-*.html
└── scripts/                      ← 复现脚本（fixture / transform / capture / widths / align / sheets / prototype）
```

复现（只读 /tmp 的 v0.5.41 快照；**不读当前工作树 src、不跑 pnpm build、不写共享 lib**）：

```bash
# 基线快照（v0.5.41；安装包里的 release client.js，SHA abba85c2…）
git archive v0.5.41 | tar -x -C /tmp/dshc-design-baseline-v0.5.41
mkdir -p /tmp/dshc-design-baseline-v0.5.41/packages/dsh-commander/lib
cp ~/.dsh/profiles/desktop/node_modules/dsh-commander/lib/client.js \
   /tmp/dshc-design-baseline-v0.5.41/packages/dsh-commander/lib/client.js
# 确认 SHA256 = abba85c2c586dc7322e422d84a051cf70fffa27111fc95b5389a211e52bb9d3d（v0.5.41）；
# 若桌面包已升级到更高版本，请从 v0.5.41 release tarball 取该文件。

cd docs/design/task-card-density-unification/round2
export DSH_COMMANDER_HARNESS_MODULES=/tmp/dshc-harness-modules/node_modules
export DSH_DESIGN_BASELINE=/tmp/dshc-design-baseline-v0.5.41
DSH_DENSITY=detailed node scripts/fixture.mjs evidence/before-detailed.html
DSH_DENSITY=compact  node scripts/fixture.mjs evidence/before-compact.html
node scripts/transform.mjs         # → after-detailed/after-compact（v2 CSS/DOM）
node scripts/capture.mjs           # 整板 + hover 单卡 + geometry.json
node scripts/capture-align.mjs     # 三版 flags inset + 2× 对齐裁切 + alignment.json
node scripts/capture-widths.mjs    # 164/208/169/252 宽度带
node scripts/build-sheets.mjs && node scripts/shot-sheets.mjs   # 03–07 → shots/
node scripts/make-prototype.mjs    # prototype/index.html
```

说明：before 来自已发布 v0.5.41 的真实 `lib/client.js` + 该版本 `STYLES`；after 是同一份真实 DOM 的隔离静态改造（只搬按钮 / 紧凑保留三行 + `proposal.css`）。截图均为 Chrome headless、临时 profile、DPR1、模拟 `prefers-color-scheme`；`geometry.json` 的坐标是 `getBoundingClientRect()` 相对卡片外框的结果（四舍五入到 0.1px）。
