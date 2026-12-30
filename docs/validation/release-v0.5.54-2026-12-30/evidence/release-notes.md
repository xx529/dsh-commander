## v0.5.54 — 任务卡评论区历史评论展示（含用户两处调整）

- **按已确认设计实现**：点详细卡评论图标 → 卡片底部展开评论区：头部「评论」+ 总数 pill +「收起」；已有评论列表在上、composer 固定在下。按 `parentId` 一级分组（竖线 + 缩进）；作者「你 / 指挥官」、第 N 轮、`评论时 · 状态`（仅与当前不同时）、`未通知指挥官`（notifiedAt 缺省）、时间；`max-height: min(272px, 42vh)` 内部滚动；默认最近 8 个讨论串，`更早的 N 条` 每次再 8 串；>5 行长评折叠 / 展开；再点评论图标收起（保留草稿）。
- **取数**：看板快照 / SSE `task.updated` 的 task 行不含 comments → 打开评论区时 `getTaskDetail` 拉 `detail.comments`；`task.updatedAt` 变化 150ms 防抖重拉；发送成功后 detail 校准。`ArchivePane` 归档 / 取消卡复用同一 `CommentTray` 并走 detail。
- **发送**：pending 行 → 成功后保持展开、追加、滚到可见 / 高亮、清空并聚焦 textarea、toast；失败保留草稿；`notified=false` 仍保存并显示「未通知指挥官」。
- **新回复**：不在底部时只浮 `↓ N 条新回复` pill（不抢滚动）；点击跳到新回复并聚焦（旧讨论串被窗口藏起时先撑开窗口）；在底部且属于最后一串 → 自动滚到可见并高亮。
- **用户调整 A**：移除任务卡评论区的「评论只通知指挥官，不改状态、不自动派发」与「独立保存，不随时间线折叠」两行小字（`board.comment.persisted` 键删除；`board.comment.hint` 仍留给 TaskModal 评论栏）。
- **用户调整 B**：评论日期 —— 当天只显示 `HH:mm`；非当天同年 `MM-DD HH:mm`；跨年 `YYYY-MM-DD HH:mm`；完整到秒仍在 `title` / `datetime` / `aria-label`。
- **验证**：typecheck PASS；全量单测 / 集成 / client **1477/1477 PASS**；build / build:native / verify-bundle PASS；全量 client harness PASS（新增 `board-comment-history.mjs` **53/53**；另有 11 条 comment-history 纯函数/i18n 单测）。实现后 Chrome 2× 效果图见 `docs/validation/task-comment-history-2026-12-30/evidence/after-card-comment-history-2x.png`。
- 安装返回 `restart-required`：需手动完全退出并重开 DSH 生效（本流程不自动重启）。
