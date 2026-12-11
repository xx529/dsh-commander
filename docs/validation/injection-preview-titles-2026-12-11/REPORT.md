# 注入消息预览标题按内容区分 · 验证记录

- 日期：2026-12-11
- 任务：`task_mxiojodt15ff63`「改 注入消息预览标题按内容区分」第 1 轮
- 范围：`dsh-commander` 插件的注入展示层（Host 固化标题 + Client DOM 桥）
- 结论：实现完成，单测 / 类型检查 / Client 构建 / 新增 harness 全绿；未安装到 live、未重启 DSH。

## 1. 默认口径（任务里的 3 个待确认）

| 待确认 | 选择 | 说明 |
|---|---|---|
| 1) 标题带完整任务标题还是只带类型 + 短 id | **带任务标题 + 统一截断** | 对象优先任务标题；超过 40 个码点截断并加 `…`；取不到标题退回 id 末 6 位 `#xxxxxx`。 |
| 2) 是否一次覆盖全部类型 | **全部类型** | 覆盖任务要求列出的 9 类，并顺带覆盖 `commander-board-edit` / `commander-steer` / `commander-dispatch-timeout` / 换任转投与提醒（共 5 个低频类型）；低频类型仍保留任务标题，不降级成纯 id。 |
| 3) 历史消息标题是否固定 | **固定** | 标题在投递时生成并写进 durable `source.previewTitle`；之后任务改名不回溯改历史标题，也不对旧消息回填。 |

## 2. 改动

### 2.1 Host：投递时生成并固化标题

| 文件 | 改动 |
|---|---|
| `packages/dsh-commander/src/host/session/preview-title.ts` | **新增**。标题类型表、40 码点截断、短 id 回退、状态中文短名、`buildInjectionPreviewTitle()` / `buildTaskStatusPreviewTitle()`。 |
| `packages/dsh-commander/src/host/session/deliver.ts` | `ContextDeliveryOptions.previewTitle`；`contextSource` 写入 `source.previewTitle`；加入 `RESERVED_SOURCE_KEYS`，metadata 不能覆盖。 |
| `tasks/actions.ts` | 继续派发：`任务续派 · <任务标题>`；accept 状态变更带上任务标题。 |
| `tasks/notifications.ts` | 依赖解锁 / 上游交接 / 上游返工 / 依赖取消 / 上游受阻 五类；队列增加 `sourceTaskId`，依赖解锁优先用上游标题。 |
| `tasks/status-notices.ts` | `TaskStatusChange.title`；合并后的 `看板状态 · <标题> <from→to> [等N项]`。 |
| `board/service.ts` | 看板改动：`看板改动 · <任务标题>`；cancel/archive 状态变更带上任务标题。 |
| `tasks/steering.ts` | 补充指令：`补充指令 · <任务标题>`。 |
| `dispatch/timeout.ts` | 确认超时：`确认超时 · <任务标题> · 第N轮`。 |
| `api/routes/handlers.ts` | 确认卡：`确认卡 · <任务标题> · 第N轮`。 |
| `host/index.ts` | 工作会话回报：`工作会话回报 · <任务标题>`。 |
| `rotation/service.ts` | 轮换简报：`轮换简报 · 第N任`。 |
| `rotation/redirect.ts` | 换任转投/提醒：`换任转投/提醒 · 第N任`。 |

### 2.2 Client：把固定标题写到 turn-trigger 卡片

DSH 的 turn-trigger 标题来自封闭的 `source.kind` switch，没有可注册的标题扩展点。这里采用与
`dsh-diff-approval` 的代码评论卡片相同的 DOM 桥模式（见 `docs/architecture/injection-preview-title-patch.md`）。

| 文件 | 改动 |
|---|---|
| `packages/dsh-commander/src/client/injection-titles.ts` | **新增**。从 `useChat` 快照收集 `source.kind` 以 `commander-` 开头且 `previewTitle` 非空的节点；按 `data-chat-node-key` 改写 `[data-chat-flow-kind="turn-trigger"]` 卡片标题；MutationObserver + rAF 在重渲染后补写。 |
| `packages/dsh-commander/src/client/injection-title-seat.tsx` | **新增**。session-scoped 隐形座位，读取 shell 注入的 `useChat` 并发布/撤回标题映射。 |
| `packages/dsh-commander/src/client/index.tsx` | 注册 `conversation.session.header.utilities` 座位，安装 DOM 桥；启动日志增加 `injectionTitles` / `injectionTitleBridge`。 |

## 3. 标题规则

| 注入 | 标题示例 |
|---|---|
| 任务续派 | `任务续派 · 优化登录失败重试提示` |
| 依赖解锁 | `依赖解锁 · 数据导出接口联调`（上游标题；无单一上游时取第一条依赖） |
| 上游交接 | `上游交接 · <首个上游任务标题>`（多条追加 `等N条`） |
| 上游返工 | `上游返工 · 广告投放报表`（下游任务标题） |
| 依赖被取消 | `依赖取消 · <下游任务标题>` |
| 上游报告受阻 | `上游受阻 · <下游任务标题>` |
| 看板状态 | `看板状态 · 权限配置 待验收→已验收`（多条追加 `等N项`） |
| 确认卡 | `确认卡 · 权限配置 · 第2轮` |
| 确认超时 | `确认超时 · 权限配置 · 第2轮` |
| 工作会话回报 | `工作会话回报 · 优化登录失败重试提示` |
| 轮换简报 | `轮换简报 · 第36任` |
| 看板改动 / 补充指令 | `看板改动 · <任务标题>` / `补充指令 · <任务标题>` |

## 4. 改前 / 改后对照

![注入消息预览标题改前改后对照](before-after.png)

- 左：改前，6 条注入全部显示「收到执行请求」。
- 右：改后，按注入类型 + 对象区分；第 4 条故意使用长任务标题，展示 40 码点截断后仍不横向撑破卡片。
- 夹具：`before-after.html`（DSH turn-trigger 的真实 DOM 结构与 CSS；标题直接由 Host 的 `buildInjectionPreviewTitle()` / `buildTaskStatusPreviewTitle()` 生成）。
- 生成命令：`node tools/dev/injection-titles-shot.mjs`（只写本目录）。

## 5. 验收逐条

| # | 验收点 | 结果 | 证据 |
|---|---|---|---|
| 1 | 各类注入显示可区分的预览标题 | PASS | 对照图覆盖 6 类；代码覆盖任务要求的 9 类 + 5 个低频类型；`preview-title.test.ts` 标题表断言。 |
| 2 | 标题带任务标题，过长按统一规则截断 | PASS | `truncatePreviewTitle()` 40 码点 + `…`；长标题测试（含 emoji 代理对）；对照图第 4 条。 |
| 3 | 取不到任务标题时退回短 id | PASS | `previewSubject()` / `shortTaskId()`：`task_abcdef123456` → `#123456`；单测与状态标题用例。 |
| 4 | 标题在投递时固定，改名不回溯 | PASS | `source.previewTitle` 在 Host 投递时写入；Client 不再查任务标题；`preview-title.test.ts` 固化/不可覆盖断言；`m3-actions.test.ts` 断言 `[task-continue]` source 带固定标题。 |
| 5 | 既有消息不受影响 | PASS | `previewTitle` 是 `source` 上的加法字段；旧消息没有该字段 → Client 跳过，仍显示原「收到执行请求」；未改 `kind/form/summary`。 |
| 6 | 非指挥官来源不受影响 | PASS | Client 只处理 `source.kind` 以 `commander-` 开头且 `previewTitle` 非空的节点；harness `non-commander card untouched`。 |
| 7 | 长标题不撑破布局 | PASS | 40 码点截断；DSH 卡片标题本身 `overflow-wrap:anywhere`，对照图长标题换行且卡片宽度不变。 |
| 8 | 不改注入正文 / 投递时机 / 任务数据 | PASS | 只新增 `ContextDeliveryOptions.previewTitle` 与 `source.previewTitle`；未改 `build*Text()`、`agent.followup`/`agent.inject`/pre-step 时机、任务记录 schema。 |
| 9 | 重渲染后标题不丢 | PASS | MutationObserver + rAF 补写；harness `bridge restores title after a chat re-render`。 |
| 10 | 座位卸载后不误写别的会话 | PASS | 座位 `useEffect` cleanup 撤回映射；harness `unmounted seat stops publishing`。 |

## 6. 验证数字

| 命令 | 结果 |
|---|---|
| `pnpm --filter dsh-commander typecheck` | PASS（host + client 两个 tsc 无输出） |
| `pnpm --filter dsh-commander test` | **1068/1068 pass**，0 fail（本任务新增 10 个测试 + 通知/状态/续派调用点断言） |
| `pnpm --filter dsh-commander build` | PASS（`build:host` + `build:client` + `build:window`） |
| `node .../tests/client/harness/smoke.mjs` | **58/58**（含新座位注册断言） |
| `node .../tests/client/harness/injection-titles.mjs` | **9/9**（真实 `lib/client.js` + React 19 + jsdom） |
| `node .../tests/client/harness/run-harness.mjs` | **PASS，28 个脚本**；25 个带计数脚本合计 **830/830 checks**（含新增 `injection-titles.mjs` 9/9） |
| `node tools/dev/injection-titles-shot.mjs` | `before-after.png` 1240×760 |
| `node .../tests/e2e/m23-e2e.mjs` | **32/32 PASS**，0 FAIL，2 INFO（审批 pending / live 看板走查为既有 UNVERIFIED，与标题改动无关） |

说明：本任务只新增 `previewTitle` 加法字段与一个 Client 座位；现有 27 个 harness 脚本的断言未改（除 smoke 的槽位清单与新增脚本）。全量 harness 作为回归证据单独复跑。

## 7. 已知边界

- **旧消息不回填**：默认历史标题固定；已有注入没有 `previewTitle`，继续显示「收到执行请求」。
- **无 live Agent 的 prompt 兜底**没有 turn-trigger 卡片，因此不会显示标题；这是既有投递降级路径，本任务未改。
- 标题是固定中文字符串（与现有注入 `summary` 一致），不随 DSH UI 语言切换。
- Host/Client 都改了，且新增 `lib/` 文件：**安装是快照式的，必须重新打包安装 + 重启 DSH 才生效**；本次未安装、未重启。

## 8. 部署提示

- 仓库已 `build`，`lib/` 是本地构建产物（gitignored）。
- 需要按发布流程重打 Release tarball、安装到 Desktop profile、由用户手动重启 DSH；不要自动重启。
