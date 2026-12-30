# 任务卡密度切换按钮移至元信息行末 chip 之后（v0.5.53 · 2026-12-30）

- 用户批注：任务卡「详细 / 紧凑」切换按钮放到元信息行（指标胶囊行）最后一个 chip 后面，紧接其后、同排对齐，UI 样式保持一致。
- 基线：`aa98826`（v0.5.52 发布 + desktop 安装核对之后）。before 构建 = 本任务改源码前工作树的 `lib/client.js`（SHA `ea83ce5e1d04aff47dc7c27cbf7d4dbffebe0ed808ecbef27950eadd6f5d8c29`，已含 v0.5.52 标题自然换行），保存于 `/tmp/dshc-toggle-before/client.js`。
- 范围：仅 Client UI（`BoardPage.tsx` / `styles.ts`）与测试、harness、文档；**未改** Host、状态机、数据契约、其它头部操作（未读 / 待报 / 待确认 / 排队中 / 恢复中徽标）、chip 内容/顺序、顶行布局、页脚操作条。
- 并行任务：开始时有 v0.5.52「标题自然换行」并发未提交改动。等其提交并发布（`feda1d7` / `aa98826`）后才改源码，未覆盖其内容。本任务释放标题行 30px 密度按钮槽位后，其 `board-title-wrap.mjs` 一条精确换行文本断言随之更新（见 §2.3）。

## 0. 结论

1. 按钮从 `.dshc-board-card-head` 的绝对定位（`top:-3px; right:0`）移到 `.dshc-card-metrics` 内，作为**最后一个 flex 子项**，DOM 上紧跟在最后一个 `.dshc-card-metric` chip 之后；详细 / 紧凑共用同一节点。
2. 视觉样式保持原样：**26×26、圆角 6、1px 透明边框、透明底、14px 双箭头**、`aria-label`/`title`「折叠为紧凑卡 / 展开为详细卡」、`aria-expanded`、`data-target-density`、hover 底色、focus-visible 2px 环、常态 `opacity:0 / pointer-events:none`、卡片 hover/focus-within 显示、`@media (hover:none)` 常显。
3. 布局：同排时距末 chip **3px**、垂直居中；放不下时随 chip 行 `flex-wrap` 落到下一行左缘（仍在末 chip 之后）。26px 按钮用 **`margin:-3px 0`**，正常行高仍 20px；≤208 容器 chip 19px → 按钮所在行 20px（+1px，不重叠）。无溢出、无重叠、无裁剪。
4. 截图同款 review 卡（`42% / 11 / P2 / 10/10`）1440 实测：before 按钮在标题行右上角（right 13.01 / top 38，absolute）；after 在 `10/10` 右侧 3px 同排居中（toggle 左缘 1051.02 vs `10/10` 右缘 1048.02）。
5. 验证：typecheck PASS；全量单测 / 集成 / client **1466/1466 PASS**；build + verify-bundle PASS；全量 client harness **47 脚本 PASS**（exit 0）；新增 harness **32/32**、更新后的 `board-density-unified.mjs` **30/30**、`board-title-wrap.mjs` **18/18**、`board-duration-width.mjs` **408/408**。
6. 版本 **0.5.53**；发布、desktop 安装与生效方式见 `docs/validation/release-v0.5.53-2026-12-30/REPORT.md`。

## 1. 现状（before，v0.5.52）

- **按钮**：`BoardPage.tsx` 的 `BoardCardDensityToggle` 在 `.dshc-board-card-head` 内、标题按钮之后；`styles.ts:1421-1429` `.dshc-board-card-density-toggle { position:absolute; top:-3px; right:0; z-index:3; width:26px; height:26px; border-radius:6px; ... }`；`styles.ts:919` `.dshc-board-card-head { position:relative; ...; padding-right:30px; }` 为按钮预留 30px 槽位。
- **元信息行**：`BoardCardMetrics` 渲染 `<div className="dshc-card-metrics" role="group" aria-label="任务指标">{metrics}</div>`；`.dshc-card-metrics { display:flex; flex-wrap:wrap; align-items:center; gap:3px; min-width:0; padding:0 0 1px; font-size:10.5px; line-height:16px; ... }`；chip `.dshc-card-metric { height:20px; padding:0 3px; border-radius:6px; border:1px solid color-mix(...); background:color-mix(...); white-space:nowrap; }`；`@container card (max-width:208px)` 下 chip 19px / 圆角 5px。
- **指标顺序**：duration（仅 running 且本轮 runtime）→ steps → tokens → context → agents → capability → priority → verdict（仅 review）。priority 无条件 push，因此每张卡**至少 1 枚 chip**。
- **夹具实测 chip 数**（detailed = compact，逐卡相同）：proposed 1（P2）；queued 3（12%、能力 0、P3）；running 7（时长、步数、tokens、上下文、智能体、能力、P1）；blocked 2（3%、P3）；review 截图卡 4（42%、11、P2、10/10）；review-cap 4（26%、能力 2、P0、2/2）；done 2（26%、P3）。
- **换行**：1440（卡 252 / 内容 226）running 7 枚折 2 行；1024（卡 169 / 内容 143）review 4 枚折 2 行、部分卡按钮单独折到下一行；强制 164 / 208 同理。两种密度的指标行内容完全相同。
- **附带影响**：`.dshc-board-card-head` 的 30px 右槽位也作用于外来会话卡；释放后标题可用宽 +30px。

## 2. 改动

### 2.1 生产代码

| 文件:行 | 改动 |
|---|---|
| `packages/dsh-commander/src/client/BoardPage.tsx:444-448` | `BoardCardDensityToggle` 注释：改为指标行最后 flex 子项（无逻辑变化） |
| `packages/dsh-commander/src/client/BoardPage.tsx:577-591` | `BoardCardMetrics` 新增可选 prop `densityToggle?: ReactNode` |
| `packages/dsh-commander/src/client/BoardPage.tsx:759-764` | `.dshc-card-metrics` 内 `{metrics}` 之后渲染 `{densityToggle}`（同一 flex-wrap 容器） |
| `packages/dsh-commander/src/client/BoardPage.tsx:2403-2436` | 标题行只留标题按钮；`<BoardCardDensityToggle …/>` 作为 `densityToggle` 传给 `<BoardCardMetrics>`（两种密度共用，位于 `{compact ? null : (` 之前） |
| `packages/dsh-commander/src/client/styles.ts:917-919` | `.dshc-board-card-head` 删除 `position:relative; padding-right:30px;`（不再为按钮预留槽位） |
| `packages/dsh-commander/src/client/styles.ts:1418-1438` | `.dshc-board-card-density-toggle` 删除 `position:absolute; top:-3px; right:0; z-index:3;`；新增 `margin:-3px 0;` 保持行高；其余 26×26 / radius 6 / 透明边框 / 透明底 / hover / focus / 显隐 / hover:none 原样 |
| `packages/dsh-commander/src/client/styles.ts:3895-3897` | 标题自然换行注释去掉「已扣除右侧 30px 密度按钮槽」（v0.5.52 的 text-wrap 行为不变） |

### 2.2 测试 / harness

- `tests/client/board-styles.test.ts:107`：按钮断言改为「指标行末最后 flex 子项」：非 absolute、26×26、`margin:-3px 0`、radius 6；head 不再 `position:relative` / `padding-right:30px`；metrics 为 flex-wrap / align-items center；hover/focus/hover:none 原断言保留。
- `tests/client/card-layout.test.ts:182,356`：head 只含标题、不含按钮；唯一 `BoardCardDensityToggle` 作为 `densityToggle` 传入 `BoardCardMetrics`；`BoardCardMetrics` 在 `{metrics}` 之后渲染 `{densityToggle}`；aria / stopPropagation 断言保留。
- `tests/client/board-workspace-tone.test.ts:138-143`：head 不再相对定位、无 30px 右槽。
- `tests/client/harness/board-density.mjs`：选择器 / 断言改 `.dshc-card-metrics`；新增「是 metrics 最后一个子元素、前一兄弟是最后一个 chip」断言；**45/45 PASS**。
- `tests/client/harness/board-density-unified.mjs`：锚点断言改为「在 metrics 内、紧跟末 chip、同排 3px 居中或换行左缘、26×26、detailed⇄compact 逐卡 bbox 相等、行高不撑高」；高度范围更新为 1024 `196–374 / 119–167`（≤208 的 1px 行高）；**30/30 PASS**。
- `tests/client/harness/board-duration-width.mjs`：`rowCount` 改为按「中心线」统计并计入密度按钮所在行（按钮换行会多一行 → 高度 199→221 属必要换行）；**408/408 PASS**。
- `tests/client/harness/interact.mjs` / `board-unified-card.mjs`：选择器 `.dshc-board-card-head` → `.dshc-card-metrics`（**275/275**、**36/36 PASS**）。
- **新增** `tests/client/harness/board-density-toggle-chip.mjs`（**32 checks**）：7 卡夹具含截图同款 review 卡；jsdom 结构与点击切换 + Chrome 真实几何 / hover / 宽度带 / before 模式；已登记 `run-harness.mjs` 与 README。
- `tests/client/harness/board-title-wrap.mjs:398-401`：v0.5.52 并发任务的一条精确换行文本断言随标题可用宽 +30px 更新：旧「调研 dsh-commander 跨实 / 例的 Agent 协议与架构」→ 新「调研 dsh-commander 跨实例的 / Agent 协议与架构」；其余断言（no balance、首行 ≥85%、无重叠/溢出等）未改，**18/18 PASS**。
- `tests/client/harness/README.md`：登记新 harness；更新 `board-density-unified` 的按钮锚点 / 高度描述。

### 2.3 与并发 v0.5.52 的关系

- 并发任务先提交 `feda1d7`（标题自然换行，v0.5.52）并发布 / 安装；本任务改动基于 `aa98826`。
- 本任务移走标题行按钮后，标题行不再需要预留 30px 槽位；标题可用宽从 196px → 226px（1440），自然换行点随之后移。因此更新了 `board-title-wrap.mjs` 中唯一一条精确文本断言（`board-title-wrap.mjs:398-401`），其「首行 ≥85% 可用宽、比第二行长、两行 clamp、无重叠/溢出」等核心断言全部保持并通过。
- `styles.ts:3895` 的标题自然换行注释同步去掉「已扣除右侧 30px 密度按钮槽」字样；未改 text-wrap 规则。

## 3. 验证

| 项 | 结果 | 证据 |
|---|---|---|
| `pnpm --filter dsh-commander typecheck` | PASS | `evidence/typecheck.log` |
| 全量单测 / 集成 / client | **1466/1466 PASS** | `evidence/test.log` |
| `pnpm --filter dsh-commander build`（host + client + window） | PASS | `evidence/build.log` |
| `node tools/dev/verify-bundle.mjs packages/dsh-commander/lib/client.js dsh-commander` | ok=true（size 1,349,897） | `evidence/verify-bundle.json` |
| 全量 client harness（`run-harness.mjs`） | **PASS，47 脚本，exit 0** | `evidence/harness.log` |
| 新增 `board-density-toggle-chip.mjs` | **32/32**（jsdom 11 + Chrome 21） | `evidence/toggle-result-after.json` |
| `board-density-unified.mjs` | **30/30** | `evidence/density-unified-result.json` |
| `board-title-wrap.mjs` | **18/18**（更新精确换行断言后） | `evidence/title-wrap-result-after.json` |
| `board-duration-width.mjs` | **408/408** | `evidence/harness.log` |
| `board-density.mjs` / `board-unified-card.mjs` / `interact.mjs` | **45/45 / 36/36 / 275/275** | `evidence/harness.log` |

构建产物 SHA256（`evidence/built-sha256.txt`）：

| 产物 | SHA256 | 相对 v0.5.52 |
|---|---|---|
| `lib/client.js` | `716bd4d47a5e79fd781bbe79efdacec6e6ae6e1f780cc805b11dedf7072ecf42` | 变化（styles.ts / BoardPage.tsx） |
| `lib/window.js` | `5b67f735ae390422c7deb07ee33204e4b7bfa7fde6c6bbfbecfea26722d465ed` | 变化（window.tsx 也 import STYLES） |
| `lib/host/index.js` | `e26494b31da422bdaa5bb2a335253d8c1cc9e2e16cf19ea71291fa3d56af9288` | 未改 |
| `native/dist/darwin-arm64/dsh-commander-shell` | `ad975b38d4ba39f156f47b21fd44b4b49bac4f5ee725651fecb02b0653fb7e05` | 未改 |

## 4. before / after 证据

### 4.1 截图同款 review 卡（`设计任务卡评论区的历史评论展示界面`，chips `42% 11 P2 10/10`）

夹具：`board-density-toggle-chip.mjs` 的 `t-shot-review`（review / dsh-commander / 未读 / 42% / 11 / P2 / 10/10），真实 `lib/client.js` + 无头 Chrome 1440×900，DPR 2 特写。

| 指标 | before（v0.5.52 构建） | after（v0.5.53 构建） |
|---|---|---|
| 按钮位置 | `.dshc-board-card-head` 内绝对定位，相对卡片外框 right 13.01 / top 38 | `.dshc-card-metrics` 内最后一个子项，紧跟 `10/10`（右缘 1048.02）之后；左缘 1051.02 → **间距 3px 同排**，中心 y 均为 199 |
| 相对末 chip | 不在指标行 | `sameRow=true`，`gapAfterLast=3`，`toggle.cy == lastChip.cy == 199` |
| 尺寸 / 样式 | 26×26 / radius 6 / 14px 图标 / 透明边框底 | **完全相同**：26×26 / radius 6 / 14px 双箭头 / 1px 透明边框 / `rgba(0,0,0,0)` 底 |
| 显隐 | 常态 opacity 0 / pointer-events none；hover/focus 显示；hover:none 常显 | 同左（CDP 鼠标移入卡片 → opacity 1，bbox 不变；移出 → opacity 0） |
| 文案 / aria | 「折叠为紧凑卡」/「展开为详细卡」；aria-expanded / data-target-density | 同左 |
| 卡片高度 | 198（detailed）/ 121（compact） | 198 / 121（不变） |
| 标题换行 | 「设计任务卡评论区的历史评论 / 展示界面」 | 「设计任务卡评论区的历史评论展示 / 界面」（标题行 +30px 可用宽，仍 2 行） |

- 截图：`evidence/shots/before-card-shot-review-detailed-1440-dark-hover.png` → `evidence/shots/after-card-shot-review-detailed-1440-dark-hover.png`；compact 对照 `before-card-shot-review-compact-1440-dark-hover.png` → `after-card-shot-review-compact-1440-dark-hover.png`；rest 态（不 hover，按钮隐藏、槽位保留）`after-card-shot-review-detailed-1440-dark-rest.png`。
- 整板：`evidence/shots/before-detailed-1440-dark.png` → `after-detailed-1440-dark.png`；compact 对应文件；light、1024、强制 164 / 252 特写均在 `evidence/shots/`。
- 窄卡（164）：chips 折行后按钮在最后一行 `10/10` 之后 3px（`after-card-shot-review-detailed-164-dark-hover.png`），无重叠/溢出。

### 4.2 新 harness 断言摘要（`board-density-toggle-chip.mjs`，32/32）

- jsdom（11）：每张卡唯一按钮在 `.dshc-card-metrics` 内、是最后一个子元素、前一兄弟是最后一个 chip；标题行无按钮；截图卡四枚 chip 顺序 `42% / 11 / P2 / 10/10`；点击详细→紧凑（同一 DOM 节点、焦点保留、不打开明细、`aria-expanded`/label/target 翻转、仍为 metrics 最后一项）；再点回详细；紧凑保留指标行 + 按钮并收起正文。
- Chrome（21）：1440 / 1024 / 明暗 / 强制 164·208·252：按钮 26×26、圆角 6、14px 双箭头（2 条 path、stroke 1.8）、透明边框底；同排 gap 3 + 垂直居中，或随 `flex-wrap` 落到下一行左缘；无 chip 重叠、无 toggle-chip 重叠、无横向溢出、无子元素越界；指标行高 = 按行数推导的 chips-only 行高（正常 20px 行；≤208 窄卡 +1px）；detailed⇄compact 逐卡 chip 数/换行模式/间距一致；hover 前 opacity 0 / pointer-events none，移入 opacity 1 且 bbox 不变，移出恢复。
- `board-density-unified.mjs`（30/30）补充：单卡 override 快照中按钮屏幕 bbox 不变（Δ=0）、卡片高度 301→144、下方卡片不动；flags 右缘仍 13px；1440 详细 198–325 / 紧凑 101–144；1024 详细 196–374 / 紧凑 119–167。
- 夹具 chip 数汇总（detailed = compact）：`{ t-proposed: 1, t-queued: 3, t-running-many: 7, t-blocked: 2, t-shot-review: 4, t-review-cap: 4, t-done: 2 }`。
- before 几何：`evidence/toggle-result-before.json`（`toggleInMetrics=false`，在 head 内，right 13.01 / top 38；`head.paddingRight=30px`）；after：`evidence/toggle-result-after.json`。

### 4.3 窄卡 / 换行 / 高度说明

- 1440 全部卡按钮与末 chip 同排（含 running 7 枚折 2 行时按钮跟在末行末 chip 之后 3px）。
- 1024 部分卡（如 review-cap）按钮单独落到下一行左缘（`wrapped=true`、`toggle.x == metrics.x`）；`board-density-unified` 与 `board-density-toggle-chip` 均断言该分支。
- 1024 及强制 164 / 208 时 chip 高 19px，按钮所在行 20px → 卡片高度 +1px（相对 v0.5.52 的 `195–373 / 118–166` 变为 `196–374 / 119–167`）；无重叠（行间 gap 3px，按钮 ±3px 溢出正好顶到行间空隙边界）。
- 由于标题行释放 30px 槽位，标题变宽：夹具中 `t-review-cap` 标题由 2 行变 1 行（卡高 198→178 / 121→101）；其余卡高度不变，截图卡仍 2 行 198/121。这是「按钮搬走后不再需要标题行留槽」的必然结果。

## 5. 未验证点 / 边界

- **未在 live DSH 重启后人工走查**：安装返回 `restart-required`，按规范未自动重启；视觉证据来自真实 `lib/client.js` 在无头 Chrome 的静态渲染（同款夹具），不是 desktop 应用内截图。等用户手动完全退出并重开 DSH 后可实机确认。
- 触屏 `hover:none` 常显、读屏软件、400% 缩放只通过 CSS / 静态断言，真机未验。
- 极端 4/5 个角标 + 超多 chip 的组合未全部枚举（沿用现有换行规则）；未测 RTL。
- 1024 以下窄卡卡片高度 +1px（≤208 容器 19px chip 行 vs 20px 按钮行）为已接受的设计取舍；若要求绝对 0px 变化需把按钮缩到 19px 或改行 gap（本轮不做，保持按钮 26×26 样式）。
- 未改 Host / native / 其它卡片功能与布局；`docs/design`、`docs/prototypes`、`prototype/*` 等其它未提交/并发内容未动。

## 6. 结论关键词

`紧跟末 chip` · `同排 3px 居中` · `flex-wrap 随行换行` · `26×26 样式不变` · `标题槽位释放`
