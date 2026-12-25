# 待验收卡 · 统一 UI 交互原型

> 2026-12-25 · `task_my30jy0e1c01fe` · **只读原型，本轮不改生产、不 commit / push 生产、不发布**。
> 用户：「待验收的任务卡的 UI 设计可以优化一下，现在看上去有点不太统一」。
> 这个目录是给用户确认的 **可交互 prototype + before/after 截图**；用户已确认，本设计已落成 **v0.5.13** 的 Client 样式（生产实现见 `docs/validation/board-card-unified-2026-12-25/REPORT.md`）。
>
> **最终生产口径（v0.5.13）**：工作区 chip 统一放顶行（与右侧角标同一行），但样式保持既有「颜色底（工作区色）+ 文件夹 ICON + 文本」——原型里曾用的「中性底 + 5px 色点」只在早期评审稿中出现、未进入生产。顶行/两行属性网格/独立标题/关键词微标题/无描边 chip/统一操作栏均已落地并覆盖全部五种状态列（待派发、运行中、受阻、待验收、已验收），不再只限待验收。

## 0. 怎么打开

直接双击 `index.html`（`file://` 即可，无构建、无依赖、无网络请求）。也可以用 query 固定一个画面：

```
index.html?theme=dark&width=252
index.html?theme=light&width=164&variant=after
index.html?variant=before&theme=dark&width=252
index.html?variant=compare&theme=dark&width=252
index.html?only=task_my2e1utx769c36,task_my2rux10ed9e24
index.html?theme=dark&width=252&task=task_my2e1utx769c36&round=9
```

顶部工具条（都可点，也可用 query 固定）：**方案** 统一后 / 现状 v0.5.11 / 对照；**主题** 暗色 / 亮色；**卡宽** 252 / 220 / 196 / 164。
原型里 `?only=` 只是截图/聚焦用，不影响卡片设计本身。

可交互点：

- **轮次**：`‹ 第 N 轮 ›`（无菜单、默认当前最新、边界禁用）。切到历史轮 → 出现「正在看第 N 轮（历史）· 任务当前第 M 轮」+「回到当前轮」；该轮的关键词 / verdict / 时间脚注一起换。
- **点「第 N 轮」文本**：只更新右侧「会话回报（定位模拟）」并滚到对应轮次 + 高亮，底部一条 toast；看板宽度、卡片位置、侧栏宽度/可见性不变。定位第 5 轮可看到侧栏滚动。没有回报的轮次只保留下方 toast（不堆叠说明条）。
- **继续派发**（底部循环箭头图标）：展开内联 composer（自动聚焦、1000 字计数、Enter 提交 / Shift+Enter 换行 / Esc 收起）；空提交先出「没有填写批注。」确认块 → 确认或返回修改；提交后只出现「已请求继续派发第 N+1 轮，等待指挥官确认」pending 行 + toast，不直接派发；取消保留草稿。
- **关键词 chip**：点击打开右侧详情抽屉并高亮该词（无 `title` tooltip）；`Esc` / 遮罩 / 关闭按钮关闭。
- **verdict 角标**：点击打开详情（不高亮词）。
- 操作栏：展开/紧凑、预览会话、继续派发、取消、验收、归档——都是真实 `<button>`，有 `aria-label` + `title`；验收/取消/归档/密度在原型里只提示，不改状态。
- 底部脚注：时间区间、能力计数；旧记录无关键词时无关键词块、无空框。

## 1. 数据：真实为主，压力样例明确标注

| # | id | 标题 | 来源 | 轮次 | verdict | 关键词 | 能力 |
|---|---|---|---|---|---|---|---|
| A | `task_my2e1utx769c36` | 实现companion-life-ui千问实时语音受控集成 | 当前 commander.sqlite3 真实 review | 第 10 轮（共 10 轮） | 6/6 | 5 | 能力 (—) |
| B | `task_my2rux10ed9e24` | 修复轮次轨迹切换session后信息不同步 | 当前 DB 真实 review | 第 1 轮 | 4/4 | 5（含 risk / warn） | 能力 (—) |
| C | `task_my09t28s6f7fad` | 调研辅助AI做科学实验的方法类skill | 当前 DB 真实 review · 旧记录无 conclusionTags | 第 1 轮 | 5/5 | 0 | 能力 (8/187) |
| D | `task_my1cha0gc5efe4` | 查看并评估football-lab新增issue | **历史真实 review 快照**（v0.5.0 时；现库已归档） | 第 3 轮 | 3/3 | 5（含 neutral） | 能力 (7/190) |
| E | `synthetic-long` | 汇总多轮发布记录并核对产物哈希与安装状态 | **长词压力样例**（沿用上一原型 synthetic-long 的 5 个长词；非当前真实任务） | 第 1 轮 | 5/5 | 5（6 个输入截前 5） | 能力 (3/12) |

- A/B 就是用户截图两张卡；标题、轮次、验收计数、结论关键词、能力、时间都来自 **2026-12-25 的 commander.sqlite3 只读快照**（`gen_data.py` 生成 `data.js`）。
- A 的 10 轮来自 `acceptanceHistory` / `task_timeline` 的真实数据；切轮时 session 标题、关键词、时间、verdict 联动是真数据。A 的 1–4 轮无关键词（演示历史轮降级）；C 的当前轮是旧记录无关键词（演示无空框/占位）。
- D 的标签/能力/验收来自 v0.5.0 旧原型里的真实快照，时间窗补自当前 DB 的 `task_timeline`（第 3 轮 `18:14 → 18:20 · 5m`）。D 只为补充 neutral tone 与 `7/190` 能力计数。
- E 仅用于检验长词换行（`v0.4.18 三资产 SHA 全部一致` / `desktop 安装返回 restart-required` / …），数据里显式 `kind:'stress'`，不是当前真实任务。
- 时间以 `DEMO_NOW = 2026-12-25 21:45` 本地时区判断「今日」：A/B 显示 `今日 17:08 → 18:34 · 1h 26m` / `今日 17:12 → 17:27 · 15m`；C `12/23 23:11 → 23:38 · 26m`；D `12/24 18:14 → 18:20 · 5m`。脚注不丢信息：仍是时间区间 + 时长 + 能力计数。

## 2. 统一后的结构（After）

```
┌──────────────────────────────────────────────┐
│ [● companion-life-ui]              [✓ 6/6]  │ ← ① Header 顶行：工作区 chip（中性 + 5px 色点）+ verdict
│ 实现 companion-life-ui 千问实时语音受控集成    │ ← ② Title：独立主标题（15px / 650 / 1.36）
│ 需求  Qwen 实时语音受控集成            普通   │ ← ③ Context：两行属性网格（标签 24px 列 + 值）
│ 会话  实现千问实时语音受控集成                │
│ ┌ 轮次  ‹  第 10 轮  ›              当前 ┐  │ ← ④ round-well：与 keyword-well 同一表面
│ └──────────────────────────────────────────┘  │
│ ┌ 结论关键词                         5 个 ┐  │ ← ⑤ keyword-well：微标题 + 数量
│ │ [✓ 持续接收] [✓ 状态机驱动] [✓ 页面无 commit] │
│ │ [✓ 真实 E2E 通过] [⚠ 真实人声未验收]       │
│ └──────────────────────────────────────────┘  │
│ 今日 17:08 → 18:34 · 1h 26m         能力 (—) │ ← ⑥ Foot：发丝线之上，10px tabular
│ ─────────────────────────────────────────────  │
│                     [≡] │ [↗] [↻] [✕] [✓] [▣] │ ← ⑦ Actions：26px 同款图标，常驻
└──────────────────────────────────────────────┘
```

**为什么更统一**：

1. **一个主次轴**：以前标题和 verdict 一行、工作区又在下面的「身份区」里，和需求/会话一起抢注意力。现在顶行只放「范围（工作区）+ 结论（verdict）」，标题成为独立的主标题；工作区从 3 行身份里抽出，上下文只剩 2 行有固定标签的属性（需求 / 会话）。
2. **顶行工作区 chip 保留颜色底 + 文件夹 ICON + 文本**：终稿没有改为中性色点。工作区从三行身份中提升到顶行，与右侧角标（verdict / 排队中 / 待确认等既有角标）同一行；详细卡两行属性网格只剩需求 / 会话。
3. **两套同款 well**：轮次控件不再挤在会话行右侧（9.5px 小药丸），而是和关键词区共用同一套「圆角 8px + 四边 1px + 3% 浅底」容器；一个卡片里两个「小面板」同构，节奏一眼可读。轮次按钮放大到 24px、`第 10 轮` 11.5px/650，右侧加 `当前 / 历史` 状态胶囊（来自已有状态，不是新数据）。
3. **外框只画一次**：v0.5.11 是「关键词外框 + 每个 chip 自己的内描边」双层描边；After 把外框留给 well，chip 变成无描边的二级标签（只留 4.5% 淡底 + tone ICON + 文字轻染）。更少嵌套框，关键词更像「结论列表」而不是一堆小按钮。
4. **字阶与节奏收敛**：标题 15/650 → 属性 11/500 → 微标题 9.5/600 → chip 10.5/500 → footer 10/500；所有区块统一用 12px 卡片内边距、10px 区块 gap、4/8/12 间距族。Before 的 13.5 标题、10px 身份行、9.5px 轮次、10.5 chip 混在一起，主次不清楚。
5. **操作栏统一规格**：6 个操作都 26×26（≤185 收 20×24）、14px 线性图标（窄卡 12px）、6px 圆角、hover 同一 7% 浅底、focus-visible 同一 accent 环；视图操作与任务操作之间一条 1px 分隔。Before 的 24×22 小按钮和轮次药丸、footer 小字互相挤在一起。
6. **颜色只做语义**：表面都是中性 `label-primary` 混色；颜色只出现在 verdict、tone ICON/文字、workspace 5px 点、priority/round-state 小胶囊。Before 的 workspace 是整块彩色药丸，加上 verdict / chips 的彩色文字，整张卡显得杂。After 仍保留工作区识别（点色）但退为次级。

## 3. Before → After 对照

| 维度 | Before（v0.5.11 现状复刻） | After（本原型） |
|---|---|---|
| 卡片 padding / gap | 10px 12px / gap 5px | **12px / gap 10px** |
| 顶行 | 标题 + 右上 verdict 同排；工作区是身份区第 1 行 | **工作区 chip（既有颜色底 + 文件夹 ICON + 文本）+ verdict/角标顶行；标题独立下一行** |
| 上下文 | 3 行：工作区（彩色药丸）/ 需求+优先级 / 会话+轮次内联 | **2 行：需求+优先级 / 会话**，24px 固定标签列 |
| 轮次 | 会话行右侧 22px 高小药丸，9.5px 文字 | **独立 round-well**：24px 步进按钮、11.5px/650 标签、`当前/历史` 胶囊 |
| 关键词 | 外框 7px + 每个 chip 有内描边（双层框），无区块标题 | **8px well（同轮次）+「结论关键词 / 5 个」微标题 + 无描边 tonal chip** |
| 脚注 | 10px / 9.5px 混排 | **10px tabular；10px 左右；发丝线 padding-top 8px** |
| 操作栏 | 24×22、仅在 hover 可见（现状） | **26×26 同款图标、常驻可见**（hover/focus 同反馈） |
| 圆角 | 卡 10 / 关键词框 7 / chip 5 | 卡 10（不变）/ well 8 / 控件 6 / chip 5 |
| 字阶 | 13.5 标题、10 身份、9.5 轮次、10.5 chip | 15 标题、11 属性、9.5 微标题、11.5 轮次、10.5 chip、10 footer |
| 卡片高度（252，暗色） | 248 / 294px（A / B） | 365.8 / 411.8px（+118px，见取舍） |

Before 是按生产 v0.5.11 的 DOM/样式**近似复刻**（用于同数据对照，不是生产截图）；After 的改动只在 `prototype/review-card-unified/` 的 `styles.css` + `app.js`。

## 4. 设计规则（给后续实现用的 token）

### 4.1 间距

- 卡片内边距 `12px`；区块 `gap: 10px`（头部内 `8px`，上下文行间 `4px`）。
- well 圆角 `8px`、`1px` 描边、`3%` 浅底；轮次 well `padding: 4px 4px 4px 10px; min-height: 34px`；关键词 well `padding: 7px 9px 8px`，标题行与 chips 之间 `6px`。
- chips：`gap: 4px 5px`；chip 内 `padding: 2px 5px 2px 8px`；icon→text **4px**（`margin: 2.5px 4px 0 -4px`，与 v0.5.11 相同）。 ≤208：chip 10px/14px + padding `2px 4px 2px 7px` + icon 9px；≤185：chip 9.5/14 + padding `2px 3px 2px 6px` + icon 8.5px。
- footer `padding-top: 8px` + 1px 发丝线；actions 行高 26px（≤185 20×24px）。

### 4.2 字阶 / 字重

| 角色 | 字号/行高 | 字重 | 颜色 |
|---|---|---|---|
| 标题 | 15px / 1.36（≤208 14.5，≤185 14） | 650 | `--text` |
| 上下文值 | 11px / 16px（窄卡 10.5） | 500 | `--text-2` |
| 上下文标签 / well 微标题 | 9.5px / 12px，letter-spacing .04–.06em | 600 | `--text-3` |
| 轮次标签 | 11.5px（≤185 11） | 650 | `--text`（历史 `--tone-warn`） |
| chip | 10.5px / 15px（≤208 10，≤185 9.5） | 500 | `--text-2`；tone 轻染 |
| footer | 10px / 14px；能力 9.5px | 500 | `--text-2` / `--text-3` |
| verdict | 11px | 650 | `--tone` |
| 工作区 chip / priority | 10.5px / 9.5px | 600 / 500 | `--text-2` / `--text-3` |

### 4.3 颜色 / 表面

- 表面：`background: color-mix(in srgb, var(--text) 3%, var(--card-bg))`；边框：`color-mix(in srgb, var(--text) 10%, var(--line))`。同款用于 round-well 与 keyword-well。
- verdict / chip：tone token 仍是 `--tone-positive #57d9a3`、`--tone-neutral #9fb0c7`、`--tone-warn #f2c15c`、`--tone-risk #ff7e7e`（暗）；亮色用既有深色变体。positive/risk 文字 34% 轻染，warn 24%，neutral 保持继承中性色。
- 工作区：中性 chip + 5px `--ws` 点（green/blue/amber/violet/teal 五色仅用于点），不再整块染彩；priority / round-state 是中性小胶囊，历史状态用 warn 色。
- 操作图标：`--text-3`，hover 7% 背景 + `--text`；focus-visible 2px `--accent`；继续派发展开时 `aria-expanded=true` 用 accent 14% 背景。

### 4.4 响应式（容器查询 `rv-card`）

- ≤208px：标题 14.5、chip 10/14、icon 9、上下文 10.5。
- ≤185px：标题 14、隐藏 round-well 的「轮次」文字（按钮仍可读）、轮次步进 20×22、标签 11、state 9px、chip 9.5/14 + icon 8.5、操作 20×24 + 图标 12。
- 四档 252/220/196/164 都验证：**无横向滚动、无 chip 裁切、无 action/round-well 溢出、全部 chip 在 well 内**。卡宽 164 时工作区名称会省略，但 `title` 保留完整名称；上下文值原本就有省略 + title。

### 4.5 交互行为（与现有一致）

- 轮次：`‹ / 第 N 轮 / ›` 三个原生 button，无菜单、无 aria-haspopup；默认当前最新；边界禁用；切历史出提示条 + 回到当前轮；历史轮无关键词只显示原降级文案（不出现空框）。
- 点轮次文本定位：保留「不改布局/不收起侧栏」——只更新侧栏内容并滚动高亮，`stage / side / card` 几何前后完全一致；只保留下方一条 toast。没有回报锚点只 toast（不堆叠说明条）。
- 继续派发：composer 内联在 footer 与 actions 之间；空输入先确认，不直接派发；提交后 pending 行 + toast；取消保留草稿。`aria-expanded`、`aria-label`、标题（→ 第 N+1 轮）与焦点都保留。
- 关键词：≤5 全部直列、无 +N、无 title tooltip；点击 chip 打开详情抽屉并高亮该词（`detail-tag[data-highlight=true]`），Esc/遮罩关闭；verdict 点击开详情不高亮。
- 旧记录无关键词字段：无 `keyword-well`、无空框、无占位（与 v0.5.11 一致）。

## 5. 验证

```bash
cd /Users/lzx/Documents/GitHub/dsh-commander/prototype/review-card-unified
node verify.mjs   # 无头 Chrome :9587；写 verification.json + shots/*.png
```

- **83/83 checks passed**（`verification.json`；无 JS 异常 / console error）。
- 覆盖：真实 5 卡内容与顺序（A 6/6、B 4/4、C 旧记录无词、D 7/190、E 5 长词）；`今日`/日期时间窗；头部层级（workspace+verdict 同行、title 独立、context 两标签）；区块顺序与两 well 表面（8px / 四边 1px）；footer 1px 发丝线；6 个操作按钮/aria/title；chip 无描边/无 title/tone icon/文字轻染/4px gap；≤5 全在 well 内；无横向滚动。
- 暗/亮 × 252/220/196/164 共 8 组：卡宽正确、无横向滚动、无 chip 裁切、无 round/action 溢出；另测 196/164 长词卡不溢出。
- before 4 张对照（暗/亮×252/164）：现状复刻仍可显示 2 卡 + 10 chips + 无裁切；compare 暗/亮 252 + dark 164：Before 2 + After 2 同屏。
- 交互：轮次默认最新、切到 9 再回 10、切到 1 无词降级（旧记录文案）、边界禁用；点第 10 轮 → 1 条 toast + 侧栏高亮 + **布局几何完全一致**；第 5 轮 → 侧栏滚动到条目；composer 展开/自动聚焦/计数/提交/pending/空确认/返回/取消保留草稿；关键词详情高亮/Esc/关闭；verdict 详情；密度/验收/预览按钮 toast。
- 实测高度（暗/亮相同）：252 `[365.8, 411.8]`；220 `[383.4, 405.4]`；196 `[396.9, 400.9]`；164 `[451.4, 418.9]`；before 252 `[248, 294]`、before 164 `[349, 319]`。高度增加是当前取舍（见下）。
- 数据快照：`data.js` 来自只读 commander.sqlite3 + session 日志；`data-extra.js` 的 D 是历史真实快照、E 是显式压力样例。没有写入 live，没有改生产代码。

## 6. 待确认的取舍点

1. **卡高**：After 252 的 A/B 从 248/294 → 365.8/411.8（+118px，约 +48%）；164 从 349/319 → 451.4/418.9。这是 12px padding + 10px gap + 独立标题行 + round-well + 关键词微标题 + 常驻操作栏的代价。若觉得太高，可优先砍：① gap 10→8；② 关键词微标题行去掉；③ 操作栏改回 hover。个人建议保留 gap 10 与 round-well，关键词微标题可再议。
2. **操作栏常驻**：After 把 6 个操作图标设为常驻（26×26；hover/focus 反馈），更易发现也更「统一」；当前生产只在 hover/focus 时显示。若希望延续旧行为，可只保留常驻外观、hover 才提亮/可点？需要确认。
3. **chip 去掉独立描边**：After 把双层框（外框 + chip 内描边）收敛为「外框 well + 无描边 tonal chip」。若更喜欢「每个关键词都像独立标签」的边界感，可恢复 chip 内描边，但会回到双层框。
4. **工作区从彩色药丸 → 中性 chip + 点**：更少彩色、更安静；但工作区的识别从「整块颜色」变成「5px 点」。若用户靠颜色快速扫工作区，可改成保留淡色底但降低饱和。
5. **`当前 / 历史` 小胶囊**：是新视觉提示（状态本身来自已有数据），放在 round-well 右侧。如嫌多，可去掉，只留历史提示条。
6. **上下文标签「需求/会话」**：After 用 24px 字标列代替了 3 行图标；更清晰但多了文字标签。若希望保留 icon 风格，可换成 14px 图标 + 同样对齐。
7. **Before 是复刻**：用于对照，不是生产截图；生产实现时需以真实 DSH token/嵌套（例如 TaskModal 的 `dshc-concl-kw--detail` 不加外框）逐项对齐。
8. **响应式 164 的工作区名会省略**：`title` 保留全名；如希望 164 也全显示，需要把 workspace chip 允许换行或牺牲 verdict 尺寸，需确认优先级。

## 7. 截图索引（`shots/`）

- **Before/After 对照**：`compare-dark-252.png`、`compare-light-252.png`、`compare-dark-164.png`
- **After 暗色四宽**：`after-dark-252.png`、`after-dark-220.png`、`after-dark-196.png`、`after-dark-164.png`
- **After 亮色四宽**：`after-light-252.png`、`after-light-220.png`、`after-light-196.png`、`after-light-164.png`
- **Before 暗/亮**：`before-dark-252.png`、`before-light-252.png`、`before-dark-164.png`、`before-light-164.png`
- **全量 5 卡（暗 252 长图）**：`after-dark-252-all.png`
- **边界**：`after-dark-252-old.png`（旧记录无关键词）、`after-dark-252-long.png`、`after-dark-196-long.png`、`after-dark-164-long.png`（长词压力）
- **交互态**：`after-dark-252-history.png`（历史轮 9 + 回到当前）、`after-dark-252-locate.png`（定位第 10 轮：toast + 侧栏高亮）、`after-dark-252-locate-round5.png`（侧栏滚动）、`after-dark-252-composer.png`、`after-dark-252-pending.png`、`after-dark-252-empty-confirm.png`、`after-dark-252-detail.png`
- `after-dark-252.png` 使用 `only=A,B`（对应截图两卡）；`after-dark-252-all.png` 为全部 5 卡。所有截图 1440×960，卡宽为各文件名标注值。

## 8. 文件

| 文件 | 说明 |
|---|---|
| `index.html` | `file://` 入口，无依赖 |
| `styles.css` | 统一后 `.rv-*` + 现状复刻 `.bf-*` + 顶栏/侧栏/详情/响应式 |
| `app.js` | 状态、渲染、轮次/定位/composer/详情/toast 交互；不读生产、不发网络 |
| `data.js` | `gen_data.py` 从只读 commander.sqlite3 + session 日志生成：当前 3 张真实 review（含 10 轮历史、对话回报原文） |
| `data-extra.js` | D 历史真实快照 + E 长词压力样例（明确标注） |
| `gen_data.py` | 只读数据生成脚本（仅本原型用） |
| `verify.mjs` | 83 条断言 + 27 张截图；无头 Chrome + CDP |
| `verification.json` | 本次验证全量结果与实测值 |
| `shots/` | 27 张截图（见索引） |

**本轮未做**：没有改 `packages/dsh-commander/**`、没有发版/安装/commit/push 生产、没有触碰 `~/.dsh`；`data.js` 仅只读查询快照。等用户确认这套统一后设计，再按 v0.5.12（或用户指定版本）实施、更新 harness/真实截图/发布。
