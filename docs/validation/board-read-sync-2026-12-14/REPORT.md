# 桌面壳与 DSH 内看板未读状态一致性 · 验证记录

- 日期：2026-12-14（Asia/Shanghai）
- 任务：`task_mxn266vo65cfbd`
- 归属：dsh-commander 插件侧（Desktop 壳面板与 DSH 主窗口都渲染同一 Client `BoardPage`）；未改 DSH 核心、未改原生壳 Rust。
- 结论：桌面壳内看板与 DSH 主窗口看板改为同一状态源（Host `config.boardRead`）+ 同一 SSE 快照/广播口径；打开详情即已读并在两端实时清零；重启/重连/轮询后一致。

## 根因

1. **数据源各自维护**：待验收未读/已读表此前只存 Client `localStorage`（`dshc:board-read:v1`），Host 快照/SSE 不下发已读状态。
2. **跨 WebView 存储隔离**：桌面壳（Tauri/WKWebView）与 DSH 主窗口（Electron/Chromium）是不同进程与 WebView 存储分区，同源 `localStorage` 并不共享；两边各自记录/恢复已读表 → 壳上显示未读、DSH 内已读（或反之）。
3. **同文档也不完全一致**：同一文档内多个 `BoardPage` 实例没有监听已读表变化；只有密度偏好做了自定义事件同步。
4. **口径本身一致**：两端都是按任务（review 列）计算未读，不存在按会话计数的问题；差异来自状态源分裂，不是计数公式不同。
5. **边界**：多窗口/聚焦失焦受限于各自 localStorage；重启后各窗口按各自存储恢复；断线重连快照也不含已读状态。

## 修复

- **Host 单源**：`ConfigRecord.boardRead?: BoardReadMap`（taskId → `{lastSeenAt, reviewRound, reviewEnteredAt}`），随既有 `config` 持久化（兼容旧配置；兼容 SQLite 迁存储，未新增表）。
- **新接口**：`POST /commander/board/tasks/:id/read`（可选 `requestId` 幂等），写入 `lastSeenAt`，review 任务补齐/冻结 `reviewRound` 与 `reviewEnteredAt`（取 Host `statusEnteredAt`，同轮 `updatedAt` 变化不刷新锚点）；广播 SSE `board.read.updated`（携带完整 `boardRead`）。
- **快照/轮询/重连**：`GET /commander/state`（含 SSE 首帧 snapshot）返回 `boardRead`，Host 重启后从 config 恢复。
- **Client**：`CommanderState.boardRead` + `board.read.updated` 事件；`BoardPage` 在 Host 下发 `boardRead` 时以 Host 为准，打开详情调用 `store.markBoardTaskRead`（乐观更新、失败回滚、按 rev 防旧响应覆盖）；旧 Host 未下发该字段时保留 localStorage 降级路径，新 Host 模式不再写 localStorage。
- **语义保持**：仅 `review` 卡参与未读；同一轮内改标题/优先级/报告置位不把已读翻回未读；续派 `round+1` 再入 `review` 重新未读；未读不参与列内排序。

## 改动文件

- 契约：`docs/architecture/board-read-state-contract-patch.md`（新增）、`docs/architecture/board-status-entered-sort-contract-patch.md`（注记）
- Host：`src/host/schema.ts`（`boardRead` 字段与校验）、`src/host/api/state.ts`（快照字段）、`src/host/api/routes/handlers.ts`（`handleBoardTaskRead`）、`src/host/api/server.ts`（路由）
- Client：`src/client/types.ts`、`src/client/board.ts`、`src/client/state.ts`、`src/client/store.ts`、`src/client/BoardPage.tsx`
- 测试：`tests/integration/board-read-sync.test.ts`（新增）、`tests/client/board.test.ts`、`tests/client/state.test.ts`、`tests/client/locales.test.ts`（事件名非 i18n 白名单）

## 验证结果

| 命令 | 结果 |
|---|---|
| `pnpm --filter dsh-commander typecheck` | 通过（Host + Client） |
| `pnpm --filter dsh-commander test` | **1144/1144 通过** |
| `pnpm --filter dsh-commander build` | 通过（host / client / window） |
| 客户端 harness 全量 | 2 个既有失败已在 HEAD 基线复现且与本次无关：`interact.mjs` 269/270（会话行工作区名，夹具缺 workspaceId）、`counts.mjs`（jsdom 未实现 `backdropFilter`）；其余脚本全 PASS |

新增测试覆盖：壳窗口与主窗口同一 snapshot/SSE 的未读一致；任一端已读后两端 SSE 实时清零；轮询/重连/重启后一致；同轮改标题/改优先级不翻回未读；新轮重新未读；未知任务 404；同 requestId 幂等；旧 Host 无 `boardRead` 时 localStorage 降级不变。

未安装、未重启、未 push。
