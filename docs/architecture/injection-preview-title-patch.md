# 注入消息预览标题补丁（v1.0）

> 任务：`task_mxiojodt15ff63`「改 注入消息预览标题按内容区分」第 1 轮。
> 范围：只改 `dsh-commander` 插件的注入展示层；不改注入正文、投递时机、状态机或任务数据。

## 1. 问题

指挥官通过 `agent.followup()` / `agent.inject()` / `agent/pre-step` 投递的上下文消息，
在 DSH Chat 里落成 `user/message`（`source.kind` 非 `user`），并由 Chat 的 turn-trigger
卡片显示折叠标题。DSH 对卡片标题使用一个**封闭的 `source.kind` switch**：

- 已知内建 kind（`goal` / `agent-message` / `webhook` / `schedule` / `subagent-settled` 等）有各自的固定标题；
- 未知 kind 一律显示 `message.trigger.request` = 「收到执行请求」。

指挥官的 9 类注入都使用自定义 `commander-*` kind，因此全部落到默认标题，看不出类型和对象。

## 2. 契约变更（durable `user/message.source`）

在现有 source 上增加一个可选字符串字段：

```ts
source: {
  kind: 'commander-task-continue' | 'commander-task-unblocked' | ...,
  form: 'relay' | 'notice',
  // 新增：投递时生成并固化的预览标题；DSH 模型侧不读取它
  previewTitle?: string,
  ...
}
```

- 只有 Host 写；`ContextDeliveryOptions.previewTitle` 是唯一入口。
- `previewTitle` 加入 `RESERVED_SOURCE_KEYS`，业务 `metadata` 不能覆盖。
- 空串/全空白不写字段。
- 不新增表、不新增事件类型、不改任务记录。

## 3. 标题规则

文件：`packages/dsh-commander/src/host/session/preview-title.ts`
函数：`buildInjectionPreviewTitle()` / `buildTaskStatusPreviewTitle()`

| 注入 | `source.kind` | 标题 |
|---|---|---|
| 任务续派 | `commander-task-continue` | `任务续派 · <任务标题>` |
| 依赖解锁 | `commander-task-unblocked` | `依赖解锁 · <上游任务标题>`（没有单一上游时取第一条依赖，再退回本任务） |
| 上游交接 | `commander-task-handoff` | `上游交接 · <首个上游任务标题>`（多条追加 `等N条`） |
| 上游返工 | `commander-task-upstream-reopened` | `上游返工 · <下游任务标题>` |
| 依赖被取消 | `commander-task-dependency-blocked` | `依赖取消 · <下游任务标题>` |
| 上游报告受阻 | `commander-task-dependency-blocked` | `上游受阻 · <下游任务标题>` |
| 看板状态 | `commander-task-status` | `看板状态 · <任务标题> <from→to>`（多条追加 `等N项`） |
| 确认卡 | `commander-dispatch-confirm` | `确认卡 · <任务标题> · 第 N 轮` |
| 确认超时 | `commander-dispatch-timeout` | `确认超时 · <任务标题> · 第 N 轮` |
| 任务回报 | `commander-session-reply` | `任务回报 · <任务标题> · 第 N 轮` |
| 工作会话停止（对账补 review） | `commander-task-session-stopped` | `工作会话停止 · <任务标题> · 第 N 轮` |
| 人暂停（看板 pause） | `commander-task-status` | `任务暂停 · <任务标题> · 第 N 轮`（单条暂停；与其它变更合并时仍用「看板状态」） |
| 轮换简报 | `commander-handoff` | `轮换简报 · 第N任` |
| 换任转投/提醒 | `commander-rotation-*` | `换任转投/提醒 · 第N任` |
| 看板改动 | `commander-board-edit` | `看板改动 · <任务标题>` |
| 补充指令 | `commander-steer`（旧事件） | `补充指令 · <任务标题>`（2026-12-14 起 steer 改为用户消息、不再生成上下文卡标题；旧事件标题保持固化） |

对象规则：

- 优先任务标题；按 **40 个码点**统一截断，末尾一个 `…`，不切代理对。
- 取不到标题（任务已删除/旧记录缺字段）退回任务 id 末 6 位：`#15ff63`。
- 状态迁移用中文短名：`草案/待派发/待运行/运行中/受阻/待验收/已验收/已取消/已归档`。
- 标题在**投递时**生成并写进 durable source；之后任务改名不回溯改历史标题。

## 4. 渲染层（Client）

DSH 没有“按 kind 注册标题”的扩展点，因此采用与 `dsh-diff-approval` 的代码评论卡片相同的
**DOM 桥**：

1. `dsh-commander` 在 session-scoped 的 `conversation.session.header.utilities` 注册一个隐形座位
   （`InjectionTitleSeat`）。shell 给它标准 `useChat` 选择器。
2. 座位在 **`useLayoutEffect`**（浏览器）里把 Chat 快照中 `source.kind` 以 `commander-` 开头、
   `source.previewTitle` 非空的节点收成 `nodeKey → title` 映射并发布；映射在 DOM 提交后、
   浏览器绘制前就绪。
3. `attachInjectionTitleBridge()` 监听 `document.body`。发布和 MutationObserver 回调都**同步**
   执行标题替换（不再排 `requestAnimationFrame`）。对 `[data-chat-flow-kind="turn-trigger"]`
   卡片，按 `data-chat-node-key` 找到映射，把 header 里“无 svg 的 span”标题文本替换成固定标题，
   并打 `data-commander-injection-title`。
4. 只触碰自己的映射；其它插件/DSH 内建来源保持原样。聊天重渲染会重置标题，桥会在同一个
   microtask / layout 阶段补写，避免“默认文案先画一帧”。
5. 无 `document` 的环境（SSR/headless/单测）安装为空操作。

文件：

- `packages/dsh-commander/src/client/injection-titles.ts`（纯函数 + DOM 桥 + 发布/订阅）
- `packages/dsh-commander/src/client/injection-title-seat.tsx`（session-scoped 隐形座位）
- `packages/dsh-commander/src/client/index.tsx`（注册座位 + 安装桥）

## 5. 非目标 / 已知边界

- **不回填历史消息**：没有 `previewTitle` 的旧注入继续显示「收到执行请求」；默认口径是
  历史标题固定，不按当前任务名重算。
- 无 live Agent 时的 `prompt` 兜底会退化为用户消息，没有 turn-trigger 卡片，因此也没有标题；
  这是既有投递降级路径，不在本补丁内改。
- 不改 DSH Chat 源码、不注册替换 `turn-trigger` renderer（避免接管所有来源）。
- 标题为固定中文字符串（与现有注入 `summary` 一致），不随 DSH UI 语言切换。

## 6. 验收

见 `docs/validation/injection-preview-titles-2026-12-11/REPORT.md`：

- 单测：标题生成/截断/回退、source 固化与 metadata 保护、通知/状态/续派调用点。
- Client harness（真实 bundle + React 19 + jsdom）：6 种来源卡片、非指挥官来源不动、
  重渲染自动补写、卸载停止。
- 对照截图：`before-after.png`（6 种注入，改前统一 / 改后区分，含长标题截断）。


## 7. 0.3.31 调整：任务回报加轮次并精简类型名

任务 `task_mxj39ps67332e6` 第 1 轮（0.3.30 之后）：

- `session-reply` 前缀从「工作会话回报」缩短为「任务回报」。
- 轮次放在前缀之后、任务标题之前：`任务回报 · 第 N 轮 · <任务标题>`（2026-12-14 已由 §10 统一改为末尾）。
  - 轮次取投递时的 `task.round`（缺省/非法值按第 1 轮），与标题一起固化进 `source.previewTitle`；
  - 历史消息不回填，仍保留旧标题。
- 其它类型保持不变：`确认卡` / `确认超时` 已在尾部带轮次，`任务续派` / `依赖解锁` / `上游返工` / `看板状态` 不是“第几轮回报”，本轮不扩散改动。
- 任务对象仍按 40 码点截断；轮次前缀不参与截断。


## 8. 首帧补写（0.3.31 之后的闪烁修复）

用户实测 0.3.31：卡片先显示「收到执行请求」，闪一下才变成完整标题。

### 8.1 dsh-diff-approval 的真实做法

源码：`/tmp/dsh-diff-approval`（v0.37.6，GitHub `9087/dsh-diff-approval`），
对应已安装 bundle 的 `lib/client.js` 约 42417–42620 行。

| 位置 | 事实 |
|---|---|
| `src/comment-ask.ts:398-409` | 评论以 `source.kind = 'diff-comment'` 投递。 |
| `src/comment-ask.ts:443-456` | 走 `sessionController.resolveAgent()` + `agent.followup()`，和指挥官注入同一条 wake 通道。 |
| `src/client/comment-card.ts:6-10` | 注释明确：DSH 的标题是封闭的 `source.kind` switch，未知 kind 回退「execution requested」，**没有正式标题字段**；所以它在 DOM 里修正标题。 |
| `src/client/comment-card.ts:99-102` | `publishCommentCards(snapshot)` 发布 `nodeKey → comment` 映射。 |
| `src/client/comment-card.ts:132-133` | 选择器 `[data-chat-flow-kind="turn-trigger"]`。 |
| `src/client/comment-card.ts:164-175` | 按 `data-chat-node-key` 找卡片，替换标题 span。 |
| `src/client/comment-card.ts:197-226` | `MutationObserver` + `requestAnimationFrame` 补写。 |
| `src/client/comment-card-seat.tsx:42-45` | 座位用被动 `useEffect` 发布映射。 |

结论：dsh-diff-approval **不是**把标题放进正式 source 字段，也没有走宿主标题入口；它和我们
0.3.30 的实现是同一套 DOM 桥。它“看起来不闪”的主要原因是评论卡片通常在标题映射已经发布
之后才挂载（历史回看/重新打开会话），而不是它有一条我们没接上的宿主扩展点。它同样存在
“被动 effect + rAF”的理论窗口。

### 8.2 本轮修复

- 座位从被动 `useEffect` 改为浏览器 `useLayoutEffect`：DOM 提交后、绘制前发布标题映射。
- 发布订阅和 MutationObserver 回调改为同步写 DOM，删除 `requestAnimationFrame` 等待。
- 标题映射已发布、卡片晚出现（聊天重渲染/turn 更新）时，MutationObserver 的 microtask
  在绘制前完成补写；逐帧探针从「旧实现 1 帧默认文案」变为「新实现 0 帧默认文案」。
- 保留：只处理 `commander-*` 来源、40 码点截断、历史不回填、其它来源不动。

### 8.3 剩余窗口（宿主限制）

如果宿主把 `conversation.session.header.utilities` 座位的 `useChat` 快照更新排到卡片首次
绘制之后的另一个 commit，那么发布映射时卡片已经画过一帧默认文案；插件侧无法完全消除这
一帧。要彻底消除，只能让宿主在 turn-trigger 渲染时直接读取 `source` 上的标题，或允许替换
`conversation.chat.node` 的 `turn-trigger` renderer；DSH 0.2.2-rc.3 没有这两个扩展点。
dsh-diff-approval 也受同一限制。


## 9. 0.3.32 卡死修复：同步桥的过滤、去重与熔断

用户实测 0.3.32：指挥官会话里出现「任务回报」注入卡后整页卡死。根因不是 React 提交循环，
而是 `8e99189` 去 rAF 后桥变同步，却仍保留「对 `document.body` 的每批 mutation 做全页
扫描 + 给每张已映射卡无条件写标记属性」：

- 页面上任何无关文本变化（流式输出、打字机插件、计时器）都触发全页扫描；live profile 里
  `dsh-smooth-stream` / `dsh-genui` / `dsh-quick-action` 等会高频改 DOM，放大成主线程写爆。
- 桥自己 `span.textContent = title` 会产生新的 childList 记录，且不 `takeRecords()`；
  有另一个观察者/React 把标题改回时，两边在 microtask 里无限互写。
- 座位每次快照变化都 `withdraw` 再 `publish`，`publish` 又无条件 `notify`，所以流式期间
  每个 commit 都会触发一次全页扫描。

修复（`injection-titles.ts` / `injection-title-seat.tsx`）：

1. 观察器先过滤：只处理「卡片内部 characterData / childList」与「新增/删除卡片或含卡片
   子树」；其它 mutation 直接跳过。
2. `run` 写完 `observer.takeRecords()`：自己的写入不再唤醒自己。安全前提是 `run` 每次
   全页扫描，丢掉自己的记录不会漏卡。
3. 标题优先改 `firstChild.nodeValue`，保留 React 文本节点；标记属性只在缺失时写。
4. `publishInjectionTitles` 比较映射内容，不变不通知；座位只在卸载（或快照明确缺失）时 `withdraw`。
5. 同一张卡 1s 内最多重写 12 次，超出熔断 2s；发布新标题重置预算。只在持续共写者时
   触发，失败形态是保留最后一次/对方标题，而不是继续抢到卡死。

不变的口径：首帧仍同步（layout effect 发布 + 绘制前 microtask），不排 rAF；`commander-*`
过滤、40 码点截断、历史不回填、其它来源不动都保持。

验证与逐项数字见 `docs/validation/injection-title-loop-2026-12-12/REPORT.md`。


## 10. 2026-12-14 统一轮次位置：`类型 · 任务名 · 第 N 轮`

任务 `task_mxmpskcf8e9e76` 第 1 轮：注入标题的轮次位置不统一（确认卡/确认超时在末尾，
任务回报/工作会话停止/任务暂停在任务名前）。本轮只改标题拼装，不改注入正文、投递时机或其它字段。

统一模板：

- 带轮次的标题：`<类型> · <任务名> · 第 N 轮`，轮次固定放末尾；轮次统一用 `previewRoundLabel()`
  （`第 N 轮`，含空格；缺省/非法按第 1 轮）。
- 不带轮次的类型保持 `<类型> · <对象>[<后缀>]`，本轮不扩散新增轮次。

全部注入类型盘点（改前 → 改后）：

| 注入 | 改前标题 | 改后标题 |
|---|---|---|
| 任务续派 `task-continue` | `任务续派 · <任务标题>` | 不变 |
| 依赖解锁 `task-unblocked` | `依赖解锁 · <上游任务标题>` | 不变 |
| 上游交接 `task-handoff` | `上游交接 · <首个上游任务标题>[ 等N条]` | 不变 |
| 上游返工 `task-upstream-reopened` | `上游返工 · <下游任务标题>` | 不变 |
| 依赖取消 `task-dependency-blocked` | `依赖取消 · <下游任务标题>` | 不变 |
| 上游受阻 `task-upstream-blocked` | `上游受阻 · <下游任务标题>` | 不变 |
| 看板状态 `task-status` | `看板状态 · <任务标题> <from→to>[ 等N项]` | 不变 |
| 确认卡 `dispatch-confirm` | `确认卡 · <任务标题> · 第N轮` | `确认卡 · <任务标题> · 第 N 轮` |
| 确认超时 `dispatch-timeout` | `确认超时 · <任务标题> · 第N轮` | `确认超时 · <任务标题> · 第 N 轮` |
| 任务回报 `session-reply` | `任务回报 · 第 N 轮 · <任务标题>` | `任务回报 · <任务标题> · 第 N 轮` |
| 工作会话停止 `task-session-stopped` | `工作会话停止 · 第 N 轮 · <任务标题>` | `工作会话停止 · <任务标题> · 第 N 轮` |
| 人暂停 `task-paused` | `任务暂停 · 第 N 轮 · <任务标题>` | `任务暂停 · <任务标题> · 第 N 轮` |
| 轮换简报 `commander-handoff` | `轮换简报 · 第N任` | 不变（代际，不是任务轮次） |
| 换任转投/提醒 `rotation-*` | `换任转投/提醒 · 第N任` | 不变（代际，不是任务轮次） |
| 看板改动 `board-edit` | `看板改动 · <任务标题>` | 不变 |
| 补充指令 `steer` | `补充指令 · <任务标题>` | 不变 |

实现：`buildInjectionPreviewTitle(kind, subject, suffix?, round?)` 新增可选 `round`，有值时在标题
末尾追加 ` · 第 N 轮`；`buildTaskReplyPreviewTitle` / `buildSessionStoppedPreviewTitle` /
`buildTaskPausedPreviewTitle` 统一委托它。确认卡、确认超时的调用点改传 `round`，不再手拼轮次后缀。
对象仍按 40 码点截断，轮次不参与截断；历史消息不回填。


## 11. 2026-12-14 新增依赖变更注入：`依赖变更 · <任务标题> · 第 N 轮`

任务 `task_mxn11d5v8325c3` 第 2 轮（契约见 `task-dependencies-changed-contract-patch.md`）：

- 新增注入类型 `commander-task-dependencies-changed`，`INJECTION_PREVIEW_LABELS` 登记
  `'task-dependencies-changed': '依赖变更'`；
- 标题使用统一带轮次模板：单条 `依赖变更 · <任务标题> · 第 N 轮`（轮次取注入时任务
  `round`，缺省按第 1 轮；对象仍按 40 码点截断），多条 `依赖变更 · <第一条任务标题> 等N项 · 第 N 轮`；
- 只在 `[task-dependencies-changed]` 静默注入（`agent/pre-step`）时生成并固化进
  `source.previewTitle`，不改其它注入标题。
