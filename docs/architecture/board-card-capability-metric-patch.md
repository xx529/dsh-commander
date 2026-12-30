# 任务卡能力数量指标契约补丁（v0.5.46 · 2026-12-30）

> 状态：v0.5.46 已实现。只改看板任务卡 Client 展示；不改 Host、存储、`TaskView` 字段、能力策略、派发或状态机。

## 1. 旧行为与根因

- `BoardCardMetrics`（body 元信息行：时长 / 步数 / 本轮 tokens / 上下文 / 智能体 / 优先级 / 待验收结论）此前**没有任何能力项**。
- footer 的能力 `<span>` 仅在 `capability !== null && capability.noSelection` 时渲染（v0.5.28 降噪口径）。`applied` 等常态卡 `noSelection=false`，因此整张卡看不到能力数量。
- 数据并未丢失：Host `capabilitySummary(task)`（`packages/dsh-commander/src/host/dispatch/capability.ts:332`）已把 `capabilities.enabled.length` / `disabledCount ?? disabled.length` 投影为 `task.capability.enabledCount/disabledCount`，经 `GET /commander/state` 与 SSE `task.updated` 下发；全状态卡共用。
- 不是宽度挤压：`.dshc-card-metrics` 为 `flex-wrap: wrap`，无 `display:none` / `overflow:hidden` / `text-overflow:ellipsis`。
- `capabilityNeeds` 是派发草稿阶段的自然语言提示（`TaskRecord.capabilityNeeds`），**不是已应用能力计数**，不并入本指标，也不以它替代能力数量。

## 2. 新规则（只改 Client 显示）

- body 元信息行（`BoardCardMetrics`，详细与紧凑共用）新增一枚 `data-metric="capability"` 胶囊，位于「智能体」之后、「优先级」之前；扩展名保持 `enabled/total`（如启用 13、未启用 177 → `13/190`）。
- 数据只读 `task.capability`：经 `boardCapabilityBadge(task)` 取 `enabled` / `total` / `noSelection` / `degraded` / `unclosableCount`；**所有状态**（draft / proposed / queued / running / blocked / review / done）只要 `boardCapabilityBadge(task) !== null` 即显示，不按 status 挑选。
- 显示文本与边界：
  - 常态：`enabled/total`（tooltip/aria 写清「启用 N 项 / 未启用 M 项」）。
  - `reason === 'no_capability_selected'`：仍显示 `0/N`，tooltip/aria 标明「未选中能力」。
  - `degraded === true` 且 `total === 0`：`—` 占位（不暴露降级原因 / errorCode）；`degraded` 但数量非 0：显示实际 `enabled/total`。
  - 缺失 / `null` / `status === 'none'` / `total === 0` 且非未选中且非降级：**隐藏**（不渲染、不显示 0 或 —）。
  - `unclosableCount > 0` 写入 tooltip/aria（不可关闭项数量说明），不占胶囊正文。
- footer 不再保留旧 `.dshc-board-card-cap` 能力 span；能力数量只在 body 元信息行出现，避免常态/未选中重复。footer 的时间、轮次标签与 hover 操作条不变。
- `capabilityNeeds` 不展示在元信息行；现有 `task.capability*` i18n key 复用，不新增 Host 字段。

## 3. 验证

- 单测：`tests/client/board.test.ts` 覆盖 `boardCapabilityBadge` / `boardCapabilityCountText` 的 `capabilities → summary → 数值` 规则及无数据/null/none 隐藏；`tests/client/board-metrics.test.ts` / `card-layout.test.ts` 断言元信息行渲染 `data-metric="capability"`、值来自 `task.capability`。
- Client harness：`board-unified-card.mjs` 等断言 running / review / done 卡的元信息行出现能力数量、无数据卡隐藏、footer 不再有 `.dshc-board-card-cap`。
- Chrome 几何：窄卡无横向溢出、无胶囊裁剪或重叠。
