## v0.5.55 — 修复任务卡评论区空态：`normalizeTaskDetail` 保留 `detail.comments`

- **用户实测**：任务 `task_mya7ajja77b6a9` 在任务详情时间线有第 1 轮两条评论 / 指挥官回复（任务已 running 第 2 轮），任务卡评论区却显示「还没有评论，写下第一条吧。」。
- **根因**：`GET /commander/tasks/:id` 的响应在**顶层**返回 `comments` 与 `timeline`；Host `mergeTaskTimeline` 把 comments 投影进 `timeline`，所以 TaskModal 时间线能看到。但客户端 `normalizeTaskDetail` 的白名单只拷了 `timeline` 等字段，**漏了 `comments`** → `store.getTaskDetail` 返回的 `detail.comments === undefined` → `CommentTray` 的 `detail.comments ?? []` 得 `[]` → 空态。与 round/status、缓存 key、SSE 无关；`CommentTray` 不按轮次过滤。
- **修复**：`src/client/state.ts` 的 `normalizeTaskDetail` 增加 `comments: arrayOfRecords(record.comments)`（缺省/非法 → `[]`）。生产代码仅此 1 处；CommentTray / 其它 UI 行为及 v0.5.52/v0.5.53 改动未动。
- **测试**：新增真实夹具 `tests/client/fixtures/task-mya7ajja77b6a9-comments.json`（2 条真实评论：round 1 / status review；任务 running round 2）+ 1 条 `normalizeTaskDetail` 回归单测；`board-comment-history.mjs` 的 mock `getTaskDetail` 改为走**真实 `normalizeTaskDetail`**（此前 mock 直接返回 `{ comments }`，掩盖了 bug）并新增真实回归场景 → **57/57**。全量单测 / 集成 / client **1478/1478 PASS**；typecheck、build、build:native、verify-bundle、全量 client harness 通过。
- 证据与真实任务修复后截图见 `docs/validation/task-comment-history-detail-fix-2026-12-30/REPORT.md`；安装返回 `restart-required`，需手动完全退出并重开 DSH 生效。
