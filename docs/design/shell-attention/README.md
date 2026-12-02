> **2026-11-30 第 2 轮状态**：用户已拍板采用 **B（浮窗内嵌卡）**；A/C/D/E 废止。B 的交互规格、状态机与三场景线框见 [`b/README.md`](b/README.md)，本文仅作为第 1 轮历史留存。

# dsh-commander 壳待处理卡片 · 免开对话设计（A–E 五方案）

> 对应看板任务：`task_mx32asco3663ef`（第 1 轮，运行中）。
> 日期：2026-11-30 · 仓库基线：`6b7bd5c` · 范围：**只做设计**。
> 本轮没有改 `packages/dsh-commander/src`、没有改原生壳 Rust、没有提交、没有在 live 上做写操作。文中 `路径:行号` 均相对仓库根；行号按当前工作树核对。
> 草图：`docs/design/shell-attention/index.html`（`?variant=A|B|C|D|E`，假数据，不接插件）；截图在 `docs/design/shell-attention/shots/`。

---

## 0. 结论先行

**推荐 E「分层混合」**，但不要一次做成大而全：

1. **P0（先做，4–5 人日）**：Host 侧把三类待处理统一成一份只读「attention inbox」投影；壳上做**常驻角标 + 常驻气泡摘要**；审批允许/拒绝、单选提问、派发「采用建议/取消」可在壳上直接完成；复杂操作回跳面板/对话。**未处理绝不自动消失**。
2. **P1（2–3 人日）**：待处理列表按工作区/任务/会话分组；已读与已处理分离；队列与优先级；原生壳和页内壳的降级形态。
3. **P2（2–3 人日，可选）**：macOS 菜单栏计数 + 菜单；系统通知只做「高优先级首次到达」的升级提醒，**不作为常驻载体**。

**不建议单独采用 D（系统通知）**：系统通知会被系统清掉，且当前壳没有托盘/通知插件、以裸可执行文件运行，权限与打包风险最高。**不建议单独采用 B**：336×124 的气泡窗装不下多题提问/自定义派发，且需要改 Rust 的 click-through/焦点语义。**A 是兜底，C 是噪音较大的中间态**。

| 方案 | 一句话 | 主位置 | 未处理常驻 | 直接操作 | 成本 | 结论 |
|---|---|---|---|---|---|---|
| A | 壳侧聚合入口 | 球旁列表 | ✅ | ◐ 列表内展开后可操作 | 3.5–5d | 兜底/降级形态 |
| B | 浮窗内嵌卡片 | 球旁气泡 | ✅ | ✅ 审批/单选提问/派发建议 | 5–7d | 作为 E 的 L2 |
| C | 常驻 Toast 队列 | 屏幕角落 | ✅ | ✅ 逐条 | 4–6d | 不推荐单独做 |
| D | 系统通知 + 菜单栏 | 菜单栏/通知中心 | ◐ 菜单栏可，通知不可 | ◐ 菜单可回跳，通知动作受限 | 5–8d（含 spike） | 只做 P2 升级层 |
| **E** | **分层混合（推荐）** | 角标 + 气泡 + 收件箱 + 菜单栏 | ✅ | ✅ 分层 | **8–11d（分三期）** | **推荐** |

---

## 1. 现状核对：卡片为什么“要打开对话才看得到”

### 1.1 两个壳、四种 surface

dsh-commander 现在有**两个壳**，不要混为一谈：

| 壳 | 入口 | 球 | 面板/对话 | 气泡 | 何时生效 |
|---|---|---|---|---|---|
| **原生桌面壳**（Tauri，macOS P1） | `shell.overlay` 之外由 Host spawn | 76×76 球窗（60px 球），常驻、置顶、不抢焦点 | 独立 `panel` 窗 420×660，默认隐藏 | 独立 `bubble` 窗 336×124，透明、click-through、不抢焦点 | `nativeShell=running` |
| **页内壳**（DSH Web `shell.overlay`） | `ctx.slots.register('shell.overlay')` | 56px 球 | 420×660 面板（同一 DOM） | **没有独立气泡窗**，只有球 hover 标签 | 原生壳未运行/被禁用时 |

原生壳的三个窗口角色与页面隔离见 `packages/dsh-commander/src/host/native/window-page.ts:55-70`、`packages/dsh-commander/src/client/window-role.ts:8-13`；球/面板/气泡的尺寸与行为见 `docs/architecture/native-shell-contract.md:115-118`。页内壳在原生壳 running 时会把球隐藏，见 `packages/dsh-commander/src/client/Overlay.tsx:678`。

**关键事实：三类卡片目前只出现在“面板里的待处理抽屉（sheet）”里，气泡里没有。**

- 页内壳：`Overlay.tsx` 只有在 `sheetOpen` 为真时渲染 `DispatchConfirmCard` / `ApprovalFloatCard` / `QuestionCard`（`Overlay.tsx:944-1047`，三张卡分别在 `:970-1026`）。
- 原生壳：`WindowApp.tsx` 同样只在 `sheetOpen` 时渲染三张卡（`WindowApp.tsx:517-605`）。
- 气泡：`BubbleApp.tsx` 的 import 与渲染只有状态文案和快捷输入（`BubbleApp.tsx:15-31`、`:118-233`），没有 import 任何卡片组件。气泡只显示 working/成功文案；成功文案 5 秒后收起（`BubbleApp.tsx:33`、`:509-515`）。
- 原生壳不会因为 `todoCount>0` 自动拉起面板：`WindowApp.tsx:263-266` 只把 `sheetOpen` 置真，面板窗仍由 Rust 隐藏；球上只显示计数（`WindowApp.tsx:383-395`）。
- 页内壳会在新派发确认/新指挥官提问时自动打开面板并展开 sheet（`Overlay.tsx:431-446`、`:448-458`）——这已经是“替你打开对话”，但不是用户要的“不打开也能看到且常驻”。

### 1.2 现有事件/RPC 清单（按三类卡片）

#### 审批 approval

**原生壳链路（Host 侧桥）：**

- Host 以 `{ prepend: true }` 监听 `approval/request`：`packages/dsh-commander/src/host/index.ts:328-340`。
- 桥把请求放进内存 `pending`，并通过 SSE 广播 `native.approval`：`packages/dsh-commander/src/host/native/approval-bridge.ts:83-101`。
- 同时调用 `next()` 让 DSH 页内应答者继续等待，`Promise.race([dshSettled, floatAnswer])` 谁先回答用谁：`approval-bridge.ts:102-118`。
- 回答：`POST /commander/native/approval/:id`，body `{ outcome: 'allowed-once' | 'rejected' }`：`packages/dsh-commander/src/host/api/server.ts:279-302`。
- 窗口页订阅：`GET /commander/native/approvals` 补拉 + `EventSource('/commander/state')` 的 `native.approval` / `native.approval.resolved`：`packages/dsh-commander/src/client/WindowApp.tsx:184-246`；回答按钮调用 `WindowApp.tsx:363-370`。
- 视图字段只有 `id/toolName/reason/at/canAnswer`：`approval-bridge.ts:20-27`；没有 sessionId/taskId/workspaceId/callId。

**页内壳链路（官方 Client 投影）：**

- 官方 approval 插件把 `PendingApproval` 发布到 `uiSession`：`@deepseek-ai/dsh-client-ui-approval/src/client/index.ts:90-109`（安装路径见 §1.5）。
- dsh-commander 从 `uiSession.sessionStatus` 读 `pendingInteraction`，并且只遍历 `workSessions`：`packages/dsh-commander/src/client/approval.ts:67-89`。
- 直接调用同一个 `PendingApproval.answer()`，不另建应答者：`approval.ts:101-114`；`answerable` 守卫与 `already settled` 兜底见 `:105-113`。
- 官方 `PendingApproval` 只有 `allowed-once | rejected` 两个决策；「总是允许」不在壳的悬浮卡里（页内壳的 `ApprovalFloat.tsx:68-85` 也只有拒绝/允许本次；文案明确引导回会话处理「总是允许」：`src/client/locales.ts:495`）。

#### 提问 ask_user_question

**原生壳链路：**

- Host 以 `{ prepend: true }` 监听 `user-questions/request`：`host/index.ts:343-355`。
- 桥广播 `native.question` / `native.question.resolved`：`packages/dsh-commander/src/host/native/question-bridge.ts:154-186`。
- 回答：`GET /commander/native/questions`、`POST /commander/native/question/:id`：`server.ts:257-278`；窗口页消费见 `WindowApp.tsx:221-241`、`:354-361`。
- 视图字段只有 `id/questions/at/canAnswer`（`question-bridge.ts:21-27`），**没有 sessionId/taskId/callId**；`QuestionItemView` 保留 `options/detail/multiSelect`（`:7-19`）。
- 它是 `next()` 与浮窗答案的 race（`question-bridge.ts:169-185`），和审批桥同构。

**页内壳链路：**

- 官方 question 插件把 `PendingQuestion` 发布到 `uiSession`，包括投影里 `continued` 的问题：`@deepseek-ai/dsh-client-ui-user-questions/src/client/index.ts:371-403`、`:286-359`。
- dsh-commander 先从绑定的指挥官会话、再遍历 workSessions 收集：`packages/dsh-commander/src/client/questions.ts:103-136`。
- 提交走同一个 `PendingQuestion.answer()`：`QuestionCard.tsx:137-152`；答案编码支持跳过、单选自定义、多选：`questions.ts:186-202`。

#### 派发确认 dispatch-confirm

**没有**独立的宿主事件或 native 桥。它只有两种出口：

- 快照字段 `pendingDispatch`：Host 的 `onPendingDispatch` 广播 `dispatch.updated`（`host/index.ts:106-110`）；Client 在 `state.ts:257-260` 应用；快照里由 `/commander/state` 返回（`src/host/api/state.ts:212`）。
- 用户动作：把 `buildDispatchActionMessage(...)` 的文本 `POST /commander/message`，协议是 `[dispatch-confirm] 采用建议|自定义|取消` + decisionId + target：`packages/dsh-commander/src/client/dispatch.ts:230-241`；调用点 `Overlay.tsx:476-489`、`WindowApp.tsx:339-352`。
- 决策只在内存、TTL 30 分钟、全局最多一条，新确认会覆盖旧确认：`packages/dsh-commander/src/host/dispatch/decisions.ts:87-90`；TTL 常量 `src/host/config.ts:87`。

### 1.3 “常驻/已读”现状：现在没有任何一层满足“未处理常驻”

| 现在会消失的路径 | 代码 | 后果 |
|---|---|---|
| 成功气泡 5 秒后收起 | `BubbleApp.tsx:33`、`:509-515` | 只影响完成提示，不含卡片 |
| 面板 sheet 在所有 pending 清空后 900ms 自动关 | `Overlay.tsx:462-467` | 卡片随 sheet 消失；不是“处理完才消失”而是“源消失才消失” |
| 审批桥 10 分钟超时，删除浮窗视图 | `approval-bridge.ts:54`、`:95-98` | 超时后壳上无法再操作，DSH 侧可能还在等 |
| 提问桥 10 分钟超时，删除浮窗视图 | `question-bridge.ts:65`、`:162-165` | 同上 |
| 壳退出/心跳失败清空所有未决 | `approval-bridge.ts:124-133`、`question-bridge.ts:190-200` | 壳重启后不恢复 |
| 派发决策 30 分钟 TTL；新确认覆盖旧确认 | `decisions.ts:87-90`、`config.ts:87` | 过期后卡片还在 UI 也只是死卡 |
| 面板关闭/球收起 | `Overlay.tsx:566-575`、`:944` | 卡片不可见，但宿主 pending 仍在 |

**已读/已处理现状：**

- 没有“已读”概念。球角标统计的是 `actionableCount`（派发 1 + 审批数 + 提问数），注释明确说“统计所有可操作项，而不是最高优先级”（`Overlay.tsx:348`、`:356-358`）。
- `dismissedApprovals` / `dismissedQuestions` 是**回答成功后**的本地去重数组（`Overlay.tsx:302-305`、`:500-527`），不是通用的“已读/稍后”。
- 因此：**角标 = 未处理数**（这点方向是对的）；但“已读”没有，且“未处理”会因 TTL/面板关闭而不可见。

### 1.4 关键缺口（直接影响方案可行性）

| 编号 | 缺口 | 证据 | 影响 |
|---|---|---|---|
| G1 | **契约说“条件接管”，实现没有判断 `isShellFocused`** | `approval-bridge.ts:46` 只声明、`:83-119` 从未调用；`host/index.ts:331-334` 只传参；`rg -n isShellFocused packages/dsh-commander/src` 只有声明/传参 4 处，无调用点 | 审批在面板未开时桥接器仍会收到并广播一份（同时 `next()` 也交给 DSH），但壳上没有可见出口；10 分钟后视图消失。必须做契约对齐：要么真的条件接管 + 另设观察者，要么明确“始终双显 + race” |
| G2 | **native 桥视图没有会话归属** | `approval-bridge.ts:20-27`、`question-bridge.ts:21-27`；原始请求其实带 `agent`（`@deepseek-ai/dsh-user-approval/src/types.ts:63-76`、`@deepseek-ai/dsh-user-questions/src/types.ts:146-163`）和 `wait.callId` | 无法显示“哪个工作区/任务/会话”，也无法按会话分组、无法“打开会话” |
| G3 | **`uiSession.sessionStatus` 每个会话只暴露一个 `pendingInteraction`** | `@deepseek-ai/dsh-client-ui-session/src/client/index.ts:59-72`、`:486-506`；approval 优先级 0、question 1/2（`dsh-client-ui-approval/src/client/index.ts:90-92`、`dsh-client-ui-user-questions/src/client/index.ts:371-373`） | 同一会话同时有审批+提问时，页内壳只能看到提问；审批被 precedence 压掉 |
| G4 | **10 分钟/30 分钟 TTL 与“未处理常驻”冲突** | 上表 | 必须在“视图可见性”和“可操作性”上拆开：可操作可过期，可见不能静默消失 |
| G5 | **气泡窗是 click-through、非焦点、固定 336×124** | `native/tauri/src/main.rs:41-42`、`:476-477`、`:493`；契约 `native-shell-contract.md:18`、`:45`、`:118` | 要做“气泡内卡片”必须改 Rust：动态高度、`set_ignore_cursor_events(false)`、`accept_first_mouse(true)`、焦点策略 |
| G6 | **没有托盘、没有通知插件** | `native/tauri/Cargo.toml:16-17` 只有 `tauri`（`macos-private-api`）+ `global-shortcut`；能力清单 `native/tauri/capabilities/default.json` 无通知/托盘；契约 `native-shell-contract.md:25`、`:129` 把托盘列为 P2 | D 方案要新增 Rust 能力、ACL、图标、权限；系统通知还受打包/签名影响 |
| G7 | **页内壳拿不到原生桥的完整列表** | 页内壳只软取 `uiSession`/`uiWorkspace`（`lazy-services.ts:45-100`），没有 `remote`/`sessions` 注入；`inject` 只有 `slots/locale/layout`（`index.ts:33`） | 页内壳只能看 `uiSession` 的“每会话一条”；要全量需加 Host 投影或新增注入（boot 变更） |
| G8 | **壳上不能“总是允许”** | `approval.ts:48`、`ApprovalFloat.tsx:68-85`、`locales.ts:495` | 需要回跳官方审批卡；设计不能承诺全部审批都能在壳上闭环 |
| G9 | **跨重启不恢复** | 审批/提问桥是内存 Map；派发决策也是内存（`decisions.ts:1`） | “常驻”应定义为“本次 Host 进程内常驻”；跨重启只能显示“已失效/无记录”，不能假装恢复 |
| G10 | **workSessions 有 200 上限** | `src/host/config.ts:159`、`src/host/api/state.ts:206-210` | 极端多任务时页内壳可能漏掉旧会话的审批；需要分页/专用投影 |

### 1.5 引用的安装版 DSH 包路径

本文引用的官方 Client 包来自当前安装（`DSH_INSTALL_DIR=/Applications/DeepSeek Harness.app/Contents/Resources/app.asar/dsh/node_modules/@deepseek-ai/dsh`）。为简洁，正文写包内相对路径，例如 `dsh-client-ui-session/src/client/index.ts:299-305`；完整路径前缀是：

`/Applications/DeepSeek Harness.app/Contents/Resources/app.asar/dsh/node_modules/@deepseek-ai/`

### 1.6 接口边界速查（谁拿得到什么）

| 运行面 | 能拿到的事件/数据 | 不能拿到/限制 | 证据 |
|---|---|---|---|
| **Host 插件** | `approval/request`、`user-questions/request` 全量 waterfall（可 prepend，也可只观察后 `next()`）；`pendingDispatch`；会话/任务/工作区存储 | 审批/提问请求是**内存态**，Host 重启即丢；不能恢复已结束的请求 | `host/index.ts:328-355`、`approval-bridge.ts:83-119`、`question-bridge.ts:154-186`、`decisions.ts:1` |
| **页内壳**（DSH Web `shell.overlay`） | `uiSession.sessionStatus`（所有在列表里的会话，但**每会话只暴露一个 pendingInteraction**）；`state.workSessions`（≤200）；`uiWorkspace.openSession` | 没有 `remote`/`sessions` 注入；拿不到未经 `uiSession` 投影的原始请求；同一会话审批+提问只能看到优先级高的那个；不能开原生窗口/系统通知 | `lazy-services.ts:45-100`、`dsh-client-ui-session/src/client/index.ts:59-72`、`:486-506`、`src/host/api/state.ts:206-210` |
| **原生窗口页**（Tauri WebView） | Host 的 `/commander/state` SSE（`native.approval` / `native.question` / `dispatch.updated` 等）、`GET/POST /commander/native/*`、Tauri `invoke`（白名单） | 没有 DSH Client 服务；不能读 `uiSession`；写操作只能走 Host HTTP；新增 Tauri 命令要改 Rust + ACL + 重新构建 | `WindowApp.tsx:184-246`、`server.ts:257-302`、`shell-bridge.ts:5-33` |
| **原生 Rust 壳** | 窗口创建/定位/焦点/托盘（若启用）；NDJSON 控制帧 | 当前只有球/面板/气泡三窗；无 tray、无 notification；球窗不参与键盘焦点，气泡窗 click-through | `main.rs:41-42`、`:462-505`、`:476-477`、`:493`、`Cargo.toml:16-17` |
| **React/DOM** | 页内壳与窗口页都是 React；可用 DOM、CSS、`EventSource`、`fetch` | 页内壳是 DSH 页面的一部分，不能脱离页面存活；窗口页是独立 WebView，不能共享 React context；两半都零运行时依赖（不能引入新包） | `index.tsx:33`、`AGENTS.md` 的零依赖/注入约束 |

> 一句话：**跨会话在页内壳只能靠 `uiSession` 的“每会话一条”投影；要完整、可归属、可做已读的跨会话列表，必须在 Host 侧新增只读投影（E 的 L0）。**

---

## 2. 设计目标与统一语义

### 2.1 目标

1. **不用打开对话/面板**，在球旁就能看到待处理摘要；未处理时一直可见。
2. **未处理（actionable）常驻**；已处理/已撤回/已过期是**终态**，允许在明确提示后移除。
3. **已读 ≠ 已处理**：看一眼只清“新”标记，不清计数、不移除。
4. **直接操作优先，复杂操作回跳**；回跳不丢状态、不重复提交。
5. **不新增第二个 answerer**：能复用 `PendingApproval.answer()` / `PendingQuestion.answer()` 就复用；native 页面走既有 `POST /commander/native/*`；派发走既有 `POST /commander/message`。
6. **Host 是唯一写者**（`AGENTS.md` 的硬约束）；壳只发命令。

### 2.2 统一待处理项（AttentionItem）建议形状

> 这是设计契约，不是已实现类型。P0 可只落其中一部分。

```ts
type AttentionKind = 'approval' | 'question' | 'dispatch'

interface AttentionItem {
  id: string                  // 稳定 id；审批/提问用宿主 id，派发用 decisionId
  kind: AttentionKind
  createdAt: number
  expiresAt?: number          // 派发 TTL；审批/提问可无
  state: 'unread' | 'seen' | 'acting' | 'settled' | 'withdrawn' | 'expired'
  // 归属（用于分组/打开会话）；native 桥当前缺，需补
  sessionId?: string
  taskId?: string
  workspaceId?: string
  sessionTitle?: string
  taskTitle?: string
  workspaceName?: string
  // 展示
  title: string
  summary?: string
  detail?: string
  // 能力
  actions: Array<'allow' | 'reject' | 'answer' | 'adopt' | 'custom' | 'cancel' | 'open-session'>
  detailLevel: 'inline' | 'panel' | 'conversation'
}
```

### 2.3 状态机（推荐）

```
到达 ──> unread ──(看到/展开)──> seen ──(提交动作)──> acting ──(宿主确认)──> settled ──> 移除
  │                                │                      │
  │                                │                      └─(失败/已被别处处理)──> seen（保留并提示）
  │                                └─(稍后/折叠)──> seen（角标仍在，不消失）
  └─(源撤回/取消)──> withdrawn ──> 短暂提示后移除
  └─(过期)──> expired（禁用动作，显式“知道了”后才移除）
```

**硬规则：**

- `unread`/`seen` 都是**未处理**，必须常驻；角标计数不因 `seen` 减少。
- `settled`/`withdrawn` 是**已处理**，可以自动移除；最好给 1–2 秒“已处理”轻提示，避免“怎么突然没了”。
- `expired` 是**不可操作的未处理**：卡片保留，按钮灰掉，显示“已过期 · 需重新发起”，必须用户点“知道了”才移除（或折叠进历史）。
- 审批/提问的 10 分钟超时：**不要删除视图**；若宿主请求仍可答，保留可操作；若已不可答，标成“请在对话中处理/已失效”，等用户确认或宿主 resolved。

### 2.4 优先级与排队

推荐：**审批 > 提问 > 派发确认 > 看板待验收/受阻**。

理由：

- 审批/提问会阻塞一个正在运行的工具/回合；派发确认只阻塞指挥官自己的下一步，工作会话并未开始；待验收/受阻是看板状态，不是“等人回答”的请求。
- 同优先级按 `createdAt` FIFO，避免后来者一直插队导致最早请求饿死。
- 气泡一次只展示 **1 条**（当前正在看/处理的），其余进队列；列表按 **工作区/任务/会话分组**，组内 FIFO；组间按“最高优先级 + 最早时间”排序。
- 正在 `acting` 的项**钉住**，不因新到达而换掉，避免点击错位。

> 现状 `deriveCommanderBadge` 的优先级是 dispatch > approval > review > blocked（`approval.ts:146-155`）。本设计建议把“审批/提问”排在派发前面；如果产品坚持“用户刚下的派发命令最相关”，至少不要让派发**自动抢焦点**。

### 2.5 多会话/多工作区归属

- 每条卡片显示：`工作区名 · 任务标题 · 会话短 id`；审批/提问显示工具名或题头。
- 组头显示工作区色点 + 工作区名 + 任务标题；同一工作区多会话时再按会话拆子组。
- 无归属的项（native 桥当前状态）进入 **「未关联会话」** 组，并带一个警示点；这是 G2 的临时兜底，不应长期存在。
- 点击「打开会话」：页内壳走 `uiWorkspace.openSession`（`lazy-services.ts:19-43`）；原生壳走 `open_session_window`（`shell-bridge.ts:90-93`、`WindowApp.tsx:446`）。native 审批/提问当前没有 sessionId，按钮应 disabled 并提示“归属待补”。

---

## 3. 五个方案

> 每个方案都按同一组维度写：视图/位置、事件源、常驻/已读、队列/优先级、直接操作、与现有壳关系、接口限制、成本、风险。成本是“1 名熟悉本仓库的工程师”的粗估，含单测/harness，不含评审与 macOS 手工回归，误差约 ±30%。

### 方案 A：壳侧聚合入口（角标 + 待处理列表）

**一句话**：球上角标常驻；点角标展开一个按工作区分组的待处理列表；列表内可展开行做操作，完整表单回跳面板/对话。

**视图形态与位置**

- 球右下/左下角标：总数 + 最高优先级颜色 + 未读小点。
- 列表：从球旁展开的 **popover/独立小窗**（建议 360–400px 宽、最大 520px 高），不覆盖对话；原生壳可新增 `inbox` 窗口角色，或复用 `panel` 窗的 sheet 但**不切到对话**。
- 页内壳：球旁 popover，DOM 内实现，成本最低。

**事件驱动来源**

- 审批/提问：native 用 `native.approval` / `native.question`（`approval-bridge.ts:83-119`、`question-bridge.ts:154-186`）；页内用 `uiSession.sessionStatus`（`approval.ts:67-89`、`questions.ts:103-136`）。
- 派发：`state.pendingDispatch` + `dispatch.updated`（`host/index.ts:106-110`、`state.ts:257-260`）。
- **缺口**：native 列表项没有会话归属（G2）；页内每会话只有一条 pending（G3）。A 方案本身不解决这两个缺口，只能先按“未关联”/“最高优先级”显示。

**常驻与已读语义**

- 列表打开时把当前可见项标 `seen`；角标数不变。
- 列表关闭后角标常驻；只要宿主 pending 还在，列表再打开仍在。
- 不提供“清空/全部已读并消失”；最多提供“折叠列表”。
- 终态移除规则同 §2.3。

**多卡排队与优先级**

- 组头按工作区/任务；组内按 §2.4；角标显示总数，颜色取最高优先级。
- 列表顶部可加筛选 chips：全部/审批/提问/派发。
- 无归属项单独一组；不建议把不同工作区混在一起只按类型排。

**直接操作路径**

- 列表行展开后：审批可拒绝/允许本次；单选提问可点选项；派发可采用建议/取消。
- 多题提问、自定义回答、自定义派发候选、总是允许、查看工具参数：**回跳面板/对话**。
- 「打开会话」可用（有 sessionId 时）。

**与现有浮窗/气泡/对话的关系**

- 并存：球与面板不换；列表是第三个入口。
- 气泡仍然只显示 working/success；不在气泡里放卡片（这是 A 与 B 的核心差异）。
- 对话仍是完整操作与详情的归宿。

**接口限制**

- 页内：只需 React/DOM；但 `uiSession` 每会话一条、只覆盖 workSessions，复杂审批可能不出现。
- 原生：需要新窗口/新角色；否则只能在 panel 里开 sheet，仍然要开面板。Rust 要加窗口创建、定位、显示/隐藏、焦点；SSE 已有。
- 直接操作 native 走 `POST /commander/native/*`，不需要新 answerer。
- 不能跨重启；不能读“已读”状态（要本地存或 Host 加字段）。

**成本**

- 原生：2.5–3.5d（新 inbox 窗/列表/分组/角标/操作/键盘/定位 + 测试）。
- 页内：1–1.5d（popover + 分组 + 复用卡片）。
- 合计 3.5–5d。若复用现有 panel sheet，原生可降到 2d 左右，但“免开面板”就打折。

**风险**

- 仍是“先打开一个列表”，对“扫一眼”不够快；用户可能觉得只是把对话换成了列表。
- 新窗口/弹层的遮挡与多显示器定位。
- G2/G3 未解决时，列表会漏项或无法归组；这是最大产品风险。
- 已读状态若只存 localStorage，刷新后“新”标记会回来。

---

### 方案 B：浮窗内嵌卡片摘要（可操作气泡）

**一句话**：把气泡从“状态文案”升级成“待处理卡片”：摘要 + 主操作直接在球旁完成；完整表单/详情回跳。

**视图形态与位置**

- 球旁气泡，宽度建议 340–380px；高度按卡内容 160–300px 动态；贴球左右翻转，屏幕下方时向上长。
- 一次只展示队首 1 条；后面最多露出 1 条“卡片边缘”表示队列，或顶部 `1/3` 计数器。
- 审批卡：工具名 + 一句话 reason + 命令/参数摘要（若可用）+ 拒绝/允许本次/打开会话。
- 提问卡：题干 + 2–4 个选项 chips；多题/自定义显示“去回答”。
- 派发卡：任务标题 + 推荐目标 + 采用建议/自定义/取消。
- 常驻标签：`已等待 04:12`；不要 5 秒倒计时。

**事件驱动来源**

- 同 A：native `native.approval` / `native.question` / `dispatch.updated`；页内 `uiSession` + `state.pendingDispatch`。
- **native 桥必须先补 sessionId/taskId/workspaceId**，否则卡片无法显示归属；审批/提问的原始请求带 `agent`/`wait.callId`，可补（G2）。
- 页内要显示在气泡里没有现成气泡窗；B 主要面向原生壳。页内降级为 A（球旁列表）。

**常驻与已读语义**

- 卡片在 pending 期间常驻；新到项进队列，不替换正在 `acting` 的卡。
- `seen`：卡片出现在屏幕上并不自动算已读；用户点击卡片/操作/展开队列才算 seen；角标不因 seen 减少。
- 允许“稍后”把卡片折叠成角标（仍算未处理），但不提供“关闭即消失”。
- 终态：`settled/withdrawn` 播 1.5s 轻提示后移除；`expired` 保留灰卡，显式确认后移除。

**多卡排队与优先级**

- 单卡展示 + `1/N` 队列；按 §2.4 排序；按会话分组只在列表（A）里体现，气泡只显示当前项的归属。
- 同会话多张卡（若宿主能提供）仍然排队，不并排塞进 336px。

**直接操作路径**

- 审批：拒绝/允许本次（native `POST /native/approval/:id`；页内 `answer()`）。
- 提问：单选点选项即提交；多选/自定义/多题回跳；跳过可做。
- 派发：采用建议/取消直接发 `[dispatch-confirm]`；自定义回跳（需要候选列表与会话选择）。
- 打开会话：有 sessionId 时可用；无归属时隐藏。
- 总是允许 / 查看工具参数：回跳官方卡。

**与现有浮窗/气泡/对话的关系**

- **替换气泡的“注意力”角色，不替换气泡的“状态”角色**：没有 pending 时仍显示 working/success；有 pending 时优先显示卡片；快捷输入仍然最高优先级（`BubbleApp.tsx:436-461` 的输入优先逻辑不能破）。
- 面板/对话保留为详情与复杂操作；面板 sheet 仍可作为“全部待处理”。

**接口限制**

- 原生气泡窗当前 click-through、非焦点、固定 336×124（G5）：必须改 Rust：
  - `set_ignore_cursor_events(false)`；`accept_first_mouse(true)`；按内容 `set_size`；焦点只在用户点输入/展开时给，避免抢走用户正在打字的焦点。
  - 多显示器 clamp；球拖动时跟随（已有 `position_bubble`，`main.rs:511-548`）。
- 页内没有独立气泡窗；B 不适用于页内，需降级 A。
- 审批只支持 allow once/reject（G8）。
- 卡片动作仍走 Host，Client 不直连 session。

**成本**

- 原生：4–6d（Rust 动态窗口/点击/焦点 + React 卡片 + 队列 + 动作状态 + 测试）。
- 页内降级：1d（列表）。
- 合计 5–7d。

**风险**

- **焦点/误触**：球旁小卡片容易误点“允许”；建议允许/拒绝只出现在“展开卡”，peek 只显示“查看”；或对高风险工具要求二次确认。
- **遮挡**：气泡在球旁，可能盖住用户正在看的内容；需要自动翻转/贴边/半透明/可拖走。
- **信息不足**：native 审批视图没有工具参数，只有一个 reason；直接批准有风险。
- **状态不同步**：DSH 官方卡和壳卡同时可答，谁先谁赢；必须处理 404/already settled，并禁用重复提交。
- **窗口语义变化**：气泡从“不抢焦点”变成“可交互”，可能破坏现有“球窗不参与键盘焦点”的体验（契约 v0.7）。

---

### 方案 C：常驻 Toast / 通知队列（屏幕角落）

**一句话**：屏幕右上/右下角堆叠常驻 Toast，每条一张卡，逐条处理才消失；球只保留角标。

**视图形态与位置**

- 新开一个 always-on-top 的 toast 窗口（建议 360–380px 宽），固定在屏幕角落（右上或右下），最多同屏 3 条，超出折叠成 `+N`。
- 每条：类型色条、标题、工作区/任务、1–2 个主操作、`查看全部`。
- 与球解耦：球仍在原位置，toast 是“通知中心”式队列。

**事件驱动来源**

- 同 A；需要新增窗口角色与 Host 广播（可复用现有 `native.*`/`dispatch.updated`）。
- 若要做“逐条处理才消失”，客户端要维护队列与 seen 状态；源仍以宿主 pending 为准。
- 页内壳可用 DOM toast（`position: fixed`），但会受页面滚动/层级影响；不适用于原生壳之外的应用。

**常驻与已读语义**

- 每条常驻直到 `settled/withdrawn/expired + 明确确认`。
- 未读用左侧色条/小点；展开即 seen；计数只减 handled。
- “全部收起”只折叠，不清除；提供“全部已读”但不减少角标。
- 过期卡灰掉，保留到用户确认。

**多卡排队与优先级**

- 同屏最多 3 条；第 4 条起折叠为 `+N`；按 §2.4 排序。
- 可按工作区分组（组头）或至少用工作区色点；多会话时显示短 session。
- 同一时刻只有一条“展开”状态，避免屏幕被铺满。

**直接操作路径**

- 审批：拒绝/允许本次；提问：单选/选项；派发：采用/取消。
- 复杂项：点卡片主体 → 面板/对话。
- “逐条处理”：处理完一条，下一条顶上来；不自动消失。

**与现有浮窗/气泡/对话的关系**

- 与球/气泡并存；可以关掉气泡的注意力职责，避免两处重复。
- 对话仍是详情；toast 不替代面板。
- 如果同时做 B，C 会重复；建议二选一，或 C 只作为“球被拖到屏幕边缘/用户选择通知模式”的替代形态。

**接口限制**

- 原生：新窗口 + 多显示器定位 + 点击/焦点 + 置顶层级；Rust 工作量。
- 页内：DOM 可以，但无法覆盖其他应用；只在本页可见。
- 通知队列的“已读”是客户端状态；宿主重启后源消失，不能恢复。
- 没有系统通知权限问题（这是应用内窗口），但会遮挡屏幕角落内容。

**成本**

- 原生：3–4.5d；页内：1–1.5d；合计 4–6d。

**风险**

- **噪音/遮挡**：常驻 toast 会长期占屏幕角落；用户可能很快厌烦。
- 与球/气泡/面板三处入口重复，注意力被分散。
- 多显示器/全屏应用/Space 切换的置顶行为需要真机验证。
- 常驻 + 逐条处理意味着用户必须处理完才消失；如果请求过期/撤回，需要明确的终态，否则会留下“僵尸 toast”。

---

### 方案 D：系统级通知 + 菜单栏图标

**一句话**：macOS 菜单栏图标显示待处理数；新请求发系统通知；点菜单项/通知回到面板处理。

**视图形态与位置**

- 菜单栏（macOS status bar）一个 flag 图标 + 数字/小点；点开是下拉菜单，列出待处理项（类型、标题、工作区）。
- 系统通知中心横幅/提醒；可带“允许/拒绝”动作（若平台支持）。
- 球/面板仍在；菜单栏是常驻入口，通知是瞬时升级。

**事件驱动来源**

- Host 的 `native.approval` / `native.question` / `dispatch.updated` 需要再转发到 Rust 侧（或由窗口页轮询 Host 的 attention 投影）。
- 菜单栏的计数与菜单需要 Rust 读取一份 JSON feed；当前没有这个通道。可以新增 `commander:attention` 事件/HTTP 端点。
- 通知：Tauri notification 插件或原生 `UNUserNotificationCenter`；当前 Cargo 没有。

**常驻与已读语义**

- **菜单栏计数常驻**（只要 pending 在）；这是 D 唯一可靠的常驻载体。
- 系统通知**不保证常驻**：用户可清、系统会收起；不能把它当唯一 surface。
- 菜单项点开即 seen；计数不因 seen 减。
- 通知上的动作若实现，仍需回到 Host 的同一个 pending；失败/已被别处处理要能提示。
- 终态：菜单项消失；通知由系统管理，不承诺。

**多卡排队与优先级**

- 菜单栏只显示总数 + 最高优先级颜色；菜单里按 §2.4 排序，按工作区分组。
- 系统通知只对“最高优先级首次到达”发一条，避免通知风暴；同一会话合并。
- 多显示器：菜单栏在 active display；通知跟随系统设置。

**直接操作路径**

- 菜单项：打开面板/收件箱并定位到该项；可直接放“允许/拒绝”（两步，避免误点）。
- 通知动作：若平台支持，可直接允许/拒绝；不支持则点击打开面板。
- 提问/自定义派发：菜单项只做跳转，完整回答回面板/对话。
- 始终允许：回官方卡。

**与现有浮窗/气泡/对话的关系**

- 互补/升级层，不替代球与气泡；建议在 E 里作为 L4。
- 菜单栏是“应用不在前台也能看到”的入口；通知是“叫醒用户”的手段。
- 不应为了 D 而移除球/气泡；否则用户失去快速操作面。

**接口限制**

- **当前没有托盘/通知**（G6）：`Cargo.toml:16-17` 没有启用 `tray-icon` feature，也没有 notification 插件；`capabilities/default.json` 没有对应权限；契约把托盘列为 P2（`native-shell-contract.md:25`、`:129`）。
- 当前壳以**裸可执行文件**运行（契约 §7，`native-shell-contract.md:183-189`），没有 .app bundle id；macOS `UNUserNotificationCenter` 的授权/通知归属是否可用需要 spike。不能假设“加个插件就能弹”。
- 菜单栏图标/菜单需要新的 Tauri 命令与 ACL；点菜单项定位到具体卡片需要新的窗口事件（现有 `commander:mode` 只有布尔，`shell-bridge.ts:106-123`）。
- 只覆盖 macOS P1；Windows 后续（契约 §1）。
- 系统通知内容受长度/隐私限制；审批 reason 可能含敏感命令，默认应脱敏。

**成本**

- spike（通知权限/裸二进制/签名）1–2d；托盘+菜单 2–3d；通知+动作 2–3d；合计 5–8d（不含 E 的 Host 投影）。
- 若只做“菜单栏计数 + 点击打开面板”，2–3d 可先落地。

**风险**

- **系统通知自动消失**，与“未处理常驻”直接冲突；只能靠菜单栏兜底。
- macOS 权限/打包/签名/公证风险最高；开发机可用不代表分发可用。
- 菜单栏图标多了会烦；数字更新/多实例/重启后的状态同步。
- 通知动作的双击/重复处理、权限被拒后的降级。
- 只做 D 会让 Linux/Windows/浏览器用户没有入口。

---

### 方案 E：分层混合（推荐）

**一句话**：Host 统一投影做“唯一真相”，壳上分四层：**角标（常驻计数）→ 气泡 peek/展开卡（快速处理）→ 收件箱（分组全量）→ 菜单栏/通知（升级提醒）**；每层只做自己擅长的事。

**分层与视图位置**

| 层 | 形态 | 位置 | 职责 | 不做什么 |
|---|---|---|---|---|
| L0 | Host `attention` 投影 | 宿主内存/SSE/快照 | 统一 id、类型、归属、状态、过期；唯一真相 | 不渲染、不存已读 |
| L1 | 球角标 | 球右上 | 未处理总数 + 最高优先级色 + 未读点 | 不展开详情 |
| L2 | 气泡 peek / 展开卡 | 球旁 | 队首摘要 + 主操作；最多 1 条 | 不塞多题/自定义全表单 |
| L3 | 收件箱 | 球旁抽屉或独立小窗 | 全部项按工作区/任务/会话分组；行内操作 | 不替代对话 |
| L4 | 菜单栏 + 通知 | macOS 菜单栏/通知中心 | 不在前台也能看到；高优先级升级 | 不承担常驻（通知会消失） |

**事件驱动来源（关键：L0 是新增的只读投影）**

- 审批：native 桥 `native.approval` / `native.approval.resolved`（`approval-bridge.ts:83-119`）；页内 `uiSession.sessionStatus`（`approval.ts:67-89`）。
- 提问：native 桥 `native.question` / `native.question.resolved`（`question-bridge.ts:154-186`）；页内 `uiSession.sessionStatus`（`questions.ts:103-136`）。
- 派发：`pendingDispatch` + `dispatch.updated`（`host/index.ts:106-110`、`state.ts:257-260`）。
- L0 建议在 Host 侧把三者归一，新增只读事件/快照字段（例如 `GET /commander/attention` + SSE `attention.updated`），**不改变现有写路径**。这样 native 窗口页、页内壳、菜单栏都能读同一份。
- **必须补的字段**：`sessionId/taskId/workspaceId/callId`。审批请求的 `agent`、提问请求的 `agent`/`wait.callId` 已经存在（`dsh-user-approval/src/types.ts:63-76`、`dsh-user-questions/src/types.ts:146-163`），Host 可映射；这是低成本、高收益的修复（G2）。

**常驻与已读语义**

- L0 的 `state` 是权威；L1/L2/L3 都是视图。
- 角标 = `unread + seen`（未处理总数），不是 unread；未读只用小点/呼吸。
- L2 出现即 `seen`？建议**不**：气泡显示 peek 不算已读，用户点开/操作才算；否则用户瞟一眼就被“已读”，违背常驻感知。
- `seen` 不减少角标；`settled/withdrawn` 才减少。
- `expired` 保留灰卡，显式确认后移除。
- 已读状态可存客户端 localStorage（按 item id），但**不能作为是否显示的开关**；显示与否只看宿主 pending。

**多卡排队与优先级**

- 排序：审批 > 提问 > 派发 > 看板待验收/受阻；同优先级 FIFO。
- L2 只显示队首；`acting` 钉住；新项进队列，不打断。
- L3 按工作区/任务/会话分组；组内 FIFO；组间按最高优先级 + 最早时间。
- 顶部筛选：全部 / 审批 / 提问 / 派发；无归属组标“未关联会话”。
- 角标颜色取最高优先级；数字为总数。

**直接操作路径**

| 操作 | L2 气泡 | L3 收件箱 | 回跳 |
|---|---|---|---|
| 审批：拒绝/允许本次 | ✅ 展开卡；peek 只读/拒绝 | ✅ | 查看工具参数/总是允许 → 对话 |
| 审批：总是允许 | ❌ | ❌ | ✅ 官方卡 |
| 提问：单选/多选/跳过 | ✅ 单选；多选可做 | ✅ | 多题/自定义/长 detail → 面板 |
| 提问：plan-review | ◐ 摘要 | ✅ | ✅ 完整计划 |
| 派发：采用建议/取消 | ✅ | ✅ | — |
| 派发：自定义候选 | ❌ | ◐ 展开候选 | ✅ 面板 |
| 打开所属会话 | ✅ 有 sessionId 时 | ✅ | — |

- 所有动作只发命令/调用既有 `answer()`，不新增审批/提问 answerer。
- 失败/已被别处处理：保留卡，提示“已在别处处理”，不重复提交。

**与现有浮窗/气泡/对话的关系**

- **并存，不替换**：球、面板、对话、看板都保留；E 只是新增“待处理注意力层”。
- 气泡的 working/success 状态保留；有 pending 时 L2 优先；快捷输入仍最高优先级（不能破坏 `BubbleApp.tsx:436-461` 的输入优先）。
- 面板 sheet 可以保留为“完整收件箱”的另一种形态，但不再是唯一入口；**取消自动打开面板**（或改为用户设置，默认关）。
- 对话仍是复杂操作、工具参数、总是允许、完整 plan 的归宿。

**接口限制**

- L0 是 Host 新增只读投影：工作量集中在 Host，但符合“Host 唯一写者”；不改现有写接口。
- native 窗口页：只读 HTTP/SSE + Tauri invoke；新增 L3 窗口/角色需要 Rust + ACL；L4 需要托盘/通知。
- 页内壳：只能读 `uiSession`；要读 L0 需要新增 fetch/SSE（同源，低风险），或新增 `sessions`/`remote` 注入（boot 变更，需重装+重启，成本高）。
- 每会话一条 pending（G3）在页内仍存在；L0 可以绕过（Host 侧知道全部），这是 E 相对 A/B 的关键优势。
- 跨重启不恢复（G9）；常驻仅限本次 Host 进程。

**成本（分三期）**

- P0：Host 投影 + 气泡 peek/展开审批/单选/派发建议 + 角标 + 面板收件箱复用；4–5d。
- P1：L3 分组收件箱 + 已读/终态 + 原生窗口/页内降级 + 测试；2–3d。
- P2：菜单栏 + 可选通知 + 权限/打包 spike；2–3d。
- 合计 8–11d。若只做 P0，4–5d 就能满足“不打开对话看到、未处理常驻、可直接处理大部分”。

**风险**

- **范围大**：四层容易一次做太多；必须按 P0/P1/P2 切。
- **焦点/遮挡**：L2 交互化会改变气泡窗语义；建议 peek 只读、点击展开到 L3，L3 才可操作，降低误触。
- **状态不同步**：多个 surface 同时可答；用宿主 id + 一次性动作 + already-settled 兜底。
- **G2/G3 未修**：L0 的归属与“同会话多 pending”必须先补，否则分组和完整性都是假的。
- **系统通知**：权限/打包/分发风险，建议 P2 且可关闭。
- **用户预期**：常驻不等于“永远不消失”；终态/过期必须有明确文案，否则用户会以为卡住了。

---

## 4. 对比表

### 4.1 形态与能力

| 维度 | A 聚合入口 | B 气泡卡片 | C Toast 队列 | D 菜单栏/通知 | E 分层混合 |
|---|---|---|---|---|---|
| 主位置 | 球旁列表 | 球旁气泡 | 屏幕角落 | 菜单栏/通知中心 | 角标+气泡+收件箱+菜单栏 |
| 不打开对话可见 | ✅ | ✅ | ✅ | ✅ 菜单栏 | ✅ |
| 未处理常驻 | ✅ | ✅ | ✅ | ◐ 仅菜单栏 | ✅ |
| 已读≠已处理 | ✅（需新增） | ✅ | ✅ | ✅ | ✅ |
| 审批直接操作 | ◐ 展开后 | ✅ | ✅ | ◐ 菜单/通知 | ✅ |
| 提问直接操作 | ◐ 单选 | ✅ 单选 | ✅ | ❌ 跳转 | ✅ 单选，复杂回跳 |
| 派发直接操作 | ◐ | ✅ 建议/取消 | ✅ | ◐ | ✅ |
| 多会话分组 | ◐ 依赖补归属 | ◐ 仅队首归属 | ◐ 色点 | ◐ 依赖补归属 | ✅ |
| 同会话多 pending | ❌（G3） | ❌（G3） | ❌（G3） | ❌（G3） | ✅ 依赖 L0 修复 |
| 需要新窗口/Rust | ◐ 新 inbox 窗 | ✅ 改气泡窗 | ✅ 新 toast 窗 | ✅ 托盘/通知 | ✅ 多窗口 |
| 需要 Host 改造 | ◐ 补归属 | ◐ 补归属 | ◐ 补归属 | ✅ 投影+转发 | ✅ 投影 |
| 跨重启常驻 | ❌ | ❌ | ❌ | ❌（菜单栏也随进程） | ❌ |
| 成本 | 3.5–5d | 5–7d | 4–6d | 5–8d | 8–11d（可分三期） |

### 4.2 风险对比

| 风险 | A | B | C | D | E |
|---|---|---|---|---|---|
| 遮挡内容 | 中 | 高 | 高 | 低 | 中（可折叠） |
| 噪音 | 低 | 中 | 高 | 中 | 中（分层） |
| 焦点被抢 | 低 | **高** | 中 | 低 | 中（peek 只读） |
| 误批准 | 低 | **高** | 中 | 中 | 中（展开才操作） |
| 状态不同步/双击 | 中 | 高 | 中 | 中 | 中（统一 id） |
| 权限/打包 | 低 | 低 | 低 | **高** | 中（P2） |
| 归属缺失（G2/G3） | 高 | 高 | 高 | 高 | 低（L0 修复后） |
| 实现复杂度 | 低 | 中 | 中 | 高 | 高 |

---

## 5. 推荐结论与落地顺序

### 5.1 推荐 E，按三期切

**P0：常驻可见 + 可直接处理（4–5 人日）**

- Host：新增只读 `attention` 投影（或先扩展现有 native 桥视图）：
  - 统一 `id/kind/sessionId/taskId/workspaceId/title/summary/createdAt/expiresAt/state`。
  - 审批/提问从桥的 `agent` + `wait.callId` 补归属；派发从 `pendingDispatch` 补任务/工作区。
  - 新增 `GET /commander/attention` + SSE `attention.updated`（只读，不改写路径）。
- 原生壳：球角标 + 气泡 peek（队首摘要 + 计数）；点 peek 展开**一张**可操作卡；审批允许/拒绝、单选提问、派发采用/取消；复杂项“去处理”打开面板。
- 页内壳：球角标 + 球旁列表（A 的降级）；审批/提问走既有 `answer()`。
- 语义：10 分钟 TTL 不再删除视图；派发 30 分钟过期显示灰卡；`settled/withdrawn` 才移除；`seen` 不减少角标。
- 验收：不打开面板，角标/气泡可见；等待 > 5 分钟仍在；处理一条后角标减一；刷新/重连后从宿主 pending 恢复（本次进程内）。

**P1：分组收件箱与已读（2–3 人日）**

- L3 列表：工作区/任务/会话分组，筛选，行内操作，`acting` 钉住，队列。
- 已读状态（本地持久化，仅影响“新”标记）；终态轻提示；无归属组。
- 页内/原生一致；键盘/读屏；i18n 两份字典。
- 验收：3 项跨 2 个工作区；同会话多条（先修 G3）；空闲/过期/撤回；多显示器。

**P2：菜单栏 + 可选通知（2–3 人日）**

- macOS 托盘计数 + 菜单；点菜单项打开 L3 并定位；通知只对高优先级首次到达，默认关。
- 先做 spike 验证裸二进制 + 通知权限；不通过就只保留菜单栏。
- 验收：菜单栏计数与 L1 一致；通知被清掉不影响 L3；权限拒绝有降级。

### 5.2 为什么不是单选 A/B/C/D

- **A 单独**：还是“打开一个列表”，且列表里做操作要展开，体验接近“把对话换成列表”；作为降级/兜底可以，作为主方案不够。
- **B 单独**：336×124 的气泡窗装不下多题提问/自定义派发；要改 click-through/焦点，误批准风险高；页内无气泡。
- **C 单独**：常驻 toast 会长期占屏幕角落，噪音最大；与球/面板入口重复。
- **D 单独**：系统通知会被清掉，不能承担“未处理常驻”；托盘/通知当前不存在，权限/打包风险最高；只适合做升级层。

### 5.3 明确不做

- 不做“自动批准/自动回答”或任何绕过用户确认的捷径。
- 不新增第二个审批/提问 answerer；不绕过 Host 直接写会话。
- 不把系统通知当作唯一常驻载体。
- 不在本轮改代码/提交；本设计落地前先补契约（见 §7）。

---

## 6. 静态草图说明

- 文件：`docs/design/shell-attention/index.html`
- 五个 variant：`?variant=A|B|C|D|E`；底部浮动切换条，支持 ←/→ 键；所有数据是假数据，按钮只改本地演示状态，**不连插件**。
- 演示内容：2 个工作区（支付服务 / dsh-commander）、3 条待处理（审批 / 提问 / 派发确认），显示等待时长、未读点、队列、分组、直接操作、“稍后”只清已读不消失。
- 截图：`shots/A.png`、`B.png`、`C.png`、`D.png`、`E.png`（1440×900）；五方案对比总览 `shots/overview.png`。
- 草图里 D 的菜单栏/通知、B 的可交互气泡都标注了“当前壳没有/需要 Rust 改造”，避免把草图当成已实现。

---

## 7. 待确认问题（落地前需要产品/架构拍板）

1. **范围**：壳只显示“指挥官会话 + 任务关联工作会话”，还是显示所有 DSH 会话的审批/提问？推荐前者；后者会变成全局审批中心，隐私与噪音都变大。
2. **直接允许的边界**：审批卡片是否允许在壳上直接“允许本次”？建议只允许“拒绝”和“展开后允许”；高风险工具（Bash/写文件/网络）默认回跳。需要定义工具白名单/风险分级。
3. **已读/稍后**：`seen` 是否允许把卡片折叠成角标？折叠后是否还算“未处理常驻”（推荐算，角标仍在）。
4. **过期语义**：派发 30 分钟过期后，是灰卡等“知道了”，还是自动进历史？推荐灰卡 + 明确确认；审批/提问的 10 分钟 TTL 是否取消（推荐取消“删视图”，只标失效）。
5. **自动打开**：是否彻底取消新派发/新提问自动打开面板（`Overlay.tsx:431-458`）？推荐取消，改为角标+气泡；最多保留一个设置项。
6. **契约对齐**：`docs/architecture/native-shell-contract.md:167` 的“条件接管”与 `approval-bridge.ts` 实际“始终 race”不一致；要选一种并改契约。推荐“始终双显 + race + 明确已处理兜底”，并把 `isShellFocused` 删掉或真正使用。
7. **L0 接口**：新增 `GET /commander/attention` + SSE，还是扩展现有快照/native 桥？推荐新增只读投影，避免把 UI 语义塞进业务快照。
8. **菜单栏/通知**：P2 是否值得做？如果做，先做菜单栏，不承诺通知动作；需要 macOS 打包/签名 spike。
9. **跨重启**：是否接受“本次进程内常驻”？如果要跨重启，需要持久化 pending 投影（审批请求本身无法恢复，只能显示历史/失效），成本显著上升。

---

## 附录 A：关键代码坐标（按文件）

### dsh-commander Client

| 位置 | 内容 |
|---|---|
| `packages/dsh-commander/src/client/Overlay.tsx:348` | `actionableCount` = 派发 + 审批 + 提问 |
| `Overlay.tsx:355-358` | 角标计数取 actionableCount |
| `Overlay.tsx:431-446` | 新派发自动开面板 + sheet |
| `Overlay.tsx:448-458` | 新指挥官提问自动开面板 + sheet |
| `Overlay.tsx:462-467` | pending 清空后 900ms 自动关 sheet |
| `Overlay.tsx:712-718` | 球角标渲染 |
| `Overlay.tsx:944-1047` | 待处理 sheet（三张卡） |
| `BubbleApp.tsx:33`、`:509-515` | 成功气泡 5s 后收起 |
| `BubbleApp.tsx:118-233` | 气泡内容（只有状态文案） |
| `BubbleApp.tsx:436-461` | 快捷输入优先于气泡 |
| `BubbleApp.tsx:523` | 无内容时不渲染 |
| `WindowApp.tsx:184-246` | 原生窗口页审批/提问 SSE |
| `WindowApp.tsx:263-266` | `todoCount>0` 只开 sheet，不拉起面板 |
| `WindowApp.tsx:517-605` | 原生待处理 sheet |
| `WindowApp.tsx:363-370` | 审批 POST |
| `WindowApp.tsx:354-361` | 提问 POST |
| `window-role.ts:8-13` | ball/panel/bubble 角色 |
| `shell-bridge.ts:5-33` | 原生桥能力接口 |
| `shell-bridge.ts:94-105` | setBubble / setBallUnread |
| `shell-bridge.ts:106-213` | 事件订阅（无托盘/通知） |

### dsh-commander Host

| 位置 | 内容 |
|---|---|
| `src/host/index.ts:106-110` | `dispatch.updated` 广播 |
| `src/host/index.ts:328-340` | approval bridge 装配（含 isShellFocused 传参） |
| `src/host/index.ts:343-355` | question bridge 装配 |
| `src/host/native/approval-bridge.ts:46` | isShellFocused 选项（无调用点） |
| `approval-bridge.ts:54`、`:95-98` | 10 分钟超时删视图 |
| `approval-bridge.ts:83-119` | 监听、广播、race、abort |
| `approval-bridge.ts:124-133` | 壳退出清空 |
| `question-bridge.ts:65`、`:162-165` | 10 分钟超时 |
| `question-bridge.ts:154-186` | 监听、广播、race |
| `api/server.ts:257-302` | native 审批/提问 GET/POST |
| `api/state.ts:206-210` | workSessions（200 上限见 config） |
| `config.ts:87` | 派发决策 TTL 30 分钟 |
| `config.ts:159` | workSessions 上限 200 |
| `dispatch/decisions.ts:87-90` | 新确认覆盖旧确认 |

### dsh-commander 卡片/数据

| 位置 | 内容 |
|---|---|
| `src/client/approval.ts:67-89` | 只从 workSessions 取审批 |
| `approval.ts:101-114` | 复用 PendingApproval.answer |
| `approval.ts:146-155` | 角标优先级 dispatch > approval > review > blocked |
| `src/client/questions.ts:103-136` | 指挥官 + workSessions 取提问 |
| `questions.ts:186-202` | 答案编码（跳过/自定义/多选） |
| `src/client/state.ts:137-165` | 快照应用 |
| `state.ts:257-260` | dispatch.updated |
| `src/client/types.ts:271-298` | WorkSessionView / CommanderSnapshot |
| `src/client/dispatch.ts:230-241` | `[dispatch-confirm]` 文本协议 |

### 安装版 DSH（完整前缀见 §1.5）

| 位置 | 内容 |
|---|---|
| `dsh-client-ui-session/src/client/index.ts:59-72` | SessionStatus（running/pendingInteraction/completionUnread） |
| 同上 `:299-305` | sessionStatus observable |
| 同上 `:486-506` | 每会话只保留一个 pending（precedence） |
| 同上 `:545-563` | 状态快照生成 |
| `dsh-client-ui-approval/src/client/index.ts:90-109` | PendingApproval 发布 + waterfall |
| 同上 `contract/slots.ts:84-186` | PendingApproval/answerable/answer |
| `dsh-client-ui-user-questions/src/client/index.ts:371-403` | PendingQuestion 发布 |
| 同上 `:286-359` | continued 问题投影 |
| `dsh-user-approval/src/types.ts:63-92` | approval/request + agent |
| `dsh-user-questions/src/types.ts:146-179` | user-questions/request + agent/wait.callId |

### 契约/原生

| 位置 | 内容 |
|---|---|
| `docs/architecture/native-shell-contract.md:18` | 气泡 336×124 click-through |
| 同上 `:25` | 问答卡/托盘列为 P2 |
| 同上 `:45` | 气泡窗 click-through 不抢焦点 |
| 同上 `:54` | 条件接管规则 |
| 同上 `:115-118` | 三窗口尺寸/激活策略 |
| 同上 `:129` | 不常驻 Dock/托盘 |
| 同上 `:167` | 条件接管（running+visible+focused） |
| 同上 `:170-171` | 10 分钟超时/接管取舍 |
| `packages/dsh-commander/native/tauri/src/main.rs:41-42` | BUBBLE_WIDTH/HEIGHT |
| 同上 `:462-505` | 气泡窗创建 |
| 同上 `:476-477` | focused(false)/accept_first_mouse(false) |
| 同上 `:493` | set_ignore_cursor_events(true) |
| 同上 `:511-548` | 气泡定位 |
| 同上 `:618-638` | 快捷输入改交互/焦点 |
| `native/tauri/Cargo.toml:16-17` | 无 tray/notification 能力 |
| `native/tauri/capabilities/default.json` | 无托盘/通知权限 |

---

## 附录 B：验收清单（落地时用）

- [ ] 不打开面板/对话，球角标可见；等待 5 分钟以上仍可见。
- [ ] 未读点与角标数分离：点了卡片/列表后未读点消失，角标数不变。
- [ ] 审批允许/拒绝后，源 resolved 事件到达，卡片移除、角标减一；重复点击/已被别处处理不报错。
- [ ] 提问单选直接提交；多题/自定义回跳后原卡片不重复。
- [ ] 派发采用/取消生效；过期卡灰掉且不自动消失；新确认覆盖旧确认时旧卡提示失效。
- [ ] 3 项跨 2 个工作区时分组正确；同会话审批+提问都能看到（需 G3 修复）。
- [ ] 原生壳面板关闭/球拖动/多显示器/全屏 Space 下位置正确。
- [ ] 页内壳降级：原生壳关闭时，角标+列表仍可用；原生壳 running 时不重复显示两套。
- [ ] 键盘/读屏：卡片可聚焦、ESC 只关最上层、输入中不抢焦点。
- [ ] i18n zh/en 两份字典都有；无硬编码中文。
- [ ] 不新增运行时依赖；`pnpm --filter dsh-commander typecheck` / `test` / `build` 通过；client harness 通过。
- [ ] 不改 live、不自动批准、不新增 answerer。
