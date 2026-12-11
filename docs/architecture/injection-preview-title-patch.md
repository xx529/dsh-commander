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
| 确认卡 | `commander-dispatch-confirm` | `确认卡 · <任务标题> · 第N轮` |
| 确认超时 | `commander-dispatch-timeout` | `确认超时 · <任务标题> · 第N轮` |
| 任务回报 | `commander-session-reply` | `任务回报 · 第 N 轮 · <任务标题>` |
| 工作会话停止（对账补 review） | `commander-task-session-stopped` | `工作会话停止 · 第 N 轮 · <任务标题>` |
| 人暂停（看板 pause） | `commander-task-status` | `任务暂停 · 第 N 轮 · <任务标题>`（单条暂停；与其它变更合并时仍用「看板状态」） |
| 轮换简报 | `commander-handoff` | `轮换简报 · 第N任` |
| 换任转投/提醒 | `commander-rotation-*` | `换任转投/提醒 · 第N任` |
| 看板改动 | `commander-board-edit` | `看板改动 · <任务标题>` |
| 补充指令 | `commander-steer` | `补充指令 · <任务标题>` |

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
2. 座位把 Chat 快照里 `source.kind` 以 `commander-` 开头、`source.previewTitle` 非空的节点
   收成 `nodeKey → title` 映射并发布。
3. `attachInjectionTitleBridge()` 监听 `document.body`（MutationObserver + rAF）。
   对 `[data-chat-flow-kind="turn-trigger"]` 卡片，按 `data-chat-node-key` 找到映射，
   把 header 里“无 svg 的 span”标题文本替换成固定标题；并打 `data-commander-injection-title`。
4. 只触碰自己的映射；其它插件/DSH 内建来源保持原样。聊天重渲染会重置标题，桥会自动补写。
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
- 轮次放在前缀之后、任务标题之前：`任务回报 · 第 N 轮 · <任务标题>`。
  - 轮次取投递时的 `task.round`（缺省/非法值按第 1 轮），与标题一起固化进 `source.previewTitle`；
  - 历史消息不回填，仍保留旧标题。
- 其它类型保持不变：`确认卡` / `确认超时` 已在尾部带轮次，`任务续派` / `依赖解锁` / `上游返工` / `看板状态` 不是“第几轮回报”，本轮不扩散改动。
- 任务对象仍按 40 码点截断；轮次前缀不参与截断。
