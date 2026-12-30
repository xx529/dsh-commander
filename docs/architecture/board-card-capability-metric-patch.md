# 任务卡能力数量指标契约补丁（v0.5.46 → v0.5.47 · 2026-12-30）

> 状态：v0.5.47 已实现（修订 v0.5.46 的整体展示口径）。只改看板任务卡 Client 展示；不改 Host、存储、`TaskView` 字段、能力策略、派发或状态机。

## 1. 背景与根因

- `BoardCardMetrics`（body 元信息行：时长 / 步数 / 本轮 tokens / 上下文 / 智能体 / 优先级 / 待验收结论）在 v0.5.46 前**没有任何能力项**。
- footer 的能力 `<span>` 仅在 `capability !== null && capability.noSelection` 时渲染（v0.5.28 降噪口径）。`applied` 等常态卡 `noSelection=false`，因此整张卡看不到能力数量。
- 数据并未丢失：Host `capabilitySummary(task)`（`packages/dsh-commander/src/host/dispatch/capability.ts:332`）已把 `capabilities.enabled.length` / `disabledCount ?? disabled.length` 投影为 `task.capability.enabledCount/disabledCount`，经 `GET /commander/state` 与 SSE `task.updated` 下发；全状态卡共用。
- 不是宽度挤压：`.dshc-card-metrics` 为 `flex-wrap: wrap`，无 `display:none` / `overflow:hidden` / `text-overflow:ellipsis`。
- `capabilityNeeds` 是派发草稿阶段的自然语言提示（`TaskRecord.capabilityNeeds`），**不是已应用能力计数**，不并入本指标，也不以它替代能力数量。
- v0.5.46 首版在元信息行用「网格图标 + `enabled/total`」（如 `13/190`）；用户反馈：图标要用能力面板同源星形，且只需展示选择了多少（`4/190` → `4`），不要总数、斜杠与 `disabledCount`。**v0.5.47 按此修订。**

## 2. 当前规则（v0.5.47，只改 Client 显示）

- body 元信息行（`BoardCardMetrics`，详细与紧凑共用）保留一枚 `data-metric="capability"` 胶囊，仍位于「智能体」之后、「优先级」之前。
- **图标**：与 `dsh-capability-settings` 侧边栏「能力面板」入口（`sidebar.panellist` 的 `CapabilityPanelNavIcon`，`src/client/panel-entry.tsx:56-66`）**同源复用**：`viewBox="0 0 24 24"`、`fill="none"`、四角星 path `M12 2.2 14.1 9.9 21.8 12 14.1 14.1 12 21.8 9.9 14.1 2.2 12 9.9 9.9Z`、`fill="currentColor"`；不再使用旧网格图标（四枚 `rect`）。
- **数字**：只显示已启用（已选择）能力数 `enabledCount`。`boardCapabilityCountText(badge)` 返回 `String(badge.enabled)`；**不显示总数、斜杠或 `disabledCount`**（`4/190` → `4`）。Host 的 `capabilities` / `capabilitySummary` 语义与字段不变，`total` 仅在 Client 用于隐藏/降级边界判断。
- 数据的来源与选择：只读 `task.capability`，经 `boardCapabilityBadge(task)` 取 `enabled` / `total` / `noSelection` / `degraded` / `unclosableCount`；**所有状态**（draft / proposed / queued / running / blocked / review / done）只要 `boardCapabilityBadge(task) !== null` 即显示，不按 status 挑选。
- 显示文本与边界：
  - 常态（含 `applied` / `inherit` / `pending` 等有数量）：`enabled`（如 `13`）；tooltip/aria 为 `能力 {count} · 派发时由能力面板自动启用的能力数量`，不含总数/`disabled`。
  - `reason === 'no_capability_selected'`：显示 `0`（只显示已启用数；不显示 `0/N`），tooltip/aria 标明「未选中能力」。
  - `degraded === true` 且 `total === 0`：`—` 占位（降级回退且没有可确认的已启用数量，避免误报 `0`；不暴露降级原因 / errorCode）；`degraded` 但 `enabled > 0`：显示实际 `enabled` 数。
  - 缺失 / `null` / `status === 'none'` / `total === 0` 且非未选中且非降级：**隐藏**（不渲染、不显示 `0` 或 `—`）。
  - `unclosableCount > 0` 写入 tooltip/aria（不可关闭项数量说明），不占胶囊正文。
- footer 不保留旧 `.dshc-board-card-cap` 能力 span；能力数量只在 body 元信息行出现，避免常态/未选中重复。footer 的时间、轮次标签与 hover 操作条不变。
- `capabilityNeeds` 不展示在元信息行；不新增 Host 字段；v0.5.46 的 i18n key 仍可复用（`task.capability*`），不再用 `task.capabilityCount` 的 disabled 文案。

## 3. 验证

- 单测：`tests/client/board.test.ts` 覆盖 `boardCapabilityBadge` / `boardCapabilityCountText` 的 `capabilities → summary → 数值` 规则：只返回 `enabled`（13 → `13`、23 → `23`、4 → `4`），不出现 `/` 或总数；noSelection 0、degraded 0 → `—`、degraded 2 → `2`、无数据/null/none 隐藏。
- 单测：`tests/client/card-layout.test.ts` 断言 `data-metric="capability"`、位置与 `boardCapabilityCountText`，并断言 capability 图标使用 `viewBox="0 0 24 24"` 的能力面板同源四角星 path、旧网格 `<rect>` 已移除；`tests/unit/capability.test.ts` 保证 `enabledCount = capabilities.enabled.length`。
- Client harness：`board-unified-card.mjs` 断言 running `13`、review `23`、done/draft/queued/blocked `2`（来自 `task.capability`）、无数据隐藏、图标为同源四角星；`board-panel.mjs` 覆盖 running 3、review 1、degraded 2、degraded 0 → `—`；`board-round-time.mjs` / `board-session-members.mjs` 保持。
- Chrome 几何：窄卡无横向溢出、无胶囊裁剪或重叠；`board-density-unified.mjs` 30/30、`board-duration-width.mjs` 408/408。
