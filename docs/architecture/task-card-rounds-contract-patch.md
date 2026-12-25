# 待验收卡「轮次切换 / 点轮次文本定位回报 / 图标继续派发」契约补丁

> 2026-12-25 · v0.5.7 实现依据。原型：`prototype/task-card-round-switch/`（verify 100/100）。
> 纯加法视图字段 + 可选锚点持久化（TaskRecord 加法字段，无新表/无 DDL/无迁移）；不改验收状态机、审批逻辑、派发确认门禁，不影响 running/done 等其它列行为。

## 0. 用户反馈与三项范围

1. **轮次切换**：待验收卡会话行 `‹ 第 N 轮 ›`，只左右切换（无下拉选择框），边界禁用，默认当前最新轮；切换只改显示（该轮 session 标题 / 结论关键词 / 时间脚注 / verdict），不改任务当前态/状态/验收；历史轮显示「正在看第 N 轮（历史）· 任务当前第 M 轮」+「回到当前轮」。
2. **点击轮次文本定位**：删除独立「定位回报」按钮与轮次小圆点轨；「第 N 轮」文本本身是原生 button，点击 → 切主对话面板并滚动+高亮该轮回报；无回报轮降级到同轮最近续派记录 + 说明条「不会伪造回报」+ toast。
3. **底部图标继续派发**：待验收卡底部快捷按钮区新增与相邻操作同款 `.dshc-board-card-icon` 纯图标按钮；点击展开卡内文本输入框（1000 字 / 计数 / Enter 提交 / Shift+Enter 换行 / Esc 取消 / 自动聚焦）；提交复用 Host `/commander/tasks/:id/continue`（只写批注并通知指挥官，不改状态/轮次）；空输入先确认「无批注」；取消保留草稿。
4. **布局保护（用户 2026-12-25 补充要求）**：点击「第 N 轮」文本定位时**不自动收起/折叠/隐藏左侧或右侧的栏**，保持用户当前页面布局（栏展开/收起、宽度、可见性不变）；不调用任何 collapse/toggle 侧栏操作。继续派发输入框、详情打开等其它新增交互也不触碰 layout。

**范围边界**：轮次切换只在 `review` 列（详细密度）启用；running / done / 其它列保持原有静态轮次与行为。紧凑密度无身份行，不显示轮次切换；原「继续派发」详情抽屉（TaskModal）不动。

## 1. Host 加法（`src/host/`）

### 1.1 `TaskView.rounds?: TaskRoundSummaryView[]`（仅 `status==='review'` 投影）

`src/host/query/task-rounds.ts` 的 `buildTaskRoundsSummary(task, dispatches, sessionTitles)` 纯派生；`buildTaskView` 接收依赖注入的 `rounds`，`GET /commander/state` 快照与 SSE `task.updated` 共用（两边一致）。

| 字段 | 语义 | 来源 |
|---|---|---|
| `round` / `isCurrent` | 轮次号 / 是否当前轮 | `task.round` + dispatches / acceptanceHistory / timeline（**排除 `continue_request`**：待处理的下一轮请求不是已存在的轮次） |
| `sessionId` | 该轮工作会话 | 该轮最新 `dispatch.finalTarget.sessionId`；当前轮缺省回退 `task.primarySessionId`（**不能**只按 `sessions[].round` 过滤：同一会话多轮 attach 时 sessions 表只留最新 round） |
| `sessionMode` | `new` / `attach` | `dispatch.finalTarget.mode` |
| `sessionTitle` | 该轮会话标题（可选） | `dispatch.sessionTitle`（mode=new 固化）或快照标题解析（本轮把 review 卡 dispatch sessionId 也加入标题解析集合） |
| `conclusionTags` | 该轮结论关键词（≤5，缺省不投影占位） | 当前轮 `task.reportSummary.conclusionTags`；历史轮 `acceptanceHistory[i].reportSummary.conclusionTags` |
| `startedAt` | 该轮开始 | 该轮 timeline 最新 `dispatch`/`continue` 的 `at`；回退 dispatch.createdAt / 当前轮 createdAt / history.at |
| `endedAt` | 该轮结束 | 当前轮 `deriveStatusEnteredAt(task)`（= roundEndedAt 口径）；历史轮 `historyRow.reportSummary.at ?? historyRow.at`；缺省则只显示开始 |
| `acceptanceTotal` / `acceptanceEvidence` | 该轮验收计数 | 当前轮 `task.acceptance`；历史轮 `acceptanceHistory[i].items`；evidence = total − state='insufficient' |
| `hasReport` / `reportPending` | 是否有报告 / 当前轮待报 | 当前轮 `reportSummary` 存在且非 reportPending；历史轮 `historyRow.reportSummary` 存在 |
| `reportOutcome` | 仅当前轮 | `task.reportOutcome`（历史轮未归档，不伪造 partial） |
| `anchor` / `fallbackAnchor` | 回报锚点 / 同轮续派锚点（降级用） | `task.roundAnchors` 中该轮 `kind='report'` / `kind='continue'` 的最新一条 |

**降级**：旧记录没有 `acceptanceHistory` / dispatches / 锚点 / 关键词 → 仍产出轮次摘要（`conclusionTags` 缺省、`hasReport=false`、无锚点），不报错、不伪造；旧 Host 不下发 `rounds` → Client 回退旧的静态轮次文本（`第 N 轮`）。

### 1.2 轮次回报锚点 `TaskRecord.roundAnchors?: TaskRoundAnchor[]`

```ts
interface TaskRoundAnchor {
  kind: 'report' | 'continue'
  round: number
  commanderSessionId: string
  messageId?: string   // 指挥官会话 user/message 的 data.id
  turnId?: number
  seq?: number
  requestId?: string
  at: number
}
```

- 上下文注入 source 增加 metadata：`anchorKind: 'report' | 'continue'`、`taskId`、`round`。
  - 任务回报注入（`host/index.ts` deliver）：`anchorKind='report'`，`round=task.round`。
  - 看板「继续派发」请求注入（`tasks/actions.ts#requestContinue`）：`anchorKind='continue'`，`round=(task.round ?? 1)+1`（这条记录将成为下一轮无回报时的降级定位目标）。
- `src/host/tasks/round-anchors.ts#createRoundAnchorRecorder` 监听当前绑定指挥官会话的 `session/event`：仅认 `user/message` 且 source 带上述 metadata；从 `event.data.id` / `event.data.turn` / `event.seq` 取 messageId / turnId / seq，写回 `roundAnchors`（同 round+kind 只留最新，最多 30 条，按轮排序）。
- **写入不改 task.version / updatedAt**：用 Host 唯一写者 + `stores.transaction` + `stores.tasks.put`（保留 version）——锚点是导航元数据，不能让 `commander_task_report` 等 expectedRevision 写入因它冲突。落库后广播整行 `task.updated`，`rounds` 立刻带上锚点。
- 兼容：旧记录无 `roundAnchors` → 无锚点，Client 走「无锚点只说明+toast、不滚动」；没有新表/DDL/迁移，字段落 TaskRecord `extra_json`。
- `GET /commander/tasks/:id` 详情加法返回 `roundAnchors`（调试/测试可见）。

## 2. Client（`src/client/`）

### 2.1 轮次切换（仅 review 详细卡）

- 会话行右端 `‹ 第 N 轮 ›`：三个原生 button（`data-action=round-prev` / `round-locate` / `round-next`）；**无菜单**（无 aria-haspopup / 无下拉列表 / 无 caret）。`‹ ›` 到边界 disabled；初始、确认派发（`task.round` 变化）自动回当前最新轮。
- 本地显示态 `roundViews: Record<taskId, number>`（不持久化、不写任务）；`viewRound = roundViews[taskId] ?? task.round`；`data-round-view` / `data-viewing-history` 标在 article 上便于验证。
- 切轮联动：session 标题（该轮 sessionId + `round.sessionTitle` / 快照 sessionIndex 标题 / `#末4位` 兜底）、结论关键词（该轮 `conclusionTags`，历史无关键词时显示「该轮没有报告」或「旧记录没有关键词字段 · 不显示占位关键词」原因条，不渲染占位关键词 chip）、时间脚注（`formatRoundWindow` 该轮 startedAt/endedAt）、verdict（当前轮 `conclusionVerdictOf(task)`；历史轮按该轮 acceptanceTotal/Evidence 计算；历史轮不显示 partial）。
- 历史轮提示条（`data-role="round-history-hint"`）：`正在看第 N 轮（历史）· 任务当前第 M 轮` + `回到当前轮`（清本地覆盖）。
- 任务当前态/状态/验收/轮次不动：只改本地显示；`data-current-round` 始终 = task.round。
- 旧 Host 无 `task.rounds` → 不渲染轮次切换，保留原来的静态 `第 N 轮` 状态文本。

### 2.2 点击「第 N 轮」文本 = 定位回报

- 轮次文本本身就是 `button[data-action="round-locate"]`（`.dshc-round-label`），`title`/`aria-label` 写明点击定位第 N 轮回报；无独立「定位回报」按钮、无轮次轨。
- `src/client/round-locate.ts#locateRoundReport`：
  1. **布局保护优先**：先看主对话面板是否已渲染（`[data-chat-flow] / [data-chat-node-key] / [data-chat-turn] / [data-conversation-scroll]`）。已渲染 → 只滚动/高亮，**不调用任何 layout 方法**；未渲染且宽屏（`window.innerWidth >= 768`）→ 才调 `showConversation = layout.selectPanel('conversation')`；未渲染且窄屏（<768）→ **不调用 selectPanel**（已核对 DSH `layout-stores.ts`：`selectPanel` 在 `< SIDEBAR_DRAWER_BREAKPOINT=768` 时会把 `narrowExpanded=false`，自动收起左侧抽屉），改为只给底部 toast「当前未显示会话面板；为保持当前布局未自动切换，请先打开会话面板（第 N 轮未定位）」，不滚动、不伪造回报；
  2. 按锚点找 Chat 节点：`[data-chat-node-key="13:input-message<messageId>"]`（DSH `conversationContextKey('input-message', data.id)`）；无 messageId 时回退同 turn 的 `[data-chat-turn]`（优先 `data-chat-flow-kind` 为 `context` / `turn-trigger`）；
  3. 有界轮询等待渲染；消息未加载时尝试点 Chat 的 `[data-chat-history] button`（加载更早消息）≤3 次；
  4. 找到 → `scrollIntoView({block:'center'})` + 短暂高亮（class `dshc-round-anchor-highlight` + 内联 outline/背景，5s 后恢复）；
  5. 无回报锚点但有同轮 `fallbackAnchor` → 定位续派记录，**只给底部 toast**（`data-role="round-locate-toast"`）「第 N 轮没有回报：已定位到同轮续派记录（标题）；不会伪造回报」，不再有顶部说明条；
  6. 无任何锚点 / 节点未找到（含锚点存在但回报消息不在已加载窗口、有界加载后仍找不到）→ **只给底部 toast** 一条（含「请先在对话里加载更早消息 / 不会伪造回报」或「没有可定位的回报锚点」），不再有顶部说明条，不滚动、不伪造回报。
- **只保留底部 toast**：`data-role="round-locate-toast"`（模块级 DOM，`bottom:22px`，`role=status aria-live=polite`）；不再创建 `data-role="round-locate-note"` / `.dshc-round-locate-note` 元素，`showLocateNote` 已删除（v0.5.15 起所有分支统一，含 v0.5.9 的无锚点分支）。
- toast/高亮为模块级 DOM（不是 React 子树），切主面板导致 BoardPage 卸载后仍生效并自动清理。
- **布局状态回归**：`tests/client/round-locate.test.ts` 断言 `canSwitchConversationSafely`（会话可见/窄屏均 false、仅未显示+宽屏 true）；harness `board-round-switch.mjs` 断言多次点轮次文本定位后 `showConversation` 调用数仍为 0、左右栏状态/宽度/可见性快照不变，并覆盖「窄屏 600px + 会话面板未显示 → 不调用 selectPanel（不收起左栏）、唯一 toast 写明为保持布局未切换与请先打开会话面板」；全程（含 composer/空输入确认/取消/提交/轮次推进）布局快照一致。
- **DSH 侧现状与最小方案**：DSH ChatView 当前不声明 `accepts`，`uiConversation` 的 `viewRequest` 只支持 `tool-call` / `request`，没有公开「按 messageId/turn 滚动」API。本轮采用上述 DOM 锚点路线（内部属性 `data-chat-node-key` / `data-chat-turn`，防御性降级）。**建议的 DSH 最小增强**：给 `ConversationFocusMap` 增加 `'message': { messageId: string }`（或 `'turn': { turn: number }`），Chat 视图在 `accepts` 声明并消费 `viewRequest`，滚到对应节点并短暂高亮；届时 Client 只需把 `locateRoundReport` 的 DOM 查找替换为 `uiConversation` 的 viewRequest 调用，Host 锚点数据不变。该增强不是本轮阻塞项。

### 2.3 底部图标继续派发

- 待验收卡 `.dshc-board-card-actions` 新增 `BoardCardAction action="continue" icon="continue"`：与相邻操作同一 `.dshc-board-card-icon` 规格（生产既有 22×20 / 14px SVG / 1.8 描边 / currentColor / 1px gap；**未按原型独立 demo 手写的 24×22/13px/1.5/2px 数值改动其它列**——「同尺寸/描边/颜色/间距」以真实相邻按钮为准）。
- `aria-label="继续派发（第 N+1 轮）"`、`title="继续派发 → 第 N+1 轮"`、`data-tip` 同 title；hover/focus-visible 通过 `.dshc-board-card-icon[data-tip]::after` 浮出短提示；展开输入区时 `aria-expanded=true` 且品牌色底。
- 点击 → 卡内 composer（`data-role="continue-composer"`，位于脚注之后、actions 之前；打开时 actions 回文档流，避免绝对定位压住输入区）：
  - 头：继续派发 → 第 N+1 轮 + 等同于详情页底部；textarea `maxLength=1000`、placeholder、自动聚焦并把光标放末尾；计数 N/1000（>1000 标红+禁用防御）；
  - Enter 提交（isComposing/keyCode 229 不提交）、Shift+Enter 换行、Esc 收起；取消/ Esc 收起并**保留草稿**；空输入提交先显示「没有填写批注」确认（`data-kind="confirm-empty"`）+ 确认继续派发/返回修改；确认后以空批注走同一 `/continue`；
  - 提交调用 `store.continueTask(taskId, comment)`（`POST /commander/tasks/:id/continue`，复用 Host 现有 `requestContinue`：写 `pendingInstruction` + `continue_request` timeline + 注入 `[task-continue]` 通知指挥官；**不改状态/轮次**）。成功后清空草稿、收起 composer、toast「已请求继续派发第 N+1 轮，等待指挥官确认」；失败保留输入并 toast 错误。
- `store.continueTask` 不整行覆盖 `taskSummary`（它缺 rounds/keywords/时间等投影）：只合并 `pendingContinue: true` 并 `refresh()` 对齐快照。
- `task.pendingContinue` 时卡片显示「已请求继续派发第 N+1 轮，等待指挥官确认」行（`data-role="continue-pending"`）；再点继续派发图标不重开 composer，只 toast 提示等待确认。
- 轮次推进（确认派发 / SSE `task.updated` round+1）→ 轮次显示自动回当前最新轮（本地覆盖清空）。

### 2.4 i18n / 样式

- `locales.ts` zh/en 同步新增 `board.round.*`、`board.continue.*` 文案（前后端错误沿用已有 key）。
- `styles.ts` 新增 `.dshc-round-switch/.dshc-round-step/.dshc-round-label/.dshc-round-hint/.dshc-round-empty`、`.dshc-board-continue*`、`.dshc-board-card-icon[data-tip]::after`、`[data-continue-open]` 规则；不改既有 `.dshc-board-card-icon` 尺寸。
- 新样式类名避免 `.dshc-board-round` 前缀（旧退役 chips 断言要求）。

## 3. 测试与验证

- Host 单测 `tests/unit/task-rounds.test.ts`：每轮摘要（历史/当前关键词、sessionId/Title、时间窗、verdict 计数、锚点/降级、旧记录、待报、非 review）；`mergeRoundAnchor` 去重/排序/上限；`roundAnchorFromEvent` 提取与忽略。
- Host 集成 `tests/integration/task-rounds.test.ts`：真实 `apply` + 快照 rounds（review 有、running 无）；模拟指挥官 `session/event` user/message → `roundAnchors` 落库且 version/updatedAt 不变 → 快照/详情带 anchor；`/continue` 注入 metadata（anchorKind=continue / round=当前+1）→ 下一轮 fallbackAnchor。
- Client 单测 `tests/client/round-locate.test.ts`：`13:input-message<id>` key、messageId 优先、turn 回退、非法值不生成选择器。
- Client harness `tests/client/harness/board-round-switch.mjs`（注册 run-harness，真实 lib/client.js + jsdom，**50 checks**）：轮次控件无菜单/边界禁用/默认最新；切轮 session/关键词/时间/verdict 联动 + 历史提示 + 回到当前轮；点文本 → 按锚点滚动高亮（**不调用 layout.selectPanel，布局快照不变**）；各降级分支只保留 1 条底部 toast（无回报同轮续派降级 / 无锚点 / 窄屏无会话面板 / **锚点存在但消息未加载（有界加载后仍找不到，本轮新增回归）**），无顶部说明条；继续派发纯图标同 class/SVG/aria/title/data-tip；composer 自动聚焦/1000 字/计数/空输入确认/取消与 Esc 保留草稿/Shift+Enter/Enter 提交；轮次推进自动回最新轮；pendingContinue 等待行 + 不重开。
- 既有全量测试 1256 → **1266**（新增 8 unit + 3 integration + 2 client = 13 条，其中已有测试数量变化以实际为准）；全量 client harness 新增 1 脚本；`typecheck` / `build` / `verify-bundle` 通过。
- 验证证据：`docs/validation/task-card-rounds-2026-12-25/REPORT.md`。

## 4. 未改 / 不做

- 不改验收状态机、审批逻辑、派发确认门禁（autoDispatch 仍 false）；不改 running/done/其它列的轮次显示、操作与行为。
- 不改 TaskModal 详情抽屉的继续派发（仍走既有 `reworkTask`）；不改 `buildTaskRounds` 的详情轮次模型。
- 不新增表/SSE 事件/路由；`roundAnchors` 落 TaskRecord `extra_json`；`rounds` 为 TaskView 加法字段。
- 不改 DSH 应用本体；定位走 DOM 锚点（DSH 侧最小增强方案见 §2.2）。


## 5. 第 10 轮补充（v0.5.9 · 2026-12-25）——无锚点定位只保留下方 toast

- 用户补充：「这里的提示重复了，保留下面那个吧」——截图为点「第 1 轮」时同一次操作同时出现上方说明条「第 1 轮没有回报记录，也没有可定位的会话消息；不会伪造回报。」与下方 toast「第 1 轮没有可定位的回报锚点（不会伪造回报）」。
- 客户端展示规则（`src/client/round-locate.ts` 的 `target === undefined` / `no-anchor` 分支）：**只调用 `showLocateToast(doc, '第 N 轮没有可定位的回报锚点（不会伪造回报）')`**；不再调用 `showLocateNote(...)`。全次操作只出现 1 条提示，且保留下方那条（`data-role="round-locate-toast"`，底部 22px，role=status aria-live=polite）；无上方说明条/气泡、无对应 note 定时器/元素，不滚动、不伪造回报、`LocateRoundResult.status` 仍为 `no-anchor`。
- 其它降级保持不变、不堆叠新提示：有回报 → 滚动高亮 + toast「已定位第 N 轮回报」、无说明条；无回报降级同轮续派 → 滚动高亮 + 说明条「第 N 轮没有回报记录：已定位到该轮最近的续派记录；不会伪造回报。」+ toast「第 N 轮没有回报：已定位到同轮续派记录…」；布局保护 → 窄屏未显示会话面板时说明条「为保持当前布局未自动切换…未定位（不会伪造回报）」+ toast「为保持当前布局未切换面板；请先打开会话面板」；有锚点但当前未加载 → 说明条原因 + toast「未能定位第 N 轮会话消息（不会伪造回报）」。这些分支的 `showLocateNote/showLocateToast` 未改，clearRoundLocateOverlays 仍先清旧。
- 测试：`tests/client/harness/board-round-switch.mjs` 无锚点断言改为 `querySelectorAll('.dshc-round-locate-note').length === 0`、`querySelectorAll('.dshc-round-locate-toast').length === 1`、toast 文案等于「第 4 轮没有可定位的回报锚点（不会伪造回报）」、`scrolled` 不增；50/50。
- 不改 Host/状态机/审批/轮次契约字段；不改 API/SSE/DDL。

## 6. 第 11 轮补充（v0.5.15 · 2026-12-26）——所有定位降级分支统一只保留底部 toast（删除顶部说明条）

- 用户原话：「这个提示之前不是修了不需要，只保留下面那个吗，为什么还会出现」＋截图（v0.5.13，590×1042）：点「第 1 轮」时顶部说明条「第 1 轮回报当前不在已加载的会话消息中：请先在对话里加载更早消息（不会伪造回报）。」与底部 toast「未能定位第 1 轮会话消息（不会伪造回报）」同时出现。
- **根因**：v0.5.9（commit `31983c1`）只改了 `target === undefined`（no-anchor）分支，删掉那一处 `showLocateNote`；`node === null` 的「锚点存在但消息不在已加载窗口 / 有界加载后仍找不到」分支、`degraded`（无回报轮续派降级）分支、`layout-preserved`（窄屏未显示会话面板）分支仍保留 `showLocateNote(...)+showLocateToast(...)`，所以 v0.5.13 上这类分支仍会顶部+底部双提示。不是后来改动带回来，而是上次只修了其中一条路径。
- **修复（仅 Client `src/client/round-locate.ts`）**：删除 `showLocateNote` 与 `noteEl/noteTimer/NOTE_MS`；所有分支只调用 `showLocateToast` 一次，全次操作最多存在 1 个 `data-role="round-locate-toast"`，不再创建 `data-role="round-locate-note"` / `.dshc-round-locate-note`：
  - 锚点存在但消息不在已加载窗口：toast「未能定位第 N 轮会话消息：请先在对话里加载更早消息（不会伪造回报）」；无回报轮降级锚点也未加载时 toast「未能定位第 N 轮续派记录：请先在对话里加载更早消息（不会伪造回报）」。**必要指引已并入唯一 toast**（不再在顶部重复）。
  - 无回报轮已定位同轮续派记录：toast「第 N 轮没有回报：已定位到同轮续派记录（标题）；不会伪造回报」，不再有顶部说明条。
  - 窄屏（<768）且未显示会话面板：toast「当前未显示会话面板；为保持当前布局未自动切换，请先打开会话面板（第 N 轮未定位）」——**指引仍保留在 toast**，仍不调用 selectPanel、不收起左右栏、不滚动、不伪造回报。此分支需要用户按指引打开会话面板；如希望该路径例外保留顶部说明条，请告知（默认统一只保留 toast）。
  - 无任何锚点：toast「第 N 轮没有可定位的回报锚点（不会伪造回报）」（v0.5.9 既有）；成功定位回报：toast「已定位第 N 轮回报（标题）」，无说明条。
- **测试**：`tests/client/harness/board-round-switch.mjs` 更新无回报降级 / 窄屏分支为「仅 1 条 toast、无 note」；新增截图分支回归「锚点存在但消息未加载 → 仅 1 条 toast（含请先在对话里加载更早消息 / 不会伪造回报），无顶部说明条，不滚动」，仍 50/50（合并同分支断言）；typecheck / 1283/1283 tests / build / verify-bundle / 全量 client harness / m23-e2e 32/32 PASS。
- 不改 Host、状态机、审批、API/SSE/DDL；不改 display 逻辑/高亮/布局保护。
