# v0.5.36 — 运行中卡底部时间 / 底部悬停操作条对齐

## 修复 1：运行中（及运行态）卡左下时间 = 当前这一轮的开始时间

- 第 2 轮 running 卡此前显示 `createdAt`（如「今日 09:15」）；现在显示 Host 投影的 `roundStartedAt`（如「今日 14:42」）。
- `queued` / `running` / `blocked` 只投影 `roundStartedAt`：当前轮 timeline 里 `dispatch|continue` 的最新 `at`，旧记录回退 `createdAt`。review 的「起止 + 时长」、draft/proposed/done/cancelled/archived 的 createdAt 语义不变；未用 `runtime.startedAt`。
- 续派（round+1 追加 continue）或同轮重派后随 `task.updated` 下一帧更新；无 DDL / 无新持久化字段。

## 修复 2：卡片底部右侧悬停/覆盖快捷操作（overlay）位置对齐

- 根因：v0.5.28 之后卡片 padding 12px / footer 行高 16px（review 14px），操作条仍是旧 `right:7 bottom:4` 的卡片 padding-box 锚点 → 右缘多 5px、中线低 6px（换行 footer 最高 16px），窄卡/待验收卡还会压住左时间。
- 现在：footer 为定位锚点，`right:0; top:calc(50% + 4px); translateY(-50%)`；hover/focus/continue-open 淡出轮次与能力计数（保留占位）；容器 ≤340px（review）/ ≤200px 淡出时间；≤165px 内容宽 18px 按钮容纳 7 个按钮。
- 实测：after 右缘/中线偏差 0px，可见重叠 0，hover/focus 高度变化 0；before 有 104 个卡-状态可见重叠（50,510.88px²）。像素探针 72/72（最大右缘误差 0.41px、中线 0）。
- 验证：typecheck；1378/1378 单测；build + verify-bundle；全量 client harness 41 脚本 / 1454 checks；Chrome before/after 矩阵 5412/5412（48 场景，明暗 × 1440/1024 × 164–252 窄卡 × 详细/紧凑）。
- 部署：Host + Client 都改。安装后请手动**完全退出并重开 DSH**（未自动重启）。
