# v0.5.23 — 任务卡工作区色轨 + header 工作区淡底

按用户在「信号轨 v2」原型里选定的两点，只把这两处视觉落进生产看板卡片，其余布局 / 内容 / 排版一字未动。

- **左轨按工作区着色**：卡片左缘 3px 色轨（绝对定位 `::before`，不占布局、不改卡宽/换行），颜色取既有工作区 tone 的 `fg`。
- **header 工作区淡底**：顶行 + 标题行（紧凑卡：标题行 + 工作区行）铺同一色的 14% 淡底；工作区名称沿用现有 `dshc-ws-chip`，**没有新增第二处名称**，也没动优先级等任何字段。
- **色映射**：新属性 `data-workspace-tone` 与工作区 chip 的 `data-tone` 取同一个 `workspaceToneValue`（既有 `assignWorkspaceTones`，12 槽位、FNV 首选 + 冲突顺延）→ 同一工作区跨状态 / 泳道 / 刷新恒定；未知工作区保持原外观。
- **只加两处**：前后像素差分仅 2,373 个轨道像素 + 59,092 个 header 像素变化，卡内其余 0 像素变化；5 状态 × 详细/紧凑的文本、子元素顺序、className 全等；卡片高度两侧一致。
- **验证**：typecheck PASS；全量 **1326/1326**；build PASS；verify-bundle ok；37 个 client harness 全 PASS。
- **生效**：仅 Client 改动 → 安装本版后需手动重启 DSH（或硬刷新）加载新 client；未自动重启。

证据：`docs/validation/task-card-workspace-tone-2026-12-27/REPORT.md`。
