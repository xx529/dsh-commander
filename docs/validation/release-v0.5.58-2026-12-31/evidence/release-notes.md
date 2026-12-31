# dsh-commander v0.5.58 — 任务卡元信息：会话模型 + 思考强度 chip

## 新增

- 任务卡元信息行新增第 8 个 chip（`data-metric="model"`）：CPU 图标 + `模型 · 思考强度`。
  - 中文 `deepseek-flash · 高`；English `deepseek-flash · High`。
  - 缺省强度（adapter 默认）显示 `默认` / `Default`；未知强度 id 原样显示。
  - 模型 id 可 ellipsis 截断（完整值在 aria-label / 浮窗），思考强度不截断；窄卡不撑破卡片。
  - 位置：能力之后、优先级之前；`… capability → model → priority → verdict`。
- 悬停 / 聚焦浮窗（288px，复用既有 MetricTooltip 全套交互与无障碍）：标题「会话模型」、kicker「当前会话」、hero 模型 id，3 行：**供应商 / 模型 / 思考强度**。
  - 供应商优先显示 `ctx.llm.listProviders()` 的展示名（如 `tokfans-deepseek`），缺省回退 provider id。
  - 既有 7 类浮窗内容与行为不变；验收证据 chip 仍不悬停。
- Host additive 字段 `TaskView.sessionModel = { provider, providerName?, model, reasoningEffort? }`：
  - 来自 DSH 0.3.0-rc.5 `sessionProjections` → `modelSelection` 视图 `{lastUsed, next}`，取 `next = pending ?? lastUsed`（与 DSH 模型选择器同口径）。
  - live `getProjections` + 冷缓存 `getProjectionsFromCache`；`model/selection` 与 `request/header` 事件驱动 SSE 重推。
  - 旧 Host / 无投影 / 投影 null / 无主会话 / 模型为空 → 不显示 chip，不造假。
- 测试：全量 1533/1533；新增 harness 39/39（真实 client + jsdom + Chrome 几何/截图）；原 metric-tooltip harness 105/105；全量 client harness 50 脚本 PASS；typecheck / build / verify-bundle PASS。

## 发布与安装

- 详见 `docs/validation/task-card-session-model-chip-2026-12-31/REPORT.md` 与 `docs/validation/release-v0.5.58-2026-12-31/REPORT.md`。
- 安装返回 `restart-required`：**需要用户手动完全退出并重开 DSH** 后生效（未自动重启）。
