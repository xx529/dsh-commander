## 0.5.57 — 2026-12-31

### 修复（第 8 轮：优先级浮窗「档位」在 288px 内折行成孤字 —— P3）

- **实机验收发现**（`docs/validation/task-card-metric-tooltips-live-2026-12-31/REPORT.md` 问题 1 / P3）：0.5.56 的 288px 紧凑优先级浮窗里，「档位」值 `P0 紧急 > P1 高 > P2 普通 > P3 低` 折成两行，第二行只剩「低」。
- **根因**：行是固定 `78px + 10px gap` 的 grid，288px 浮窗的值列只有 174px；Chrome 实测中文档位全文 182px、英文 237px。
- **修复**：仅 priority 浮窗的行改为 `display:flex; flex-wrap:wrap; column-gap:10px; row-gap:2px`（label 自然宽 `flex:none`、value `flex:1 1 auto`）。中文 label 23 + gap 10 + value 182 = 215 ≤ 262 → 单行；英文 value 237 放不下剩余宽时整段换到下一行、占满 262 仍单行。**保持 288px、11.5px/17px、12px 圆角与全部 token 不变；不使用 nowrap 溢出/省略/截断**。
- **测试**：harness 新增 2 条 Chrome 断言（中文档位 `lines=1`、rowH 17、label/value 同行、无 ellipsis/overflow；英文 `lines=1`、整段换行）；单测新增 1 条（priority flex-wrap 规则、288px 未加宽、value 无省略/裁剪）；harness 由 97 → **105/105**（另补 Token 不完整 `≥`/`—`/缺失、12 分项 220px 滚动、智能体 working/idle/任务三态/混合 teammate 标签）。全量 **1523/1523**；typecheck / build / verify-bundle / 全量 client harness PASS。
- 发布与安装见 `docs/validation/release-v0.5.57-2026-12-31/REPORT.md`；仅 Client 样式改动，需重装 + 手动重启 DSH 后 live 才生效（未自行重启）。详见 `docs/validation/task-card-metric-tooltips-p3-priority-wrap-2026-12-31/REPORT.md`。
