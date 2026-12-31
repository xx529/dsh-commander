# Changelog

## 0.5.61 — 2027-01-01

### 修复（任务卡「智能体」浮窗：已结算子 agent 全部显示「状态未知」—— task_mybr2b69dc439b 第 1 轮）

- **用户反馈**：「任务板对于子agent的状态为什么是有未知的状态，是不是bug？」附图为 Research 任务（task_mybq1dg77078a9）的「智能体」浮窗：6 个子 agent 全部「状态未知」+「无任务板任务」+ 委托说明。
- **根因**：Host `workingOf` 把 `agents.get(id)` 返回 `undefined`（未加载/已释放）当未知。DSH 的 live Agent 注册表只含存活 Agent（`AgentRegistry.get` 文档：no live agent → undefined），子 agent 回合结算后 `watchLocalSettlement` → `finishDisposal` → `handle.dispose()` 立刻移出注册表。DSH 官方 `list_agents` 对同一事实用 `agents.get(id)?.status === 'running' ? 'running' : 'inactive'`，并写明 inactive = 无执行中回合（不代表完成/失败）。另：根 `agentTeam.tasks=[]` → 这 6 个是普通 continuable subagent（不是 teammate），「无任务板任务」是正确预期。
- **现场证据**（只读）：Research 第 1 轮 `list_agents` 在 23:51:05（seq 853）报 5×`inactive` + codex-time `running`（23:51:19 结束）；6 个子会话 turn/end 全为 `completed`（23:45:16–23:51:19）；根 turn/end 23:57:52；截图 mtime 23:59:15 → 当时应为「6 空闲」。
- **修复**：`workingOf` 在 agents 服务可用时把 `agents.get` 返回空归为 `working:false`（空闲）；`status==='idle'` → false，`running` → true；只有无 agents 服务 / 读取抛错 / 状态非法才 undefined（状态未知）；diagnostic 行不判工作态。Client 与文案不变（`working:false` 已渲染「空闲」）。设计文档 §3.5 补 2027-01-01 口径修正。
- **测试**：单测 `session-members.test.ts` 新增「只有无 agents 服务/读取异常/状态非法才是未知；get 返回空归空闲」；集成 `session-members-host.test.ts` 新增真实 `GET /commander/state` 快照断言（running→true / 已释放→false / 读取抛错→缺省）。全量 **1541/1541 PASS**；typecheck / build / verify-bundle / `board-metric-tooltip.mjs` 109/109 / 全量 client harness PASS。详见 `docs/validation/subagent-unknown-status-2027-01-01/REPORT.md`。
- 发版与安装见 `docs/validation/release-v0.5.61-2027-01-01/REPORT.md`；安装返回 `restart-required`，需用户手动完全退出并重开 DSH 后 live 生效（未自动重启）。

## 0.5.60 — 2026-12-31

### 修复（任务卡 chip 悬停浮窗底色发灰、文字发虚 —— task_mybc7kfh05baac 第 1 轮）

- **用户反馈**：「在 dsh 内的任务卡 chip 悬停浮窗，这个底色和文字看着模糊掉了，不好看」；附图为模型 chip 的「会话模型」浮窗（deepseek-flash / tokfans-deepseek / High）底色发灰、文字发虚。
- **根因**：`.dshc-metric-tip` 与箭头 `::before` 底色用了 `--dsw-alias-bg-overlay`；DSH 深色主题里该 token 是 `#61666b` 中灰（浅色 `#e9ecf2`），而文字 `label-primary/secondary/tertiary` 按深色表面设计 → 深色下 label 2.72:1、secondary 3.85:1，11.5px 小字低对比看起来发虚。实测 `backdrop-filter/filter/text-shadow` 均为 none、opacity 1，**不是滤镜/半透明**。旧 harness 的近似 token 集缺 `--dsw-alias-bg-overlay`，fallback 到 `bg-layer-2` 把问题掩盖了。
- **修复**：底色/箭头改 DSH 弹出面板同源的实色表面 `--dsw-alias-bg-layer-2`（深色 `#2c2c2e` / 浅色 `#fff`）；label/kicker/note/agent 状态等提到 `label-secondary`、value 提到 `label-primary`；入场动画去掉 `scale(.992)` 只保留 140ms opacity 淡入。288px 宽度、位置/翻转、12px 圆角、hover/focus/Esc/热切换/滚动/ARIA/只读内容结构与设计层级全部不变；原 7 类 + 模型（第 8 类）共用同一 class 一并修复。
- **测试**：新增单测 1 条（样式 token / 无滤镜阴影 / 动画无 transform）；新增 `host-theme.mjs` 注入真实 DSH 宿主 token 到 Chrome harness（含 `bg-overlay=#61666b`），`board-metric-tooltip.mjs` 105 → **109/109**、`board-session-model.mjs` 49 → **52/52**（底色 alpha=1 / layer-2 值 / 无 backdrop-filter/filter/text-shadow / 稳定态 transform:none / 全部文本探针 ≥4.5:1）。typecheck PASS；全量单测/集成/client **1539/1539 PASS**；build / verify-bundle PASS；全量 client harness 50 脚本 PASS。
- 发布与安装见 `docs/validation/release-v0.5.60-2026-12-31/REPORT.md`；安装返回 `restart-required`，需用户手动完全退出并重开 DSH 后 live 生效（未自动重启）。详见 `docs/validation/task-card-metric-tooltip-contrast-2026-12-31/REPORT.md`。

## 0.5.59 — 2026-12-31

### 修复（第 2 轮：思考强度文案与输入框模型选择器统一）

- **用户反馈**：任务卡 chip 显示中文「高」，与 DSH 输入框模型选择器显示的 `deepseek-flash High` 不一致。
- **真实口径**（DSH 0.3.0-rc.5 `@deepseek-ai/dsh-client-ui-model-selection/src/client/ModelSelect.tsx:155-163`）：`effectiveEffort = reasoningEffort ?? reasoning.defaultEffort`，展示名 = `reasoning.efforts.find(id)?.name ?? effectiveEffort`，无档位才用 `effort.providerDefault`。`efforts[].name` 由 provider catalog 给出、**不本地化**（DeepSeek：`Off/Low/High/Max`；pi-ai：`Off/Minimal/Low/Medium/High/Xhigh/Max`）；`providerDefault` 在 zh/en 字典里都是字面量 `Default`。因此中文界面也显示 `High` / `Default`，未知 id 原样显示。
- **改动**：Host `TaskSessionModel` additive 新增 `reasoningEffortLabel`（`ctx.llm.resolveModelInfo()` 的 `reasoning` 元数据按上述公式解析；30s 缓存 / in-flight 去重 / 1s 超时，失败回退）；Client `reasoningEffortLabel()` 优先 Host label，否则按同一命名规则兜底（全 7 档 + 缺省 `Default` + 未知原样），chip、浮窗「思考强度」值与 aria-label 三处同步；删除 16 个本地化档位 key。其它 7 类浮窗与既有行为不变。
- **测试**：全量 **1538/1538 PASS**；`board-session-model.mjs` 39 → **49/49**（全档位/缺省/Host label 优先），`board-metric-tooltip.mjs` 105/105 回归；typecheck / build / verify-bundle / 全量 client harness 50 脚本 PASS。详见 `docs/validation/task-card-session-model-chip-effort-label-2026-12-31/REPORT.md`。
- 发布与安装见 `docs/validation/release-v0.5.59-2026-12-31/REPORT.md`；安装返回 `restart-required`，需用户手动完全退出并重开 DSH 后 live 生效（未自动重启）。

## 0.5.58 — 2026-12-31

### 新增（任务卡元信息行「会话模型 + 思考强度」chip，第 1 轮 task_myb1xh8o432ea8）

- **数据源（真实字段，additive）**：DSH 0.3.0-rc.5 的 `sessionProjections` → `modelSelection` 视图 `{ lastUsed, next }`（`next = pending ?? lastUsed`，与 DSH 模型选择器同口径）。Host 新增 `TaskView.sessionModel = { provider, providerName?, model, reasoningEffort? }`；`providerName` 来自 `ctx.llm.listProviders()` 的 `{ id, name }`，拿不到回退 provider id；`reasoningEffort` 缺省 = adapter 默认（不猜档位）。旧 Host / 无投影 / 投影 null / 无主会话 / 模型为空 → 缺省不显示，不造假。
- **Client**：第 8 个元信息 chip `data-metric="model"`（位于能力之后、优先级之前）：CPU 图标 + `模型 · 思考强度`（zh `deepseek-flash · 高` / en `deepseek-flash · High`；缺省 `默认` / `Default`，未知 id 原样）；模型 id 可 ellipsis，强度不截断、窄卡不溢出。复用 `MetricTooltip` 全套 hover/focus/Esc/热切换/翻转/键盘/无障碍；288px 浮窗显示 **会话模型 / 当前会话 / 供应商 / 模型 / 思考强度**；既有 7 类浮窗内容与行为不变，验收证据 chip 仍不悬停；中英文字典齐全。
- **Host 接线**：新增 `src/host/query/session-model.ts`（live `getProjections` + 冷缓存 `getProjectionsFromCache` + `session/event` 的 `model/selection` / `request/header` 刷新）；快照与 `task.updated` 附带 `sessionModel`；旧 Host additive 降级。
- **测试**：新增 `tests/unit/task-session-model.test.ts`、`tests/integration/session-model-host.test.ts`、客户端 model 单测、`tests/client/harness/board-session-model.mjs`（39 checks，真实 client + jsdom + Chrome 截图/几何）；全量 **1533/1533 PASS**，typecheck / build / verify-bundle PASS，`board-metric-tooltip.mjs` 105/105 回归，全量 client harness 50 脚本 PASS。详见 `docs/validation/task-card-session-model-chip-2026-12-31/REPORT.md`。
- 发布与安装见 `docs/validation/release-v0.5.58-2026-12-31/REPORT.md`；安装返回 `restart-required`，需用户手动完全退出并重开 DSH 后 live 生效（未自动重启）。

## 0.5.57 — 2026-12-31

### 修复（第 8 轮：优先级浮窗「档位」在 288px 内折行成孤字 —— P3）

- **实机验收发现**（`docs/validation/task-card-metric-tooltips-live-2026-12-31/REPORT.md` 问题 1 / P3）：0.5.56 的 288px 紧凑优先级浮窗里，「档位」值 `P0 紧急 > P1 高 > P2 普通 > P3 低` 折成两行，第二行只剩「低」。
- **根因**：行是固定 `78px + 10px gap` 的 grid，288px 浮窗的值列只有 174px；Chrome 实测中文档位全文 182px、英文 237px。
- **修复**：仅 priority 浮窗的行改为 `display:flex; flex-wrap:wrap; column-gap:10px; row-gap:2px`（label 自然宽 `flex:none`、value `flex:1 1 auto`）。中文 label 23 + gap 10 + value 182 = 215 ≤ 262 → 单行；英文 value 237 放不下剩余宽时整段换到下一行、占满 262 仍单行。**保持 288px、11.5px/17px、12px 圆角与全部 token 不变；不使用 nowrap 溢出/省略/截断**。
- **测试**：harness 新增 2 条 Chrome 断言（中文档位 `lines=1`、rowH 17、label/value 同行、无 ellipsis/overflow；英文 `lines=1`、整段换行）；单测新增 1 条（priority flex-wrap 规则、288px 未加宽、value 无省略/裁剪）；harness 由 97 → **105/105**（另补 Token 不完整 `≥`/`—`/缺失、12 分项 220px 滚动、智能体 working/idle/任务三态/混合 teammate 标签）。全量 **1523/1523**；typecheck / build / verify-bundle / 全量 client harness PASS。
- 发布与安装见 `docs/validation/release-v0.5.57-2026-12-31/REPORT.md`；仅 Client 样式改动，需重装 + 手动重启 DSH 后 live 才生效（未自行重启）。详见 `docs/validation/task-card-metric-tooltips-p3-priority-wrap-2026-12-31/REPORT.md`。

## 0.5.56 — 2026-12-31

### 新增（任务卡元信息 chip 悬停浮窗，第 6 轮按定稿设计实现）

- **范围**：任务卡元信息行 7 类 chip（运行时长 / 步数 / 本轮 Token / 上下文 / 智能体 / 能力 / 优先级）新增只读悬停浮窗；验收证据 chip 保留显示与点击，本轮不做悬停。
- **交互**：hover 350ms、focus 0ms、离开 120ms、已有浮窗热切换 80ms、同一时刻仅一个；Esc 关闭并保留 chip 焦点；焦点在 chip 时 ↑↓/PageUp/PageDown 滚动列表；浮窗 `role=tooltip`、无按钮/链接、不抢焦点、无 aria-live；打开时 chip 设 `aria-describedby`；7 类 chip 移除原生 `title` 并 `tabIndex=0`；默认下方 gap 8px、视口 12px 边距、放不下翻转上方、水平夹取 + 箭头跟随；resize/scroll 重定位，chip 出 DOM/视口关闭；running 时长每秒刷新、SSE 原地更新；触屏不模拟 hover。
- **本轮 Token**：chip 与浮窗可见值统一 M/B（§2.2：`0M` / `<0.01M` / M 2 位 / M 1 位 / B 2 位，half-up），精确原值只在 aria-label；浮窗 = 总计 + 主会话 + 子 agent/teammate 小计 + 逐名称分项；`roundTokensComplete=false` 时 `≥`、缺失行 `—`、缺 N 提示；旧 Host 只显示聚合，不造假名。
- **智能体**：总数 + 逐成员名称、工作中/空闲/状态未知、任务板任务（`in_progress→pending→completed` 首条 + `+N`、`已认领 · 未运行`、无任务时「无任务板任务」+「委托：label」）；working→idle→unknown 排序；列表 372px 滚动；旧 Host 无 `sessionAgents` 只显示总数 + teammate 计数。
- **能力**：一行一个 `{来源胶囊} → 6px → {12px 类型图标} → 6px → {名称}`；类型图标 MCP（官方标·绿）/ SKILL（book-open·品牌蓝）/ Plugin（wrench·紫罗兰）/ 未知（circle-help·灰），`role=img` + aria/title「类型：…」；顶部类型计数改为图标+数字；排序 MCP→SKILL→Plugin→未知、同类型名称 A→Z；不显示未启用/已启用/状态行；来源三值 全局/项目/外部（Plugin 恒外部）；旧任务无 `enabledItems` 只列 `enabled` 名称 + 「类型与来源暂不可用」。
- **Host 投影（加法字段）**：`CapabilityPlan.enabledItems` 派发快照（id/name/kind/source/origin/channel/hostInjected/toolCount）与 `capabilitySummary.enabled/enabledItems`；`TaskRoundRuntime.roundTokensByAgent`（仅后代本轮，目录顺序）；`TaskView.sessionAgents`（name/label/path/mode/teammate/working/tasks，ownerId 归属 + ownerName 唯一兜底，`agent/status` 监听 + 快照 refresh 兜底）。旧 Host / 旧任务缺省不破。
- **测试**：新增 `tests/client/metric-tooltip.test.ts`（26 条）与 `tests/client/harness/board-metric-tooltip.mjs`（97 checks，真实 `lib/client.js` + Chrome：hover/focus/Esc/翻转/滚动/浅色/英文/未知图标/SSE/触屏）；Host 单测追加 enabledItems / roundTokensByAgent / sessionAgents；旧 harness/单测适配 M/B 与无原生 title。typecheck PASS；全量 **1522/1522 PASS**；build / verify-bundle PASS；全量 client harness（49 脚本）PASS；隔离 `m1-e2e` 67/67、`m23-e2e` 32/32。
- 设计依据：`docs/design/task-card-metric-tooltips-2026-12-30.md`（第 5 轮定稿）+ 预览 README（06 系列）。详见 `docs/validation/task-card-metric-tooltips-2026-12-31/REPORT.md`；发布与 desktop 安装见 `docs/validation/release-v0.5.56-2026-12-31/REPORT.md`；安装后需手动完全退出并重开 DSH 生效。

## 0.5.55 — 2026-12-30

### 修复（任务卡评论区空态：detail 的 comments 被 `normalizeTaskDetail` 丢弃）

- **用户实测**：任务详情时间线有评论（`task_mya7ajja77b6a9`：「调研 MiniCPM-o 5.5 架构、实时推理与智能体设计」，round 1 的两条评论在任务 running 第 2 轮仍可见），任务卡评论区却显示「还没有评论，写下第一条吧。」。
- **根因**：`GET /commander/tasks/:id` 的响应里 `comments` 与 `timeline` 并列在**顶层**（`handleTaskGet`：`comments: task.comments ?? []`），`timeline` 已含评论投影（`mergeTaskTimeline`）所以 `TaskModal` 时间线能看到；但客户端 `normalizeTaskDetail` 的白名单只拷了 `timeline` 等字段，**漏了 `comments`** → `store.getTaskDetail` 返回的 `TaskDetailView.comments === undefined` → `CommentTray` 的 `detail.comments ?? []` 得 `[]` → 空态。与评论 round/status、任务的 running/round 2、缓存 key、SSE 都无关；`CommentTray` 不按轮次过滤。
- **修复**：`src/client/state.ts` 的 `normalizeTaskDetail` 增加 `comments: arrayOfRecords(record.comments)`（缺省/非法 → `[]`）。只改这一处生产逻辑；CommentTray / 其它 UI 行为、v0.5.52/v0.5.53 改动均未动。
- **测试**：新增真实夹具 `tests/client/fixtures/task-mya7ajja77b6a9-comments.json`（从只读 sqlite 快照取的 2 条真实评论：round 1 / status review；任务 running round 2）与 1 条 `normalizeTaskDetail` 回归单测；`tests/client/harness/board-comment-history.mjs` 的 mock `getTaskDetail` 改为**走真实 `normalizeTaskDetail`**（此前 mock 直接返回 `{ comments }`，掩盖了本 bug），新增「真实回归」场景 → **57/57**。全量单测 / 集成 / client **1478/1478 PASS**；typecheck、build、build:native、verify-bundle、全量 harness 通过；修复前后复现证据与真实任务截图见 `docs/validation/task-comment-history-detail-fix-2026-12-30/REPORT.md`。
- 发布与 desktop 安装见 `docs/validation/release-v0.5.55-2026-12-30/REPORT.md`；安装后需手动完全退出并重开 DSH 生效。

## 0.5.54 — 2026-12-30

### 新增（任务卡评论区历史评论：按已确认设计实现 + 用户两处调整）

- **评论区**：点详细卡评论图标 → 卡片底部展开完整评论区：头部「评论」+ 总数 pill（comments.length，含回复）+「收起」；历史列表在上、composer 固定在下。再点评论图标 = 收起（旧实现是 no-op）；取消 / Esc 收起并保留草稿；`CommentTray` 常驻挂载，重开仍保留草稿与已加载评论。
- **字段**：只用真实 `TaskComment` 字段 —— 头像/作者（你 / 指挥官）、第 N 轮 chip、`status` 与当前不同时的「评论时 · 状态」chip、`notifiedAt` 缺省时「未通知指挥官」警示、刚发送成功的短暂「已通知指挥官」；正文 11/17px；`parentId` 一级分组（缩进 + 竖线）；孤立 parentId 降级顶层不丢评论。不显示 requestId / commanderSessionId，不造已读/编辑/删除等不存在字段。
- **用户调整 A（移除两行小字）**：任务卡评论区不再渲染「评论只通知指挥官，不改状态、不自动派发」与「独立保存，不随时间线折叠」；`board.comment.persisted` 从 zh/en 字典删除，旧 `.dshc-board-comment-head` 样式清理；`board.comment.hint` 仍被 `TaskModal` 评论栏使用，key 保留（本轮按边界不改 TaskModal）。placeholder / 字数 / 发送 / 取消保留。
- **用户调整 B（日期）**：评论可见时间——当天 `HH:mm`（无日期）；非当天同年 `MM-DD HH:mm`；跨年 `YYYY-MM-DD HH:mm`；完整到秒 `YYYY-MM-DD HH:mm:ss` 保留在 `title` / `datetime` / `aria-label`。新增纯 helper `formatCommentTime` / `formatCommentFullTime`（`comment-history.ts`）与跨日 / 跨年边界单测。
- **取数**：看板快照 / SSE `task.updated` 的 task 行不含 comments；打开评论区时调 `GET /commander/tasks/:id`（`store.getTaskDetail`）取 `detail.comments`；`task.updatedAt` 变化 150ms 防抖重拉；发送成功后也用 detail 校准。空态一行、加载中 spinner、失败内联 warn + 重试（textarea 始终可用）。
- **交互**：发送中本地 pending 行（不落库、不计入 count）；成功：count +1、追加到列表末尾并滚到可见/高亮、清空并聚焦 textarea、评论区保持展开、toast；失败：移除 pending、保留草稿、toast。长评论未展开最多 5 行（`-webkit-line-clamp:5`），按实际 `scrollHeight` 判断是否给「展开全文」/「收起」。默认只显示最近 8 个讨论串；`更早的 N 条` 每次再加载 8 串并保持滚动锚点；`max-height: min(272px, 42vh)` 内部滚动。
- **新回复**：距底部 >24px 时只浮可点击 `↓ N 条新回复`（`button` + `aria-label`），不改 `scrollTop`；点击后（必要时先展开窗口把较早讨论串纳入）滚到新回复并聚焦/高亮。在底部且新回复属于最后一串 → 自动滚到可见并高亮，不弹 pill；`aria-live=polite` 只播报计数。
- **归档 / 取消**：`ArchivePane` 复用同一 `CommentTray`；归档列表行不含 comments → 打开时同样走 detail；用 store rev 当 SSE 刷新信号；真实归档评论显示「评论时 · 待验收 / 已验收」。
- **测试**：新增 `tests/client/comment-history.test.ts`（日期 / 分组 / 窗口 / i18n / 两行小字移除，11 项）+ `tests/client/harness/board-comment-history.mjs`（53/53，真实 `lib/client.js` + jsdom：打开、分组、日期、发送 pending/成功/失败、长文展开、分页、新回复 pill、空/错/重试、归档复用）；`card-layout.test.ts` 旧组件名断言改 `<CommentTray`。typecheck PASS；全量单测 / 集成 / client **1477/1477 PASS**；build / build:native / verify-bundle PASS；全量 client harness PASS（含新脚本）。实现后真实 Chrome 2× 截图见 `docs/validation/task-comment-history-2026-12-30/evidence/after-card-comment-history-2x.png`。
- 设计依据：`docs/design/task-comment-history-2026-12-30.md`。详见 `docs/validation/task-comment-history-2026-12-30/REPORT.md`。

## 0.5.53 — 2026-12-30

### 调整（任务卡详细↔紧凑切换按钮移到元信息行最后一个 chip 之后）

- **用户批注**：详细 / 紧凑切换按钮从任务卡标题行右上角移到指标胶囊行（`.dshc-card-metrics`）最后一个 chip 后面，紧接其后、同排对齐，UI 样式保持一致。
- **实现**：`BoardCardMetrics` 新增 `densityToggle` prop，在 `{metrics}` 之后同一 flex-wrap 容器内渲染；`BoardCardDensityToggle` 从 `.dshc-board-card-head` 移入 `.dshc-card-metrics` 作为最后一个子项。`.dshc-board-card-head` 去掉 `position:relative; padding-right:30px` 的按钮槽位（标题可用宽 +30px）；`.dshc-board-card-density-toggle` 去掉绝对定位，新增 `margin:-3px 0` 抵消 26px 对 20px 指标行的高度影响；26×26 / 圆角 6 / 14px 双箭头 / 透明边框与底色 / hover / focus-visible / 常态隐藏 / `hover:none` 常显 / `aria-label` / `aria-expanded` / `data-target-density` 全部保持原样。
- **换行 / 窄卡**：按钮参与 chip 行的 `flex-wrap`；同排时距末 chip 3px 且垂直居中，放不下时落到下一行左缘。≤208 容器 chip 19px、按钮所在行 20px（+1px）。1440 / 1024 / 明暗 / 强制 164·208·252 无重叠、无溢出、无裁剪；详细⇄紧凑逐卡 chip 数 / 换行 / 几何一致；点击切换仍为同一 DOM 节点、焦点保留、不打开明细。
- **测试**：typecheck PASS；全量单测 / 集成 / client **1466/1466 PASS**；build / verify-bundle PASS；全量 client harness PASS；新增 `board-density-toggle-chip.mjs` 32/32（含截图同款 42% / 11 / P2 / 10/10 review 卡 before/after 截图）；`board-density-unified.mjs` 30/30；`board-title-wrap.mjs` 的精确换行断言随标题宽 +30px 更新后 18/18。详见 `docs/validation/task-card-density-toggle-after-chip-2026-12-30/REPORT.md`。

## 0.5.52 — 2026-12-30

### 修复（任务卡标题被 `text-wrap: balance` 强制配平两行）

- **根因**：v0.5.28 `.dshc-board-card-title` 的 `text-wrap: balance`（修复前 `styles.ts:3895`）与基础规则 `-webkit-line-clamp: 2`（`styles.ts:922`）叠加，浏览器把标题配平成近似等长的两行——即使第一行后面还有可用宽度。用户截图「调研 dsh-commander 跨 / 实例的 Agent 协议与架构」即此；Chrome 实测 1440 两行 171.52/170.08px（可用 196.41px），1920 宽屏仍 171.52/170.08px（首行仅占 59%）。
- **修复**：删除该 `text-wrap: balance`（`styles.ts:3891-3898`），标题自然换行、首行尽量填满卡片可用宽度（已扣除右侧 30px 密度按钮槽）；保留 `-webkit-line-clamp: 2` + `overflow: hidden` + `overflow-wrap: anywhere` 的两行截断与超长省略号。只改共用标题规则，五列看板全部状态 + detailed/compact 共用样式 + 外来会话卡一次覆盖；TaskModal（`.dshc-dm-title`）与 ArchivePane（`h4`）从未使用 balance，未改；chip 行/轮次面板/结论标签/密度按钮几何零变化。
- **证据**：1440 目标卡首行 87% → 95%（行1 加入「实」）；1920 首行 59% → 96%；长标题仍 2 行 + 省略号、短标题仍单行；8 卡 × 5 组视口/密度 + 强制 164/208/252 窄卡 bbox 差异 0 条。
- **测试**：typecheck PASS；全量单测/集成/client **1466/1466 PASS**；build/build:native/verify-bundle PASS；新增真实 Chrome harness `board-title-wrap.mjs`（before 3/3、after 18/18）并纳入全量 client harness。详见 `docs/validation/task-card-title-wrap-2026-12-30/REPORT.md`。

## 0.5.51 — 2026-12-30

### 优化（指挥官运行中确认派发 → 当前回合下一个安全 step 即注入）

- **根因**：`deliverContextMessage` 对所有上下文注入一律 `agent.followup()`（DSH next-turn inbox）；指挥官 `Agent.status === 'running'` 时 `[dispatch-confirm]` 仍要等当前回合结束、下一轮才被 claim，确认后的派发延迟一整轮。
- **修复**：仅为 `injection:'dispatch-confirm'` 的上下文注入加 opt-in `steerWhileRunning`；live Agent `status === 'running'` 且宿主提供 `steer()` 时改用 `agent.steer()` 写入 next-step inbox，由当前回合下一个安全 step claim（不打断工具、不清空/覆盖 inbox、不 cancel）。消息仍由 `buildContextMessage()` 生成，`source.kind='commander-dispatch-confirm'` / `<system-reminder>` / `decisionId/taskId/target/previewTitle` 全同。
- **idle/能力降级**：`idle`、冷会话恢复、`status` 缺失或宿主无 `steer` → 保持既有 `agent.followup()`（开启新回合），行为不变。
- **竞态回退**：`steer` 抛错且未入队 → 回退 `agent.followup()`；已写入 `inbox.nextStep/nextTurn` 后抛错 → 视为已送达，不再 followup（不重复）；两者均失败 → `prompt_failed` 且不标记送达（同 `requestId` 可重试）。不使用 `inject()`（状态竞态到 idle 时会悬挂）。
- **边界不变**：确认卡协议/路由、`decisionId`/`confirmTarget` 校验、过期/取消/used 重放、任务状态机、评论/续派等其它注入语义、HTTP 响应字段均未改；仍需人点确认且模型带确认后的 `decisionId` 调 `commander_task_dispatch` 才真正派发。
- **验证**：typecheck PASS；全量单测/集成/client **1465/1465 PASS**；build/verify-bundle/build:native PASS；`m1-e2e.mjs` **67/67 PASS**（新增 S4：running 中注入，慢速回合与确认后回复 `slowTurn=16 doneTurn=16` 同一回合）。详见 `docs/validation/dispatch-confirm-next-step-2026-12-30/REPORT.md`。

## 0.5.50 — 2026-12-30

### 修复（任务评论上下文卡仍显示「收到执行请求」）

- **根因**：Client 注入预览标题桥 `collectInjectionTitles` 只接纳 `source.kind` 以 `commander-` 开头的节点；v0.5.48 按用户批注把评论 source kind 定为 `task-comment`，被桥过滤掉，DSH 的封闭 kind switch 回落到默认「收到执行请求」。
- **修复**：`collectInjectionTitles` 显式接纳 `task-comment`；仍按 Host 固化在 `source.previewTitle` 的「任务评论 · <任务标题>」改写 turn-trigger 卡片标题，不改宿主源码/系统配置。历史没有 `previewTitle` 的旧消息不回填。
- **测试**：`injection-titles` 单测覆盖 `task-comment` 映射与渲染标题非「收到执行请求」；真实 bundle harness 新增评论卡断言。
- **说明**：v0.5.49 已发布但未安装 desktop；v0.5.50 为含标题修复的最终版本。

## 0.5.49 — 2026-12-30

### 精简（评论回复参数收口 + review 独立继续派发入口移除）

- **工具签名**：`commander_comment_reply({ reply_to_commentId, text, requestId })`；去掉 `taskId`，`commentId` 按语义改名 `reply_to_commentId`。服务按该评论 id 全局唯一解析所属 taskId；缺失/非顶层用户评论/越权照旧拒绝，`requestId` 仍是持久幂等键。
- **旧参数**：缺少 `reply_to_commentId` 会被工具参数校验拒绝；额外携带旧 `taskId`/`commentId` 会在 execute 返回 `invalid_request`。不再保留旧签名兼容。
- **注入提示**：`[task-comment]` 给指挥官的调用示例改为 `commander_comment_reply(reply_to_commentId=…, text=…, requestId=…)`。
- **通知标题修复**：Client 预览标题桥此前只接纳 `commander-*` source.kind，`task-comment` 被漏掉，会话 turn-trigger 卡片回落 DSH 默认「收到执行请求」；现已显式接纳 `task-comment`，按 `source.previewTitle` 显示「任务评论 · <任务标题>」。历史无 `previewTitle` 的旧消息不回填。
- **UI 收口**：review 任务卡与详情 footer 不再渲染独立「继续派发」按钮/composer；仍保留通用「评论」入口。旧 `/continue` 后端、`pendingInstruction` 与 `[task-continue]` 处理保留给旧客户端/历史链接。
- **语义边界**：评论可承载「请继续派发下一轮 / 执行某任务」意图，指挥官推理后走既有 dispatch（仍需人工确认）；评论/回复本身仍不改状态/轮次/pendingInstruction，不自动派发/取消/recover/steer。
- **验证**：见 v0.5.49 验证与发布报告。

## 0.5.48 — 2026-12-30

### 新增（任务卡通用评论 + commander_comment_reply）

- **通用评论**：看板五列每张任务卡、详情弹窗、归档/取消卡均可评论；评论独立保存在 `TaskRecord.comments`，不进入有界 `timeline`，详情接口按 `comment` / `comment_reply` 投影展示，刷新/重开后仍在。
- **注入**：`POST /commander/tasks/:id/comments` 落库后经既有 `deliverContextMessage` 以 `[task-comment]` context 注入绑定的指挥官并触发推理；source kind、预览标题、正文标记统一 `task-comment`；正文隔离引用，不当确认/续派协议解析。
- **回复工具**：新增第 11 个工具 `commander_comment_reply({taskId,commentId,text,requestId})`；仅当前指挥官会话可调用，只能回复本任务顶层用户评论；持久幂等，只写回复与时间线投影，不改任务状态/轮次/pendingInstruction。
- **边界**：评论链路本身不派发/取消/recover/steer；旧 `/continue` 与 `[task-continue]` 保留兼容；未新增 comment-turn 硬门禁，模型自行调用其他工具仍受既有规则约束（dispatch 仍须人工确认）。
- **验证**：typecheck PASS；全量单测/集成/client 1454/1454；build PASS；全量 client harness 35 脚本 PASS（见 validation 报告）。

## 0.5.47 — 2026-12-30

### 返工（能力胶囊：能力面板同源星标 + 只显示已启用数）

- **用户反馈**：图标要使用侧边栏「能力面板」的星形；数字只需显示选择了多少（`4/190` → `4`），不要总数、斜杠、`disabledCount`。
- **图标**：`BoardMetricIcon kind="capability"` 改为与 `dsh-capability-settings` 侧边栏入口 `CapabilityPanelNavIcon`（`src/client/panel-entry.tsx:56-66`）同源的四角星 path（`viewBox 0 0 24 24`、`fill=currentColor`）；移除旧网格 rect 图标。
- **数字**：`boardCapabilityCountText(badge)` 只返回 `String(badge.enabled)`（`4/190` → `4`）。`no_capability_selected` 显示 `0`（tooltip 仍标明未选中能力）；degraded 0/0 维持 `—`；degraded 且 enabled>0 显示 enabled；无数据/none 隐藏。`capabilityNeeds` 仍不计入；Host / `capabilities` / `disabledCount` 未改。
- **文案**：tooltip/aria 改为 `能力 {count} · 派发时由能力面板自动启用的能力数量`，不再含总数/disabled。
- **验证**：typecheck PASS；全量单测/集成/client 1444/1444；build / build:native / verify-bundle PASS；全量 client harness 45 脚本 / 42 份汇总 / 2380 checks / 0 FAIL；density-unified 30/30、duration-width 408/408。
- **部署**：仅 Client 改动；安装 v0.5.47 后需手动完全退出并重开 DSH（不自动重启）。

## 0.5.46 — 2026-12-30

### 修复（任务卡元信息行补回能力数量）

- **根因**：`BoardCardMetrics` 从未渲染 capability；v0.5.28 起 footer 能力 span 只在 `noSelection` 时渲染，`applied` 态整卡看不到能力数量。数据并未丢失：Host `capabilitySummary()` 把 `capabilities.enabled.length` / `disabledCount` 投影为 `task.capability.enabledCount/disabledCount`（全状态卡可用）；不是宽度裁剪（`.dshc-card-metrics { flex-wrap: wrap }`）。
- **修复**：body 元信息行新增 `data-metric="capability"` 胶囊（网格图标 + `enabled/total`），位于 agents 之后、priority 之前；所有有 `task.capability` 数据的 status 都显示。无数据 / `none` / 非未选中非降级 0/0 隐藏；`no_capability_selected` 显示 `0/N`；degraded 且 0 数量显示 `—`。`capabilityNeeds` 是派发草稿提示，不计入。footer 旧 `.dshc-board-card-cap` 移除，避免重复（时间 / 轮次 / 操作条不变）。
- **示例**：running 卡 A（enabled 13、disabledCount 177）→ `13/190`；review 卡 B（enabled 23、disabledCount 161）→ `23/184`。
- **改动**：`packages/dsh-commander/src/client/BoardPage.tsx:394,450-459,496-504,626-648,2184,2288`；`src/client/board.ts:673-676`；`src/client/styles.ts:3962`；新增契约 `docs/architecture/board-card-capability-metric-patch.md`。
- **验证**：typecheck / 全量单测 1443/1443 / build / build:native / verify-bundle PASS；全量 client harness 45 脚本 / 42 份汇总 / 2380 checks / 0 FAIL（`board-density-unified.mjs` 30/30、`board-duration-width.mjs` 408/408）。
- **部署**：仅 Client 改动；安装 v0.5.46 后先硬刷新（⌘R），仍加载旧 Client 时再手动完全退出并重开 DSH（不自动重启）。

## 0.5.45 — 2026-12-30

### 优化（任务卡详细 / 紧凑统一：紧凑保留指标胶囊行 + 密度按钮统一锚点）

- **用户确认**：round2 设计稿（`docs/design/task-card-density-unification/round2/`）获批，按稿实现。
- **紧凑态 = 同一张详细卡收起正文**：紧凑渲染 **顶行（工作区 chip + 状态徽标）→ 标题（15/600/20，2 行 clamp，右侧密度按钮）→ 指标胶囊行（`.dshc-card-metrics`：时间 / 步数 / tokens / 上下文 / 优先级 / 待验收结论徽章）**；需求 / 会话（含未绑定会话）/ 待验收轮次与结论词面板 / 依赖条 / Timeline / 受阻原因 / 运行活动 / footer / hover 任务操作条 / 继续派发 composer 与 pending 行不渲染。删除旧紧凑专属样式（12.5/16 标题、9.5px chip、7px 内边距、5px 列间距）、`dshc-board-card-compact-workspace` 与 `BoardActivityCompact` 卡片路径；紧凑与详细共享 12px 内边距 / 6px gap / 10px 圆角 / 22px chip / 同一容器查询（≤208 标题 14/19）。
- **密度按钮统一锚点**：详细页脚 hover 操作条第一枚与紧凑右上浮钮 → 统一为**标题行右端**一个 26×26 按钮（`.dshc-board-card-head { position:relative; padding-right:30px }`，按钮 absolute `top:-3px; right:0; border-radius:6px`）→ 相对卡片外框 **right 13 / top 38 @1440**；1024 仍 right 13，top 38（单行顶行）/ 64（徽标换行 48px，4 卡）逐卡详细⇄紧凑相同（Δ=0）。同一个 DOM 节点，`aria-expanded` 随密度翻转、焦点保留；hover / :focus-visible / :focus-within 显现，`@media (hover:none)` 常显；aria-label「折叠为紧凑卡 / 展开为详细卡」不变。footer 操作条只保留任务动作（移除密度按钮与分隔线）。
- **状态徽标对齐恢复**：撤销 v1 的顶行按钮槽位 → 顶行 `padding-right` 归零；未读 / 待报 / 待确认 / 排队中徽标右缘回到无按钮基线 **13px**（v1 曾为 37px）。工作区 chip / flags 在两种密度都渲染；状态差异仍来自原有徽标、描边与列头。
- **实测（Chrome 生产构建，同一 8 卡 / 5 列夹具）**：1440 详细 198–325、**紧凑 101–121**（均值 118.5，详细 37–61% / 均值 51%）；1024 详细 215–351、**紧凑 118–144**。相对 v0.5.43 紧凑 51px 为 ×2.0–2.4（保留指标行 + 统一容器）。设计已接受的槽位代价：标题区 −30px（1440 226→196、1024 143→113），1440 仅 t-review-2 多折一行 245→265；1024 下部分两行标题多截断几个字。无横向溢出 / 胶囊重叠 / 裁剪（after 8 卡×1440/1024×两密度）。
- **验证**：typecheck PASS；全量单测/集成/client **1442/1442 PASS**；build / verify-bundle PASS；全量 client harness PASS（新增 `board-density-unified.mjs` **30/30** Chrome 几何；`board-density.mjs` 45/45 点击结构；`board-duration-width.mjs` 408/408 由并行计时任务报告）。before/after 截图与几何：`docs/validation/task-card-density-unification-2026-12-30/`。
- **部署**：仅 Client 改动（Host 未改；保留 v0.5.44 计时胶囊占位固定宽）；安装 v0.5.45 后**先硬刷新（⌘R）**；仍加载旧 Client 时再**手动完全退出重开 DSH**（不自动重启）。

## 0.5.44 — 2026-12-30

### 返工（任务卡计时胶囊按当前文本占位长度预设固定宽 + 数字左靠）

- **用户反馈（第 3 轮）**：v0.5.43 改成自然宽度后「现在又变成了右侧在抖动，你应该要根据当前 chip 内文本的占位长度，预设固定好 chip 的宽，里面会变的数字靠左」。
- **根因**：v0.5.43 的 `min-width:max-content` 让外宽仍直接由当前实际数字文本宽度决定；默认 `-apple-system` + `tabular-nums` 下同长数字恰好等宽，但宿主/回退字体不支持 tnum 或子像素有差时，同长度档的宽/右缘会随数字改变。Chrome 关闭 tnum 复现：v0.5.43 的 4/5/7/8/9 字符档右缘极差 1.87/1.90/9.32/11.19/2.01px（最大 11.19px）。v0.5.41 的 scaleX 已删除，不能恢复。
- **修复**：`board.ts:884-893` 新增 `durationWidthPlaceholder(text)`，把数字替换为当前字体实测最宽的占位数字 4（保留冒号、文本严格等长；`0:01→4:44`、`1:06:49→4:44:44`、`100:00:00→444:44:44`、任意更长小时自动下一档）。`BoardPage.tsx:21,452-462,473-479,512-520` 为计时值加 `data-duration-placeholder` 与内层 `.dshc-duration-value`；`styles.ts:4203-4250` 用 `inline-grid` 把隐藏 `::before { content:attr(data-duration-placeholder) }` 与实际文本同格叠放，胶囊宽只由等长占位决定；真实文本仍 10.5px/500/正常字形/`transform:none`，从图标右侧 17px 固定起点左对齐，无 scaleX、字号缩放、固定 px 宽、省略号或裁剪。
- **档位（默认字体 1440）**：4 字符 44.95px / 5 字符 51.80px / 7 字符 62.03px / 8 字符 68.89px / 9 字符 75.73px；同档 width/right 均恒定（spread 0）、首字 inset 17px，跨档才按预设值切换（如 59:59→1:00:00 51.80→62.03px、9:59:59→10:00:00 62.03→68.89px、99:59:59→100:00:00 68.89→75.73px）。关闭 tnum 的比例字体回退下 after 每档仍 spread 0（45.41/52.41/62.80/69.81/76.81px），before 同档宽/右缘则分别晃 1.87/1.90/9.32/11.19/2.01px。
- **验证**：typecheck PASS；全量单测/集成/client **1441/1441 PASS**；build / verify-bundle PASS（client 1,334,053B，window 1,210,809B）；全量 client harness **44 脚本 / 41 份汇总 / 2152 checks / 0 FAIL**，`board-duration-width.mjs` after **216/216**（20 时间值 × 24 场景，含 no-tnum 回退）、before 180/192；含并行设计 WIP（compact 指标行）的前瞻回归 408/408。无重叠/挤压/裁剪/溢出；同档内相邻胶囊不位移，跨档按既有 `flex-wrap` 最小必要让位。完整报告 `docs/validation/task-card-duration-preset-width-2026-12-30/REPORT.md`。
- **部署**：仅 Client 改动（Host 未改，未改 `formatRunDurationCompact`）；安装 v0.5.44 后**先硬刷新（⌘R）**，仍加载旧 Client 时再**手动完全退出并重开 DSH**（不自动重启）。

## 0.5.43 — 2026-12-29

### 返工（任务卡计时胶囊：撤销横向压字，改为自然宽度 + 数字左靠）

- **用户反馈**：v0.5.41 固定 5 字符槽 + `scaleX` 把 1:06:49 等小时格式压扁，用户明确否决；看板批注要求「胶囊里面的数字要往左靠……会少很多里面抖动的情况」，随后补充「数字多了，不要压缩数字啊，要胶囊的长度做自适应」。
- **方案变更**：完全移除 `durationTextFitScale`、`dshc-duration-slot/.dshc-duration-text` 内层 span、隐藏 `00:00` 占位、右对齐与 `scaleX`；计时值回归直接文本并由内容自然撑开。新增 v0.5.43 规则：计数值 `flex:none; min-width:max-content; overflow:visible; text-align:left; text-overflow:clip; white-space:nowrap` + `tabular-nums` + `tnum`；图标/字号/内边距/圆角/颜色/tooltip/aria/1s 刷新频率全部保留。数字从图标右侧固定 17px 处左对齐，宽度向右增长；1/2 等单字仍等宽。
- **布局**：沿用看板既有 `flex-wrap`；共享 `gap:3px`，相邻胶囊不压缩、不变形、不重叠。字符数增加时胶囊按自然宽变化（例如 1440：44.95→51.80→62.03→68.89→75.73px）；1:00:00 及以上在 1440 自然宽卡总宽超过 226.41px 时**只让末位 priority 按最小必要落到第二行**（无其它不必要换行；不靠缩字/改 padding 硬塞一行）；1024 与 164/196/220/252 窄卡行数按既有响应式规则保持稳定。
- **验证**：typecheck PASS；全量单测/集成/client **1441/1441 PASS**；`build` / `verify-bundle` PASS（client 1,332,182B）；全量 client harness **44 脚本 / 41 份汇总 / 2140 checks / 0 FAIL**，更新 `board-duration-width.mjs` 为 **204/204**（Chrome：15 个时间值 × 24 场景）。v0.5.42 before 同 harness 132/204（修复点：长时数字 `transform` 为 0.746761/0.640385/0.560536 压缩矩阵；after 全 `none`、font-size 10.5px/字重 500/字距 normal/stretch 100%）。after 1440 宽首个字符 inset 全部 17px（spread 0；before 17–23.84px spread 6.84px）；capsule 外宽 after 随字符数 44.95/51.80/62.03/68.89/75.73px（= 文字自然宽 + 21px 固定 chrome）；无重叠/裁剪/溢出。对照图与数据见 `docs/validation/task-card-duration-natural-width-2026-12-29/`。
- **部署**：仅 Client 改动（Host 未改；v0.5.42 筛选行视图切换保留）；安装 v0.5.43 后**先硬刷新（⌘R）**；仍加载旧 Client 时再**手动完全退出并重开 DSH**（不自动重启）。

## 0.5.42 — 2026-12-29

### 改进（「看板 / 回收站」视图切换移入筛选行最右侧）

- **用户反馈**：「把这个看板与回收站视图切换放到下面一行最右侧吧，怎么放合理你自己决定，这样可以省出那部分的空间，让更多的空间来观看任务板内容」。
- **最终布局**：删除顶部独占的 `.dshc-board-header` 一行（原 53px）；`.dshc-board-filters` 两种视图都渲染。看板视图 = 原筛选行：`筛选 ▾` + 搜索输入 + 右侧尾组 `清空筛选(有筛选时) / 详细·紧凑 / 看板·回收站`，**视图切换是尾组最后一项（最右）**；回收站视图共用同一行壳只保留右侧视图切换（看板专用筛选/搜索/密度不渲染），回收站自己的搜索/状态/工作区/月份筛选原样保留。视图切换沿用既有分段控件外观与计数徽标，压到 24px 行高与同排筛选/密度/清空同高；焦点用同一 key 的 tab 节点跨视图保留。
- **响应式**：≥560px 单行（搜索框 70–380px 弹性收缩，尾组不换行）；≤480px 尾组整组换到第 2 行右对齐（搜索第一行吃满）；≤330px 尾组内部可换行。新增 `.dshc-board-tab:focus-visible`；zh/en 新增 `board.tab.boardHint` / `board.tab.trashHint` hover 提示。
- **几何（Chrome 生产构建，48 场景 before/after）**：1440/1024（及 900–640）头部 53px→0、内容起点 y 94→41（−53px，−56.4%），900 高视口列区可视高 806→859（+53px，+6.6%）；560 也单行（旧版 2 行；−85px）；≤480 内容起点 158→73（−85px）；回收站 53→41（−12px）。48 场景重叠/溢出/裁剪 0。
- **验证**：typecheck PASS；全量单测/集成/client **1442/1442**（+5 `board-view-tabs.test.ts`）；`build` / `verify-bundle` PASS（client 1,335,023B）；全量 client harness **44 脚本 / 41 份汇总 / 2128 checks / 0 FAIL**，新 `board-view-tabs.mjs` **452/452**（jsdom 结构/焦点/回收站/密度/搜索 + Chrome 几何）。报告 `docs/validation/board-view-tabs-filter-row-2026-12-29/REPORT.md`。
- **部署**：仅 Client 改动（Host 未改）；安装 v0.5.42 后请**先硬刷新（⌘R）**；仍加载旧 Client 时再**手动完全退出重开 DSH**（不自动重启）。

## 0.5.41 — 2026-12-29

### 修复（任务卡计时胶囊宽度随数字变化抖动）

- **用户反馈**：「任务卡中，这个时间变动会导致胶囊时大时小，从而行会有抖动的视觉效果……例如 1 和 2，大小宽度不一样就影响了整个 chip」。
- **根因（真实源码 + Chrome 生产构建实测）**：`BoardPage.tsx` 的计时值由 `formatRunDurationCompact(elapsed)` 决定；`styles.ts` 的 `.dshc-card-metrics` 已有 `font-variant-numeric: tabular-nums` 且实测 0:01/0:02 同宽（44.95px），抖动不是 1/2 字形比例导致，而是**字符数随进位增加**：0:10→10:00 多一位、59:59→1:00:00 多一位数字并多一个冒号，把自适应宽度的胶囊撑宽；`.dshc-board-card-run` 的旧规则还允许 shrink/ellipsis。实测 v0.5.40 在 1440 宽卡的计时胶囊外宽 44.95→75.73px（极差 30.78px），steps 左缘 60.95→91.74px（极差 30.79px），1:00:00 时 priority 被挤到第二行。
- **修复**：`board.ts` 新增 `durationTextFitScale(text)`（≤5 字符即 m:ss 不缩放；更长的小时格式按规则/冒号数把字符压回 4.5 个数字位的固定槽位，右端为原点，对任意位数小时稳定）；`BoardPage.tsx` 给计时值加 `dshc-duration-slot > dshc-duration-text` 结构并写入内联 `scaleX`；`styles.ts` 用视觉隐藏的 `00:00` 伪元素把槽位固定为「4 位数字 + 1 冒号」宽（30:31 的宽度），数值右对齐、`tabular-nums` + `tnum`、`overflow: visible` / `text-overflow: clip`，覆盖旧的 shrink/ellipsis 规则。保留字号 10.5px、20/19px 高、padding 0 3px、radius 6/5px、颜色、图标、tooltip/aria 与 1s 刷新频率；不改 Host / 任务数据 / 轮次 / 计时格式。
- **验证**：typecheck PASS；全量单测/集成/client **1437/1437 PASS**（新增 `duration-capsule.test.ts` 5 条：数字序列/进位/1-2 等宽、缩放公式、JSX/CSS 契约）；`build` / `verify-bundle` PASS（client 1,331,890B，window 1,208,489B，native 未改）；全量 client harness **43 脚本 / 40 份汇总 / 1676 checks / 0 FAIL**，新 `board-duration-width.mjs` **192/192**（Chrome 真实布局：明暗 × 1440/1024 × detailed/compact × 自然宽+252/220/196/164 窄卡）。Chrome 修复后 14 个时间值在 1440 宽卡计时胶囊外宽均 **51.80px**（spread 0），steps 左缘均 67.80px（spread 0），无重叠/裁剪/溢出/动态折行；修复前同 harness 80/192（计时宽度 spread 30.78px，steps spread 30.79px）。对照图与完整数据见 `docs/validation/task-card-duration-capsule-width-2026-12-29/`。
- **部署**：仅 Client 侧改动（共享 bundle 重建，Host 未改）；安装 v0.5.41 后请**先硬刷新（⌘R）**；仍加载旧 Client 时再**手动完全退出并重开 DSH**（不自动重启）。

## 0.5.40 — 2026-12-29

### 修正（任务卡「本轮 token 用量」= 主会话 + 子 agent + teammate 合计）

- **用户口径**：任务卡当前轮使用 token 量不是只统计主会话，而是 = 当前主会话（session）本轮 token 用量 + 它的所有 subagent 与 teammate 本轮 token 用量总和；含嵌套子代理/teammate 链路，排除其他轮/历史累计，不重复计数。
- **Host 口径**（`query/task-runtime.ts`、`session/session-records.ts`）：
  - 新增 `readSessionLog`（`sessionQuery.readSession` 的 `SessionLogSnapshot` → `events + inheritedEventCount`）；同会话 token fold 抽成 `foldSessionRoundTokens`。
  - 新增可选取值字段：`runtime.roundTokensTotal`（合计）、`roundTokensComplete`、`roundTokensSubagents`、`roundTokensMissing`；`runtime.roundTokens` 仍是主会话本轮（旧 Client/旧契约不破坏）。
  - 后代枚举 = `ctx.subagents.listDescendants(rootSessionId)`（任意 depth、按 Session id 去重、排除根；DSH rc.5 中 teammate ⊆ continuable subagent，按并集每个会话只计一次）。每会话 `event.time >= roundStartAt` 过滤当前轮；`seq < inheritedEventCount` 的 fork 继承前缀排除（防父会话用量被拷贝重复计）。
  - 沿用既有本轮 token 口径（input + cacheRead + cacheWrite + output；同 turn+step 替换、`llm/retry-started` 清替换槽）与每会话 lastSeq 水位去重；不取会话累计 `tokenUsage` 投影。
  - 实时：`session/event` 把子会话 usage 事件路由到 running 任务，实时更新合计但不改主会话 steps/contextPct/activity；主会话或后代上的 `subagent/catalog` 触发整棵后代树重枚举并补读新后代日志；`ensure` 在清单不可枚举时重试。
  - 缺失降级：后代日志读不到或本轮 usage 样本无效 → `roundTokensComplete=false` + `roundTokensMissing`，合计只报已知下限；`subagents` 服务缺失/`listDescendants` 失败 → 清单未知、`complete=false`；无任何有效样本 → `roundTokensTotal` 缺省（不伪造 0）。
- **Client**（`BoardPage.tsx` / `locales.ts` / `types.ts`）：`roundTokensTotal ?? roundTokens` 显示；`complete=false` 显示 `≥` 前缀；tooltip 写明「主会话 + 子 agent + teammate 合计」（zh/en），部分缺失/清单不完整各有文案与缺失数；旧 Host 仍用旧「本轮已用」文案，不声称合计；保留 `contextWindowTokens` 后缀、上下文百分比、轮次标签与指标顺序/布局规则。
- **测试**：新增单测 10（合计/跨轮/嵌套/继承前缀/去重/部分缺失/未知清单/无样本/实时 catalog+子会话事件/缺失恢复）＋集成 3（snapshot/SSE/无 subagents 服务）＋Client 4＋新 harness `board-round-tokens.mjs`（22 checks）；Chrome 几何 720/720（明暗 × 1440/1024 × 自然+252/220/196/164）。typecheck PASS；全量单测 **1432/1432**；全量 client harness 见报告；build / verify-bundle PASS。
- **部署**：Host + Client 均改；安装 v0.5.40 后需用户**手动完全退出并重开 DSH** 生效（未自动重启）。

## 0.5.39 — 2026-12-29

### 新增（会话轮换新增「上下文用量阈值」条件）

- **用户需求**：会话轮换多一个条件——当前会话的上下文用量超过设定阈值就自动切换下一任；阈值要在配置界面可配置。
- **配置**（`commander.rotation` 加法式字段，旧配置行为不变）：`contextThresholdEnabled`（布尔，默认 **false**＝关闭）、`contextThresholdPct`（**上下文窗口百分比**，整数 **1–99**，默认 **80**；`pct >= 阈值` 触发，四舍五入、封顶 100）。`PUT /commander/config` 校验（非法值 400 + field）；`GET /commander/config` / `state.rotation` 回显；绑定/换任写回保留（`patchRotation`）。
- **口径**：复用 DSH `token-meter` 的 `contextPressure` 会话投影，与 DSH 会话 UI `contextOccupancy` 一致：`used = projectedTokens ?? pressureTokens`（优先 `projectedTokens`，压缩/替换后立即下降），分母 `contextWindow`，`pct = min(100, round(used / window * 100))`。任务卡既有 `sessionContext.pct`（只用 `pressureTokens`）口径未改；新增 `SessionContextTracker.getOccupancy()` 供轮换读取。
- **触发**：`periodDue || contextDue`（OR）；两者同时满足只换一次；仍在既有安全边界（指挥官 `turn/end`、投递前兜底、手动路由）执行，不新增定时器。`rotation.enabled=false` 时两条件都不生效；`force=true` 仍跳过条件判定。上下文触发跳过 `hasActivity`（覆盖绑定到已有高占用会话）；仅周期触发保留活动门槛。
- **稳健性**：判定在 `rotating` 单飞锁内；成功后新会话占用通常为空，不会重复触发；失败沿用 10 分钟退避；投影缺失/无窗口/读取抛错 → `contextDue=false`（非阻断，周期条件照常）；并发第二个请求仍 409 `rotation_busy`。`POST /commander/rotation` 成功响应追加加法字段 `trigger: period|context|both|forced`；`RotationView` 追加 `periodDue/contextDue/contextThresholdEnabled/contextThresholdPct/contextPct`，`due` 语义扩展为「任一条件满足」。
- **设置界面**：设置 →「会话轮换」→「轮换策略」卡片新增开关「上下文用量达到阈值时轮换」+「上下文用量阈值（%）」数字输入（1–99，默认 80，显示当前占用），头部摘要与校验错误同步；zh/en 文案同改。
- **测试**：typecheck PASS；全量单测/集成/client **1415/1415**（+16 新用例：配置解析/校验/持久化、投影 occupancy、客户端归一化、设置页源码/harness、超阈值触发、未超阈值、压缩后不触发、无窗口/抛错降级、与周期共存只换一次、并发单飞、失败退避）；`build` / `verify-bundle` PASS；全量 client harness **38 份汇总 / 1462 checks / 0 FAIL**（settings-v4 71/71，含上下文阈值交互/校验/save payload）。报告 `docs/validation/rotation-context-threshold-2026-12-29/REPORT.md`。
- **部署**：Host + Client 均改（新增/修改 `rotation/*`、`query/session-context.ts`、`schema.ts`、`api/*`、`SettingsSection.tsx`、`locales.ts` 等）；安装 v0.5.39 后需用户手动**完全退出并重开 DSH** 生效；未自动重启。

## 0.5.38 — 2026-12-29

### 修复（任务卡第 1 轮也显示轮次标签）

- **用户反馈**：「任务卡问题，先建任务，不派发 1. 为什么有些没有显示轮次」——「运行中」列三张卡里，`round=1` 的「实现会话自动继续与重复派发冲突治理方案B」右下没有轮次标签，`round=3` 的两张显示「第 3 轮」。
- **根因**：`BoardPage.tsx` footer 的轮次标签条件为 `!hasRoundSwitch && currentRoundNumber > 1`（v0.5.28 降噪），所以 `round=1` 不论状态一律隐藏；待验收 round-switch 卡由 `.dshc-round-well` 显示轮次，不受影响。任务当时 `round=1, status=running`。
- **修复**：footer 条件改为 `!hasRoundSwitch && hasRoundNumber`（`hasRoundNumber = roundNumber(task.round) !== '—'`）→ 有效轮次（含第 1 轮）在时间之后、能力计数之前的同一位置显示「第 1 轮」；无有效轮次仍隐藏（不显示「第 — 轮」）；待验收 round-switch 仍只由 `‹ 第 N 轮 ›` 控件显示。未改 Host、TaskView、任务数据/round 语义、i18n 与 CSS（沿用既有 `.dshc-round-metric`；hover/focus 淡出/底部操作条对齐规则已覆盖）。
- **验证**：typecheck PASS；全量单测 **1399/1399**；build / verify-bundle PASS（client 1,319,504 B / window 1,199,096 B）；全量 client harness **38 份汇总 / 1454 checks / 0 FAIL**（`board-unified-card` 34/34，覆盖 8 个 round=1 状态卡 footer 标签）；Chrome 生产构建 before/after 几何 **8676/8676**（48 场景 = detailed+compact × before+after × 明暗 × 1440 natural+252/220/196/164 + 1024 natural；before round=1 标签 0/96 → after 96/96；round≥2 36/36 不变；after 标签重叠 0、右缘/中线误差 0、hover/focus 高度变化 0、无溢出；有「未选中能力」计数时沿用 footer 换行，round=1 与 round≥2 行为一致）。对照图/证据 `docs/validation/task-card-round-label-2026-12-29/`。
- **部署**：仅 Client 改动（`src/client/BoardPage.tsx`；共享 bundle 重建）；安装 v0.5.38 后请用户手动硬刷新（⌘R）；仍加载旧 Client 时手动完全退出并重开 DSH；未自动重启。

## 0.5.37 — 2026-12-29

### 修复（自动继续与 commander 重复派发冲突：恢复中子态 + 派发单飞）

- **现场根因**：意外 error 回合 `turn/end` 同时被两方当"该继续"：commander 无条件 `running→review(+reportPending)` 并注入 `[session-reply] 本轮无文本回复`，指挥官 LLM 按提示词续派；`dsh-client-auto-continue` 0.24.1 同秒按 reason 排程 3s 后 `agent.followup("继续")`，并会把续跑消息 `prepend` 到 next-turn 队首，抢占已排队的 commander 第 N+1 轮 brief。两者互不可见（插件无 pending 查询；commander 只查 task.status）。2026-12-29 实测 task_my8g7bow5aa4b1 复现：16:33:46 turn1 error → 16:33:49 自动继续 → 16:35:08 续派 round2(queued) → 16:35:12 prepend 抢占 → turn3 被记成 round2 running，round2 brief 一直未消费。诊断报告：`docs/analysis/2026-12-29-auto-continue-dispatch-conflict.md`。
- **契约**：新增 `docs/architecture/auto-continue-recovery-contract-patch.md`（方案 B；九状态/五列/人验收权限不变；不改 DSH 宿主或第三方插件）。产品语义：**异常续跑归 auto-continue，commander 只负责正常收尾与人工下一轮**。
- **turn/end 分类（A）**：`trigger/turn-end.ts` 把 `error` / `max-tokens` / `no-visible-output` 与「有 assistant 活动但无可见 text」的 `completed` 判为可恢复；其余（可见文本 completed、无 assistant 活动、aborted、blocked）保持原 `running→review`。可恢复结束不再 `running→review`、不写 `reportPending`，改为 `running` 子态 `awaitingAutoContinue {since, sessionId, turn?, reason, claimedAt?}`（`TaskRecord` 加法字段，仅 running 有效；离开 running 的迁移自动清除），timeline 记「回合异常结束，等待自动继续（同一轮）」，round 不变。
- **不再诱发续派**：`createTurnReplyInjector` 对可恢复 turn/end 新增 skip `awaiting_auto_continue`，不再投递 `[session-reply] 本轮无文本回复`；正常可见完成仍同旧注入。
- **派发前权威门禁（A）**：新增 `dispatch/session-gate.ts`，firstCall 推荐候选确定后 + finishDispatch 写盘前对 attach 目标检查 `agent.status==='running'`（`session_busy`）与 `agent.inbox.nextTurn/nextStep` 非空（`session_queued`）；`mode=new` 跳过。忙碌/排队时不生成确认卡、不写 task。`commander_task_steer` 不变。
- **queued→running 归属（A）**：不再任意 `turn/start` 翻转。`handleWorkSessionEvent` 处理 `user/message`：`source.rpcId === 本轮 DispatchRecord.requestId` 才 `queued→running`；`turn/start` 在 session 事件能定位该 turn prompt 时要求 rpcId 匹配（旧记录 fallback brief 原文），auto-continue 的 `source.kind=plugin:…` prompt 取不到 → 保持 queued；完全读不到事件时保留旧兜底。`backfill`/`reconcile` 同样按当前 dispatch prompt 归属（无归属不补 running）。
- **同轮恢复认领（B）**：`agent/inbox/spliced` 插入 `source.kind='plugin:dsh-client-auto-continue'` 或对应 `user/message` → `awaitingAutoContinue.claimedAt`（同轮、不增 round）；随后 `turn/start` 清 `awaitingAutoContinue`（timeline「自动继续已接管，同轮继续运行」），成功 `completed`+可见输出才 review。订阅 `user/message`、`agent/inbox/spliced` 走既有 `session/event` 流。
- **watchdog + 通知（B）**：`createWorkStatusTracker` 新增 per-task watchdog（默认 120_000ms；可由 `watchdogMs` 覆盖），进入恢复中/每次 source 认领重排；到点若 `agent.status==='running'` 或 inbox 非空则重排，否则 `running→review + reportPending`（timeline「自动继续未接管…」）并投 `[task-auto-continue-exhausted]`（`tasks/recovery-exhausted-notice.ts`，source.kind `commander-task-auto-continue-exhausted`，背景同步、先问用户、**不自动重派**）。`session-reconcile` 跳过 `awaitingAutoContinue` 任务，避免抢先补 review。新增 preview label `task-auto-continue-exhausted`（`自动继续未接管`）。
- **单飞 / 确认卡失效（A+B）**：`createDispatchService` 增加 in-flight owner（`taskId:round`），并发确认同一 decision / 同轮派发只有一个进 `finishDispatch`，败者 `rejected code='dispatch_in_flight'`；owner 结束释放。进入恢复中或观察到 auto-continue inbox source → `dispatchService.invalidateTask(taskId)` 清 pending 确认并广播（旧卡点击 `decision_expired`）。派发 owner = `task.dispatchId`+`round`；prompt token = `requestId`。
- **UX**：`TaskView`/detail/taskSummary 加法字段 `awaitingAutoContinue`；看板 running 卡显示「恢复中」徽标（`board.card.recovering` 中英，data-tone=`recovering`，仅 `running && awaitingAutoContinue`；旧 Host 缺省不显示）。提示词新增 4b-1：恢复中不要重派、收到 `[task-auto-continue-exhausted]` 先问用户。
- **验证**：typecheck PASS；全量 **1398/1398**（+20 新用例：异常原因分类、inbox/skill 归属、watchdog/重排、单飞并发、确认卡失效、门禁三态、回放 seq81–121 等）；build / verify-bundle PASS（client 1,319,443 B / window 1,199,080 B）；全量 client harness **38 脚本 / 1454 checks / 0 FAIL**；e2e m1 **56/56**、m23 **32/32**、session-stopped **32/32**；`m23` 与回归全绿。报告与证据 `docs/validation/auto-continue-recovery-2026-12-29/`。
- **部署**：Host + Client 均改（新增 `lib/host/trigger/turn-end.js` / `dispatch/session-gate.js` / `tasks/recovery-exhausted-notice.js` 等）；安装 v0.5.37 后需用户手动**完全退出并重开 DSH** 生效；未自动重启。

## 0.5.36 — 2026-12-29

### 修复（运行中卡底部时间 = 当前轮开始时间；底部悬停操作条对齐）

- **用户反馈**：「运行中的左下方底部时间，应该是显示当前这一轮的开始时间」；截图 2「覆盖位置有偏移」（底部右侧悬停快捷操作组）。
- **时间根因**：`buildTaskView` 只对 `review` 投影 `roundStartedAt` / `roundEndedAt`；`queued` / `running` / `blocked` 没有字段，`BoardPage` 的 `cardTime` 回退到 `createdAt`，所以第 2 轮运行卡显示更早的创建时间。
- **时间修复**：`round-timing.ts` 抽出 `roundStartOf(task)`（当前轮 timeline 的 `dispatch|continue` 最新 `at`，无则 `createdAt`）；`buildTaskView` 对 queued/running/blocked 只投影 `roundStartedAt`（不投影 endedAt）；review 起止窗口、draft/proposed/done/cancelled/archived 及旧 Host 回退语义不变。Client `activeRoundStartOfCard(task)` → `formatBoardTime` 既有格式（今日 HH:mm / 日期）；`runtime.startedAt` 不使用。无 DDL / 无新持久化字段；续派 / 同轮重派后下一帧随 `task.updated` 更新。
- **偏移根因**：v0.5.28 把卡片 padding 改为 `12px`、footer 行高改为 `16px`（review `14px`），但 `.dshc-board-card-actions` 仍是旧布局的 `right:7px; bottom:4px`，锚点是卡片 padding-box（不是 footer 内容盒）：右缘比 footer 内容右缘多 **5px**、中线低 **6px**（footer 换行最大 16px）；hover 只淡出能力计数、没接管轮次标签；窄卡（196/164）与待验收卡（252 及以下）操作条与左时间重叠（before 240 个详态中 **104 个状态**重叠、合计 **50,510.88px²**）。
- **偏移修复**：actions 移入 `.dshc-board-card-foot` 末尾（composer 留在 footer 后）；footer `position:relative`，操作条 `right:0; top:calc(50% + 4px); transform:translateY(-50%)` 精确贴 footer 内容右缘/行中线；hover / focus-visible / focus-within / `[data-continue-open]` 显示操作条并淡出 `.dshc-round-metric` + 能力计数（`opacity:0` 保留占位，零高度跳动）；容器 ≤340px（review 长窗口）或 ≤200px 淡出左时间；≤165px 内容宽 18px 按钮 / gap 0 / sep 1px（7×18+3=129 ≤138，最窄 164 卡也放得下）；dim 逐子项规则保持 actions 不被 dim。
- **验证**：typecheck PASS；全量 **1378/1378**；build / verify-bundle PASS（client 1,318,289 B）；全量 client harness **41 脚本 / 38 份汇总 / 1454 checks / 0 FAIL**（board-round-time 49/49）；Chrome 生产 before/after 矩阵 **5412/5412**（48 场景 = detailed+compact × before+after × 明暗 × 1440 natural+强制252/220/196/164 + 1024 natural）；after 对齐最大偏差 0px、可见重叠 0、heightShift 0；像素探针 **72/72**（after 最大右缘误差 0.41px / 中线 0px）；continue-open **120/120**。对照图与证据 `docs/validation/task-card-round-time-footer-2026-12-29/`。
- **部署**：Host + Client 均改（`round-timing.ts` / `state.ts` / `BoardPage.tsx` / `board.ts` / `styles.ts` / `types.ts`）；安装 v0.5.36 后需用户手动**完全退出并重开 DSH** 生效，未自动重启。

## 0.5.35 — 2026-12-29

### 调整（任务卡成员计数合并为一枚「智能体 N」）

- **用户反馈**：「我这个对话只有 6个智能体，为什么这里显示了2个 6」——v0.5.34 同时显示 subagents 与 teammates 两枚胶囊，而 DSH rc.5 中 teammate ⊆ subagent，同一批人被数了两次。
- **改动**：`BoardCardMetrics` 只渲染**一枚** `data-metric="agents"` 胶囊：`agents-outline` 机器人线性图标 + **N = `sessionMembers.subagents`**（全部可达后代总数）；不再渲染 subagents / teammates 两枚，删除 `users-outline` 图标与对应 accent。`title`/`aria-label` 写明明细：中文「智能体 {n}：子 agent {n}，其中 teammate {teammates}」、英文 `Agents {n}: {n} subagents, including {teammates} teammates`；teammates=0 如实写 0；`subagents=0`、无数据、旧 Host 缺字段仍不显示。位置仍在 context 后、priority 前；不改 Host 字段、统计口径、刷新机制与其它指标顺序。
- **验证**：typecheck PASS；全量 **1373/1373**；build / verify-bundle PASS（client 1,312,821 B）；client harness **41 脚本 / 1447 checks**；Chrome before/after 几何 **1152/1152**（24 场景：明暗 × 1440/1024 × 自然 + 1440 强制 252/220/196/164，9 卡）；before 4 卡 2 枚 + 3 卡 1 枚 = 11 枚 → after 6 卡各 1 枚 = 6 枚（有成员数据卡每卡恰 1 枚；0/旧 Host 0 枚）；12 张前后截图。
- **部署**：仅 Client 侧改动（`lib/client.js` / 共享 locale 的 `lib/window.js` 重建，Host / native 未改）；安装 v0.5.35 后请手动硬刷新（⌘R），仍加载旧 Client 时手动完全退出重开 DSH；未自动重启。

## 0.5.34 — 2026-12-29

### 新增（任务卡显示主会话的子 agent / teammate 数）

- **用户反馈**：「dsh-commander 任务卡中，还需要显示这个 session 有多少个子 agent 或者 agent team 的 teammate」；「展示还要保持 ICON + 数量 这样来展示，ICON找能够表达是agent意思的图标」。
- **Host 只读计数**：新增 `src/host/query/session-members.ts` —— 对任务 `primarySessionId`（根 session）调用 DSH 0.3.0-rc.5 `ctx.subagents.listDescendants(root)`（只读 live/cached `subagentCatalog` 投影，不加载 Agent、不启动 turn），并读 `agentTeam` 投影 `enabled`。`TaskView.sessionMembers = { subagents, teammates }` 加法字段（旧 Host 缺省 → 不显示）。
  - **subagents** = 根的可达 subagent 后代（排除根自身；全 depth 含孙级；`continuable` / `one-shot` / `external` / `unknown`；按 Session id 去重；历史累计，不分 active）。
  - **teammates** = 根 Team 开启（`agentTeam.enabled === true`）时上述后代里的 **continuable** teammate（`list_agents` / Team task member 都只认 continuable；排除根 Lead）。DSH rc.5 没有独立 teammate 实体，`teammate ⊆ subagent`、两者可重叠；Team 关闭 → 0。旧 `team/member` 历史名册不参与计数。
  - snapshot 与 `sessionContext` 同批刷新；订阅 `subagent/catalog`、`team/mode`、`team/task` 事件，微任务后刷新受影响根，值变化推整行 `task.updated`。缺失 `subagents` 服务 / 读取失败 → 字段缺省，不猜 0。
- **Client**：`BoardCardMetrics` 在 context 与 priority 之间按既有 tint 胶囊规范渲染两枚 **icon + 数量** 指标（不写文字标签，`title`/`aria-label` 说明「本会话的子 agent：N 个」「本会话 Agent Teams 的 teammate：N 个」）：`subagents` 用 DSH primitives 的 `agents-outline` 机器人线性图标，`teammates` 用 `users-outline` 双成员线性图标（10px、`.dshc-card-metric-icon` 居中 wrapper，与 v0.5.29 一致）。0 / 缺省 / 无主会话 / 历史轮不渲染；字段更新实时重绘；沿用 flex-wrap 与窄卡容器查询，无新布局规则。
- **验证**：typecheck PASS；全量 **1373/1373**；build / verify-bundle PASS（client 1,314,644 B / window 1,195,173 B）；全量 client harness **41 脚本 / 1445/1445 checks**；Chrome 生产构建几何 **924/924**（明暗 × 1440/1024 × 自然 + 强制 252/220/196/164，8 卡/场景）；真实数据只读核对 **6/6**（live 任务 693 个带主会话，21 个有 subagent：19 subagent-only + 2 both；样本 14/14、1/0、3/0、0/0；含孙级样本 7/7 depth 1–2，均与原始日志一致）。
- **部署**：Host + Client 均改（新增 `lib/host/query/session-members.js`）；安装 v0.5.34 后需用户手动 **⌘Q 完全退出并重开 DSH**；未自动重启。

## 0.5.33 — 2026-12-29

### 修复（任务卡工作区色轨圆角贴合卡片边缘）

- **用户反馈**：「任务卡的轨道颜色条，轨道条的弧度没有顺延任务卡的边缘，现在好像突出来的一样」。截图里「上传companion-life-ui到robot并启动」的紫色工作区色轨在左上/左下角露出自己的端头，没有沿卡片圆角收弧。
- **根因**：`packages/dsh-commander/src/client/styles.ts:891` 的 `.dshc-board-card::before` 原先用 3px 宽的盒子配 `border-radius: 10px 0 0 10px`。CSS 在盒子宽度不足时会按比例把圆角钳成约 3px 半径，色轨的外弧因此与卡片 10px 外弧不重合，在卡角处外突（`getComputedStyle` 仍报 10px，实际绘制半径已被钳制）。
- **修复**：色轨盒改为铺满卡片（`inset: -1px 0 -1px -1px`）并 `border-radius: inherit`（几何跟随卡片圆角），再用 `mask-image: linear-gradient(90deg, #000 0 3px, transparent 3px)`（含 `-webkit-` 前缀）只保留左缘 3px；色轨仍是绝对定位、不参与盒模型的 ::before，没有给卡片本体加 `overflow` / `clip-path` / `mask`。未改 header 中性底、布局、尺寸、圆角、文案、工作区色分配与工作区 chip。
- **测试**：`board-workspace-tone.test.ts`、`board-styles.test.ts` 更新并新增断言（轨道铺满+继承圆角+mask 只留 3px、旧 3px 宽盒/硬编码 10px 圆角不得回归、卡片本体无裁剪）；typecheck PASS；全量 **1362/1362**；build / verify-bundle PASS；全量 client harness 40 脚本 PASS。
- **验证**：真实生产构建（`lib/client.js` 内嵌 CSS）+ Chrome 24 场景矩阵（明/暗 × detailed/compact × 自然 1440/1024 + 强制窄卡 252/220/196/164）× 7 状态 × 4 工作区色 = 168 卡例：修复前 168/168 卡有外突（4712 个 ≥50% 覆盖率外突像素、最大外突 3.04px）→ 修复后 **0 卡 / 0 像素**；中段轨道宽度 3.0px、直边段无缺行、上下角弧均可见色轨。卡片几何/文本逐项一致，前后屏差只在左缘色轨带（带外 5px 为 ΔRGB≤1 的浏览器渲染噪声；Δ>16 的可见变化 0）。24 组 hover/focus/pending-dispatch/filter-match/anchor/card-dim 交互态同样 0 外突，动作区与前后一致、卡片无裁剪。对照图与原始证据：`docs/validation/task-card-rail-corner-2026-12-29/`。
- **部署**：仅 Client 样式改动（`src/client/styles.ts`）；`lib/client.js` / `lib/window.js` 重新构建，Host / native 未改。安装 v0.5.33 后需用户手动硬刷新（⌘R），仍加载旧 Client 时再手动完全退出重开 DSH；未自动重启。

## 0.5.32 — 2026-12-29

### 修复（外壳作答/审批后应用内仍残留待操作卡）

- **用户反馈**：在 dsh-commander 外壳界面作答（截图：答案气泡「紧急 P0 / 高 P1 / 普通 P2 / 低 P3（推荐）」已提交）或审批后，DSH 应用内同一张问题卡（选项 + 跳过/提交）或审批卡仍在，模型已经继续推理；问答与审批都有此问题。
- **根因**：桥为了双处显示在 `next()` 后与壳答案 `Promise.race`。壳先答时整体 waterfall 已返回，但 `next()` 交给 `api-remotes` 的转发事件仍挂在 `typertGateway.pendingRemoteEvents`，没有任何结算通知。DSH gateway 只在 `request.signal` abort 时向页内 Client 发 `cancel` 帧（`dsh-api-gateway/src/index.ts:643-667,728-739`）；客户端 `PendingApproval` / `PendingQuestion` 只在本地作答或收到 cancel/abort 时结束（`dsh-client-ui-approval/src/client/contract/slots.ts:128-133,173-176`、`dsh-client-ui-user-questions/src/client/contract/slots.ts:187-199,420-427`）。Cordis waterfall 没有「另一应答者已结算」的广播 API，桥也没有撤回下游 → 页内卡片永久停在 pending。默认 `ask_user_question` 是 legacy 阻塞式（不带 `wait.callId`），也不在 `userQuestions` 的 timed projection 里，projection 的 reconcile 帮不上它。
- **修复**：新增 `packages/dsh-commander/src/host/native/downstream-signal.ts` —— 在调用 `next()` 前把 `request.signal` 原地换成桥可控的 signal（调用方原 signal 的 abort 照常透传；race 结束 `finally` 恢复原值）。壳先结算时 `question-bridge.ts:167-175` / `approval-bridge.ts:106-114` 在发 `native.*.resolved` 前 `withdraw()`（abort 下游 signal）→ gateway `cancelRemoteEvent` → 页内 Client 收 cancel → `PendingQuestion` / `PendingApproval` 被 abort 关闭。页内先答时不 abort 下游；重复 `resolve` 仍返回 `null` / `false`；request 只读挂接失败只 warn 并退回旧行为。顺带清理 finally / abort 路径漏掉的 10 分钟 reminder 定时器。
- **验证**：`tests/unit/native-question.test.ts`（+5）与 `tests/unit/native-approval.test.ts`（+4）覆盖：壳先答撤回下游 signal、页内先答不撤回、双方都答时先答者胜且只发一次 resolved、调用方 abort 透传、只读 request 降级；新增 `tests/unit/native-bridge-gateway-sim.test.ts`（按 DSH gateway 契约仿真：修复前 pendingRemoteEvent=1、卡片未关 → 修复后 0 / closed=true，问答 + 审批 + 页内先答不误撤）；修复前后对照脚本 `docs/validation/shell-resolve-ghost-card-2026-12-29/evidence/before-after-gateway-sim.mjs` BEFORE/AFTER PASS；全量 **1362/1362** PASS（1350 baseline + 12 new）；typecheck PASS；build / verify-bundle PASS；全量 client harness PASS。
- **部署**：Host 改动（新增 `lib/host/native/downstream-signal.js`，改 `question-bridge.js` / `approval-bridge.js`）；Client / Window / native 未改。安装 v0.5.32 后需用户手动完全退出并重开 DSH 生效（未自动重启）。

## 0.5.31 — 2026-12-29

### 调整（优先级改 P 级表达 + 去掉旗帜图标）

- **用户反馈**：「High，low，normal 用 P0, P1, P2 这个表达方式吧，旗子的ICON就可以不需要了」。已确认映射：`urgent→P0`、`high→P1`、`normal→P2`、`low→P3`，P0 最高。
- **文案**：中英文 locale 的 `board.priority.*` 统一改为 `P0/P1/P2/P3`，覆盖卡片指标带、tooltip（中文「优先级：P1」/英文「Priority: P1」）、筛选/排序选项、任务详情/表单/菜单；内部枚举 `low/normal/high/urgent` 与 `data-priority` / 排序/筛选语义不变。
- **图标**：删除 `BoardMetricIcon` 的 priority/旗帜分支；`BoardMetric.icon` 改为可选，priority 指标不再渲染 `.dshc-card-metric-icon` / SVG，仅保留 `BoardMetric` 文本（P0–P3）。其它指标（时间/步数/tokens/上下文/verdict）的图标与 v0.5.29 居中 wrapper 不变。优先级的语义色仍由 `data-level` 决定（P0/urgent 红、P1/high 琥珀、P2/normal、P3/low 中性），胶囊高度/圆角/padding/gap 不变。
- **验证**：typecheck PASS；全量 **1350/1350**（干净 worktree）；build / verify-bundle PASS；client 1,310,239 B / window 1,191,727 B / native 未改；全量 client harness 40 脚本 PASS（37 份汇总 **1430/1430** checks）；Chrome 几何暗/亮 × 252/220/196/164 卡宽 **80/80 PASS**（P 级映射、四档齐备、无 priority SVG/wrapper、其它指标 icon 仍在、无横向溢出、priority 值盒中心偏移 0.0px）；1x 像素墨迹中心 -0.5px（允许 ±0.5px）。
- **呈现**：review 指标仍为 `25% | P1 | 5/5`；P 级比英文短，1440 下 running 卡从 281→258px（P2 不再触发优先级折行）；164–252、1440/1024 明暗均无溢出。
- **部署**：仅 Client 半改动（`lib/client.js` / `lib/window.js` 更新，Host / native 未改）；安装 v0.5.31 后需用户手动刷新（⌘R）或重启 DSH 生效（未自动重启）。

## 0.5.30 — 2026-12-29

### 调整（待验收证据 chip 进标题下指标带 + 优先级英文显示）

- **用户反馈**：「待验收状态这个关于证据的统计chip也放到标题下那个提议的位置」；并追加「优先级，用英文吧，Low， High， Normal 这样之类的映射」。截图红框为待验收 `✓ 5/5` 右上角 chip、指标带优先级 `高`。
- **verdict 迁移**：review 的结论证据徽章（`conclusionVerdictOf` 的 `/5`、证据齐全/不足、部分交付、空等现有状态与语义色）从顶行 `.dshc-board-card-flags` 移到标题下 `BoardCardMetrics`；作为 `[data-metric="verdict"]` tint 胶囊，使用同一 20px / 6px 圆角 / 10px 图标 / 10.5px 文本规范；图标仍在 `.dshc-card-metric-icon` 居中 wrapper 内；保留原生 button、`data-tone`、aria-label、点击/键盘开详情的交互。顶行与 review panel 不再显示 verdict；review panel 的轮次切换与结论关键词不变。
- **优先级英文映射**：中文与英文界面统一显示 `Low / Normal / High / Urgent`（覆盖卡片指标带、tooltip / aria-label、筛选/排序选项、任务详情/表单/菜单）；内部枚举 `low/normal/high/urgent`、筛选与排序语义、图标与语义色（Low/Normal 中性、High 琥珀、Urgent 红）、胶囊尺寸/对齐/布局全部不变。英文变长后仍沿用 nowrap 胶囊，164–252 卡宽自然折行、不溢出。
- **测试**：新增 `board-metrics` verdict 迁移/样式断言；更新 `board-styles` verdict 指标样式、`locales.test` 四档英文映射、`board-unified-card` flags 计数/指标位置/英文优先级、`board-conclusion-tags` verdict 位置、`interact` 中文界面 Normal；新增待验收卡真实夹具与 Chrome 几何 48/48（含 164–252 卡宽与英文优先级）。
- **验证**：typecheck PASS；全量 **1349/1349**；build / verify-bundle PASS；client 1,310,807 B / window 1,192,165 B / native 未改；全量 client harness 40 脚本 PASS（37 份汇总 **1430/1430** checks）；1440/1024 × 明暗截图及 164–252 几何均无横向溢出；verdict 仅在 `.dshc-card-metrics`，review panel/顶行不重复。证据见 `docs/validation/board-verdict-metrics-2026-12-29/`。
- **部署**：仅 Client 半改动（`lib/client.js` / `lib/window.js` 更新，Host / native 未改）；安装 v0.5.30 后需用户手动刷新（⌘R）或重启 DSH 生效（未自动重启）。

## 0.5.29 — 2026-12-29

### 修复（指标胶囊：图标与文字/数字垂直居中）

- **用户反馈**：「icon 和 文本或者数字要居中对齐」；截图红框为受阻 `3% + 低`、待验收 `71% + 高`。
- **根因**：`.dshc-card-metric-icon` 作为 flex item 被块化后是 16px 行盒，内部 SVG 仍是 `display:inline`、按基线排版；10px 图标因此比 16px 文字行盒中心高 1px（Chrome 几何 52 个样本全部 `-1.0px`；1x 截图像素墨迹中心平均偏 1.058px、最大 1.5px）。
- **修复**：仅补图标 wrapper 的居中盒：`flex:none; display:inline-flex; align-items:center; justify-content:center; width:10px; height:10px; line-height:0`，SVG 改 `display:block`。不改胶囊高度/圆角/颜色/图标语义/指标带位置/间距。覆盖时间、步数、tokens 堆叠令牌、上下文圆环、优先级旗帜五类指标。
- **验证**：Chrome 几何 1440/1024 × 明/暗 × 5 指标共 52 个样本，图标中心 − 文字行盒中心 **0.00px**（修复前全部 -1.00px）；1x 截图像素墨迹中心最大 **0.5px**、平均 **0.173px**（修复前最大 1.5px、平均 1.058px）；164–252 卡宽几何 **40/40 PASS**、无横向溢出；新增 `board-metrics` 样式断言与 harness wrapper 断言。
- **验证数字**：typecheck PASS；全量 **1348/1348**；build / verify-bundle PASS；client 1,310,043 B / window 1,191,402 B；全量 client harness 40 脚本 PASS（37 份汇总 **1430/1430** checks）。证据见 `docs/validation/board-metric-align-2026-12-29/`。
- **部署**：仅 Client 半改动（`lib/client.js` / `lib/window.js` 更新，Host / native 未改）；安装 v0.5.29 后需用户手动刷新（⌘R）或重启 DSH 生效（未自动重启）。

## 0.5.28 — 2026-12-29

### 调整（任务看板视觉与排版：第 4 轮效果图落地）

- **字阶/间距/容器**：详细卡标题 15/600/20（`text-wrap: balance`），需求/会话 12/500/18，指标 11px/500/16；卡片 padding 12、gap 6；顶栏统一 22px；底栏 padding-top 8。卡片圆角保持 10，控件/工作区 chip/Timeline 圆角 6。窄卡（≤208px）标题降为 14/19、身份 11/17、指标 10.5。
- **body 指标带**：标题下方新增统一 tint 胶囊行，含时钟+运行时长（中性）、列表+步数（蓝；只显示数字，无“步”）、**三层堆叠令牌/硬币圆柱 SVG + tokens 数量 `414k`（琥珀；不是百分比，不用闪电）**、上下文圆环+百分比（绿/琥珀/红，50/80 为界）、优先级旗帜+等级文字（低/普通中性，高琥珀，紧急红）。胶囊高 20、圆角 6、padding 0 3、gap 3、图标 10、文本 10.5/500/16，背景 accent 7%、描边 accent 16% + border-l1、数字 accent 62% + label-primary，tabular-nums；1024 下自动折行。数据直接取 `runtime.roundTokens` / `runtime.contextWindowTokens`；无数据的项不渲染。
- **优先级归位**：从需求行右侧移除，改入指标带；tooltip 为“优先级：高”。`低/普通/高/紧急` 分别用 label-tertiary / label-secondary / state-warn-primary / state-error-primary。
- **工作区胶囊恢复主题色**：使用 `--dshc-ws-bg` / `--dshc-ws-fg` / `--dshc-ws-bd` 淡底、文字、图标与描边；保留 3px 左轨。无工作区显示 `未关联工作区` 纯文本；未知工作区仍为中性 + tooltip。
- **待验收 review panel**：轮次切换与结论关键词合并到同一个 `dshc-review-panel`（浅底 3%、1px 10% 描边、8px 圆角、6×8 内边距），上半区轮次/hairline、下半区关键词；保留 tone 图标、当前标记与右上 verdict。默认隐藏第 1 轮、普通优先级、正常能力计数；底栏只留任务时间/待验收时间窗与“未选中能力”计数。
- **工具栏/空态**：搜索框上限 380px + 搜索图标；筛选徽标仅激活时显示；禁用清空隐藏；空列文案“暂无任务”12px tertiary。
- **验证**：typecheck PASS；全量 **1347/1347**；build / build:native / verify-bundle PASS（client 1,309,861 B / window 1,191,220 B / native 未改）；全量 client harness 40 脚本 PASS（可汇总 37 份 **1429/1429** checks）；真实 Chrome 暗/亮 × 252/220/196/164 生产几何 **40/40** PASS、无横向溢出；1440/1024 同组 6 卡 before/after 截图见 `docs/validation/board-visual-refresh-2026-12-29/`。
- **部署**：仅 Client 半改动（`lib/client.js` / `lib/window.js` 更新，Host / native 未改）；安装 v0.5.28 后需用户手动刷新（⌘R）或重启 DSH 生效（未自动重启）。`engines.dsh` 不变。

## 0.5.27 — 2026-12-28

### 新增（全状态任务卡：会话标题后显示当前会话上下文占比）

- **用户反馈**：「待派发（如果已经有会话信息），运行中，受阻，待验收，已验收也都显示当前会话的上下文占比」。
- **Host**：`TaskView` 新增可选 `sessionContext`（`{ pct, usedTokens, windowTokens }`），任意活跃状态只要任务有 `primarySessionId` 就携带；无主会话不带，`runtime` 仍只属于 running。数据源为 DSH `sessionProjections` 的 `contextPressure` 投影（live 用 `getProjections(session, ['contextPressure'])`，冷会话用 `listSessions()` header 走 `getProjectionsFromCache`），口径同 `runtime.contextPct`（`pressureTokens / contextWindow`，`min(100, round)`，不使用 `projectedTokens`）。snapshot 对全部带主会话的活跃任务批量 refresh；`session/event` 的 `assistant/message`、`assistant/attempt`、`request/context` 后微任务刷新，值有变化才重推该会话绑定任务的整行 `task.updated`；无投影/无数据 → 字段缺省。
- **Client**：详细卡当前显示主会话且有上下文数据时，在会话标题字段后显示 `NN%` chip —— 待派发（有会话才显示）、运行中（含 queued）、受阻、待验收、已验收；运行中优先 `runtime.context*`（同事件更新），其它状态用 `sessionContext`；旧 Host 无 `sessionContext` 的非运行中卡不显示；待验收看历史轮不显示当前会话占比；紧凑卡不变。
- **测试**：新增 `tests/unit/task-session-context.test.ts`（5 条：投影解析/取整/封顶/忽略 projectedTokens、live+冷读取、降级、事件刷新与去重）与 `tests/integration/session-context-host.test.ts`（2 条：快照全状态、SSE 刷新、无投影降级）；更新 `card-layout`、`board-unified-card`（32/32）、`board-unified-shot`（144/144）。
- **验证**：typecheck PASS；全量 **1341/1341**；build/build:native/verify-bundle PASS（client 1,295,707 B / window 1,178,511 B / native 未改）；全量 client harness 37 脚本 **1427/1427**；真实 Chrome 暗/亮 × 252/220/196/164 几何 **144/144**、无横向溢出；隔离真实 Host DSH 0.3.0-rc.5 `m1-e2e`（临时鉴权适配）**57/57 PASS**，review 任务 `sessionContext={pct:0, usedTokens:12, windowTokens:128000}`。证据见 `docs/validation/session-context-all-statuses-2026-12-28/REPORT.md`。
- **部署**：Host + Client 均改（`lib/client.js` / `lib/window.js` / `lib/host/query/session-context.js` / `lib/host/index.js` 等更新，native 未改）；安装 v0.5.27 后需用户手动 **⌘Q 完全退出并重开 DSH** 生效（未自动重启）。`engines.dsh` 不变。

## 0.5.26 — 2026-12-28

### 调整（运行中任务卡：token 与上下文只显示数值，上下文移到会话标题后）

- **用户反馈**：「本轮 12.3k tokens」只需要留「12.3k」；「47% 这个放到会话标题后面」。
- **本轮 token**：顶行 runtime 角标由「⏱ 时长 · N 步 · 本轮 12.3k tokens」改为「⏱ 时长 · N 步 · 12.3k」；无数据只显示 `—`。完整说明保留在 badge 的 `title` tooltip（「已运行 … · N 步 · 本轮 12,345 tokens」）。
- **上下文占用**：从卡片主标题行移到身份网格的会话行、紧跟会话标题字段之后；只显示 `47%`（无数据 `—`），完整口径保留在 `title` 与 `aria-label`。仅详细运行中卡渲染，非运行中卡 / 紧凑卡不变。
- **样式**：上下文 chip 适配 16px 会话行高（窄容器 15px / 8.5px）；runtime 角标内部分组不变，token 文本变短后 164 宽恢复单行（角标高 20px）。
- **验证**：typecheck PASS；全量 **1334/1334**；build PASS；verify-bundle ok（client 1,294,965 B / window 1,178,170 B / native 未改）；全量 client harness 37 脚本 **1424/1424**（`board-unified-card` 29/29）；真实 Chrome 暗/亮 × 252/220/196/164 几何断言 **144/144**、无横向溢出/截断。证据见 `docs/validation/running-card-compact-labels-2026-12-28/REPORT.md`。
- **部署**：仅 Client 半改动（`lib/client.js` / `lib/window.js` 更新，Host / native 未改）；安装 v0.5.26 后需用户手动 **⌘Q 完全退出并重开 DSH** 生效（未自动重启）。`engines.dsh` 不变。

## 0.5.25 — 2026-12-28

### 新增（运行中任务卡：本轮 token 用量 + 会话上下文占用百分比）

- **右上角本轮 token**：运行中详细卡既有 runtime 角标「⏱ 时长 · N 步」后追加「· 本轮 12.3k tokens」。数据来自主会话事件 `assistant/message.data.usage`（缺失时回退其 compact stream 的最后一个 `usage` chunk）与 `assistant/attempt` stream 的 usage；`roundTokens = uncached input + cacheRead + cacheWrite + output`，只计当前任务轮（`event.time >= roundStartAt`，与步数同源，跨该轮全部 turn）。同 `turn+step` 样本替换前一次，`llm/retry-started` 清空替换槽使重试 attempt 重新累加（同 DSH `token-meter` 的 `tokenUsage` fold 语义）。`reasoningTokens` 已含在 output 内不重复加。
- **会话标题后上下文占用**：详细运行中卡在卡片主标题后追加轻量 chip「上下文 47%」；无数据显示「上下文 —」。口径：分子取最近一次有效 provider usage 的 prompt 侧 token（`inputTokens + cacheReadTokens + cacheWriteTokens`，session 级 last-wins，不含 output），分母取最近一条 `request/context.contextWindow`（last-wins，缺失清除）；`min(100, round(used / window * 100))`，与 DSH `contextOccupancy()` 算法一致。**不使用** `contextPressure.projectedTokens` 的下一请求预估值。
- **实时刷新**：复用 Host `session/event` 订阅与既有 SSE `task.updated` 整行推送，新增消费 `assistant/attempt`、`llm/retry-started`、`request/context`；`step/start` 使步数 +1，模型结算事件到达即带新 token/上下文数值推送，不新增接口或事件名。仅 HOST 改 `src/host/query/task-runtime.ts`，无 DDL/状态机变更；旧 Host 缺字段时客户端两处显示 `—`，运行中卡仍正常。
- **样式/密度**：顶行角标仍是统一壳 direct child；内部拆 `run-main` / `run-tokens` 两组，252/220/196 单行、164 在角标内换到第二行（不截断、无横向溢出）；新角标组整体移到工作区 chip 下一行；非 running 卡零改动。紧凑卡保持原样（仍只有标题 + 工作区，不渲染两项新信息）。i18n zh/en 同步 6 个 key。
- **验证**：typecheck PASS；全量 **1334/1334**（新增 6 条 host runtime 单测、1 条 token 格式化单测、1 条卡片结构用例）；build/build:native/verify-bundle PASS（client 1,294,775 B / window 1,177,946 B / native 未改）；全量 client harness 37 个脚本 **1424/1424**（`board-unified-card` **29/29** 含 12.3k/47% 展示、store 更新到 13.1k/48%、缺字段占位、compact 不变）；真实 Chrome 暗/亮 × 252/220/196/164 几何断言 **144/144**、无横向溢出/截断；隔离真实 Host `m1-e2e` **56/56 PASS**。只读抽查本机已结束会话：最后 usage `177+1866+696192+0=698235 == totalTokens`，prompt `696369 / 1048576 = 66%`。证据见 `docs/validation/running-card-token-context-2026-12-28/REPORT.md`。
- **部署**：Host + Client 均改（`lib/client.js` / `lib/window.js` / `lib/host/query/task-runtime.js` 更新，native 未改）；安装 v0.5.25 后需要用户手动 **⌘Q 完全退出并重开 DSH** 生效（未自动重启）。`engines.dsh` 保持 `>=0.2.0-rc.2 <0.4.0 || >=0.3.0-rc.5 <0.4.0`。

## 0.5.24 — 2026-12-28

### 调整（任务卡：去掉 header 工作区淡底，只保留 3px 工作区色轨）

- **用户反馈**：「现在这个样子太丑了 ① 保留轨道色条，但是吧 header 的背景色去掉」。v0.5.23 加的 header 工作区色淡底整体移除，header 回到 v0.5.22 的中性底色（卡片底 `--dsw-alias-card-fill`），无替代色。
- **保留**：左缘 3px 工作区色轨（`styles.ts:891` `.dshc-board-card::before`、`--dshc-ws-rail`、`board-colors.ts:101` `workspaceCardToneCss`、`BoardPage.tsx:1890` `data-workspace-tone`）不动；header 的工作区 chip（`dshc-ws-chip`：icon + 工作区名 + 原 chip 配色）原位原样。
- **删除**：`--dshc-ws-band` 变量与 `color-mix(...14%, transparent)` 输出；`.dshc-board-card-top::before` / `.dshc-board-card-head::before`（详细卡）与紧凑卡 `head::before` / `compact-workspace::before` 淡底伪元素；连带撤销 v0.5.23 为淡底加的 `position: relative` 与 `> * { position:relative; z-index:1 }`。
- **其余一律未动**：布局、内容、排序、字号、行高、内边距、圆角、边框、间距、DOM 顺序、交互、五状态与紧凑密度、tone 分配与 12 色值、`assignWorkspaceTones` 均未改。
- **验证**：typecheck PASS；全量 **1326/1326**（测试同步收窄：断言 header 无淡底、`var(--dshc-ws-rail)` 全表只 1 处、`workspaceCardToneCss` 无 color-mix）；build PASS；verify-bundle ok；37 个 client harness 全 PASS。以 v0.5.23 为 before：像素差分 **59,820** 全部在 header 行内（淡底主体 59,092 + 紧邻轨道边缘 728），body/底行/操作行 0，卡外 0；回看 v0.5.22→v0.5.24 仅 2,202 个轨道像素（header 0、body 0）。10 张卡（detailed+compact）text/order/classes 全等；高度 123/123/141/208/139（紧凑 51）两侧一致。证据见 `docs/validation/task-card-workspace-rail-only-2026-12-28/REPORT.md`。
- **部署**：仅 Client 改动（`lib/client.js` 与 `lib/window.js` 更新、native 未改）；安装 v0.5.24 后需用户**手动重启 DSH 或硬刷新页面**加载新 client；未自动重启。`engines.dsh` 不变。

## 0.5.23 — 2026-12-28

### 新增（任务卡工作区色轨 + header 工作区淡底）

- **左轨按工作区着色**：`.dshc-board-card::before` 3px 色轨（`inset:-1px auto -1px -1px; border-radius:10px 0 0 10px`，复刻 v0.2.31 的 `border-left: 3px` 几何），颜色 `--dshc-ws-rail` 来自既有工作区 tone 的 `fg`；绝对定位，不参与盒模型，卡片外框尺寸 / 内边距 / 换行不变。
- **header 工作区淡底**：顶行 + 标题行（紧凑卡为标题行 + 工作区行）由绝对定位伪元素铺 `--dshc-ws-band: color-mix(in srgb, tone.fg 14%, transparent)`；工作区名称沿用既有 `dshc-ws-chip`，**没有新增第二处名称**，也没有搬动优先级等任何字段。
- **色映射复用既有机制**：新增 `data-workspace-tone`（`BoardPage.tsx:1890`，与 chip 的 `data-tone` 同一个 `workspaceToneValue`，均来自 `assignWorkspaceTones`）；`workspaceCardToneCss(theme)`（`board-colors.ts:102`）按 12 个槽位生成浅/深主题的 `--dshc-ws-rail` / `--dshc-ws-band`，与 chip 同源同索引。同一工作区跨状态 / 泳道 / 刷新恒定；未知工作区不渲染色（保持原外观）；12 组 tone 色值未改。
- **深色主题可读性**：色轨对卡片底 `#1b1e23` 最低 8.52:1（最高 12.20:1）；淡底与卡片底最小 1.32:1，淡底上正文最低 9.02:1；浅色主题色轨对白最低 4.99:1。样例三工作区（cyan/indigo/rose）两两 ΔE76 50.7 / 42.7 / 25.4。
- **其余一律未动**：未删改任何文本 / 字段 / 字号 / 行高 / 间距 / 层级顺序 / 交互；未动 Host、native、DSH 宿主核心。前后像素差分：仅 2,373 个色轨像素 + 59,092 个 header 像素变化，卡内其余 0 像素变化；5 状态 × 详细/紧凑的 text / 子元素顺序 / className 全等；卡片高度 123/123/141/208/139 两侧一致。
- **验证**：typecheck PASS；全量 **1326/1326**（新增 `board-workspace-tone.test.ts` 6 条，改 `board-styles.test.ts` 2 条）；build PASS；verify-bundle ok；全量 client harness 37 脚本 PASS。新增夹具 `board-workspace-tone-shot.mjs`（真实 `lib/client.js` + jsdom）产出前后对照。证据见 `docs/validation/task-card-workspace-tone-2026-12-27/REPORT.md`。
- **部署**：仅 Client 改动（`lib/client.js` 变了；`lib/window.js` 也随构建更新，native 未改）。安装 v0.5.23 后需用户**手动重启 DSH**（或至少硬刷新）加载新 client；未自动重启。`engines.dsh` 保持 `>=0.2.0-rc.2 <0.4.0 || >=0.3.0-rc.5 <0.4.0`。

## 0.5.22 — 2026-12-27

### 新增（「截断最大字符数」做成指挥官配置项）

- **配置**：`ConfigRecord.injection.maxChars`（默认 **8192**，合法范围 **1024–32768** 的整数，建议 2048–16384；单位 Unicode 码点）。旧配置缺省按 8192 处理；`PUT /commander/config` 新增 `injection` 段，非法/越界/非整数返回 `400 invalid_request`（`field='injection.maxChars'`）。`GET /commander/config` 回显解析后的值。
- **截断预算**：`[session-reply]` 注入每次调用 `buildInjectionText` 时读当前配置。元数据行先扣减，正文 `headLen = min(6144, bodyMax - 32)`、`tailLen = bodyMax - headLen - 32`；默认 8192 仍为头 6144 + 尾 1897（L=119 时），与旧行为一致。修复旧公式在 `max < 6176` 时不给截断标记留预算导致超限的问题；`…[truncated N chars]…` 的 N 仍按实际保留头尾精确计算。删除 `config.ts` 中未引用的 `INJECTION_MAX_BYTES / INJECTION_HEAD_BYTES / INJECTION_TAIL_BYTES` 死常量。
- **与投递上限的关系（明确不合并）**：`PROMPT_TEXT_MAX = 8192` 保持独立，继续约束指挥官聊天框手动消息；上下文注入的投递准入上限取 `max(8192, maxChars)`——调大时同步放宽到该值，调小不会收紧其它注入/用户消息的 8192 底限。`[task-session-stopped]` 1200/7000、轮换简报 4096、消息环 8192、steer 4000 等各有固定上限，不受此配置影响。
- **设置页**：指挥官 tab 新增「回复注入截断」卡：输入「截断最大字符数」，显示当前生效值/默认值 8192/单位 Unicode 字符（码点）、可填与建议范围，并写明「管什么 / 不管什么」；客户端先校验非整数与越界并显示可读中文提示、拒绝发 PUT；Host 同样校验。zh/en 字典同步。
- **生效**：热更新，无需重启；`turn/end` 注入与上下文投递在每次调用时读 `stores.config.get()`，进行中的会话下一轮 `turn/end` 即用新值，已注入消息不回溯。持久化在 `commander` 域 `config` 表 singleton 的 `injection.maxChars`。
- **验证**：typecheck PASS；全量测试 **1320/1320**（新增 1 个单测文件 9 条 + schema 1 条 + host 集成 1 条）；build PASS；verify-bundle ok；全量 harness PASS（`settings-v4` **63/63**、`smoke` **59/59**、`interact` **277/277**）。实测 20000 字回复：2000 → 整条 1994、头 1878、尾 0、省略 18138；8192 → 整条 8187、头 6144、尾 1926、省略 11946；16384 → 整条 16378、头 6144、尾 10118、省略 3754（元数据行 90 码点）。证据见 `docs/validation/injection-max-chars-config-2026-12-27/REPORT.md`。
- **部署**：Host 逻辑 + Client 设置页均有改动；安装 v0.5.22 后需用户手动重启 DSH 才加载新 Host 代码（未自动重启）。版本 0.5.22，`engines.dsh` 保持 `>=0.2.0-rc.2 <0.4.0 || >=0.3.0-rc.5 <0.4.0`。

## 0.5.21 — 2026-12-27

### 新增（指挥官聊天框渲染 `dsh-ui` 围栏）

- **根因（实读）**：指挥官有两个不走 DSH ChatView 的聊天渲染面——① DSH 页内浮层 `Overlay.tsx` 直接用 primitives 的 `MarkdownText`，没传 `renderCode`；② 原生壳窗口 `WindowApp.tsx` 用零依赖 `WindowMarkdown`，FENCE 分支把任何语言都吐成 `<pre data-lang>`。dsh-genui 的原生 HOC 槽位 `conversation.chat.markdown.fence` 只在 ChatView 内生效，所以两个聊天框都把 `dsh-ui` 当普通代码块/纯文本显示。
- **选型**：不引入 `@changfenhuang/dsh-genui`（npm 0.22.0）运行时依赖。它的 `./client` 是 Cordis 插件入口，靠 ChatView HOC 槽位 + DOM observer；原生壳 WKWebView 没有 DSH module loader/Cordis。`./embed` 的 GenuiBlock 可打包，但会新增 1.39MB bundle 及 echarts/mermaid/three 资源，违背两半零运行时依赖约束。改为在 commander 内做**零依赖最小渲染器**，复用宿主 primitives 的 `MarkdownDelegateProvider.renderCode` 作为页内浮层的挂载点。
- **渲染**：新增 `dsh-ui-spec.ts`（解析/校验）+ `dsh-ui.tsx`（组件）+ `dsh-ui-styles.ts`（共享样式）。支持 `callout / table / keyvalue / steps / list / card / stat / badge / progress / chart`，另含 `text / row / col / grid / divider / hero` 常用容器；chart 支持 bars/line/donut。页内浮层与会话预览经 `CommanderMarkdown`（`MarkdownDelegateProvider`）接入，原生壳经 `WindowMarkdown` 接入。
- **健壮性**：非法 JSON、未知 type（提示含类型名）、未闭合围栏、超长（>64KB）、嵌套过深、节点过多、字段缺失 → 原文代码块 + 可读提示；每条围栏独立 `ErrorBoundary`，渲染异常回退原文，一条坏围栏不影响整条消息其它内容。普通 Markdown / js 代码块 / math 围栏 / 非 dsh-ui 围栏保持原样。
- **验证**：typecheck PASS；全量 **1309/1309**（新增 10 条解析校验）；build / build:native PASS；verify-bundle ok；全量 client harness 37 脚本 PASS（新增 `dsh-ui.mjs` 28/28、`dsh-ui-overlay.mjs` 11/11）。真实截图：原生壳窗口 `dsh-ui-native-components.png`（callout+table+list）与 `dsh-ui-native-degraded.png`（非法 JSON 降级）；Chrome 420px 面板页另覆盖全部组件与 Markdown 回归。证据见 `docs/validation/dsh-ui-fence-2026-12-27/REPORT.md`。
- **部署**：仅 Client 改动（`lib/client.js` / `lib/window.js`），未改 Host 逻辑与 DSH 宿主核心。安装 v0.5.21 后：**页内浮层 ⌘R 硬刷新即可**；原生壳窗口的 window 页由 Host 启动时缓存 `lib/window.js`，需用户 **⌘Q 完全退出并重开 DSH** 才加载新窗口 bundle（未自动重启）。

## 0.5.20 — 2026-12-26

### 修复（任务变更广播不再阻塞 Host 主线程 · task_my4l0ifs8f5b8c 第 1 轮）

- **根因（诊断已证实）**：`emitTaskChange` 每收到一批运行中会话 runtime 事件，就同步执行两次 `stores.tasks.list()`（一次直接、一次 `countTaskStatuses`），读 695 个任务 + 5130 条时间线并逐条 `JSON.parse`，再广播 `task.updated` / `tasks.changed`；线上单次 0.4–0.8s（隔离副本实测 `emitTaskChange` 同步路径 p50 139ms / p90 152ms），Inspector 抓包 `emitTaskChange` 21.7%、`tasks.list` 20.6%。
- **轻量内存索引**：新增 `host/query/task-index.ts`；`TaskStore` 增加 `listDependencyFacts()`（SQLite 只取依赖派生所需列 + `json_extract` 小字段，**不读 task_timeline、不解析整份 extra_json**）、`revision()` 与 `subscribe()`。索引维护 `TaskDependencyFact`（`buildTaskView` 的依赖/门控/阻塞/待办后继只看这些字段）、**增量状态计数**、主会话 → 任务、依赖反向关系；`buildTaskView` / `dependencies.ts` 改用轻量事实类型，`emitTaskChange` 不再传 `stores.tasks.list()`；`session/title` 与 `plugin:timeline/*` 处理器不再全量扫任务。
- **失效/重建**：写入成功后 `subscribe` 增量更新；`revision()` 单调递增，若检测到绕过订阅的写入（版本跳跃 / 另一 store 实例 / 测试直写）则下次读取整份重建——不读陈旧计数。启动时构建一次（隔离副本 15.12ms，695 条事实）。
- **广播节流合并**：新增 `host/query/task-broadcast-scheduler.ts`（leading + trailing）：窗口内首个变更立即发（交互不延迟），同一 taskId 后续只留最新视图、窗口结束统一发；每批末尾用索引 `counts()` 发一次 `tasks.changed`；pending 只在 trailing 发出后清空，最后状态不丢。默认窗口 **300ms**，`DSH_COMMANDER_TASK_BROADCAST_WINDOW_MS` 可覆盖；`node --test` 下默认 0 保持既有集成用例时序（节流语义由专门用例覆盖）。
- **同一路径的另一处全表读**：`emitTaskChange` 为 review 任务构建轮次摘要时原来调用 `stores.dispatches.list()`（1006 条，实测 96–114ms）；新增 `dispatches.listByTask(taskId)`（走既有 `idx_dispatches_task_created` 索引，~1ms）替换之；`roundStartAtOf`（runtime 水合）、快照的 review 派发摘要、任务详情也改用按任务查询。未改 DSH 宿主核心。
- **验证**：新增 13 条回归（索引增量 counts / 轻量事实与全量 truth 及 `buildTaskView` 逐字段一致、外部直写 revision 重建、节流合并/最后状态/计数每批一次/环境变量、Host 集成：广播不触发 tasks 表 entries()、turn/end 计数一致、依赖/归档派生字段正确）；全量 **1299/1299**、typecheck PASS。
- **性能（同一 live 库副本、同一组探针、隔离进程）**：`emitTaskChange` 同步路径 **139.01ms → 0.12ms（p50，约 1160×）**、p90 151.81ms → 0.22ms；20 次运行中 runtime 事件：`tasks.list()` 40 次 → **0 次**、时间线全扫 40 次 → **0 次**；事件循环 lag p99 **141–167ms → 3.06–3.17ms**、max 141–179ms → 3.26–3.71ms、>100ms stall 20 → 0；HTTP 探针 p99 139–172ms → 4.0–4.89ms；`task.updated` 20 → 4 帧（合并，含最后状态）。review 任务标题广播（8 次）：旧 p99 322–324ms、24 次 list → 新 p99 1.36–1.59ms、0 次 list。详见 `docs/validation/task-broadcast-index-2026-12-26/REPORT.md`。
- **残留**：`buildSnapshot` 仍按设计全量读一次 `tasks.list()`（打开看板 / 重连快照，非每条 runtime 事件）；`session-controller.list` 冷投影（宿主核心）未改；环境 CPU 争抢未变。需 ⌘Q 完全退出重开 DSH 才加载新 Host 代码（不自动重启）。
- **部署**：Host 侧插件改动 → 安装 v0.5.20 后 **⌘Q 完全退出并重开 DSH** 生效；`engines.dsh` 保持 `>=0.2.0-rc.2 <0.4.0 || >=0.3.0-rc.5 <0.4.0`；包含并行会话 v0.5.19 的 Client 运行中卡计时/步数右上角改动。

## 0.5.19 — 2026-12-26

### 变更（运行中卡计时 + 步数移至右上角 · task_my4jz1lj77ecc8 第 1 轮）

- **用户反馈**：「dsh-commander 运行中的时间计时和步数，我想换到右上角的地方展示」。只移动计时 + 步数，footer 的起始时间与能力计数保留。
- **顶行新增 runtime 角标**：仅 `status='running'` 且 runtime 为当前轮（原 `showsRun`）的详细卡，在 `.dshc-board-card-flags` 末尾渲染 `<BoardRunStat>`：单个 badge `⏱ 1:50 · 38 步`（时钟 icon + 紧凑时长 + `·` + `N 步`）。外层 `dshc-board-badge dshc-board-card-run-badge`，内层 `dshc-board-card-run` 仍为纯时长（`data-running`、1s tick、interact 正则保留）。`title` 仍为「已运行 {duration} · {steps} 步」。
- **复用顶行统一壳**：`flagCount` 计入 runtime（普通 running `data-flag-count=1`；owner 同时存在 =2）；壳高 22/≤208 20、圆角 6、padding 0 7/6、10/9.5px 650、currentColor 34% 描边 + 13% 浅底、icon 10/9.5px 与其它顶行角标一致；颜色为中性 label-secondary。**仅 ≤208 将 runtime 内部 padding 0 3 / gap 2 / icon 9**（其它角标 0 6 / 3 / 9.5），让 220 宽与 117px chip 同行（197.4 ≤ 198）。
- **排布**：252 / 220（`dsh-commander` chip）runtime 与 chip 同行；196/164 放不下时**整个 runtime 角标换到下一行右对齐**（top 22→45），不 orphan、chip 不截断。`companion-life-ui` 长 chip：252 同行；220/196/164 整组换行；四宽 chip 都不截断。owner + runtime（2 角标）四宽无 orphan。
- **footer 变化**：运行中 footer 去掉 `⏱ 时长`、`N 步` 以及它们前面的 `·` 分隔符（`data-when-sep`），只留左「今日 23:01」+ 右「能力 (2/5)」；其它列 footer（含 review 时间区间）完全不变。删除已无引用的 `.dshc-board-card-sep`。
- **≤185 3 角标网格**：owner 开启时 review legacy 的 3 角标（owner+verdict+未读）在 164 宽旧 flex 会 2+1 orphan（v0.5.18 既有）；新增 `[data-flag-count='3']` 3 列 grid / gap 2，3 角标 142px 内单排，owner 模式四宽全部无 orphan。
- **未隐藏任何信息**：四宽 `whenVisible` / `capVisible` / `runVisible` / `stepsVisible` 全部 true；`Timeline100%` / `全部 8 个阶段已完成` / `read_image` / `200m` 仍在；10 卡 fixture 的典型/ review 卡高完全不变；running / timeline 在 252/220 高度不变，在 196/164 **+6px**（footer 2 行→1 行，top 1 行→2 行；非隐藏换矮）。
- **验证**：typecheck PASS；全量 **1286/1286**；build PASS；build:native PASS（首次在线下载 crates 遇 rsproxy 504，复用 v0.5.18 worktree 的 CARGO_HOME/target 缓存后通过，native 源未改）；verify-bundle ok；全量 client harness PASS（`board-unified-card` 19→**24/24**、`board-round-time` 42/42、`board-conclusion-tags` 84/84、`foreign-sessions` 35/35、`interact` 139/139）；真实 Chrome 暗/亮 × 252/220/196/164：before v0.5.18 112/136 → after **136/136**。证据见 `docs/validation/running-card-runtime-topright-2026-12-26/REPORT.md`。
- **部署**：仅 Client（`lib/client.js`）→ 安装后先硬刷新 ⌘R；仍无效再 ⌘Q 重开 DSH。未自动重启。版本 0.5.19，`engines.dsh` 保持 `>=0.2.0-rc.2 <0.4.0 || >=0.3.0-rc.5 <0.4.0`。

## 0.5.18 — 2026-12-26

### 变更（任务卡恢复紧凑密度 · task_my39hpv46d9a59 第 1 轮）

- **用户反馈**：「现在任务卡改了之后，行间距和边距比之前宽了，我还是希望像之前那样紧凑一点，这样我在一个界面能看到更多的任务卡」。第 1 轮先按紧凑密度落地，保留 v0.5.13/v0.5.14 的全列统一结构与全部信息 / 交互。
- **卡容器**：gap **10→3px**、padding **12→8px 10px**（v0.5.11 为 gap5 / padding 10 12）。标题 **15px/650 行高20.4 → 13.5px/600 行高18px**（与 v0.5.11 相同）；身份行 gap **4→2px**（行高仍 16）；脚注 `padding-top` **8→5px**、gap **4 8→3 6**；`data-round-time` row-gap **3→2**。
- **顶行仍保留**：工作区 chip **26→24px**（≤208 22px）、内边距 `0 9 0 7`（≤185 `0 7 0 6`）、icon slot **18→16**、字号 **11.5→10.5**；仍大于 v0.5.11 的 16px，保留颜色底 + 文件夹 icon + 左内边距。顶行 min-height 26→24；gap 4 8→3 6。
- **顶行角标统一壳同步收紧**（仍全类型统一）：高 **24→22px**（≤208 20）、padding **0 7**（≤208 0 6）、gap **4→3**、字号 **10.5→10 / 650**、icon **11→10**、verdict 同规格。布局算法（1–3 个单行、4 个 ≤185 2×2、5 个 3+2、整组换行）不变。
- **待验收专属区**：round-well min-height **34→24**、padding **4 4 4 10→1 4 1 8**、gap 6→4、round 步进 / 标签 / 切换 **24→20px 高**（label font 11.5→10.5）；关键词 well padding **6 8→3 6**（≤185 3 5）、chip padding **2 5 2 8→1 4 1 7**、字号/行高 **10.5/15→10/14**、tone icon **10→9**（gap 4→3）；均保留外框 / tone ICON / 文字轻染 / 全部关键词。
- **其它卡内行**：activity 行高 **24→22**、margin-top 1→0；Timeline badge padding **6 8→4 7**；依赖条 gap 2→1、margin-top 2→0；`round-hint` padding 6 8→4 7、行高 15→14；`continue-pending` padding 4 6→2 6、gap 5→4。
- **五列统一收紧**；紧凑模式（`data-density=compact`，**含 foreign-sessions 会话卡**）沿用既有 7 10 / gap 3 / 单行标题的 51px 规格，本轮未改（已是最紧，无额外压缩）；foreign-sessions 的数据源、交互、标签、整卡点击 / dismiss / markRead 原样不动。
- **未隐藏任何信息**：顶行标签、标题（仍两行 clamp）、需求/会话 ICON 两行、轮次 switching、关键词、Timeline 百分比/阶段、activity 工具行、footer 时间→时长/步数→能力计数、操作栏、composer、旧记录降级全部保留；四宽 `whenVisible` / `capVisible` / `runVisible` / `stepsVisible` 均 true。
- **实测**:真实 Chrome 暗/亮 × 252/220/196/164，10 卡 fixture（含 Timeline 100% + 8 阶段 + read_image 工具行）：典型详细卡 **161.4→123px**（−23.8%，回到 v0.5.11 的 123px）；待验收卡 276.4→177（−36.0%）、四角标 309.7→223.8（−27.7%）、Timeline 276.8→197（−28.8%）、旧记录 189.4→123（−35.1%）。按 733px 列体 / 8px gap 口径，典型卡同屏 **4→5 张**（v0.5.11 也是 5），待验收 **2→4**。before v0.5.17 72/104 checks，after 104/104。
- **验证**：typecheck PASS、全量 **1286/1286**、build / build:native / verify-bundle PASS、全量 client harness PASS（`board-unified-card` 19/19、`board-conclusion-tags` 84/84、`foreign-sessions` 35/35、`board-round-switch` 50/50）；详见 `docs/validation/task-card-density-compact-2026-12-26/REPORT.md`。
- **部署**：仅 Client（`lib/client.js`）→ 安装后先硬刷新 ⌘R；若未生效再 ⌘Q 重开 DSH。未自动重启。包版本 0.5.18，`engines.dsh` 沿用 v0.5.17 的 rc.5 声明（`>=0.2.0-rc.2 <0.4.0 || >=0.3.0-rc.5 <0.4.0`）。

## 0.5.17 — 2026-12-26

### 变更（DSH 0.3.0-rc.5 兼容声明）

- 运行宿主实读为 `0.3.0-rc.5`：`include:commander` 行 active，client `main` slot 的 `commander-board` occupant active；上游 rc.5 第 3 轮实机 UI 冒烟任务看板正常、`/commander/health|state` 200。
- `engines.dsh` 显式补 `>=0.3.0-rc.5 <0.4.0` 段：`>=0.2.0-rc.2 <0.4.0 || >=0.3.0-rc.5 <0.4.0`。原范围在 DSH 的 `semver.satisfies(..., { includePrerelease: true })` 门禁下已经接受 `0.3.0-rc.5`；显式补段后默认 semver 语义（npm/pnpm peer 检查等）也接受 rc.5，并留下明确的 rc.5 支持声明。上界仍 `<0.4.0`，0.2.x 下界保留，未放宽到 0.4。
- 仅元数据改动，无运行时行为变化。

## 0.5.16 — 2026-12-26

### 修复（运行中列看不到非 commander 会话；v0.5.12 起一直未真正生效）

- **症状**（用户：「我现在看不到非commander的session 出现在运行中」，已硬刷新/重开，实装 0.5.13）：看板「运行中」列只有 commander 任务卡，筛选面板里也没有「显示全部对话」开关（不是开关默认关 —— 开关根本没渲染）。
- **根因**（仅 Client `src/client/foreign-sessions.ts`）：`asForeignSessionListSource` / `asForeignWorkspacesSource` 把 `ctx.sessions` / `ctx.workspaces` **服务对象本身**当可订阅快照（要求顶层 `getSnapshot()` + `subscribe()`）。DSH 0.3.x 真实形状：`ctx.sessions` 是 `ClientSessions`（没有顶层 getSnapshot/subscribe），可订阅快照是 `ctx.sessions.list: SnapshotStore<SessionListState>`；`ctx.workspaces` 是 `WorkspaceController`，快照在 `ctx.workspaces.list: WorkspaceSource`。因此 `asForeignSessionListSource` 恒返回 `undefined` → `available:false` → `showForeignToggle=false` → **不渲染开关、不渲染任何会话卡**。v0.5.12 的 harness fake 把 `sessionsService` 直接写成 `{getSnapshot, subscribe}`，与真实服务形状不符，掩盖了该问题。
- **修复**：新增 `listCandidates(value)`：先取 `value.list`，再回退 `value` 本身（兼容旧 fake / 旧宿主）；两个 shape 校验函数遍历候选。**其余行为完全不变**：默认「否」不持久化、候选规则（running / completionUnread、排除 subagent/side/blank/archived/commander）、标签（用户直接对话 / 指挥官派发仅在开启时）、整卡点击 `uiWorkspace.openSession`、完成未读 `sessionStatus.mark(id,false)`、进行中本地 dismissed（updatedAt 版本）、owner 隐私门、既有筛选、列头计数含会话卡。
- **测试**：`tests/client/foreign-sessions.test.ts` 新增 3 条（真实 `ClientSessions`/`WorkspaceController` 形状 → 必须识别；`createForeignSessionsSource` 收到真实形状时 `available:true` 并选出卡片）；`tests/client/harness/foreign-sessions.mjs` fake 改为真实形状（`sessionsService.list` / `workspacesService.list`）。改 fake 后、修复前：harness FAIL（开关缺失 / click target missing）；修复后 35/35。全量 **1286/1286**、typecheck / build / build:native / verify-bundle PASS。
- **部署**：仅 Client（现有 `lib/client.js`）→ 先硬刷新 ⌘R；若仍无效果再 ⌘Q 重开 DSH。未自动重启。


## 0.5.15 — 2026-12-26

### 修复（待验收卡轮次定位提示重复）

- **问题**（用户：「这个提示之前不是修了不需要，只保留下面那个吗，为什么还会出现」＋v0.5.13 截图）：点「第 1 轮」时顶部说明条「第 1 轮回报当前不在已加载的会话消息中：请先在对话里加载更早消息（不会伪造回报）。」与底部 toast「未能定位第 1 轮会话消息（不会伪造回报）」同时出现。
- **根因**：v0.5.9（`31983c1`）只删掉了 `target === undefined`（无锚点）分支的 `showLocateNote`；「锚点存在但消息不在已加载窗口 / 有界加载后仍找不到」「无回报轮续派降级」「窄屏未显示会话面板」等分支仍是 `showLocateNote + showLocateToast`。不是后来改动带回来，而是上次只修了一条路径。
- **修复（仅 Client `src/client/round-locate.ts`）**：删除 `showLocateNote` / `noteEl` / `noteTimer` / `NOTE_MS` 与 `round-locate-note` DOM；所有分支只调用 `showLocateToast` 一次，全次操作最多 1 个 `data-role="round-locate-toast"`、不再有 `data-role="round-locate-note"`：
  - 锚点存在但消息未加载：toast「未能定位第 N 轮会话消息：请先在对话里加载更早消息（不会伪造回报）」（无回报轮降级锚点也加载不到时：「未能定位第 N 轮续派记录：请先在对话里加载更早消息（不会伪造回报）」）——必要指引并入唯一 toast；
  - 无回报轮已定位同轮续派记录：toast「第 N 轮没有回报：已定位到同轮续派记录（标题）；不会伪造回报」；
  - 窄屏未显示会话面板：toast「当前未显示会话面板；为保持当前布局未自动切换，请先打开会话面板（第 N 轮未定位）」——仍不调用 selectPanel、不收起左右栏；指引保留在 toast（若希望此路径例外保留顶部说明条请告知）；
  - 无锚点 / 成功定位回报：沿用 v0.5.9 的 toast-only。
- **测试**：`tests/client/harness/board-round-switch.mjs` 更新无回报降级/窄屏断言为「仅 1 条 toast、无 note」；新增截图分支回归「锚点存在但消息未加载 → 仅 1 条 toast（含请先在对话里加载更早消息 / 不会伪造回报）、无顶部说明条、不滚动」；50/50。全量 **1283/1283** tests、typecheck / build / verify-bundle / 全量 client harness / m23-e2e 32/32 PASS。修复后截图 `docs/validation/round-locate-toast-only-2026-12-26/assets/after-not-found-toast.png`。
- **部署**：仅 Client（现有 `lib/client.js`）→ 安装后先硬刷新 ⌘R；若仍显示旧提示再 ⌘Q 重开 DSH。未自动重启。


## 0.5.14 — 2026-12-26

### 修复 / 微调（待验收任务卡 UI · 第 3 轮实装反馈）

- **工作区 chip 放大 + 左侧 icon 留内边距**：详细卡顶行工作区 chip 高度 22→**26px**（≤208 24px）、左内边距 0→**8px**（≤208 8px、≤185 7px）、右内边距 8→10px、icon slot 16→18px / svg 14px（≤208 16/13、≤185 16/12）、字号 10.5→11.5px（≤208 11、≤185 10.5）、gap 6px。仍保留颜色底（工作区 tone）+ 文件夹 ICON + 文本，紧凑卡不变。
- **顶行右侧角标统一一套视觉规格**：verdict、未读、待确认、继续派发、待报、排队中、owner 等所有顶行角标统一为 **24px 高**（≤208 22px）、6px 圆角、padding 0 8px（≤208 7px、≤185 6px）、10.5px/650（≤208 10px、≤185 9.5px）、gap 4px（≤208 3px）、1px `currentColor 34%` 描边 + 13% 同色浅底、11px 图标（≤208 10、≤185 9.5）。颜色仍按各自 tone 语义，不改信息/语义。
- **排版：角标不再单个掉行、chip 不再被无故截断**：顶行改 `flex-wrap: wrap`，工作区 wrapper 改为 `flex:0 1 auto; max-width:100%`（先按自然宽度显示；只有 chip 本身超过整行才 ellipsis）；角标组整体 `margin-left:auto`，放不下时整组换到下一行右对齐，不再内部拆成单个角标。1–3 个角标四档宽度均单行；4 个在 ≤185 用 2×2 网格、5 个用 3+2 网格（`data-flag-count`）。实测 252/220/196/164 下 `dsh-commander` / `Research` 文本均不截断，`iconLeftGap` ≥7px；before 的「第 3 个角标孤立掉第二行」消失。
- **去掉「结论关键词 / N 个」微标题行**：BoardPage 删除 `dshc-concl-kw-head/title/count/list`，chips 直接在外围框内（仍 `role=group` / aria-label 含 count）；`.dshc-concl-kw--board` padding 7 9 8 → **6 8**（≤185 6 7），保留 8px 圆角 / 1px 10% 描边 / 3% 浅底。chip 4.5% 淡底、tone ICON、positive/risk 34% / warn 24% 轻染、4px gap、≤5 直列、无 tooltip、旧记录/待报无空框全部不变。`board.conclusion.countShort` 仅保留 locale 兼容旧 bundle，新看板不再调用。
- **需求/会话属性行改回 ICON**：删除「需求」「会话」文字标签；改用既有 `BoardIdentityIcon`（requirement 书签形 / session 会话气泡形）于 16px icon slot（≤185 svg 12px），外层 `role="img"` + `aria-label` 保留可访问名称（zh 需求/会话，en Requirement/Session）。五列统一；文本、priority、round 状态与筛选按钮行为不变；移除 `dshc-board-card-identity-label` 及 `--dshc-board-identity-label-width`。
- **保留**：v0.5.13 全五列统一结构、轮次切换/定位/继续派发 composer/关键词 tone 图标与点击定位/发丝线/footer 时间区间+时长+能力/旧记录降级/操作栏 hover-focus 规格；v0.5.12 foreign-sessions 完整不动；只改 Client，无 Host/DDL/路由/状态机/审批改动。
- **测试**：全量 **1283/1283**；client harness 全 PASS（`board-unified-card` **19/19**，含 3 角标/4 角标 fixture；`board-conclusion-tags` 84/84；`foreign-sessions` 35/35；`board-round-switch` 50/50）；真实 Chrome 暗/亮 × 252/220/196/164 **72/72** geometry checks（无溢出/裁切、chip 不截断、无孤立角标、统一角标壳）；before/after 同 fixture 对照图 8 张（`docs/validation/board-card-unified-2026-12-26/evidence/compare-shots/`）；typecheck/build/build:native/verify-bundle PASS。证据与发布记录：`docs/validation/board-card-unified-2026-12-26/REPORT.md`；契约补丁 §6。
- **部署**：仅 Client（现有 `lib/client.js`）→ 先硬刷新 ⌘R；如未生效再 ⌘Q 重开 DSH。安装返回 `restart-required` 未自动重启。


## 0.5.13 — 2026-12-25

### 新增

- **全状态列统一任务卡（`task_my30jy0e1c01fe`，纯 Client）**：按 `prototype/review-card-unified` 已确认设计实现，并把统一结构推广到**待派发（draft/proposed）、运行中（queued/running）、受阻（blocked）、待验收（review）、已验收（done）** 全部五列。详细卡：顶行 = **工作区 chip（保留原有「工作区颜色底 + 文件夹 ICON + 文本」，不改为中性色点）** + 右侧既有角标（verdict / 排队中 / 待确认 / 继续派发 / 未读 / 待报 / owner 标记）+ 独立主标题（15px/650 两行 clamp）；两行属性网格「需求 / 会话」+ priority 小胶囊；review 仍使用 `round-well`（轮次 + 当前/历史）与结论关键词 well。卡片 padding 12 / gap 10；footer 发丝线 + 所有列都可换行（**窄卡不再隐藏绝对时间**，时间 → 运行时长/步数 → 能力计数全保留）；操作按钮统一 26×26（≤185 20×24）、6px 圆角、14px 图标，仍 hover/focus 才出现（不新增常驻高度）。
- **待验收专属视觉统一**：`round-well` 与关键词 well 同款 8px / 1px 10% 描边 / 3% 浅底；关键词区新增「结论关键词」微标题 + `N 个` 计数 + `.dshc-concl-kw-list`；chip **去掉内描边**（只留 4.5% 淡底），tone ICON / positive 34% / risk 34% / warn 24% / neutral / icon→text 4px 不变；≤5 全直列、无 tooltip、旧记录/待报无空框。轮次按钮统一 24px 步进 / 11.5px 标签 / `当前`·`历史` 胶囊（历史提示条改 warn tone）；切轮/定位/继续派发 composer 行为保持不变。
- **保留（未改）**：v0.5.12「运行中列展示非 commander 对话（方案 A）」完整保留——`foreign-sessions.ts` / `ForeignSessionCard.tsx` / 显示全部对话开关 / owner 标签 / dismiss·markRead / 非 owner 门 / 外部会话卡样式均原样；`data-*`、role、键盘/鼠标行为、筛选项 `data-filter-field` / aria、轮次 `data-action` / 定位不布局保护、脚注顺序、能力计数、紧凑卡（7/10 padding、gap 3、单行标题、无 top/网格/foot/actions）全部保留。**只改 Client**：无 Host/DDL/路由/状态机/审批变更。
- **整合方式**：本轮在 v0.5.12 `b68e7f5` 之上完成（并行会话的 v0.5.12 文件与文档完整保留）。实现提交 `0d1f3a2`、原型/契约 `1b3623a`，随后统一发版 v0.5.13。无冲突：v0.5.12 仅新增 foreign 数据源/卡片/开关，本轮改卡片统一结构，二者交集在 BoardPage 的顶行 flags（`ownerTag` 与 `cardBadges` 同放 `.dshc-board-card-top`，紧凑卡保留 ownerTag）。
- **测试**：全量 **1283/1283**（含 `foreign-sessions.test.ts` 9/9）；client harness 全部 PASS，含新增 `board-unified-card.mjs` **15/15**（五列八状态 fixture：顶行工作区 chip、两行属性网格、review round-well/关键词 well、queued 角标、旧记录降级、各列原脚注/运行信息），`board-conclusion-tags` 新断言、`board-panel`、`board-round-time`、`interact` 适配；`foreign-sessions.mjs` **35/35** 原样通过；真实 Chrome 几何验证 `tools/dev/board-unified-shot.mjs`：暗/亮 × 252/220/196/164 共 8 组 × 8 卡无横溢/无裁切、时间与能力可见、工作区 `background-color` 非透明且含 folder icon；原型 `review-card-unified` 83/83、27 张截图重拍。证据见 `docs/validation/board-card-unified-2026-12-25/REPORT.md`；契约补丁 `docs/architecture/board-card-unified-contract-patch.md`。
- **部署**：仅 Client（现有 `lib/client.js`）→ 先 **硬刷新 ⌘R**；如界面未变再 **⌘Q 重开 DSH**。安装返回 `restart-required` 时未自动重启。


## 0.5.12 — 2026-12-25

### 新增

- **运行中列展示非 commander 对话（纯 Client 方案 A）**：看板筛选区新增「显示全部对话」，**默认「否」= 只显示 commander 派发任务（等同旧行为）**，每次打开看板回到「否」不持久化；开启后「运行中」列在任务卡之后追加用户直接发起的非 commander 会话卡（`sessionStatus.running` 进行中 + `completionUnread` 完成未读）。数据全部来自 DSH 已有 Client 服务：`ctx.sessions.list`（Host 已按 remoteAccess 过滤，含 running/updatedAt/cwd）、`ctx.uiSession.sessionStatus`（running / completionUnread / mark）、`ctx.get('workspaces').list.archivedSessionIds`；**不改 Host / DSH，不加字段 / 路由 / DDL**。
- **候选范围**：排除 subagent / side / blank / archived；包含其它工作区；被 attach 进 commander 任务的会话算 commander（归属集合 = `binding.sessionId` + `formerCommanders[].sessionId` + `tasks[].primarySessionId` + `tasks[].rounds[].sessionId` + `workSessions[].sessionId`）。排序：进行中在前、完成未读在后，各自 `updatedAt` 降序。
- **分类标签**：会话卡始终带「用户直接对话」；commander 任务卡仅在「显示全部对话」开启时带「指挥官派发」（默认外观不变）。会话卡显示标题、cwd→工作区名、时间、进行中 / 未读 / 上次失败徽标；**整卡点击 → `uiWorkspace.openSession(sessionId)` 跳转**（不打开任务详情；commander 任务卡点击仍开详情）。
- **点击后的消失语义**：完成未读 → 调 `sessionStatus.mark(id,false)` 请求 Host 置读（官方自动 acknowledge 兜底，同一 Host 多前端共享）；进行中 → 本地 dismissed（按 `updatedAt` 版本：仅隐藏 `running && updatedAt <= 记录值 && !completionUnread`，新活动 / 新未读再出现；不写 Host、不落 localStorage、不跨窗口）。同一页面主面板与侧栏页签共用数据源，dismissed 同步。
- **计数 / 筛选 / 隐私**：列头计数 = 任务卡 + 可见会话卡；隐藏运行中列时会话卡一并隐藏；清空筛选复位开关为「否」。既有筛选：priority / sessionId / requirement 为任务维度 → 有值时隐藏会话卡；workspaceIds 按 cwd 精确或最长前缀匹配；keyword 匹配标题或 cwd；time 按 `updatedAt`（`created` 字段无数据 → 范围非全部时隐藏会话卡）。owner 门：读取 `__DSH_REMOTE_ACCESS__`，非 owner（LiveShare 等）不显示开关 / 会话卡，不展示任何会话标题 / 路径；数据源本身亦由 Host 按 remoteAccess 过滤。
- **已知限制（写入 docs/design/foreign-sessions-2026-12-25.md 与验证报告）**：Host 重启后未读清空（DSH 阅读记录只在 Host 内存）；原生壳窗看板无 DSH Client 服务 → 不显示会话卡；dismissed 不跨窗口不持久化；board 面板盖住对话时 sessionStatus 是否隐藏该会话未读未实测（官方 README 已注明该辅助面板限制）；归属集合来自 ≤200 条快照，超出可能误判。
- **测试**：新增 `tests/client/foreign-sessions.test.ts`（9 条：归属集合 / running+unread 候选 / 排除 / dismissed 版本 / 筛选兼容 / owner / 数据源订阅与晚到服务）与 `tests/client/harness/foreign-sessions.mjs`（35 checks，jsdom + 真实 `lib/client.js`：默认否 / 开启 / 标签 / 计数 / 点击跳转 / dismissed / mark 置读 / 工作区筛选 / 隐藏列 / 非 owner / 侧栏页签）；全量 **1281/1281**，全量 client harness PASS，typecheck / build / build:native / verify-bundle PASS。
- **部署**：仅 Client（现有 `lib/client.js`）→ 先硬刷新（⌘R）；必要时 ⌘Q 重开。未自动重启。


## 0.5.11 — 2026-12-25

### 新增

- **待验收卡结论关键词区加外围框**（用户：「关键词这部分也根旁边那种一张外围有个框包起来的效果，这样任务卡的结构就比较统一了」）：看板卡的关键词组容器新增 `.dshc-concl-kw--board`（同一 `role="group"` 容器，不新增内层）——`padding: 4px 7px; border-radius: 7px; border: 1px solid color-mix(in srgb, var(--dsw-alias-label-primary) 10%, var(--dsw-alias-border-l1)); background: color-mix(in srgb, var(--dsw-alias-label-primary) 3%, var(--dsw-alias-bg-layer-1));`，与运行中工具框（`.dshc-activity`，radius 7 / 1px 描边 / 浅底）同规格。无额外 margin（沿用 card gap）；仍在身份区之后、`.dshc-board-card-foot` 发丝分割线之前且是其前一个兄弟；footer 的 1px border-top 保留。
- **仅看板 review 加框**：`TaskModal` 详情/timeline 的 `ConclusionChips`（`.dshc-concl-kw--detail`）无 `--board`，不加框；基础 `.dshc-concl-kw` 仍纯 flex-wrap 无边框/背景。旧记录/待报/无 `conclusionTags`：`conclusionTags.length === 0 ? null` 仍不渲染，无空框/占位；原型 `rc-kw--empty` 不套框。
- 保留：≤5 全部直列、flex-wrap 自然换行、长词 chip 内折行、tone ICON（check/info/alert/cross）、positive/risk 34% & warn 24% 文字轻染、neutral 中性、icon→text 4px（窄卡 3px）、chip padding/负 margin、aria-label/role=group/点击定位/无 tooltip/脚注字段顺序；无 Host/字段/DDL/状态机/审批/locale 改动。
- 加框占宽（16px）后的自然换行：四档 252/220/196/164 全部仍无溢出/裁切/横向滚动；196 的 5 词由 3→4 行、164 若干卡多 1 行（252 4 词 187.3→197.3px、5 词 210.3→220.3px；164 5 词 245→255px、长词卡 301→311px；详见原型 README 高度表）。
- 测试/原型/契约：`tests/client/conclusion-tone-icon.test.ts` **5 条**（+1：--board/样式 token/仅 board/空值不渲染）；`board-conclusion-tags` harness **77/77**（+5：外框容器/样式/基础无框/旧记录待报无空框/详情不加框）；全量 **1272/1272**；原型 `task-card-conclusion` **73/73**（真实 Chrome 四边 1px/radius 7/padding 4px 7px/浅底/旧记录与待报无框/7 卡有框）+ 22 张截图 + 3 对比图重拍；`conclusion-tags-contract-patch.md` §12、原型 README。
- 验证：typecheck / 1272/1272 / build / build:native / verify-bundle PASS / 全量 client harness PASS / m23-e2e 32/32；证据见 `docs/validation/keyword-box-2026-12-25/REPORT.md`。仅 Client（现有 `lib/client.js`、`lib/window.js`）→ 先硬刷新（⌘R），未自动重启。


## 0.5.10 — 2026-12-25

### 修复

- **关键词 chip 的 icon 与文字间距 +2px**（用户：「icon 和文本中间可以空多一点」）：默认实测 **2 → 4px**（窄卡同 +2，1→3px）。不靠简单加 margin（那会改换行）：`.dshc-concl-kw-chip` padding 再平衡（默认 `2px 5px 2px 8px`，旧 `2px 7px 2px 6px`；≤208px `2px 4px 2px 7px`；≤185px `2px 3px 2px 6px`）＋ `.dshc-concl-kw-icon` 负左 margin 与右 margin 同步再平衡（默认 `2.5px 4px 0 -4px`；≤208px `2.5px 3px 0 -3.5px`；≤185px `2.5px 3px 0 -4px`）。总水平占位、文本可用宽度不变 → 四档 252/220/196/164 卡片高度、chip 行数（5 词 3/3/3/5 行、高度 210.3/201/201/245）、≤5 直列、发丝分割线位置逐项与 v0.5.9 相同；无溢出/裁剪；icon 位置不变、文本起点右移 2px。
- **positive（绿色打勾）标签文字改用对应 tone 绿色**：新增 `.dshc-concl-kw-chip[data-tone='positive'] .dshc-concl-kw-text { color: color-mix(in srgb, var(--dshc-concl-tone) 34%, var(--dsw-alias-label-primary)); }`（与 risk 同级 34% 轻染；暗/亮主题取各自 success primary）。neutral 仍继承 `--dsw-alias-label-secondary` 保持中性；warn 24% / risk 34% 原样不变。icon 颜色/形状、aria、点击定位、tooltip、位置/≤5 直列、其它布局全部不变。
- 测试/原型：`tests/client/conclusion-tone-icon.test.ts` **4 条**（新增间距/positive/neutral/warn/risk 样式断言）；`board-conclusion-tags` harness **71/71**（+2 CSS 断言：间距与 positive/neutral/warn/risk 规则）；原型 `task-card-conclusion` **70/70**（真实 Chrome 实测 `iconGap=4`（v0.5.9 为 2）、dark/light positive 文字 G 通道占优、neutral/warn/risk 仍各色；四档高度/行数保持），22 张截图 + 3 张对比图重拍（含亮色）；`task-card-round-time` 144/144 未变；契约 `conclusion-tags-contract-patch.md` §11、原型 README 同步。
- 验证：typecheck / **1271/1271** 测试 / build / build:native / verify-bundle PASS / 全量 client harness PASS（board-conclusion-tags 71/71、board-round-switch 50/50）/ m23-e2e 32/32 PASS；证据见 `docs/validation/keyword-chip-spacing-2026-12-25/REPORT.md`。仅 Client 样式改动（现有 `lib/client.js`、`lib/window.js`）→ 先硬刷新（⌘R），未自动重启。


## 0.5.9 — 2026-12-25

### 新增 / 修复

- **结论关键词 chip 的 5px 圆点 → 按 tone 的语义 ICON**（用户：「每个标签前面的「点」换成符合当前 tone 的以个 ICON 图标」）：`positive=check（勾选）`、`neutral=info（信息 i）`、`warn=alert（警示三角 !）`、`risk=cross（圆 ×）`；内联 SVG 10px / viewBox 0 0 12 12 / stroke `currentColor` 随 `--dshc-concl-tone`（绿/灰/琥珀/红，沿用既有 tone token）。新增共用 `src/client/ConclusionToneIcon.tsx`；`BoardPage` review 卡关键词 chip 与 `TaskModal` 的 `ConclusionChips`（当前轮 + timeline 轮次 reportSummary）同源渲染，无残留 `.dshc-concl-kw-dot`。
- **chip 布局/换行不变**：默认 10px、≤208px 9px、≤185px 8.5px；负左 margin 抵消图标比圆点大的增量（外部占位 = 旧「5px + margin-right 5px」/旧窄卡占位），文本起点、chip 高度、换行行数、≤5 全部直列、关键词块位于发丝分割线上方均保持旧值。图标 `aria-hidden="true" focusable="false"`，chip `aria-label`（含 tone 文案）、原生 button/静态 span、点击定位高亮、无 tooltip 均不变；旧记录/无字段仍不显示、不占位。
- **定位无锚点提示去重**（用户补充：「提示重复了，保留下面那个吧」）：`round-locate.ts` 的 `target === undefined` 分支不再显示上方说明条「第 N 轮没有回报记录，也没有可定位的会话消息；不会伪造回报。」，只保留下方 toast **「第 N 轮没有可定位的回报锚点（不会伪造回报）」**（`data-role="round-locate-toast"`，不滚动、不伪造）。其它降级不变：有回报正常定位 + toast；无回报降级到同轮续派记录 + 说明条 + toast；布局保护说明 + toast；窄屏不切面板。harness `board-round-switch` 断言 `notes=0 / toasts=1` 且文案等价。
- 测试：新增 `tests/client/conclusion-tone-icon.test.ts`（3 条）；`board-conclusion-tags` harness **69/69**（四 tone→icon、形状、aria、全部 chips 无 dot、旧记录无 icon、TaskModal 同款 icon、CSS 无旧 dot、窄卡尺寸/换行规则）；`board-round-switch` 50/50（无锚点仅 1 条下方 toast）；全量 **1270/1270**；原型 `task-card-conclusion` **65/65** + 22 张截图/3 对比图重拍，`task-card-round-time` **144/144**；契约 `conclusion-tags-contract-patch.md` §10 与 `task-card-rounds-contract-patch.md` §5 更新。
- 验证：typecheck / 1270/1270 / build / build:native / verify-bundle PASS / 全量 client harness PASS / m23-e2e 32/32；证据见 `docs/validation/conclusion-tone-icon-2026-12-25/REPORT.md`。仅 Client 改动（现有 `lib/client.js`、`lib/window.js`）→ 硬刷新（⌘R）即可；未自动重启。


## 0.5.8 — 2026-12-25

### 修复

- **点击「第 N 轮」定位不再自动收起左右侧栏**（用户补充要求：「点击了第几轮，在 session 区域定位时候，不要自动收起左侧或者右侧的栏，保持页面的布局状态」）：`round-locate.ts` 不再无条件调用 `layout.selectPanel('conversation')`。改为布局保护优先——主对话面板已渲染（`[data-chat-flow]/[data-chat-node-key]/[data-chat-turn]/[data-conversation-scroll]`）→ 只滚动+高亮，不调用任何 layout 方法；未渲染且宽屏（`innerWidth >= 768`）→ 才调 `selectPanel('conversation')`（已核对 DSH `layout-stores.ts`：宽屏 selectPanel 只改主面板 `activePanelId`，不动左右栏展开/宽度/可见性）；未渲染且窄屏（<768）→ **不调用 selectPanel**（DSH 在 `< SIDEBAR_DRAWER_BREAKPOINT=768` 时 `selectPanel` 会把 `narrowExpanded=false` 自动收起左侧抽屉），只显示说明条+toast「为保持当前布局未切换面板；请先打开会话面板」，不滚动、不伪造回报。
- 继续派发 composer / 空输入确认 / 取消 / 提交 / 详情打开等新增交互仍不触碰 layout（composer 卡内展开、详情沿用既有抽屉）。补回归：`tests/client/round-locate.test.ts` 新增 `conversationVisible` / `canSwitchConversationSafely`（会话可见/窄屏 false、仅未显示+宽屏 true）；harness `board-round-switch.mjs` 增至 **50 checks**，断言多次定位后 `showConversation` 调用数 0、左右栏状态/宽度/可见性快照不变、窄屏 600px 无会话面板不调用 selectPanel 且说明条写明为保持布局未切换、全程布局快照一致。
- 验证：typecheck / **1267/1267** tests / build / verify-bundle PASS / 全量 client harness PASS（board-round-switch 50/50）/ m23-e2e 32/32 PASS；Host+Client 均改 → 安装 0.5.8 后需 **⌘Q 完全退出并重新打开 DSH**；不自动重启。契约 §2.2/§3 与 `docs/validation/task-card-rounds-2026-12-25/REPORT.md` 已更新。


## 0.5.7 — 2026-12-25

### 新增

- **待验收卡轮次切换**（按 `prototype/task-card-round-switch/` 实现）：会话行右端 `‹ 第 N 轮 ›`，只有左右切换（无下拉菜单），边界禁用，默认当前最新轮；切换只改显示——该轮 session 标题、结论关键词、时间脚注、verdict 一起换，不改任务当前态/状态/验收；历史轮显示「正在看第 N 轮（历史）· 任务当前第 M 轮」+「回到当前轮」；确认派发（round+1）后自动回最新轮。仅 review 列详细密度启用，其它列保持原样。
- **Host 每轮摘要（加法，无 DDL）**：`TaskView.rounds?: TaskRoundSummaryView[]`（仅 `status='review'`），`src/host/query/task-rounds.ts` 从 `dispatches[].round + finalTarget.sessionId`（不依赖 `sessions[].round`）、`acceptanceHistory[].reportSummary.conclusionTags`、timeline、acceptance 派生 `sessionId/sessionTitle/sessionMode/conclusionTags/startedAt/endedAt/acceptanceTotal/acceptanceEvidence/hasReport/reportPending/reportOutcome/anchor/fallbackAnchor`；快照与 SSE `task.updated` 共用；旧记录/旧 Host 缺省 → Client 回退旧静态轮次文本，无关键词不渲染占位 chip（仅显示原因条）。
- **点击「第 N 轮」文本 = 定位回报**：删除独立「定位回报」按钮与轮次轨；文本本身是原生 button；`src/client/round-locate.ts` 调 `layout.selectPanel('conversation')`（右侧栏看板亦可切主区），按 Host 锚点找 DSH Chat 节点 `[data-chat-node-key="13:input-message<messageId>"]`（无 messageId 回退 `data-chat-turn`），`scrollIntoView` + 短暂高亮；消息未加载时有界尝试 Chat「加载更早消息」；无回报轮降级到同轮续派锚点 + 说明条「不会伪造回报」+ toast；无锚点只说明不滚动。说明条/toast/高亮为模块级 DOM，切面板后仍生效。
- **Host 轮次回报锚点**：`TaskRecord.roundAnchors?: TaskRoundAnchor[]`（加法字段，落 `extra_json`，最多 30 条）；回报/续派注入 source 带 `anchorKind/taskId/round` metadata，`src/host/tasks/round-anchors.ts` 监听指挥官 `session/event` 的 `user/message`，记录 `messageId/turnId/seq/commanderSessionId`；写入用 Host 事务 + `tasks.put` 保留 `version/updatedAt`（不推进 expectedRevision）。`GET /commander/tasks/:id` 详情同步返回 `roundAnchors`。
- **底部快捷继续派发（纯图标）**：待验收卡 `.dshc-board-card-actions` 新增 `data-action="continue"` 按钮，与相邻操作同一 `.dshc-board-card-icon` 规格（沿用生产既有 22×20 / 14px / 1.8 描边 / currentColor / 1px gap；未按原型独立 demo 手写的 24×22 等数值改动其它列）；`aria-label`/`title`/`data-tip` 写明「继续派发 → 第 N+1 轮」，hover/focus-visible 出提示；点开卡内 composer（1000 字、计数、自动聚焦、Enter 提交 / Shift+Enter 换行 / Esc 取消、空输入先「无批注」确认、取消/Esc 保留草稿）；提交走 Host 现有 `/commander/tasks/:id/continue`（只写批注并通知指挥官，不改状态/轮次），成功后清空收起并显示等待确认行；`pendingContinue` 时不重开只提示。`store.continueTask` 只合并 `pendingContinue` 并 refresh，不整行覆盖 taskSummary。
- **i18n/样式**：`locales.ts` zh/en 新增 `board.round.*` / `board.continue.*`；`styles.ts` 新增轮次切换/提示条/composer/tooltip 规则（新类名避开旧 `.dshc-board-round` 前缀）。
- **测试/文档**：新增 `tests/unit/task-rounds.test.ts`、`tests/integration/task-rounds.test.ts`、`tests/client/round-locate.test.ts`、`tests/client/harness/board-round-switch.mjs`（47 checks，注册 run-harness）；契约 `docs/architecture/task-card-rounds-contract-patch.md`；验证 `docs/validation/task-card-rounds-2026-12-25/REPORT.md`。
- **验证**：typecheck / **1266/1266** 测试 / build / verify-bundle PASS / 全量 client harness PASS（含新 board-round-switch 47/47）/ m23-e2e 回归；Host+Client 均改 → 安装 0.5.7 后需 **⌘Q 完全退出并重新打开 DSH**（仅硬刷新不够）；不自动重启。


## 0.5.6 — 2026-12-25

### 修复

- 任务卡脚注字段顺序统一（task_my1lwn15249860 第 9 轮）：所有状态共用同一 footer —— **时间在最前 → 运行时长/步数（仅 running + runtime 匹配）→ 能力计数（最右）**。运行中从 `13:59 · 38 步 · 今日 11:37` 改为 `今日 11:37 · 13:59 · 38 步`；无新指标/不改文案/不改时长计算；其它列原本时间在前，保持「时间 → 能力」。未配置 runtime 的 queued 仍不显示时长/步数。
- 重排只改共享 `BoardPage` footer：`when` JSX → `data-when-sep` → `<BoardRunStat>`；无按列顺序分支。`BoardRunStat` 仍输出 `duration → · → steps`。
- 窄卡收尾：`.dshc-board-card-when[data-round-time='true']` 加 `display:inline`，修复 v0.5.4 review 区间时间在 ≤208px 被旧 `@container` 隐藏规则吞掉的问题；旧窄卡隐藏绝对时间（保留时长/步数）规则对其它卡不变，`→` 后换行/能力换行规则不变。
- 测试/原型：`card-layout.test.ts` 源码顺序断言；`board-round-time` harness **42/42**（新增 draft/proposed/queued/running/blocked/review/done 顺序 + 今日/非今日 + running runtime 13:59 · 38 步）；原型新增 `?view=order` 7 状态 + `order-w252.png`，verify **144/144**；README/新契约 `board-foot-order-contract-patch.md`。
- 验证：typecheck / **1256/1256** 测试 / build / build:native / verify-bundle PASS / 全量 client harness PASS / m23-e2e 32/32；证据见 `docs/validation/foot-order-2026-12-25/REPORT.md`。仅 Client 改动（现有 `lib/client.js`、`lib/window.js`）。


## 0.5.5 — 2026-12-25

### 新增

- 任务卡时间按本地时区「今天显示「今日」，非今天显示日期」（task_my1lwn15249860 第 8 轮）：`formatBoardTime` 当天 → `今日 10:15`（en `Today 10:15`），非当天仍旧日期短格式；`formatRoundWindow` 同日 `今日 10:20 → 10:44 · 24m`；**跨天端点各自判断**（昨天→今天 `12/24 23:50 → 今日 00:10 · 20m`，今天→明天 `今日 23:50 → 12/26 00:10 · 20m`，都非今天不变）；时长计算不变（`<1m`/`Nm`/`1h`/`1h Nm`）；缺结束/旧记录回退同样随今日规则；本地日界按本地时区。
- 本地化：新增 `board.time.today`（zh `今日`/en `Today`），`BoardPage`（review 区间 + 旧单时间回退）与 `ArchivePane`（共用 `formatBoardTime`）传 `todayLabel`；`formatBoardTime` / `formatRoundWindow` 新增可选 `{ now, todayLabel }`（`now` 可注入测试）；无新 Host 字段、不改状态机/审批/角标/关键词/时长。
- 原型 `prototype/task-card-round-time/` 更新今日场景（9 个场景，基准日固定 2026-12-25）、README 记录跨天端点规则与布局；verify **125/125**；4 张截图重拍。
- 测试：`tests/client/round-time.test.ts` 增至 9 条（今日同天/跨天端点/英文/本地日界）；harness `board-round-time` **27/27**（今日 review 区间、今日旧记录单时间、running 今日 10:15、done 昨日保持日期）；全量 **1255/1255**。
- 契约：`docs/architecture/round-time-contract-patch.md` §6；验证证据见 `docs/validation/round-time-today-2026-12-25/REPORT.md`。
- 验证：typecheck / 1255 测试 / build / build:native / verify-bundle PASS / 全量 harness PASS / m23-e2e 32/32 PASS。仅 Client 改动（无 Host 改动）→ 重装后先硬刷新；`plugin_manager` 仍通用返回 restart-required。


## 0.5.4 — 2026-12-25

### 新增

- 待验收卡底部脚注时间改为「**最后一轮开始 → 结束 · 时长**」（task_my1lwn15249860 第 7 轮）：不再用任务 `createdAt`（第 3 轮的卡仍显示前一天）；本地时区短格式，如同日 `12/25 10:20 → 10:44 · 24m`、跨天 `12/24 23:50 → 12/25 00:10 · 20m`、`<1m` / `1h` / `1h 40m`。仅 review 列；其它列仍用旧单时间。
- Host 加法（无 DDL/迁移，纯派生）：`TaskView` 新增可选 `roundStartedAt`（当前轮 `timeline` 最新 dispatch/continue 的 `at`；缺则 `createdAt`）与 `roundEndedAt`（`deriveStatusEnteredAt` = 进入待验收/回合结束自动进 review 的 `statusEnteredAt`，旧记录 `reportPending.since`/`updatedAt`），仅 `status==='review'` 投影；`src/host/query/round-timing.ts` 的 `roundTimingOf`；快照与 SSE `task.updated` 共用 `buildTaskView`。
- Client：`board.ts` 新增 `formatRoundWindow` / `formatRoundDuration`；`BoardPage` 只在 review 用轮次时间，旧 Host 缺字段 → 旧 `formatBoardTime` 回退；结束时间缺失 → 只显示开始（无箭头/时长）；`→` 处拆两段非断行文本（`.dshc-board-card-when-part`），窄列优先在箭头后换行；`data-round-time='true'` 的脚注允许换行、能力计数空间不足时换行右对齐（仅新脚注 CSS 规则，旧脚注不受影响）。
- 原型：新增 `prototype/task-card-round-time/`（8 场景、四档卡宽 252/220/196/164、无头 Chrome verify **113/113**、4 张截图）；README 记录字段来源/格式/布局指标。契约：`docs/architecture/round-time-contract-patch.md`；`task-state-machine-final.md` 注记。
- 测试：新增 `tests/unit/round-timing.test.ts`、`tests/client/round-time.test.ts`（10 条）、`tests/client/harness/board-round-time.mjs`（26 checks，注册 run-harness）；全量 1251/1251。
- 验证：typecheck / 1251 测试 / build / build:native / verify-bundle PASS / 全量 harness PASS / m23-e2e 32/32 PASS；证据见 `docs/validation/round-time-2026-12-25/REPORT.md`。Host + Client 均改，需安装 0.5.4 并完全退出重开 DSH（仅硬刷新不够）；不自动重启。


## 0.5.3 — 2026-12-25

### 修复

- 去除待验收卡结论角标 verdict 的 hover/focus tooltip（task_my1lwn15249860 第 6 轮，用户：「这个悬停提示也不需要了」）：删除 `BoardPage` 的 `conclusionTip` state、`showConclusionTip` / `hideConclusionTip`、滚动/缩放收起 effect、verdict button 的 4 个 tooltip handler 与 `.dshc-concl-tip` JSX；`conclusion-tags.ts` 删除 `tipKey`；`locales.ts` 删除 `board.conclusion.tip.*`、`verdictTip`（zh/en）；`styles.ts` 删除 `.dshc-concl-tip`。**不再有任何结论 tooltip 节点/文案**。
- 角标视觉/语义/显示条件、关键词（已无 tooltip）与点击定位高亮、TaskModal 静态标签、旧记录无关键词、待报卡只留「待报」徽标均不变；角标仍为原生 button，`aria-label` 精简为 `验收结论：{label}`（新增 `board.conclusion.verdictAria`，无旧解释文案），点击/键盘仍开详情；不改 Host、验收状态机、审批逻辑。
- 测试/原型同步：`board-conclusion-tags.mjs` 改为 hover/focus 角标也不出现 `.dshc-concl-tip`、无 `title`/`data-tip`/`aria-describedby`、aria 只含简洁标签、CSS 无 `.dshc-concl-tip`；原型删除 `#tip`/`.tip`/`data-tip`/tooltip 事件与旧 tip 字段，`verify.mjs` 断言无提示元素、无旧文案、角标点击仍开详情（63/63）；删除 `C-tooltip.png` 并重拍 22 张截图；README/契约补丁 §9 同步。
- 验证：typecheck / 全量 1241/1241 测试 / build / verify-bundle PASS / 全量 client harness PASS（board-conclusion-tags 46/46）/ m23-e2e 32/32 PASS；证据见 `docs/validation/conclusion-tags-verdict-tip-2026-12-25/REPORT.md`。仅 Client 改动（`lib/client.js`、`lib/window.js`）。


## 0.5.2 — 2026-12-25

### 修复

- 去除待验收卡底部结论关键词 chip 的 hover/focus tooltip（task_my1lwn15249860 第 5 轮，用户：「这个悬停提示没有意义，去除」）：不再显示 `{关键词} · {tone 含义}（点击查看完整结论）` 提示框；`BoardPage` 关键词 button 移除 `onMouseEnter/onMouseLeave/onFocus/onBlur` 的 tooltip 逻辑，`locales.ts` 删除不再使用的 `board.conclusion.tagTip` 与 `toneDesc.*` 文案（zh/en）。**角标 verdict 的 hover/focus tooltip 保留**；关键词本身、样式/位置/上限/点击定位高亮/键盘可达（原生 button + `:focus-visible`；Enter/Space 原生触发）不变；不改 Host、不改验收/审批逻辑。
- 测试/原型同步：`board-conclusion-tags.mjs` 改为断言 hover/focus 关键词不出现 `.dshc-concl-tip`、无 `title`/`data-tip`、aria 不含 tone 含义/点击提示；角标 tooltip 仍出现；原型 `tagChip` 去掉 `data-tip`、`verify.mjs` 增加 Chrome CDP 实测 Enter/Space 触发详情 + 高亮（61/61）；重拍截图（C-tooltip 改为角标 verdict 提示）。
- 验证：typecheck / 全量 1241/1241 测试 / build / verify-bundle PASS / 全量 client harness PASS（board-conclusion-tags 40/40）/ m23-e2e 32/32 PASS；证据见 `docs/validation/conclusion-tags-keyword-tip-2026-12-25/REPORT.md`。仅 Client 改动（`lib/client.js`、`lib/window.js`）。


## 0.5.1 — 2026-12-25

### 修复

- 待验收卡「待整理」与既有「待报」角标重复（task_my1lwn15249860 第 4 轮，用户：「待整理和待报重复了，保留「待报」即可」）：`reportPending` 的 review 卡不再渲染结论角标（`conclusionVerdictOf` 对 `reportPending` 返回 `undefined`），只保留既有「待报」徽标；其它角标（证据 n/n、缺 N 项、部分交付、无验收项）与关键词逻辑不变，不改 Host 契约/验收状态机。
- 测试/原型同步：`tests/unit/conclusion-tags.test.ts` 与 `tests/client/harness/board-conclusion-tags.mjs` 断言待报卡无 `.dshc-concl-verdict`、保留 `.dshc-board-badge[data-tone='report']`、无关键词块；原型待报样卡同步（verify 55/55，harness 38/38）。仅 Client 改动（`lib/client.js`、`lib/window.js`）。
- 验证：typecheck / 全量 1241/1241 测试 / build / verify-bundle PASS / 全量 client harness PASS / m23-e2e 32/32 PASS；证据见 `docs/validation/conclusion-tags-dedupe-2026-12-25/REPORT.md`。


## 0.5.0 — 2026-12-25

### 新增

- 待验收卡片「结论标签」（task_my1lwn15249860，用户拍板 C 方案：**右上角结论徽章 + 底部结论关键词**）：`commander_task_report` 新增可选 `conclusionTags: [{text, tone}]`（≤5 条、每条 ≤16 字；trim/折空白/去重/取前 5/超限截断、非法 tone → neutral，**不因标签拒绝报告**），tone 四档 `positive|neutral|warn|risk` 由指挥官落库；随 `reportSummary.conclusionTags` 存储（下一轮 `commander_task_dispatch` 随摘要归档进 `acceptanceHistory`、当前轮清空）。不做 `conclusionHeadline`。
- 快照 / SSE：`buildTaskView` 把 `conclusionTags` 与 `reportOutcome` 投影进 `TaskView`（`GET /commander/state` 与 `task.updated` 共用，无新 SSE 事件）；详情 `reportSummary` / `acceptanceHistory[].reportSummary` 自动带；`commander_task_get` 的 `summaryView` 与 output schema 同步。无 DDL、无迁移、旧记录/旧 Host/旧 Client 兼容（无字段 → 不显示关键词）。
- Client 看板（仅 review 卡）：角标 verdict 由现有计数 / `reportPending` / `reportOutcome` 派生（证据 n/n、缺 N 项、待整理、部分交付、无验收项）；底部关键词 ≤5 个全部直列（**无 +N / 无收起 / 无浮层**），中性浅底 + 发丝内描边 + 5px 色调圆点（risk/warn 文字轻染），自然换行、长词在 chip 内折行不省略；**位于身份区之后、`.dshc-board-card-foot` 发丝分割线之上**（foot 保留 border-top）。hover/focus tooltip、点词 → 详情并高亮该词、点角标/整卡 → 详情、键盘可达、窄屏（≤700px / coarse）点击高度 ≥24px；紧凑密度与非 review 卡不渲染。
- 详情（TaskModal）：左侧 meta 列新增「结论关键词」区；timeline report 详情的当前/历史轮次也显示该轮关键词；从看板关键词进入时高亮并滚到该区。
- 文档：`docs/architecture/conclusion-tags-contract-patch.md`（加法契约）；`docs/architecture/task-state-machine-final.md` 的 get 输出与 report 段补注；提示词（`prompt.ts` 4a / session-stopped-notice）与工具描述补 `conclusionTags` 写法（只从本轮报告提炼、不新增事实、不复述验收计数）。
- 测试：新增 `tests/unit/conclusion-tags.test.ts`、`tests/unit/report-tool.test.ts` 3 例、`tests/integration/shared-session.test.ts` 快照/SSE/详情投影、`tests/integration/m5-continue.test.ts` 归档/清空、`tests/unit/tool-output-schema.test.ts` 带标签 get、`tests/client/board.test.ts` 轮次、`tests/client/harness/board-conclusion-tags.mjs` 38 例（真实 bundle + jsdom：有界/6→5/长词/旧记录/无 +N/DOM 在分割线前/tooltip/点词高亮详情）。
- 验证：typecheck、全量 **1241/1241** 测试、build、verify-bundle PASS、全量 client harness PASS（含新增 board-conclusion-tags 38/38）、m23-e2e 32/32 PASS。证据见 `docs/validation/conclusion-tags-2026-12-25/REPORT.md`。
- Host 与 Client 均改：安装后需**完全退出并重新打开 DSH** 才生效，硬刷新页面不够；不自动重启。


## 0.4.18 — 2026-12-24

### 修复

- 修复工作区摘要更新后指挥官设置页不显示/延迟显示（task_my1dgdg20bc47a）：Host 整帧 snapshot 的 `rev` 取自异步 `buildSnapshot` 开始；构建期间若有其它 SSE 广播（如运行中任务的 `task.updated`）推进 hub.rev，客户端已按帧 `id:` 应用更高 rev，随后 `snapshot.data.rev` 落后，被客户端 `applySnapshot` 的 rev 守卫整帧丢弃。工作区摘要只随 snapshot 下发，于是停在旧值「未填写摘要 0/500」。
- 修复：新增 `snapshotAtHubRev()`（构建后 rev 与 hub 不一致时重读 ≤5 次；仍不一致则按当前 hub.rev 对齐整帧）与 `broadcastSnapshot()`（对齐后在同一同步块立即 broadcast）；所有 snapshot 出口统一走它：工作区摘要写入广播、`PUT /commander/config`、`PUT /commander/workspaces`、标题预热广播、SSE attach 首帧、`GET /commander/state`（refresh/轮询）。
- 关闭再打开设置只是重新挂载 `CommanderSettingsSection`，读的仍是同一页面级 store 的旧 `state.workspaces`；修复前挂载只 `loadConfig()` 没有 `store.refresh()`。现在设置页挂载时主动 `store.refresh()` 拉一次整帧快照。
- 验证：typecheck / 全量 1231 测试 / build / verify-bundle 通过；新增两条 rev 竞态集成测试（旧 Host 代码上失败）、settings-v4 harness 50/50（新增挂载与重开 refresh 断言）；全量 client harness 32 脚本 PASS，m0 20/20、m1 56/56、m23 32/32。证据见 `docs/validation/workspace-summary-latency-2026-12-24/REPORT.md` 与 `docs/validation/release-v0.4.18-2026-12-24/REPORT.md`。
- Host 与 Client 均改：安装后需**完全退出并重新打开 DSH**才生效，硬刷新页面不够。

## 0.4.12 — 2026-12-23

### 修复

- 修复 DSH 全屏前台时审批/提问/派发待处理的外壳提示不显示（task_mxzkcw952d19d5）：macOS 球窗/气泡窗由普通 NSWindow 原地重分类为 NSPanel，启用 NonactivatingPanel + Transient/CanJoinAllSpaces/FullScreenAuxiliary/IgnoresCycle + NSStatusWindowLevel(25)，每次显示及面板模式重置置顶后重应用；球窗保持不抢键盘焦点，气泡窗保持快捷输入可聚焦。
- 验证：typecheck / 全量 1221 测试 / build / Rust 5 测试 / build:native 通过；新壳球窗与气泡窗 layer=25、on-screen，真实 window bundle 审批气泡探针与焦点探针 PASS。证据见 `docs/validation/shell-attention-above-fullscreen-2026-12-23/REPORT.md`。

## 0.4.11 — 2026-12-23

### 优化

- 派发 attach / 候选上下文读取改用 DSH projection cache：对 `listSessions()` 的 header 调 `getProjectionsFromCache` 取 `title` 与 `sessionListMetadata.lastPromptAt`，零日志 I/O；仅缓存缺失、旧格式或空标题时回退 `readTitleSnapshots`。候选 `lastActiveAt` 在 `lastPromptAt` 可用时取 `max(createdAt, lastPromptAt)`，否则保持旧公式（task_mxyvzodk4b1a34）。
- attach 内容读取默认走 `readSnapshotViaPersistence` 直读单会话持久化句柄，不再每个会话都经 `sessionQuery.readSession()` 触发的全库 `list()`；live、句柄不可用或读取失败时回退 `readSession`。
- 验证：typecheck / 全量 1221 测试 / build / build:native 通过；隔离基准（603 会话 / 20 工作区 / topN=40，IO 为模拟延迟）中位 480.2ms → 38.9ms，冷标题读取 id 563 → 9、`readSession` 40 → 0、直读句柄 0 → 40；详见 `docs/validation/dispatch-projection-cache-2026-12-22/REPORT.md`。

## 0.4.10 — 2026-12-22

### 优化

- 任务卡 Timeline 进度条：进行中段由青色改为主题品牌蓝（`--dsw-alias-brand-primary`），与已完成段的绿色明显区分；进行中段新增 1px 轨道色分隔线与 1.6s 循环流光（`dshc-wtl-active-flow`），`prefers-reduced-motion: reduce` 下自动降级为静态蓝色。已完成段含义不变，DOM 结构、Host 与契约未改（task_mxyvc8gpd5f129）。
- 验证：typecheck / 全量 1214 测试 / build:client 通过；Timeline harness 33/33、响应式 Chrome harness 82/82；Chrome CDP 实测暗色下 done `rgb(34,197,94)`、active `rgb(79,139,255)`，流光 transform 随时间变化，减动效下动画关闭；证据见 `docs/validation/timeline-active-motion-2026-12-22/REPORT.md`。

## 0.4.9 — 2026-12-21

### 修复

- 修复任务卡 Timeline 进度徽章的响应式布局（第 3 轮用户反馈，task_mxwrbd8s364535）：进度条不再有 100px 上限，也不会在窄卡被 `display:none` 隐藏；`flex: 1 1 0` 在宽卡铺满剩余宽度，最窄可用列宽（180px 列 / 162px 卡）仍有约 52px 的可辨识进度条。
- 百分比改为固定 3ch 右对齐数值 + tabular-nums + 固定最小宽，0% / 20% / 75% / 100% 的右缘位置一致；品牌/进度条/百分比/展开箭头统一 gap。窄卡（内容宽 ≤200 / ≤166）按优先级收起「当前」前缀与 Timeline 品牌字、收紧间距与字号，保留图标、进度条、百分比与当前阶段；浮层大进度条仍铺满内容宽，浮层内容与交互不变。
- 验证：typecheck / 全量 1213 测试 / build / verify-bundle 通过；新增 Chrome CDP 响应式布局 harness 82/82（列宽 180/182/214/270 与 2000 宽视口，暗亮主题，卡片 162/164/196/252/368px），主 Timeline harness 33/33；生产 CSS 的窄/中/宽与暗亮截图见 `docs/validation/task-card-work-timeline-responsive-2026-12-21/REPORT.md`。

## 0.4.8 — 2026-12-21

### 新增

- 看板任务卡「工作会话 Timeline」C 进度徽章（task_mxwrbd8s364535，用户拍板）：仅任务状态 `running` / `blocked` 的详细密度卡显示；闭合态为一条可点徽章（Timeline 图标 / 微进度条 / 整数百分比 / 已完成阶段数 / 当前阶段），点击在 BoardPage 根层打开 364px 悬浮详情（计划标题、大号百分比、四段图例、完整阶段列表与当前备注），支持 Esc、点外关闭、关闭按钮与焦点归还；`queued` / `review` / `done` / `draft` / `proposed` / `cancelled` / `archived` 与 51px 紧凑密度不渲染。
- Host 由 `task.primarySessionId` 读工作会话的 `sessionProjections` `timeline` 投影，按 `activeTreeId` 选树并按 dsh-timeline `measureAll` 同口径派生加权进度、分段与顶层阶段（父子树 `children` 递归；只算叶阶段完成数）。快照与 SSE `task.updated` 同源；`plugin:timeline/*` 后重推受影响主会话的 running/blocked 行；非 live 的 blocked 任务用 `getProjectionsFromCache` 零 I/O 兜底。
- 默认取舍：整数百分比（四舍五入，未完成封顶 99，整树 done 才 100）；未开启插件 / 无数据 / 空树 / 全 retired / 全 pending 且 0% 整块省略且不占位；active 但 0% 仍显示 0% + 当前阶段；不回退旧轮 assignments；共用主会话的多个任务显示同一棵工作会话 Timeline。
- 验证：新增 Host 派生/投影单测、Host 快照+SSE 集成测试、Client 纯逻辑与样式测试、真实 client bundle + jsdom 的 `board-work-timeline.mjs` 33 项交互 harness；typecheck / 全量 1213 测试 / build / verify-bundle 通过。

## 0.4.7 — 2026-12-21

### 修复

- 修复 DSH 0.3.0-rc3 下指挥官外壳浮窗显示 `unauthorized`：`/commander` 前缀路由注册补充 WebServer `auth` 选择器，仅对有效 commander 壳窗 token（`/commander/window?token=`、`commander_window` cookie 或 `X-Commander-Window-Token` 头）按 `anonymous` 放行，其余请求继续走 DSH 自身 `required` 鉴权；壳窗页面、API 与 SSE 恢复，无效或缺失 token 仍被拒绝（task_mxw2r3wfe7da42）。
- 回归测试与隔离 rc3 实机证据见 `docs/validation/commander-window-unauthorized-2026-12-21/REPORT.md`。

## 0.4.6 — 2026-12-20

### 修复

- 删除工作区后指挥官配置页不再残留已删除工作区，保存不再报 `unknown_workspace`：`GET /commander/state`、`commander_workspace_list`、派发候选/会话目录统一以 DSH `workspaceRegistry` 为权威，只展示仍注册的工作区（仅 registry 不可用时回退 commander 存储）；`PUT /commander/workspaces` 忽略旧草案里已删除但存储有残留记录的工作区并随整体替换清掉残留，正常注册工作区的开关/摘要/策略/权限照常保存，从未注册的 id 仍按契约拒绝；Client 设置页草稿与保存前同步剔除非当前列表的工作区行（task_mxumas9y293a3c）。
- 已删除工作区相关根因、测试与 DSH 0.3.0-rc3 隔离 profile 回归证据见 `docs/validation/deleted-workspace-config-2026-12-20/REPORT.md`。

## 0.4.5 — 2026-12-19

### 兼容 DSH 0.3.0-rc3

- Host 工具可见性适配：DSH 0.3.x 改用 `ctx.tools.include(AgentToolRegistry)` + 按 Agent 的 `set(agent, names)`；在插件加载、`agent/created`、绑定与换任（`onBound` → `tools.sync()`）时同步当前指挥官会话。DSH 0.2.x 旧宿主保留 `register(definition, { when })` 回退；`execute` 内的 `ensureCommanderScope` 二次校验不变。
- Client `uiSession.sessionStatus` 适配：0.3.x 已拆为独立 Cordis 服务，改为经 `ctx.get('uiSession.sessionStatus')` 解析并加动态 inject 刷新；旧版 `uiSession.sessionStatus` 普通属性路径保留，缺失/未注入时仍降级为空源。
- `engines.dsh` 放宽为 `>=0.2.0-rc.2 <0.4.0`（覆盖 0.3.0-rc3；`includePrerelease` 兼容检查通过）。

### 测试

- 新增 Host AgentToolRegistry/listener/绑定同步与真实 rc3 装配/客户端独立状态服务回归测试。

## 0.4.4 — 2026-12-18

### 修复

- 浮球黄色角标不再计入受阻/待验收任务：`deriveBallBadge()` 仅保留派发确认与审批两类可操作待处理数，仅存在受阻任务时浮球右上角不再显示黄色 1；受阻状态、看板列计数、悬停胶囊及 `deriveCommanderBadge()` / `deriveBadgeHints()` 规则保持不变（`task_mxsw4d0ib34ca6`）。

本文件记录 dsh-commander 的版本变更摘要；各项改动的验证证据见 `docs/validation/` 下对应报告。

## 0.4.3 — 2026-12-17

### 修复

- 受阻且会话已停止的任务卡不再显示「暂停会话」按钮：Host 快照与 SSE `task.updated` 补充 `sessionLive` / `sessionRunning`（按 sessions live、agents 状态、当前轮回合边界与 work link 派生），Client `canPauseTask` 按会话实际运行状态控制暂停按钮（`running` 需会话 live 且回合在跑、`queued` 需会话 live、`blocked` 仅 `keepSession` 残留会话仍在跑时显示）；卡片与详情菜单共用同一判定（`task_mxrkchp3874aa3`）。
- 运行中卡片移除「较久无新事件」提示：删除 stall 判定/降级分支、停顿定时器、样式与中英文文案，活动块仅保留「会话已停止 / 事件流已断开」环境降级文字；Host `lastEventAt` 数据字段保留（`task_mxrkatvzcd7726`）。

## 0.4.2 — 2026-12-15

### 新增（仅 Client 半）

- 看板任务卡标题点击复制「标题 taskId」并短暂提示「已复制」，点击标题不打开任务明细；卡片其他区域交互不变（`d51f06a`）。
- 对话输入框 `@` 新增「看板任务」来源（`commander-tasks`）：仅绑定的指挥官会话出现候选，列出当前看板活跃任务（排除回收站），支持按标题或任务 ID 过滤，选中插入「标题 taskId 」（`d51f06a`）。

### 修复

- 看板任务明细加载中按 Esc/关闭后，过期请求返回不再重新弹出明细弹框（请求序号丢弃过期结果）；再次点击卡片才重新打开（`d51f06a`）。

## 0.4.1 — 2026-12-14

### 修复

- 人工依赖变更静默 context 注入 `[task-dependencies-changed]`：人工修改任务依赖后，在下一次对话注入静默 context（含 before/after/added/removed 等），且不触发模型回复（`1f3ccc7`）。
- 看板列内滚动/裁剪后依赖连线按实际可见卡片重算：只连接两端完整可见的卡片、无悬空线；筛选与清空筛选后同步重算（`0340cde`）。

## 0.4.0 — 2026-12-14

### 存储

- 业务表（`tasks` / `dispatches` / `sessions` / `workspaces` / `board_edits`）迁移至 SQLite：
  `<DSH_HOME>/storages/commander/commander.sqlite3`（`node:sqlite`，WAL，事务写）。
  现有 JSON 数据自动迁移并保留备份；`config` 继续使用 per-record JSON；删除无写入方的 `commands` 死表。
- 新增迁移/修复脚本 `scripts/migrate-json-to-sqlite.mjs`。
- `.gitignore` 忽略 SQLite 运行数据文件（`*.sqlite3` / `-wal` / `-shm` / `-journal` / `.lock`）与插件测试产物。

### 本批修复（9 项）

- 注入标题轮次位置统一为「类型 · 任务名 · 第 N 轮」（`609e616`）
- steer 注入改为普通用户消息呈现并保留审计元信息（`80626c8`）
- 人工改动依赖是否注入 context 的检查结论记录，只查不改（`cc86d0f`）
- 任务依赖上限从 5 放宽到 20（`0c3ce0e`）
- 看板筛选后依赖连线按当前可见卡片重算（`c5115aa`）
- 看板工作区名称缺失时回源解析并兜底展示，不再裸露 workspaceId（`e557690`）
- 看板取消后卡片立即移出活跃列表并保持多端一致（`f10abe4`）
- 回收站支持恢复已取消任务并重算下游（`7b9bd39`）
- 桌面壳与 DSH 内看板未读状态统一由 Host 单源同步（`5805e92`）
