# 任务回报标题加轮次并精简 · 验证记录

- 日期：2026-12-11
- 任务：`task_mxj39ps67332e6`「改任务回报标题加轮次并精简」第 1 轮
- 范围：`dsh-commander` 注入预览标题生成（只改 `session-reply` 一类）
- 结论：实现完成；回报标题变为 `任务回报 · 第 N 轮 · <任务标题>`；其它类型与 40 码点截断规则不变；未安装、未重启。

## 1. 默认口径（3 个待确认）

| 待确认 | 选择 | 说明 |
|---|---|---|
| 1) 轮次放前缀还是标题尾部 | **前缀** | `任务回报 · 第 N 轮 · <任务标题>`：先看到哪一轮，再看到哪条任务，扫读成本最低；也避免长标题截断后把轮次挤到看不见。 |
| 2) 其它类型是否也补轮次 | **只改「回报」** | `确认卡` / `确认超时` 已经在尾部带轮次；`任务续派` / `依赖解锁` / `上游返工` / `看板状态` 不是“第几轮回报”，强行加轮次会增加噪音和调用点改动，本轮不动。 |
| 3) 其它类型名是否顺带精简 | **不动** | 只把「工作会话回报」改成「任务回报」；其它类型名保持 0.3.30 现状，避免一次改太多、影响既有扫读习惯。 |

## 2. 改动

| 文件 | 改动 |
|---|---|
| `packages/dsh-commander/src/host/session/preview-title.ts` | `INJECTION_PREVIEW_LABELS['session-reply']`：`工作会话回报` → `任务回报`；新增 `previewRoundLabel()` 与 `buildTaskReplyPreviewTitle(subject, round)`，输出 `任务回报 · 第 N 轮 · <标题>`；任务对象仍走原有 40 码点截断。 |
| `packages/dsh-commander/src/host/index.ts` | turn/end 回报投递处改用 `buildTaskReplyPreviewTitle(..., task?.round ?? 1)`；轮次在投递时固化进 `source.previewTitle`。 |
| `packages/dsh-commander/tests/unit/preview-title.test.ts` | 更新旧 label 断言；新增回报标题用例：第 1/2/3 轮、缺省/NaN 轮次、短 id 回退、长标题 40 码点截断、轮次前缀不参与截断。 |
| `packages/dsh-commander/tests/integration/m2-board.test.ts` | turn/end 真实装配链路断言 `source.previewTitle === '任务回报 · 第 1 轮 · ctx'`。 |
| `packages/dsh-commander/tests/client/harness/injection-titles.mjs` | 快照/断言改成带轮次的回报标题，继续验证 DOM 桥能写入。 |
| `docs/architecture/injection-preview-title-patch.md` | 同步当前契约与 0.3.31 调整说明。 |
| `tools/dev/task-reply-round-shot.mjs` | 新增本轮改前/改后截图夹具。 |

未改：注入正文、`buildInjectionText()`、投递时机、任务记录 schema、状态机、其它预览标题的生成逻辑。

## 3. 改前 / 改后对照

![任务回报标题加轮次并精简](before-after.png)

- 左（改前）：`工作会话回报 · 优化登录失败重试提示`，同一任务的第 1/2 轮看起来完全一样。
- 右（改后）：`任务回报 · 第 1 轮 · 优化登录失败重试提示`、`任务回报 · 第 2 轮 · …`，多轮可区分。
- 第 3 条用长任务标题：轮次前缀不参与截断，任务对象仍按 40 码点截到 `…`。
- 第 4 条「任务续派」对照：改前改后完全一致，证明非回报类标题未变。
- 夹具：`before-after.html`；生成命令 `node tools/dev/task-reply-round-shot.mjs`（只写本目录）。

## 4. 验收逐条

| # | 验收点 | 结果 | 证据 |
|---|---|---|---|
| 1 | 回报标题带「第几轮」 | PASS | `任务回报 · 第 N 轮 · <标题>`；`buildTaskReplyPreviewTitle()` 单测第 1/2/3 轮；`m2-board.test.ts` 真实 turn/end 链路断言第 1 轮。 |
| 2 | 轮次放前缀 | PASS | 输出固定为 `类型 · 第 N 轮 · 标题`；截断只作用于标题对象。 |
| 3 | 「工作会话回报」缩短为「任务回报」 | PASS | label 表改动；单测与截图。 |
| 4 | 多轮场景可区分 | PASS | 截图第 1/2 条同任务不同轮；单测 round 1/2/3。 |
| 5 | 长标题仍按 40 码点截断、不撑破卡片 | PASS | `buildTaskReplyPreviewTitle({title:'长'.repeat(50)},2)` → 对象 40 码点（39 字 + `…`）；截图第 3 条。 |
| 6 | 旧消息标题不变 | PASS | 标题在投递时写入 durable `source.previewTitle`；旧消息没有该字段 → Client 跳过，仍显示原「收到执行请求」；不回填。 |
| 7 | 非回报类标题不变 | PASS | 只改 `session-reply` label 与其调用点；截图第 4 条「任务续派」改前后一致；`preview-title.test.ts` 其它 label 断言未变。 |
| 8 | 其它类型不补轮次 | PASS | 代码中只有 `session-reply` 调用 `buildTaskReplyPreviewTitle`；`确认卡`/`确认超时` 维持尾部 `第N轮` 现状。 |
| 9 | 不改注入正文 / 投递时机 | PASS | 只改 `previewTitle` 字符串；`buildInjectionText()`、`deliverContextMessage()` 调用参数与时机未动。 |
| 10 | 任务数据不变 | PASS | 轮次只读 `task.round`；未写任务记录、未新增字段。 |

## 5. 验证数字

| 命令 | 结果 |
|---|---|
| `pnpm --filter dsh-commander typecheck` | PASS（host + client 两个 tsc 无输出） |
| `pnpm --filter dsh-commander test` | **1087/1087 pass**，0 fail |
| `pnpm --filter dsh-commander build` | PASS（`build:host` + `build:client` + `build:window`） |
| `node .../tests/client/harness/injection-titles.mjs` | **9/9**（含 `任务回报 · 第 1 轮 · 登录重试` 的 DOM 改写断言） |
| `node .../tests/e2e/m23-e2e.mjs` | **32/32 PASS**，0 FAIL，2 INFO（既有 UNVERIFIED：审批 pending / live 看板走查，与标题改动无关） |
| `node tools/dev/task-reply-round-shot.mjs` | `before-after.png` 1240×640 |

## 6. 已知边界

- 旧回报消息没有 `previewTitle`，按既定口径不回填，仍显示「收到执行请求」。
- 轮次取投递时的 `task.round`；若任务在回报投递前已进入下一轮，标题会按投递时轮次固化。这是“标题固定”的既定语义。
- 标题为固定中文（与现有注入 `summary` 一致），不随 DSH UI 语言切换。
- Host 改动已 `build`，但**安装是快照式的，需重新打包安装 + 用户手动重启 DSH**；本次未安装、未重启。
