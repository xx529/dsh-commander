# v0.5.29 — 指标胶囊图标与文字垂直居中

## 修复

- 用户反馈：「icon 和 文本或者数字要居中对齐」；截图红框为受阻 `3% + 低`、待验收 `71% + 高`。
- 根因：`.dshc-card-metric-icon` 作为 flex item 被块化成 16px 行盒，内部 SVG 仍是 `display:inline`、按基线排版；10px 图标因此比 16px 文字行盒中心高 1px。
- 修复：仅补图标 wrapper 的居中盒（`flex:none; display:inline-flex; align-items:center; justify-content:center; width:10px; height:10px; line-height:0`），SVG 改 `display:block`。不改胶囊高度/圆角/颜色/图标语义/指标带位置/间距。覆盖时间、步数、tokens 堆叠令牌、上下文圆环、优先级旗帜五类指标。
- 验证：Chrome 几何 1440/1024 × 明/暗 × 5 指标共 52 个样本，图标中心 − 文字行盒中心 **0.00px**（修复前全部 -1.00px）；1x 截图像素墨迹中心最大 **0.5px**、平均 **0.173px**（修复前最大 1.5px、平均 1.058px）；164–252 卡宽几何 **40/40 PASS**、无横向溢出。
- 验证数字：typecheck PASS；全量 **1348/1348**；build / verify-bundle PASS；client 1,310,043 B / window 1,191,402 B；全量 client harness 40 脚本 PASS（37 份汇总 **1430/1430** checks）。
- 仅 Client 半改动；Host / 状态机 / native 未改。安装后由用户手动硬刷新（⌘R）或重启 DSH 生效；未自动重启。
