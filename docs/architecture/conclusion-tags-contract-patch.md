# 待验收卡「结论标签」契约补丁（2026-12-25 · task_my1lwn15249860）

> 状态：已实现（v0.5.0）。仅加法字段：不改状态机、不改验收/审批、不改写入口。
> 设计依据：`prototype/task-card-conclusion/README.md`（用户拍板：C 方案「角标 + 底部关键词」，tone 由指挥官落库）。

## 1. `commander_task_report` 入参（可选）

- 新增可选 `conclusionTags: Array<{ text: string; tone?: 'positive'|'neutral'|'warn'|'risk' }>`。
  - 最多 5 条（`CONCLUSION_TAGS_MAX=5`）、每条 text 最多 16 字（`CONCLUSION_TAG_TEXT_MAX=16`）。
  - **归一化**（Host execute）：trim、折叠空白为单空格、空串跳过、去重（按截断后文本）、每条按码点截到 16 字、取前 5 条、非法/缺省 tone → `neutral`。
  - **超限只截断、永不因为标签拒绝整份报告**（`summary` 仍必填、验收/状态规则不变）。
  - 同轮再次 report 替换整个 `reportSummary`（不带 `conclusionTags` = 清掉旧标签）；下一轮 `commander_task_dispatch` 把整个 `reportSummary` 归档到 `acceptanceHistory[].reportSummary` 并清空当前（既有生命周期，无需额外代码）。
- 运行时参数 schema 与 `acceptance` 同口径：`type:'array'`，`items:{ type:'object', additionalProperties:true }`（逐项字段在 execute 里校验/归一化，避免坏标签阻断报告）。
- 工具描述补充：标签是「从本次报告窗口提炼的短结论关键词」，不新增事实、不复述验收计数；不复述 verdict。
- 不做 `conclusionHeadline`（C 方案不需要；v1 不做）——如未来新增为独立可选字段，须另补契约。

## 2. 存储（`ReportSummary` 内，无 DDL / 无迁移）

```ts
export type ConclusionTone = 'positive' | 'neutral' | 'warn' | 'risk'
export interface ConclusionTag { text: string; tone: ConclusionTone }
export interface ReportSummary {
  text: string; at: number; round?: number
  conclusionTags?: ConclusionTag[]   // 2026-12-25 新增，可选；旧记录缺省
}
```
- 挂在 `reportSummary` 内：Shared history (`AcceptanceRound.reportSummary`) 自动携带；旧记录天然通过，`isReportSummary` 允许缺省，存在时必须 0–5 条、text 1–16、tone 四选一。
- `TaskRecord` 不新增顶层字段；SQLite `extra_json` 承载（`store/sqlite/mappers.ts`），**无 schema DDL 变更、无数据迁移/回填**。

## 3. 快照 / SSE / 详情投影（加法、均可选）

- `TaskView`（`GET /commander/state` 与 SSE `task.updated` 共用 `buildTaskView`）新增：
  - `conclusionTags?: ConclusionTag[]`（来自 `task.reportSummary.conclusionTags`，仅非空时带）
  - `reportOutcome?: 'delivered'|'partial'|'blocked'|'no_progress'`（此前仅 Host 内部使用；本期对客户端暴露）
- 不新增 SSE 事件；`task.updated` 仍复用整行 `task`；清空/换轮自动消失（客户端整行覆盖）。
- 详情 `GET /commander/tasks/:id`：`reportSummary` 整对象（已含 conclusionTags）、`acceptanceHistory[].reportSummary` 自动带；无需额外拼装。
- `commander_task_get`：`summaryView` 透传 `conclusionTags`；输出 schema 的当前 `reportSummary` 与 `acceptanceHistory[].reportSummary` 各加可选 `conclusionTags: Array<{text, tone}>`（保持 `additionalProperties:false` 一致）。

## 4. Client 展示（C 方案，仅 review 卡）

- **仅** `column.id === 'review'` 的详细卡片：
  - 标题右上角 **角标** `.dshc-concl-verdict[data-tone=...]`：由快照计数/`reportPending`/`reportOutcome` 派生的 verdict（服务端不产 verdict）：
    `reportPending` → pending「待整理」；`acceptanceCount===0` → neutral「无验收项」；`evidenceInsufficientCount>0` → risk「缺 N 项」；
    `reportOutcome==='partial'` → warn「部分交付」；其余 → positive「{n}/{n}」。`accent` 口径：证据齐只表示有据，不等于已验收（tooltip 写明）。
  - **底部关键词** `.dshc-concl-kw`：`conclusionTags.slice(0,5)` 全部直列（无 +N、无收起、无浮层），flex-wrap 自然换行；
    长词 `white-space: normal; overflow-wrap:anywhere; max-width:100%`（不省略号、不丢字）；
    中性浅底 + 发丝内描边 + 左侧 5px 色调圆点 + 中性文字；risk/warn 文字轻染 34%/24%；
    **位置**：身份区之后 → 关键词块 → `.dshc-board-card-foot` 的 `border-top` 发丝分割线 → 时间脚标（关键词在分割线上方；关键词块自身不画 border-top）。
  - 旧记录没有 `conclusionTags` → 不渲染关键词块（**不显示「暂无结论标签」占位**）；角标仍按计数显示。
  - 交互：hover/focus 关键词或角标 → 共享 tooltip（BoardPage 根部 fixed，`role=tooltip`）；点关键词 → `openDrawer(taskId, tag)` 并在 TaskModal「结论关键词」区高亮 + `scrollIntoView`；点角标/整卡 → 详情；Esc 关；键盘可聚焦（原生 button）；≤700px 视口或 `any-pointer:coarse` 时关键词点击高度 ≥24px。
- 紧凑密度不渲染结论区（与现有 compact 卡只显示标题+工作区一致）。
- `TaskModal`：左侧 meta 列新增「结论关键词」区（当前轮 `detail.reportSummary.conclusionTags`）；timeline 的 report 详情轮次也在 reportSummary 后渲染该轮关键词（`buildTaskRounds` 从 `detail.reportSummary` / `acceptanceHistory[].reportSummary` 取）。
- `locales.ts` zh/en 同步新增 `board.conclusion.*`（verdict/tip/色调/tagAria/tagTip/groupAria/详情标题与计数）。

## 5. 兼容性

- 旧 Host + 新 Client：快照无 `conclusionTags`/`reportOutcome` → 仅显示角标（计数）；无关键词；不报错（字段可选 + `conclusionTagsOf` 空数组防御）。
- 新 Host + 旧 Client：多字段被忽略；`reportSummary` 多可选子字段；旧 UI 不变。
- 旧记录：不回填；不显示关键词；角标按旧计数照常。回滚旧版本包安全（字段在 `extra_json`，旧 `isTaskRecord` 不拒绝未知键）。

## 6. 测试

- `tests/unit/conclusion-tags.test.ts`：schema/旧 shape/5 条上限/16 字上限/非法 tone；`buildTaskView` 投影；client `conclusionVerdictOf` 优先级与 `conclusionTagsOf` slice/tone 兜底。
- `tests/unit/report-tool.test.ts`：归一化/去重/截断/取前 5/非法 tone→neutral；同轮重报清空旧标签；坏标签不拒绝报告。
- `tests/unit/tool-output-schema.test.ts`：带 `conclusionTags` 的 `commander_task_get` 输出合真实 schema（当前 + 历史 reportSummary）。
- `tests/integration/shared-session.test.ts`：report 后 SSE `task.updated`、GET 快照、详情都带 `conclusionTags` + `reportOutcome`；未 report 的旧任务不带字段。
- `tests/integration/m5-continue.test.ts`：下一轮 dispatch 归档 `acceptanceHistory[].reportSummary.conclusionTags` 并清当前。
- `tests/client/board.test.ts`：`buildTaskRounds` 当前/历史轮次 `conclusionTags`。
- `tests/client/harness/board-conclusion-tags.mjs`：真实 bundle + jsdom：角标/关键词全直列/6→5/长词/旧记录/非 review 不渲染/无 +N；关键词在身份后、footer 分割线前（DOM 顺序 + footer border）；hover/focus tooltip；点词/角标高亮详情；无标签详情不占位。


## 7. 第 4 轮补丁（v0.5.1 · 2026-12-25）——待报卡角标去重

- 用户批注：「待整理和待报重复了，保留「待报」即可」。
- 客户端展示规则：`reportPending`（待报）的 review 卡 **不再渲染结论角标**；仅保留既有 `.dshc-board-badge[data-tone='report']`「待报」徽标。
  `conclusionVerdictOf()` 对 `reportPending` 返回 `undefined`（其余分支：无验收项 / 缺 N 项 / 部分交付 / 证据 N/N 不变）。
- Host 契约、快照/SSE 字段、`conclusionTags` 存储与关键词逻辑均不变；不改状态机/审批。


## 8. 第 5 轮补丁（v0.5.2 · 2026-12-25）——去除关键词悬停提示

- 用户批注：「这个悬停提示没有意义，去除」。
- 客户端展示规则：结论关键词 chip **不再有 hover/focus tooltip**（原 `{关键词} · {tone 含义}（点击查看完整结论）` 提示框移除）；`board.conclusion.tagTip` 与 `toneDesc.*` 文案（zh/en）一并删除。关键词仍为原生 `<button type="button">`，保留 `aria-label`（`结论关键词：{text}（{tone}）`，不含含义/点击提示）、`aria-label` 组名、点击 → 详情并定位高亮、`focus-visible` outline、Enter/Space 原生触发。
- **角标 verdict 的 tooltip 保留**（hover/focus 角标仍显示验收结论 + 证据口径）；`board.conclusion.verdictTip` / `tip.*` 不变。
- Host 契约、快照/SSE 字段、`conclusionTags` 存储、关键词样式/位置/上限均不变；不改状态机/审批。


## 9. 第 6 轮补丁（v0.5.3 · 2026-12-25）——去除角标 verdict 悬停提示

- 用户批注：「这个悬停提示也不需要了」（角标 verdict 的 hover/focus tooltip）。
- 客户端展示规则：所有 verdict 角标（证据 n/n、缺 N 项、部分交付、无验收项）**不再有任何 hover/focus tooltip**。删除 `BoardPage` 的 `conclusionTip` state、`showConclusionTip` / `hideConclusionTip`、滚动/缩放收起 effect、verdict button 的 `onMouseEnter/onMouseLeave/onFocus/onBlur` 与 `.dshc-concl-tip` 节点；删除 `ConclusionVerdictView.tipKey`；删除 `locales.ts` 的 `board.conclusion.tip.*` 与 `board.conclusion.verdictTip`（zh/en）；删除 `styles.ts` 的 `.dshc-concl-tip`。关键词仍无 tooltip（第 5 轮）。
- 保留：角标视觉/语义/显示条件（含待报卡不显示角标）；仍为原生 `<button type="button">`，`aria-label` 精简为 `board.conclusion.verdictAria` = `验收结论：{label}`（不含旧解释文案）；点击角标/整卡开详情、Esc/遮罩关闭、键盘可达不变；关键词点击定位高亮、TaskModal 静态标签、旧记录无关键词、待报卡只留「待报」徽标均不变。
- Host 契约、快照/SSE 字段、`conclusionTags` 存储、关键词样式/位置/上限均不变；不改状态机/审批。


## 10. 第 10 轮补丁（v0.5.9 · 2026-12-25）——关键词圆点 → tone ICON

- 用户批注：「这里每个标签前面的 「点」换成符合当前 tone 的以个 ICON 图标吧」（待验收卡结论关键词 chip）。
- 客户端展示规则：.dshc-concl-kw-chip 前的 .dshc-concl-kw-dot（5px 圆点）全部替换为 .dshc-concl-kw-icon（内联 SVG、10px、viewBox 0 0 12 12、fill none、stroke currentColor、stroke-width 1.4、圆角描边）：
  - positive → check（✓ 勾选，达成/有依据的肯定结论）；
  - neutral → info（ⓘ 信息，事实/范围/限定）；
  - warn → alert（⚠ 警示三角 + !，待确认/有前提）；
  - risk → cross（⊗ 圆 + ×，风险/否定结论）。
- 图标颜色：图标自身 stroke=currentColor，.dshc-concl-kw-chip[data-tone] 原有的 --dshc-concl-tone token 通过 .dshc-concl-kw-icon { color: var(--dshc-concl-tone) } 着色；各 tone 色（绿/灰/琥珀/红）与角标共用同一 token定义，不新增颜色。
- 布局/换行保持：默认 10px（margin 2.5px 2px 0 -2px）；≤208px 9px（margin 2.5px 1px 0 -1.5px）；≤185px 8.5px（同左 -2px）。负左 margin 抵消图标比 5px 圆点大的宽度 → 外部占位仍等旧「5px+margin-right 5px」/窄卡旧占位，文字起点、chip 高度/换行、≤5 全直列、关键词区在身份区之后 footer 的 border-top 之前、分割线位置都不变。@media(max-width:700px)/any-pointer:coarse 仍 align-items:center、margin-top:0、24px 点击高度。
- 共用组件：新增 src/client/ConclusionToneIcon.tsx（接收 ConclusionTone，输出 svg；data-tone/data-icon=check|info|alert|cross）。BoardPage.tsx 的 review 卡关键词 chip 与 TaskModal.tsx 的 ConclusionChips（当前轮 + timeline 轮次 reportSummary）都使用同一组件；无其它关键词显示点。
- 可访问性：图标 aria-hidden="true" focusable="false"（装饰性，不重复朗读）；关键词 chip 仍为原生 button（看板）/静态 span（详情），aria-label 仍为 board.conclusion.tagAria = 结论关键词：{text}（{tone}），组 aria-label、click->详情定位高亮、focus-visible outline、无 tooltip（第 5/6 轮）均不变。
- 旧记录：conclusionTags 缺失/为空仍不渲染关键词块、不占位，不出现 icon；非 review 卡（running/done）仍不显示。
- Host 契约不变：conclusionTags 的结构/上限/存储/JSON 字段/SSE 快照均不改；无迁移，无新文案 key（无 locale 变更）；不改状态机/审批/角标 verdict。
- 测试：tests/client/conclusion-tone-icon.test.ts（3 条：四 tone 映射/共用组件/样式无圆点）；tests/client/harness/board-conclusion-tags.mjs 新增四种 tone 对应 svg/data-icon/形状、aria-hidden/aria-label、全部 chips 无 .dshc-concl-kw-dot 残留、旧记录无 icon、TaskModal 同款 icon、旧 dot CSS 删除、换行/窄卡样式存在等断言；原型 task-card-conclusion verify 65/65（旧 63 + 2），task-card-round-time 144/144，review 四档高度/行数保持旧值。


## 11. 第 11 轮补丁（v0.5.10 · 2026-12-25）——icon 间距加大 + positive 文字绿色

- 用户批注（第 2 轮微调）：「icon 和文本中间可以空多一点，打勾绿色的标签字也要标称对应的颜色」。
- **icon↔text 间距 +2px**（v0.5.9 实测 2px → 4px，默认宽；窄卡同 +2）：不新增横向占位，用 **padding 与 icon 负 margin 再平衡**：
  - 默认（>208px）：`.dshc-concl-kw-chip padding: 2px 5px 2px 8px`（旧 2px 7px 2px 6px）；`.dshc-concl-kw-icon margin: 2.5px 4px 0 -4px`（旧 2.5px 2px 0 -2px）。
  - ≤208px：chip `padding: 2px 4px 2px 7px`（旧 2px 6px 2px 5px）；icon `width:9px; height:9px; margin:2.5px 3px 0 -3.5px`（旧 margin 2.5px 1px 0 -1.5px）。
  - ≤185px：chip `padding: 2px 3px 2px 6px`（旧 2px 5px 2px 4px）；icon `width:8.5px; height:8.5px; margin:2.5px 3px 0 -4px`（旧 margin 2.5px 1px 0 -2px）。
  - 效果：icon 位置不变、文本起点右移 2px、`margin-right` 即 icon→text 间距（2→4px；窄卡 1→3px）；每一档 chip 的总水平占位（padding-left + 负左 margin + icon width + margin-right + padding-right）与旧版**完全相同**（默认 8−4+10+4+5 = 6−2+10+2+7 = 23），文本可用宽度也相同 → chip 高度、换行行数、≤5 直列、发丝分割线位置不变。四档原型实测高度/行数与 v0.5.9 逐项相同（见 `verification.json`）。
  - 保持既有 ≤700px/粗指针 `align-items:center; margin-top:0; min-height:24px`。
- **positive 标签文字染对应绿色**（`.dshc-concl-kw-chip[data-tone='positive'] .dshc-concl-kw-text`）：
  `color: color-mix(in srgb, var(--dshc-concl-tone) 34%, var(--dsw-alias-label-primary))`。
  - 与 risk 的 34% 同一轻染机制/强度（warn 仍 24%），颜色 token 仍由 `[data-tone]` 提供（`--dshc-concl-tone`），暗/亮主题都取各自 success primary；check ICON 颜色不变（同一个 `--dshc-concl-tone`）。
  - neutral 文字仍继承 `.dshc-concl-kw-chip` 的 `color: var(--dsw-alias-label-secondary)`（无 neutral 文字覆写规则）；warn/risk 规则原样未改。
- 不改：icon 的形状/大小/aria-hidden、chip 的 aria-label/按钮语义/点击高亮/tooltip 规则/位置/≤5 全直列/发丝分隔线；无 locale/icon 组件结构变更；Host/字段/DDL/状态机/审批不变。
- 验证：单测 `tests/client/conclusion-tone-icon.test.ts` 4 条（+1：间距/positive/neutral/warn/risk 样式锁定）；harness `board-conclusion-tags`（CSS）+ 原型 `task-card-conclusion` **70/70**（真实 Chrome 实测 `iconGap=4px`（旧 2），dark/light positive 文字为绿色调、neutral/warn/risk 颜色不变；四档高度/行数保持旧值）；`task-card-round-time` 144/144 不动。


## 12. 第 12 轮补丁（v0.5.11 · 2026-12-25）——结论关键词区外围框

- 用户批注：「先记录一个任务板的优化 1. 关键词这部分也根旁边那种一张外围有个框包起来的效果，这样任务卡的结构就比较统一了」；后确认「task_my2uho8p926605 这个任务可以开始了」。
- 看板待验收 card 的关键词块 `div.dshc-concl-kw` 新增修饰类 `.dshc-concl-kw--board`（BoardPage.tsx 的唯一渲染点 `className="dshc-concl-kw dshc-concl-kw--board"`，仍是同一个 `role="group"` 容器，**不新增内层**）。该修饰类单独加外框，样式向 `.dshc-activity` 工具框看齐：
  - `padding: 4px 7px; border-radius: 7px; border: 1px solid color-mix(in srgb, var(--dsw-alias-label-primary) 10%, var(--dsw-alias-border-l1));`
  - `background: color-mix(in srgb, var(--dsw-alias-label-primary) 3%, var(--dsw-alias-bg-layer-1));`
  - 无额外 margin（沿用 card flex column 的 5px gap）；不改下方 `.dshc-board-card-foot { border-top }` 发丝分割线；外框仍是 foot 的前一个兄弟、块在身份区之后。
- 作用域：仅看板的 review 关键词组（`dshc-concl-kw--board`）。`TaskModal` 的 `ConclusionChips` / timeline 使用 `dshc-concl-kw dshc-concl-kw--detail`（无 `--board`）→ 详情不加框；基础 `.dshc-concl-kw` 仍只有 `display:flex;flex-wrap:wrap;gap...`（无 border/background）。旧记录/待报/无关键词：BoardPage `conclusionTags.length === 0 ? null : ...` 仍完全不渲染（无空框/无占位）；原型空状态 `.rc-kw--empty` 不套 `rc-kw--board`。
- 不变：关键词 ≤5 全部直列、flex-wrap 自然换行、长词 chip 内 `overflow-wrap:anywhere`；tone ICON（check/info/alert/cross）、positive/risk 34% & warn 24% 文字轻染、neutral 中性、icon→text gap 4px（窄卡 3px）、chip padding/负 margin、aria-label/role=group、点击定位高亮、无 tooltip、发丝分割线位置与 footer 字段顺序。没有新增 locale key / JSX 逻辑 / Host 字段 / DDL；不改状态机/审批。
- 布局副作用（可接受、已验证）：外框 padding+border 占宽 16px，部分卡自然多一行：252 保持、220 保持（7 张卡高度见原型 verification）、196 的 5 词由 3→4 行（该组 5 词卡 201→233px）、164 若干卡多 1 行（5 词 245→255px，长词卡 301→311px）；252 4 词 187.3→197.3px（+10），252 5 词 210.3→220.3px；全部 4 档 28 chips 仍在界内、无裁切、无横向滚动，长词仍折行。README 的实测高度表已同步。
- 验证：`tests/client/conclusion-tone-icon.test.ts` 新增第 5 条（board modifier/padding/radius/border/background/基础无边框/详情不加框/空值不渲染）；harness `board-conclusion-tags` **77/77**（新增：5 个非空关键词容器有 `--board` 且是原 role=group；外框 CSS token；基础 kw 无 border/背景；外框紧邻 footer 前、能力仍在 footer、非框内；旧记录/待报/非 review 无空框；TaskModal 无 `--board`）；原型 `task-card-conclusion` **73/73**（真实 Chrome：四边 1px/radius 7px/padding 4px 7px/浅底/margin-top 0/7 张有词卡都有框/旧记录与待报无框/box 紧邻 footer 前）；22+3 张截图重拍。全量测试 1271→1272（+1），全量 harness PASS。
