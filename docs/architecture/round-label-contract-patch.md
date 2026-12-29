# 任务卡轮次标签契约补丁（v0.5.38 · 2026-12-29）

> 状态：v0.5.38 已实现。只改看板卡片详细密度 footer 的轮次标签显示条件；无 Host、存储、`round` 语义或状态机变更。

## 1. 旧行为与问题

v0.5.28 降噪后，`BoardPage.tsx` 的 footer 轮次标签条件为：

```ts
{!hasRoundSwitch && currentRoundNumber > 1 ? (
  <span className="dshc-board-card-identity-status dshc-round-metric" data-kind="round" title={roundText}>{roundText}</span>
) : null}
```

`currentRoundNumber` 由 `taskRoundOf(task)` 得出（缺失/非法回退 1），因此 `round=1` 的非待验收切换卡**一律不显示轮次**；
同屏 `round>=2` 的卡显示「第 N 轮」。用户截图「运行中」列三张卡中，`round=1` 的中间卡没有轮次，`round=3` 的两张显示「第 3 轮」。
待验收列有 `rounds` 的卡由 `.dshc-review-panel .dshc-round-well`（`‹ 第 N 轮 ›`）显示轮次，不受此条件影响。

## 2. 新规则（只改 Client 显示）

- Footer 轮次标签条件改为 **`!hasRoundSwitch && hasRoundNumber`**：
  - `hasRoundNumber = roundNumber(task.round) !== '—'`（有效整数轮次，**含 1**）；
  - 所有非 round-switch 卡（draft/proposed/queued/running（含恢复中）/blocked/review 无 rounds 旧记录/done 等）只要 `task.round` 有效，均在 footer **同一位置**（左时间之后、能力计数之前；靠右对齐）显示 `formatRound(t, task.round)`，例如「第 1 轮」「第 2 轮」「第 3 轮」。
  - 没有有效轮次（`undefined`/0/负数/NaN）仍**不渲染**轮次标签（不显示「第 — 轮」）。
  - 待验收有 round-switch 的卡仍不重复渲染 footer 轮次标签，轮次切换控件行为完全不变（`rounds`/`roundView`/历史轮/回当前轮不变）。
- Footer 结构/交互保持：时间 → 轮次标签 → 能力计数；hover/focus-within/`[data-continue-open]` 时既有规则继续用 `opacity:0` 淡出 `.dshc-round-metric`，操作条仍贴 footer 右缘/中线，布局零跳动。空间不足时按既有 footer `flex-wrap` 换行（与 `round>=2` 卡一致），不裁剪、不溢出、不与时间/能力重叠。
- 不改任何 `TaskView` 字段、Host 投影、`round` 数值/语义、持久化、DDL、i18n key；复用既有 `formatRound` / `roundNumber` 与 `.dshc-round-metric` 样式（无新增 CSS）。
- 其它默认隐藏规则不变：正常能力计数仍常驻隐藏（仅「未选中能力」计数显示）、普通上下文/成员/运行指标规则等均未触碰。

## 3. 验证

- 单测：`tests/client/card-layout.test.ts` 新增 v0.5.38 源码规则断言（旧表达式 `currentRoundNumber > 1` 不得回归）；`tests/client/round-format.test.ts` 明确 `round=1` 文案。
- Client harness：`board-unified-card.mjs` 断言 8 个 `round=1` 状态卡（draft/proposed/queued/running×2/blocked/done/review-legacy）footer 均显示「第 1 轮」，review round-switch 卡仍用 round-well 且无 footer 重复标签；`board-panel.mjs` 保留「无轮次数据不显示 `第 — 轮`」。
- Chrome 生产构建 before/after 几何与截图：`docs/validation/task-card-round-label-2026-12-29/`。
