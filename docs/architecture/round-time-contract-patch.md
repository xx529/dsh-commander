# 待验收卡「最后一轮起止 + 时长」契约补丁（2026-12-25 · 第 7 轮）

> 状态：v0.5.4 已实现。纯加法视图字段，无 DDL、无迁移、无新写入口；不改验收状态机、审批逻辑与其它看板行为。
> 用户：「待验收卡片的这里的时间应该是显示最后一轮的开始和结束的时间，并展示出时长」。

## 1. 旧字段与问题

- 旧脚注：`BoardPage` 的 `cardTime = formatBoardTime(task.createdAt ?? task.lastActivityAt ?? task.updatedAt)`。
  对第 3 轮的 review 卡它仍显示任务创建时间（如前一天 `12/24 19:28`），既不是最后一轮起止、也没有时长。
- 已查：`TaskView` 原先只有 `createdAt` / `statusEnteredAt` / `updatedAt` / `lastActivityAt` / `round` / `runtime`；
  `runtime.startedAt/endedAt` **只在 running 时投影**（`buildSnapshot` 只对 status=running 附带），review 卡没有；
  `statusEnteredAt` 是「进入待验收时刻」，可作为结束，但**没有当前轮开始时间**。→ 需要最小 Host 加法。

## 2. Host 加法字段（`TaskView`，可选；仅 review 投影）

| 字段 | 类型 | 语义 | 来源（无新存储） |
|---|---|---|---|
| `roundStartedAt` | `number?` | 当前轮（=最后一轮）开始时间 | 当前轮 `timeline` 里 `type='dispatch' \| 'continue'` 的最新 `at`（「第 N 轮派发到…」写的时刻）；当前轮没有这类 event（旧记录）→ `createdAt` |
| `roundEndedAt` | `number?` | 当前轮结束 / 进入待验收的时间 | `deriveStatusEnteredAt(task)`：新记录 = 状态迁移写入的 `statusEnteredAt`（回合结束自动进 review /  commander report 进 review 的时刻）；旧 review 记录 → `reportPending.since` 或 `updatedAt` |

- 实现：`src/host/query/round-timing.ts` 的 `roundTimingOf(task)`（纯函数）；`buildTaskView` 在 `status === 'review'` 时投影两个字段。
  `buildTaskView` 被 `GET /commander/state` 快照与 SSE `task.updated` 共用 → 两边自动带；`TaskView` Client 类型同步。
- **只对 review**：非 review 不带字段；不改 `runtime` 语义（running 的 `runtime.startedAt` 仍是首 turn/start）。
- **无新持久化字段、无 DDL、无迁移**。字段由 `timeline` + `statusEnteredAt` 派生；`timeline` 每月有界（slice -100），当前轮总在最近事件中。
- 兼容：旧 Host 不发这两个字段 → Client `formatRoundWindow(undefined, undefined) === ''` → 回退旧 `formatBoardTime(...)`；旧记录
  （缺少 dispatch/continue timeline）→ Host 回退 `createdAt`；缺结束（字段缺省）→ 只显示开始。均为可选字段，`TaskRecord` 不变。

实测 live `task_my1ha3c78d00cf`（截图里的卡）第 3 轮：timeline `continue` 10:30:15、`statusEnteredAt` 10:36:20
→ `12/25 10:30 → 10:36 · 6m`（「工作会话回合结束，自动进入待验收（待报告）」10:36:20；commander 报告 10:37:18 不改变结束时间）。

## 3. 短格式（`src/client/board.ts`）

`formatRoundWindow(startedAt, endedAt): string`（本地时区；`MM/DD HH:mm`，手工补零）：

| 条件 | 输出 |
|---|---|
| 同一天，有开始+结束 | `12/25 10:20 → 10:44 · 24m`（结束只写 `HH:mm`） |
| 跨天 | `12/24 23:50 → 12/25 00:10 · 20m`（结束带日期） |
| 时长 | `<1m`（<60s）/ `Nm` / 整小时 `1h` / `1h Nm`（`formatRoundDuration(ms)`，向下取整分钟） |
| 结束缺失（开始有效） | `12/25 10:30`（不画箭头/时长） |
| 只有结束 | `12/25 10:44` |
| 两者都无/无效（旧 Host） | `''` → 调用方回退旧 `formatBoardTime`（不改变旧行为） |

- 仅 review 列：`roundTimeText = column.id === 'review' ? formatRoundWindow(task.roundStartedAt, task.roundEndedAt) : ''`；
  `cardTime = roundTimeText !== '' ? roundTimeText : formatBoardTime(旧字段)`。其它列仍走旧单时间（即便数据误带新字段也不使用）。
- 无新 i18n key（`m/h/<1m` 与用户示例一致）；无 title / tooltip（沿用 v0.5.3 全结论区无悬停提示）。

## 4. 脚注排版（仅 review 的 `data-round-time='true'`）

- `BoardPage` 给 foot/when 加 `data-round-time='true'`；文案在 ` → ` 处拆为两段 `.dshc-board-card-when-part`
  （`display:inline-block; white-space:nowrap`），优先在箭头后换行，避免 `· 20m` 孤行。
- `styles.ts` 新规则（只作用 `[data-round-time='true']`）：
  - `.dshc-board-card-foot[...]{flex-wrap:wrap;row-gap:3px}`；
  - `.dshc-board-card-run-group` → `flex:1 1 auto;white-space:normal;overflow:visible`；
  - `.dshc-board-card-when` → `min-width:0;white-space:normal;overflow-wrap:anywhere;line-height:14px`。
- 原型 `prototype/task-card-round-time/`（`node verify.mjs` → **113/113**，写 shots/w{252,220,196,164}.png）：
  252 全部单行（footer 21px）；220 的长文案（跨天/1h40m）能力计数换行（38px）；196 全部能力计数换行；
  164 跨天/1h40m 在箭头后折 2 行（when 28px / footer 52px），其余单行。文本完整不裁剪、无横向溢出；
  缺结束/旧记录单时间不拆；非 review 用旧格式不变。

## 5. 测试

- `tests/unit/round-timing.test.ts`：`roundTimingOf` 取当前轮最新 dispatch/continue、忽略旧轮、回退 createdAt、
  结束回退 reportPending.since/updatedAt、仅 review、`buildTaskView` 投影（review 带 / 非 review 不带）。
- `tests/client/round-time.test.ts`：同日/跨天/跨年、`1h 40m`/`1h`/`<1m`、缺失结束/仅结束/无效值、旧回退空串、负时长。
- `tests/client/harness/board-round-time.mjs`（注册 run-harness）：真实 bundle + jsdom，6 种格式 + 缺失结束 +
  旧记录回退 + running/done 不变 + 两段 DOM + CSS 规则 + 能力计数仍在（26 checks）。
- 既有 1241 测试 + 新增 10 单测 = 1251；全量 client harness（新增 script）与 m23-e2e 回归。

## 6. 第 8 轮修订（v0.5.5 · 2026-12-25）——当天显示「今日」

- 用户：「任务卡中出现的时间，如果是当天就显示「今日」，非当天才显示日期」。
- **本地时区规则**：以 `Date` 本地日历日的 00:00 为界；按 `now`（默认 `Date.now()`；测试可注入 `options.now`）的本地日判断。不引入新的 Host 字段。
- **`formatRoundWindow(start, end, {now, todayLabel})`**：逐端点判断是否今天。
  - 同一本地日：`今日 10:20 → 10:44 · 24m`（标签只在开始侧）或非今日 `12/25 10:20 → 10:44 · 24m`。
  - **跨天：开始/结束各自判断**——昨天→今天 `12/24 23:50 → 今日 00:10 · 20m`；今天→明天 `今日 23:50 → 12/26 00:10 · 20m`；都非今天 `12/24 23:50 → 12/25 00:10 · 20m`。时长仍按 `end - start`（`formatRoundDuration` 不变）。
  - 缺结束只显示开始：`今日 10:30` / `12/25 10:30`；只有结束同理；两者皆无 → 旧回退。
- **`formatBoardTime(at, {now, todayLabel})`**：本地当天 → `今日 HH:mm`（en `Today HH:mm`）；其它日期保持原 `toLocaleString` 短格式（如 `12/24 19:28`）。无效值仍 `''`。
- **本地化**：新 locale key `board.time.today`（zh `今日` / en `Today`），调用方以 `todayLabel` 传入：`BoardPage`（round window / 旧单时间回退）与 `ArchivePane`（共用 `formatBoardTime`）。`TaskModal`/Timeline 的 `formatAbsTime`/`formatClockTime` 不是共用函数（前者 `MM-DD HH:mm`，后者只 `HH:mm`），本轮不改。
- **范围**：仅改 `board.ts` 两个格式化函数 + 调用方传 label；不改 Host/TaskView 字段、不改状态机/审批/角标/关键词；不改变时长计算、脚注换行 CSS（`今日` 比 `MM/DD` 更短，原型实测换行行为不退化：252 全单行，164 跨天/1h40m 仍 2 行）；旧记录回退随 `formatBoardTime` 一起走今日规则。
- 原型 `prototype/task-card-round-time/` 演示基准日固定 2026-12-25 → 今日；verify **125/125**（较 v0.5.4 的 113 增 12 项今日断言/场景）。单测 `tests/client/round-time.test.ts` 9 条（原 5 + 今日 4）；harness `board-round-time` **27/27**。

## 7. 第 9 轮修订（v0.5.36 · 2026-12-29）——运行态显示当前轮开始时间

- 用户：「运行中的左下方底部时间，应该是显示当前这一轮的开始时间」。
- **Host 投影扩展**：`roundStartOf(task)` 抽出 review 的既有口径（当前轮 timeline `type='dispatch'|'continue'` 的最新 `at`，无则 `createdAt`）；`roundTimingOf(task)`（review）改用 `roundStartOf`，新增 `activeRoundStartOf(task)` 与 `isActiveRoundStatus`（`queued|running|blocked`）。
  `buildTaskView`：review → `roundStartedAt + roundEndedAt`（不变）；queued/running/blocked → 仅 `roundStartedAt`（不投影 `roundEndedAt`，避免把状态进入时间误读为轮次结束）；draft/proposed/done/cancelled/archived 不投影（旧回退 `createdAt` 语义保持不变）。`runtime.startedAt` 是首 turn/start，**不使用**，仍是另一个字段。
- **Client**：`board.ts` 新增 `activeRoundStartOfCard(task)`（仅 queued/running/blocked 返回 `task.roundStartedAt`，旧 Host 缺省 → `undefined` 回退旧时间）；`BoardPage` 计算 `activeRoundTime = formatBoardTime(activeRoundStart, { todayLabel })`，`cardTime` 优先级：review 轮次窗口 → 运行态当前轮开始 → 旧 `createdAt ?? lastActivityAt ?? updatedAt`。review 的 `formatRoundWindow` + `data-round-time` 两段换行完全不变；运行态是单时间、不显示起止/时长。
- **及时性**：无新缓存或新写入口。`roundStartedAt` 由 `buildTaskView` 在每次 `GET /commander/state` 快照与 SSE `task.updated` 时从最新的 `task.round` + timeline 派生 → 续派（round+1 且追加 `continue` @ 派发时刻）或同轮重派后下一帧即更新；blocked→running 仍读同一个当前轮起点。无 DDL / 无新持久化字段。
- **兼容**：旧 Host 不发 `roundStartedAt` → Client `activeRoundStartOfCard` 返回 undefined → 回退旧单时间（`createdAt` 等）；旧记录缺当前轮 dispatch/continue → Host 回退 `createdAt`（与既有 review 口径一致）。
- **验证**：`tests/unit/round-timing.test.ts` 新增运行态投影/轮次切换/同轮重派/非运行态不投影；`tests/client/round-time.test.ts` 新增 `activeRoundStartOfCard`；`tests/client/harness/board-round-time.mjs` 断言 running 显示当前轮开始（不是 createdAt）、旧 Host 回退、review 窗口不变、轮次切换后立即刷新；Chrome 生产构建几何/像素断言见 `docs/validation/task-card-round-time-footer-2026-12-29/`。
