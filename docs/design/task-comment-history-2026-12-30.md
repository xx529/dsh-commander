# 任务卡评论区 · 历史评论展示界面设计

> 日期：2026-12-30 · 状态：**设计待确认（本轮只设计 + 出图，不实现）**
> 范围：`dsh-commander` Client 看板**详细任务卡底部评论区**（`BoardCommentComposer`）。并说明 `TaskModal` / `ArchivePane` 的现状与复用边界。
> 边界：本轮只在 `docs/design/` 新增设计文档、效果图与隔离预览；**未改** `packages/` 源码 / 样式 / i18n / 测试；未提交、未发版；未动他人未提交改动。
> 数据：目标卡的前 2 条评论、归档任务的 4 条评论来自 2026-12-30 的只读本地快照（原样）；其余状态样例为示意值，均在图和文中标注，不冒充真实记录。

> **第 2 轮落地（2026-12-30 晚）**：用户确认「这个设计可以，可以按照这个实现」，并做两处调整：① 任务卡评论区两行小字「只通知指挥官…」「独立保存，不随时间线折叠」**移除**（`board.comment.persisted` 键删除；`board.comment.hint` 仍被 TaskModal 评论栏使用而保留，本轮不改 TaskModal）；② 评论时间**当天只显示 `HH:mm`**，非当天同年 `MM-DD HH:mm`，跨年 `YYYY-MM-DD HH:mm`，完整到秒仍在 `title` / `datetime` / `aria-label`。实现已按该口径落地并发布 **v0.5.54**；验证见 `docs/validation/task-comment-history-2026-12-30/REPORT.md`。下文 §3–§7 中与这两处冲突的描述以这段为准（其余默认口径按本稿确认）。

## 0. 结论先行（推荐方案）

1. **点评论图标 = 展开一个「评论区」，而不是只弹输入框**：卡片底部变成彼此相连的一块 — 标题行（`评论` + 总数 + 收起）→ 原有提示 → **已有评论（可滚动）** → **固定在下的 composer**（textarea / 字数 / 发送 / 取消，全部沿用现有真实控件）。
2. **不编字段**：只用 `TaskComment` 的真实字段（`author / at / text / round / parentId / notifiedAt / status` 等）。回复只挂在被回复的顶层用户评论下（`parentId`，schema 保证只有一级），显示一级缩进 + 竖线；不画不存在的更深层级、已读、编辑、删除、头像 URL、作者姓名。
3. **每条消息一眼看清**：角色头像（你=紫 / 指挥官=蓝，沿用详情时间线角色色）+ **作者** + **第 N 轮** chip + **绝对时间**（完整时间在 `title` / `datetime` / `aria-label`）。当 `comment.status` 与任务当前状态不同时，补一个 `评论时 · 待验收` 这类 amber chip。`notifiedAt` 缺省的**用户**评论显示 `未通知指挥官`（真实字段语义）。
4. **窄卡也能读**：真实卡宽在 1440 视口是 **252px**（不是 300–400；1280 视口 220px，归档卡 297.5px）。列表最高 `min(272px, 42vh)`、内部滚动，输入区永远可见；正文 11/17px，**最多 5 行**后 `展开全文` / `收起`，`pre-wrap` + `anywhere` 断行。
5. **关键数据事实（决定实现方式）**：看板快照与 SSE `task.updated` 的任务行是 `buildTaskView`，**不含 `comments`**；`comments` 只在 `GET /commander/tasks/:id` 的 detail 里（以及部分 taskSummary 响应里顺带）。因此：**打开评论区按需拉详情**；SSE 更新时按 `task.updatedAt` 变化**重拉 detail**；发送成功后也**重拉 detail** 再替换本地 pending。归档列表行同样不含 comments → 归档卡打开评论区也要拉 detail。
6. **相对现状的明确行为变更**（需确认，见 §7）：发送成功**不再关闭并清空评论区**，而是保留评论区、清空并聚焦输入框、把新评论追加到列表末尾并滚到可见；评论图标改成**再次点击可收起**；列表不在底部时新回复只浮 `↓ N 条新回复` pill，不抢滚动位置。
7. **出图方式**：用真实 `lib/client.js` 的真实 `BoardPage` / 任务卡 / 按钮组件 + 真实 `styles.ts` / `window-styles.ts` token，在 jsdom 中渲染；只在**评论区**注入提案 DOM/CSS（`preview-src/tray.css`）。无头 Chrome 暗色、1440×1000（英文 1280×900）、**DPR 2×** 截图。归档图是真实 `ArchivePane` + 真实归档评论。

---

## 1. 先看效果图

全部图片位于 [`docs/design/assets/task-comment-history-2026-12-30/`](assets/task-comment-history-2026-12-30/)。图片为 2× DPR 的 PNG，**图内自带「设计预览 / 示意数据」标记或说明页眉**。

| # | 文件（相对 `assets/task-comment-history-2026-12-30/`） | 展示状态与读法 |
|---|---|---|
| 01 | [`01-main-board-dark.png`](assets/task-comment-history-2026-12-30/01-main-board-dark.png) | **主效果（整页）**：1440×1000 暗色五列看板；待验收列目标卡「设计任务卡元信息 chip 的悬停浮窗内容」评论图标处于展开态，底部显示 **2 个讨论串 / 4 条消息**（2 条真实评论 + 2 条示意）+ 输入区；旁边运行中列是真实在板任务。卡片文字区域保持原样，焦点环是真实 textarea `:focus` 态。 |
| 02 | [`02-main-card.png`](assets/task-comment-history-2026-12-30/02-main-card.png) | **主卡特写 + 设计备注**：同一张卡的评论 tray 放大；右侧标注标题行、作者 / 轮次 / 时间、一级缩进回复、滚动区、输入区与真实字段范围。 |
| 03 | [`03-states-empty-loading-error.png`](assets/task-comment-history-2026-12-30/03-states-empty-loading-error.png) | **空态 / 加载中 / 加载失败**：三张同卡并排。空态一行提示、不占高度；加载中一行 spinner；失败态内联 warn + `重试`，textarea 仍可用。 |
| 04 | [`04-many-threads-scroll.png`](assets/task-comment-history-2026-12-30/04-many-threads-scroll.png) | **很多条**：20 条示意评论 / 10 个讨论串；顶部显示 `更早的 4 条`，列表内部滚动（6px 细滚动条）到最新；头部计数 20 是全部消息数，输入区固定可见。 |
| 05 | [`05-new-reply.png`](assets/task-comment-history-2026-12-30/05-new-reply.png) | **新回复到达（A/B）**：A 你上翻看旧评论时（列表不在底部），底部浮出可点击的 `↓ 1 条新回复`，滚动位置不动；B 点击后（或本来就在底部）滚到新回复并高亮，仍挂在原评论下。 |
| 06 | [`06-long-comment.png`](assets/task-comment-history-2026-12-30/06-long-comment.png) | **长评论（A/B）**：A 默认折叠为 5 行 + 省略号 + `展开全文`（回复仍完整）；B 展开后全文仍被列表滚动区约束，`收起` 在正文末（图为滚到正文末的样子）。 |
| 07 | [`07-sending-sent.png`](assets/task-comment-history-2026-12-30/07-sending-sent.png) | **发送（A/B）**：A 发送中 — textarea/按钮禁用、按钮 `发送中…`、底部本地 pending 行（半透明、不计入计数 4）；B 成功后计数 4→5，新评论追加并滚到可见、高亮、短暂显示 `✓ 已通知指挥官`，输入框清空并保持焦点，评论区不关闭。 |
| 08 | [`08-english-narrow.png`](assets/task-comment-history-2026-12-30/08-english-narrow.png) | **English + 窄卡**：1280×900 视口，真实卡宽 **220px**；英文资源 + 新增 i18n 文案，meta 自动换行，正文不横向滚动。 |
| 09 | [`09-archive-real-comments.png`](assets/task-comment-history-2026-12-30/09-archive-real-comments.png) | **归档 / 已取消仍可评论（真实归档数据）**：真实归档任务「排查本机 Tailscale 状态与问题」+ 4 条真实评论（2 轮 × 2 位作者），显示 `第 1/2 轮` 与 `评论时 · 待验收 / 已验收` chip。 |
| 10 | [`10-unnotified.png`](assets/task-comment-history-2026-12-30/10-unnotified.png) | **通知失败**：`notifiedAt` 缺省的用户评论，正文下显示一行 amber `未通知指挥官`（带 title 说明）；评论仍保存成功。 |
| 11 | [`11-archive-board-dark.png`](assets/task-comment-history-2026-12-30/11-archive-board-dark.png) | **归档页上下文**：真实回收站页（1440×1000 暗色）里展开的归档卡评论区，说明它在页面里的位置与尺寸（卡宽 297.5px）。 |

> 预览页（静态、可浏览器打开）：`assets/task-comment-history-2026-12-30/preview/` — `01-main-board.html` 为整页；`02-main-card.html` … `10-unnotified.html` 与上表说明页一一对应。它们只是设计预览，**不是生产实现**；`preview-src/` 存了生成脚本与 `tray.css` 提案样式。

---

## 2. 现状核对（实读源码，2026-12-30）

### 2.1 `TaskComment` 真实字段

来源：`packages/dsh-commander/src/host/schema.ts:297-313`（Host）、`src/client/types.ts:838-849`（Client view，字段一一对应）。

| 字段 | 类型 | 含义（源码注释/实现） | 本设计是否使用 |
|---|---|---|---|
| `id` | `string` | 评论 id，如 `cmt_…` | 仅作列表 key / 状态归属；不展示 |
| `author` | `'user' \| 'commander'` | 唯一作者身份来源；**没有姓名、头像 URL、角色头衔** | 显示为 你 / 指挥官 + 角色图标 |
| `text` | `string` | 原文；Host 会 trim；上限 `TASK_COMMENT_MAX` = 4000 字符（按 code point，`Array.from` 计数） | 正文；`pre-wrap`，长文折叠 |
| `at` | `number`（epoch ms） | 写入时间 | 绝对时间；完整时间放 `title`/`datetime`/aria |
| `round` | `number` | 写入时的 `task.round ?? 1` | `第 N 轮` chip |
| `requestId` | `string` | 幂等键（同一 requestId 重投不重复写） | **不展示**（内部） |
| `parentId?` | `string` | 仅指挥官回复有；指向被回复的**顶层用户评论** id | 讨论串分组、一级缩进 + 竖线 |
| `commanderSessionId?` | `string` | 回复的指挥官会话 id（可缺省） | 不展示（可作实现排查） |
| `notifiedAt?` | `number` | 评论写入后成功注入指挥官的时间；**缺省 = 已落库但尚未唤醒** | 缺省的用户评论显示 `未通知指挥官`；刚发送成功短暂显示 `已通知指挥官` |
| `status?` | `TaskStatus` | 评论当时的任务状态（仅上下文/审计展示，不参与状态机） | 与当前 `task.status` 不同时显示 `评论时 · {状态}` |

**Schema / 服务约束（必须遵守，不要设计不存在的层级）：**

- 回复只能指向「顶层用户评论」：`target.author === 'user' && target.parentId === undefined`，否则 `invalid_request`（`src/host/tasks/comments.ts:207-209`）。因此**最大深度为 1**；回复不能再被回复，也没有嵌套回复。
- 同一条顶层评论可以有多条指挥官回复（`reply()` 只追加，没有 parent 唯一性）；新回复可能晚于其它新评论到达。
- 没有编辑 / 删除 / 已读 / 附件 / 表情回应 / 作者头像或姓名 / @ 提及等字段或接口。
- 用户评论与指挥官回复都**不改任务状态 / 轮次 / pendingInstruction**；写入只更新 `comments`、`updatedAt`、`lastActivityAt`（`comments.ts:161-180, 210-231`）。
- `notifiedAt` 在成功 `deliverContextMessage` 后才写入（`comments.ts:128-135`）；`author: 'commander'` 的回复不经过这个字段（没有 notifiedAt，属正常，不能当失败）。
- 多个用户评论 / 回复在同一毫秒可能并列：显示顺序按 `at` 升序，**同 `at` 用数组原顺序**（稳定排序）。

### 2.2 评论数据从哪来（最关键的事实）

| 数据入口 | 是否含 `comments` | 说明 |
|---|---|---|
| `GET /commander/tasks/:id`（detail） | **是** | `handleTaskGet` 返回 `comments: task.comments ?? []`（`src/host/api/routes/handlers.ts:253`）；`TaskDetailView.comments?: TaskCommentView[]`（`types.ts:893`）。同时 `timeline` 已包含评论投影（见下）。 |
| 看板快照 `GET /state`（`/commander/board` 同源）的任务行 | **否** | tasks 由 `buildTaskView` 生成（`src/host/api/state.ts:286, 639`），返回对象里**没有 comments**。Client `TaskView` 只有索引签名 `[key: string]: unknown`，没有声明的 `comments`。 |
| SSE `task.updated` 的 `task` | **否** | Host 广播的是同一个 `buildTaskView` 结果（`src/host/index.ts:453` 附近）。评论写入会 `onTaskChanged` → 调度 `task.updated`，且 `updatedAt` 会变。 |
| `POST /commander/tasks/:id/comments` 响应 | **否（只有 id/notified）** | `{ ok, taskId, commentId, notified, duplicate, message?, rev }`（`handlers.ts:1076-1092`）。客户端 `TaskCommentResult` 同样只有 `commentId` 等。 |
| `taskSummary(...)` 的若干任务动作响应（accept/cancel/restore/…） | 顺带**是** | `handlers.ts:233-265` 的 `taskSummary` 里有 `comments: task.comments ?? []`。**但不能依赖**：下一次快照/SSE 覆盖后就会丢。 |
| `GET /commander/archive` 的归档/取消列表行 | **否** | 只映射 `id/title/status/workspaceId/workspaceName/priority/round/sessionCount/createdAt/updatedAt/lastActivityAt/archivedAt`（`handlers.ts:388-405`），没有 comments。 |

> **实现含义**：评论区不能用 `task.comments`（今天拿不到稳定的）。要在**打开评论区时**调用现有 `store.getTaskDetail(taskId)` 取 `detail.comments`；写入成功后、以及 `task.updatedAt` 变化时同样重拉。若未来要把「评论数 / 未读回复点」放到卡片图标上（本稿未画），Host 需在 `buildTaskView` 加轻量字段，属于另一个契约改动。

**评论也已在详情时间线出现（现状，不用重做）**：`mergeTaskTimeline` 把 `comments` 投影为 `comment` / `comment_reply`（`src/host/tasks/comments.ts:41-59`），`TaskModal` 的 timeline 用 actor + 绝对时间 + 相对时间 + 引用正文渲染（`TaskModal.tsx:1720-1783`，`eventQuote` 1777-1783）。所以详情抽屉里已经能看到评论；**本设计只改看板卡片的评论区**，TaskModal 的 `renderCommentBar`（1076-1141）与时间线保持现状（见 §7 待确认）。

### 2.3 当前看板卡片评论区（实读）

- 入口：详细卡 footer 的 hover 操作条内 `action="comment"` 的纯图标按钮（`BoardPage.tsx:2643-2651`），`aria-expanded={commentOpen}`；操作条平时 `opacity: 0`，hover / focus-within / `data-comment-open='true'` 才显示（`styles.ts:1350-1364, 4187-4192`）。
- 打开：`openCommentDraft(task)` 把 `commentDrafts[taskId].open = true`（`BoardPage.tsx:2067-2075`）；**已打开时再次点击是 no-op（直接 return）**。只有详细密度卡渲染评论 composer；紧凑卡不渲染（`BoardPage.tsx:2432, 2707-2716`）。
- 现有 DOM（真实渲染）：`.dshc-board-comment[data-role=comment-composer]` → `.dshc-board-comment-head`（`<b>评论</b>` + hint）→ `textarea.dshc-board-comment-input[data-role=comment-input]` → `.dshc-board-comment-meta`（`独立保存，不随时间线折叠` + `0/4000`）→ `.dshc-board-comment-actions`（`发送评论` / `取消`）。`BoardCommentComposer` 在 `BoardPage.tsx:364-441`。
- 样式：`.dshc-board-comment` = 圆角 8、内边距 7、gap 5、`border: 1px color-mix(brand 40%, border-l1)`、`background: color-mix(brand 6%, card-fill)`（`styles.ts:3835-3854`）；textarea 11px / 1.5，min-height 48，`:focus` 2px brand 60% 轮廓 + brand 边框（3844-3850）；meta 9px；head 10px / hint 9px；按钮是既有 `.dshc-button[data-variant=primary|ghost][data-size=sm]`。
- 行为（现状）：打开即 `useEffect` `textarea.focus()`（363-378）；Enter 发送 / Shift+Enter 换行 / IME composing 不发送 / Esc 取消（402-413）；取消 = `open:false` + 保留草稿文本 + toast「已收起输入框；草稿保留」；**发送成功 = `open:false` + 清空文本 + toast**（`submitCommentDraft`，2089-2104）；发送中 textarea 与两个按钮 disabled；提交失败保留 open + toast。`commentTask()` 成功后 `void refresh()`（`store.ts:859-868`），但只刷新快照（不含 comments）。
- i18n：现有 `board.comment.*` 键在 `locales.ts:529-542`（zh）/ `1798-1811`（en）：`title / detailHint / hint / placeholder / inputAria / persisted / submit / submitting / cancel / saved / savedNotNotified / failed / cancelledToast`。评论时间线 actor 现有 `board.drawer.actor.user = 人 / User`、`commander = 指挥官 / Commander`（917-919 / 2186-2188）。
- 归档：`ArchivePane` 的归档卡只有 `评论` 文本按钮 + 打开后的 textarea（`ArchivePane.tsx:333-402`，样式 1810-1818）；**没有历史区**，也没有拉 comments。归档卡是无 `aria-expanded` 的普通按钮。TaskModal 底部有 `detail-comment-open` 的评论输入区（1076-1141）。
- 现有时间：`formatBoardTime`（`board.ts:956`）卡片脚注用「今日 HH:mm / MM-DD HH:mm」；详情时间线 `formatAbsTime`（`TaskModal.tsx:69-76`，固定 `MM-DD HH:mm`）+ `relativeTime`（98-100，`formatRelativeActivity`）；评论投影里的 `at` 是真实时间戳。

### 2.4 现状基线尺寸（实测，真实组件）

1440×1000 暗色：五列，每列 270，任务卡 **252.41px**（内容 228.41，tray 内容 226.4，内层 212.4）。现有「只展开 composer」的卡高 **332.5px**。1280×900：卡宽 **220.41px**。归档卡宽 **297.5px**（ArchivePane 网格）。这些数值来自 headless Chrome 对真实渲染的 `getBoundingClientRect()`（见 `preview-src` / `geometry.json`）。

---

## 3. 推荐方案：结构、字段、视觉

### 3.1 结构（一张卡内，自上而下）

```text
[卡片原有内容：顶行 / 标题 / 指标带 / 身份 / 轮次面板 / 脚注 / hover 操作条]   ← 不改
└─ 评论区  .dshc-board-comment[data-role=comment-tray]（沿用现有品牌描边 + tint 底）
   ├─ 头部   评论  [4]                                          [⌃ 收起]
   ├─ 提示   评论只通知指挥官，不改状态、不自动派发
   ├─ 历史区（仅 ready 且有内容时；可滚动）
   │   ├─ 「更早的 4 条」（只有窗口外有消息时）
   │   ├─ ┌ 讨论串 1 ─────────────────────────────
   │   │   │ [你] 你  第1轮                     17:30
   │   │   │      把页面效果图做出来我看看，要与现在的高保真
   │   │   │      │ [指挥官] 指挥官  第1轮      17:31
   │   │   │      │    收到，我安排工作会话……
   │   │   └ 讨论串 2（细分割线）……
   │   └─ 浮动：↓ 1 条新回复（在底部时滚到新回复并高亮）
   ├─ 分隔线（1px border-l1 72%）
   └─ composer（沿用真实节点）：textarea → 独立保存… / 0/4000 → 发送评论 / 取消
```

- **历史在上、composer 在下**（阅读顺序 + 输入区固定可见，不会因为历史多而要滚到底才能写）。现有品牌 tint 的输入区外框成为整个「评论区」外框；composer 内部不再有自己的小框，只加一条分隔线。
- 顶部提示从原来的 `<b>评论</b><span>hint</span>` 行内拆成「标题行 + 下一行 hint」，**文案不变**（继续复用 `board.comment.hint`）。`独立保存，不随时间线折叠` 继续留在 composer meta 行（复用 `board.comment.persisted`）。不新增说明句。
- 只有详细密度卡有评论区（与现状相同）；紧凑卡无入口/无 tray，不新造。
- 不新增卡片上的常驻占位：0 条时只多一行空态（见 §4.2）。评论图标仍只在 hover/focus 条内。

### 3.2 每条消息显示什么（字段规格）

| 元素 | 显示 / 行为 | 数据来源 | 缺省、边界、a11y |
|---|---|---|---|
| 角色头像 | 18×18 圆形；用户 = 人形线框 icon（紫），指挥官 = orb 线框 icon（蓝）。回复里 16×16 | `author`；图标路径沿用 `TaskModal.tsx:166,193-207` 的角色 icon；颜色沿用详情时间线 `.dshc-dm-dot[data-actor]`（用户 `--dshc-session-accent`，指挥官 brand-primary） | 不用首字母/头像 URL；`aria-hidden`，作者名承担语义 |
| 作者 | 「你」 / 「指挥官」；英文 You / Commander。10px/600 | `author` | 只有两个合法值。**待确认**：详情时间线现有 actor 文案是「人」；本稿评论区用「你」，是否统一见 §7 |
| 轮次 | `第 N 轮` chip（8.5px / 14px 高；`round` 有效正整数才显示） | `round` | 缺失/非法 → 不显示 chip；不与当前轮比较，显示的是写入时的轮次 |
| 评论时状态 | `评论时 · {{status}}` amber chip，**仅当** `status` 存在且 `status !== 当前 task.status` | `status` + 当前 `task.status`（`statusLabelKey` 文案；title 写明「评论时的任务状态：…」） | 相同或缺失 → 不显示，避免每条重复当前状态；归档/取消卡通常会出现 |
| 时间 | 可见：绝对时间、自适应精度：**同日 `HH:mm`；同年 `MM-DD HH:mm`；跨年 `YYYY-MM-DD HH:mm`**（英文 `17:30` / `Dec 30, 17:30` / `Dec 30 2025, 17:30`）。`<time datetime=ISO>`，`title="YYYY-MM-DD HH:mm:ss"`，`aria-label="完整时间 …"` | `at` | 非正/非有限 → 不渲染 time（不显示 1970）；**不用「3 分钟前」当主口径**（会过期、要定时重算）；完整到秒的本地时间可通过 hover title / 读屏 aria 获得 |
| 正文 | `text`；11px / 17px；`white-space: pre-wrap; overflow-wrap: anywhere`；保留换行空行 | `text` | 空串理论不会写入（Host trim 校验）；若旧数据为空则只渲染 `—` 占位 |
| 折 / 展 | 超过 **5** 行：`-webkit-line-clamp:5` + 省略号 + `展开全文` button；展开后全文原位展示，按钮变 `收起`（在正文末） | 实际渲染行数（`scrollHeight > 5 × lineHeight`），**不是按字数猜** | 只在超过时出现按钮；展开状态按 comment.id 记在本次打开内；键盘可聚焦；见 §7 的收起可达性取舍 |
| 回复关系 | 顶层评论无缩进；其回复在其下，`margin-left:8px; padding-left:7px; border-left:1px` 的竖线组；不画更深层级 | `parentId` 指向的顶层评论 | `parentId` 指向不存在的评论（不可能由 API 产生）→ 当顶层评论渲染、不加竖线，**不丢评论**；`parentId` 只指向 root（schema 保证） |
| 通知状态 | 仅 `author==='user' && notifiedAt === undefined` → 正文下 amber `未通知指挥官`（带 title）；刚发送成功的一条短暂显示绿色 `✓ 已通知指挥官` | `notifiedAt`（用户评论）+ 本地 fresh 状态 | 指挥官回复永不显示；不显示「已读」等不存在的东西；不新增独立「重试通知」按钮（目前没有该路由/UI 打通，见 §7） |
| 讨论串 | 顶层评论按 `at` 升序（同 at 按数组顺序）；其回复按 `at` 升序；串之间 1px 细线 | 用 `parentId` 前端分组 | 只做视图分组，不改数据。多回复都挂在同一个 root 下 |
| 更多 / 新回复 | `更早的 N 条`（窗口外消息数）；`↓ N 条新回复` pill | 窗口隐藏数 / 本次刷新新增的 id | 见 §4.3 / §4.6 |

**不显示的字段 / 不做的 UI**：`requestId`、`id`、`commanderSessionId` 不露出；不显示头像图片、真实姓名、编辑时间、已读回执、回复数 badge、表情、附件、@ 提及、跳转原评论的锚点链接；不在卡片里渲染 Markdown（`text` 是纯文本）。

### 3.3 视觉与度量（全部用现有 token，不新增颜色）

| 项 | 规格（CSS / token） | 依据 |
|---|---|---|
| 外框 | 沿用 `.dshc-board-comment`：radius 8、padding 7、gap 5、border `color-mix(brand 40%, border-l1)`、bg `color-mix(brand 6%, card-fill)` | `styles.ts:3835-3840` |
| 标题行 | 10px/16px 600 `label-primary`；计数 pill：min-width 15、h 15、pad 0 4、radius 5、9px 600、brand on brand 14%、tabular | 新 tray 样式 |
| count | = `comments.length`（顶层 + 回复）；0 / 未加载 → 隐藏；title & aria =「N 条评论（含指挥官回复）」（en: N comments (including commander replies)） |  |
| 收起按钮 | 20×20 icon button，chevron-up 12px，`label-tertiary`；hover `interactive-bg-hover`；focus-visible 2px `border-selected` 外环 offset 1 | 同 `styles.ts` 现有 icon button 焦点口径 |
| hint | 9px / 13px，`label-quaternary`，沿用原文案 | 现有 3843 |
| 列表滚动区 | `max-height: min(272px, 42vh)`；`overflow-y:auto`；`overscroll-behavior: contain`；gap 由 thread 负责；右侧 4px + 6px 自定义细滚动条（`::-webkit-scrollbar`，thumb = `border-l3` 42% 透明圆角）；`tabindex=0` | 见 04 图 / `tray.css` |
| 串 | 上串下 pad 7；相邻串 `padding-top:7; border-top:1px color-mix(border-l1 80%, transparent)`；最后串无下 pad |  |
| 消息栅格 | `grid-template-columns: 18px minmax(0,1fr); column-gap:6px` | 回复为 16px / gap 5； |
| 正文 | 11px / 17px，`label-primary`，`pre-wrap`，`anywhere`；`margin-top:2` | 与 card body 12px 区分但同层级 |
| meta 行 | 9.5px / 14px，`label-tertiary`；min-height 16；自动换行；时间 `margin-left:auto` 右对齐，tabular-nums | 窄卡（220px）时会换行，见 08 |
| 轮次 chip | 8.5px / 14px 高，pad 0 4，radius 4，背景 `color-mix(label-primary 5%, transparent)`，`label-tertiary` | 不抢注意力 |
| 评论时状态 chip | 同上尺寸，warn 10% 底 + warn 82% 与 label-primary 混合字色 | 只在状态变化时出现 |
| 回复组 | `margin:5px 0 0 8px; padding-left:7px; border-left:1px solid border-l2; display:flex; flex-direction:column; gap:6px` | 与头像中心对齐，形成「挂在原评论下」的线 |
| 展开按钮 | 9.5px / 14px，brand；无底；hover 下划线；focus-visible 2px border-selected；`min-height:14` | 可点区域配合 padding，见实现注意 |
| 通知提示 | 9px / 13px；warn 82% 或 success；icon 9px；margin-top 3 |  |
| 新回复 pill | 绝对定位 `left:50%; bottom:6px; translateX(-50%)`；高 24px 圆角 999；bg `bg-layer-2`；border brand 45%；字 brand 10px 600；轻阴影；z-index 2 | 不挡输入区，只盖住列表底缘 |
| 更早按钮 | 居中 inline button，高 20，9.5px brand，`↑ 更早的 N 条`；hover 10% brand 底 | 位于滚动区外、hint 下方，始终可见 |
| 分隔线 | `.dshc-ct-compose { padding-top:5px; border-top:1px color-mix(border-l1 72%, transparent); display:flex; flex-direction:column; gap:5px }` | 输入区不再自带外框 |
| composer | **完全沿用** 真实 `.dshc-board-comment-input` / `.dshc-board-comment-meta` / `.dshc-board-comment-count` / `.dshc-board-comment-actions` / `.dshc-button`；textarea 11px、min-height 48、`:focus` 2px brand 60% + brand 边；meta 9px；按钮 24 高左右 | `styles.ts:3844-3854`；**focused 态在 01 图中** |
| 动效 | 新回复/新发送高亮用背景 `brand 7%`（约 1.6s 后撤销）；pill 淡入；`prefers-reduced-motion: reduce` 时全部即时切换 | 与 `WorkTimeline` 的 reduced-motion 口径一致 |

**字号在截图里的视觉观感**：dsh-commander 的整个看板是紧凑密度（标题 15/600/20；卡片正文 11–12px；meta 9–10px），所以新 tray 的 11px 正文 / 9.5px meta 与现有卡片完全同层，不是「很小的字」：在 2× DPR 下实际为 22px / 19px 像素。

### 3.4 真实卡宽与最大高度（实测）

| 视口 | 卡宽 | tray 内宽 | 展开后的卡高（本稿样例） |
|---|---|---|---|
| 1440×1000 | 252.41px | 226.4px（内容 212.4） | 主图 630.5px（只有 composer 时 332.5px）；空态 382.5px；很多条 658.5px |
| 1280×900（英文） | 220.41px | 194.4px（内容 180） | 645.5px |
| 归档卡 | 297.5px | —（内容 253） | 546.7px（4 条真实评论） |

- 主图 630.5px 的卡在 y=102 起，落在 979 的列 body 底之上，**不被列裁切**（`clipped:false`）。
- 卡高随内容增长；列 body 自身滚动（既有行为）。评论区内部滚动区有上限，避免单卡无限长。
- 窄卡 252 / 220 的字号、内边距不缩水；换行优先。

---

## 4. 状态与交互规格

### 4.1 打开 / 收起 / 焦点

| 动作 | 行为 |
|---|---|
| 点评论图标（`[data-action=comment]`）开 | 设 `commentOpen=true`，渲染 tray；**滚动到评论区可见**（`scrollIntoView({block:'nearest'})` 或等价，不把整页猛滚）。`aria-expanded=true`；焦点：desktop 指针用户 `textarea.focus({preventScroll:true})`（**键盘已就绪但页面不跳到输入框**，能看到历史）；触屏（`pointerType !== 'mouse'`/粗指针）不自动聚焦，避免键盘遮住历史。**从键盘 Enter/Space 打开时**把焦点移到 tray 标题（`tabindex=-1`）或先聚焦 textarea，但同样滚到评论区头部。 |
| 已打开时再点评论图标 | **收起**（现状是 no-op，本稿改为 toggle）。保留草稿与已有数据；`aria-expanded=false`；焦点留在图标。 |
| 头部 `收起`（chevron） | 关闭 tray；焦点归还评论图标。**不丢草稿**。 |
| composer `取消` | 沿用现有语义：关闭 tray + 保留草稿 + 既有 toast「已收起输入框；草稿保留」；焦点回评论图标。（文案/行为不变，只把 toast 语境从「输入框」扩到「评论区」，措辞是否改 `board.comment.cancelledToast` 可在实现时确认。） |
| Esc | 在 textarea 内 Esc 关闭（现有）；在 tray 任意控件上 Esc 也关闭；焦点归还评论图标。发送中不关闭（见 4.5）。 |
| 发送中 | 头部收起与取消按钮 disabled（或忽略点击）；不丢 pending；回答后再解锁。 |
| 多卡 | 保持现有的「每卡独立 draft」：允许不同卡各自打开；不强制全局只开一张。tray 状态按 `task.id` 存（与 commentDrafts 同构扩展）。 |
| 重开 | 草稿文本保留；评论区重新滚到最新；如果无新变化，不清空已加载的评论。 |
| 收起后 | 卡片恢复原高度；列的滚动位置尽量不跳（评论收起导致的布局变化是瞬时的）。 |

### 4.2 数据加载 / 空 / 错 / 忙

- **打开时**：若该任务没有缓存 `comments` → `phase='loading'`，调用 `store.getTaskDetail(taskId)`（`GET /commander/tasks/:id`），成功后取 `detail.comments ?? []`。`loading` 期间：头部只显示 `评论`（不显示数字）；一行 spinner +「正在加载评论…」。textarea 不禁用（writing 是独立命令；输入内容照常保留）。
- **空态**（成功返回 0 条）：头部无 count；历史区一行 `还没有评论，写下第一条吧。`（9.5px / tertiary；**只多一行文字、约 20px**，不放大插画；整卡比「仅展开 composer」时 +约 50px，其中含头部拆成两行与分隔线的约 30px）。`role=status` 可选（首次加载完不播报空态更安静）。
- **加载失败**：`role=alert` 的行内 `⚠ 评论加载失败` + `重试` button（命中后重新 `getTaskDetail`）；不弹 modal；textarea 仍可用。若失败后用户发送评论成功 → 强制重拉 detail（随之可能恢复）。
- **缓存与重拉**：本次打开期间保留 `comments`；每次 `task.updatedAt` 增大（本任务的 SSE `task.updated` 或 store.refresh 后）→ 150ms 防抖 → 重拉 detail；成功则按 id merge。关闭评论区可保缓存（建议按 taskId 缓存 TTL 几十秒即可，实现自定）；`task.updated` 也会因非评论变化触发（状态/轮次），重拉一次 detail 只是开销，可接受；避免每次输入重渲染。
- **所有状态**都不改任务状态、不自动派发。

### 4.3 很多条：窗口 + 内部滚动

- **默认窗口 = 最近 8 个讨论串**（一个「讨论串」= 顶层评论 + 其全部回复，**不拆散**）。`comments.length ≤ 8 串` → 全量渲染；否则只渲染最新 8 串，更早的讨论串折叠在顶部 `↑ 更早的 N 条` 按钮后（N = 窗口外的**消息数**，含这些串里的回复）。
- 点击 `更早的 N 条`：再渲染最多 8 个更早讨论串；滚动位置保持：在 DOM 更新前后按 `scrollHeight` 差值回填 `scrollTop`（anchoring）；连续点到没有更早为止，按钮消失。
- **打开默认滚动到底部**（`scrollTop = scrollHeight`），让最新评论可见（无动画/瞬时）。若未来有「未读新回复」而用户在别处，见 §4.6。
- 滚动区 `max-height: min(272px, 42vh)`；自定义 6px 细滚动条（thumb 半透明 border-l3）；`overscroll-behavior: contain`（在列表底部继续滚不触发列/页面滚动）；不给列表加 `scroll-snap`。
- 列表容器 `tabindex=0`、`role=group`、`aria-label="已有评论"`（en: Comment history）；键盘可 PageUp/PageDown/Home/End（原生滚动）；Esc 关 tray。
- 输入区永不随列表滚动；列表高度不足时才 272，内容少时按内容高度（不会强行留空）。
- 不虚拟列表：8 串 × 每条最多 4000 字在 DOM 上可接受；窗口限制的就是渲染量。展开长文后仍在 272px 的滚动区里。

### 4.4 长评论

- 折叠阈值 **5 行**（`line-height 17px` → 约 85px）。实现检查：渲染后 `scrollHeight > lineHeight * 5 + 1` 才加 `data-clamp` + `展开全文` 按钮；容器宽度变化（resize / 侧栏开合）或切换语言后重算（ResizeObserver 或 layout effect）。
- 折叠态：`display:-webkit-box; -webkit-box-orient:vertical; -webkit-line-clamp:5; overflow:hidden`，结尾显示浏览器原生省略号；按钮紧跟正文下方（原评论的回复仍在下方，不受影响）。
- 展开：移除 clamp，全文在**同一个列表滚动区**内展开；按钮变 `收起`（`aria-expanded=true`）。不做覆盖整卡的放大弹窗；不把卡片撑出列宽。
- 展开状态按 `comment.id` 记在本次 tray 打开内（内存 Set）；关闭后重置（不写 localStorage）。
- 正文保留 `\n` 换行与空行（`pre-wrap`），长 URL/连续英文/无空格文本用 `overflow-wrap:anywhere` 断行；不发生横向滚动。
- **待确认**：4000 字全展开时 `收起` 在正文末，用户可能滚很久才到（见 §7）。若采纳反馈，可把 toggle 同时固定到 meta 行。

### 4.5 发送流程（状态机）

`idle → submitting → success | failure`；从 submitting 不能触发收起/取消。

1. **提交条件**：`text.trim() !== '' && length ≤ 4000 && !submitting`（textarea 现有 maxLength=4000 限制输入；code point 计数的实际上限以 Host 校验为准）。Enter 发送 / Shift+Enter 换行 / IME 组字 Enter 不发送 —— **沿用现状**（`BoardPage.tsx:402-413`）。发送按钮禁用态沿用现有。
2. **submitting**：textarea disabled、发送/取消 disabled，按钮文案 `发送中…`；**本地 pending 行**追加在列表末尾（`author=user`、`text`、当前 `round`/`status` 从 task 取；meta 显示 `你` + 右侧 `发送中…`，不留空时间；整行 `opacity:.62`；`data-pending=true`；`aria-busy` 可加在列表上）。**pending 不落库、不计入 count（4 保持）**；它只是 UI 占位。列表若不在底部，可轻微滚动让 pending 可见（用户主动发送，允许）。
3. **成功（HTTP 200，`ok:true`）**：`store.commentTask` 的现有实现会 `void refresh()`（快照，不含 comments）→ 我们**另外**调用 `getTaskDetail(taskId)` 重拉；用 `detail.comments.find(c => c.id === result.data.commentId)`（或新出现的最后一条 user 评论）替换 pending；`round/status/at/notifiedAt` 一律用服务端返回的权威值。**保留评论区**：`open` 保持 true，不 `open:false`！清空 textarea 与计数，焦点留在/回到 textarea；确保新评论滚到可见（`scrollTop=scrollHeight` 或 `el.scrollIntoView({block:'nearest'})`，reduced-motion 即时），新评论加 `data-fresh`（约 1.6s 高亮移除）。既有 toast 可沿用（`result.notified ? board.comment.saved : board.comment.savedNotNotified`）；`aria-live` 由 toast / 本地 live region 播报一次即可，不重复朗读整张列表。
4. **成功但 `notified === false`**：评论已保存。重拉 detail 后该评论的 `notifiedAt` 缺省 → 显示 amber `未通知指挥官`；**不显示** `已通知指挥官`。toast 沿用现有失败文案。不把 `notified=false` 当成发送失败、不丢评论。
5. **失败（`result.ok === false`）**：移除 pending；textarea 文本/焦点保留；`submitting=false`；发送按钮恢复；沿用现有失败 toast（`result.message` 或 `board.comment.failed`）并可在 composer 下加一行 `role=alert` 小字（可选，别重复太多）。不关闭评论区、不丢草稿。
6. **幂等**：一次提交生成一个 requestId（沿用现有 `requestTaskComment` 生成方式 / store 层）；对同一 requestId 的重试 Host 不会重复写（`comments.ts:150-160`），客户端不要在 `submitting` 期间重复提交（disabled + 条件检查已挡）。成功后重置 requestId 供下一条使用。
7. **count 更新**：用重拉后的 `comments.length`，不要本地 +1 后与服务数据脱节。pending 不在 count 中，所以「发送中 4 → 成功后 5」是自然的。
8. **滚动**：发送成功是你发起的动作 → **即使之前上翻过，也滚到新评论可见**（与「新回复到达」不同，见 4.6）。

### 4.6 新回复到达（SSE）

- **触发**：tray 打开时，React 观察 `state.tasks` 里该任务的 `updatedAt`（`task.updated` 整行快照会带它；评论/回复写入递增 `updatedAt`）。`updatedAt` 变大 → 150ms 防抖 → `getTaskDetail(taskId)` → 与现有 `comments` 按 id 对比（新 id 集合）。
- **在底部**：距底部 ≤24px。若新增消息就在当前列表末尾附近 → 直接滚动到底（平滑 `behavior:'smooth'`，reduced-motion 即时）并高亮新条目；不显示 pill。若新回复**插在列表中段**（回复的是较早的评论），滚到底也看不到它 → 按「不在底部」规则处理：浮 pill 并记录待跳转的新回复 id。
- **不在底部**：**不改 scrollTop / 不移动阅读位置**；在 `.dshc-ct-history` 底部浮出 pill `↓ N 条新回复`（`N` = 本次新增的 id 数；`aria-label="查看 N 条新回复"`，`<button>`）。点击：平滑滚到**最老的一条未读新回复**并聚焦（`tabindex=-1`，focus-visible 环），高亮；pill 消失；继续滚动到底要不要标已读可自定（本稿：pill 消失即视为已读）。有新消息再次到达再浮 pill（重新计数）。
- **文字**：新消息全部是指挥官回复 →「N 条新回复」；如混入新的用户顶层评论（多窗口）→「N 条新消息」（待确认）。1 条时用单数文案（中英都处理）。
- **aria-live**：用视觉隐藏的 `role=status aria-live=polite` 只播报「指挥官回复了 1 条评论」之类的简短计数，不重读列表；pill 本身是按钮，焦点可到。焦点在 textarea 输入时不要抢焦点。
- **详情重拉失败**：保留旧列表、静默重试（下一次 `updatedAt` 或手动）；不显示破坏性的错误。
- `task.updated` 也可能因为非评论变化触发（状态/轮次/运行中更新时间等）→ 重拉比对 id 为无变化时什么也不做（不闪、不滚）。

### 4.7 归档 / 已取消

- 归档/取消的回收站卡同样可以评论（Host 的 `comment()` 只校验任务存在；不校验状态；`cancelled` 同样）。所以 `ArchivePane` 的归档卡（以及取消卡）**复用同一个 CommentTray 组件**：历史 + composer + 同样的空/加载/失败/长文/很多条规则。
- ArchivePane 现在是「评论」文字按钮 + textarea（`ArchivePane.tsx:333-402`）→ 设计上替换为同一 tray；入口按钮加 `aria-expanded`；布局插在归档卡底部（卡宽 297.5px，同样滚动上限与 token）。
- **打开时**必须 `getTaskDetail(taskId)`：`GET /commander/archive` 的列表行没有 comments（§2.2）。发送成功后重拉 detail；`notified` 语义与看板相同。
- 「评论时状态」在归档卡几乎总会显示（`comment.status` 是 review/done，当前是 archived/cancelled）——见 09 图的真实数据：第 1 轮「评论时 · 待验收」、第 2 轮「评论时 · 已验收」。
- 归档卡片头已有「已归档 / 已取消」类型 badge；评论区的提示不变（仍只通知指挥官、不改状态）。归档/取消状态下指挥官回复是否能到达由 Host 的 deliver 决定（现状规则不变，设计不承诺）。

### 4.8 键盘与无障碍

- 入口按钮（评论图标）当 toggle 用：`aria-expanded` 正确；`aria-controls` 指向 tray id。
- tray：`role=region` + `aria-label="评论区：N 条评论"`（加载前 N 未知时用 `评论区`）；标题「评论」是视觉标题，可加 `aria-labelledby` 或保持 aria-label。
- 列表：`role=group aria-label="已有评论"` + 可滚动容器 `tabindex=0`；或 `<ol>` 保留列表语义。用 `<time datetime title aria-label>`。新回复 pill 是 `<button>` 且在 DOM 中位于列表之后（Tab 顺序合理）。
- 展开 / 收起是 `<button aria-expanded>`；收起按钮是 `<button aria-label="收起评论">`；pill `aria-label="查看 N 条新回复"`；`重试` 是 `<button>`；`更早的 N 条` 是 `<button aria-label="加载更早的 N 条评论">`。
- Live region：
  - 新回复到达：隐藏 `role=status aria-live=polite` 公告「指挥官回复了 1 条评论」/「1 条新回复」。
  - 发送结果：沿用现有 gate toast 的 `role=status aria-live=polite`；不要列表自身 `aria-live`（会重读全部）。
  - 加载错误 `role=alert`；pending 行可以 `aria-busy` 标在列表上，不逐条朗读。
- 焦点管理：打开后见 4.1；关闭后焦点回评论图标；pill 点击后焦点落到新回复（`tabindex=-1`，可加临时 focus 环）；展开/收起不丢焦点（同一个 button 节点变文案即可）。关闭时若焦点在 tray 内，先还焦点再卸载。
- 对比度：正文 `label-primary` on tint；meta `label-tertiary`；作者色用详情时间线同款品牌色/紫（在深色题下足够）；amber `未通知` 用 warn 82% 混 label-primary（不是纯 warn 亮黄），避免刺眼。所有可点控件有 `:focus-visible` 2px `border-selected`。
- 触屏：hover-only 的卡片操作条本就有（既有交互）；打开评论后 tray 不用 hover；评论图标露出可通过点卡片/键盘。列表内部滚动用原生 momentum（`-webkit-overflow-scrolling` 默认即可）。
- `prefers-reduced-motion: reduce`：新回复高亮不做动画，pill 立即出现；平滑滚动用 `behavior:'auto'`；spinner 可以停（本稿 CSS 已写）。

### 4.9 i18n

**沿用现有 zh/en 键（不改文案、不动键名）**：`board.comment.title`（评论）、`board.comment.hint`、`board.comment.placeholder`、`board.comment.inputAria`、`board.comment.persisted`、`board.comment.submit` / `submitting` / `cancel`、`board.comment.actionLabel`、`board.comment.saved` / `savedNotNotified` / `failed`、`board.comment.cancelledToast`、`board.drawer.actor.commander`（指挥官）。状态 label 用 `statusLabelKey`（`board.status.*` 现成中英）。

**建议新增（`board.comment.*`，zh / en 同批加，漏一份 `locales.test.ts` 会抓）**：

| key（建议） | zh | en |
|---|---|---|
| `board.comment.countAria` | `{n} 条评论（含指挥官回复）` | `{n} comments (including commander replies)` |
| `board.comment.collapse` | `收起评论` | `Collapse comments` |
| `board.comment.empty` | `还没有评论，写下第一条吧。` | `No comments yet. Start the thread.` |
| `board.comment.loading` | `正在加载评论…` | `Loading comments…` |
| `board.comment.loadFailed` | `评论加载失败` | `Couldn't load comments` |
| `board.comment.retry` | `重试` | `Retry` |
| `board.comment.expand` | `展开全文` | `Show more` |
| `board.comment.showLess` | `收起` | `Show less` |
| `board.comment.older` | `更早的 {n} 条` | `{n} earlier` |
| `board.comment.olderAria` | `加载更早的 {n} 条评论` | `Load {n} earlier comments` |
| `board.comment.newReplies` | `{n} 条新回复` | `{n} new replies` |
| `board.comment.newReplyOne` | `1 条新回复` | `1 new reply` |
| `board.comment.jumpNew` | `查看 {n} 条新回复` | `View {n} new replies` |
| `board.comment.authorYou` | `你` | `You` |
| `board.comment.roundChip` | `第 {round} 轮` | `Round {round}` |
| `board.comment.atStatus` | `评论时 · {status}` | `When commented · {status}` |
| `board.comment.atStatusTitle` | `评论时的任务状态：{status}` | `Task status when this was written: {status}` |
| `board.comment.notNotified` | `未通知指挥官` | `Commander not notified` |
| `board.comment.notNotifiedTitle` | `已保存，但尚未成功通知指挥官` | `Saved, but the commander has not been notified yet` |
| `board.comment.notified` | `已通知指挥官` | `Commander notified` |
| `board.comment.pending` | `发送中…` | `Sending…` |
| `board.comment.historyAria` | `已有评论` | `Comment history` |
| `board.comment.timeAria` | `完整时间 {time}` | `Full timestamp {time}` |
| `board.comment.trayAria` | `评论区：{n} 条评论` | `Comments: {n}` |

（已存在的时间/轮次格式 key 如 `board.round.badge`、`board.time.today` 可复用；本稿 `第 N 轮` 用独立短 chip 文案即可。）

### 4.10 不新增 / 不改的东西

- 不改卡片标题、指标带、身份行、轮次面板、依赖、WorkTimeline、脚注、操作条的正常态（只在评论区展开时卡变高）。
- 不改任务状态机、Host 存储、路由；不改 `comments` 写入语义；不改详情时间线里的评论投影。
- 不新增 Host 表 / 字段 / SSE 事件。只用现有 detail / POST / SSE `task.updated`。
- 不改 `TaskModal` 的评论栏（本轮）；不动现有 `commentDrafts` 的其它行为（除了成功后保持 open、图标 toggle）。

---

## 5. 高保真依据、出图方法、数据来源

### 5.1 怎么出的图（可复跑）

- **真实组件**：`packages/dsh-commander/lib/client.js`（2026-12-30 15:22 的现有构建产物，与当前源码的 client 行为一致）在 jsdom 中以真实 `BoardPage` 渲染；用真实 `ctx.slots.register` 找到 `main` 槽位，传入**形状与真实 store 相同的最小 store 替身**（快照 / subscribe / getTaskDetail / commentTask / loadArchive 等），以及 `locales.ts` 的 `createTranslate(locale)`。任务卡、标题、指标、身份行、hover 操作条、按钮、归档卡、归档页 header 全部是真实 DOM。
- **真实 CSS / token**：`STYLES`（`src/client/styles.ts`）与 `WINDOW_STYLES`（`src/client/window-styles.ts`，`prefers-color-scheme: dark` 的 token）原样注入页面。**提案样式**只追加在 `preview-src/tray.css`（从 `tray.mjs` 的 `TRAY_CSS` 导出）；不改生产样式文件。
- **只对评论区做 DOM 手术**：在真实 `BoardCommentComposer` 打开后（真实点击评论按钮），把真实 head 拆成「标题 + count + 收起 + hint」、插入 `.dshc-ct-history` 区块、把真实 textarea/meta/actions 包进 `.dshc-ct-compose`。textarea、字数、按钮节点是真实 React 产物的复制（快照 HTML），其 class 与 CSS 原样。
- **截图**：无头 Chrome（隔离临时 profile，本地 `file://`，不连真实 Host、不写 `~/.dsh`），`Emulation.setEmulatedMedia` 暗色；视口 1440×1000（英文 1280×900）；`Emulation.setDeviceMetricsOverride deviceScaleFactor=2`；`Page.captureScreenshot`。说明页（02–10）是「真实卡碎片 + 说明文字」的 HTML，再整体 2× 截；主体图片尺寸约 1640–2480px 宽。
- **焦点态**：01 主图用 `Emulation.setFocusEmulationEnabled` + `textarea.focus({preventScroll:true})` 呈现真实 `:focus`（2px brand 60% outline + brand 边框 + 光标）；说明页卡为静态快照（无焦点环）。
- **滚动状态**：真实截图脚本在截图前设置 `.dshc-ct-scroll` 的 `scrollTop`（bottom / 上翻 110px / top），与说明页 `data-sheet-scroll` 同一逻辑。滚动条用 `::-webkit-scrollbar`（6px）强制显示以便截图可辨（真实 macOS 若用 overlay 滚动条，平时隐藏、滚动时出现）。
- **归档页**：真实 `BoardPage` 点「回收站」tab → 真实 `ArchivePane`（mock 的 `loadArchive` 返回真实归档行）→ 点归档卡「评论」→ 归档卡内注入同一 tray（真实 ArchivePane 当前还没有历史区，所以这部分是提案 DOM；归档卡、页头、统计、月份栏都是真实的）。

### 5.2 数据来源与「示意」清单

| 数据 | 来源 | 说明 |
|---|---|---|
| 目标任务标题 / 需求 / 工作区 / 会话 / 轮次 / 截图指标 | 用户截图 + 只读快照 | 标题「设计任务卡元信息 chip 的悬停浮窗内容」、需求「任务卡元信息 chip 交互」、工作区 dsh-commander、第 1 轮；指标 68% / 3 / 24 / P2 / 7/7 是按你上一轮设计稿中记录的**截图可见值**复原的待验收卡（读取时 live 已是 running 第 2 轮；评论历史不受影响）。 |
| 目标卡前 2 条评论 | 只读 `~/.dsh/storages/commander/commander.sqlite3`（`?mode=ro`），任务 `task_my9wtpfu111dbf` 的 `extra_json.comments` | 原样：17:30:48 用户「把页面效果图做出来我看看，要与现在的高保真」+ 17:31:54 指挥官回复（`parentId` 指向前者）；`round=1`、`status=review`、`notifiedAt` 有值。未改数据库。 |
| 目标卡示意追加的 2 条 | 本稿编写 | 17:33:20 用户「浮窗里没给的字段就别补了，按真实数据来。」+ 17:34:05 指挥官回复「好，缺的字段不补。」；按真实字段与回复规则构造。 |
| 「很多条 / 新回复 / 长评论 / 发送 / 英文 / 未通知」中的评论 | 本稿编写（示意） | 20 条讨论串、`NEW_REPLY`、`LONG_COMMENT_TEXT`、`SENT_TEXT`、英文 4 条、未通知 1 条。时间 17:07–17:35、round 1、status review 等与目标卡对齐；均为示意，非真实记录。 |
| 归档任务 4 条评论与任务标题 | 同上只读快照，任务 `task_my9lv3lr53d58c` | **真实**：归档任务「排查本机 Tailscale 状态与问题」，2 个讨论串 × (用户+指挥官回复)，第 1 轮 review / 第 2 轮 done，当前 archived。原样用于 09 / 11 图。 |
| 运行中列的真实在板任务 | 只读快照 | 「调研dsh-commander跨实例的Agent协议与架构」等标题来自真实看板；运行时长/步数/时间等为示意或由 now 计算。 |
| 视口 / 卡片尺寸 | 真实渲染量测 | 1440：卡 252.41px；1280：220.41px；归档卡 297.5px。 |

**图片里的「示意」标注**：01 / 11 整页右下角有固定非产品标记「设计预览 · 非生产界面 · 示例数据」；02–10 说明页的页眉、徽章（如「状态为示意数据」「评论为示意」）与图注都写明了真实 / 示意。01 主图上的 68% / 3 / 24 / P2 / 7/7 是截图值；2 条示意评论也在 02 的图注写明「上 2 条真实、下 2 条示意」。

### 5.3 未覆盖 / 近似点（如实说）

- 主图的**历史评论是设计提案**，当前 `lib/client.js` 还没有这段 UI——所以是「真实组件 + 提案 DOM/CSS」，不是当前产品截图。归档卡内的 tray 同理（真实 ArchivePane 只有 textarea）。
- 静态预览没有交互逻辑（点击/滚动/悬停的实际手感未跑 E2E）；截图只验证了视觉、布局、滚动位置与焦点态。展开/收起/发送的静态状态由脚本按设计规格设置 DOM（不是真的跑了发送请求）。
- 截图的 `::focus` 环通过 Chrome `setFocusEmulationEnabled` 强制呈现，非真实 pointer 交互产生；`::selection`/拖选等未展示。
- 字体：预览使用系统栈 `-apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Hiragino Sans GB", sans-serif` 与 `window-styles.ts` 的深色 token；实际宿主 DSH 的主题可能有略微不同的 token 值（特别是 `label-secondary/tertiary/quaternary` 在预览里同为 `#9aa1ab`），浅色主题未出图（本稿只用 token，不新造颜色，理论上自动跟随）。
- 卡片底部 hover 操作条的真实 hover 态没单独截图；`aria-expanded` 等 DOM 属性在静态快照里保留但无行为。
- 01 主图里目标卡右上角仍带「未读」徽标——这是看板既有 `isReviewTaskUnread` 逻辑（打开详情才标已读），评论区展开不改它；不代表本设计引入的新状态。
- 不包含评论「未读 count 点」在图标上的提示（需要 Host 在 `buildTaskView` 提供评论元数据或在客户端对全部任务轮询 detail；本稿只做打开后的「新回复 pill」）。是否要做见 §7。
- 不包含 TaskModal 里的评论栏改动（详情时间线已经显示评论）；不包含多用户 / @ / 附件 / 删除编辑 / 回复回复等不存在的能力。

---

## 6. 实现交接（等确认后再派实现；本轮不做）

**最小改动清单（预计）**

1. **Client 组件**：新增 `CommentTray`（可在 `BoardPage.tsx` 附近或新文件）：props = `task`、`comments`、`phase`、`error`、`draft`、`submitting`、`pending`、`expandedIds`、`newReplies`、回调（onChange/onSubmit/onCancel/onRetry/onLoadMore/onExpand/onJumpNew）。替换 `BoardCommentComposer`（`BoardPage.tsx:364-441`）在 2707-2716 的调用；`data-role=comment-composer` 保留兼容或迁移测试。
2. **状态**：扩 `CommentDraft`（`1332` 起）或新 `commentTrays: Record<taskId, {...}>`：`open / text / submitting / phase('idle'|'loading'|'ready'|'error') / comments / error / expanded / pending / hiddenThreads / newReplies / loadedAt`。打开时 `getTaskDetail`；观察 `task.updatedAt`（已有 drawer 的同款 effect，`BoardPage.tsx:1962-1970` 可参考）→ 防抖重拉；`submitCommentDraft` 成功分支（2089-2104）**不要**再设 `open:false`；清空 textarea / 保持焦点；重拉 detail；`commentDrafts` 现有 per-task 草稿保留。
3. **评论图标**：`openCommentDraft`（2067-2075）改成 toggle（open 时关闭）；`aria-expanded` 已传；`aria-controls` 可加。
4. **加载/重试/滚动/新回复**：`getTaskDetail`（已有）；`scrollTop` 逻辑、窗口化 `threadsOf`（按 `parentId` 分组 + 稳定排序 + 最近 8 串 +「更早」），实测溢出决定 line-clamp 按钮（`scrollHeight/lineHeight`），`IntersectionObserver`/scroll 事件判断离底 ≤24px，pill + focus。
5. **样式**：把 `preview-src/tray.css` 的 `.dshc-ct-*` 块加入 `src/client/styles.ts`（去掉标注/预览专用注释；全用现有 token）。**不要**动现有 `.dshc-board-comment*` 的基础规则（可在其中追加 tray 需要的 gap；textarea/meta/actions 保持原 class）。
6. **i18n**：`src/client/locales.ts` zh / en 两份加 §4.9 的键；测试 `locales.test.ts` 要绿；硬编码中文别进组件。
7. **ArchivePane**：把 `ArchivePane.tsx:333-402` 的按钮+textarea 换成同一个 `CommentTray`，打开时 `getTaskDetail`（列表行无 comments）；提交成功后重拉；保留恢复/二次确认等其它 UI。
8. **TaskModal**：本轮不改（评论已在 timeline 中）；若确认要统一，再把 `renderCommentBar` 的输入区也换成 tray，但注意与 timeline 中的评论重复展示。
9. **Host**：本轮设计**不需要**改 Host / 路由 / schema。可选后续：`buildTaskView` 加轻量 `commentCount` / `lastCommanderReplyAt` 用于关闭态的未读提示（需先改契约与测试）。`taskSummary` 顺带带 comments 的现状不要拿来当数据源。
10. **测试（实现时）**：tray 在 loading/empty/error/ready 的渲染；按 parentId 分组 + 孤立回复降级；round/status 同/异；notifiedAt 缺省；line-clamp 判断与展开/收起；8 串窗口与更早加载保持滚动锚点；在底/不在底的新回复处理（底部内插入 vs 列表末尾）；发送 pending→成功重拉→聚焦；失败保留草稿；图标 toggle / Esc / 收起后焦点；zh/en 无漏 key；ArchivePane 复用；真实 client harness 截图/几何。
11. **验收口径（建议）**：1440 暗色主流程与 01 图视觉一致；252 / 220 / 297.5px 宽度下无横向滚动、不裁切；清空/加载/失败/很多/长文/发送/新回复/英文/归档/未通知 10 个状态有覆盖；`prefers-reduced-motion` 下无动画；comment 写入不改变任务状态（Host 已有保证）。本轮不要求实现，只等确认。

---

## 7. 待确认的取舍（请拍板）

1. **发送成功后的评论区**：现状是关闭 + 清空；本稿改为**保持展开**、清空输入、聚焦、追加并滚动、高亮 + 短暂「已通知」。是否接受这一行为变化？（推荐接受）
2. **评论图标点击行为**：现状已打开时点击无反应；本稿改为再次点击收起（与 `aria-expanded` 一致）。是否接受？
3. **作者称谓**：评论区用「你 / 指挥官」还是沿用详情时间线的「人 / 指挥官」？本稿选了「你」（更像对话、答案更直接）。若要统一，可把时间线里的 comment 文案也换成你（影响面小）。
4. **默认可见窗口**：最近 **8 个讨论串**、每次「更早」再 8 串；`更早的 N 条` 放滚动区上方（始终可见）。可改成 5/10 或按消息条数。
5. **折叠行数**：本稿 5 行（约 85px）。4 行会让真实的主回复（约 5 行）在首屏被截断；选 5 行主图能完整展示真实回复。是否用 4 行 + 展开按钮？
6. **长文展开后的「收起」可达性**：本稿在正文末（常规做法，但 4000 字可能要滚很久）。是否要把 toggle 也固定在 meta 行 / 展开时把按钮钉在可见位置？
7. **状态 chip**：本稿仅在 `comment.status !== 当前状态` 时显示 `评论时 · 待验收`（归档卡很常见）；是否总是显示（`第 N 轮 · 待验收`）？后者更完整但更啰嗦。
8. **计数含回复**：头部 `4` = 顶层 + 回复总数。是否要显示成 `2 条评论 · 2 回复` 或只算顶层？
9. **新回复 pill 文案**：`N 条新回复` / `N 条新消息`（混入用户评论时）；「在底部」阈值 24px 是否合适？
10. **未读提示（关闭态）**：是否要在评论图标上加小点/数字，提示「有指挥官新回复」？这需要 Host 在 `buildTaskView` 补轻量元数据（或客户端轮询 detail）——本稿未画，建议作为下一轮单独确认。
11. **通知失败后的重试**：现有 toast 说「可重试」但没有独立的重试入口（也没有在原 `requestId` 上重投的 UI 状态）。是否要在未通知的那条评论旁做「重试通知」按钮（需 Host 支持同 requestId 重投的客户端调用）？本稿只显示状态、不加按钮。
12. **TaskModal / ArchivePane 统一**：详情抽屉的评论输入区是否也换成同一个 tray（会与已显示的 timeline 评论重复），还是详情保持 timeline-only？归档/取消卡是否本轮一起纳入实现（本稿要求复用）？
13. **时间口径**：本稿可见时间只显示绝对时间（同天 HH:mm / 同年 MM-DD HH:mm / 跨年 YYYY-MM-DD HH:mm），完整时间用 `title` / `aria-label`；不加「3 分钟前」。是否需要在旁边补相对时间？
14. **英文文案**：§4.9 的英文是建议稿（按现有 en 字典风格）；可等实现时由 i18n 校对。

---

## 8. 结论关键词

| 关键词 | 语气 | 说明 |
|---|---|---|
| 历史在上 · 输入在下 | positive | 评论区先给上下文，composer 固定可见 |
| 真实字段 · 一级回复 | neutral | 只用 comments 的 author/at/round/parentId/notifiedAt/status |
| 按需拉详情 · 不靠快照 | neutral | 看板快照/SSE task.updated 的 task 不含 comments |
| 窄卡 · 272px 滚动区 | warn | 252px 卡内不无限拉长；8 串窗口 + 更多 |
| 保持展开 · 新回复不抢滚动 | positive | 发送后追加滚到可见；不在底部只浮 pill |

---

## 附：关键文件 / 复核入口

- 提案样式：`assets/task-comment-history-2026-12-30/preview-src/tray.css`（= `tray.mjs` 的 `TRAY_CSS`，全用现有 token，无新颜色）。
- 生成脚本：`preview-src/render-board.mjs`（jsdom 真组件渲染）、`tray.mjs`（DOM 注入 + CSS + i18n 文案）、`build-states.mjs`（14 个状态）、`build-sheets.mjs` / `capture.mjs` / `capture-sheets.mjs`（Chrome 2× 截图）、`fixture.mjs`（示意数据 + 真实评论）、`archive-real.json`（只读快照原样）。
- 可打开的预览：`assets/task-comment-history-2026-12-30/preview/01-main-board.html` 及 `02-main-card.html` … `10-unnotified.html`；`preview-src/README.md` 说明了脚本的路径依赖与复跑步骤。
- 量测：`preview-src` 同级的 `geometry.json`（每次 capture 写出的卡/滚动区矩形与 scrollHeight；随 `capture.mjs` 批次更新）。截图原始像素由 `Page.captureScreenshot` 直接输出，未经二次缩放。
