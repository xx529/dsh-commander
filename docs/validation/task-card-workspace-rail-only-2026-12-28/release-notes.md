# v0.5.24 — 去掉任务卡 header 工作区淡底，只保留 3px 工作区色轨

用户看完 v0.5.23 实装截图：「现在这个样子太丑了 ① 保留轨道色条，但是吧 header 的背景色去掉」。

- **保留**：卡片左缘 3px 工作区色轨（`::before`、`--dshc-ws-rail`、`data-workspace-tone`、既有 12 色 tone 分配）；header 里的工作区 chip（icon + 工作区名 + 原 chip 配色）原位原样。
- **去掉**：header 工作区色淡底（`--dshc-ws-band` 及所有 header `::before` 伪元素、连带 `position:relative` 辅助）；header 回到 v0.5.22 的中性底色，无替代色。
- **其余一律未动**：布局 / 内容 / 排序 / 字号 / 行高 / 内边距 / 圆角 / 边框 / 间距 / DOM 顺序 / 交互 / 五状态与紧凑密度。
- **验证**：typecheck PASS；全量 **1326/1326**；build PASS；verify-bundle ok；37 个 client harness 全 PASS。v0.5.23→v0.5.24 像素差分 **59,820** 全在 header 行内（body 0）；v0.5.22→v0.5.24 仅 2,202 个轨道像素（header 0、body 0）。
- **生效**：仅 Client 改动 → 安装后手动重启 DSH 或硬刷新（⌘R）加载新 client；未自动重启。

证据：`docs/validation/task-card-workspace-rail-only-2026-12-28/REPORT.md`。
