# dsh-commander v0.5.60 — 任务卡 chip 悬停浮窗底色与文字清晰度修复

## 修复（第 1 轮，task_mybc7kfh05baac）

- **用户反馈**：任务卡 chip 悬停浮窗「底色和文字看着模糊掉了，不好看」（图中模型 chip →「会话模型」浮窗底色发灰、文字发虚）。
- **根因**：`.dshc-metric-tip` 与箭头 `::before` 底色使用了 `--dsw-alias-bg-overlay`。在 DSH 深色主题里它是中灰 `#61666b`（浅色 `#e9ecf2`），浮窗文字 token 却按深色表面设计：深色下 label-tertiary 对 `#61666b` 仅 2.72:1、secondary 3.85:1 → 低对比小字看起来像蒙了一层雾。实测 `backdrop-filter/filter/text-shadow` 均为 none、opacity=1，不是滤镜/半透明叠加。
- **修复**：浮窗与箭头底色改用 DSH 弹出面板同源的实色表面 `--dsw-alias-bg-layer-2`（深色 `#2c2c2e` / 浅色 `#fff`）；标签/说明提到 `label-secondary`、值提到 `label-primary`；入场动画去掉 `scale(.992)` 仅保留 140ms opacity 淡入。288px 宽度、位置/翻转、12px 圆角、hover/focus/Esc/热切换/键盘滚动/ARIA/只读内容结构全部不变。原 7 类 + 模型（第 8 类）共用同一 class，统一修复。
- **对比度**（真实 DSH token）：深色 title/hero 5.55→13.34、label 2.72→9.25、value 3.85→13.34；浅色 label 4.90→5.80、title/value 15.97→18.90。真实 Chrome 对全部 8 类文本探针（深色+浅色）最小对比度 5.80:1。
- **测试**：typecheck PASS；全量单测/集成/client 1539/1539 PASS；build / verify-bundle PASS；`board-metric-tooltip.mjs` 109/109（原 105+4）；`board-session-model.mjs` 52/52（原 49+3）；全量 client harness 50 脚本 PASS。新增 `host-theme.mjs` 向 Chrome 夹具注入 DSH 宿主真实 token（含 `bg-overlay=#61666b`，补齐此前 harness 漏检）。
- 详见 `docs/validation/task-card-metric-tooltip-contrast-2026-12-31/REPORT.md` 与 `docs/validation/release-v0.5.60-2026-12-31/REPORT.md`。
- 安装返回 `restart-required`：需要用户手动完全退出并重开 DSH 后生效（未自动重启）。
