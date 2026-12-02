# 方案 B（浮窗内嵌卡）· 第 2 轮交互规格

> 对应看板任务：`task_mx32asco3663ef`（第 2 轮）。
> 用户已拍板：**A/C/D/E 全部放弃，只细化 B**。本文不再讨论其他方案。
> 日期：2026-11-30 · 仓库基线：`6b7bd5c` · 范围：**只做设计**。没有改 `packages/dsh-commander/src`、没有改原生 Rust、没有提交、没有在 live 上写操作。
> 线框：`docs/design/shell-attention/b/index.html`（`?scene=multi|coexist|quiz`，假数据，不接插件）；截图在 `docs/design/shell-attention/b/shots/`。
> 文中 `路径:行号` 相对仓库根；安装版 DSH 包路径见 §8.3。

---

## 0. 最终形态与决策摘要

**B 的最终形态：一个气泡窗，三种可见状态 + 一种快捷输入态。**

| 状态 | 尺寸 | 内容 | 交互 | 生命周期 |
|---|---|---|---|---|
| `status` | 336×124 | 现有 working / success 状态气泡 | click-through，不抢焦点 | working 持续；success 5s 后收起，转球未读 |
| `peek` | 336×124 | 队首待处理的类型、标题、`待处理 N`、等待时长、`展开` | 可点击（仅 pending 时）；不聚焦 | **未处理期间常驻**，不自动消失 |
| `card` | 380×520 | 单张完整卡：审批 / 提问 / 派发确认 + 队列控制 | 可点击、可聚焦（显式展开时） | **未处理期间常驻**；Esc/收起回 peek |
| `quick` | 336×124 | 现有快捷输入 | 可聚焦 | 输入框优先；收起后回 peek/status |

**关键决策（先行）：**

1. **不做自动轮播，也不做“新卡自动替换当前卡”**。待处理卡是决策，不是内容流；移动目标会误点、打断阅读，且会让“未处理常驻”变成“看得到但抓不住”。
2. **单卡 + 计数 + 圆点 + 一条堆叠边**，不做全部展开的卡片堆；超过 5 条时点 `查看全部` 在**同一张卡内**切成长列表，按工作区/任务/会话分组。
3. **一张卡同一时刻**；当前卡被用户展开/操作时**钉住**，新卡只排队、只更新角标和“新卡已排队”提示，不抢焦点、不滚动、不切换。
4. **气泡和卡不上下叠**。同一 336×124 窗里，pending 时卡/peek 取代 status；working/success 被折叠成卡内一行状态（`运行中` / `本轮已完成`）。success 的 5s 计时在 pending 期间暂停，pending 清空后再补播。
5. **多问题分步**，一题一屏 + `第 2/5 题` + 进度点；支持部分回答、跳过、上一题/下一题；**所有答案最后一次性提交**（宿主协议要求 batch）。
6. **“展开”= 同一个 bubble 窗切到 `card` 态并放大到 380×520**，不是新开窗口，也不是只能回跳面板。快捷输入的既有“同一窗口切交互/聚焦”证明这条路可行（`main.rs:618-638`）。
7. **未读 ≠ 未处理**：角标数字是未处理总数，卡上小点是未读；展开/操作只清未读点，不减角标；处理完才减。
8. **过期/超时不删视图**：现有 approval/question 桥 10 分钟 TTL 会删浮窗视图（`approval-bridge.ts:54`、`:95-98`；`question-bridge.ts:65`、`:162-165`），与“未处理常驻”冲突；B 改为“保留灰卡/失效卡，等用户确认或源 resolved”。

**成本（只算 B）：P0 5–6.5 人日；P1 2–3.5 人日；总计 7–10 人日。**

---

## 1. 现状与硬约束

### 1.1 现有气泡只有 working/success 两种阶段

- `BubblePhase = 'hidden' | 'working' | 'success'`：`packages/dsh-commander/src/client/bubble.ts:7`。
- 阶段推导只有 busy/connection/wasBusy：`bubble.ts:104-112`；offline/reconnecting 直接 hidden（`:109`）。
- `BubbleApp` 的窗口内容只有 `bubble` 或 `quick` 两种：`packages/dsh-commander/src/client/BubbleApp.tsx:342-343`；快捷输入优先的切换在 `:436-461`。
- success 展示 `lastAssistantReply` 或“已完成 · 点击球查看”，5 秒后收起并让球进入未读：`BubbleApp.tsx:33`、`:509-515`；无内容时整窗不渲染：`:523`。
- **没有“新消息”独立气泡**：`commander.message` 只更新 store；忙碌时活动文案来自 `commander.status.activity`。空闲时新消息不会自己弹气泡。
- **没有“错误”气泡**：错误走面板 notice/banner（`Overlay.tsx` / `WindowApp.tsx` 的 notice），连接断开时气泡直接隐藏（`bubble.ts:109`）。

**结论：B 不能靠“复用现有气泡阶段”实现待处理卡；必须在 `BubbleApp` 里新增 `peek/card` 内容分支和独立的待处理队列。**

### 1.2 原生窗的硬约束

- 气泡窗 336×124：`packages/dsh-commander/native/tauri/src/main.rs:41-42`；创建见 `:462-505`。
- 气泡窗 `focused(false)`、`accept_first_mouse(false)`、`set_ignore_cursor_events(true)`：`main.rs:476-477`、`:493`；契约也写明 click-through/不抢焦点（`docs/architecture/native-shell-contract.md:18`、`:45`、`:118`）。
- 球窗 `focusable(false)`，永不成为 key window：`main.rs:339-346`。
- 快捷输入**复用同一气泡窗**，把它切成可交互/可聚焦：`set_ignore_cursor_events(false)`、`show()`、`set_focus()`：`main.rs:618-638`。这是 B 扩 `card` 态的直接技术依据。
- 气泡定位/贴球翻转：`main.rs:511-548`；目前按固定 `BUBBLE_WIDTH/HEIGHT` 计算。
- Tauri 命令白名单：`build.rs:6` 目前是 `set_mode, set_bubble, set_quick_input, set_ball_unread, open_session_window, open_external, quit`；新增命令要同时改 `build.rs`、`capabilities/default.json`、`main.rs` 的 invoke handler。
- 窗口页同时注入窗口样式和共享卡片样式（`WindowApp` 用的 `dshc-*`），B 可直接复用 `ApprovalFloatCard` / `QuestionCard` / `DispatchConfirmCard`：`packages/dsh-commander/src/client/window.tsx:4-16`。

### 1.3 三类待处理现在从哪里来

| 类型 | 原生壳现有链路 | 缺口 |
|---|---|---|
| 审批 | Host `approval/request` → `native.approval` SSE → WindowApp 的 `GET /native/approvals` + `POST /native/approval/:id`（`approval-bridge.ts:83-119`、`api/server.ts:279-302`、`WindowApp.tsx:184-246`、`:363-370`） | view 只有 `id/toolName/reason/at/canAnswer`，没有 sessionId/taskId/workspaceId/callId（`approval-bridge.ts:20-27`） |
| 提问 | Host `user-questions/request` → `native.question` SSE → `GET /native/questions` + `POST /native/question/:id`（`question-bridge.ts:154-186`、`api/server.ts:257-278`、`WindowApp.tsx:221-241`、`:354-361`） | 同样没有归属字段；10 分钟删视图；`validateAnswers` 要求一次提交全部题（`question-bridge.ts:102-129`） |
| 派发确认 | 没有桥；只有快照 `pendingDispatch` + SSE `dispatch.updated`（`host/index.ts:106-110`、`state.ts:257-260`），动作走 `POST /commander/message` 的 `[dispatch-confirm]` 文本（`dispatch.ts:230-241`） | BubbleApp 当前完全不读这些；全局最多一条、30 分钟 TTL（`decisions.ts:87-90`、`config.ts:87`） |

### 1.4 B 的适用范围

- **B 定位为原生桌面壳**。原生壳 running 时，页内 `shell.overlay` 的球会被隐藏（`Overlay.tsx:678`），所以 B 的主要运行面就是 Tauri 气泡窗。
- 页内壳（浏览器无原生壳）**没有独立气泡窗**；本规格不新造页内气泡。原生壳不可用时，仍用现有面板卡片作为降级入口（不在本文展开）。
- 原生窗口页没有 DSH Client 服务，拿不到 `uiSession`；B 用 Host 的 native 桥 + `dispatch` 快照，不依赖 `uiSession`。这反而绕开了页内壳“每会话只能看到一个 pendingInteraction”的限制（`dsh-client-ui-session/src/client/index.ts:486-506`）。

---

## 2. 视觉与信息架构

### 2.1 三种 surface 的线框

**status（现有，保留）**

```
┌────────────────────────────────┐ 336×124
│ ◉ 正在思考                     │ 无类型条、无计数
│ 正在运行 pnpm test --filter…   │ 5s 后 success 收起
└────────────────────────────────┘
```

**peek（新增，常驻）**

```
┌────────────────────────────────┐ 336×124
│▌! 审批 · 待处理 3        1/3  ⌃│ 左侧 3px 类型色条
│  需要允许执行测试命令           │ 标题 1–2 行
│  支付服务 · 修复登录重试 04:12 │ 归属 + 等待时长
└────────────────────────────────┘
```

**card（新增，展开）**

```
┌──────────────────────────────────────┐ 380×520
│ 审批  待处理 3          04:12   收起 │
│ 支付服务 · 修复登录重试 · session-9f2c…│
│ ──────────────────────────────────── │
│ 需要审批 · Bash                      │
│ 允许本次执行测试命令                  │
│ ┌ pnpm test --filter auth ─────────┐ │
│ └──────────────────────────────────┘ │
│                                      │
│ [拒绝] [允许本次] [打开会话]          │
│ ──────────────────────────────────── │
│ ● ● ○   上一张  下一张   查看全部     │
└──────────────────────────────────────┘
```

### 2.2 类型样式

| 类型 | 色条 | 图标 | 主操作 | 次操作 | 不能在此完成 |
|---|---|---|---|---|---|
| 审批 | 红 `#f08a8a` | `!` | 允许本次（二次确认） | 拒绝、打开会话 | 总是允许、查看完整工具参数 |
| 提问 | 蓝 `#78a9ff` | `?` | 下一题/提交 | 上一题、跳过、收起、打开会话 | 真正“取消请求”（协议没有） |
| 派发 | 紫 `#c3a6ff` | `↗` | 采用建议（二次确认） | 自定义、取消、打开看板 | 完整候选评分详情（可回面板） |

### 2.3 视觉区分（卡 vs 气泡）

| 特征 | status 气泡 | attention peek | attention card |
|---|---|---|---|
| 类型色条 | 无 | 有（3px） | 有（3px） |
| 计数/等待 | 无 | `待处理 N` + 秒表 | `待处理 N` + 队列 `1/N` + 秒表 |
| 关闭/收起 | 无（自动） | `展开` 箭头 | `收起`（不丢弃） |
| 自动消失 | working 结束 / success 5s | **永不**（未处理） | **永不**（未处理） |
| 鼠标 | click-through | 可点击 | 可点击/可聚焦 |
| 绿勾/卫星 | 有（working/success） | 无；只有类型图标 | 无；类型图标 + 队列点 |
| 球状态 | 绿脉冲（success 未读） | 琥珀环 + 计数 | 琥珀环 + 计数 |

**球的三层信号：**

- 数字角标 = 未处理总数（含已过期未确认项；过期只影响颜色/提示，不隐藏）。
- 小圆点 = 有未读（看过即灭，数字不变）。
- 外环 = 有待处理（琥珀）；没有待处理但 success 未读时才是绿色脉冲（沿用现有 `setBallUnread`）。两者不同时出现，避免“绿环到底代表完成还是待处理”。

---

## 3. 多张卡片：展示、切换、排序、打断

### 3.1 展示形态：单卡 + 计数 + 圆点 + 一条堆叠边（推荐）

**推荐**：一次只显示一张完整卡；顶部 `待处理 3`（总数）+ 底部 `1/3` 与圆点/左右按钮；背后露一条 4px 的下一张边，表示还有队列。

| 备选 | 结论 | 原因 |
|---|---|---|
| 单卡 + 计数（推荐） | ✅ | 380×520 的卡刚好装下一张审批或一题提问；焦点明确；误点最少；和“未处理常驻”一致 |
| 全部卡片堆叠展开 | ❌ | 3 张就超过一屏；后面的卡被遮住、点不到；键盘顺序混乱；遮挡应用内容 |
| 自动轮播 | ❌ | 决策卡不能移动目标；用户读一半被换走会误操作；也违背“常驻”直觉 |
| 默认长列表 | ❌ | 不是“卡”；每张都缩成一行会丢审批原因/选项；只适合按需查看全部 |
| 单卡 + 按需长列表（推荐补充） | ✅ | `N>5` 或点“查看全部”时，在**同一张卡内**切列表，按工作区/任务/会话分组；选中一行回到卡 |

**圆点/计数的截断**：`N≤5` 显示 N 个点；`N>5` 显示 `1/N` + `查看全部`，不再硬塞圆点。角标最大 `99+`。

> 线框：`shots/B2-multi-card.png`（展开卡）、`shots/B2-multi-peek.png`（常驻 peek）。

### 3.2 切换方式

| 方式 | 是否支持 | 说明 |
|---|---|---|
| 点圆点/左右按钮 | ✅ P0 | 主路径；按钮有 `aria-label="上一张待处理"` / `"下一张"` |
| 点卡头 `待处理 3` / 队列条 `1/3` | ✅ P0 | 打开按需列表 |
| 横向滑动 | ◐ P1 | 触控板/触屏可用；必须有 44px 的按钮兜底；不与纵向滚动冲突 |
| `←` / `→` | ◐ P1 | **仅在焦点位于卡头/队列条时**切换卡片；焦点在 `input/textarea/contenteditable` 时不拦截 |
| `Alt+←` / `Alt+→` | ◐ P1 | 切“题”（多问题步骤），与切卡分开，避免语义冲突 |
| 自动轮播 | ❌ | 同上：决策卡不自动换；如未来做，也只能是“非审批、非编辑中”的低优先级提醒，且默认关——本设计不做 |
| 球点击 | 保留 | 球仍然打开面板（现有行为）；展开卡由 peek 点击触发，不改球的主语义 |

### 3.3 排序与优先级

**推荐：审批 > 提问 > 派发确认 > 看板待验收/受阻。同类型按 `createdAt` 升序（最早优先）。**

理由：

- 审批/提问在等一个正在运行的工具/回合；派发确认只卡住指挥官自己的下一步，工作会话还没开始。
- 同类型 FIFO 防止后来的审批一直插队，最早的请求饿死。
- 当前卡**钉住**；优先级只决定“队列顺序”和“当前卡处理完后下一张是谁”，不决定“立刻抢走当前卡”。

**按会话/工作区分组？**

- **轮播/单卡：不分组**，按全局优先级 + FIFO；否则一个吵闹的工作区会长期占住队列，另一个工作区的审批永远轮不到。
- **卡头**永远显示 `工作区 · 任务 · 会话`，不混在一起不标注。
- **按需列表：分组**：工作区 → 任务 → 会话；组内按优先级/时间；组头显示数量；可筛选“全部/审批/提问/派发/当前工作区”。
- 同一会话的多张卡（例如审批 + 提问）是**两张独立卡**，不是合并进一个“会话气泡”；卡头都带同一个会话短 id。原生桥能看到同一会话的审批+提问，页内 `uiSession` 只能看到优先级高的那个——B 走原生桥，所以不受此限。

### 3.4 新卡到达与“正在操作/填写中”的中断策略

**总原则：不打断、不换卡、不抢焦点、不滚动。新卡只排队 + 提示。**

具体规则：

1. 当前卡（active）无论是否正在填写，都钉住；新卡插入队列，按优先级/时间排。
2. 新卡到达时：
   - 角标立即 +1；
   - 卡头出现一行 `新审批已排队 · 2 项` + `切换` 按钮（点击才切）；
   - `aria-live="polite"` 播报“新审批已排队，待处理 2 项”，不抢焦点；
   - 不自动展开、不自动播放声音、不改变当前输入框/光标/滚动。
3. 如果当前卡正在 `acting`（提交中）：新卡提示延后到提交结束；当前卡继续锁定。
4. 如果当前卡是问题卡且用户已填了部分答案：草稿按 `cardId` 保存；新卡不影响；切换回来恢复（见 §5.4）。
5. 如果当前卡被别的界面（DSH 官方卡）处理掉：收到 resolved 后当前卡移除；若有草稿，提示“已由其他端处理，未提交草稿未发送”；然后按队列取下一张。
6. 如果当前卡是过期派发：仍留在 active，但动作禁用；不会被新卡自动顶掉；用户点“知道了”或主动切换后才离开。
7. 如果用户把卡收起为 peek：active 不变；peek 仍显示这张卡；新卡只排队。这样不会因为收起就换掉用户正在看的卡。
8. 只有在以下情况才换 active：用户点上一张/下一张、用户点队列行、当前卡被处理/撤回、当前卡过期且用户点“知道了”、队列清空。

**明确不做**：新审批到达自动展开卡；新卡到达自动切到新卡；新卡到达自动聚焦；新卡到达自动把当前问题提交/丢弃。这四条都会直接破坏“填写中不被打断”。

### 3.5 未处理计数、已读、已处理、补位

| 概念 | 定义 | 何时变化 |
|---|---|---|
| 未处理 `unhandled` | active + 队列中所有未结算的卡（含过期未确认） | 卡到达 +1；处理/撤回/确认过期 −1 |
| 未读 `unread` | 用户还没看过这张卡 | 卡到达 = 未读；展开/停留 ≥800ms/操作 = 已读；数字角标不变 |
| 已处理 `handled` | 宿主 resolved 或动作成功 | 移除卡；角标 −1 |
| 过期 `expired` | 派发 30 分钟到期；或审批/提问视图失效但仍未确认 | 保留灰卡，动作禁用；用户点“知道了”才移除；角标暂时仍算未处理（用 `!`/灰字标出） |
| 撤回 `withdrawn` | 宿主取消/请求被撤回 | 1.5s“请求已撤回”提示后移除；不算用户处理 |

**补位规则：**

- 动作成功 → 卡进入 180ms 的“已处理”态 → 移除 → 取队列中**优先级最高 + 最早**的一张作为 active；角标 −1。
- 若下一张有草稿，恢复草稿和步骤；若没有，从第 1 题/默认视图开始。
- 队列为空 → 回到 status（或 success，见 §4）；球环消失；若还有 success 未读，显示绿脉冲。
- 若当前卡被其他端处理 → 不走“已处理”动画，直接替换并提示“已在对话中处理”；角标 −1。
- 若当前卡过期：保留在 active（动作禁用），不自动换；用户点“知道了”或主动切换后才补位；角标仍包含过期卡，直到“知道了”。

### 3.6 队列/卡状态机

```
                    ┌──────────── 新卡到达（不抢占）────────────┐
                    ▼                                          │
[无待处理] ──卡到达──> [queued(unread)] ──成为active──> [active(seen)] ──提交──> [acting]
     ▲                    ▲                                │                    │
     │                    │                                │ 收起/展开           │ 成功
     │                    └──────── 用户切换/上一张/下一张 ──┘                    ▼
     │                                                                      [settled] ──> 移除
     │                                                                           │
     └──────────────────────── 队列为空 + 无 success ────────────────────────────┘
                                                                                 
[active] ──源 resolved / 404 ──> [withdrawn] ──1.5s──> 移除
[active] ──过期──> [expired] ──知道了──> 移除（可操作卡补位）
[acting] ──失败──> [active]（保留错误，允许重试）
```

**active 钉住规则：**

```
newCard(arrived):
  queue.insert(priority, createdAt)
  unhandled += 1
  if active == null: active = queue.takeHighest()
  else: showNewBadge(); doNotFocus(); doNotSwitch()

switchTo(id):
  if active.acting: return
  active = id; markSeen(id); restoreDraft(id)

handleSuccess(active):
  queue.remove(active); unhandled -= 1
  active = queue.takeHighest()   // 优先级 + FIFO
```

---

## 4. 卡片与普通消息气泡共存

### 4.1 气泡类型盘点（按当前代码，不虚构）

| 类型 | 当前是否存在 | 触发 | 生命周期 | 处理 |
|---|---|---|---|---|
| working | ✅ | `view.busy` | 持续到 busy 结束 | pending 时折叠成卡内一行 `运行中 · 活动文案` |
| success | ✅ | busy 刚结束 | 5s 后收起 + 球未读 | pending 时**暂停计时/延后**；pending 清空后再补播 |
| 新消息 | ❌ 不是独立气泡 | `commander.message` 只进 store | 无 | 不新增；success 已能展示最后一轮 assistant 文本 |
| 错误 | ❌ 不是气泡 | 面板 notice/banner；offline 时气泡 hidden | 面板内 | 卡内错误 inline；不借气泡显示错误 |
| quick input | ✅ 同窗 | 球悬停 0.8s | 输入期间 | 最高优先级；卡展开时禁用/先收起 |
| 球未读脉冲 | ✅ 不是气泡 | success 收起后 | 直到点球/开面板 | pending 时让位给琥珀环 |

### 4.2 优先级：同一时刻只显示一个 surface

```
quick input  >  attention card  >  attention peek  >  working  >  success  >  hidden
```

- **不把卡和气泡上下叠在一起**。336×124 只有 124px 高，叠两条会互相挤压；380×520 的卡里再塞一条气泡会破坏“卡是唯一焦点”。
- pending 时：peek/card 占位，status 不单独显示；working/success 折叠成卡内一行：
  - working：`运行中 · 正在运行 pnpm test…`（截断 60 字符）；
  - success：`本轮已完成` 小 chip（回复内容在面板/对话里看）；
  - 离线：`连接断开 · 操作暂不可用`（卡保留，动作禁用）。
- pending 清空时：
  - 如果有被延后的 success，先播 5s success，再转球未读；
  - 否则如果 busy，显示 working；
  - 否则 hidden。
- quick input 打开时：暂时盖住 peek/status；关闭后回到 peek（有 pending）或 status。**卡展开时禁用 quick**，避免两个交互面抢焦点；要输入就先收起卡。
- 面板打开时：沿用现有“打开面板确认 success/未读”的逻辑（`BubbleApp.tsx:362-369`），但不清理待处理卡。

> 线框：`shots/B2-coexist.png`（pending + success 延后）、`shots/B2-status-success.png`（无 pending 的 success）。

### 4.3 同一会话/不同会话

- 没有“每个会话一个气泡”这回事：原生壳只有一个 bubble 窗。**同一会话的多张卡是两张独立卡**，不是并进一个“会话气泡下方”。
- 卡头固定显示 `工作区 · 任务 · 会话短 id`；不同会话的卡不会无标签混排。轮播可以混排（按优先级），但每张卡自带归属；按需列表按工作区/任务/会话分组。
- 如果同一会话有审批 + 提问：原生桥能看到两张（审批优先），用户处理哪张由卡决定；不会把提问塞进审批卡里。

### 4.4 336×124 的共存尺寸/位置

| surface | 尺寸 | 位置 | 备注 |
|---|---|---|---|
| status | 336×124 | 球左/右侧，贴球 | 现有 `position_bubble`（`main.rs:511-548`） |
| peek | 336×124 | 同上 | 同窗切换，不改变位置，只改内容和 click-through |
| card | 380×520 | 同上，向上/向下生长并 clamp | 同窗 `set_size` + 重定位；不新开窗 |
| quick | 336×124 | 同上 | 现有 |

**card 展开时的视觉过渡**：peek 内容先淡出 100ms → Rust 改尺寸/重定位 → card 淡入 160ms；收起反向。减少“窗口突然变大”的跳变；`prefers-reduced-motion` 下直接切换。

### 4.5 多气泡+多卡同时到达的队列与截断

- status 气泡**不排队**：working 以最新活动为准；success 只保留一个 `deferredSuccess`（最新回复），不做“多条 success 队列”。
- attention 卡**全部保留**：active + 队列；角标 `99+` 截断显示，但数据不丢；卡内“查看全部”列表可滚动。
- 同帧到达多张：按优先级/FIFO 插入；只显示 active；不播放多次动画；角标一次性更新；`aria-live` 合并播报“新增 N 项”。
- 卡内容截断：标题 2 行、meta 1 行、正文滚动；选项/按钮不截断；问题一次一题，不做 5 题同屏压缩。

### 4.6 状态机（气泡/卡/输入）

```
                 ┌──────── quick open（球悬停 0.8s）────────┐
                 ▼                                          │
[hidden] ──busy──> [working] ──busy end──> [success 5s] ──> [hidden + ball unread]
   ▲                  │                         ▲
   │                  │ pending arrives         │ pending clears + deferred success
   │                  ▼                         │
   └────────────── [attention peek] <──收起── [attention card]
                       │  ▲                       │
                       └──┘ 点击/展开              │ 提交/源 resolved
                                                   ▼
                                             [handling] → 下一张 / peek / status
```

**关键不变量：**

- `pendingCount > 0` 时，窗口内容只能是 peek 或 card；不能是 working/success。
- `quickOpen` 时，窗口内容只能是 quick；卡/peek 暂停显示但不丢状态。
- `pendingCount === 0` 时，才允许 working/success。
- `deferredSuccess` 只在 pending 清空后消费一次；消费后球未读。

---

## 5. 提问卡片：多个问题

### 5.1 分步 vs 一次列出

**推荐：>1 题时单卡分步，一题一屏；1 题时直接显示。**

理由：

- 380×520 的卡装不下 5 题 × 选项 × 自定义输入；一次列出必然滚动 + 压缩，选项点击区变小，误点增加。
- 分步可以做“未答/已答/跳过”的明确状态和进度；提交前校验更清楚。
- 一题一屏和现有 `QuestionCard` 的 `page` 实现一致（`QuestionCard.tsx:44-66`），改造成本低。

**布局：**

> 线框：`shots/B2-quiz-step.png`（第 2/5 题 + 新卡排队）、`shots/B2-quiz-validation.png`（提交校验）。

```
┌──────────────────────────────────────┐
│ 提问  待处理 2        第 2/5 题  收起 │
│ ● ● ○ ○ ○   已答 1 · 跳过 1 · 未答 3 │
│ ──────────────────────────────────── │
│ 题头：范围                            │
│ 先处理哪个工作区？                    │
│ 说明文字（可滚动）                    │
│ ○ 支付服务（推荐）                    │
│ ○ 订单服务                            │
│ ○ 稍后                                │
│ [自定义回答…]                         │
│ ──────────────────────────────────── │
│ [跳过本题] [上一题] [提交] [下一题]   │
└──────────────────────────────────────┘
```

- `第 2/5 题` 是**题内进度**；`待处理 2` 是**卡总数**，队列条显示 `卡 1/2`。两个计数必须不同标签，避免“2/5 还是 1/2”混淆。
- 进度点：已答=实心、跳过=半实心/划线、未答=空心；每个点 `aria-label="第 3 题，未答"`。
- 单题：隐藏进度点和上一题/下一题，直接显示选项 + 提交。

### 5.2 操作与状态

| 操作 | 行为 | 协议/状态 |
|---|---|---|
| 选选项 | 单选替换；多选切换 | `selected` |
| 自定义 | 单选自定义覆盖选项；多选补充 | `custom`（trim 后非空） |
| 跳过本题 | 标记 `skipped`，自动下一题；跳过 = `{id, selected: []}` | 合法的“已回答”形态 |
| 上一题/下一题 | 允许未答也翻页；不丢草稿 | 页面状态 `step` |
| 提交 | 校验所有题已答/已跳过；一次 batch | `questionsComplete` + `buildAnswerPayload`（`questions.ts:178-202`） |
| 收起 | 回 peek，**不是取消请求** | `collapsed`；宿主仍 pending |
| 打开会话 | 跳到官方问题卡（可看到完整上下文） | `openSessionWindow` |
| 取消请求 | **不做**；协议没有 cancel | 见 §5.6 |

**部分回答**：允许。草稿按 `questionId` 保存；进度点/摘要显示 `已答 X · 跳过 Y · 未答 Z`。

**提交前校验：**

- 所有题都必须 `answered` 或 `skipped`；自定义空白不算答；多选至少 1 项或自定义非空。
- 提交按钮**保持可点**，但未完成时点它不 POST：滚动/跳到第一道未答题，顶部错误条“还有 2 题未回答”；避免“灰按钮但不知道为什么灰”。
- 错误用 `role="alert"` + `aria-live="assertive"`；校验失败不改变已填草稿。
- 提交时禁用所有输入，按钮显示“提交中…”；失败保留草稿并显示错误；成功后一次性移除。

**答案回传：一次 batch，不逐题提交。**

- 原生桥 `POST /commander/native/question/:id` 的 `answers` 必须覆盖全部题，长度必须一致（`question-bridge.ts:102-129`）。
- 页内 `PendingQuestion.answer()` 同样接收一个 `QuestionAnswerPayload`（`questions.ts:38-40`、`:186-202`）。
- 逐题提交会产生多个互相竞争的 answer、并可能被 `validateAnswers` 拒绝；**不要逐题 POST**。

### 5.3 题目/批次状态机

```
批次：
[unseen] ──展开──> [active]
                    │
                    ├─ 任题变化 ──> [partial]（已答/跳过 < 全部）
                    ├─ 全部答/跳过 ──> [complete]
                    ├─ 提交 ──> [submitting] ──成功──> [submitted] ──> 移除
                    │                         └──失败──> [complete]（保留草稿+错误）
                    ├─ 源 resolved ──> [withdrawn] ──1.5s──> 移除
                    └─ 超时/失效 ──> [stale]（只读，保留到确认/源 resolved）

单题：
[unanswered] ──选择/自定义──> [answered]
             ──跳过──────────> [skipped]
             ──修改──────────> [answered]（可来回）
```

### 5.4 中途来新卡：草稿保留

- 草稿必须存在 **BubbleApp/队列层**，按 `cardId + questionId` 存；不能只放在 `QuestionCard` 的 `useState` 里——现有组件在 `item.questionKey` 变化时会重置（`QuestionCard.tsx:44-51`），切卡/重挂载会丢。
- 新卡到达：不换 active、不重置 step、不重置 drafts；只排队 + banner。
- 用户主动切走再切回：恢复 step + drafts；卡头显示“草稿 · 第 2/5 题”。
- 收起/展开：草稿保留（同一进程内）。
- 页面刷新：P0 不保证；P1 可选 `localStorage`（按 `questionKey`，只存非敏感选择；上线前需产品确认）。
- 源 resolved 时草稿作废；提示“已由其他端处理，未提交草稿未发送”。

### 5.5 超时/过期语义（与现有 10 分钟 TTL 的冲突）

**问题：** 现有 approval/question 桥 10 分钟到期就 `pending.delete` + 广播 resolved（`approval-bridge.ts:95-98`、`question-bridge.ts:162-165`），但底层 DSH 请求可能还在等；壳上的视图先消失，和“未处理常驻”冲突。

**B 的规则：可见生命周期 ≠ 可回答生命周期。**

| 状态 | 触发 | UI | 动作 | 移除条件 |
|---|---|---|---|---|
| `live` | 正常 | 正常卡 | 可用 | settled/withdrawn |
| `stale` | 桥超时/心跳丢失，但宿主可能还在等 | 灰条“等待超时，仍可在对话中处理” | 保留可用（如果桥还 pending）；否则只读 | 源 resolved 或用户“知道了” |
| `expired` | 派发 30min TTL | 灰卡“已过期 · 需重新发起” | 禁用 | 用户“知道了” |
| `withdrawn` | signal abort/宿主取消 | 1.5s 提示 | 不可用 | 自动移除 |

- **审批**：没有自然过期；保留到 resolved/withdrawn。桥超时后若请求仍可由 DSH 回答，标记 `stale`，不要删卡。
- **提问**：`askTimed` 可能进入 `continued`（官方投影仍可答）；原生桥只覆盖前台等待。桥超时/结算后，如果官方仍可在对话回答，卡标记 `stale` 并给“去对话回答”；不要假装还能在壳上提交。
- **派发**：30 分钟硬过期；灰卡保留到“知道了”；新派发覆盖旧派发时，旧卡立即变“已被新的派发确认替换”，可自动移除或 1.5s 后移除。
- 任何 POST 404/409：视为 `withdrawn/settled`，移除并提示；不要重试到死。
- 跨 Host 重启：请求本身无法恢复；B 不承诺跨重启，只显示“本次进程内常驻”。（审批/提问桥是内存态，`decisions.ts:1`。）

### 5.6 “取消”的准确语义

- 提问**没有** cancel RPC：`question-bridge` 只有 `resolve(id, answers)`，答案必须覆盖全部题（`question-bridge.ts:204-211`、`:102-129`）；官方 `PendingQuestion` 也没有“取消”接口给 dsh-commander 用。
- 因此卡上的 `收起` 是“暂不回答，保留待处理”，不是取消；`跳过本题` 是对该题的合法回答（`selected: []`），不是取消整批。
- 如果产品需要“取消整批”，必须先改契约（Host 侧 delegate/abort + 官方 UI 语义），不在本轮 B 的 P0/P1 里偷偷实现。

---

## 6. “展开”交互、键盘与无障碍

### 6.1 展开路径：同窗放大，不是新窗口/不是只能回面板

**推荐：点击 attention peek → 同一个 bubble 窗切到 `card` 态，尺寸 336×124 → 380×520。**

- 触发：peek 整个区域可点（仅 pending 时）；`cursor:pointer`；右侧 `⌃` + “展开”。
- 焦点：只有**用户显式展开**才把焦点给卡；新卡到达绝不聚焦。
- 收起：`Esc`、卡头“收起”、球点击（球仍打开面板；卡随面板打开收起）。**不提供点外部自动关闭**，因为未处理要常驻；卡也不会因失焦自动消失。
- 回跳：完整工具参数、always allow、完整 plan、复杂候选评分 → `打开会话/面板` 链接；不是只能回跳，但复杂内容回跳。
- 技术：复用 `set_quick_input` 已验证的同窗“切交互/聚焦”能力（`main.rs:618-638`）；新增一个 `set_bubble_mode`（`status|attention|card|quick`）命令，由 Rust 改尺寸/click-through/focus；具体缺口见 §8。
- **不推荐**：把 336×124 的 peek 本身做成完整卡（装不下多题/多选项）；也不推荐新开一个独立 card 窗（P0 多一套窗口/定位/ACL，收益不抵成本；如果同窗 resize 在真机上不稳定，P1 再评估独立窗，卡内规格不变）。
- 当前气泡窗是 `.resizable(false)`（`main.rs:474`）；程序化 `set_size` 是否受此约束需要真机 spike。若不生效，P1 改独立 card 窗或允许程序化 resize（卡内规格不变）。

### 6.2 焦点与窗口

| 状态 | click-through | 可获得键盘焦点 | 说明 |
|---|---|---|---|
| status | 是 | 否 | 保持现有不抢焦点 |
| peek | 否 | 否（点击只触发展开） | 只让 336×124 区域可点；不抢输入焦点 |
| card | 否 | 是（仅显式展开时 `set_focus`） | 卡内 Tab/输入可用；失焦不自动收起 |
| quick | 否 | 是 | 现有行为；card 打开时禁用 |

- Mac 的 `accept_first_mouse` 在 peek/card 需为 `true`；status 可维持现状。若 peek 在无焦点时点击不生效，**兜底**：点球打开 card（P1），或先聚焦 peek（会抢焦点，作为最后手段）。
- 卡展开时球仍可见；球点击打开面板，卡收起（未处理仍在，peek 回来）。

### 6.3 键盘

| 键 | 行为 | 约束 |
|---|---|---|
| `Tab` / `Shift+Tab` | 卡内 DOM 顺序：收起 → 选项/自定义 → 跳过/上一题/提交/下一题 → 队列条（上一张/下一张/查看全部） | 不劫持浏览器/输入法；P1 可把队列切换提到卡头，减少 Tab 次数 |
| `Esc` | 卡 → peek；peek 不关闭、不丢弃 | 不把 Esc 当“拒绝/取消” |
| `Enter` | 聚焦按钮时触发该按钮；问题输入框内不提交（避免误发） | 输入法组合中不处理 |
| `Ctrl/Cmd+Enter` | 提交整批问题（仅在卡内、校验通过） | 可选 P1 |
| `←` / `→` | 仅当焦点在卡头/队列条时切卡 | 输入框/文本域中不拦截 |
| `Alt+←` / `Alt+→` | 问题步骤上一题/下一题 | 输入框中不拦截 |
| `Space` | 按钮原生行为 | 不自定义 |

**焦点返回：**

- 展开：焦点进卡（卡容器 `tabIndex=-1`，再落到首个可操作项）。
- 收起：焦点释放；若卡从 peek 的点击打开，best-effort 交回上一个应用/面板（peek 本身不是可聚焦按钮）。P1 可给 peek 一个可聚焦的“展开”入口；不强行把焦点塞回不可聚焦的球。
- 当前卡被 resolved：焦点移到下一张卡；队列空则释放焦点/回球（球不可聚焦，回面板或上一个应用）。
- 新卡：不移动焦点；只 `aria-live`。

### 6.4 无障碍

- `role="dialog"` + `aria-labelledby`（标题）+ `aria-describedby`（类型/归属/状态）；**不用 `aria-modal=true`**（它不是模态，别锁定整个应用）。
- 卡头计数：`aria-label="待处理 3 项，当前第 1 项，审批，支付服务，修复登录重试"`；圆点 `aria-current`。
- 新卡：`aria-live="polite"`；校验错误：`role="alert"`。
- 类型/优先级不能只靠颜色：类型文字 + 图标 + `待处理` 文案。
- 选项是原生 `button`/`aria-pressed`；多选用 `aria-pressed` 或 checkbox 语义；跳过/提交有明确 label。
- 点击区 ≥44×44；字体不小于 11.5px；对比度满足 WCAG AA。
- `prefers-reduced-motion`：关闭展开/补位/堆叠动画。
- VoiceOver：卡展开后读标题、类型、归属、进度；不要读整段长 detail，提供“详情”按钮。
- **已知限制**：原生球窗 `focusable(false)`（`main.rs:339-346`），纯键盘用户不能从桌面 Tab 到球；打开卡目前是**指针优先**。键盘兜底是全局热键打开面板（现有）或 P1 增加“热键打开待处理卡”；这是 B 的无障碍缺口，需要产品拍板。

---

## 7. 多会话/多工作区归属

### 7.1 显示规则

- 卡头第二行：`[工作区色点] 工作区名 · 任务标题 · 会话短 id`；指挥官会话显示 `指挥官`，工作会话显示 `工作会话`。
- 卡类型：`审批` / `提问` / `派发确认`；审批显示工具名；提问显示题头；派发显示推荐目标。
- 缺归属：显示 `未关联会话` + 警示点；`打开会话` 禁用；这是桥字段补齐前的降级，不应长期存在。
- 队列列表：按 `工作区 → 任务 → 会话` 分组；组头显示工作区色点和数量；组内按优先级/时间。
- 轮播：不按工作区分组（避免饿死其他工作区），但每张卡都带归属；卡头可以有一个“仅看当前工作区”筛选（P1）。

### 7.2 归属字段从哪来（Host 侧）

| 字段 | approval | question | dispatch |
|---|---|---|---|
| sessionId | `request.agent?.id`（`Agent.id` 是 SessionId；`dsh-user-approval/src/types.ts:63-76`） | `request.agent?.id`（`dsh-user-questions/src/types.ts:146-163`） | `pendingDispatch.recommendation.sessionId` / candidate |
| callId | `request.callId` | `request.wait?.callId` | — |
| taskId | `stores.sessions` 的 work link（sessionId → taskId） | 同左 | `pendingDispatch.taskId` |
| workspaceId/name | task → workspace；指挥官会话用 binding workspace | 同左 | task → workspace；推荐目标另有 workspaceId/name |
| 标题 | task title + session title（可缺） | 同左 | `taskTitle` + 推荐 `sessionTitle` |
| 时间 | `request` 到达时间（现有 `at`） | 同左 | `createdAt` |
| 过期 | 无（signal 撤回） | `askTimed` 的 wait/宿主投影；桥可给 `staleAt` | `expiresAt` |

> 映射实现放在 Host（唯一写者），不要在每个客户端重复。建议新增 `GET /commander/attention` 只读投影；B 的 bubble 页面读它，或者至少让 native 桥的 `ApprovalView`/`QuestionBatchView` 带上这些字段。

---

## 8. 与现有事件缺口的逐条对应

### 8.1 缺口表

| # | 缺口 | 现状证据 | B 需要 | 归属 | 优先级 | 估时 |
|---|---|---|---|---|---|---|
| G1 | approval view 无归属 | `ApprovalView` 只有 id/toolName/reason/at/canAnswer（`approval-bridge.ts:20-27`）；原始请求有 `agent`/`callId`（`dsh-user-approval/src/types.ts:63-76`） | 加 `sessionId/taskId/workspaceId/callId`；用 stores 映射 task/workspace | Host | P0 | 0.5d |
| G2 | question view 无归属 | `QuestionBatchView` 只有 id/questions/at/canAnswer（`question-bridge.ts:21-27`）；原始请求有 `agent?`/`wait.callId`（`dsh-user-questions/src/types.ts:146-163`） | 同上；加 `title`/`callId` | Host | P0 | 0.5d |
| G3 | 10 分钟 TTL 删视图 | `DEFAULT_TIMEOUT_MS` + timer `pending.delete` + resolved（`approval-bridge.ts:54`、`:95-98`；`question-bridge.ts:65`、`:162-165`） | 不删视图；加 `staleAt/expiresAt`；404 终态；契约改 | Host + 契约 | P0 | 0.5d |
| G4 | `isShellFocused` 未使用 | 选项声明/传参，无调用点（`approval-bridge.ts:46`、`host/index.ts:331-334`；`rg` 仅 4 处） | B 需要面板关闭也可见：明确“始终双显 + race”并改契约，或新增只读观察者；删掉死选项 | Host + 契约 | P0 | 0.25d |
| G5 | BubbleApp 不读 native 事件/无卡 | `BubbleApp` 只有 status/quick（`BubbleApp.tsx:15-31`、`:342-343`）；WindowApp 才有 SSE（`WindowApp.tsx:184-246`） | 初始 GET `/native/approvals|questions` + SSE；加 peek/card 分支；复用三张卡 | Client | P0 | 1.5d |
| G6 | 气泡窗固定/click-through/非焦点 | `main.rs:41-42`、`:476-477`、`:493` | 新增 `set_bubble_mode(status|attention|card|quick)`：改尺寸、click-through、accept first mouse、card 聚焦 | Native | P0 | 1–1.5d |
| G7 | 命令/ACL 未注册 | `build.rs:6` 命令清单；`capabilities/default.json` | 加 `allow-set-bubble-mode` + invoke handler + capability | Native | P0 | 0.25d |
| G8 | BubbleApp 不读 dispatch 快照 | 只有 WindowApp/Overlay 读 `pendingDispatch`（`WindowApp.tsx:131-133`） | 读 `state.pendingDispatch` + `dispatch.updated`；映射 task/candidates | Client | P0 | 0.25d |
| G9 | 问题草稿随组件重置/切卡丢失 | `QuestionCard` 用局部 `page/drafts`，`questionKey` 一变就重置（`QuestionCard.tsx:44-51`）；`×` 只隐藏（`:91-93`） | 草稿提升到队列层，按 cardId/questionId；`收起` 不丢；`×` 改为收起 | Client | P0 | 0.5d |
| G10 | 气泡 success 5s/阶段互斥 | `BubbleApp.tsx:33`、`:463-516`；`bubble.ts:104-112` | pending 优先；success 延后/暂停；quick 优先；离线卡保留 | Client | P0 | 0.5d |
| G11 | 无“新卡不打断”策略 | 现有页内壳会自动开面板（`Overlay.tsx:431-458`，非 native） | B 明确：新卡只排队 + banner；不自动展开/切换/聚焦 | Client | P0 | 0.25d |
| G12 | 键盘打开卡无入口 | 球 `focusable(false)`（`main.rs:339-346`）；气泡 click-through | P0 指针优先；P1 热键打开卡/焦点返回 | Native/Client | P1 | 0.5d |
| G13 | `uiSession` 每会话只一条 pending | `dsh-client-ui-session/src/client/index.ts:486-506` | **B 原生不依赖**；若做浏览器 B 需 Host 投影，否则同会话审批+提问只能看到一条 | Host/契约 | 备注 | — |
| G14 | 无跨重启恢复 | 桥/派发决策内存态（`decisions.ts:1`） | 明确只保证本次进程内；不假装恢复 | 契约 | 备注 | — |

### 8.2 推荐的最小接口改动（不改写路径）

1. **Host 只读投影**（首选）：`GET /commander/attention` + SSE `attention.updated`，字段即 §7.2；BubbleApp 只读它。好处：审批/提问/派发统一，BubbleApp 不需要分别解析三种事件；页内/菜单栏未来也能复用。
2. 如果不想加新端点：直接扩 `ApprovalView`/`QuestionBatchView` 字段，BubbleApp 分别订阅 `native.approval`/`native.question` + `dispatch.updated`。成本略低，但客户端要合并三套事件。
3. **契约改动**：`native-shell-contract.md:167` 的“条件接管”与 `approval-bridge.ts` 实际“始终 race”不一致；B 需要面板关闭时也可见，建议明确“始终双显 + race + 已处理兜底”，并删除/实现 `isShellFocused`。
4. **Rust 命令**：`set_bubble_mode` 一个命令覆盖 `status/attention/card/quick`，Rust 负责尺寸/位置/click-through/focus；`build.rs:6`、`capabilities/default.json`、`main.rs` invoke handler 三处同步。
5. **不改写通道**：审批仍 `POST /native/approval/:id`；提问仍 `POST /native/question/:id`；派发仍 `POST /commander/message`；不新增第二个 answerer。

### 8.3 安装版 DSH 包路径

正文中 `dsh-client-ui-*` / `dsh-user-*` 路径的完整前缀：

`/Applications/DeepSeek Harness.app/Contents/Resources/app.asar/dsh/node_modules/@deepseek-ai/`

---

## 9. 成本（只算 B，P0/P1）

> 假设：1 名熟悉本仓库的工程师；含单测/harness；不含评审、macOS 手工回归、设计稿返工；误差 ±30%。

### P0（5–6.5 人日）——“能看见、能切换、能处理、不打断”

| 工作 | 人日 |
|---|---|
| Host：approval/question 归属字段 + `staleAt`，TTL 不删视图；`attention` 投影或扩展现有 view | 1–1.5 |
| Rust：`set_bubble_mode` + 380×520 尺寸/定位 + click-through/focus + ACL/build | 1–1.5 |
| BubbleApp：peek/card 分支 + 队列 + 单卡切换 + 新卡排队 banner + 球角标/未读 | 1.5 |
| 三类卡复用与动作：审批 allow/reject、单题提问、派发 adopt/cancel；二次确认 | 0.5 |
| 多问题分步：进度、上一题/下一题、跳过、一次 batch、草稿提升 | 0.5–1 |
| 单测/harness/截图回归 | 0.5 |

**P0 验收：** 不打开面板，peek 可见；3 张卡可切换；新卡不打断；审批/提问/派发可处理；5 题分步可答；成功/失败/已处理/过期有明确状态。

### P1（2–3.5 人日）——“打磨与边界”

| 工作 | 人日 |
|---|---|
| 按需队列列表（工作区/任务/会话分组、筛选、跳转） | 0.5–1 |
| 键盘/无障碍：焦点返回、`Esc`、`Tab`、`Ctrl+Enter`、`aria-live`、VoiceOver 回归 | 0.5–1 |
| 过期/失效/被其他端处理/新派发覆盖旧派发/离线 | 0.5 |
| 草稿持久化（localStorage，可选）、补位动画、`prefers-reduced-motion` | 0.5 |
| 焦点/点击穿透真机回归、多显示器/全屏 Space | 0.5 |

**B 总计：7–10 人日**（P0 5–6.5 + P1 2–3.5）。如果 P0 只做“peek + 单卡 + 审批/提问/派发 + 多问题”，不做二次确认动画/列表，可压到 **5–6 人日**；但新卡不打断、TTL 不删视图、归属字段这三件事不能省。

### 风险

- **焦点/点击穿透**：peek 可点但不聚焦，在 macOS 上需实测；不行就 P1 改“点球展开”或先聚焦（会抢焦点）。这是 B 最大的技术风险。
- **窗口 resize**：气泡窗 `.resizable(false)`（`main.rs:474`），336×124 ↔ 380×520 的程序化改尺寸/重定位可能被限制或闪；需要真机验证；不行就 P1 改独立 card 窗（卡内规格不变）。
- **遮挡**：380×520 会盖住内容；只能靠“显式展开 + 收起 + 不自动展开”控制；不做半透明/自动隐藏，因为未处理要常驻。
- **状态不同步**：DSH 官方卡、面板卡、B 卡三处可答；必须处理 404/already settled/重复提交；一次性锁 + 源 resolved 兜底。
- **草稿丢失**：切卡/收起/新卡/重挂载都可能丢；草稿必须在队列层，不在 `QuestionCard` 局部。
- **10 分钟 TTL**：不改就会“用户还没看到就消失”；必须与契约一起改。
- **跨重启**：不恢复；常驻只限本次 Host 进程，产品要明确。
- **无障碍**：球不可聚焦；纯键盘打开卡需要 P1 热键；不承诺 P0 完全键盘可达。

---

## 10. 验收清单

### 场景 1：多卡

- [ ] 3 张卡（审批/提问/派发）时 peek 显示 `待处理 3`，圆点 `1/3`；点开 card 显示当前卡。
- [ ] 上一张/下一张/圆点切换不丢草稿；切换后角标数字不变。
- [ ] 新审批到达：角标 +1，当前卡不换、不聚焦、不滚动；banner 出现；点“切换”才换。
- [ ] 当前卡提交中：新卡只排队，不打断；提交失败保留卡和错误。
- [ ] 处理当前卡后，下一张按优先级/时间补位；队列空回 status；角标减一。
- [ ] 已读：展开后未读点消失、角标数字不变；未展开的卡仍有未读点。
- [ ] 被其他端处理：1.5s 提示后移除，不重复提交。
- [ ] 过期派发：灰卡、动作禁用、`知道了` 才移除；新可操作卡可补位。
- [ ] 同一会话两张卡（审批+提问）分别显示、归属一致；不同工作区不混排且都有标签。

### 场景 2：卡 + 气泡

- [ ] working 无 pending：336×124 状态气泡，活动文案正常。
- [ ] success 无 pending：5s 后收起 + 球绿脉冲。
- [ ] pending：peek 取代 status；不出现两条气泡上下叠。
- [ ] pending + working：peek 内 `运行中 · 活动`，无独立 working 气泡。
- [ ] pending + success：peek 内 `本轮已完成` chip；不弹 success；pending 清空后补播 5s，再绿脉冲。
- [ ] quick 打开：quick 盖住 peek；关闭后回 peek；卡展开时 quick 不可用。
- [ ] 离线：status 隐藏；peek/card 保留，动作禁用 + 错误提示；重连恢复。
- [ ] 球：角标=未处理；未读点=新；琥珀环=pending；绿脉冲=success 未读；不同时出现。

### 场景 3：多问题

- [ ] 5 题分步：`第 2/5 题` 与 `待处理 2` / `卡 1/2` 分开显示。
- [ ] 上一题/下一题可跳；未答也能翻页；进度点区分已答/跳过/未答。
- [ ] 部分回答后新卡到达：草稿保留、步骤不变；切走再切回恢复。
- [ ] 跳过某题后提交合法；全部未答提交被拦截并跳到第一道未答。
- [ ] 提交一次 batch；失败保留草稿；成功移除并补位。
- [ ] 收起不取消请求；重新展开草稿还在；“取消请求”不在 UI 中出现。
- [ ] 超时/失效显示灰条/只读；不自动消失；404 后正确终态。

### 通用

- [ ] `Tab` 顺序合理；`Esc` 收起；`Enter` 不误提交；输入法组合不拦截。
- [ ] `prefers-reduced-motion` 下无动画；颜色之外有文字/图标。
- [ ] 480/1280/1440 宽度、800/900 高度下不溢出；多显示器/全屏 Space 位置正确。
- [ ] 不新增运行时依赖；`typecheck` / `test` / `build` / client harness 通过（落地时）。
- [ ] 不改 live、不自动批准/回答/派发、不新增 answerer。

---

## 附录 A：B 相关代码坐标

| 位置 | 内容 |
|---|---|
| `packages/dsh-commander/src/client/bubble.ts:7` | BubblePhase 只有 hidden/working/success |
| `bubble.ts:104-112` | 阶段推导；offline 隐藏 |
| `packages/dsh-commander/src/client/BubbleApp.tsx:15-31` | 当前气泡 import（无卡片） |
| `BubbleApp.tsx:33` | success 5s |
| `BubbleApp.tsx:342-343` | 只有 bubble/quick 两种内容 |
| `BubbleApp.tsx:436-461` | 快捷输入优先/切换 |
| `BubbleApp.tsx:463-516` | 阶段 effect；success 5s 收起 |
| `BubbleApp.tsx:523` | 无内容不渲染 |
| `packages/dsh-commander/src/client/QuestionCard.tsx:44-51` | page/drafts 随 questionKey 重置 |
| `QuestionCard.tsx:57-69` | 当前分步/跳过/提交实现 |
| `QuestionCard.tsx:77-93` | 题内进度 + 卡队列 + × |
| `QuestionCard.tsx:137-153` | 跳过/打开会话/提交 |
| `packages/dsh-commander/src/client/questions.ts:178-202` | 全答校验 + 一次 batch 编码 |
| `packages/dsh-commander/src/client/approval.ts:67-89` | 审批来源（workSessions） |
| `approval.ts:101-114` | 复用 PendingApproval.answer |
| `packages/dsh-commander/src/client/dispatch.ts:230-241` | `[dispatch-confirm]` 文本协议 |
| `packages/dsh-commander/src/host/native/approval-bridge.ts:20-27` | 审批 view 字段 |
| `approval-bridge.ts:46` | isShellFocused 选项 |
| `approval-bridge.ts:54`、`:95-98` | 10 分钟超时删视图 |
| `approval-bridge.ts:83-119` | 监听、广播、race |
| `question-bridge.ts:21-27` | 提问 view 字段 |
| `question-bridge.ts:65`、`:162-165` | 10 分钟超时 |
| `question-bridge.ts:102-129` | 答案必须覆盖全部题 |
| `question-bridge.ts:154-186` | 监听、广播、race |
| `packages/dsh-commander/src/host/index.ts:106-110` | `dispatch.updated` |
| `host/index.ts:328-355` | 两个桥的装配 |
| `packages/dsh-commander/src/host/api/server.ts:257-302` | native GET/POST |
| `packages/dsh-commander/src/client/state.ts:257-260` | dispatch.updated 应用 |
| `packages/dsh-commander/src/client/types.ts:240-269` | PendingDispatchView |
| `packages/dsh-commander/native/tauri/src/main.rs:41-42` | 气泡尺寸 |
| `main.rs:339-346` | 球窗非焦点 |
| `main.rs:462-505` | 气泡窗创建 |
| `main.rs:476-477`、`:493` | 非焦点/click-through |
| `main.rs:511-548` | 气泡定位 |
| `main.rs:618-638` | 快捷输入同窗切交互/聚焦 |
| `native/tauri/build.rs:6` | 命令白名单 |
| `native/tauri/capabilities/default.json` | 窗口/命令 ACL |
| `packages/dsh-commander/src/client/window.tsx:4-16` | 窗口页复用共享卡片样式 |
| `docs/architecture/native-shell-contract.md:18`、`:45`、`:118` | 气泡 click-through/尺寸 |
| `native-shell-contract.md:167`、`:170-171` | 条件接管/超时取舍 |
| `dsh-client-ui-session/src/client/index.ts:486-506` | uiSession 每会话一条 pending |

## 附录 B：线框/截图索引

- 场景 1 多卡：`shots/B2-multi-card.png`、`shots/B2-multi-peek.png`
- 场景 2 共存：`shots/B2-coexist.png`、`shots/B2-status-success.png`
- 场景 3 多问题：`shots/B2-quiz-step.png`、`shots/B2-quiz-validation.png`
- 总览：`shots/B2-overview.png`
- 交互页：`index.html`（`?scene=multi|coexist|quiz`；假数据）
