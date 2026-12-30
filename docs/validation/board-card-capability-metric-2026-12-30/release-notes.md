# v0.5.46 — 任务卡元信息行补回能力数量

## 修复

- 任务卡头部 body 元信息行（`.dshc-card-metrics`）此前从未渲染 capability；footer 能力 span 只在 `no_capability_selected` 时出现，`applied` 等常态卡看不到能力数量。
- 现在元信息行新增 `data-metric="capability"` 胶囊（网格图标 + `enabled/total`），位于「智能体」之后、「优先级」之前；所有带 `task.capability` 数据的状态卡都显示（draft / proposed / queued / running / blocked / review / done）。
- 数值来自 `capabilities` 的 Host 摘要投影：`enabledCount = enabled.length`、`disabledCount = disabledCount ?? disabled.length`，展示 `enabled/total`。**`capabilityNeeds` 是草稿提示，不计入。**
- 无能力数据 / `none` / 0/0 非未选中非降级 → 隐藏；`no_capability_selected` → `0/N`；degraded 且 0 → `—`（不暴露原因/错误码）。
- footer 旧 `.dshc-board-card-cap` 能力 span 移除；时间、轮次标签、hover 操作条不变。不改 Host / 存储 / 状态机 / 派发 / 能力策略。

## 示例

- running 卡 A（enabled 13、disabledCount 177）→ **13/190**
- review 卡 B（enabled 23、disabledCount 161）→ **23/184**

## 验证

- typecheck PASS；全量单测/集成/client **1443/1443 PASS**；build / build:native / verify-bundle PASS。
- 全量 client harness **45 脚本 / 42 份汇总 / 2380 checks / 0 FAIL**；`board-density-unified.mjs` 30/30、`board-duration-width.mjs` 408/408；无横向溢出/胶囊重叠/裁剪。
- 证据与改动行号：`docs/validation/board-card-capability-metric-2026-12-30/REPORT.md`。

## 生效

仅 Client 改动。安装后**先硬刷新（⌘R）**；若仍加载旧 Client，**手动完全退出并重开 DSH**。本流程未自动重启 DSH。
