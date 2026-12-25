# 待验收卡 · 最后一轮起止 + 时长 · 原型

> 2026-12-25 · `task_my1lwn15249860` 第 7 轮 · 只读原型（不改验收/状态机）。
> 用户：「待验收卡片的这里的时间应该是显示最后一轮的开始和结束的时间，并展示出时长」。

![252px 卡宽 · 8 个时间场景](shots/w252.png)

![164px 卡宽 · 换行策略](shots/w164.png)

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
`roundEndedAt = 10:36:20`（`statusEnteredAt`，回合结束自动进入待验收）→ `12/25 10:30 → 10:36 · 6m`。

## 短格式（`src/client/board.ts`：`formatRoundWindow` / `formatRoundDuration`）

- 同一天：`12/25 10:20 → 10:44 · 24m`（结束侧只写时刻）
- 跨天：`12/24 23:50 → 12/25 00:10 · 20m`（结束侧也带日期）
- 时长：`<1m`（< 60s）· `Nm` · 整小时 `1h` · `1h Nm`
- 结束时间缺失：只显示开始 `12/25 10:30`（不画箭头/不显示时长）
- 两者都缺（旧 Host/旧记录）：回退旧版 `formatBoardTime(createdAt ?? lastActivityAt ?? updatedAt)` 单时间
- 本地时区；`MM/DD HH:mm` 手工补零，与 `formatBoardTime` 的短格式视觉一致。

## 排版（实测：`node verify.mjs` → 113/113）

| 卡宽 | 同一天 / 短时 | 跨天 / 1h40m（最长） | 能力计数 |
|---|---|---|---|
| 252 | 1 行 | 1 行（when 167px） | 同一行，脚注 21px |
| 220 | 1 行 | when 仍 1 行，能力计数换到下一行（footer 38px） | 右对齐 |
| 196 | when 1 行 | when 1 行 | 能力计数换行（38px） |
| 164 | when 1 行 | **2 行**：`12/24 23:50 →` / `12/25 00:10 · 20m`（footer 52px） | 下一行 |

- 仅 `data-round-time='true'` 的 review 脚注：`flex-wrap: wrap; row-gap: 3px`；`run-group` 允许换行、`overflow: visible`；
  `when` 允许换行；文本拆两段 `.dshc-board-card-when-part`（`display:inline-block; white-space:nowrap`）：
  **优先在 `→` 后换行**，避免把 `· 20m` 孤零零丢到下一行。
- 其它列（running/done）即使误带 `roundStartedAt`/`roundEndedAt` 也仍用旧单时间（只 `column.id === 'review'` 走新格式）。
- 缺结束/旧记录只有单时间，不拆两段、不套 `when-part`；旧脚注不受任何新 CSS 影响。
- 113 项验证覆盖四档卡宽（252/220/196/164）：文案逐字正确、文本 right ≤ footer right、无 `overflow: hidden` 裁剪、无横向滚动、`<1m`、跨天、缺结束只开始、旧记录回退、非 review 不变。

## 文件

- `index.html` / `styles.css` / `app.js`：独立只读原型（8 个场景；`?w=252|220|196|164` 切换卡宽）
- `verify.mjs`：无头 Chrome + CDP，写 `verification.json` 与 `shots/w*.png`（四档宽度共 4 张截图）
- `verification.json`：113 项 checks detail
- 生产对应：`packages/dsh-commander/src/host/query/round-timing.ts`、`src/host/api/state.ts`、`src/client/board.ts`、`src/client/BoardPage.tsx`、`src/client/styles.ts`
- 契约：`docs/architecture/conclusion-tags-contract-patch.md` §10（本轮为 TaskView 加法字段，无 DDL）
