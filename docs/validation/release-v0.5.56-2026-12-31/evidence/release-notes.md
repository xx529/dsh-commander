## 0.5.56 — 2026-12-31

### 新增（任务卡元信息 chip 悬停浮窗，第 6 轮按定稿设计实现）

- **范围**：任务卡元信息行 7 类 chip（运行时长 / 步数 / 本轮 Token / 上下文 / 智能体 / 能力 / 优先级）新增只读悬停浮窗；验收证据 chip 保留显示与点击，本轮不做悬停。
- **交互**：hover 350ms、focus 0ms、离开 120ms、已有浮窗热切换 80ms、同一时刻仅一个；Esc 关闭并保留 chip 焦点；焦点在 chip 时 ↑↓/PageUp/PageDown 滚动列表；浮窗 `role=tooltip`、无按钮/链接、不抢焦点、无 aria-live；打开时 chip 设 `aria-describedby`；7 类 chip 移除原生 `title` 并 `tabIndex=0`；默认下方 gap 8px、视口 12px 边距、放不下翻转上方、水平夹取 + 箭头跟随；resize/scroll 重定位，chip 出 DOM/视口关闭；running 时长每秒刷新、SSE 原地更新；触屏不模拟 hover。
- **本轮 Token**：chip 与浮窗可见值统一 M/B（§2.2：`0M` / `<0.01M` / M 2 位 / M 1 位 / B 2 位，half-up），精确原值只在 aria-label；浮窗 = 总计 + 主会话 + 子 agent/teammate 小计 + 逐名称分项；`roundTokensComplete=false` 时 `≥`、缺失行 `—`、缺 N 提示；旧 Host 只显示聚合，不造假名。
- **智能体**：总数 + 逐成员名称、工作中/空闲/状态未知、任务板任务（`in_progress→pending→completed` 首条 + `+N`、`已认领 · 未运行`、无任务时「无任务板任务」+「委托：label」）；working→idle→unknown 排序；列表 372px 滚动；旧 Host 无 `sessionAgents` 只显示总数 + teammate 计数。
- **能力**：一行一个 `{来源胶囊} → 6px → {12px 类型图标} → 6px → {名称}`；类型图标 MCP（官方标·绿）/ SKILL（book-open·品牌蓝）/ Plugin（wrench·紫罗兰）/ 未知（circle-help·灰），`role=img` + aria/title「类型：…」；顶部类型计数改为图标+数字；排序 MCP→SKILL→Plugin→未知、同类型名称 A→Z；不显示未启用/已启用/状态行；来源三值 全局/项目/外部（Plugin 恒外部）；旧任务无 `enabledItems` 只列 `enabled` 名称 + 「类型与来源暂不可用」。
- **Host 投影（加法字段）**：`CapabilityPlan.enabledItems` 派发快照（id/name/kind/source/origin/channel/hostInjected/toolCount）与 `capabilitySummary.enabled/enabledItems`；`TaskRoundRuntime.roundTokensByAgent`（仅后代本轮，目录顺序）；`TaskView.sessionAgents`（name/label/path/mode/teammate/working/tasks，ownerId 归属 + ownerName 唯一兜底，`agent/status` 监听 + 快照 refresh 兜底）。旧 Host / 旧任务缺省不破。
- **测试**：新增 `tests/client/metric-tooltip.test.ts`（26 条）与 `tests/client/harness/board-metric-tooltip.mjs`（97 checks，真实 `lib/client.js` + Chrome：hover/focus/Esc/翻转/滚动/浅色/英文/未知图标/SSE/触屏）；Host 单测追加 enabledItems / roundTokensByAgent / sessionAgents；旧 harness/单测适配 M/B 与无原生 title。typecheck PASS；全量 **1522/1522 PASS**；build / verify-bundle PASS；全量 client harness（49 脚本）PASS；隔离 `m1-e2e` 67/67、`m23-e2e` 32/32。
- 设计依据：`docs/design/task-card-metric-tooltips-2026-12-30.md`（第 5 轮定稿）+ 预览 README（06 系列）。详见 `docs/validation/task-card-metric-tooltips-2026-12-31/REPORT.md`；发布与 desktop 安装见 `docs/validation/release-v0.5.56-2026-12-31/REPORT.md`；安装后需手动完全退出并重开 DSH 生效。
