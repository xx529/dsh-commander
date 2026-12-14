# 注入标题轮次位置统一 · 验证记录

- 日期：2026-12-14（Asia/Shanghai）
- 任务：`task_mxmpskcf8e9e76` 第 1 轮
- 范围：只改 `dsh-commander` 的注入预览标题拼装；不改注入正文、投递时机、状态机或任务字段。
- 结论：标题模板统一为 `类型 · 任务名 · 第 N 轮`（轮次固定末尾）；typecheck 与全量单测/集成测试通过。

## 标题模板与盘点

统一模板：

- 带轮次：`<类型> · <任务名> · 第 N 轮`（轮次统一由 `previewRoundLabel()` 输出，含空格；缺省/非法按第 1 轮）
- 不带轮次：`<类型> · <对象>[<后缀>]`（依赖提醒、看板状态、看板改动、补充指令、轮换/换任等本轮不新增轮次）

| 注入类型 | 改前 | 改后 |
|---|---|---|
| 确认卡 `dispatch-confirm` | `确认卡 · <标题> · 第N轮` | `确认卡 · <标题> · 第 N 轮` |
| 确认超时 `dispatch-timeout` | `确认超时 · <标题> · 第N轮` | `确认超时 · <标题> · 第 N 轮` |
| 任务回报 `session-reply` | `任务回报 · 第 N 轮 · <标题>` | `任务回报 · <标题> · 第 N 轮` |
| 工作会话停止 `task-session-stopped` | `工作会话停止 · 第 N 轮 · <标题>` | `工作会话停止 · <标题> · 第 N 轮` |
| 任务暂停 `task-paused` | `任务暂停 · 第 N 轮 · <标题>` | `任务暂停 · <标题> · 第 N 轮` |
| 任务续派 / 依赖解锁 / 上游交接 / 上游返工 / 依赖取消 / 上游受阻 / 看板状态 / 看板改动 / 补充指令 / 轮换简报 / 换任转投 / 换任提醒 | 无轮次或代际（`第N任`） | 不变 |

完整逐类型清单见 `docs/architecture/injection-preview-title-patch.md` §10。

## 改动文件

- `packages/dsh-commander/src/host/session/preview-title.ts`：`buildInjectionPreviewTitle` 新增可选 `round` 参数并统一在末尾追加 ` · 第 N 轮`；三个任务类标题 helper 委托同一拼装器。
- `packages/dsh-commander/src/host/api/routes/handlers.ts`：确认卡改传轮次参数，不再手拼 ` · 第N轮` 后缀。
- `packages/dsh-commander/src/host/dispatch/timeout.ts`：确认超时改传轮次参数。
- `packages/dsh-commander/src/host/tasks/status-notices.ts`、`session-stopped-notice.ts`：标题注释同步。
- 测试：`tests/unit/preview-title.test.ts`（全类型模板覆盖 + 5 种带轮次标题断言）、`tests/unit/dispatch-timeout.test.ts`、`tests/unit/session-stopped-notice.test.ts`、`tests/unit/status-notices.test.ts`、`tests/integration/preview-title-injection.test.ts`（新增确认卡真实路由断言）、`tests/integration/m2-board.test.ts`、`tests/client/injection-titles.test.ts`、`tests/client/harness/injection-titles.mjs`、`tests/e2e/session-stopped-e2e.mjs`。
- 文档：`docs/architecture/injection-preview-title-patch.md`、`session-stopped-injection-contract-patch.md`、`task-status-notice-contract-patch.md`。

## 验证结果

| 命令 | 结果 |
|---|---|
| `pnpm --filter dsh-commander typecheck` | 通过 |
| `pnpm --filter dsh-commander test` | **1112/1112 通过**（首跑 `session-content.test.ts` 时间预算用例偶发失败，单独复跑与全量复跑均通过，与本次纯标题改动无关） |
| `node --check packages/dsh-commander/tests/e2e/session-stopped-e2e.mjs` | 通过 |

未安装、未重启、未 push。
