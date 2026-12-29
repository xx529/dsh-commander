# dsh-commander v0.5.44 — 计时胶囊按占位长度预设固定宽，数字左靠

## 返工（第 3 轮，对应 v0.5.43 右侧抖动）

- 用户反馈：v0.5.43 改成自然宽度后「又变成了右侧在抖动」，要求「根据当前 chip 内文本的占位长度，预设固定好 chip 的宽，里面会变的数字靠左」。
- 根因：v0.5.43 的 `min-width:max-content` 让外宽仍由当前实际数字宽度决定；默认字体下 `tnum` 恰好等宽，但在无 tnum 的字体/回退字体或子像素差异下同长度档宽/右缘会随数字变化（Chrome 关闭 tnum 复现：v0.5.43 同档右缘极差最大 11.19px）。
- 修复：新增 `durationWidthPlaceholder(text)`，把当前时间文本的数字替换为等长占位数字 4（默认字体实测最宽），保留冒号；CSS `inline-grid` 用隐藏 `::before { content:attr(data-duration-placeholder) }` 与 `.dshc-duration-value` 同格叠放，**胶囊宽由该等长占位预设固定**，不再由当前实际数字宽决定。实际文本正常字形、10.5px、500、`transform:none`，从图标右侧 17px 固定起点左对齐；无 scaleX、无字号缩放/固定 px 宽/省略号/裁剪。
- 档位（默认字体实测）：4 字符 44.95、5 字符 51.80、7 字符 62.03、8 字符 68.89、9 字符 75.73px；同档内 width/right 恒定，跨档才按预设值切换（例如 59:59→1:00:00 51.80→62.03px）。任意更长小时按等长占位自动生成下一档。比例字体回退下 after 每档仍 width/right 恒定（45.41/52.41/62.80/69.81/76.81px），首字 inset 恒 17px。
- 预览验证：20 个时间值（含 0:01/0:02、0:09→0:10、9:59→10:00、1:06:49、1:11:11、8:48:48、11:11:11、88:48:48、99:59:59→100:00:00、999:59:59）× 24 场景（detailed/compact × 明暗 × 1440/1024 + 252/220/196/164）。干净构建 after 216/216、before 180/192（含并行设计 WIP 的 compact 指标行工作树前瞻回归 408/408）；after 无重叠/裁剪/溢出/省略号，同档内相邻胶囊不动、跨档按既有 flex-wrap 最小必要让位。保留全部原视觉与既有功能；未改 Host/任务数据/轮次/`formatRunDurationCompact` 输出。

## 部署

- 仅 Client 侧改动；安装 v0.5.44 后**先硬刷新（⌘R）**；仍加载旧 Client 时再**手动完全退出并重开 DSH**（不自动重启）。
- 资产：`dsh-commander-0.5.44-release.tgz`、`dsh-commander-shell-darwin-arm64`、`dsh-commander-shell-darwin-arm64.sha256`。
- 完整验证与对照图见仓库 `docs/validation/task-card-duration-preset-width-2026-12-30/REPORT.md`。
