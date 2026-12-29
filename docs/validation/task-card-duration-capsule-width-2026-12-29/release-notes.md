# dsh-commander v0.5.41 — 任务卡计时胶囊宽度稳定

## 修复

- 用户反馈任务卡计时胶囊随数字跳动、带动同行指标行抖动。实测 `tabular-nums` 已生效（0:01/0:02 同宽 44.95px），真实原因是 `formatRunDurationCompact` 的**字符数随进位增加**（9:59→10:00、59:59→1:00:00 等）把自适应宽度的胶囊撑宽；旧 `.dshc-board-card-run span` 还允许 shrink/ellipsis。
- 计时值改为固定的 5 字符槽位（隐藏 `00:00` 占位；与 30:31 的 51.80px 胶囊同宽），数字右对齐并启用 `tabular-nums` + `tnum`；≤5 字符不缩放，小时格式用右端为原点的 `scaleX` 压回同一槽位（1/10/100/999 小时约 0.747/0.640/0.561/…，任意位数小时均不撑破、不裁剪）。
- 保留字号 10.5px、20/19px 高、padding 0 3px、radius 6/5px、图标/颜色/hover/tooltip/aria 与 1 秒刷新频率；不改 Host / 任务数据 / 轮次 / `formatRunDurationCompact` 输出。
- Chrome 生产构建 before/after：1440 自然宽 14 个时间值的计时外宽极差 **30.78 → 0px**，steps 左缘极差 **30.79 → 0px**，after 全部 14 个值同一行签名（含 `1:00:00` 等旧版会折行的值）；24 场景（明暗 × 1440/1024 × 252/220/196/164 × detailed/compact）192/192 checks PASS、无重叠/裁剪/溢出。
- 测试：typecheck PASS；全量单测/集成/client **1437/1437**（新增 5 条）；build / verify-bundle PASS；全量 client harness **43 脚本 / 40 份汇总 / 1676 checks / 0 FAIL**（新增 Chrome 几何脚本 192/192）。

## 部署

- 仅 Client 侧改动；安装 v0.5.41 后**先硬刷新（⌘R）**；仍旧再**手动完全退出并重开 DSH**（不自动重启）。
- 资产：`dsh-commander-0.5.41-release.tgz`、`dsh-commander-shell-darwin-arm64`、`dsh-commander-shell-darwin-arm64.sha256`。
- 完整验证与对照图见仓库 `docs/validation/task-card-duration-capsule-width-2026-12-29/REPORT.md`。
