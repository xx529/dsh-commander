# v0.5.47 — 能力胶囊改用能力面板星标 + 只显示已启用数

## 调整

- 能力胶囊图标改为与侧边栏「能力面板」入口同源的四角星（`dsh-capability-settings` `CapabilityPanelNavIcon` 的 `viewBox 0 0 24 24` path、`currentColor`）；旧网格图标移除。
- 数字只显示已启用/已选择能力数 `enabledCount`：`4/190` → `4`；不再显示总数、斜杠、`disabledCount`。title/aria 同样不再展示总数/disabled。
- 边界：无数据 / `none` / 0/0 非未选中非降级 → 隐藏；`no_capability_selected` → `0`（tooltip 仍为未选中能力）；degraded 0/0 → `—`；degraded enabled>0 → 显示 enabled。
- `capabilityNeeds` 仍不计入；`data-metric="capability"` 与位置（agents 后、priority 前）保留；footer 旧能力 span 仍不渲染。
- 不改 Host / `capabilities` / `disabledCount` / 状态机 / 派发 / 能力策略。

## 验证

- typecheck PASS；全量单测/集成/client **1444/1444 PASS**；build / build:native / verify-bundle PASS；全量 client harness **45 脚本 / 42 份汇总 / 2380 checks / 0 FAIL**（density-unified 30/30、duration-width 408/408）。
- 旧 v0.5.46 client 跑新断言 33/36（失败 3 项均为旧分数/旧图标）；截图与证据见 `docs/validation/board-card-capability-enabled-only-2026-12-30/REPORT.md`。

## 生效

仅 Client 改动；安装后需手动完全退出并重新打开 DSH（可先试 ⌘R）。本流程未自动重启 DSH。
