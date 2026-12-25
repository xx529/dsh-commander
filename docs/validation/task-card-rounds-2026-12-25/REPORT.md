# 待验收卡「轮次切换 / 点轮次文本定位回报 / 图标继续派发」验证记录（2026-12-25 · v0.5.7）

> 依据：`prototype/task-card-round-switch/`（verify 100/100）与用户 3 条反馈。
> 契约：`docs/architecture/task-card-rounds-contract-patch.md`。
> 只改 `packages/dsh-commander/**`、`docs/**`、`CHANGELOG.md`、`package.json`；未改生产其它代码、未改 DSH 本体。

## 1. 改动位置

### Host（每轮摘要 + 轮次锚点）

| 文件 | 改动 |
|---|---|
| `src/host/schema.ts` | 加法 `TaskRoundAnchor` / `TaskRecord.roundAnchors?` / `ROUND_ANCHOR_MAX=30` + 校验 |
| `src/host/query/task-rounds.ts`（新） | `buildTaskRoundsSummary`：review 卡每轮 `sessionId/sessionTitle/sessionMode/conclusionTags/startedAt/endedAt/acceptanceTotal/acceptanceEvidence/hasReport/reportPending/reportOutcome/anchor/fallbackAnchor` |
| `src/host/api/state.ts` | `TaskView.rounds?`；快照构建时按 task 分组 dispatches + 标题解析覆盖 dispatch sessionId；review 投影 rounds |
| `src/host/tasks/round-anchors.ts`（新） | 监听指挥官 `session/event` 的 `user/message`（带 `anchorKind/taskId/round` metadata）→ 写 `roundAnchors`（事务 + `tasks.put` 保留 version/updatedAt；同 round+kind 最新；≤30） |
| `src/host/index.ts` | 回报注入 source metadata `anchorKind='report'`、`taskId`、`round`；装配 anchor recorder；SSE `task.updated` 带 rounds |
| `src/host/tasks/actions.ts` | 续派请求注入 source metadata `anchorKind='continue'`、`taskId`、`round=当前+1` |
| `src/host/api/routes/handlers.ts` | `GET /commander/tasks/:id` 加法返回 `roundAnchors` |

### Client（轮次切换 / 文本定位 / 图标继续派发）

| 文件 | 改动 |
|---|---|
| `src/client/BoardPage.tsx` | 待验收卡 `‹ 第 N 轮 ›`（无菜单）；本地 `roundViews`；切轮联动 session 标题/关键词/时间/verdict；历史提示条 + 回到当前轮；轮次推进自动回最新；「第 N 轮」文本 = 原生 button → `locateRoundReport`；底部 `.dshc-board-card-icon[data-action=continue]` + tooltip；卡内 `BoardContinueComposer`（1000 字/计数/自动聚焦/Enter/Shift+Enter/Esc/空输入确认/取消保留草稿）；`pendingContinue` 等待行 |
| `src/client/round-locate.ts`（新） | 切主对话 → 按 `data-chat-node-key="13:input-message<id>"`（回退 `data-chat-turn`）找节点 → scrollIntoView + 高亮；有界加载更早消息；无回报同轮续派降级；无锚点只说明+toast「不会伪造回报」；模块级说明条/toast/高亮 |
| `src/client/store.ts` | 新 `continueTask`：POST `/continue`，只合并 `pendingContinue` + `refresh()`（不整行覆盖 taskSummary） |
| `src/client/index.tsx` / `BoardCardEntry.tsx` | 注入 `showConversation = layout.selectPanel('conversation')` 到主面板/右侧栏 BoardPage |
| `src/client/types.ts` | `TaskRoundSummaryView` / `TaskRoundAnchorView` / `TaskView.rounds?` / 详情 `roundAnchors?` / dispatch `sessionTitle?` |
| `src/client/locales.ts` | zh/en 同步新增 `board.round.*`、`board.continue.*` |
| `src/client/styles.ts` | `.dshc-round-switch/.dshc-round-step/.dshc-round-label/.dshc-round-hint/.dshc-round-empty`、`.dshc-board-continue*`、`[data-tip]::after`、`[data-continue-open]` 规则（不改既有 `.dshc-board-card-icon` 尺寸） |

### 测试 / 文档

- 新增 `tests/unit/task-rounds.test.ts`（5 条）、`tests/integration/task-rounds.test.ts`（3 条）、`tests/client/round-locate.test.ts`（2 条）、`tests/client/harness/board-round-switch.mjs`（47 checks，注册 run-harness）。
- `tests/integration/m3-actions.test.ts` 增补 report/continue 注入 metadata 断言。
- `docs/architecture/task-card-rounds-contract-patch.md`、`CHANGELOG.md` 0.5.7、本报告。
- 截图（jsdom 真实 bundle 渲染 HTML → Chrome 1440×900 截图）：
  - `assets/board-initial.png`（默认当前最新轮 `‹ 第 5 轮 ›`）
  - `assets/board-history-round4.png`（历史轮提示条 + 关键词/verdict/时间联动）
  - `assets/board-continue-composer.png`（卡内 composer + 同款操作图标行）

## 2. 验证结果

| 项 | 结果 |
|---|---|
| `pnpm --filter dsh-commander typecheck` | PASS（host + client） |
| `pnpm --filter dsh-commander test` | **1266/1266 PASS**（原 1256 + 新增 10；另 m3-actions 增补断言计入原文件） |
| `pnpm --filter dsh-commander build` | PASS（host / client / window） |
| `node tools/dev/verify-bundle.mjs packages/dsh-commander/lib/client.js dsh-commander` | PASS（`ok: true`，failed=[]） |
| 全量 client harness（`run-harness.mjs`，含新 `board-round-switch.mjs`） | PASS；新脚本 **47/47** |
| `node tests/e2e/m23-e2e.mjs` | **32/32 PASS**，0 FAIL，2 INFO（既有 UNVERIFIED） |

关键断言覆盖：
- 轮次控件只有 3 个 button，无 `aria-haspopup`/菜单；默认当前轮；非 review 卡不变；`‹ ›` 边界禁用。
- 切轮：session 标题、关键词、时间窗、verdict 换；当前轮仍 5；历史提示「正在看第 4 轮（历史）· 任务当前第 5 轮」+ 回到当前轮。
- 点文本：`showConversation` 调用；按锚点 key 找到节点并 `scrollIntoView` + 高亮 + toast；无回报同轮续派降级说明条含「不会伪造回报」；无锚点不滚动。
- 继续派发：纯图标同 class/SVG/aria/title/data-tip；composer 自动聚焦、1000 字、计数、空输入确认、取消/Esc 保留草稿、Shift+Enter 不提交、Enter 提交 `store.continueTask`；成功后收起清空；`pendingContinue` 等待行 + 不重开。
- 轮次推进（round+1）→ 自动回当前最新轮。
- Host：快照 rounds（review 有 / running 无）；锚点写入不改 version/updatedAt；continue 注入 metadata round=当前+1 → 下一轮 fallbackAnchor。

## 3. 设计说明 / 已知限制

- **图标规格**：原型独立 demo 手写的是 `.act` 24×22 / 13px / 1.5 描边 / 2px gap；生产既有相邻操作按钮是 `.dshc-board-card-icon` 22×20 / 14px / 1.8 描边 / 1px gap。本轮新按钮**直接复用生产既有 `.dshc-board-card-icon`**（同 class、同 SVG viewBox/尺寸/描边/颜色/间距），未为对齐 demo 数值去改其它列；`aria-label`/`title`/`data-tip` 与 hover/focus-visible tooltip 已补齐。
- **定位走 DOM 锚点**：DSH ChatView 目前不接受 `viewRequest` focus（只支持 tool-call/request），没有公开按消息滚动 API。本轮用 DSH 已渲染的 `data-chat-node-key` / `data-chat-turn` 属性（内部但稳定，已验证）+ 防御性降级；消息未加载时尝试 Chat「加载更早消息」按钮 ≤3 次。**最小 DSH 增强方案**：`ConversationFocusMap` 增加 `message:{messageId}` / `turn:{turn}`，Chat `accepts` 并消费 `viewRequest`，Client 改用 `uiConversation` viewRequest；Host 锚点数据结构不变。未改 DSH 本体。
- **旧记录/旧 Host 降级**：无 `rounds` → Client 回退旧静态轮次文本；无历史关键词 → 不渲染占位 chip（历史轮显示原因条）；无锚点 → 只说明条 + toast，不滚动、不伪造；无 `roundAnchors` → 正常读任务。
- **轮次切换仅 review 详细密度**：其它列（running/done 等）的轮次显示/操作不变；紧凑密度无身份行，不显示轮次切换。
- **锚点写入**不改 `task.version/updatedAt`（`tasks.put` 保留），避免与 `commander_task_report` 的 expectedRevision 冲突；使用 Host 事务写。`deliverContextMessage` 在无 live Agent 的旧宿主回退 `prompt` 时 source 退化为 user，此时不会记录锚点（降级为无锚点说明）。
- 未改验收状态机 / 审批逻辑 / 派发确认门禁；未新增表/SSE 事件/路由。

## 4. 发布与安装

（发布后补：commit / annotated tag / Release 资产与 SHA / desktop profile 安装状态 / 是否需要 ⌘Q 重开。）
