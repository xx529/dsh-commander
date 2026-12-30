## v0.5.52 — 任务卡标题自然换行（修复强制两行等长）

- **根因**：v0.5.28 `.dshc-board-card-title` 的 `text-wrap: balance` 与两行 `-webkit-line-clamp: 2` 叠加，把标题强制配平成近似等长的两行，即使首行后面还有可用宽度。用户截图「调研 dsh-commander 跨 / 实例的 Agent 协议与架构」即此；Chrome 实测 1440 两行 171.52/170.08px（可用 196.41px），1920 宽屏仍 171.52/170.08px（首行仅占 59%）。
- **修复**：去掉 `text-wrap: balance`，标题先用满卡片可用宽度（右侧已扣除 30px 密度按钮槽）再自然折行；保留两行截断 `-webkit-line-clamp: 2` + 省略号 + `overflow-wrap: anywhere`。
- **覆盖**：五列看板全部状态 × detailed/compact × 外来会话卡（共用 `.dshc-board-card-title`）统一修正；TaskModal（`.dshc-dm-title`）与 ArchivePane（`h4`）未受影响、未改；chip 行/轮次面板/结论标签/密度按钮几何零变化。
- **验证**：目标卡 1440 首行 87% → 95%，1920 首行 59% → 96%；长标题仍 2 行 + 省略号、短标题仍单行；8 卡 × 5 组视口/密度 + 强制 164/208/252 窄卡 bbox 差异 0 条；typecheck PASS、单测 1466/1466、build/build:native/verify-bundle PASS、全量 client harness 46 脚本 2382/2382 PASS。
- 安装后返回 `restart-required`：需手动完全退出并重开 DSH 生效（本流程不自动重启）。
