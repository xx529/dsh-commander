# 看板工作区显示名兜底修复 · 验证记录

- 日期：2026-12-14（Asia/Shanghai）
- 任务：`task_mxmpuqrga81ac5` 第 6 轮（本批第 6 项）
- 范围：只改 `dsh-commander` 工作区展示名解析/兜底与测试；不改任务 `workspaceId` 数据、不改任务状态机与派发门控。
- 结论：看板/抽屉/筛选/回收站/派发任务条等显示层不再直接裸露 `workspaceId`；缓存有 id 但无 name 时 Host 回源 `workspaceRegistry.get(workspaceId)` 一次并写回；旧 id 无法匹配时优先用 timeline 中历史派发名称，否则展示「未知工作区 / Unknown workspace」占位。

## 根因

- 任务记录只存 `workspaceId`，不存 `workspaceName`；`TaskView`（Host/Client）也没有 `workspaceName` 字段。
- 看板卡片 `BoardPage.workspaceNameOf()`、抽屉 `TaskModal.workspaceNameOf()` 只查 `state.workspaces` 快照：`row?.name ?? row?.id ?? workspaceId`；当 `workspaceId` 不在当前 `workspaces` 列表（旧工作区 id 已删除，或快照行只有 id 没有 name）时，直接把裸 id 渲染出来。
- Host `buildWorkspaceViews()` 使用 `registry.list()` 和已存配置；registry 项缺 name 时回退 `item.id`，且对缓存里已有 id 但 name 为空/缺失的情况没有按 id 调 `workspaceRegistry.get()` 回源。
- 任务列表工具 `buildTaskRow()`、工作区筛选选项、会话行、回收站、派发任务条等多处各自用 `?? workspaceId`/`?? row.id` 兜底，导致同一问题散落多处。

## 修复方案

1. **Host 统一解析（`src/host/workspace-names.ts`）**
   - `readableWorkspaceName()`：拒绝空串与等于裸 `workspaceId` 的占位名。
   - `resolveWorkspaceNames({ctx, stores, ids})`：优先取 registry.list / 已存配置 / 内存 memo 的可读 name；缺 name 时按 workspaceId 调 `workspaceRegistry.get()` **每个 id 只回源一次**（memo 记录已探测，失败/成功都不重复风暴）；命中的名称写回内存 memo，并在已存 `WorkspaceRecord` 存在且 name 缺失时 `stores.workspaces.patch()` 写回 `record.name`（不修改任务数据）。
   - `historicalWorkspaceNameOf()`：从任务 timeline 的 `派发到「…」` 文本恢复创建/派发时的可读工作区名，供旧 id 已删除的历史卡展示。
   - `workspaceNameOfTask()` / `workspaceNameOfTaskSync()`：解析名 → 历史名 → undefined（交给展示层占位）。
2. **Host 下发字段**
   - `TaskView`（Host/Client）新增可选 `workspaceName`；`buildTaskView()` 写入解析结果；快照 `buildSnapshot()` 解析所有任务 workspaceId（含 `workspaceIds` 历史），把 registry.get 发现的 workspace 补进快照 `workspaces`，缓存缺失名称写回。
   - `handleTaskGet` 详情：任务与 `sessions[].workspaceName` 使用解析/历史兜底；`taskSummary`（人操作响应）与 SSE 整行 `task.updated` 带同步解析的 `workspaceName`。
   - `handleArchiveList` 回收站行带 `workspaceName`；`collectWorkspaceDirectory()` 解析目录缺名项；`buildTaskRow()`（`commander_task_list`）使用解析名→历史名→「未知工作区」，不再回落到裸 id。
3. **Client 展示兜底（`src/client/board.ts` 等）**
   - 新增 `readableWorkspaceName()` / `workspaceDisplayName()`：workspaces 可读 name → 任务/会话自带 `workspaceName`（hint）→ 本地化占位 `board.card.unknownWorkspace`（中文「未知工作区」/ 英文 "Unknown workspace"）；空 workspaceId 保留原 `—`/未分配语义。
   - 看板卡片、抽屉（头部/工作区实体/会话行/时间线派发目标）、工作区筛选选项与摘要、回收站、派发确认卡/任务条、Overlay 绑定工作区全部改用同一 helper，不再裸露 id。
   - `applySnapshot` / `task.updated` 整行覆盖 / `upsertTask()` 在同一 workspaceId 下保留已知 `workspaceName`，避免 SSE 轻量行把名字擦掉；工作区变更时清掉旧名。
   - 新增中英 i18n key `board.card.unknownWorkspace`。

## 历史卡处理（如 `425e43bd-7080-…` 旧 id）

- 不擅自修改已有任务数据：旧 workspaceId 与当前启用 id 只差字符，无法可靠推断映射，不做自动改 id 迁移。
- 能恢复可读信息的场景：若任务 timeline 曾有派发记录（如「派发到「dsh-commander」」），Host 用 `historicalWorkspaceNameOf()` 保留显示历史工作区名；若旧 workspace 在配置/registry 中仍可被 `get(id)` 解析，则显示解析名。
- 都解析不到时显示「未知工作区 / Unknown workspace」，不显示裸 id（任务数据里的 workspaceId 保持原值）。
- 修正途径：该卡下一次派发/续派/返工确认到当前有效工作区时，`commander_task_dispatch` 会把 `task.workspaceId` 更新为确认目标（`dispatch/service.ts` 写 `workspaceId: input.target.workspaceId`）；终态历史卡只读展示兜底，不自动改写。

## 改动文件

- `packages/dsh-commander/src/host/workspace-names.ts`（新增）
- `packages/dsh-commander/src/host/api/state.ts`
- `packages/dsh-commander/src/host/api/routes/handlers.ts`
- `packages/dsh-commander/src/host/query/tasks.ts`
- `packages/dsh-commander/src/host/dispatch/candidates.ts`
- `packages/dsh-commander/src/host/index.ts`（仅 SSE broadcast workspaceName，选择性提交）
- `packages/dsh-commander/src/client/types.ts`
- `packages/dsh-commander/src/client/board.ts`
- `packages/dsh-commander/src/client/BoardPage.tsx`
- `packages/dsh-commander/src/client/TaskModal.tsx`
- `packages/dsh-commander/src/client/ArchivePane.tsx`
- `packages/dsh-commander/src/client/DispatchCard.tsx`
- `packages/dsh-commander/src/client/Overlay.tsx`
- `packages/dsh-commander/src/client/dispatch.ts`
- `packages/dsh-commander/src/client/state.ts`
- `packages/dsh-commander/src/client/locales.ts`
- 测试：
  - `packages/dsh-commander/tests/unit/workspace-names.test.ts`（新增：回源一次+写回、缓存命中不回源、历史 timeline 名称、未知不暴露 id）
  - `packages/dsh-commander/tests/integration/workspace-name-fallback.test.ts`（新增：快照/详情 workspaceName、registry.get 回源写回、旧 id 历史名、未知卡不返回裸 id）
  - `packages/dsh-commander/tests/client/board.test.ts`（工作区选项占位、`workspaceDisplayName` 各分支）
  - `packages/dsh-commander/tests/client/state.test.ts`（SSE 整行覆盖保留 workspaceName）

## 验证结果

| 命令 | 结果 |
|---|---|
| `pnpm --filter dsh-commander typecheck` | 通过（Host + Client） |
| `pnpm --filter dsh-commander test` | **1126/1126 通过**（新增工作区名称单测/集成/客户端断言） |
| 客户端 harness 回归（`board-card` / `board-keyword-hide` / `board-filter-edges`） | 14/14、58/58、15/15 通过 |

未安装、未重启、未 push。
