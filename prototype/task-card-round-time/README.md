# 任务卡脚注 · 最后一轮起止 + 时长 · 今日 · 字段顺序 · 原型

> 2026-12-25 · `task_my1lwn15249860` 第 7 轮原型 + 第 8 轮「今日」修订 + 第 9 轮「字段顺序统一」· 只读原型（不改验收/状态机）。
> 第 8 轮用户：「任务卡中出现的时间，如果是当天就显示「今日」，非当天才显示日期」→ 已按本原型落地 v0.5.5。
> 第 9 轮用户：「运行中 时间放前面，执行时长和步数放后面，其他状态的任务卡也统一这个先后顺序」→ 已落地 v0.5.6；`?view=order` 看各状态（截图 `shots/order-w252.png`）。
> 用户：「待验收卡片的这里的时间应该是显示最后一轮的开始和结束的时间，并展示出时长」。

![252px 卡宽 · 9 个时间场景（含今日/非今日）](shots/w252.png)

![164px 卡宽 · 换行策略](shots/w164.png)

![各状态脚注字段顺序（view=order · 252px）](shots/order-w252.png)

## 要解决的问题

以前 `BoardPage.tsx` 的卡片脚注是 `formatBoardTime(task.createdAt ?? task.lastActivityAt ?? task.updatedAt)`：
待验收卡显示的是**任务创建时间**（如第 3 轮仍显示首轮前一天的 `12/24 19:28`），既不是最后一轮的起止，也没有时长。

## 字段来源（Host 加法，无 DDL）

- `TaskView.roundStartedAt?: number`：当前轮（= 最后一轮）**开始**。Host `roundTimingOf(task)` 取当前轮 `timeline` 里
  `type='dispatch' | 'continue'` 的最新 `at`（「第 N 轮派发到…」写入的时刻）；旧记录无这类 event 时回退 `createdAt`。
- `TaskView.roundEndedAt?: number`：当前轮**结束** = 进入待验收的时刻。复用 `deriveStatusEnteredAt(task)`：
  新记录是状态迁移写入的 `statusEnteredAt`（回合结束自动进 review /  commander report 进 review 的时刻）；
  旧 review 记录回退 `reportPending.since` 或 `updatedAt`。
- 只对 `status === 'review'` 投影；其它状态不带这两个字段（不与 running 的 `runtime.startedAt` 混淆）。
- 纯派生、**无持久化字段/无 DDL/无迁移**；旧 Host 缺字段时 Client 回退旧版单时间。

实测 live `task_my1ha3c78d00cf`（截图里的卡，第 3 轮）：`roundStartedAt = 10:30:15`（10:30 `continue`），
`roundEndedAt = 10:36:20`（`statusEnteredAt`，回合结束自动进入待验收）→ v0.5.4 显示 `12/25 10:30 → 10:36 · 6m`；**第 8 轮起 12/25 当天 → `今日 10:30 → 10:36 · 6m`**。

## 短格式（`src/client/board.ts`：`formatRoundWindow` / `formatRoundDuration` / `formatBoardTime`）

**第 8 轮「今日」规则（本地时区，按本地日历日 00:00 边界）**
- 对每个要显示的端点单独判断是否与「今天」同一本地日：是 → `今日 HH:mm`，否 → `MM/DD HH:mm`。
- 同一本地日区间：只在开始侧写一次标签（`今日 10:20 → 10:44 · 24m`；非今日 `12/25 10:20 → 10:44 · 24m`）。
- **跨天区间：开始/结束端点各自判断**（不是按开始日一刀切）：
  - 昨天→今天：`12/24 23:50 → 今日 00:10 · 20m`
  - 今天→明天：`今日 23:50 → 12/26 00:10 · 20m`
  - 都非今天：`12/24 23:50 → 12/25 00:10 · 20m`（不变）
- 单时间（`formatBoardTime`，其它列脚注/归档共用）：今天 → `今日 10:15`；非今天 → 旧日期短格式（如 `12/24 19:28`，locale 输出保持原样）。
- 时长计算完全不变：`<1m`（<60s）/ `Nm` / 整小时 `1h` / `1h Nm`；跨天也按实际时间差。
- 缺失：结束缺失只显示开始（今天 `今日 10:30`；非今天 `12/25 10:30`）；旧记录无轮次字段回退 `formatBoardTime(createdAt ?? lastActivityAt ?? updatedAt)`（今天是 `今日 10:15`，非今天是日期单时间）。
- 文案本地化：`options.todayLabel` 由调用方传 `t('board.time.today')`（zh `今日` / en `Today`）；原型演示基准日固定为 2026-12-25 并传 `今日`（`?lang=en` 未做，生产走 t）。`options.now` 可注入（测试冻结今天）。

## 第 9 轮：各状态脚注字段顺序统一（v0.5.6）

- 关键词 chip：第 10 轮起圆点改为 tone 语义 ICON（positive check / warn alert；与 `task-card-conclusion` 同形）；文本/换行不变。 第 11 轮起 icon→text 间距 +2px（padding 再平衡保总宽）、positive 文字染对应绿色（34% 轻染）。
- 所有状态列共用同一 footer：**时间在最前 → 运行时长/步数（仅 running 且 runtime 匹配）→ 能力计数（最右）**。
  - 运行中：`今日 11:37 · 13:59 · 38 步`（`时长时间 → 时长 → 步数`）；原来是 `13:59 · 38 步 · 今日 11:37`。
  - 待验收：`今日 10:20 → 10:44 · 24m` + `能力 (3/5)`（时间区间已在最前）。
  - 待派发 / queued / blocked / done：`今日 HH:mm` 或旧日期单时间在前，后接能力计数。
- `BoardPage.tsx` 只重排共享 footer（时间 JSX → `data-when-sep` → `<BoardRunStat>`），没有为各列另写逻辑；`BoardRunStat` 内部仍是 duration → steps。
- **窄卡**：既有 `@container card (max-width:208px)` 隐藏绝对时间的规则未改（保住时限/步数）；另给 `.dshc-board-card-when[data-round-time='true']` 加 `display:inline`，让上一轮的 review 区间在窄卡仍按「→ 后换行/能力换行」规则显示（不会被旧隐藏规则吞掉）。其它卡的旧窄卡行为不变。
- `?view=order` 7 个状态样例：待派发(draft/proposed)、运行中(queued/running)、受阻、待验收、已验收；verify 顺序断言（when < sep < run < steps < cap）+ 252 宽无溢出 + `order-w252.png`。

## 排版（实测：`node verify.mjs` → 144/144）

| 卡宽 | 同一天 / 短时 | 跨天 / 1h40m（最长） | 能力计数 |
|---|---|---|---|
| 252 | 1 行 | 1 行（when 158px） | 同一行，脚注 21px |
| 220 | 1 行 | when 仍 1 行，能力计数换到下一行（footer 38px） | 右对齐 |
| 196 | when 1 行 | when 1 行 | 能力计数换行（38px） |
| 164 | when 1 行 | **2 行**：`12/24 23:50 →` / `12/25 00:10 · 20m`（footer 52px） | 下一行 |

- 仅 `data-round-time='true'` 的 review 脚注：`flex-wrap: wrap; row-gap: 3px`；`run-group` 允许换行、`overflow: visible`；
  `when` 允许换行；文本拆两段 `.dshc-board-card-when-part`（`display:inline-block; white-space:nowrap`）：
  **优先在 `→` 后换行**，避免把 `· 20m` 孤零零丢到下一行。
- 其它列（running/done）即使误带 `roundStartedAt`/`roundEndedAt` 也仍用旧单时间（当天格式化为 `今日`；只 `column.id === 'review'` 走区间格式）。
- 缺结束/旧记录只有单时间，不拆两段、不套 `when-part`；旧脚注不受任何新 CSS 影响。
- 144 项验证覆盖四档卡宽（252/220/196/164）：文案逐字正确（含今日/非今日/跨天端点的今日）、文本 right ≤ footer right、无 `overflow: hidden` 裁剪、无横向滚动、`<1m`、缺结束只开始、旧记录回退（今日/非今日）、非 review 不变。

## 文件

- `index.html` / `styles.css` / `app.js`：独立只读原型（review 9 个场景 + `?view=order` 7 个状态场景；`?w=252|220|196|164` 切换卡宽）
- `verify.mjs`：无头 Chrome + CDP，写 `verification.json` 与 `shots/w*.png`（四档 review 宽度 4 张 + `order-w252.png`）
- `verification.json`：144 项 checks detail
- 生产对应：`packages/dsh-commander/src/host/query/round-timing.ts`、`src/host/api/state.ts`、`src/client/board.ts`、`src/client/BoardPage.tsx`、`src/client/styles.ts`
- 契约：`docs/architecture/conclusion-tags-contract-patch.md` §10（本轮为 TaskView 加法字段，无 DDL）
