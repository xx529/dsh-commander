# v0.5.31 — 优先级改 P0–P3 纯文本 + 去掉旗帜图标

## 调整

- 用户反馈：「High，low，normal 用 P0, P1, P2 这个表达方式吧，旗子的ICON就可以不需要了」。已确认映射：`urgent→P0`、`high→P1`、`normal→P2`、`low→P3`，P0 最高。
- 中英文界面统一显示 P0–P3，覆盖卡片指标带、tooltip（中文「优先级：P1」/英文「Priority: P1」）、筛选/排序选项、任务详情/表单/菜单；内部枚举、data-priority / data-level、排序/筛选语义不变。
- 删除 priority 指标带的旗帜 SVG/图标：`BoardMetricIcon` 去掉 priority 分支，`BoardMetric.icon` 可选，priority 只渲染文本 P0–P3；其它指标（时间/步数/tokens/上下文/verdict）图标与 v0.5.29 居中 wrapper 不变。语义色仍按 data-level：P0 红、P1 琥珀、P2/P3 中性；胶囊高度/圆角/对齐/布局不变。
- 验证：typecheck PASS；全量单测 **1350/1350**（clean worktree）；build / verify-bundle PASS；client 1,310,239 B / window 1,191,727 B / native 未改；client harness 40 脚本 PASS（37 份 1430/1430 checks）；Chrome 几何暗/亮 × 252/220/196/164 卡宽 **80/80 PASS**；priority 值盒中心偏移 0.0px，1x 像素墨迹中心 -0.5px（允许 ±0.5px）。
- 仅 Client 半改动；安装后需要手动硬刷新（⌘R）或重启 DSH 生效；未自动重启。
