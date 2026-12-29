# dsh-commander v0.5.43 — 计时胶囊：撤销横向压缩，改自然宽度 + 数字左靠

## 修复

- 用户明确否决 v0.5.41 固定 5 字符槽 + `scaleX` 压缩方案（1:06:49 等小时格式被压扁）。本版完全移除 `durationTextFitScale`、`dshc-duration-slot/.dshc-duration-text`、隐藏 `00:00` 占位与 `scaleX`；计时值回归直接文本。
- 数字保持正常字形：font-size 10.5px、font-weight 500、letter-spacing normal、font-stretch 100%、`transform: none`；1:06:49 / 10:00:00 / 999:59:59 完整显示，无省略/裁剪。
- 胶囊长度随内容自适应（`flex:none; min-width:max-content`）：1440 自然宽实测 44.95 / 51.80 / 62.03 / 68.89 / 75.73px（按 4/5/7/8/9 字符），= 自然文本宽 + 21px 固定图标/内边距/边框，不再是固定 51.80px。
- 数字左对齐：文本 `text-align:left`，首字左缘固定在图标右侧 17px（全部 15 个时间值 spread 0；v0.5.42 为 17–23.84px，spread 6.84px）。`tabular-nums` + `tnum` 保持 1/2 单字 6.88px 等宽；同字符数内相邻胶囊不位移。
- 相邻胶囊保持自己宽度、不挤压不变形、无重叠；按既有 `flex-wrap` 做最小必要换行。1440 自然宽：0:01–59:59 保持 1 行；1:00:00 及以上 total 超出卡内容 226.41px，priority 自然落到第 2 行（必要，不靠缩字/改 padding 硬塞）。1024/164、196、220 窄卡仍 2 行；252 强制宽短时间值 1 行、小时格式 2 行。
- 保留 v0.5.42 筛选行视图切换及所有既有行为；不改 Host、任务数据、轮次、`formatRunDurationCompact` 输出、tooltip/aria、1s 刷新频率。

## 验证

- typecheck PASS；全量单测/集成/client **1441/1441**；build / verify-bundle PASS（client 1,332,182B）。
- 全量 client harness **44 脚本 / 41 份汇总 / 2140 checks / 0 FAIL**；更新 `board-duration-width.mjs` **204/204**（15 时间值 × 24 场景）。v0.5.42 before 同 harness 132/204。
- Chrome before/after：before 有 0.746761 / 0.640385 / 0.560536 压缩矩阵、首字 inset 17–23.84px；after 全部 transform none、inset 17px、宽度随字符数 44.95→75.73px、无重叠/裁剪/溢出。对照图与数据见仓库 `docs/validation/task-card-duration-natural-width-2026-12-29/REPORT.md`。

## 部署

- 仅 Client 侧改动；安装 v0.5.43 后**先硬刷新（⌘R）**；仍加载旧 Client 时再**手动完全退出并重开 DSH**（不自动重启）。
- 资产：`dsh-commander-0.5.43-release.tgz`、`dsh-commander-shell-darwin-arm64`、`dsh-commander-shell-darwin-arm64.sha256`。
