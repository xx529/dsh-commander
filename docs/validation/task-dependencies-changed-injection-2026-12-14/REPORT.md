# 任务依赖变更静默 context 注入 · 第 2 轮验证记录

- 日期：2026-12-14（Asia/Shanghai）
- 任务：`task_mxn11d5v8325c3`
- 范围：只在 `dsh-commander` 仓库内改动；不改任务状态机、派发守卫、自动派发语义、依赖数据写入逻辑；不安装、不重启 live、不 push。
- 结论：**已实现并验证**。人工新增/删除/替换依赖成功后，以与 `[task-status]` 相同的静默通道在指挥官下一次对话的 `agent/pre-step` 注入一条 `[task-dependencies-changed]`；`[task-unblocked]` / `[task-handoff]` 保持原有触发与行为。

## 实现

- 新注入类型 `commander-task-dependencies-changed`（正文 marker `[task-dependencies-changed]`，`form='notice'`，`summary='看板任务依赖变更'`）。
- 触发点：`POST /commander/tasks/:id/dependencies` 的 `handleTaskDependenciesSet` 非 `duplicate` 写入成功后，在 `onTaskChanged` 之后、`afterDependenciesBackfilled` 之前上报 `onDependenciesChanged`。
- 静默机制：`packages/dsh-commander/src/host/tasks/dependency-notices.ts` 维护内存 pending/reported；监听 `agent/pre-step`，仅在当前指挥官会话的下一个 turn 第一个 step（`step===1`、`enter`、非空消息）把 pending 合并成一条 context 消息，插在 claimed 批次之后；不 followup、不唤醒、不调用 `deliverContextMessage`。
- 字段：`taskId`、任务标题/状态、`by=user`、`at`（ISO）、`before`/`after`（整组依赖）、`added`/`removed`、`reason`（若有）、`ready`、`gatingWaitingFor`；标题/状态/轮次与 `ready`/`gatingWaitingFor` 在注入时按任务现状生成。
- 去重/合并：相同数组路由返回 `duplicate=true` 不上报；`key = taskId + before + after + at` 去重；一次替换（去一条加一条）为一条；同任务下一轮前多次编辑合并为「最早 before → 最新 after」，净变化为零不注入；跨任务按 `at` 升序合并；消息 `source.requestId` 为稳定摘要 `task-dependencies-changed-<16hex>`。
- 现状校正：任务不存在 / 当前依赖与 entry 的 `after` 不一致（被其它入口改走或已回到 `before`）时丢弃 pending。
- 共存/优先级：`[task-unblocked]`（`draft/proposed` ready 等原条件）与 `[task-handoff]` 原逻辑不变；同一轮可同时有 followup 触发与静默依赖事实；与 `[task-status]` 各自独立 pending，同轮并存互不替代。
- 预览标题：登记 `'task-dependencies-changed': '依赖变更'`；`依赖变更 · <任务标题> · 第 N 轮`（多条 `<第一标题> 等N项 · 第 N 轮`）。
- system prompt 4h 增加 `[task-dependencies-changed]` 背景同步说明。
- 契约：`docs/architecture/task-dependencies-changed-contract-patch.md`（新增）；`task-state-machine-final.md`、`dependency-backfill-contract-patch.md`、`injection-preview-title-patch.md` 加注。

## 改动文件

- Host 源码：`packages/dsh-commander/src/host/tasks/dependency-notices.ts`（新增）、`src/host/api/routes/handlers.ts`、`src/host/api/server.ts`、`src/host/index.ts`、`src/host/session/preview-title.ts`、`src/host/session/prompt.ts`
- 测试：`packages/dsh-commander/tests/unit/dependency-notices.test.ts`（新增）、`tests/integration/task-dependencies-changed.test.ts`（新增）、`tests/unit/preview-title.test.ts`
- 文档：`docs/architecture/task-dependencies-changed-contract-patch.md`（新增）、`docs/architecture/task-state-machine-final.md`、`docs/architecture/dependency-backfill-contract-patch.md`、`docs/architecture/injection-preview-title-patch.md`、`docs/validation/task-dependencies-changed-injection-2026-12-14/REPORT.md`（本文件）

## 测试结果

| 命令 | 结果 |
|---|---|
| `pnpm --filter dsh-commander typecheck` | 通过（Host + Client） |
| `pnpm --filter dsh-commander test` | **1158/1158 通过** |
| `pnpm --filter dsh-commander build` | 通过（host / client / window） |
| `node packages/dsh-commander/tests/e2e/m23-e2e.mjs` | **32/32 PASS，0 FAIL，2 INFO**（既有 UNVERIFIED 项） |

新增测试覆盖：

- 新增依赖（被门挡住）/ 删除依赖（含删掉最后一条）/ 替换（去一条加一条）→ 静默注入、字段完整、下一轮可见、后续轮不重复；
- 重复提交同一数组不注入；下一轮前多次编辑合并为一条净变化；改去又改回不注入；
- 依赖解锁仍按原逻辑触发 `[task-unblocked]` followup，并与 `[task-dependencies-changed]` 同轮并存；
- 与 `[task-status]` 同轮并存、互不替代；
- 非指挥官 / step 2 / reject / 空回合保留 pending；任务不存在或被其它路径改离 `after` 丢弃；多任务合并标题。

未安装、未重启 live DSH、未 push；未把工作区内其它并行改动/无关文件纳入提交。
