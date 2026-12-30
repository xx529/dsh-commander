## v0.5.53 — 任务卡密度切换按钮移至元信息行最后一个 chip 之后

- **用户批注**：任务卡「详细 ↔ 紧凑」切换按钮从标题行右上角移到元信息行（指标胶囊行 `.dshc-card-metrics`）最后一个 chip 后面，紧接其后、同排对齐，UI 样式保持一致。
- **实现**：`BoardCardMetrics` 新增 `densityToggle` prop，在 `{metrics}` 之后同一 flex-wrap 容器内渲染；按钮作为 `.dshc-card-metrics` 最后一个子项紧跟末 chip。标题行去掉 `position:relative; padding-right:30px` 的 30px 槽位；按钮去掉绝对定位、新增 `margin:-3px 0` 保持指标行高；26×26 / 圆角 6 / 14px 双箭头 / 透明边框底 / hover / focus-visible / aria-label / aria-expanded / 点击切换 / hover:none 常显全部保持原样。
- **换行**：按钮参与 chip 行 `flex-wrap`；同排距末 chip 3px 且垂直居中，放不下时落到下一行左缘；1440 / 1024 / 明暗 / 强制 164·208·252 无重叠、无溢出、无裁剪；≤208 窄卡 chip 19px → 按钮所在行 20px（+1px）。
- **验证**：typecheck PASS；全量单测 / 集成 / client **1466/1466 PASS**；build / verify-bundle PASS；全量 client harness **47 脚本 PASS**；新增 `board-density-toggle-chip.mjs` **32/32**（含截图同款 42% / 11 / P2 / 10/10 review 卡 before/after 截图）。
- 安装返回 `restart-required`：需手动完全退出并重开 DSH 生效（本流程不自动重启）。
