# 看板已读状态契约补丁（Host 单源，2026-12-14）

> 适用版本：v0.4 起（与 SQLite 迁存储无关，`boardRead` 放在现有 `config` 记录内，兼容旧数据）。
> 修订原因：用户反馈「桌面壳（app 外壳）上的未读提示状态与 DSH 内的未读状态不一致」。

## 1. 问题与边界

- 此前待验收「未读/已读」表只存在于各 WebView 的 `localStorage`（`dshc:board-read:v1`，见 `board-status-entered-sort-contract-patch.md` §2）。
- 桌面壳（Tauri/WKWebView）与 DSH 主窗口（Electron/Chromium）是不同进程、不同 WebView 存储分区，同源 `localStorage` 并不共享；同一文档内多个 `BoardPage` 实例也没有监听已读表变化。
- 因此「壳内看板」与「DSH 内看板」各自维护已读表：一边打开详情记为已读，另一边仍显示未读；重启/切换窗口后还会各按各自存储恢复。
- 归属在 dsh-commander 插件侧（两端都是同一 Client 半的 `BoardPage`），不需要改 DSH 核心或原生壳 Rust。原生壳的「完成未读脉冲」是另一个内存态提示，不在此契约范围。

## 2. 单一状态源

Host 是唯一写者，已读表持久化在既有 `config` 表记录的加法字段 `boardRead` 中：

```ts
interface BoardTaskReadRecord {
  lastSeenAt?: number       // 最后一次打开详情的 Host 毫秒时间
  reviewRound?: number      // 最近一次在 review 状态打开/锚定的轮次
  reviewEnteredAt?: number  // 本轮待验收锚点（= 进入 review 的 statusEnteredAt）
}
type BoardReadMap = Record<string, BoardTaskReadRecord> // taskId -> 记录
```

- 未读口径不变：仅 `status === 'review'` 的卡片参与；从未打开过、轮次不同、或 `lastSeenAt < reviewEnteredAt/statusEnteredAt` 即未读。
- 同一轮内 `updatedAt` 因改标题/优先级/报告置位变化不改变 `statusEnteredAt` 锚点，已读不会回翻。
- 续派 `round + 1` 后再次进入 `review` 会产生新的 `statusEnteredAt`，重新未读。
- 已读/新消息只改 `boardRead` 或由任务行派生，不改任务状态、不参与列内排序。

## 3. HTTP + SSE

- `GET /commander/state`（含 SSE 首帧 snapshot）加法字段 `boardRead: BoardReadMap`；旧 Host 省略该字段，新 Client 兼容回退。
- `POST /commander/board/tasks/:id/read`（人专用「查看」动作；可选 `requestId` 幂等）：
  - 更新 `config.boardRead[taskId]`：`lastSeenAt = now`；若任务当前为 `review`，补齐 `reviewRound` 与冻结的 `reviewEnteredAt`（同一轮已有锚点不覆盖）。
  - 返回 `{ ok: true, taskId, read, boardRead, rev }`。
  - 广播 SSE `board.read.updated`：`{ taskId, boardRead, rev }`，所有已连接窗口（主窗口、壳面板、重连/多标签页）收到同一份表。
- 断线重连/3s 轮询降级走 snapshot，同样带回 `boardRead`；Host 重启后从 `config` 记录恢复。

## 4. Client 兼容

- Client `CommanderState.boardRead`：snapshot 或 `board.read.updated` 提供时以 Host 为准；打开详情调用 `POST /commander/board/tasks/:id/read`（带乐观更新与失败回滚）。
- 旧 Host 的 snapshot 无 `boardRead` 字段时，保留原 `localStorage` 降级路径（`readStoredBoardRead` / `storeBoardRead` / `reconcileReviewAnchors`），避免旧宿主不可用。
- 新 Host 模式不再写 `localStorage`。

## 5. 验收口径

- 壳内面板与 DSH 内看板读取同一份 snapshot/SSE 的 `boardRead`，同一任务未读一致。
- 任一端打开详情后，本地立即清除未读，另一端经 SSE `board.read.updated` 实时清除。
- 新任务进入 `review` / 续派回到 `review` 时，两端同时重新显示未读。
- Host 重启、窗口重开、断线重连后两端仍一致（同一 `config.boardRead`）。
- 测试：Host 集成覆盖读写/广播/重启恢复/多窗口一致；Client 单测覆盖 snapshot/事件/旧 Host 降级；harness 回归现有看板未读行为。
