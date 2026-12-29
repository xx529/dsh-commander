# dsh-commander v0.5.38 — 任务卡第 1 轮也显示轮次标签

## 修复

- 任务卡 footer 的轮次标签不再因为 `round=1` 被隐藏：`BoardPage.tsx` 条件由 `!hasRoundSwitch && currentRoundNumber > 1` 改为 `!hasRoundSwitch && hasRoundNumber`（`roundNumber(task.round) !== '—'`）。
- 有效轮次（含第 1 轮）在左时间之后、能力计数之前的同一位置显示「第 1 轮」；待验收卡有 `rounds` 时仍由既有 `‹ 第 N 轮 ›` 轮次切换控件显示（行为不变）。
- 无有效 `round` 字段仍隐藏，不显示「第 — 轮」；不改 Host、`TaskView`、`round` 语义、i18n 或 CSS；其它默认隐藏规则（正常能力计数等）未动。
- 用户截图「运行中」列同屏 round=1 / round=3 卡轮次显示不一致的问题修复：中间 round=1 卡显示「第 1 轮」。

## 验证

- typecheck PASS；全量单测 **1399/1399**；build / verify-bundle PASS（client 1,319,504 B / window 1,199,096 B）。
- 全量 client harness **38 份汇总 / 1454 checks / 0 FAIL**；`board-unified-card` 覆盖 8 个 round=1 状态卡、review round-switch、无轮次隐藏。
- Chrome 生产构建 before/after **8676/8676**（48 场景：detailed+compact × 明/暗 × 1440 natural+252/220/196/164 + 1024 natural）：before round=1 标签 0/96 → after 96/96；round≥2 36/36 不变；标签无重叠/裁剪/溢出，hover/focus 淡出且高度 0 变化。
- 对照截图与证据：`docs/validation/task-card-round-label-2026-12-29/`。

## 部署

仅 Client 改动（`src/client/BoardPage.tsx`，共享 bundle 重建；Host / native 未改）。安装 v0.5.38 后请手动硬刷新（⌘R）；若仍加载旧 Client，请手动完全退出并重开 DSH 生效。**不自动重启**。
