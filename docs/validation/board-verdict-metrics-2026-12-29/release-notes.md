# v0.5.30 — 待验收证据 chip 移入指标带 + 优先级英文显示

## 调整

- **verdict 迁移**：待验收卡的证据统计徽章（`✓ 5/5`、证据齐全/不足、部分交付、空等现有状态与语义色）从顶行右上角 flags 移到标题下 `BoardCardMetrics` 指标带；顶行与 review panel 不再显示，不重复。保留原生 button、`data-tone`、aria-label、点击/键盘开详情。review panel 继续保留轮次切换与结论关键词。
- **优先级英文映射**：中英文界面统一显示 `Low / Normal / High / Urgent`，覆盖卡片指标带、tooltip / aria-label、筛选/排序选项、任务详情/表单/菜单；内部枚举 `low/normal/high/urgent`、排序/筛选语义、图标、语义色（Low/Normal 中性、High 琥珀、Urgent 红）、胶囊尺寸/对齐/布局不变。英文变长后 164–252 卡宽自然折行、不溢出。
- **验证**：typecheck PASS；全量 **1349/1349**；build / verify-bundle PASS；client 1,310,807 B / window 1,192,165 B / native 未改；全量 client harness 40 脚本 PASS（37 份汇总 **1430/1430** checks）；Chrome 几何 48/48（暗/亮 × 252/220/196/164 卡宽；verdict 仅在指标带，无溢出；review 指标 `25% | High | 5/5`）。
- 仅 Client 半改动；Host / 状态机 / native 未改。安装后由用户手动硬刷新（⌘R）或重启 DSH 生效；未自动重启。
