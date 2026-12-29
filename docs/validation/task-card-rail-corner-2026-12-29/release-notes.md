## v0.5.33 — 任务卡工作区色轨圆角贴合卡片边缘

### 修复

- 任务卡左缘 3px 工作区色轨现在沿卡片 10px 圆角边缘收弧，左上/左下角不再露出 3px 小圆角端头。
- 根因：3px 宽的 `.dshc-board-card::before` 配 `border-radius: 10px 0 0 10px`，CSS 会把半径钳小到 3px，与卡片 10px 外弧不重合。
- 修复：色轨盒铺满卡片 + `border-radius: inherit` + `mask-image: linear-gradient(90deg, #000 0 3px, transparent 3px)`（含 `-webkit-` 前缀）只留左缘 3px；未给卡片加 `overflow` / `clip-path` / `mask`。
- 未改 header 中性底、布局、尺寸、圆角、文案、工作区色分配与工作区 chip。

### 验证

- typecheck PASS；全量 **1362/1362**；build / verify-bundle PASS；全量 client harness 40 脚本 / 37 份汇总 **1430/1430 checks**，0 FAIL。
- Chrome 24 场景 × 7 卡（明/暗 × detailed/compact × 1440/1024/窄卡 252/220/196/164，7 状态 × 4 工作区色）：修复前 168/168 卡外突（4712 个 ≥50% 覆盖率像素、最大 3.04px）→ 修复后 **0 卡 / 0 像素**；中段轨道仍 3.0px，直边无缺行，角弧可见。
- 24 组 hover / focus / pending-dispatch / filter-match / anchor / card-dim 状态同样 0 外突；操作区未被裁剪、与修复前一致。
- 卡片矩形 / 圆角 / 文本 / 子节点顺序前后逐项一致；全屏差只在左缘色轨带。
- 证据、对照图与报告：`docs/validation/task-card-rail-corner-2026-12-29/REPORT.md`。

### 安装后生效

- 已安装 desktop profile 的 v0.5.33；**未自动重启 DSH**。
- 请用户手动硬刷新（⌘R）；若仍加载旧 Client，再手动完全退出重开 DSH。
