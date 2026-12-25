## v0.5.13 — 全状态列统一任务卡 + v0.5.12 运行中列会话

本版基于 v0.5.12（`b68e7f5`）集成发布，**保留** v0.5.12 的运行中列非 commander 对话（显示全部对话开关、外部会话卡、dismiss/markRead、非 owner 门、标签），并首次上线全列统一任务卡。

### 统一任务卡（task_my30jy0e1c01fe，仅 Client）

- 顶行 = **工作区 chip（保留原工作区颜色底 + 文件夹 ICON + 文本）** + 右侧既有角标（verdict / 排队中 / 待确认 / 继续派发 / 未读 / 待报 / owner 标记）；标题独立下一行（15px/650、两行 clamp）。
- 详细卡统一结构：top → 标题 → 属性网格（需求 / 会话，24px 标签列 + 11px 值 + priority 小胶囊）→ review 专属 round-well / 关键词 well → footer（已含时间）→ 操作栏；**五列全部状态**（draft/proposed/queued/running/blocked/review/done）共用。紧凑卡维持 7/10 padding、单行标题、无 top/网格。
- review：轮次 well 与关键词 well 同款 8px / 1px 10% 描边 / 3% 浅底；轮次为 24px 步进按钮 + 11.5px 标签 + 当前/历史胶囊（历史提示条改 warn tone）；关键词新增「结论关键词 / N 个」微标题 + list 容器，chip 去内描边只留 4.5% 淡底；tone ICON、文字轻染、icon→text 4px、≤5 全直列、无 tooltip、旧记录/待报无空框均不变。
- footer：padding-top 8 + 发丝线；所有列可换行，**窄卡不再隐藏绝对时间**，时间 → 运行时长/步数 → 能力计数完整保留。操作栏统一 26×26（≤185 20×24）、6px 圆角、14px icon；仍 hover/focus 才出现（不增加常驻高度）。
- 保留：轮次切换/定位（不改布局、不收起侧栏）/继续派发 composer/历史提示/关键词高亮/verdict 详情/优先级与能力计数/所有 `data-*`、aria、键盘行为。只改 Client，无 Host/DDL/路由/状态机/审批变更。

### 验证

- 全量 **1283/1283**（含 foreign-sessions 单测 9/9）；typecheck / build / build:native / verify-bundle 全通过。
- Client harness 全 PASS：新增 `board-unified-card.mjs` **15/15**；`foreign-sessions.mjs` 35/35；`board-conclusion-tags`、`board-round-switch` 50/50 等全通过。
- 真实 Chrome（暗/亮 × 252/220/196/164，8 组 × 8 卡）：无横溢/无裁切、页宽 1440 无滚动、时间/能力可见、工作区 chip 背景非透明且含 folder icon；截图与几何在 `docs/validation/board-card-unified-2026-12-25/evidence/`。
- 合约内联/原型：`docs/architecture/board-card-unified-contract-patch.md`；`prototype/review-card-unified/` 83/83 + 27 张截图重拍。

### 安装 / 刷新

- 仅 Client 变化（`lib/client.js`），并同时更新了既有 `lib/window.js`、native shell（本轮源码未改，构建哈希与 v0.5.12 相同）。
- 安装后先 **硬刷新 ⌘R**；如界面未变，**⌘Q 完全退出并重开 DSH**。安装若返回 `restart-required` 属预期，请自行选择时机重启，未自动重启。
